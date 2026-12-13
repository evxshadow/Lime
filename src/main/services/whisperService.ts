import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { AudioHealthReport, LimeSettings } from '../../shared/types';
import type { GpuLeaseManager } from './gpuManager';

export interface WhisperSegment {
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export interface WhisperResult {
  ok: boolean;
  text: string;
  language: string;
  durationSec: number;
  segments: WhisperSegment[];
  speakers: string[];
  audioHealth: AudioHealthReport;
  transcriptMdPath?: string | null;
  diarizeError?: string | null;
  elapsedSec: number;
  whisperSec?: number;
  diarizeSec?: number;
}

export function resolveWorkerPath(appPath: string): string {
  const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? '';
  // Check app.asar.unpacked FIRST so external python.exe gets a real filesystem path when packaged
  const candidates = [
    path.join(resPath, 'app.asar.unpacked', 'workers', 'lime_whisper.py'),
    path.join(resPath, 'workers', 'lime_whisper.py'),
    path.join(appPath, 'workers', 'lime_whisper.py'),
    path.resolve(__dirname, '../../../workers/lime_whisper.py'),
  ];
  for (const c of candidates) {
    if (c && !c.includes('app.asar' + path.sep + 'workers') && fs.existsSync(c)) return c;
  }
  return candidates[2];
}

export class WhisperService {
  private gpu: GpuLeaseManager;
  private getSettings: () => LimeSettings;
  private workerScriptPath: string;

  constructor(gpu: GpuLeaseManager, getSettings: () => LimeSettings, workerScriptPath: string) {
    this.gpu = gpu;
    this.getSettings = getSettings;
    this.workerScriptPath = workerScriptPath;
  }

  async transcribeFast(audioPath: string, opts?: { model?: string; language?: string }): Promise<WhisperResult> {
    const settings = this.getSettings();
    const model = opts?.model ?? settings.dictationWhisperModel;
    const effectiveLang =
      opts?.language ?? (settings.dictationLanguage && settings.dictationLanguage !== 'auto' ? settings.dictationLanguage : undefined);
    const useGlossary = settings.useGlossaryInDictation && Boolean(settings.dealGlossary);

    return this.gpu.runWithLease(`Whisper Fast (${model})`, () =>
      this.runWorker([
        '--mode', 'fast',
        '--input', audioPath,
        '--model', model,
        ...(effectiveLang ? ['--language', effectiveLang] : []),
        ...(useGlossary ? ['--glossary', settings.dealGlossary] : []),
      ])
    );
  }

  async transcribeMeeting(params: {
    audioPath: string;
    title: string;
    transcriptOutPath: string;
    noDiarize?: boolean;
  }): Promise<WhisperResult> {
    const settings = this.getSettings();
    return this.gpu.runWithLease('Dual-GPU Meeting (Whisper large-v3 + pyannote)', () =>
      this.runWorker([
        '--mode', 'meeting',
        '--input', params.audioPath,
        '--title', params.title,
        '--transcript-out', params.transcriptOutPath,
        ...(settings.dealGlossary ? ['--glossary', settings.dealGlossary] : []),
        ...(params.noDiarize ? ['--no-diarize'] : []),
      ])
    );
  }

  private runWorker(args: string[]): Promise<WhisperResult> {
    const settings = this.getSettings();
    const pythonExe = settings.pythonPath;
    if (!fs.existsSync(pythonExe)) {
      return Promise.reject(new Error(`Python venv not found at ${pythonExe}. Check Settings -> Python Path.`));
    }
    if (!fs.existsSync(this.workerScriptPath)) {
      return Promise.reject(new Error(`Lime Whisper worker not found at ${this.workerScriptPath}`));
    }

    return new Promise<WhisperResult>((resolve, reject) => {
      const child = spawn(pythonExe, [this.workerScriptPath, ...args], {
        windowsHide: true,
        env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
      });

      let stdout = '';
      let stderr = '';

      child.stdout.on('data', (d: Buffer) => {
        stdout += d.toString('utf8');
      });
      child.stderr.on('data', (d: Buffer) => {
        stderr += d.toString('utf8');
      });
      child.on('error', (err) => reject(err));
      child.on('close', (code) => {
        const lines = stdout
          .trim()
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        const lastJsonLine = [...lines].reverse().find((l) => l.startsWith('{') && l.endsWith('}'));
        if (code !== 0 || !lastJsonLine) {
          reject(
            new Error(
              `Whisper worker failed (exit ${code}): ${(stderr || stdout).slice(-600).trim()}`
            )
          );
          return;
        }
        try {
          const parsed = JSON.parse(lastJsonLine) as WhisperResult;
          if (!parsed.ok) {
            reject(new Error(`Whisper worker reported failure: ${lastJsonLine}`));
            return;
          }
          resolve(parsed);
        } catch (err) {
          reject(new Error(`Failed to parse Whisper worker JSON: ${String(err)}`));
        }
      });
    });
  }
}
