import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Home,
  Moon,
  PanelLeft,
  Radio,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { DashboardStats, DictationRecord, GpuSystemStatus, LimeSettings, MeetingRecord } from '../shared/types';
import { MeetingAudioEngine, VoiceCaptureEngine } from './audio/audioEngine';
import { HomeView } from './views/HomeView';
import { MeetingsView } from './views/MeetingsView';
import { PersonalizationView, type PersonalizationTab } from './views/PersonalizationView';
import { SettingsView, type SettingsTab } from './views/SettingsView';

type TabKey = 'home' | 'meetings' | 'personalization' | 'settings';

function LimeLogoMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="11.5" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="14" cy="14" r="8.2" stroke="currentColor" strokeWidth="1" strokeOpacity="0.3" />
      <line x1="14" y1="5.8" x2="14" y2="22.2" stroke="currentColor" strokeWidth="1" strokeOpacity="0.3" />
      <line x1="6.9" y1="9.9" x2="21.1" y2="18.1" stroke="currentColor" strokeWidth="1" strokeOpacity="0.3" />
      <line x1="21.1" y1="9.9" x2="6.9" y2="18.1" stroke="currentColor" strokeWidth="1" strokeOpacity="0.3" />
    </svg>
  );
}

export function App() {
  const [tab, setTab] = useState<TabKey>('home');
  const [personalizationTab, setPersonalizationTab] = useState<PersonalizationTab>('styles');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [expandedMenu, setExpandedMenu] = useState<'personalization' | 'settings' | null>(null);

  const [settings, setSettings] = useState<LimeSettings | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [gpuStatus, setGpuStatus] = useState<GpuSystemStatus | null>(null);
  const [dictations, setDictations] = useState<DictationRecord[]>([]);
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [stats, setStats] = useState<DashboardStats>({
    totalWords: 0,
    totalTasks: 0,
    timeSavedMins: 0,
    productivityMultiplier: 1.0,
  });

  const [isCapturingVoice, setIsCapturingVoice] = useState<'dictate' | 'ask' | null>(null);
  const [isRecordingMeeting, setIsRecordingMeeting] = useState(false);

  const voiceEngineRef = useRef<VoiceCaptureEngine>(new VoiceCaptureEngine());
  const meetingEngineRef = useRef<MeetingAudioEngine>(new MeetingAudioEngine());
  const activeCaptureRef = useRef<{ captureId: string; mode: 'dictate' | 'ask' } | null>(null);
  const activeMeetingIdRef = useRef<string | null>(null);
  const settingsRef = useRef<LimeSettings | null>(null);

  const refreshStats = () => {
    void window.lime.getDashboardStats().then(setStats).catch(() => undefined);
  };

  useEffect(() => {
    settingsRef.current = settings;
    if (!settings) return;
    const isDark =
      settings.theme === 'dark' ||
      (settings.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    const root = document.documentElement;
    root.dataset.theme = isDark ? 'dark' : 'light';
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [settings]);

  useEffect(() => {
    void window.lime.getSettings().then(setSettings);
    void window.lime.listOllamaModels().then(setModels);
    void window.lime.getGpuStatus().then(setGpuStatus);
    void window.lime.listDictations(100).then(setDictations);
    void window.lime.listMeetings().then(setMeetings);
    refreshStats();

    const unsubs = [
      window.lime.onGpuStatus(setGpuStatus),
      window.lime.onDictationAdded((rec) => {
        setDictations((prev) => [rec, ...prev.filter((d) => d.id !== rec.id)]);
        void window.lime.getSettings().then(setSettings);
        refreshStats();
      }),
      window.lime.onMeetingUpdated((m) => {
        setMeetings((prev) => {
          if (m.archived) return prev.filter((x) => x.id !== m.id);
          const exists = prev.some((x) => x.id === m.id);
          return exists ? prev.map((x) => (x.id === m.id ? m : x)) : [m, ...prev];
        });
        if (m.status === 'done') refreshStats();
      }),
      window.lime.onNavigate((route) => {
        if (route === '/settings') {
          setTab('settings');
          setExpandedMenu('settings');
        } else if (route === '/meetings') {
          setTab('meetings');
        } else if (route === '/personalization') {
          setTab('personalization');
          setExpandedMenu('personalization');
        } else {
          setTab('home');
        }
      }),
      window.lime.onCaptureTrigger((ev) => {
        if (ev.action === 'start') {
          void beginVoiceCapture(ev.mode, ev.captureId);
        } else if (ev.action === 'stop') {
          void finishVoiceCapture(ev.mode, ev.captureId);
        } else if (ev.action === 'cancel') {
          void cancelVoiceCaptureLocal();
        }
      }),
      window.lime.onMeetingControl((ev) => {
        if (ev.action === 'start') {
          void startMeetingFlow(undefined, ev.appName);
        } else if (ev.action === 'stop') {
          void stopMeetingFlow();
        }
      }),
    ];

    return () => unsubs.forEach((u) => u());
  }, []);

  const cancelVoiceCaptureLocal = async () => {
    activeCaptureRef.current = null;
    setIsCapturingVoice(null);
    if (voiceEngineRef.current.isRecording) {
      await voiceEngineRef.current.stop().catch(() => undefined);
    }
  };

  const beginVoiceCapture = async (mode: 'dictate' | 'ask', captureId: string) => {
    if (voiceEngineRef.current.isRecording) return;
    activeCaptureRef.current = { captureId, mode };
    setIsCapturingVoice(mode);
    try {
      await voiceEngineRef.current.start(settingsRef.current?.micDeviceId);
    } catch {
      activeCaptureRef.current = null;
      setIsCapturingVoice(null);
      await window.lime.cancelVoiceCapture();
    }
  };

  const finishVoiceCapture = async (mode?: 'dictate' | 'ask', captureId?: string) => {
    if (!voiceEngineRef.current.isRecording) {
      activeCaptureRef.current = null;
      setIsCapturingVoice(null);
      await window.lime.cancelVoiceCapture();
      return;
    }
    const cur = activeCaptureRef.current;
    const finalMode = mode ?? cur?.mode ?? 'dictate';
    const finalId = captureId || cur?.captureId || '';
    activeCaptureRef.current = null;
    setIsCapturingVoice(null);

    const audio = await voiceEngineRef.current.stop();
    if (audio.durationMs < 180) {
      await window.lime.cancelVoiceCapture();
      return;
    }

    await window.lime.submitVoiceAudio({
      captureId: finalId,
      mode: finalMode,
      pcm16: audio.pcm16,
      sampleRate: audio.sampleRate,
      durationMs: audio.durationMs,
    });
  };

  const handleManualVoiceStart = async (mode: 'dictate' | 'ask') => {
    const cap = await window.lime.startManualCapture(mode);
    await beginVoiceCapture(mode, cap.captureId);
  };

  const startMeetingFlow = async (title?: string, appName?: string) => {
    if (meetingEngineRef.current.isRecording) return;
    try {
      const rec = await window.lime.startMeetingRecording({ title, appName: appName || 'Manual' });
      activeMeetingIdRef.current = rec.id;
      setIsRecordingMeeting(true);
      await meetingEngineRef.current.start(settingsRef.current?.micDeviceId);
    } catch {
      setIsRecordingMeeting(false);
      if (activeMeetingIdRef.current) {
        await window.lime.stopMeetingRecording(activeMeetingIdRef.current);
        activeMeetingIdRef.current = null;
      }
    }
  };

  const stopMeetingFlow = async () => {
    const id = activeMeetingIdRef.current;
    activeMeetingIdRef.current = null;
    setIsRecordingMeeting(false);
    if (meetingEngineRef.current.isRecording) {
      await meetingEngineRef.current.stop();
    }
    await window.lime.stopMeetingRecording(id ?? undefined);
  };

  const handleUpdateSettings = async (patch: Partial<LimeSettings>) => {
    const updated = await window.lime.updateSettings(patch);
    setSettings(updated);
  };

  const handleSyncMeetings = async () => {
    const res = await window.lime.syncMeetingsFromFolder();
    setMeetings(res.meetings);
    refreshStats();
  };

  const handleArchiveMeeting = async (meetingId: string) => {
    await window.lime.archiveMeeting(meetingId);
    setMeetings((prev) => prev.filter((m) => m.id !== meetingId));
    if (selectedMeetingId === meetingId) setSelectedMeetingId(null);
  };

  const handleArchiveDictation = async (id: string) => {
    await window.lime.archiveDictation(id);
    setDictations((prev) => prev.filter((d) => d.id !== id));
    refreshStats();
  };

  const handleClearHome = async (scope: 'all' | 'dictate' | 'ask' | 'meetings') => {
    if (scope === 'meetings') {
      await window.lime.clearMeetingsView();
      setMeetings([]);
      return;
    }
    if (scope === 'all') {
      await Promise.all([window.lime.clearDictations('all'), window.lime.clearMeetingsView()]);
      setDictations([]);
      setMeetings([]);
      return;
    }
    await window.lime.clearDictations(scope);
    setDictations((prev) => prev.filter((d) => d.mode !== scope));
  };

  if (!settings) {
    return (
      <div className="h-full flex items-center justify-center bg-[var(--lime-bg)] text-[var(--lime-text-secondary)] text-xs">
        Loading Lime...
      </div>
    );
  }

  const isDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);

  const openPersonalization = (sub?: PersonalizationTab) => {
    setTab('personalization');
    setExpandedMenu('personalization');
    if (sub) setPersonalizationTab(sub);
  };

  const openSettings = (sub?: SettingsTab) => {
    setTab('settings');
    setExpandedMenu('settings');
    if (sub) setSettingsTab(sub);
  };

  const personalizationChildren: Array<{ id: PersonalizationTab; label: string }> = [
    { id: 'instructions', label: 'Custom Instructions' },
    { id: 'styles', label: 'Writing Styles' },
    { id: 'dictionary', label: 'Dictionary' },
  ];

  const settingsChildren: Array<{ id: SettingsTab; label: string }> = [
    { id: 'general', label: 'General' },
    { id: 'models', label: 'Models & GPU' },
    { id: 'storage', label: 'Storage' },
    { id: 'whatsapp', label: 'WhatsApp' },
  ];

  return (
    <div className="h-full flex relative bg-[var(--lime-bg)] text-[var(--lime-text)] overflow-hidden">
      {/* Collapsible Left Sidebar matching Lemon */}
      <div
        className={`shrink-0 overflow-hidden transition-[width] duration-300 ease-in-out ${
          sidebarOpen ? 'w-[238px]' : 'w-0'
        }`}
      >
        <aside
          className={`w-[238px] h-full border-r border-[var(--lime-border)] bg-[var(--lime-sidebar)] flex flex-col justify-between select-none transition-[transform,opacity] duration-300 ${
            sidebarOpen ? 'translate-x-0 opacity-100' : '-translate-x-6 opacity-0'
          }`}
        >
          <div>
            {/* Sidebar Header: Brand on left, Theme + Collapse icons on right */}
            <div className="pt-8 pb-5 pl-[20px] pr-[14px] flex items-center justify-between app-drag">
              <div className="app-no-drag flex items-center gap-2.5">
                <LimeLogoMark />
                <span className="font-serif-display text-[19px] font-medium tracking-tight">lime</span>
              </div>

              <div className="app-no-drag flex items-center gap-1 text-[var(--lime-text-muted)]">
                <button
                  type="button"
                  onClick={() => void handleUpdateSettings({ theme: isDark ? 'light' : 'dark' })}
                  className="size-7 flex items-center justify-center rounded-lg hover:bg-[var(--lime-row-hover)] hover:text-[var(--lime-text)] transition cursor-pointer"
                  title={isDark ? 'Switch to Light mode' : 'Switch to Dark mode'}
                  aria-label={isDark ? 'Switch to Light mode' : 'Switch to Dark mode'}
                >
                  {isDark ? <Sun className="w-[15px] h-[15px]" /> : <Moon className="w-[15px] h-[15px]" />}
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  className="size-7 flex items-center justify-center rounded-lg hover:bg-[var(--lime-row-hover)] hover:text-[var(--lime-text)] transition cursor-pointer"
                  title="Collapse sidebar"
                  aria-label="Collapse sidebar"
                >
                  <PanelLeft className="w-[15px] h-[15px]" />
                </button>
              </div>
            </div>

            {/* 4 Clean Nav Items */}
            <nav className="px-3 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setTab('home');
                  setExpandedMenu(null);
                }}
                className={`app-no-drag w-full flex items-center gap-[11px] px-3 py-[9px] rounded-[10px] text-[13.5px] font-medium transition-colors cursor-pointer ${
                  tab === 'home'
                    ? 'bg-[var(--lime-active-nav)] text-[var(--lime-active-nav-text)]'
                    : 'text-[var(--lime-text-secondary)] hover:bg-[var(--lime-row-hover)] hover:text-[var(--lime-text)]'
                }`}
              >
                <Home className="w-4 h-4 shrink-0" />
                <span>Home</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTab('meetings');
                  setExpandedMenu(null);
                }}
                className={`app-no-drag w-full flex items-center gap-[11px] px-3 py-[9px] rounded-[10px] text-[13.5px] font-medium transition-colors cursor-pointer ${
                  tab === 'meetings'
                    ? 'bg-[var(--lime-active-nav)] text-[var(--lime-active-nav-text)]'
                    : 'text-[var(--lime-text-secondary)] hover:bg-[var(--lime-row-hover)] hover:text-[var(--lime-text)]'
                }`}
              >
                <Radio className="w-4 h-4 shrink-0" />
                <span className="flex-1 text-left">Meetings</span>
                {isRecordingMeeting && (
                  <span className="size-2 rounded-full bg-red-600 animate-pulse" aria-label="Recording active" />
                )}
              </button>

              {/* Personalization + expandable sub-links */}
              <div className="flex flex-col">
                <button
                  type="button"
                  onClick={() => {
                    if (tab === 'personalization') {
                      setExpandedMenu((prev) => (prev === 'personalization' ? null : 'personalization'));
                    } else {
                      openPersonalization();
                    }
                  }}
                  className={`app-no-drag w-full flex items-center gap-[11px] px-3 py-[9px] rounded-[10px] text-[13.5px] font-medium transition-colors cursor-pointer ${
                    tab === 'personalization'
                      ? 'bg-[var(--lime-active-nav)] text-[var(--lime-active-nav-text)]'
                      : 'text-[var(--lime-text-secondary)] hover:bg-[var(--lime-row-hover)] hover:text-[var(--lime-text)]'
                  }`}
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span className="flex-1 text-left truncate">Personalization</span>
                  <ChevronRight
                    className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                      tab === 'personalization' && expandedMenu === 'personalization' ? 'rotate-90' : ''
                    }`}
                  />
                </button>
                {tab === 'personalization' && expandedMenu === 'personalization' && (
                  <div className="flex flex-col pt-1 pl-[34px] space-y-0.5">
                    {personalizationChildren.map((child) => (
                      <button
                        key={child.id}
                        type="button"
                        onClick={() => setPersonalizationTab(child.id)}
                        className={`app-no-drag rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors cursor-pointer ${
                          personalizationTab === child.id
                            ? 'bg-[var(--lime-row-hover)] font-semibold text-[var(--lime-text)]'
                            : 'text-[var(--lime-text-muted)] hover:bg-[var(--lime-row-hover)] hover:text-[var(--lime-text)]'
                        }`}
                      >
                        {child.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Settings + expandable sub-links */}
              <div className="flex flex-col">
                <button
                  type="button"
                  onClick={() => {
                    if (tab === 'settings') {
                      setExpandedMenu((prev) => (prev === 'settings' ? null : 'settings'));
                    } else {
                      openSettings();
                    }
                  }}
                  className={`app-no-drag w-full flex items-center gap-[11px] px-3 py-[9px] rounded-[10px] text-[13.5px] font-medium transition-colors cursor-pointer ${
                    tab === 'settings'
                      ? 'bg-[var(--lime-active-nav)] text-[var(--lime-active-nav-text)]'
                      : 'text-[var(--lime-text-secondary)] hover:bg-[var(--lime-row-hover)] hover:text-[var(--lime-text)]'
                  }`}
                >
                  <Settings className="w-4 h-4 shrink-0" />
                  <span className="flex-1 text-left truncate">Settings</span>
                  <ChevronRight
                    className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                      tab === 'settings' && expandedMenu === 'settings' ? 'rotate-90' : ''
                    }`}
                  />
                </button>
                {tab === 'settings' && expandedMenu === 'settings' && (
                  <div className="flex flex-col pt-1 pl-[34px] space-y-0.5">
                    {settingsChildren.map((child) => (
                      <button
                        key={child.id}
                        type="button"
                        onClick={() => setSettingsTab(child.id)}
                        className={`app-no-drag rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors cursor-pointer ${
                          settingsTab === child.id
                            ? 'bg-[var(--lime-row-hover)] font-semibold text-[var(--lime-text)]'
                            : 'text-[var(--lime-text-muted)] hover:bg-[var(--lime-row-hover)] hover:text-[var(--lime-text)]'
                        }`}
                      >
                        {child.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </nav>
          </div>

          {/* Footer: Shortcuts Card + Calm GPU Status Card */}
          <div className="p-3 space-y-2.5">
            <div className="rounded-[14px] border border-[var(--lime-border)] bg-[var(--lime-surface)] px-3.5 py-2.5">
              <p className="text-[12px] font-semibold text-[var(--lime-text)] mb-1">Shortcuts</p>
              <div className="text-[11px] text-[var(--lime-text-muted)] leading-relaxed space-y-0.5">
                <p>
                  Press <span className="font-semibold text-[var(--lime-text)]">{settings.dictateHotkey}</span> for dictation
                </p>
                <p>
                  Press <span className="font-semibold text-[var(--lime-text)]">{settings.askHotkey}</span> for assistant
                </p>
              </div>
            </div>

            <div className="rounded-[14px] bg-[var(--lime-surface)] border border-[var(--lime-border)] px-3.5 py-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[var(--lime-text-secondary)]">
                <span className="font-semibold text-[var(--lime-text)]">GPUs</span>
                <button
                  type="button"
                  onClick={() => void window.lime.unloadGpuModels().then(setGpuStatus)}
                  className="hover:text-[var(--lime-text)] underline underline-offset-2 cursor-pointer"
                >
                  Unload
                </button>
              </div>

              {gpuStatus?.gpus && gpuStatus.gpus.length > 0 ? (
                <div className="space-y-1.5">
                  {gpuStatus.gpus.map((g) => {
                    const pct = Math.min(100, Math.round((g.usedMib / Math.max(1, g.totalMib)) * 100));
                    return (
                      <div key={g.index} className="space-y-0.5">
                        <div className="flex justify-between text-[10.5px] tabular-nums text-[var(--lime-text-muted)]">
                          <span>GPU {g.index}</span>
                          <span>
                            {(g.usedMib / 1024).toFixed(1)} / {(g.totalMib / 1024).toFixed(0)} GB
                          </span>
                        </div>
                        <div className="h-1 rounded-full bg-[var(--lime-tan)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--lime-text)] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-[11px] text-[var(--lime-text-muted)]">Idle</div>
              )}

              <div className="pt-1 border-t border-[var(--lime-border)] text-[10.5px] text-[var(--lime-text-muted)] truncate">
                {gpuStatus?.activeJob
                  ? gpuStatus.activeJob
                  : gpuStatus?.loadedOllamaModels.length
                    ? `${gpuStatus.loadedOllamaModels.length} model loaded`
                    : gpuStatus?.comfyBusy
                      ? 'ComfyUI active'
                      : '0 MB model VRAM'}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Main Content Area with top drag bar & sidebar reopen trigger */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[var(--lime-bg)]">
        <div className="h-[38px] shrink-0 app-drag flex items-center px-4">
          {!sidebarOpen && (
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="app-no-drag size-8 flex items-center justify-center rounded-xl border border-[var(--lime-border)] bg-[var(--lime-surface)] text-[var(--lime-text-muted)] hover:text-[var(--lime-text)] hover:bg-[var(--lime-row-hover)] shadow-xs transition cursor-pointer"
              title="Show sidebar"
              aria-label="Show sidebar"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        <main className="flex-1 min-h-0 overflow-hidden">
          {tab === 'home' && (
            <HomeView
              settings={settings}
              isDark={isDark}
              stats={stats}
              dictations={dictations}
              meetings={meetings}
              isCapturingVoice={isCapturingVoice}
              isRecordingMeeting={isRecordingMeeting}
              onStartVoice={(m) => void handleManualVoiceStart(m)}
              onStopVoice={() => void finishVoiceCapture()}
              onCancelVoice={() => {
                void cancelVoiceCaptureLocal();
                void window.lime.cancelVoiceCapture();
              }}
              onToggleAskScreen={() => void handleUpdateSettings({ askIncludeScreen: !settings.askIncludeScreen })}
              onToggleMeeting={() => (isRecordingMeeting ? void stopMeetingFlow() : void startMeetingFlow())}
              onOpenMeeting={(id) => {
                setSelectedMeetingId(id);
                setTab('meetings');
              }}
              onArchiveDictation={(id) => void handleArchiveDictation(id)}
              onArchiveMeeting={(id) => void handleArchiveMeeting(id)}
              onClearHistory={(scope) => void handleClearHome(scope)}
              onLoadMeetingsFromFolder={() => void handleSyncMeetings()}
              onOpenPersonalization={(sub) => openPersonalization(sub)}
            />
          )}

          {tab === 'meetings' && (
            <MeetingsView
              settings={settings}
              models={models}
              gpuStatus={gpuStatus}
              meetings={meetings}
              selectedId={selectedMeetingId}
              onSelectId={setSelectedMeetingId}
              isRecordingMeeting={isRecordingMeeting}
              onStartMeeting={(title) => void startMeetingFlow(title, 'Manual')}
              onStopMeeting={() => void stopMeetingFlow()}
              onArchiveMeeting={(id) => void handleArchiveMeeting(id)}
              onSyncFromFolder={() => void handleSyncMeetings()}
              onUpdateSettings={(p) => void handleUpdateSettings(p)}
            />
          )}

          {tab === 'personalization' && (
            <PersonalizationView
              settings={settings}
              activeTab={personalizationTab}
              onSelectTab={setPersonalizationTab}
              onUpdateSettings={(p) => void handleUpdateSettings(p)}
            />
          )}

          {tab === 'settings' && (
            <SettingsView
              settings={settings}
              models={models}
              gpuStatus={gpuStatus}
              activeTab={settingsTab}
              onSelectTab={setSettingsTab}
              onUpdateSettings={(p) => void handleUpdateSettings(p)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
