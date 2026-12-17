import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, screen } from 'electron';
import type { FloatingWidgetMode, FloatingWidgetState } from '../../shared/types';

const WM_MOUSEACTIVATE = 0x0021;
const WM_LBUTTONDOWN = 0x0201;

const MODE_BOUNDS: Record<FloatingWidgetMode, { width: number; height: number }> = {
  hidden: { width: 320, height: 52 },
  listening_dictate: { width: 320, height: 54 },
  listening_ask: { width: 340, height: 54 },
  processing: { width: 290, height: 48 },
  response: { width: 430, height: 245 },
  meeting_prompt: { width: 340, height: 52 },
  meeting_recording: { width: 370, height: 52 },
  meeting_end_prompt: { width: 340, height: 52 },
  toast: { width: 340, height: 48 },
};

export function shouldSuppressToast(currentMode: FloatingWidgetMode, force: boolean): boolean {
  return !force && currentMode === 'meeting_recording';
}

export class FloatingWidgetController {
  private win: BrowserWindow | null = null;
  private state: FloatingWidgetState = { mode: 'hidden' };
  private toastTimer: NodeJS.Timeout | null = null;

  create(preloadPath: string, urlOrFile: { devUrl?: string; htmlFile?: string }): BrowserWindow {
    const primary = screen.getPrimaryDisplay();
    const bounds = this.boundsForMode(primary, 'hidden');

    this.win = new BrowserWindow({
      ...bounds,
      frame: false,
      thickFrame: false,
      roundedCorners: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: true,
      minimizable: false,
      maximizable: false,
      minWidth: 1,
      minHeight: 1,
      movable: false,
      focusable: false,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });

    this.win.setAlwaysOnTop(true, 'screen-saver');
    this.win.setIgnoreMouseEvents(false);

    if (process.platform === 'win32') {
      this.win.hookWindowMessage(WM_MOUSEACTIVATE, (_wParam, lParam) => {
        const win = this.win;
        if (!win || win.isDestroyed() || lParam.length < 4) return;
        const mouseMsg = lParam.readUInt32LE(0) >>> 16;
        if (mouseMsg !== WM_LBUTTONDOWN) return;
        try {
          const cursor = screen.getCursorScreenPoint();
          const b = win.getBounds();
          win.webContents.send('widget:click-fallback', {
            x: cursor.x - b.x,
            y: cursor.y - b.y,
          });
        } catch {
          // ignore
        }
      });
    }

    if (urlOrFile.devUrl) {
      void this.win.loadURL(urlOrFile.devUrl);
    } else if (urlOrFile.htmlFile) {
      void this.win.loadFile(urlOrFile.htmlFile);
    }

    this.win.webContents.on('did-finish-load', () => {
      this.win?.webContents.send('widget:state', this.state);
    });

    return this.win;
  }

  getWindow(): BrowserWindow | null {
    return this.win;
  }

  getState(): FloatingWidgetState {
    return this.state;
  }

  setState(next: FloatingWidgetState): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    const wasHidden = this.state.mode === 'hidden';
    this.state = next;
    if (!this.win || this.win.isDestroyed()) return;

    if (next.mode === 'hidden') {
      this.win.webContents.send('widget:state', next);
      this.win.hide();
      return;
    }

    this.applyModeBounds(next.mode, wasHidden || !this.win.isVisible());
    this.win.setAlwaysOnTop(true, 'screen-saver');
    this.win.setIgnoreMouseEvents(false);
    this.win.webContents.send('widget:state', next);
    if (!this.win.isVisible()) {
      this.win.showInactive();
    }
  }

  setInteractive(_interactive: boolean): void {
    // Window bounds tightly wrap the pill itself; keep mouse events active whenever visible.
    if (!this.win || this.win.isDestroyed() || this.state.mode === 'hidden') return;
    this.win.setIgnoreMouseEvents(false);
  }

  showToast(
    title: string,
    subtitle?: string,
    tone: 'lime' | 'warn' | 'error' = 'lime',
    ms = 3600,
    force = false
  ): void {
    if (shouldSuppressToast(this.state.mode, force)) return;
    this.setState({ mode: 'toast', title, subtitle, toastTone: tone });
    this.toastTimer = setTimeout(() => {
      if (this.state.mode === 'toast') {
        this.setState({ mode: 'hidden' });
      }
    }, ms);
  }

  updateAudioLevel(level: number, micLevel?: number, systemLevel?: number): void {
    if (!this.win || this.win.isDestroyed() || !this.win.isVisible()) return;
    this.win.webContents.send('widget:level', { level, micLevel, systemLevel });
  }

  updateElapsed(elapsedSec: number): void {
    if (!this.win || this.win.isDestroyed() || !this.win.isVisible()) return;
    this.win.webContents.send('widget:elapsed', elapsedSec);
  }

  private boundsForMode(display: Electron.Display, mode: FloatingWidgetMode) {
    const wa = display.workArea;
    const size = MODE_BOUNDS[mode] ?? MODE_BOUNDS.listening_dictate;
    return {
      x: Math.round(wa.x + (wa.width - size.width) / 2),
      y: wa.y,
      width: size.width,
      height: size.height,
    };
  }

  private applyModeBounds(mode: FloatingWidgetMode, pickCursorDisplay: boolean): void {
    if (!this.win || this.win.isDestroyed()) return;
    try {
      const isMeetingMode =
        mode === 'meeting_prompt' || mode === 'meeting_recording' || mode === 'meeting_end_prompt';
      const display = isMeetingMode
        ? screen.getPrimaryDisplay()
        : pickCursorDisplay
          ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
          : screen.getDisplayMatching(this.win.getBounds());
      const target = this.boundsForMode(display, mode);
      const cur = this.win.getBounds();
      if (
        cur.x !== target.x ||
        cur.y !== target.y ||
        cur.width !== target.width ||
        cur.height !== target.height
      ) {
        this.win.setBounds(target, false);
      }
    } catch {
      // ignore
    }
  }

  dispose(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.win && !this.win.isDestroyed()) {
      this.win.close();
    }
    this.win = null;
  }
}

export function resolveIconPath(appPath: string, filename: string): string {
  const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? '';
  const candidates = [
    path.join(resPath, 'app.asar.unpacked', 'resources', filename),
    path.join(resPath, 'resources', filename),
    path.join(appPath, 'resources', filename),
    path.resolve(__dirname, '../../../resources', filename),
  ];
  for (const c of candidates) {
    if (c && !c.includes('app.asar' + path.sep + 'resources') && fs.existsSync(c)) return c;
  }
  return candidates[2];
}
