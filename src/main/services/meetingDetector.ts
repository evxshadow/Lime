import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MIC_REGISTRY_KEY =
  'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone';

export const MEETING_APPS: Record<string, string> = {
  'zoom.exe': 'Zoom',
  'teams.exe': 'Microsoft Teams',
  'ms-teams.exe': 'Microsoft Teams',
  'ms-teams_modulehost.exe': 'Microsoft Teams',
  'webex.exe': 'Webex',
  'ciscocollabhost.exe': 'Webex',
  'discord.exe': 'Discord',
  'whatsapp.exe': 'WhatsApp',
  'whatsapp.root.exe': 'WhatsApp',
  'phoneexperiencehost.exe': 'Phone Link',
};

const BROWSER_APPS: Record<string, string> = {
  'chrome.exe': 'Browser Call (Chrome)',
  'msedge.exe': 'Browser Call (Edge)',
  'brave.exe': 'Browser Call (Brave)',
  'firefox.exe': 'Browser Call (Firefox)',
};

const IGNORED_APPS = new Set([
  'lime.exe',
  'electron.exe',
  'lemon.exe',
  'obs64.exe',
  'obs32.exe',
  'audacity.exe',
  'soundrecorder.exe',
  'mmsys.cpl',
]);

export interface ActiveMicApp {
  processName: string;
  displayName: string;
  isUsingMic: boolean;
}

export function extractProcessNameFromRegistryKey(keyPath: string): string | null {
  const lower = keyPath.toLowerCase();
  if (lower.includes('\\nonpackaged\\')) {
    const encoded = keyPath.split('\\').pop() ?? '';
    const segments = encoded.split('#');
    const exeName = (segments[segments.length - 1] ?? '').toLowerCase();
    return exeName || null;
  }
  const familyName = (keyPath.split('\\').pop() ?? '').toLowerCase();
  if (!familyName || familyName === 'nonpackaged') return null;
  const withoutHash = familyName.split('_')[0] ?? familyName;
  const appPart = withoutHash.split('.').pop() ?? withoutHash;
  for (const exe of Object.keys(MEETING_APPS)) {
    const base = exe.replace('.exe', '');
    if (appPart.includes(base) || base.includes(appPart)) {
      return exe;
    }
  }
  return null;
}

export function parseMicRegistryOutput(stdout: string): ActiveMicApp[] {
  const results: ActiveMicApp[] = [];
  let currentKey = '';
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    if (/^HKEY_/i.test(line)) {
      currentKey = line.trim();
      continue;
    }
    const match = line.match(/^\s+LastUsedTimeStop\s+REG_QWORD\s+(\S+)/i);
    if (!match) continue;
    const isUsingMic = parseInt(match[1], 16) === 0;
    const proc = extractProcessNameFromRegistryKey(currentKey);
    if (!proc || IGNORED_APPS.has(proc)) continue;
    const displayName = MEETING_APPS[proc] ?? BROWSER_APPS[proc];
    if (!displayName) continue;
    results.push({ processName: proc, displayName, isUsingMic });
  }
  return results;
}

export class MeetingDetectorService {
  private pollTimer: NodeJS.Timeout | null = null;
  private confirmTimer: NodeJS.Timeout | null = null;
  private enabled = false;
  private isRecording = false;
  private detectedProcess: string | null = null;
  private detectedAppName: string | null = null;
  private dismissedProcesses = new Set<string>();
  private endPromptFired = false;

  private callbacks: {
    onMeetingDetected: (appName: string, processName: string) => void;
    onMeetingEnded: (appName: string) => void;
  };

  constructor(callbacks: {
    onMeetingDetected: (appName: string, processName: string) => void;
    onMeetingEnded: (appName: string) => void;
  }) {
    this.callbacks = callbacks;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled && !this.pollTimer) {
      this.pollTimer = setInterval(() => void this.poll(), 1500);
    } else if (!enabled && this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
      this.clearConfirm();
    }
  }

  setRecordingState(recording: boolean): void {
    this.isRecording = recording;
    this.endPromptFired = false;
    if (!recording) {
      this.detectedProcess = null;
      this.detectedAppName = null;
    }
  }

  dismissCurrent(): void {
    if (this.detectedProcess) {
      this.dismissedProcesses.add(this.detectedProcess);
    }
    this.detectedProcess = null;
    this.detectedAppName = null;
    this.clearConfirm();
  }

  stop(): void {
    this.setEnabled(false);
  }

  private clearConfirm(): void {
    if (this.confirmTimer) {
      clearTimeout(this.confirmTimer);
      this.confirmTimer = null;
    }
  }

  private async poll(): Promise<void> {
    if (!this.enabled || process.platform !== 'win32') return;
    try {
      const { stdout } = await execFileAsync('reg', ['query', MIC_REGISTRY_KEY, '/s'], {
        timeout: 4000,
        windowsHide: true,
      });
      const entries = parseMicRegistryOutput(stdout);
      const active = entries.filter((e) => e.isUsingMic);
      const activeProcs = new Set(active.map((a) => a.processName));

      // Clear dismissed apps once they stop using the mic
      for (const proc of [...this.dismissedProcesses]) {
        if (!activeProcs.has(proc)) {
          this.dismissedProcesses.delete(proc);
        }
      }

      if (this.isRecording) {
        if (this.detectedProcess && !activeProcs.has(this.detectedProcess) && !this.endPromptFired) {
          this.endPromptFired = true;
          this.callbacks.onMeetingEnded(this.detectedAppName ?? 'Meeting');
        }
        return;
      }

      // Prefer dedicated meeting apps over generic browser entries
      const candidate =
        active.find((a) => !this.dismissedProcesses.has(a.processName) && Boolean(MEETING_APPS[a.processName])) ??
        active.find((a) => !this.dismissedProcesses.has(a.processName));

      if (!candidate) {
        this.detectedProcess = null;
        this.detectedAppName = null;
        this.clearConfirm();
        return;
      }

      if (this.detectedProcess === candidate.processName) return;

      this.detectedProcess = candidate.processName;
      this.detectedAppName = candidate.displayName;
      this.clearConfirm();

      // 1.5-second debounce so call notifications appear promptly without false positives
      this.confirmTimer = setTimeout(() => {
        if (!this.isRecording && this.detectedProcess === candidate.processName) {
          this.callbacks.onMeetingDetected(candidate.displayName, candidate.processName);
        }
      }, 1500);
    } catch {
      // ignore transient reg query failure
    }
  }
}
