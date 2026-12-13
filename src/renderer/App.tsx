import React, { useEffect, useRef, useState } from 'react';
import {
  Cpu,
  FolderOpen,
  MessageSquare,
  Mic,
  Power,
  Radio,
  Settings,
  Smartphone,
} from 'lucide-react';
import type { DictationRecord, GpuSystemStatus, LimeSettings, MeetingRecord } from '../shared/types';
import { MeetingAudioEngine, VoiceCaptureEngine } from './audio/audioEngine';
import { ArtifactsView } from './views/ArtifactsView';
import { ChatsView } from './views/ChatsView';
import { HomeView } from './views/HomeView';
import { MeetingsView } from './views/MeetingsView';
import { SettingsView } from './views/SettingsView';
import { WhatsAppView } from './views/WhatsAppView';

type TabKey = 'home' | 'chats' | 'meetings' | 'artifacts' | 'whatsapp' | 'settings';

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
    const root = document.documentElement;
    if (settings.theme === 'light') root.classList.remove('dark');
    else root.classList.add('dark');
  }, [settings]);

  // Initial load & live IPC subscriptions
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

  const beginVoiceCapture = async (mode: 'dictate' | 'ask', captureId: string) => {
    if (voiceEngineRef.current.isRecording) return;
    activeCaptureRef.current = { captureId, mode };
    setIsCapturingVoice(mode);
    try {
      await voiceEngineRef.current.start(settingsRef.current?.micDeviceId);
    } catch {
      activeCaptureRef.current = null;
      setIsCapturingVoice(null);
    }
  };

  const finishVoiceCapture = async (mode?: 'dictate' | 'ask', captureId?: string) => {
    if (!voiceEngineRef.current.isRecording) return;
    const cur = activeCaptureRef.current;
    const finalMode = mode ?? cur?.mode ?? 'dictate';
    const finalId = captureId || cur?.captureId || '';
    activeCaptureRef.current = null;
    setIsCapturingVoice(null);

    const audio = await voiceEngineRef.current.stop();
    if (audio.durationMs < 180) return;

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
    const conv = await window.lime.createConversation(title || 'New Chat', settings.chatModel);
    await window.lime.sendChatMessage({
      conversationId: conv.id,
      content: `Use the following context and help me with follow-up questions:\n\n${seedText.slice(0, 14000)}`,
      model: settings.chatModel,
    });
    setActiveChatId(conv.id);
    setTab('chats');
  };

  const handleChangeArtifactsFolder = async () => {
    if (!settings) return;
    const picked = await window.lime.pickFolder('Select Artifacts Folder', settings.artifactsDir);
    if (picked) {
      await handleUpdateSettings({ artifactsDir: picked });
      setArtifactsTick((t) => t + 1);
    }
  };

  if (!settings) {
    return (
      <div className="h-full flex items-center justify-center bg-[#0c0f0d] text-lime-400 text-xs font-mono">
        Starting Lime...
      </div>
    );
  }

  const navItems: Array<{ key: TabKey; label: string; icon: React.ReactNode; badge?: string }> = [
    { key: 'home', label: 'Voice & Home', icon: <Mic className="w-4 h-4" /> },
    { key: 'chats', label: 'Agent Chats', icon: <MessageSquare className="w-4 h-4" /> },
    {
      key: 'meetings',
      label: 'Meetings',
      icon: <Radio className="w-4 h-4" />,
      badge: isRecordingMeeting ? 'REC' : undefined,
    },
    { key: 'artifacts', label: 'Artifacts', icon: <FolderOpen className="w-4 h-4" /> },
    { key: 'whatsapp', label: 'WhatsApp', icon: <Smartphone className="w-4 h-4" /> },
    { key: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="h-full flex flex-col bg-[var(--lime-bg)] text-[var(--lime-text)] overflow-hidden">
      {/* Frameless Custom Titlebar */}
      <header className="h-[38px] shrink-0 border-b border-[var(--lime-border)] bg-[var(--lime-surface)] flex items-center px-4 app-drag select-none">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-full bg-gradient-to-br from-lime-400 to-lime-600 flex items-center justify-center text-[#0b100c] font-black text-[11px]">
            L
          </div>
          <span className="text-xs font-bold tracking-wide">LIME</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-lime-500/15 text-lime-400 font-mono">
            100% LOCAL
          </span>
        </div>
        {gpuStatus?.activeJob && (
          <div className="ml-4 flex items-center gap-1.5 text-[11px] text-lime-300">
            <span className="w-2 h-2 rounded-full bg-lime-400 animate-pulse" />
            <span>{gpuStatus.activeJob}</span>
          </div>
        )}
      </header>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Navigation Rail */}
        <aside className="w-56 shrink-0 border-r border-[var(--lime-border)] bg-[var(--lime-surface)] flex flex-col justify-between p-2.5">
          <nav className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition ${
                  tab === item.key
                    ? 'bg-lime-500/15 text-lime-400 border border-lime-500/35 font-semibold'
                    : 'text-[var(--lime-muted)] hover:text-[var(--lime-text)] hover:bg-[var(--lime-surface-2)] border border-transparent'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.badge && (
                  <span className="ml-auto px-1.5 py-0.5 rounded bg-red-500 text-white text-[9px] font-bold animate-pulse">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {/* Live Dual-GPU Monitor Card */}
          <div className="rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span className="flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-lime-400" /> Local GPUs
              </span>
              <button
                onClick={() => void window.lime.unloadGpuModels().then(setGpuStatus)}
                className="text-[10px] px-1.5 py-0.5 rounded bg-lime-500/15 text-lime-300 hover:bg-lime-500/25 flex items-center gap-1"
                title="Immediately unload Ollama models from VRAM"
              >
                <Power className="w-2.5 h-2.5" /> Unload
              </button>
            </div>

            {gpuStatus?.gpus && gpuStatus.gpus.length > 0 ? (
              <div className="space-y-1.5">
                {gpuStatus.gpus.map((g) => {
                  const pct = Math.min(100, Math.round((g.usedMib / Math.max(1, g.totalMib)) * 100));
                  return (
                    <div key={g.index} className="space-y-0.5">
                      <div className="flex justify-between text-[10px] font-mono text-[var(--lime-muted)]">
                        <span>GPU {g.index}</span>
                        <span>
                          {(g.usedMib / 1024).toFixed(1)} / {(g.totalMib / 1024).toFixed(0)} GB
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-black/30 overflow-hidden">
                        <div
                          className={`h-full transition-all ${pct > 80 ? 'bg-amber-400' : 'bg-lime-400'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-[10px] text-[var(--lime-muted)]">Reading nvidia-smi...</div>
            )}

            <div className="text-[10px] text-[var(--lime-muted)] flex items-center justify-between pt-1 border-t border-[var(--lime-border)]">
              <span>Ollama: {gpuStatus?.loadedOllamaModels.length ? `${gpuStatus.loadedOllamaModels.length} loaded` : 'Idle (0 VRAM)'}</span>
              {gpuStatus?.comfyBusy && <span className="text-amber-400 font-semibold">Comfy Busy</span>}
            </div>
          </div>
        </aside>

        {/* Active View */}
        <main className="flex-1 min-w-0 overflow-hidden">
          {tab === 'home' && (
            <HomeView
              settings={settings}
              dictations={dictations}
              isCapturingVoice={isCapturingVoice}
              isRecordingMeeting={isRecordingMeeting}
              onStartVoice={(m) => void handleManualVoiceStart(m)}
              onStopVoice={() => void finishVoiceCapture()}
              onToggleMeeting={() => (isRecordingMeeting ? void stopMeetingFlow() : void startMeetingFlow())}
              onOpenInChat={(text, title) => void handleOpenInChat(text, title)}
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
          {tab === 'meetings' && (
            <MeetingsView
              meetings={meetings}
              isRecordingMeeting={isRecordingMeeting}
              onStartMeeting={(title) => void startMeetingFlow(title, 'Manual')}
              onStopMeeting={() => void stopMeetingFlow()}
              onAskAboutMeeting={(title, body) => void handleOpenInChat(body, `Meeting: ${title}`)}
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
