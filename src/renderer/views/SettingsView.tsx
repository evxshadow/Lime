import React, { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { GpuSystemStatus, LimeSettings } from '../../shared/types';
import {
  CONTEXT_SLIDER_STOPS,
  formatCtxTokens,
  parseModelSizeB,
  resolveRecommendedContextLength,
} from '../../shared/contextWindow';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { WhatsAppView } from './WhatsAppView';

export type SettingsTab = 'general' | 'models' | 'storage' | 'whatsapp';

interface SettingsViewProps {
  settings: LimeSettings;
  models: string[];
  gpuStatus?: GpuSystemStatus | null;
  activeTab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
  onUpdateSettings: (patch: Partial<LimeSettings>) => void;
}

function CardGroup({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-serif-display text-[19px] font-medium leading-tight">{title}</h2>
        {subtitle && <p className="mt-1 text-[13px] text-[var(--lime-text-secondary)]">{subtitle}</p>}
      </div>
      <div className="rounded-[16px] bg-[var(--lime-surface)] border border-[var(--lime-border)] divide-y divide-[var(--lime-border)] overflow-hidden">
        {children}
      </div>
    </section>
  );
}

function SettingRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="px-5 py-3.5 flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium text-[var(--lime-text)]">{label}</div>
        {hint && <div className="text-[12px] text-[var(--lime-text-muted)] mt-0.5">{hint}</div>}
      </div>
      <div className="flex items-center gap-2 shrink-0">{children}</div>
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
      <span className="px-3 py-1 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12px] font-mono font-medium">
        {recording ? 'Press key... (Esc cancels)' : value}
      </span>
      {recording ? (
        <button
          type="button"
          onClick={onCancelRecord}
          className="h-8 px-3 rounded-full bg-red-600 text-white text-[12px] font-medium cursor-pointer"
        >
          Cancel
        </button>
      ) : (
        <button
          type="button"
          onClick={onStartRecord}
          className="h-8 px-3.5 rounded-full border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] hover:bg-[var(--lime-row-hover)] text-[12px] font-medium cursor-pointer"
        >
          Change
        </button>
      )}
      {!recording && value !== defaultKey && (
        <button
          type="button"
          onClick={onReset}
          className="size-8 inline-flex items-center justify-center rounded-full hover:bg-[var(--lime-row-hover)] text-[var(--lime-text-muted)] hover:text-[var(--lime-text)] cursor-pointer"
          title={`Reset to ${defaultKey}`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function SettingsView({
  settings,
  models,
  gpuStatus,
  activeTab,
  onSelectTab,
  onUpdateSettings,
}: SettingsViewProps) {
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [recordingField, setRecordingField] = useState<'dictateHotkey' | 'askHotkey' | null>(null);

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

  const pickExeFile = async (field: 'ollamaPath' | 'pythonPath', title: string) => {
    const picked = await window.lime.pickFile(title, settings[field], [
      { name: 'Executables', extensions: ['exe'] },
      { name: 'All files', extensions: ['*'] },
    ]);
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

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'general', label: 'GENERAL' },
    { id: 'models', label: 'MODELS & GPU' },
    { id: 'storage', label: 'STORAGE' },
    { id: 'whatsapp', label: 'WHATSAPP' },
  ];

  return (
    <div className="h-full overflow-y-auto px-8 pt-6 pb-14 lg:px-14">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-end justify-between">
          <h1 className="font-serif-display text-[30px] font-medium tracking-[-0.02em]">Settings</h1>
          <span className="pb-1 font-mono text-[10.5px] text-[var(--lime-text-muted)]">100% Local · Dual RTX 3080</span>
        </div>

        {/* Underline Tabs matching Lemon */}
        <div className="mt-4 flex items-center gap-6 border-b border-[var(--lime-border)]">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTab(t.id)}
              className={`pb-2.5 -mb-px font-mono text-[11px] font-medium uppercase tracking-[0.08em] border-b-2 transition cursor-pointer ${
                activeTab === t.id
                  ? 'border-[var(--lime-text)] text-[var(--lime-text)]'
                  : 'border-transparent text-[var(--lime-text-muted)] hover:text-[var(--lime-text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* ========================================================== */}
        {/* TAB 1: GENERAL                                             */}
        {/* ========================================================== */}
        {activeTab === 'general' && (
          <div className="mt-7 max-w-3xl space-y-8">
            <CardGroup title="Keys" subtitle="One key per job — hold it, speak, let go (or quick-tap to latch).">
              <SettingRow
                label="Assistant"
                hint="Ask Lime anything — can see your screen when Screen is On."
              >
                <HotkeyRecorder
                  value={settings.askHotkey}
                  defaultKey="Ctrl+Shift+Space"
                  recording={recordingField === 'askHotkey'}
                  onStartRecord={() => void handleRecordHotkey('askHotkey')}
                  onCancelRecord={() => void handleCancelRecord()}
                  onReset={() => onUpdateSettings({ askHotkey: 'Ctrl+Shift+Space' })}
                />
              </SettingRow>

              <SettingRow
                label="Dictation"
                hint="Hold and speak — types cleanly into whatever app is focused."
              >
                <HotkeyRecorder
                  value={settings.dictateHotkey}
                  defaultKey="RightAlt"
                  recording={recordingField === 'dictateHotkey'}
                  onStartRecord={() => void handleRecordHotkey('dictateHotkey')}
                  onCancelRecord={() => void handleCancelRecord()}
                  onReset={() => onUpdateSettings({ dictateHotkey: 'RightAlt' })}
                />
              </SettingRow>

              <SettingRow label="Trigger mode" hint="Quick tap (<260ms) latches open cleanly in Hold mode.">
                <select
                  value={settings.hotkeyMode}
                  onChange={(e) => onUpdateSettings({ hotkeyMode: e.target.value as 'hold' | 'toggle' })}
                  className="h-8 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12.5px]"
                >
                  <option value="hold">Hold (quick tap latches)</option>
                  <option value="toggle">Toggle</option>
                </select>
              </SettingRow>
            </CardGroup>

            <CardGroup title="Input & Behavior">
              <SettingRow label="Microphone">
                <select
                  value={settings.micDeviceId}
                  onChange={(e) => onUpdateSettings({ micDeviceId: e.target.value })}
                  className="h-8 max-w-[260px] px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12.5px]"
                >
                  <option value="default">System default</option>
                  {mics.map((m) => (
                    <option key={m.deviceId} value={m.deviceId}>
                      {m.label || m.deviceId.slice(0, 12)}
                    </option>
                  ))}
                </select>
              </SettingRow>

              <SettingRow label="Dictation language" hint="English prevents multilingual hallucinations on short clips.">
                <select
                  value={settings.dictationLanguage}
                  onChange={(e) => onUpdateSettings({ dictationLanguage: e.target.value as 'en' | 'auto' })}
                  className="h-8 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12.5px]"
                >
                  <option value="en">English (fast, no drift)</option>
                  <option value="auto">Auto (EN + HE)</option>
                </select>
              </SettingRow>

              <SettingRow label="Include screen in Ask" hint="Captures a compact screenshot for Vision AI when Ask runs.">
                <ToggleSwitch
                  checked={settings.askIncludeScreen}
                  onChange={(checked) => onUpdateSettings({ askIncludeScreen: checked })}
                  ariaLabel="Include screen in Ask"
                />
              </SettingRow>

              <SettingRow label="Auto-paste dictation">
                <ToggleSwitch
                  checked={settings.autoPasteDictation}
                  onChange={(checked) => onUpdateSettings({ autoPasteDictation: checked })}
                  ariaLabel="Auto-paste dictation"
                />
              </SettingRow>

              <SettingRow label="Restore clipboard after paste">
                <ToggleSwitch
                  checked={settings.preserveClipboard}
                  onChange={(checked) => onUpdateSettings({ preserveClipboard: checked })}
                  ariaLabel="Restore clipboard after paste"
                />
              </SettingRow>
            </CardGroup>

            <CardGroup title="App & Calls">
              <SettingRow label="Auto-detect calls" hint="Prompts cleanly in the notch when Zoom/Meet/Teams starts.">
                <ToggleSwitch
                  checked={settings.meetingDetectionEnabled}
                  onChange={(checked) => onUpdateSettings({ meetingDetectionEnabled: checked })}
                  ariaLabel="Auto-detect calls"
                />
              </SettingRow>

              <SettingRow label="Auto-process stopped meetings" hint="Runs Whisper + pyannote + Notes immediately on Stop.">
                <ToggleSwitch
                  checked={settings.autoProcessMeetings}
                  onChange={(checked) => onUpdateSettings({ autoProcessMeetings: checked })}
                  ariaLabel="Auto-process stopped meetings"
                />
              </SettingRow>

              <SettingRow label="Theme">
                <select
                  value={settings.theme}
                  onChange={(e) => onUpdateSettings({ theme: e.target.value as 'light' | 'dark' | 'system' })}
                  className="h-8 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12.5px]"
                >
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                  <option value="system">System</option>
                </select>
              </SettingRow>

              <SettingRow label="Minimize to system tray">
                <ToggleSwitch
                  checked={settings.minimizeToTray}
                  onChange={(checked) => onUpdateSettings({ minimizeToTray: checked })}
                  ariaLabel="Minimize to tray"
                />
              </SettingRow>

              <SettingRow label="Launch at login">
                <ToggleSwitch
                  checked={settings.launchAtStartup}
                  onChange={(checked) => onUpdateSettings({ launchAtStartup: checked })}
                  ariaLabel="Launch at login"
                />
              </SettingRow>
            </CardGroup>
          </div>
        )}

        {/* ========================================================== */}
        {/* TAB 2: MODELS & GPU                                        */}
        {/* ========================================================== */}
        {activeTab === 'models' && (
          <div className="mt-7 max-w-3xl space-y-8">
            <CardGroup title="VRAM & GPU Guard" subtitle="Keeps your GPUs completely free whenever Lime finishes a job.">
              <SettingRow label="Unload VRAM after jobs">
                <select
                  value={settings.gpuUnloadMode}
                  onChange={(e) =>
                    onUpdateSettings({
                      gpuUnloadMode: e.target.value as 'immediate' | 'cooldown',
                      gpuCooldownSec: e.target.value === 'immediate' ? 0 : Math.max(30, settings.gpuCooldownSec || 60),
                    })
                  }
                  className="h-8 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12.5px]"
                >
                  <option value="immediate">Immediate (0s)</option>
                  <option value="cooldown">Cooldown</option>
                </select>
              </SettingRow>

              {settings.gpuUnloadMode === 'cooldown' && (
                <SettingRow label="Cooldown (seconds)">
                  <input
                    type="number"
                    min={10}
                    max={600}
                    value={settings.gpuCooldownSec}
                    onChange={(e) => onUpdateSettings({ gpuCooldownSec: Number(e.target.value) || 60 })}
                    className="h-8 w-24 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12.5px] font-mono"
                  />
                </SettingRow>
              )}

              <SettingRow label="ComfyUI safety guard" hint="Waits if ComfyUI queues (:8188 / :8189) are actively rendering.">
                <ToggleSwitch
                  checked={settings.comfySafetyGuard}
                  onChange={(checked) => onUpdateSettings({ comfySafetyGuard: checked })}
                  ariaLabel="ComfyUI safety guard"
                />
              </SettingRow>

              {(() => {
                const totalVramMib = (gpuStatus?.gpus ?? []).reduce((s, g) => s + (g.totalMib || 0), 0);
                const vramGbLabel = totalVramMib > 0 ? `${(totalVramMib / 1024).toFixed(0)} GB GPU` : 'Auto GPU';
                const activeNotesModel = settings.notesModel || settings.chatModel;
                const recCtx = resolveRecommendedContextLength(activeNotesModel, totalVramMib, {
                  ollamaContextAuto: true,
                  ollamaContextLength: settings.ollamaContextLength,
                });
                const activeCtx = settings.ollamaContextAuto
                  ? recCtx
                  : resolveRecommendedContextLength(activeNotesModel, totalVramMib, settings);
                const sliderIdx = (() => {
                  let best = 0;
                  let bestDiff = Infinity;
                  CONTEXT_SLIDER_STOPS.forEach((v, i) => {
                    const diff = Math.abs(v - activeCtx);
                    if (diff < bestDiff) {
                      bestDiff = diff;
                      best = i;
                    }
                  });
                  return best;
                })();
                const modelB = parseModelSizeB(activeNotesModel);
                const highRisk = !settings.ollamaContextAuto && totalVramMib > 0 && totalVramMib / 1024 < 24 && modelB >= 24 && activeCtx >= 32768;

                return (
                  <div className="px-5 py-4 space-y-3">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-medium text-[var(--lime-text)]">Context window</div>
                        <div className="text-[12px] text-[var(--lime-text-muted)] mt-0.5">
                          {settings.ollamaContextAuto
                            ? `Recommended: ${formatCtxTokens(recCtx)} tokens for ${activeNotesModel} (${vramGbLabel}). Long meetings auto-chunk.`
                            : `Custom: ${formatCtxTokens(activeCtx)} tokens (${activeCtx.toLocaleString()}). Long meetings auto-chunk beyond this limit.`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ ollamaContextAuto: true, ollamaContextLength: recCtx })}
                          className={`h-7 px-3 rounded-full text-[11.5px] font-medium border transition cursor-pointer ${
                            settings.ollamaContextAuto
                              ? 'bg-[var(--lime-active-nav)] text-[var(--lime-active-nav-text)] border-transparent'
                              : 'bg-[var(--lime-surface)] text-[var(--lime-text-secondary)] border-[var(--lime-border)] hover:text-[var(--lime-text)]'
                          }`}
                        >
                          Auto (Recommended)
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ ollamaContextAuto: false, ollamaContextLength: activeCtx })}
                          className={`h-7 px-3 rounded-full text-[11.5px] font-medium border transition cursor-pointer ${
                            !settings.ollamaContextAuto
                              ? 'bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] border-transparent'
                              : 'bg-[var(--lime-surface)] text-[var(--lime-text-secondary)] border-[var(--lime-border)] hover:text-[var(--lime-text)]'
                          }`}
                        >
                          Custom
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0}
                        max={CONTEXT_SLIDER_STOPS.length - 1}
                        step={1}
                        value={sliderIdx}
                        onChange={(e) => {
                          const nextTokens = CONTEXT_SLIDER_STOPS[Number(e.target.value)] ?? recCtx;
                          onUpdateSettings({ ollamaContextAuto: false, ollamaContextLength: nextTokens });
                        }}
                        className="flex-1 accent-[#84cc16] cursor-pointer"
                        aria-label="Ollama context window tokens"
                      />
                      <span className="w-16 text-right font-mono text-[12px] font-semibold text-[var(--lime-text)]">
                        {formatCtxTokens(activeCtx)}
                      </span>
                    </div>

                    <div className="flex justify-between font-mono text-[10px] text-[var(--lime-text-muted)] pr-[76px]">
                      {CONTEXT_SLIDER_STOPS.map((stop) => (
                        <span key={stop}>{formatCtxTokens(stop)}</span>
                      ))}
                    </div>

                    {highRisk && (
                      <div className="text-[11.5px] rounded-[10px] bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-amber-700 dark:text-amber-300">
                        {formatCtxTokens(activeCtx)} on {activeNotesModel} may spill VRAM into system RAM on {vramGbLabel} (slower). Recommended: {formatCtxTokens(recCtx)}.
                      </div>
                    )}
                  </div>
                );
              })()}
            </CardGroup>

            <CardGroup title="Local Models">
              <SettingRow label="Dictation Whisper">
                <select
                  value={settings.dictationWhisperModel}
                  onChange={(e) =>
                    onUpdateSettings({ dictationWhisperModel: e.target.value as 'large-v3-turbo' | 'large-v3' })
                  }
                  className="h-8 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12px] font-mono"
                >
                  <option value="large-v3-turbo">large-v3-turbo</option>
                  <option value="large-v3">large-v3</option>
                </select>
              </SettingRow>

              <SettingRow label="Ask (Voice-only) model">
                <select
                  value={settings.fastModel}
                  onChange={(e) => onUpdateSettings({ fastModel: e.target.value })}
                  className="h-8 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12px] font-mono"
                >
                  {modelChoices.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </SettingRow>

              <SettingRow label="Screen vision model" hint="Used when Ask Screen is toggled On.">
                <select
                  value={settings.visionModel}
                  onChange={(e) => onUpdateSettings({ visionModel: e.target.value })}
                  className="h-8 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12px] font-mono"
                >
                  {modelChoices.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </SettingRow>

              <SettingRow label="Meeting notes model">
                <select
                  value={settings.notesModel}
                  onChange={(e) => onUpdateSettings({ notesModel: e.target.value })}
                  className="h-8 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12px] font-mono"
                >
                  {modelChoices.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </SettingRow>

              <SettingRow label="Ollama binary path">
                <input
                  value={settings.ollamaPath}
                  onChange={(e) => onUpdateSettings({ ollamaPath: e.target.value })}
                  className="h-8 w-64 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[11.5px] font-mono"
                />
                <button
                  type="button"
                  onClick={() => void pickExeFile('ollamaPath', 'Select Ollama Executable')}
                  className="h-8 px-3.5 rounded-full border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] hover:bg-[var(--lime-row-hover)] text-[12px] font-medium cursor-pointer"
                >
                  Browse
                </button>
              </SettingRow>

              <SettingRow label="Python Whisper venv">
                <input
                  value={settings.pythonPath}
                  onChange={(e) => onUpdateSettings({ pythonPath: e.target.value })}
                  className="h-8 w-64 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[11.5px] font-mono"
                />
                <button
                  type="button"
                  onClick={() => void pickExeFile('pythonPath', 'Select Python Whisper Executable')}
                  className="h-8 px-3.5 rounded-full border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] hover:bg-[var(--lime-row-hover)] text-[12px] font-medium cursor-pointer"
                >
                  Browse
                </button>
              </SettingRow>
            </CardGroup>
          </div>
        )}

        {/* ========================================================== */}
        {/* TAB 3: STORAGE                                             */}
        {/* ========================================================== */}
        {activeTab === 'storage' && (
          <div className="mt-7 max-w-3xl space-y-8">
            <CardGroup title="Local Folders" subtitle="Everything stays on your machine — never uploaded.">
              <SettingRow label="Meetings folder">
                <input
                  value={settings.meetingsDir}
                  onChange={(e) => onUpdateSettings({ meetingsDir: e.target.value })}
                  className="h-8 w-64 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12px] font-mono"
                />
                <button
                  type="button"
                  onClick={() => void pickDir('meetingsDir', 'Meetings Folder')}
                  className="h-8 px-3.5 rounded-full border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] hover:bg-[var(--lime-row-hover)] text-[12px] font-medium cursor-pointer"
                >
                  Browse
                </button>
              </SettingRow>

              <SettingRow label="Exports & mirrors folder">
                <input
                  value={settings.artifactsDir}
                  onChange={(e) => onUpdateSettings({ artifactsDir: e.target.value })}
                  className="h-8 w-64 px-3 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12px] font-mono"
                />
                <button
                  type="button"
                  onClick={() => void pickDir('artifactsDir', 'Artifacts Folder')}
                  className="h-8 px-3.5 rounded-full border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] hover:bg-[var(--lime-row-hover)] text-[12px] font-medium cursor-pointer"
                >
                  Browse
                </button>
              </SettingRow>
            </CardGroup>

            <CardGroup title="Meeting Outputs">
              <SettingRow label="Auto-export Word (.docx)">
                <ToggleSwitch
                  checked={settings.autoExportDocx}
                  onChange={(checked) => onUpdateSettings({ autoExportDocx: checked })}
                  ariaLabel="Auto-export docx"
                />
              </SettingRow>

              <SettingRow label="Update 00_MASTER_INDEX.md">
                <ToggleSwitch
                  checked={settings.updateMasterIndex}
                  onChange={(checked) => onUpdateSettings({ updateMasterIndex: checked })}
                  ariaLabel="Update master index"
                />
              </SettingRow>

              <SettingRow label="Audio health check">
                <ToggleSwitch
                  checked={settings.audioHealthCheckEnabled}
                  onChange={(checked) => onUpdateSettings({ audioHealthCheckEnabled: checked })}
                  ariaLabel="Audio health check"
                />
              </SettingRow>
            </CardGroup>
          </div>
        )}

        {/* ========================================================== */}
        {/* TAB 4: WHATSAPP (Cleanly benched under Settings)           */}
        {/* ========================================================== */}
        {activeTab === 'whatsapp' && (
          <div className="mt-5 -mx-4">
            <WhatsAppView settings={settings} onUpdateSettings={onUpdateSettings} />
          </div>
        )}
      </div>
    </div>
  );
}
