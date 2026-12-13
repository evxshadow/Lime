import React, { useEffect, useState } from 'react';
import { Cpu, FolderOpen, Keyboard, Mic, Radio, Save, Sliders } from 'lucide-react';
import type { LimeSettings } from '../../shared/types';

interface SettingsViewProps {
  settings: LimeSettings;
  models: string[];
  onUpdateSettings: (patch: Partial<LimeSettings>) => void;
}

const HOTKEY_PRESETS = ['RightAlt', 'RightCtrl', 'Ctrl+Space', 'Ctrl+Shift+Space', 'Alt+Space', 'F9', 'F10', 'F12'];

export function SettingsView({ settings, models, onUpdateSettings }: SettingsViewProps) {
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [glossaryDraft, setGlossaryDraft] = useState(settings.dealGlossary);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    setGlossaryDraft(settings.dealGlossary);
  }, [settings.dealGlossary]);

  useEffect(() => {
    void navigator.mediaDevices
      ?.enumerateDevices()
      .then((devs) => setMics(devs.filter((d) => d.kind === 'audioinput')))
      .catch(() => undefined);
  }, []);

  const pickDir = async (field: 'artifactsDir' | 'meetingsDir', title: string) => {
    const picked = await window.lime.pickFolder(title, settings[field]);
    if (picked) onUpdateSettings({ [field]: picked });
  };

  const modelChoices = Array.from(
    new Set([settings.chatModel, settings.fastModel, settings.visionModel, settings.notesModel, ...models].filter(Boolean))
  );

  const saveGlossary = () => {
    onUpdateSettings({ dealGlossary: glossaryDraft });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Settings</h1>
        <p className="text-xs text-[var(--lime-muted)] mt-0.5">
          All settings are stored locally in `%APPDATA%\lime\lime.db`. Zero cloud accounts, zero telemetry.
        </p>
      </div>

      {/* Folders */}
      <section className="rounded-2xl bg-[var(--lime-surface)] border border-[var(--lime-border)] p-5 space-y-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <FolderOpen className="w-4 h-4 text-lime-400" /> Storage Folders
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Artifacts Folder</label>
            <div className="flex gap-2">
              <input
                value={settings.artifactsDir}
                onChange={(e) => onUpdateSettings({ artifactsDir: e.target.value })}
                className="flex-1 px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
              />
              <button
                onClick={() => void pickDir('artifactsDir', 'Choose Artifacts Folder')}
                className="px-3.5 py-2 rounded-xl bg-lime-500 text-[#0c110d] text-xs font-bold shrink-0"
              >
                Browse...
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Meetings Hub Folder (`YYYY-MM-DD_HHMM_Topic` + `00_MASTER_INDEX.md`)</label>
            <div className="flex gap-2">
              <input
                value={settings.meetingsDir}
                onChange={(e) => onUpdateSettings({ meetingsDir: e.target.value })}
                className="flex-1 px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
              />
              <button
                onClick={() => void pickDir('meetingsDir', 'Choose Meetings Folder')}
                className="px-3.5 py-2 rounded-xl bg-lime-500 text-[#0c110d] text-xs font-bold shrink-0"
              >
                Browse...
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* GPU & Local Models */}
      <section className="rounded-2xl bg-[var(--lime-surface)] border border-[var(--lime-border)] p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Cpu className="w-4 h-4 text-lime-400" /> Dual-GPU Management & Local Models
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-medium mb-1">VRAM Unload Policy (After Every Job)</label>
            <select
              value={settings.gpuUnloadMode}
              onChange={(e) =>
                onUpdateSettings({
                  gpuUnloadMode: e.target.value as 'immediate' | 'cooldown',
                  gpuCooldownSec: e.target.value === 'immediate' ? 0 : Math.max(30, settings.gpuCooldownSec || 60),
                })
              }
              className="w-full px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs"
            >
              <option value="immediate">Immediate (0s) — Free GPUs right after job finishes</option>
              <option value="cooldown">Cooldown — Keep warm briefly for rapid follow-ups</option>
            </select>
          </div>

          {settings.gpuUnloadMode === 'cooldown' && (
            <div>
              <label className="block text-xs font-medium mb-1">Idle Unload Cooldown (seconds)</label>
              <input
                type="number"
                min={10}
                max={600}
                value={settings.gpuCooldownSec}
                onChange={(e) => onUpdateSettings({ gpuCooldownSec: Number(e.target.value) || 60 })}
                className="w-full px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1">Fast Dictation Whisper Model</label>
            <select
              value={settings.dictationWhisperModel}
              onChange={(e) =>
                onUpdateSettings({ dictationWhisperModel: e.target.value as 'large-v3-turbo' | 'large-v3' })
              }
              className="w-full px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
            >
              <option value="large-v3-turbo">large-v3-turbo (Fastest, EN+HE)</option>
              <option value="large-v3">large-v3 (Max Accuracy, EN+HE)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Agent Chat Model (Ollama)</label>
            <select
              value={settings.chatModel}
              onChange={(e) => onUpdateSettings({ chatModel: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
            >
              {modelChoices.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Meeting Notes Model (Ollama)</label>
            <select
              value={settings.notesModel}
              onChange={(e) => onUpdateSettings({ notesModel: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
            >
              {modelChoices.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Screen Vision Model (Ask with Screen)</label>
            <select
              value={settings.visionModel}
              onChange={(e) => onUpdateSettings({ visionModel: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
            >
              {modelChoices.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={settings.comfySafetyGuard}
            onChange={(e) => onUpdateSettings({ comfySafetyGuard: e.target.checked })}
            className="accent-lime-500"
          />
          ComfyUI Safety Guard — Check ports 8188/8189 before loading Ollama so active renders are never interrupted
        </label>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[var(--lime-border)]">
          <div>
            <label className="block text-[11px] text-[var(--lime-muted)] mb-1">Ollama Executable Path</label>
            <input
              value={settings.ollamaPath}
              onChange={(e) => onUpdateSettings({ ollamaPath: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--lime-muted)] mb-1">WhisperX Python Venv Path</label>
            <input
              value={settings.pythonPath}
              onChange={(e) => onUpdateSettings({ pythonPath: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
            />
          </div>
        </div>
      </section>

      {/* Hotkeys & Audio */}
      <section className="rounded-2xl bg-[var(--lime-surface)] border border-[var(--lime-border)] p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Keyboard className="w-4 h-4 text-lime-400" /> Hotkeys & Audio Input (Hotkeys-Only)
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Dictate Hotkey</label>
            <select
              value={settings.dictateHotkey}
              onChange={(e) => onUpdateSettings({ dictateHotkey: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
            >
              {HOTKEY_PRESETS.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Ask Lime + Screen Hotkey</label>
            <select
              value={settings.askHotkey}
              onChange={(e) => onUpdateSettings({ askHotkey: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
            >
              {HOTKEY_PRESETS.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Trigger Mode</label>
            <select
              value={settings.hotkeyMode}
              onChange={(e) => onUpdateSettings({ hotkeyMode: e.target.value as 'hold' | 'toggle' })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs"
            >
              <option value="hold">Hold to Speak (Release to Process)</option>
              <option value="toggle">Press to Start / Press Again to Stop</option>
            </select>
          </div>
        </div>

        <div>
          <label className="flex items-center gap-1.5 text-xs font-medium mb-1">
            <Mic className="w-3.5 h-3.5 text-lime-400" /> Microphone Device
          </label>
          <select
            value={settings.micDeviceId}
            onChange={(e) => onUpdateSettings({ micDeviceId: e.target.value })}
            className="w-full px-3 py-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs"
          >
            <option value="default">Windows Default Microphone</option>
            {mics.map((m) => (
              <option key={m.deviceId} value={m.deviceId}>
                {m.label || `Mic (${m.deviceId.slice(0, 8)})`}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-5 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoPasteDictation}
              onChange={(e) => onUpdateSettings({ autoPasteDictation: e.target.checked })}
              className="accent-lime-500"
            />
            Auto-paste dictation into active window (Ctrl+V)
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.preserveClipboard}
              onChange={(e) => onUpdateSettings({ preserveClipboard: e.target.checked })}
              className="accent-lime-500"
            />
            Restore previous clipboard contents after pasting
          </label>
        </div>
      </section>

      {/* Meetings & Glossary */}
      <section className="rounded-2xl bg-[var(--lime-surface)] border border-[var(--lime-border)] p-5 space-y-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Radio className="w-4 h-4 text-lime-400" /> Automatic Meeting Pipeline & Deal Glossary
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.meetingDetectionEnabled}
              onChange={(e) => onUpdateSettings({ meetingDetectionEnabled: e.target.checked })}
              className="accent-lime-500"
            />
            Auto-detect calls (Zoom, Teams, WhatsApp, Browser) & show Start popup
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoProcessMeetings}
              onChange={(e) => onUpdateSettings({ autoProcessMeetings: e.target.checked })}
              className="accent-lime-500"
            />
            Automatically run Dual-GPU Whisper + pyannote + Notes on Stop
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoExportDocx}
              onChange={(e) => onUpdateSettings({ autoExportDocx: e.target.checked })}
              className="accent-lime-500"
            />
            Auto-export shareable Word (.docx)
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.updateMasterIndex}
              onChange={(e) => onUpdateSettings({ updateMasterIndex: e.target.checked })}
              className="accent-lime-500"
            />
            Update `00_MASTER_INDEX.md` in Meetings folder
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.audioHealthCheckEnabled}
              onChange={(e) => onUpdateSettings({ audioHealthCheckEnabled: e.target.checked })}
              className="accent-lime-500"
            />
            Audio Health Check (warn if loopback / remote voice is missing)
          </label>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-medium">Custom Glossary (improves names, acronyms & deal terms)</label>
            <button
              onClick={saveGlossary}
              className="px-2.5 py-1 rounded-lg bg-lime-500/15 border border-lime-500/40 text-lime-300 text-[11px] font-semibold flex items-center gap-1"
            >
              <Save className="w-3 h-3" /> {savedToast ? 'Saved!' : 'Save Glossary'}
            </button>
          </div>
          <textarea
            rows={3}
            value={glossaryDraft}
            onChange={(e) => setGlossaryDraft(e.target.value)}
            className="w-full p-2.5 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono leading-relaxed"
          />
        </div>
      </section>

      {/* General */}
      <section className="rounded-2xl bg-[var(--lime-surface)] border border-[var(--lime-border)] p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Sliders className="w-4 h-4 text-lime-400" /> General & Appearance
        </div>
        <div className="flex flex-wrap items-center gap-6 text-xs">
          <div className="flex items-center gap-2">
            <span>Theme:</span>
            <select
              value={settings.theme}
              onChange={(e) => onUpdateSettings({ theme: e.target.value as 'dark' | 'light' | 'system' })}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs"
            >
              <option value="dark">Dark (Obsidian + Lime)</option>
              <option value="light">Light</option>
            </select>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.minimizeToTray}
              onChange={(e) => onUpdateSettings({ minimizeToTray: e.target.checked })}
              className="accent-lime-500"
            />
            Keep running in System Tray when closed
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.launchAtStartup}
              onChange={(e) => onUpdateSettings({ launchAtStartup: e.target.checked })}
              className="accent-lime-500"
            />
            Launch Lime when Windows starts
          </label>
        </div>
      </section>
    </div>
  );
}
