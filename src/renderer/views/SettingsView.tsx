import React, { useEffect, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import type { LimeSettings } from '../../shared/types';

interface SettingsViewProps {
  settings: LimeSettings;
  models: string[];
  onUpdateSettings: (patch: Partial<LimeSettings>) => void;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-xs font-medium text-[var(--lime-text-secondary)] px-1">{title}</h2>
      <div className="rounded-[16px] bg-[var(--lime-surface)] border border-[var(--lime-border)] divide-y divide-[var(--lime-border)]">
        {children}
      </div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-3 flex items-center justify-between gap-4">
      <span className="text-[13px] font-medium shrink-0">{label}</span>
      <div className="flex items-center gap-2 min-w-0 justify-end">{children}</div>
    </div>
  );
}

function HotkeyRecorder({
  value,
  defaultKey,
  recording,
  onStartRecord,
  onCancelRecord,
  onReset,
}: {
  value: string;
  defaultKey: string;
  recording: boolean;
  onStartRecord: () => void;
  onCancelRecord: () => void;
  onReset: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="px-2.5 py-1 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono">
        {recording ? 'Press any key... (Esc cancels)' : value}
      </span>
      {recording ? (
        <button
          onClick={onCancelRecord}
          className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-medium"
        >
          Cancel
        </button>
      ) : (
        <button
          onClick={onStartRecord}
          className="px-2.5 py-1 rounded-lg bg-[var(--lime-tan)] hover:opacity-90 text-xs font-medium"
        >
          Map key
        </button>
      )}
      {!recording && value !== defaultKey && (
        <button
          onClick={onReset}
          className="p-1.5 rounded-lg hover:bg-[var(--lime-tint)] text-[var(--lime-text-secondary)]"
          title={`Reset to ${defaultKey}`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function SettingsView({ settings, models, onUpdateSettings }: SettingsViewProps) {
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [glossaryDraft, setGlossaryDraft] = useState(settings.dealGlossary);
  const [savedToast, setSavedToast] = useState(false);
  const [recordingField, setRecordingField] = useState<'dictateHotkey' | 'askHotkey' | null>(null);

  useEffect(() => {
    setGlossaryDraft(settings.dealGlossary);
  }, [settings.dealGlossary]);

  useEffect(() => {
    void navigator.mediaDevices
      ?.enumerateDevices()
      .then((devs) => setMics(devs.filter((d) => d.kind === 'audioinput')))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    return () => {
      void window.lime.cancelHotkeyRecord();
    };
  }, []);

  const pickDir = async (field: 'artifactsDir' | 'meetingsDir', title: string) => {
    const picked = await window.lime.pickFolder(title, settings[field]);
    if (picked) onUpdateSettings({ [field]: picked });
  };

  const handleRecordHotkey = async (field: 'dictateHotkey' | 'askHotkey') => {
    setRecordingField(field);
    try {
      const res = await window.lime.startHotkeyRecord();
      if (res?.hotkey) {
        onUpdateSettings({ [field]: res.hotkey });
      }
    } finally {
      setRecordingField(null);
    }
  };

  const handleCancelRecord = async () => {
    await window.lime.cancelHotkeyRecord();
    setRecordingField(null);
  };

  const modelChoices = Array.from(
    new Set([settings.chatModel, settings.fastModel, settings.visionModel, settings.notesModel, ...models].filter(Boolean))
  );

  const saveGlossary = () => {
    onUpdateSettings({ dealGlossary: glossaryDraft });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1600);
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-2xl mx-auto space-y-6 pb-8">
        <h1 className="font-serif-display text-2xl font-medium">Settings</h1>

        <Section title="Storage">
          <Row label="Artifacts folder">
            <input
              value={settings.artifactsDir}
              onChange={(e) => onUpdateSettings({ artifactsDir: e.target.value })}
              className="w-64 px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
            />
            <button
              onClick={() => void pickDir('artifactsDir', 'Artifacts Folder')}
              className="px-3 py-1.5 rounded-lg bg-[var(--lime-tan)] text-xs font-medium"
            >
              Browse
            </button>
          </Row>
          <Row label="Meetings folder">
            <input
              value={settings.meetingsDir}
              onChange={(e) => onUpdateSettings({ meetingsDir: e.target.value })}
              className="w-64 px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
            />
            <button
              onClick={() => void pickDir('meetingsDir', 'Meetings Folder')}
              className="px-3 py-1.5 rounded-lg bg-[var(--lime-tan)] text-xs font-medium"
            >
              Browse
            </button>
          </Row>
        </Section>

        <Section title="Shortcuts & Audio">
          <Row label="Dictate key">
            <HotkeyRecorder
              value={settings.dictateHotkey}
              defaultKey="RightAlt"
              recording={recordingField === 'dictateHotkey'}
              onStartRecord={() => void handleRecordHotkey('dictateHotkey')}
              onCancelRecord={() => void handleCancelRecord()}
              onReset={() => onUpdateSettings({ dictateHotkey: 'RightAlt' })}
            />
          </Row>
          <Row label="Ask key">
            <HotkeyRecorder
              value={settings.askHotkey}
              defaultKey="Ctrl+Shift+Space"
              recording={recordingField === 'askHotkey'}
              onStartRecord={() => void handleRecordHotkey('askHotkey')}
              onCancelRecord={() => void handleCancelRecord()}
              onReset={() => onUpdateSettings({ askHotkey: 'Ctrl+Shift+Space' })}
            />
          </Row>
          <Row label="Trigger mode">
            <select
              value={settings.hotkeyMode}
              onChange={(e) => onUpdateSettings({ hotkeyMode: e.target.value as 'hold' | 'toggle' })}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs"
            >
              <option value="hold">Hold (quick tap latches)</option>
              <option value="toggle">Toggle</option>
            </select>
          </Row>
          <Row label="Dictation language">
            <select
              value={settings.dictationLanguage}
              onChange={(e) => onUpdateSettings({ dictationLanguage: e.target.value as 'en' | 'auto' })}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs"
            >
              <option value="en">English (fast, no drift)</option>
              <option value="auto">Auto (EN + HE)</option>
            </select>
          </Row>
          <Row label="Use deal glossary in dictation">
            <input
              type="checkbox"
              checked={settings.useGlossaryInDictation}
              onChange={(e) => onUpdateSettings({ useGlossaryInDictation: e.target.checked })}
            />
          </Row>
          <Row label="Include screen in Ask">
            <input
              type="checkbox"
              checked={settings.askIncludeScreen}
              onChange={(e) => onUpdateSettings({ askIncludeScreen: e.target.checked })}
            />
          </Row>
          <Row label="Microphone">
            <select
              value={settings.micDeviceId}
              onChange={(e) => onUpdateSettings({ micDeviceId: e.target.value })}
              className="max-w-[260px] px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs"
            >
              <option value="default">System default</option>
              {mics.map((m) => (
                <option key={m.deviceId} value={m.deviceId}>
                  {m.label || m.deviceId.slice(0, 12)}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Auto-paste dictation">
            <input
              type="checkbox"
              checked={settings.autoPasteDictation}
              onChange={(e) => onUpdateSettings({ autoPasteDictation: e.target.checked })}
            />
          </Row>
          <Row label="Restore clipboard">
            <input
              type="checkbox"
              checked={settings.preserveClipboard}
              onChange={(e) => onUpdateSettings({ preserveClipboard: e.target.checked })}
            />
          </Row>
        </Section>

        <Section title="Models & GPU">
          <Row label="Unload VRAM">
            <select
              value={settings.gpuUnloadMode}
              onChange={(e) =>
                onUpdateSettings({
                  gpuUnloadMode: e.target.value as 'immediate' | 'cooldown',
                  gpuCooldownSec: e.target.value === 'immediate' ? 0 : Math.max(30, settings.gpuCooldownSec || 60),
                })
              }
              className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs"
            >
              <option value="immediate">Immediate (0s)</option>
              <option value="cooldown">Cooldown</option>
            </select>
          </Row>
          {settings.gpuUnloadMode === 'cooldown' && (
            <Row label="Cooldown (seconds)">
              <input
                type="number"
                min={10}
                max={600}
                value={settings.gpuCooldownSec}
                onChange={(e) => onUpdateSettings({ gpuCooldownSec: Number(e.target.value) || 60 })}
                className="w-24 px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
              />
            </Row>
          )}
          <Row label="ComfyUI guard">
            <input
              type="checkbox"
              checked={settings.comfySafetyGuard}
              onChange={(e) => onUpdateSettings({ comfySafetyGuard: e.target.checked })}
            />
          </Row>
          <Row label="Dictation Whisper">
            <select
              value={settings.dictationWhisperModel}
              onChange={(e) =>
                onUpdateSettings({ dictationWhisperModel: e.target.value as 'large-v3-turbo' | 'large-v3' })
              }
              className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
            >
              <option value="large-v3-turbo">large-v3-turbo</option>
              <option value="large-v3">large-v3</option>
            </select>
          </Row>
          <Row label="Agent chat model">
            <select
              value={settings.chatModel}
              onChange={(e) => onUpdateSettings({ chatModel: e.target.value })}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
            >
              {modelChoices.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Meeting notes model">
            <select
              value={settings.notesModel}
              onChange={(e) => onUpdateSettings({ notesModel: e.target.value })}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
            >
              {modelChoices.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Screen vision model">
            <select
              value={settings.visionModel}
              onChange={(e) => onUpdateSettings({ visionModel: e.target.value })}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
            >
              {modelChoices.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Ollama path">
            <input
              value={settings.ollamaPath}
              onChange={(e) => onUpdateSettings({ ollamaPath: e.target.value })}
              className="w-72 px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
            />
          </Row>
          <Row label="Python path">
            <input
              value={settings.pythonPath}
              onChange={(e) => onUpdateSettings({ pythonPath: e.target.value })}
              className="w-72 px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
            />
          </Row>
        </Section>

        <Section title="Meetings">
          <Row label="Auto-detect calls">
            <input
              type="checkbox"
              checked={settings.meetingDetectionEnabled}
              onChange={(e) => onUpdateSettings({ meetingDetectionEnabled: e.target.checked })}
            />
          </Row>
          <Row label="Auto-process on Stop">
            <input
              type="checkbox"
              checked={settings.autoProcessMeetings}
              onChange={(e) => onUpdateSettings({ autoProcessMeetings: e.target.checked })}
            />
          </Row>
          <Row label="Export .docx">
            <input
              type="checkbox"
              checked={settings.autoExportDocx}
              onChange={(e) => onUpdateSettings({ autoExportDocx: e.target.checked })}
            />
          </Row>
          <Row label="Update 00_MASTER_INDEX.md">
            <input
              type="checkbox"
              checked={settings.updateMasterIndex}
              onChange={(e) => onUpdateSettings({ updateMasterIndex: e.target.checked })}
            />
          </Row>
          <Row label="Audio health check">
            <input
              type="checkbox"
              checked={settings.audioHealthCheckEnabled}
              onChange={(e) => onUpdateSettings({ audioHealthCheckEnabled: e.target.checked })}
            />
          </Row>
          <div className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium">Glossary</span>
              <button
                onClick={saveGlossary}
                className="px-2.5 py-1 rounded-lg bg-[var(--lime-tan)] text-xs font-medium flex items-center gap-1"
              >
                <Save className="w-3 h-3" /> {savedToast ? 'Saved' : 'Save'}
              </button>
            </div>
            <textarea
              rows={3}
              value={glossaryDraft}
              onChange={(e) => setGlossaryDraft(e.target.value)}
              className="w-full p-2.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
            />
          </div>
        </Section>

        <Section title="Appearance">
          <Row label="Theme">
            <select
              value={settings.theme}
              onChange={(e) => onUpdateSettings({ theme: e.target.value as 'light' | 'dark' | 'system' })}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs"
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="system">System</option>
            </select>
          </Row>
          <Row label="Minimize to tray">
            <input
              type="checkbox"
              checked={settings.minimizeToTray}
              onChange={(e) => onUpdateSettings({ minimizeToTray: e.target.checked })}
            />
          </Row>
          <Row label="Launch at login">
            <input
              type="checkbox"
              checked={settings.launchAtStartup}
              onChange={(e) => onUpdateSettings({ launchAtStartup: e.target.checked })}
            />
          </Row>
        </Section>
      </div>
    </div>
  );
}
