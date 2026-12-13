import React, { useEffect, useRef, useState } from 'react';
import {
  FolderOpen,
  Home,
  MessageSquare,
  Moon,
  Radio,
  Settings,
  Smartphone,
  Sun,
} from 'lucide-react';
import type { DictationRecord, GpuSystemStatus, LimeSettings, MeetingRecord } from '../shared/types';
import { MeetingAudioEngine, VoiceCaptureEngine } from './audio/audioEngine';
import { ArtifactsView } from './views/ArtifactsView';
import { ChatsView } from './views/ChatsView';
import { HomeView } from './views/HomeView';
import { MeetingsView } from './views/MeetingsView';
import { SettingsView } from './views/SettingsView';
import { WhatsAppView } from './views/WhatsAppView';

type TabKey = 'home' | 'meetings' | 'chats' | 'artifacts' | 'whatsapp' | 'settings';

function LimeLogoMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="12" fill="#BCEC70" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.85" />
      <circle cx="14" cy="14" r="9.2" stroke="currentColor" strokeWidth="1" strokeOpacity="0.25" />
      <line x1="14" y1="5.2" x2="14" y2="22.8" stroke="currentColor" strokeWidth="1" strokeOpacity="0.28" />
      <line x1="6.4" y1="9.6" x2="21.6" y2="18.4" stroke="currentColor" strokeWidth="1" strokeOpacity="0.28" />
      <line x1="21.6" y1="9.6" x2="6.4" y2="18.4" stroke="currentColor" strokeWidth="1" strokeOpacity="0.28" />
    </svg>
  );
}

