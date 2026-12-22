import { execFile, spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { GpuDeviceStatus, GpuSystemStatus, LimeSettings } from '../../shared/types';
import { resolveRecommendedContextLength } from '../../shared/contextWindow';

const execFileAsync = promisify(execFile);

const OLLAMA_URL = 'http://127.0.0.1:11434';
const COMFY_PORTS = [8188, 8189];

export class GpuLeaseManager {
  private queue: Promise<void> = Promise.resolve();
  private queueDepth = 0;
  private activeJob: string | null = null;
  private ollamaProc: ChildProcess | null = null;
  private startedOllamaByLime = false;
  private cooldownTimer: NodeJS.Timeout | null = null;
  private lastUnloadedAt: string | null = null;
  private cachedTotalVramMib = 0;
  private onStatusChange?: (status: GpuSystemStatus) => void;
  private getSettings: () => LimeSettings;

  constructor(getSettings: () => LimeSettings, onStatusChange?: (status: GpuSystemStatus) => void) {
    this.getSettings = getSettings;
    this.onStatusChange = onStatusChange;
  }

  async runWithLease<T>(label: string, fn: () => Promise<T>, opts?: { autoUnloadAfter?: boolean }): Promise<T> {
    if (this.cooldownTimer) {
      clearTimeout(this.cooldownTimer);
      this.cooldownTimer = null;
    }

    this.queueDepth += 1;
    let release!: () => void;
    const next = new Promise<void>((r) => {
      release = r;
    });
    const prev = this.queue;
    this.queue = prev.then(() => next);

    await prev;
    this.activeJob = label;
    void this.emitStatus();

    try {
      return await fn();
    } finally {
      this.activeJob = null;
      this.queueDepth = Math.max(0, this.queueDepth - 1);
      release();

      const shouldUnload = opts?.autoUnloadAfter ?? true;
      if (shouldUnload && this.queueDepth === 0) {
        const settings = this.getSettings();
        if (settings.gpuUnloadMode === 'immediate' || settings.gpuCooldownSec <= 0) {
          await this.unloadAllModels();
        } else {
          this.cooldownTimer = setTimeout(() => {
            if (!this.activeJob && this.queueDepth === 0) {
              void this.unloadAllModels();
            }
          }, settings.gpuCooldownSec * 1000);
        }
      }
      void this.emitStatus();
    }
  }

  async queryNvidiaSmi(): Promise<GpuDeviceStatus[]> {
    try {
      const { stdout } = await execFileAsync(
        'nvidia-smi',
        ['--query-gpu=index,name,memory.used,memory.free,memory.total', '--format=csv,noheader,nounits'],
        { timeout: 6000, windowsHide: true }
      );
      const devices: GpuDeviceStatus[] = [];
      for (const line of stdout.trim().split(/\r?\n/)) {
        const parts = line.split(',').map((p) => p.trim());
        if (parts.length === 5) {
          devices.push({
            index: Number(parts[0]),
            name: parts[1],
            usedMib: Number(parts[2]),
            freeMib: Number(parts[3]),
            totalMib: Number(parts[4]),
          });
        }
      }
      if (devices.length > 0) {
        this.cachedTotalVramMib = devices.reduce((sum, d) => sum + (d.totalMib || 0), 0);
      }
      return devices;
    } catch {
      return [];
    }
  }

  async checkComfyBusy(): Promise<{ busy: boolean; details: Record<number, { online: boolean; running: number; pending: number }> }> {
    const details: Record<number, { online: boolean; running: number; pending: number }> = {};
    let busy = false;
    for (const port of COMFY_PORTS) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 1500);
        const res = await fetch(`http://127.0.0.1:${port}/queue`, { signal: ctrl.signal });
        clearTimeout(t);
        if (res.ok) {
          const data = (await res.json()) as { queue_running?: unknown[]; queue_pending?: unknown[] };
          const running = Array.isArray(data.queue_running) ? data.queue_running.length : 0;
          const pending = Array.isArray(data.queue_pending) ? data.queue_pending.length : 0;
          details[port] = { online: true, running, pending };
          if (running > 0 || pending > 0) busy = true;
        } else {
          details[port] = { online: false, running: 0, pending: 0 };
        }
      } catch {
        details[port] = { online: false, running: 0, pending: 0 };
      }
    }
    return { busy, details };
  }

  async isOllamaOnline(): Promise<boolean> {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1500);
      const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: ctrl.signal });
      clearTimeout(t);
      return res.ok;
    } catch {
      return false;
    }
  }

  async getLoadedOllamaModels(): Promise<string[]> {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 2000);
      const res = await fetch(`${OLLAMA_URL}/api/ps`, { signal: ctrl.signal });
      clearTimeout(t);
      if (!res.ok) return [];
      const data = (await res.json()) as { models?: Array<{ name?: string; model?: string }> };
      return (data.models ?? []).map((m) => m.name || m.model || '').filter(Boolean);
    } catch {
      return [];
    }
  }

  async listLocalOllamaModels(): Promise<string[]> {
    // Try live API first
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1500);
      const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: ctrl.signal });
      clearTimeout(t);
      if (res.ok) {
        const data = (await res.json()) as { models?: Array<{ name: string }> };
        const names = (data.models ?? []).map((m) => m.name).filter(Boolean).sort();
        if (names.length > 0) return names;
      }
    } catch {
      // Offline fallback: read local manifests directory without starting Ollama!
    }

    const settings = this.getSettings();
    const libDir = path.join(settings.ollamaModelsDir, 'manifests', 'registry.ollama.ai', 'library');
    const found: string[] = [];
    if (fs.existsSync(libDir)) {
      for (const modelName of fs.readdirSync(libDir)) {
        const modelDir = path.join(libDir, modelName);
        if (!fs.statSync(modelDir).isDirectory()) continue;
        for (const tag of fs.readdirSync(modelDir)) {
          const tagPath = path.join(modelDir, tag);
          if (fs.statSync(tagPath).isFile()) {
            found.push(`${modelName}:${tag}`);
          }
        }
      }
    }
    return found.sort();
  }

  async getTotalVramMib(): Promise<number> {
    if (this.cachedTotalVramMib > 0) return this.cachedTotalVramMib;
    const devs = await this.queryNvidiaSmi();
    return devs.reduce((sum, d) => sum + (d.totalMib || 0), 0);
  }

  async ensureOllamaReady(): Promise<void> {
    const settings = this.getSettings();
    if (settings.comfySafetyGuard) {
      const comfy = await this.checkComfyBusy();
      if (comfy.busy) {
        throw new Error(
          'ComfyUI is actively rendering on GPU (ports 8188/8189). Waiting to protect your render — disable ComfyUI Safety Guard in Settings to override.'
        );
      }
    }

    if (await this.isOllamaOnline()) return;

    const exe = settings.ollamaPath;
    if (!fs.existsSync(exe)) {
      throw new Error(`Ollama executable not found at ${exe}. Update Ollama Path in Settings.`);
    }

    const totalVram = await this.getTotalVramMib();
    const defaultCtx = resolveRecommendedContextLength(
      settings.notesModel || settings.chatModel,
      totalVram,
      settings
    );

    this.ollamaProc = spawn(exe, ['serve'], {
      env: {
        ...process.env,
        OLLAMA_MODELS: settings.ollamaModelsDir,
        CUDA_VISIBLE_DEVICES: '1,0',
        OLLAMA_SCHED_SPREAD: '1',
        OLLAMA_FLASH_ATTENTION: '1',
        OLLAMA_KV_CACHE_TYPE: 'q8_0',
        OLLAMA_CONTEXT_LENGTH: String(defaultCtx),
        OLLAMA_KEEP_ALIVE: settings.gpuUnloadMode === 'immediate' ? '0' : `${settings.gpuCooldownSec}s`,
        OLLAMA_HOST: '127.0.0.1:11434',
      },
      windowsHide: true,
      stdio: 'ignore',
    });
    this.ollamaProc.unref();
    this.startedOllamaByLime = true;
    this.ollamaProc.on('exit', () => {
      this.ollamaProc = null;
      this.startedOllamaByLime = false;
    });

    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if (await this.isOllamaOnline()) return;
      await new Promise((r) => setTimeout(r, 350));
    }
    throw new Error('Ollama did not become ready on http://127.0.0.1:11434 within 20 seconds.');
  }

  async unloadAllModels(): Promise<GpuSystemStatus> {
    if (this.cooldownTimer) {
      clearTimeout(this.cooldownTimer);
      this.cooldownTimer = null;
    }

    try {
      const loaded = await this.getLoadedOllamaModels();
      for (const model of loaded) {
        try {
          await fetch(`${OLLAMA_URL}/api/generate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, keep_alive: 0, prompt: '' }),
          });
        } catch {
          // ignore per-model unload errors
        }
      }

      // If Lime spawned Ollama, shut down its full process tree cleanly so 0 MiB stays reserved
      if (this.startedOllamaByLime && this.ollamaProc && !this.activeJob) {
        const pid = this.ollamaProc.pid;
        this.ollamaProc = null;
        this.startedOllamaByLime = false;
        if (pid && process.platform === 'win32') {
          await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
            timeout: 5000,
            windowsHide: true,
          }).catch(() => undefined);
        }
      }

      this.lastUnloadedAt = new Date().toISOString();
    } catch {
      // ignore
    }

    const status = await this.getStatus();
    this.onStatusChange?.(status);
    return status;
  }

  async getStatus(): Promise<GpuSystemStatus> {
    const [gpus, comfy, ollamaRunning, loadedOllamaModels] = await Promise.all([
      this.queryNvidiaSmi(),
      this.checkComfyBusy(),
      this.isOllamaOnline(),
      this.getLoadedOllamaModels(),
    ]);
    return {
      gpus,
      activeJob: this.activeJob,
      queueDepth: this.queueDepth,
      ollamaRunning,
      loadedOllamaModels,
      comfyBusy: comfy.busy,
      comfyDetails: comfy.details,
      lastUnloadedAt: this.lastUnloadedAt,
    };
  }

  async emitStatus(): Promise<void> {
    if (!this.onStatusChange) return;
    const status = await this.getStatus();
    this.onStatusChange(status);
  }

  async dispose(): Promise<void> {
    await this.unloadAllModels();
  }
}
