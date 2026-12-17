import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Check, Clipboard, Copy, MessageSquare, Mic, Monitor, Radio, Sparkles, Square, X } from 'lucide-react';
import type { FloatingWidgetState } from '../shared/types';
import './index.css';

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function AudioBars({ level, tone }: { level: number; tone: 'amber' | 'lime' }) {
  const weights = [0.45, 0.78, 1.0, 0.84, 0.52];
  const color = tone === 'amber' ? '#ff9f43' : '#bcec70';
  return (
    <div className="flex items-center gap-[2.5px] h-4">
      {weights.map((w, idx) => {
        const pct = Math.max(20, Math.min(100, Math.round((level * w + 0.14) * 100)));
        return (
          <span
            key={idx}
            className="w-[2.5px] rounded-full transition-all duration-75"
            style={{ height: `${pct}%`, backgroundColor: color }}
          />
        );
      })}
    </div>
  );
}

function FloatingOverlay() {
  const [state, setState] = useState<FloatingWidgetState>({ mode: 'hidden' });
  const [levels, setLevels] = useState<{ level: number; micLevel?: number; systemLevel?: number }>({ level: 0 });
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    let lastRealClickAt = 0;
    const onRealClick = () => {
      lastRealClickAt = Date.now();
    };
    window.addEventListener('click', onRealClick, true);

    const u1 = window.lime.onWidgetState((next) => {
      setState(next);
      if (typeof next.elapsedSec === 'number') setElapsedSec(next.elapsedSec);
      if (next.mode === 'hidden') {
        setLevels({ level: 0, micLevel: 0, systemLevel: 0 });
      }
    });
    const u2 = window.lime.onWidgetAudioLevel(setLevels);
    const u3 = window.lime.onWidgetElapsed(setElapsedSec);
    const u4 = window.lime.onWidgetClickFallback((pt) => {
      const invokedAt = Date.now();
      setTimeout(() => {
        if (lastRealClickAt >= invokedAt - 10) return;
        const el = document.elementFromPoint(pt.x, pt.y);
        const btn = el?.closest('button');
        if (btn) {
          btn.click();
        }
      }, 35);
    });

    return () => {
      window.removeEventListener('click', onRealClick, true);
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  if (state.mode === 'hidden') return null;

  const isDictate = state.mode === 'listening_dictate';
  const isListening = state.mode === 'listening_dictate' || state.mode === 'listening_ask';

  return (
    <div className="w-full h-full flex justify-center items-start bg-transparent">
      <div
        className="w-full rounded-b-[18px] bg-[#0c0c0c] text-[#fbfbed]"
        style={{
          boxShadow: isDictate
            ? 'inset 0 0 0 1px rgba(255, 159, 67, 0.35), 0 8px 24px rgba(0,0,0,0.45)'
            : isListening || state.mode === 'meeting_recording'
              ? 'inset 0 0 0 1px rgba(188, 236, 112, 0.32), 0 8px 24px rgba(0,0,0,0.45)'
              : 'inset 0 0 0 0.75px rgba(235, 235, 225, 0.22), 0 8px 24px rgba(0,0,0,0.45)',
        }}
      >
        {/* Listening: Dictate or Ask */}
        {isListening && (
          <div className="flex items-center gap-2.5 px-3.5 py-2.5 h-[54px]">
            <div
              className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
              style={{
                background: isDictate ? 'rgba(255, 159, 67, 0.16)' : 'rgba(188, 236, 112, 0.16)',
                color: isDictate ? '#ff9f43' : '#bcec70',
              }}
            >
              {state.mode === 'listening_ask' ? <Sparkles className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            </div>

            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium">{state.mode === 'listening_ask' ? 'Ask' : 'Dictating'}</span>
                {state.latched && (
                  <span className="px-1.5 py-0.2 rounded-full bg-white/12 text-[9.5px] font-medium text-[#fbfbed]/80">
                    Latched
                  </span>
                )}
                {state.mode === 'listening_ask' && state.includeScreen && (
                  <span className="inline-flex items-center gap-1 px-1.5 rounded bg-white/10 text-[10px] text-[#bcec70]">
                    <Monitor className="w-2.5 h-2.5" /> Screen
                  </span>
                )}
              </div>
              {state.activeApp && (
                <span className="text-[10px] text-[#fbfbed]/60 truncate max-w-[115px]">{state.activeApp}</span>
              )}
            </div>

            <div className="ml-auto pl-1">
              <AudioBars level={levels.level ?? 0} tone={isDictate ? 'amber' : 'lime'} />
            </div>

            <button
              type="button"
              onClick={() => void window.lime.widgetAction({ type: 'voice_stop' })}
              className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-[#fbfbed] cursor-pointer"
              title="Finish & process"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void window.lime.widgetAction({ type: 'voice_cancel' })}
              className="p-1.5 rounded-lg bg-white/8 hover:bg-white/20 text-[#fbfbed]/80 hover:text-white cursor-pointer"
              title="Cancel (Esc)"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Processing */}
        {state.mode === 'processing' && (
          <div className="flex items-center gap-2.5 px-3.5 h-[48px]">
            <div className="w-3.5 h-3.5 rounded-full border-2 border-white/20 border-t-[#bcec70] animate-spin shrink-0" />
            <span className="text-xs font-medium truncate">{state.title || 'Processing'}</span>
            <button
              type="button"
              onClick={() => void window.lime.widgetAction({ type: 'voice_cancel' })}
              className="ml-auto p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#fbfbed]/80 hover:text-white cursor-pointer"
              title="Cancel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Ask Response Card */}
        {state.mode === 'response' && (
          <div className="p-3.5 h-[245px] flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-medium text-[#fbfbed]/75 truncate">{state.activeApp || 'Lime'}</span>
              <button
                type="button"
                onClick={() => void window.lime.widgetAction({ type: 'dismiss' })}
                className="p-1.5 rounded-lg bg-white/8 hover:bg-white/20 text-[#fbfbed]/80 hover:text-white cursor-pointer"
                title="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="text-xs leading-relaxed text-[#fbfbed] flex-1 overflow-y-auto whitespace-pre-wrap pr-1">
              {state.responseText}
            </div>
            <div className="flex items-center gap-1.5 mt-2.5 pt-2 border-t border-white/12">
              <button
                type="button"
                onClick={() => void window.lime.widgetAction({ type: 'paste', payload: state.responseText })}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#fbfbed] text-[#1a1a17] text-xs font-medium cursor-pointer"
              >
                <Clipboard className="w-3 h-3" /> Paste
              </button>
              <button
                type="button"
                onClick={() => void window.lime.widgetAction({ type: 'copy', payload: state.responseText })}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/12 hover:bg-white/20 text-xs cursor-pointer"
              >
                <Copy className="w-3 h-3" /> Copy
              </button>
              <button
                type="button"
                onClick={() => void window.lime.widgetAction({ type: 'open_chat', payload: state.responseText })}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/12 hover:bg-white/20 text-xs ml-auto cursor-pointer"
              >
                <MessageSquare className="w-3 h-3" /> Chat
              </button>
            </div>
          </div>
        )}

        {/* Meeting Auto-Detected Prompt */}
        {state.mode === 'meeting_prompt' && (
          <div className="flex items-center gap-2.5 px-4 h-[52px]">
            <Radio className="w-4 h-4 text-[#bcec70] shrink-0" />
            <span className="text-xs font-medium truncate">{state.meetingApp || 'Meeting'} call</span>
            <button
              type="button"
              onClick={() => void window.lime.widgetAction({ type: 'meeting_start', payload: state.meetingApp })}
              className="ml-auto px-3 py-1.5 rounded-lg bg-[#bcec70] text-[#1a1a17] text-xs font-semibold shrink-0 cursor-pointer"
            >
              Start
            </button>
            <button
              type="button"
              onClick={() => void window.lime.widgetAction({ type: 'meeting_dismiss' })}
              className="p-1.5 rounded-lg bg-white/8 hover:bg-white/20 text-[#fbfbed]/80 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Active Meeting Recording */}
        {state.mode === 'meeting_recording' && (
          <div className="flex items-center gap-2.5 px-3.5 h-[52px]">
            <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
            <span className="text-xs font-medium truncate max-w-[100px]">{state.meetingApp || 'Recording'}</span>
            <span className="text-xs font-mono text-[#fbfbed]/75 tabular-nums">{formatElapsed(elapsedSec)}</span>

            <div className="flex items-center gap-2 text-[10px] text-[#fbfbed]/60">
              <div className="flex items-center gap-1">
                <span>MIC</span>
                <div className="w-7 h-1 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full bg-[#bcec70] transition-all duration-100"
                    style={{ width: `${Math.round((levels.micLevel ?? 0) * 100)}%` }}
                  />
                </div>
              </div>
              <div className="flex items-center gap-1">
                <span>SYS</span>
                <div className="w-7 h-1 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full bg-[#fbfbed] transition-all duration-100"
                    style={{ width: `${Math.round((levels.systemLevel ?? 0) * 100)}%` }}
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void window.lime.widgetAction({ type: 'meeting_stop' })}
              className="ml-auto flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium shrink-0 cursor-pointer"
            >
              <Square className="w-2.5 h-2.5 fill-current" /> Stop
            </button>
          </div>
        )}

        {/* Meeting End Prompt */}
        {state.mode === 'meeting_end_prompt' && (
          <div className="flex items-center gap-2.5 px-4 h-[52px]">
            <span className="text-xs font-medium truncate">{state.meetingApp || 'Meeting'} ended</span>
            <button
              type="button"
              onClick={() => void window.lime.widgetAction({ type: 'meeting_stop' })}
              className="ml-auto px-3 py-1.5 rounded-lg bg-[#bcec70] text-[#1a1a17] text-xs font-semibold shrink-0 cursor-pointer"
            >
              Stop
            </button>
            <button
              type="button"
              onClick={() => void window.lime.widgetAction({ type: 'dismiss' })}
              className="p-1.5 rounded-lg bg-white/8 hover:bg-white/20 text-[#fbfbed]/80 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Toast */}
        {state.mode === 'toast' && (
          <div className="flex items-center gap-2 px-4 h-[48px]">
            <Check className="w-3.5 h-3.5 text-[#bcec70] shrink-0" />
            <span className="text-xs font-medium truncate flex-1">{state.title}</span>
            <button
              type="button"
              onClick={() => void window.lime.widgetAction({ type: 'dismiss' })}
              className="p-1 rounded-lg hover:bg-white/15 text-[#fbfbed]/60 hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById('floating-root')!).render(<FloatingOverlay />);