export function App() {
  const [tab, setTab] = useState<TabKey>('home');
  const [settings, setSettings] = useState<LimeSettings | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [gpuStatus, setGpuStatus] = useState<GpuSystemStatus | null>(null);
  const [dictations, setDictations] = useState<DictationRecord[]>([]);
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [artifactsTick, setArtifactsTick] = useState(0);

  const [isCapturingVoice, setIsCapturingVoice] = useState<'dictate' | 'ask' | null>(null);
  const [isRecordingMeeting, setIsRecordingMeeting] = useState(false);

  const voiceEngineRef = useRef<VoiceCaptureEngine>(new VoiceCaptureEngine());
  const meetingEngineRef = useRef<MeetingAudioEngine>(new MeetingAudioEngine());
  const activeCaptureRef = useRef<{ captureId: string; mode: 'dictate' | 'ask' } | null>(null);
  const activeMeetingIdRef = useRef<string | null>(null);
  const settingsRef = useRef<LimeSettings | null>(null);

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
    void window.lime.listDictations(60).then(setDictations);
    void window.lime.listMeetings().then(setMeetings);

    const unsubs = [
      window.lime.onGpuStatus(setGpuStatus),
      window.lime.onDictationAdded((rec) => setDictations((prev) => [rec, ...prev.filter((d) => d.id !== rec.id)])),
      window.lime.onMeetingUpdated((m) => {
        setMeetings((prev) => {
          const exists = prev.some((x) => x.id === m.id);
          return exists ? prev.map((x) => (x.id === m.id ? m : x)) : [m, ...prev];
        });
        if (m.status === 'done') setArtifactsTick((t) => t + 1);
      }),
      window.lime.onNavigate((route) => {
        if (route.startsWith('/chat/')) {
          setActiveChatId(route.slice(6));
          setTab('chats');
        } else if (route === '/settings') setTab('settings');
        else if (route === '/meetings') setTab('meetings');
        else if (route === '/artifacts') setTab('artifacts');
        else if (route === '/whatsapp') setTab('whatsapp');
        else setTab('home');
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

  const handleOpenInChat = async (seedText: string, title?: string) => {
    if (!settings) return;
    const conv = await window.lime.createConversation(title || 'New chat', settings.chatModel);
    setActiveChatId(conv.id);
    setTab('chats');
    void window.lime.sendChatMessage({
      conversationId: conv.id,
      content: `Context:\n\n${seedText.slice(0, 14000)}`,
      model: settings.chatModel,
    });
  };

  const handleChangeArtifactsFolder = async () => {
    if (!settings) return;
    const picked = await window.lime.pickFolder('Artifacts Folder', settings.artifactsDir);
    if (picked) {
      await handleUpdateSettings({ artifactsDir: picked });
      setArtifactsTick((t) => t + 1);
    }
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

  const navItems: Array<{ key: TabKey; label: string; icon: React.ReactNode; badge?: string }> = [
    { key: 'home', label: 'Home', icon: <Home className="w-4 h-4" /> },
    {
      key: 'meetings',
      label: 'Meetings',
      icon: <Radio className="w-4 h-4" />,
      badge: isRecordingMeeting ? 'REC' : undefined,
    },
    { key: 'chats', label: 'Agent', icon: <MessageSquare className="w-4 h-4" /> },
    { key: 'artifacts', label: 'Artifacts', icon: <FolderOpen className="w-4 h-4" /> },
    { key: 'whatsapp', label: 'WhatsApp', icon: <Smartphone className="w-4 h-4" /> },
    { key: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="h-full flex bg-[var(--lime-bg)] text-[var(--lime-text)] overflow-hidden">
      {/* Left Sidebar matching Lemon's 240px surface rail */}
      <aside className="w-[240px] shrink-0 border-r border-[var(--lime-border)] bg-[var(--lime-surface)] flex flex-col justify-between select-none">
        <div>
          {/* Top drag handle + brand mark */}
          <div className="h-[52px] px-4 flex items-center gap-2.5 app-drag">
            <div className="app-no-drag flex items-center gap-2.5">
              <LimeLogoMark />
              <span className="font-serif-display text-[19px] font-medium tracking-tight">Lime</span>
            </div>
          </div>

          <nav className="px-3 pt-2 space-y-1">
            {navItems.map((item) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => setTab(item.key)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[13.5px] transition ${
                    active
                      ? 'bg-[var(--lime-tan)] text-[var(--lime-text)] font-medium'
                      : 'text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] hover:bg-[var(--lime-tint)]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.badge && (
                    <span className="ml-auto px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-semibold">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Quiet GPU & Theme Footer */}
        <div className="p-3 space-y-2.5">
          {gpuStatus?.activeJob && (
            <div className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-accent-soft)] text-[11px] font-medium truncate">
              {gpuStatus.activeJob}
            </div>
          )}

          <div className="rounded-xl bg-[var(--lime-tint)] border border-[var(--lime-border)] p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[var(--lime-text-secondary)]">
              <span className="font-medium text-[var(--lime-text)]">GPUs</span>
              <button
                onClick={() => void window.lime.unloadGpuModels().then(setGpuStatus)}
                className="hover:text-[var(--lime-text)] underline underline-offset-2"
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
                      <div className="flex justify-between text-[10.5px] tabular-nums text-[var(--lime-text-secondary)]">
                        <span>GPU {g.index}</span>
                        <span>
                          {(g.usedMib / 1024).toFixed(1)} / {(g.totalMib / 1024).toFixed(0)} GB
                        </span>
                      </div>
                      <div className="h-1 rounded-full bg-[var(--lime-border-strong)] overflow-hidden">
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
              <div className="text-[11px] text-[var(--lime-text-secondary)]">Idle</div>
            )}

            <div className="pt-1.5 border-t border-[var(--lime-border)] flex items-center justify-between text-[11px] text-[var(--lime-text-secondary)]">
              <span>
                {gpuStatus?.loadedOllamaModels.length
                  ? `${gpuStatus.loadedOllamaModels.length} loaded`
                  : gpuStatus?.comfyBusy
                    ? 'ComfyUI active'
                    : '0 MB model VRAM'}
              </span>
              <button
                onClick={() => void handleUpdateSettings({ theme: isDark ? 'light' : 'dark' })}
                className="p-1 rounded-md hover:bg-[var(--lime-tan)] text-[var(--lime-text)]"
                title={isDark ? 'Switch to Light mode' : 'Switch to Dark mode'}
                aria-label={isDark ? 'Switch to Light mode' : 'Switch to Dark mode'}
              >
                {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area with quiet drag header */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <div className="h-[38px] shrink-0 app-drag" />
        <main className="flex-1 min-h-0 overflow-hidden">
          {tab === 'home' && (
            <HomeView
              settings={settings}
              isDark={isDark}
              dictations={dictations}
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
              onOpenInChat={(text, title) => void handleOpenInChat(text, title)}
            />
          )}
          {tab === 'meetings' && (
            <MeetingsView
              meetings={meetings}
              isRecordingMeeting={isRecordingMeeting}
              onStartMeeting={(title) => void startMeetingFlow(title, 'Manual')}
              onStopMeeting={() => void stopMeetingFlow()}
              onAskAboutMeeting={(title, body) => void handleOpenInChat(body, `Meeting: ${title}`)}
            />
          )}
          {tab === 'chats' && (
            <ChatsView
              settings={settings}
              models={models}
              initialConversationId={activeChatId}
              onArtifactSaved={() => setArtifactsTick((t) => t + 1)}
            />
          )}
          {tab === 'artifacts' && (
            <ArtifactsView
              settings={settings}
              refreshTick={artifactsTick}
              onChangeArtifactsFolder={() => void handleChangeArtifactsFolder()}
            />
          )}
          {tab === 'whatsapp' && (
            <WhatsAppView settings={settings} onUpdateSettings={(p) => void handleUpdateSettings(p)} />
          )}
          {tab === 'settings' && (
            <SettingsView settings={settings} models={models} onUpdateSettings={(p) => void handleUpdateSettings(p)} />
          )}
        </main>
      </div>
    </div>
  );
}
