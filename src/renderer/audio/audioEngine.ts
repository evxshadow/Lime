const TARGET_SAMPLE_RATE = 16000;

function downsampleToInt16(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(newLength);
  let offsetBuffer = 0;
  for (let i = 0; i < newLength; i++) {
    const nextOffset = Math.min(input.length, Math.round((i + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let j = offsetBuffer; j < nextOffset; j++) {
      accum += input[j];
      count++;
    }
    const avg = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, avg));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetBuffer = nextOffset;
  }
  return out;
}

function calcRms(buf: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    sum += buf[i] * buf[i];
  }
  return Math.sqrt(sum / Math.max(1, buf.length));
}

/**
 * Lightweight microphone capture for Dictate & Ask Lime hotkeys (0% GPU usage).
 */
export class VoiceCaptureEngine {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private proc: ScriptProcessorNode | null = null;
  private chunks: Int16Array[] = [];
  private startedAt = 0;
  private lastLevelPush = 0;
  private active = false;

  get isRecording(): boolean {
    return this.active;
  }

  async start(micDeviceId?: string): Promise<void> {
    if (this.active) return;
    this.chunks = [];
    this.startedAt = Date.now();
    this.active = true;

    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(micDeviceId && micDeviceId !== 'default' ? { deviceId: { exact: micDeviceId } } : {}),
    };

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
    this.ctx = new AudioContext();
    const source = this.ctx.createMediaStreamSource(this.stream);
    const proc = this.ctx.createScriptProcessor(4096, 1, 1);
    this.proc = proc;

    const sr = this.ctx.sampleRate;
    proc.onaudioprocess = (ev) => {
      if (!this.active) return;
      const input = ev.inputBuffer.getChannelData(0);
      const pcm = downsampleToInt16(input, sr);
      this.chunks.push(pcm);

      const now = Date.now();
      if (now - this.lastLevelPush >= 65) {
        this.lastLevelPush = now;
        const rms = Math.min(1, calcRms(input) * 4.5);
        window.lime.reportAudioLevel(rms);
      }
    };

    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    source.connect(proc);
    proc.connect(mute);
    mute.connect(this.ctx.destination);
  }

  async stop(): Promise<{ pcm16: ArrayBuffer; sampleRate: number; durationMs: number }> {
    this.active = false;
    const durationMs = Math.max(0, Date.now() - this.startedAt);

    try {
      this.proc?.disconnect();
    } catch {
      // ignore
    }
    this.proc = null;

    if (this.ctx) {
      await this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }

    const totalLen = this.chunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Int16Array(totalLen);
    let offset = 0;
    for (const c of this.chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    this.chunks = [];

    return {
      pcm16: merged.buffer,
      sampleRate: TARGET_SAMPLE_RATE,
      durationMs,
    };
  }
}

/**
 * Dual-channel Meeting Audio Capture Engine:
 * Captures BOTH Windows WASAPI system audio loopback (via Electron setDisplayMediaRequestHandler)
 * AND user microphone, mixes cleanly to 16 kHz mono PCM16, streams chunks to crash-safe WAV recorder,
 * and tracks separate mic vs system RMS for live meters + Audio Health Check.
 */
export class MeetingAudioEngine {
  private micStream: MediaStream | null = null;
  private sysStream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private proc: ScriptProcessorNode | null = null;
  private active = false;
  private pendingChunks: Int16Array[] = [];
  private flushTimer: number | null = null;
  private lastMicRms = 0;
  private lastSysRms = 0;
  private lastMeterPush = 0;

  get isRecording(): boolean {
    return this.active;
  }

