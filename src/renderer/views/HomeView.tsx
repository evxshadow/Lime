import React, { useState } from 'react';
import {
  Clipboard,
  Copy,
  Keyboard,
  MessageSquare,
  Mic,
  Radio,
  Search,
  Sparkles,
  Square,
} from 'lucide-react';
import type { DictationRecord, LimeSettings } from '../../shared/types';

interface HomeViewProps {
  settings: LimeSettings;
  dictations: DictationRecord[];
  isCapturingVoice: 'dictate' | 'ask' | null;
  isRecordingMeeting: boolean;
  onStartVoice: (mode: 'dictate' | 'ask') => void;
  onStopVoice: () => void;
  onToggleMeeting: () => void;
  onOpenInChat: (seedText: string, title?: string) => void;
}

export function HomeView({
  settings,
  dictations,
  isCapturingVoice,
  isRecordingMeeting,
  onStartVoice,
  onStopVoice,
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
    <div className="h-full flex flex-col gap-5 p-6 overflow-y-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Voice & Quick Capture</h1>
          <p className="text-xs text-[var(--lime-muted)] mt-0.5">
            Instant zero-VRAM capture on hotkey press. GPU models load on demand and unload automatically when done.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => (isCapturingVoice === 'dictate' ? onStopVoice() : onStartVoice('dictate'))}
            disabled={isCapturingVoice === 'ask'}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
              isCapturingVoice === 'dictate'
                ? 'bg-red-500 text-white hover:bg-red-400'
                : 'bg-lime-500 text-[#0c110d] hover:bg-lime-400'
            }`}
          >
            {isCapturingVoice === 'dictate' ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-3.5 h-3.5" />}
            {isCapturingVoice === 'dictate' ? 'Stop Dictation' : 'Dictate Now'}
          </button>

          <button
            onClick={() => (isCapturingVoice === 'ask' ? onStopVoice() : onStartVoice('ask'))}
            disabled={isCapturingVoice === 'dictate'}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
              isCapturingVoice === 'ask'
                ? 'bg-red-500 border-red-500 text-white'
                : 'bg-[var(--lime-surface)] border-[var(--lime-border)] hover:border-lime-500/50'
            }`}
          >
            {isCapturingVoice === 'ask' ? <Square className="w-3.5 h-3.5 fill-current" /> : <Sparkles className="w-3.5 h-3.5 text-lime-400" />}
            {isCapturingVoice === 'ask' ? 'Stop & Ask' : 'Ask with Screen'}
          </button>

          <button
            onClick={onToggleMeeting}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
              isRecordingMeeting
                ? 'bg-red-500/15 border-red-500/50 text-red-400 hover:bg-red-500/25'
                : 'bg-[var(--lime-surface)] border-[var(--lime-border)] hover:border-lime-500/50'
            }`}
          >
            {isRecordingMeeting ? <Square className="w-3.5 h-3.5 fill-current" /> : <Radio className="w-3.5 h-3.5 text-lime-400" />}
            {isRecordingMeeting ? 'Stop Meeting' : 'Record Meeting'}
          </button>
        </div>
      </div>

      {/* Hotkey Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="rounded-xl bg-[var(--lime-surface)] border border-[var(--lime-border)] p-3.5 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-lime-500/15 text-lime-400 flex items-center justify-center shrink-0">
            <Keyboard className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] text-[var(--lime-muted)]">Dictate & Auto-Paste ({settings.hotkeyMode})</div>
            <div className="text-sm font-semibold font-mono">{settings.dictateHotkey}</div>
          </div>
        </div>

        <div className="rounded-xl bg-[var(--lime-surface)] border border-[var(--lime-border)] p-3.5 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-lime-500/15 text-lime-400 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] text-[var(--lime-muted)]">Ask Lime + Instant Screen Snapshot</div>
            <div className="text-sm font-semibold font-mono">{settings.askHotkey}</div>
          </div>
        </div>

        <div className="rounded-xl bg-[var(--lime-surface)] border border-[var(--lime-border)] p-3.5 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-lime-500/15 text-lime-400 flex items-center justify-center shrink-0">
            <Radio className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] text-[var(--lime-muted)]">Meeting Auto-Detect & GPU Unload</div>
            <div className="text-sm font-semibold">
              {settings.meetingDetectionEnabled ? 'Auto-Popup On' : 'Manual'} •{' '}
              {settings.gpuUnloadMode === 'immediate' ? 'Unload 0s' : `Unload ${settings.gpuCooldownSec}s`}
            </div>
          </div>
        </div>
      </div>

      {/* History List */}
      <div className="flex-1 flex flex-col min-h-0 rounded-2xl bg-[var(--lime-surface)] border border-[var(--lime-border)] overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--lime-border)]">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--lime-muted)]">
            Recent Dictations & Voice Queries ({filtered.length})
          </span>
          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--lime-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search transcripts..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs focus:outline-none focus:border-lime-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[var(--lime-border)]">
          {filtered.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--lime-muted)]">
              No voice captures yet. Hold <span className="font-mono font-semibold text-lime-400">{settings.dictateHotkey}</span> anywhere in Windows to dictate, or press <span className="font-mono font-semibold text-lime-400">{settings.askHotkey}</span> to ask about your active screen.
            </div>
          ) : (
            filtered.map((item) => {
              const targetText = item.response || item.transcript;
              return (
                <div key={item.id} className="p-4 hover:bg-[var(--lime-surface-2)]/50 transition">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 text-[11px]">
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold ${
                          item.mode === 'ask'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-lime-500/15 text-lime-400'
                        }`}
                      >
                        {item.mode === 'ask' ? 'Ask Lime' : 'Dictation'}
                      </span>
                      {item.activeApp && <span className="text-[var(--lime-muted)]">{item.activeApp}</span>}
                      {item.language && (
                        <span className="text-[var(--lime-muted)] uppercase font-mono">{item.language}</span>
                      )}
                      <span className="text-[var(--lime-muted)]">
                        {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => void handleCopy(item.id, targetText)}
                        className="px-2 py-1 rounded-md text-[11px] bg-[var(--lime-surface-2)] hover:bg-lime-500/20 flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" /> {copiedId === item.id ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        onClick={() => void window.lime.pasteText(targetText)}
                        className="px-2 py-1 rounded-md text-[11px] bg-[var(--lime-surface-2)] hover:bg-lime-500/20 flex items-center gap-1"
                      >
                        <Clipboard className="w-3 h-3" /> Paste
                      </button>
                      <button
                        onClick={() => onOpenInChat(targetText, item.transcript.slice(0, 44))}
                        className="px-2 py-1 rounded-md text-[11px] bg-[var(--lime-surface-2)] hover:bg-lime-500/20 flex items-center gap-1"
                      >
                        <MessageSquare className="w-3 h-3" /> Chat
                      </button>
                    </div>
                  </div>

                  <p className="text-sm leading-relaxed">{item.transcript}</p>
                  {item.response && (
                    <div className="mt-2 p-3 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs leading-relaxed whitespace-pre-wrap">
                      {item.response}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
