import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { desktopCapturer, screen } from 'electron';
import type { ActiveWindowSnapshot } from '../../shared/types';
import { getForegroundWindowInfo } from './win32Native';

/**
 * Zero-VRAM Instant Context Capture:
 * Grabs foreground app info + display screenshot immediately (~10-40ms) on hotkey press
 * WITHOUT loading any GPU model, so context is preserved even if the user switches windows.
 */
export class ContextCaptureService {
  private snapshots = new Map<string, ActiveWindowSnapshot>();
  private captureDir: string;

  constructor() {
    this.captureDir = path.join(os.tmpdir(), 'lime-captures');
    fs.mkdirSync(this.captureDir, { recursive: true });
  }

  async captureNow(opts: { includeScreenshot: boolean }): Promise<{ captureId: string; snapshot: ActiveWindowSnapshot }> {
    const captureId = crypto.randomUUID();
    const fg = getForegroundWindowInfo();

    let screenshotPath: string | null = null;
    if (opts.includeScreenshot) {
      screenshotPath = await this.captureActiveDisplayJpeg(captureId);
    }

    const snapshot: ActiveWindowSnapshot = {
      title: fg.title,
      appName: fg.appName,
      processId: fg.processId,
      hwnd: fg.hwnd,
      capturedAt: new Date().toISOString(),
      screenshotPath,
      selectedText: null,
    };

    this.snapshots.set(captureId, snapshot);
    this.pruneOldSnapshots();
    return { captureId, snapshot };
  }

  getSnapshot(captureId: string): ActiveWindowSnapshot | null {
    return this.snapshots.get(captureId) ?? null;
  }

  async captureActiveDisplayJpeg(idPrefix = crypto.randomUUID()): Promise<string | null> {
    try {
      const cursor = screen.getCursorScreenPoint();
      const display = screen.getDisplayNearestPoint(cursor);
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1280, height: 720 },
      });
      if (sources.length === 0) return null;

      const matched =
        sources.find((s) => String(s.display_id) === String(display.id)) ?? sources[0];
      const jpeg = matched.thumbnail.toJPEG(82);
      if (!jpeg || jpeg.length === 0) return null;

      const filePath = path.join(this.captureDir, `cap-${idPrefix}.jpg`);
      fs.writeFileSync(filePath, jpeg);
      return filePath;
    } catch {
      return null;
    }
  }

  private pruneOldSnapshots(): void {
    if (this.snapshots.size <= 30) return;
    const keys = [...this.snapshots.keys()];
    for (const k of keys.slice(0, keys.length - 30)) {
      this.snapshots.delete(k);
    }
  }
}
