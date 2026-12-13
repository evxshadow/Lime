const TARGET_SAMPLE_RATE = 16000;

/**
 * Linear-interpolation downsampler to 16 kHz mono Int16 PCM.
 * Avoids aliasing/choppiness compared to coarse block averaging.
 */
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
  const newLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.floor(srcPos);
    const idx1 = Math.min(input.length - 1, idx0 + 1);
    const frac = srcPos - idx0;
    const sample = input[idx0] * (1 - frac) + input[idx1] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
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

const WORKLET_CODE = `
class LimePcmProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      // Copy frame on audio thread before transferring
      const copy = new Float32Array(input[0]);
      this.port.postMessage(copy, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor('lime-pcm-processor', LimePcmProcessor);
`;

/**
 * Real-time microphone capture for Dictate & Ask Lime hotkeys (0% GPU usage).
 * Uses AudioWorkletNode on the dedicated audio thread + sessionId abort guards
 * so rapid tap/cancel never leaks zombie microphone streams.
 */
export class VoiceCaptureEngine {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private fallbackProc: ScriptProcessorNode | null = null;
  private chunks: Int16Array[] = [];
  private startedAt = 0;
  private lastLevelPush = 0;
  private active = false;
  private sessionId = 0;

  get isRecording(): boolean {
    return this.active;
  }

  async start(micDeviceId?: string): Promise<void> {
    if (this.active) return;
    const mySession = ++this.sessionId;
    this.chunks = [];
    this.startedAt = Date.now();
    this.active = true;

    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: true,
      autoGainControl: false,
      ...(micDeviceId && micDeviceId !== 'default' ? { deviceId: { exact: micDeviceId } } : {}),
    };

    const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
    if (!this.active || mySession !== this.sessionId) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;

    const ctx = new AudioContext();
    if (!this.active || mySession !== this.sessionId) {
      await ctx.close().catch(() => undefined);
      stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
      return;
    }
    this.ctx = ctx;

    const source = ctx.createMediaStreamSource(stream);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    const sr = ctx.sampleRate;

    const handleSamples = (input: Float32Array) => {
      if (!this.active || mySession !== this.sessionId) return;
      this.chunks.push(downsampleToInt16(input, sr));
      const now = Date.now();
      if (now - this.lastLevelPush >= 65) {
        this.lastLevelPush = now;
        const rms = Math.min(1, calcRms(input) * 4.5);
        window.lime.reportAudioLevel(rms);
      }
    };

    try {
      const blobUrl = URL.createObjectURL(new Blob([WORKLET_CODE], { type: 'application/javascript' }));
      try {
        await ctx.audioWorklet.addModule(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
      if (!this.active || mySession !== this.sessionId) {
        await this.cleanupNodes();
        return;
      }
      const node = new AudioWorkletNode(ctx, 'lime-pcm-processor');
      node.port.onmessage = (ev: MessageEvent<Float32Array>) => {
        if (ev.data) handleSamples(ev.data);
      };
      this.workletNode = node;
      source.connect(node);
      node.connect(mute);
      mute.connect(ctx.destination);
    } catch {
      // Fallback if AudioWorklet is unavailable
      if (!this.active || mySession !== this.sessionId) {
        await this.cleanupNodes();
        return;
      }
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      this.fallbackProc = proc;
      proc.onaudioprocess = (ev) => handleSamples(ev.inputBuffer.getChannelData(0));
      source.connect(proc);
      proc.connect(mute);
      mute.connect(ctx.destination);
    }
  }

  private async cleanupNodes(): Promise<void> {
    try {
      this.workletNode?.port.close();
      this.workletNode?.disconnect();
    } catch {
      // ignore
    }
    this.workletNode = null;

    try {
      this.fallbackProc?.disconnect();
    } catch {
      // ignore
    }
    this.fallbackProc = null;

    if (this.ctx) {
      await this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
  }

  async stop(): Promise<{ pcm16: ArrayBuffer; sampleRate: number; durationMs: number }> {
    this.active = false;
    this.sessionId += 1;
    const durationMs = Math.max(0, Date.now() - this.startedAt);

    await this.cleanupNodes();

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
 * AND user microphone, drops video tracks immediately so no screen-share border stays visible,
 * mixes to 16 kHz mono PCM16, and streams chunks to crash-safe WAV recorder.
 */
export class MeetingAudioEngine {
  private micStream: MediaStream | null = null;
  private sysStream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private proc: ScriptProcessorNode | null = null;
  private active = false;
  private sessionId = 0;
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
    const mySession = ++this.sessionId;
    this.active = true;
    this.pendingChunks = [];

    const micConstraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(micDeviceId && micDeviceId !== 'default' ? { deviceId: { exact: micDeviceId } } : {}),
    };
    const micStream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints, video: false });
    if (!this.active || mySession !== this.sessionId) {
      micStream.getTracks().forEach((t) => t.stop());
      return { hasSystemAudio: false };
    }
    this.micStream = micStream;

    let hasSystemAudio = false;
    try {
      const prep = await window.lime.prepareMeetingAudioCapture();
      if (prep.success && this.active && mySession === this.sessionId) {
        const display = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
        for (const vt of display.getVideoTracks()) {
          vt.stop();
          display.removeTrack(vt);
        }
        if (!this.active || mySession !== this.sessionId) {
          display.getTracks().forEach((t) => t.stop());
          return { hasSystemAudio: false };
        }
        if (display.getAudioTracks().length > 0) {
          this.sysStream = display;
          hasSystemAudio = true;
        }
      }
    } catch {
      hasSystemAudio = false;
    }

    if (!this.active || mySession !== this.sessionId) {
      await this.stop();
      return { hasSystemAudio: false };
    }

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
      if (!this.active || mySession !== this.sessionId) return;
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
    this.sessionId += 1;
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
