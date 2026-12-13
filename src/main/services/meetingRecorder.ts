import fs from 'node:fs';
import path from 'node:path';

export const WAV_SAMPLE_RATE = 16000;
export const WAV_CHANNELS = 1;
export const WAV_BITS_PER_SAMPLE = 16;

export function buildWavHeader(dataBytes: number, sampleRate = WAV_SAMPLE_RATE, channels = WAV_CHANNELS): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * (WAV_BITS_PER_SAMPLE / 8);
  const blockAlign = channels * (WAV_BITS_PER_SAMPLE / 8);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(WAV_BITS_PER_SAMPLE, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataBytes, 40);
  return header;
}

interface ActiveSession {
  meetingId: string;
  wavPath: string;
  fd: number;
  dataBytes: number;
  startedAtMs: number;
  micSamples: number;
  micRmsSumSq: number;
  sysSamples: number;
  sysRmsSumSq: number;
}

/**
 * Crash-safe streaming WAV recorder.
 * Serializes all file mutations via `opChain` and patches RIFF/data sizes on every append
 * so even an unexpected process crash leaves a valid, playable WAV file on disk.
 */
export class MeetingRecorder {
  private recordingsDir: string;
  private active: ActiveSession | null = null;
  private opChain: Promise<unknown> = Promise.resolve();

  constructor(recordingsDir: string) {
    this.recordingsDir = recordingsDir;
    fs.mkdirSync(recordingsDir, { recursive: true });
  }

  get activeMeetingId(): string | null {
    return this.active?.meetingId ?? null;
  }

  get isRecording(): boolean {
    return this.active !== null;
  }

  private enqueue<T>(op: () => Promise<T> | T): Promise<T> {
    const task = this.opChain.then(op);
    this.opChain = task.catch(() => undefined);
    return task;
  }

  start(meetingId: string): Promise<string> {
    return this.enqueue(() => {
      if (this.active) {
        throw new Error(`Already recording meeting ${this.active.meetingId}`);
      }
      fs.mkdirSync(this.recordingsDir, { recursive: true });
      const wavPath = path.join(this.recordingsDir, `meeting-${meetingId}.wav`);
      const fd = fs.openSync(wavPath, 'w');
      const header = buildWavHeader(0);
      fs.writeSync(fd, header, 0, header.length, 0);

      this.active = {
        meetingId,
        wavPath,
        fd,
        dataBytes: 0,
        startedAtMs: Date.now(),
        micSamples: 0,
        micRmsSumSq: 0,
        sysSamples: 0,
        sysRmsSumSq: 0,
      };
      return wavPath;
    });
  }

  append(pcm: Uint8Array, micRms?: number, sysRms?: number): Promise<{ durationSec: number; dataBytes: number }> {
    return this.enqueue(() => {
      if (!this.active) {
        throw new Error('No active meeting recording');
      }
      const buf = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
      if (buf.length > 0) {
        const writePos = 44 + this.active.dataBytes;
        fs.writeSync(this.active.fd, buf, 0, buf.length, writePos);
        this.active.dataBytes += buf.length;

        // Patch RIFF & data chunk sizes so WAV stays crash-safe
        const sizeBuf = Buffer.alloc(4);
        sizeBuf.writeUInt32LE(36 + this.active.dataBytes, 0);
        fs.writeSync(this.active.fd, sizeBuf, 0, 4, 4);
        sizeBuf.writeUInt32LE(this.active.dataBytes, 0);
        fs.writeSync(this.active.fd, sizeBuf, 0, 4, 40);
      }

      if (typeof micRms === 'number' && Number.isFinite(micRms)) {
        this.active.micSamples += 1;
        this.active.micRmsSumSq += micRms * micRms;
      }
      if (typeof sysRms === 'number' && Number.isFinite(sysRms)) {
        this.active.sysSamples += 1;
        this.active.sysRmsSumSq += sysRms * sysRms;
      }

      const durationSec = this.active.dataBytes / (WAV_SAMPLE_RATE * WAV_CHANNELS * 2);
      return { durationSec, dataBytes: this.active.dataBytes };
    });
  }

  finalize(): Promise<{
    meetingId: string;
    wavPath: string;
    durationSec: number;
    micRmsDb?: number;
    systemRmsDb?: number;
  } | null> {
    return this.enqueue(() => {
      if (!this.active) return null;
      const cur = this.active;
      this.active = null;
      try {
        const finalHeader = buildWavHeader(cur.dataBytes);
        fs.writeSync(cur.fd, finalHeader, 0, finalHeader.length, 0);
        fs.fsyncSync(cur.fd);
      } finally {
        fs.closeSync(cur.fd);
      }

      const durationSec = cur.dataBytes / (WAV_SAMPLE_RATE * WAV_CHANNELS * 2);
      const micRms = cur.micSamples > 0 ? Math.sqrt(cur.micRmsSumSq / cur.micSamples) : undefined;
      const sysRms = cur.sysSamples > 0 ? Math.sqrt(cur.sysRmsSumSq / cur.sysSamples) : undefined;
      const toDb = (v: number | undefined) =>
        v === undefined ? undefined : Math.round(20 * Math.log10(Math.max(v, 1e-6)) * 10) / 10;

      return {
        meetingId: cur.meetingId,
        wavPath: cur.wavPath,
        durationSec: Math.round(durationSec * 10) / 10,
        micRmsDb: toDb(micRms),
        systemRmsDb: toDb(sysRms),
      };
    });
  }
}