  async start(micDeviceId?: string): Promise<{ hasSystemAudio: boolean }> {
    if (this.active) return { hasSystemAudio: Boolean(this.sysStream) };
    this.active = true;
    this.pendingChunks = [];

    // 1. Microphone stream
    const micConstraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(micDeviceId && micDeviceId !== 'default' ? { deviceId: { exact: micDeviceId } } : {}),
    };
    this.micStream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints, video: false });

    // 2. System WASAPI loopback stream via Electron main handler
    let hasSystemAudio = false;
    try {
      const prep = await window.lime.prepareMeetingAudioCapture();
      if (prep.success) {
        const display = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
        // Drop video tracks immediately — we only need WASAPI system audio loopback!
        display.getVideoTracks().forEach((vt) => vt.stop());
        if (display.getAudioTracks().length > 0) {
          this.sysStream = display;
          hasSystemAudio = true;
        }
      }
    } catch {
      hasSystemAudio = false;
    }

    // 3. Mix mic + loopback cleanly & measure separate channel energy
    this.ctx = new AudioContext();
    const sr = this.ctx.sampleRate;
    const micSrc = this.ctx.createMediaStreamSource(this.micStream);
    const micAnalyser = this.ctx.createAnalyser();
    micAnalyser.fftSize = 512;
    micSrc.connect(micAnalyser);

    const mixBus = this.ctx.createGain();
    mixBus.gain.value = 1.0;
    micSrc.connect(mixBus);

    let sysAnalyser: AnalyserNode | null = null;
    if (this.sysStream) {
      const sysSrc = this.ctx.createMediaStreamSource(this.sysStream);
      sysAnalyser = this.ctx.createAnalyser();
      sysAnalyser.fftSize = 512;
      sysSrc.connect(sysAnalyser);
      sysSrc.connect(mixBus);
    }

    const proc = this.ctx.createScriptProcessor(4096, 1, 1);
    this.proc = proc;
    const micBuf = new Float32Array(micAnalyser.fftSize);
    const sysBuf = new Float32Array(512);

    proc.onaudioprocess = (ev) => {
      if (!this.active) return;
      const mixed = ev.inputBuffer.getChannelData(0);
      this.pendingChunks.push(downsampleToInt16(mixed, sr));

      micAnalyser.getFloatTimeDomainData(micBuf);
      this.lastMicRms = calcRms(micBuf);
      if (sysAnalyser) {
        sysAnalyser.getFloatTimeDomainData(sysBuf);
        this.lastSysRms = calcRms(sysBuf);
      } else {
        this.lastSysRms = 0;
      }

      const now = Date.now();
      if (now - this.lastMeterPush >= 110) {
        this.lastMeterPush = now;
        const micLvl = Math.min(1, this.lastMicRms * 5.0);
        const sysLvl = Math.min(1, this.lastSysRms * 5.0);
        window.lime.reportAudioLevel(Math.max(micLvl, sysLvl), micLvl, sysLvl);
      }
    };

    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    mixBus.connect(proc);
    proc.connect(mute);
    mute.connect(this.ctx.destination);

    // Flush PCM chunks to crash-safe WAV recorder every 450ms
    this.flushTimer = window.setInterval(() => {
      void this.flushPending();
    }, 450);

    return { hasSystemAudio };
  }

  private async flushPending(): Promise<void> {
    if (this.pendingChunks.length === 0) return;
    const batch = this.pendingChunks;
    this.pendingChunks = [];
    const totalLen = batch.reduce((a, b) => a + b.length, 0);
    const merged = new Int16Array(totalLen);
    let offset = 0;
    for (const c of batch) {
      merged.set(c, offset);
      offset += c.length;
    }
    try {
      await window.lime.appendMeetingAudio(merged.buffer, this.lastMicRms, this.lastSysRms);
    } catch {
      // ignore if already stopped
    }
  }

  async stop(): Promise<void> {
    this.active = false;
    if (this.flushTimer !== null) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    await this.flushPending();

    try {
      this.proc?.disconnect();
    } catch {
      // ignore
    }
    this.proc = null;

    if (this.ctx) {
      await this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.sysStream) {
      this.sysStream.getTracks().forEach((t) => t.stop());
      this.sysStream = null;
    }
  }
}
