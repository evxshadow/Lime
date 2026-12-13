import React, { useState } from 'react';
import {
  Clipboard,
  Copy,
  Keyboard,
  MessageSquare,
  Mic,
  Monitor,
  MonitorOff,
  Radio,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { DictationRecord, LimeSettings } from '../../shared/types';
import heroLight from '../assets/lime-hero-light.png';
import heroDark from '../assets/lime-hero-dark.png';

interface HomeViewProps {
  settings: LimeSettings;
  isDark: boolean;
  dictations: DictationRecord[];
  isCapturingVoice: 'dictate' | 'ask' | null;
  isRecordingMeeting: boolean;
  onStartVoice: (mode: 'dictate' | 'ask') => void;
  onStopVoice: () => void;
  onCancelVoice: () => void;
  onToggleAskScreen: () => void;
  onToggleMeeting: () => void;
  onOpenInChat: (seedText: string, title?: string) => void;
}

function ShortcutKeycap({ label, role }: { label: string; role: string }) {
  return (
    <div
      className="flex h-[62px] min-w-[88px] max-w-[190px] shrink-0 flex-col items-start justify-between rounded-[14px] border border-[rgba(26,26,23,0.14)] bg-gradient-to-b from-white to-[#EFEFEC] px-3 pt-2 pb-2 text-[#1a1a17] shadow-[0_5px_12px_rgba(26,26,23,0.22)]"
      aria-label={`${role}: ${label}`}
    >
      <div className="flex items-center gap-1.5 text-[10.5px] text-[#5a5a4e]">
        <Keyboard className="w-3 h-3" aria-hidden="true" />
        <span>{role}</span>
      </div>
      <span className="self-end text-[12px] font-semibold font-mono tracking-tight">{label}</span>
    </div>
  );
}

export function HomeView({
  settings,
  isDark,
  dictations,
  isCapturingVoice,
  isRecordingMeeting,
  onStartVoice,
  onStopVoice,
  onCancelVoice,
  onToggleAskScreen,
  onToggleMeeting,
  onOpenInChat,
}: HomeViewProps) {
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = dictations.filter((d) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      d.transcript.toLowerCase().includes(q) ||
      (d.response ?? '').toLowerCase().includes(q) ||
      (d.activeApp ?? '').toLowerCase().includes(q)
    );
  });

  const handleCopy = async (id: string, text: string) => {
    await window.lime.copyText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };

  return (
    <div className="h-full overflow-y-auto px-7 pb-7 pt-2">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Lemon-style Editorial Hero Banner */}
        <section className="relative h-[208px] rounded-[20px] overflow-hidden border border-[var(--lime-border)] bg-[var(--lime-surface)]">
          <img
            src={isDark ? heroDark : heroLight}
            alt=""
            draggable={false}
            className="absolute inset-0 w-full h-full object-cover object-right select-none"
          />
          <div className="absolute inset-0" style={{ background: 'var(--lime-hero-veil)' }} aria-hidden="true" />

          <div className="relative h-full px-7 py-6 flex flex-col justify-between">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h1 className="font-serif-display text-[28px] leading-tight font-medium tracking-tight">
                Ready when you are
              </h1>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => (isCapturingVoice === 'dictate' ? onStopVoice() : onStartVoice('dictate'))}
                  disabled={isCapturingVoice === 'ask'}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-[11px] text-xs font-medium transition ${
                    isCapturingVoice === 'dictate'
                      ? 'bg-red-600 text-white'
                      : 'bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] hover:opacity-90'
                  }`}
                >
                  {isCapturingVoice === 'dictate' ? (
                    <Square className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Mic className="w-3.5 h-3.5" />
                  )}
                  {isCapturingVoice === 'dictate' ? 'Stop' : 'Dictate'}
                </button>

                <button
                  onClick={() => (isCapturingVoice === 'ask' ? onStopVoice() : onStartVoice('ask'))}
                  disabled={isCapturingVoice === 'dictate'}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-[11px] text-xs font-medium border transition ${
                    isCapturingVoice === 'ask'
                      ? 'bg-red-600 border-red-600 text-white'
                      : 'bg-[var(--lime-surface)] border-[var(--lime-border-strong)] hover:bg-[var(--lime-tint)]'
                  }`}
                >
                  {isCapturingVoice === 'ask' ? (
                    <Square className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {isCapturingVoice === 'ask' ? 'Stop' : 'Ask'}
                </button>

                {isCapturingVoice && (
                  <button
                    onClick={onCancelVoice}
                    className="p-2 rounded-[11px] bg-[var(--lime-surface)] border border-[var(--lime-border-strong)] hover:bg-[var(--lime-tint)]"
                    title="Cancel"
                    aria-label="Cancel voice capture"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  onClick={onToggleAskScreen}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-[11px] text-xs font-medium border transition ${
                    settings.askIncludeScreen
                      ? 'bg-[var(--lime-accent)] border-[var(--lime-border-strong)] text-[#1a1a17]'
                      : 'bg-[var(--lime-surface)] border-[var(--lime-border)] text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)]'
                  }`}
                  title="Toggle whether Ask Lime captures your screen"
                >
                  {settings.askIncludeScreen ? (
                    <Monitor className="w-3.5 h-3.5" />
                  ) : (
                    <MonitorOff className="w-3.5 h-3.5" />
                  )}
                  <span>Screen {settings.askIncludeScreen ? 'On' : 'Off'}</span>
                </button>

                <button
                  onClick={onToggleMeeting}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-[11px] text-xs font-medium border transition ${
                    isRecordingMeeting
                      ? 'bg-red-600 border-red-600 text-white'
                      : 'bg-[var(--lime-surface)] border-[var(--lime-border-strong)] hover:bg-[var(--lime-tint)]'
                  }`}
                >
                  {isRecordingMeeting ? <Square className="w-3.5 h-3.5 fill-current" /> : <Radio className="w-3.5 h-3.5" />}
                  {isRecordingMeeting ? 'Stop' : 'Record'}
                </button>
              </div>
            </div>

            <div className="flex items-end gap-3">
              <ShortcutKeycap label={settings.dictateHotkey} role="Dictate · Type" />
              <ShortcutKeycap
                label={settings.askHotkey}
                role={settings.askIncludeScreen ? 'Ask · AI + Screen' : 'Ask · AI'}
              />
            </div>
          </div>
        </section>

        {/* Recent History */}
        <section className="rounded-[18px] bg-[var(--lime-surface)] border border-[var(--lime-border)] overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[var(--lime-border)]">
            <h2 className="text-xs font-medium text-[var(--lime-text-secondary)]">Recent ({filtered.length})</h2>
            <div className="relative w-60">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--lime-text-secondary)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs"
              />
            </div>
          </div>

          <div className="divide-y divide-[var(--lime-border)]">
            {filtered.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-[var(--lime-text-secondary)]">
                Hold <span className="font-mono font-medium text-[var(--lime-text)]">{settings.dictateHotkey}</span> to dictate.
              </div>
            ) : (
              filtered.map((item) => {
                const targetText = item.response || item.transcript;
                return (
                  <div key={item.id} className="group px-5 py-4 hover:bg-[var(--lime-tint)]/60 transition">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 text-[11px] text-[var(--lime-text-secondary)]">
                        <span className="px-2 py-0.5 rounded-md bg-[var(--lime-tan)] text-[var(--lime-text)] font-medium">
                          {item.mode === 'ask' ? 'Ask' : 'Dictation'}
                        </span>
                        {item.activeApp && <span>{item.activeApp}</span>}
                        {item.language && <span className="uppercase font-mono">{item.language}</span>}
                        <span>
                          {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 opacity-80 group-hover:opacity-100">
                        <button
                          onClick={() => void handleCopy(item.id, targetText)}
                          className="px-2 py-1 rounded-md text-[11px] bg-[var(--lime-tint)] border border-[var(--lime-border)] hover:border-[var(--lime-border-strong)] flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" /> {copiedId === item.id ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          onClick={() => void window.lime.pasteText(targetText)}
                          className="px-2 py-1 rounded-md text-[11px] bg-[var(--lime-tint)] border border-[var(--lime-border)] hover:border-[var(--lime-border-strong)] flex items-center gap-1"
                        >
                          <Clipboard className="w-3 h-3" /> Paste
                        </button>
                        <button
                          onClick={() => onOpenInChat(targetText, item.transcript.slice(0, 44))}
                          className="px-2 py-1 rounded-md text-[11px] bg-[var(--lime-tint)] border border-[var(--lime-border)] hover:border-[var(--lime-border-strong)] flex items-center gap-1"
                        >
                          <MessageSquare className="w-3 h-3" /> Chat
                        </button>
                      </div>
                    </div>

                    <p className="text-[13.5px] leading-relaxed">{item.transcript}</p>
                    {item.response && (
                      <div className="mt-2 p-3 rounded-xl bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs leading-relaxed whitespace-pre-wrap">
                        {item.response}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
