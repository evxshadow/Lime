import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Check, Clipboard, Copy, MessageSquare, Mic, Radio, Sparkles, Square, X } from 'lucide-react';
import type { FloatingWidgetState } from '../shared/types';
import './index.css';

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function AudioBars({ level }: { level: number }) {
  const weights = [0.45, 0.78, 1.0, 0.86, 0.55];
  return (
    <div className="flex items-center gap-[3px] h-5">
      {weights.map((w, idx) => {
        const pct = Math.max(18, Math.min(100, Math.round((level * w + 0.12) * 100)));
        return (
          <span
            key={idx}
            className="w-[3px] rounded-full bg-lime-400 transition-all duration-75"
            style={{ height: `${pct}%` }}
          />
        );
      })}
    </div>
  );
}

function FloatingOverlay() {
  const [state, setState] = useState<FloatingWidgetState>({ mode: 'hidden' });
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const unsub = window.lime.onWidgetState((next) => setState(next));
    return unsub;
  }, []);

  useEffect(() => {
    if (state.mode === 'hidden' || !cardRef.current) {
      window.lime.widgetSetHitRect(null);
      return;
    }
    const report = () => {
      const el = cardRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      window.lime.widgetSetHitRect({
        x: Math.floor(r.left),
        y: Math.floor(r.top),
        width: Math.ceil(r.width),
        height: Math.ceil(r.height),
      });
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(cardRef.current);
    return () => ro.disconnect();
  }, [state.mode, state.responseText]);

  if (state.mode === 'hidden') return null;

  return (
    <div className="w-full flex justify-center pt-1 px-2">
      <div
        ref={cardRef}
        className="pointer-events-auto rounded-2xl bg-[#111512]/95 border border-lime-500/35 shadow-[0_12px_36px_rgba(0,0,0,0.65)] text-[#eff5ef] backdrop-blur-md transition-all"
      >
        {/* Listening: Dictate or Ask Lime */}
        {(state.mode === 'listening_dictate' || state.mode === 'listening_ask') && (
          <div className="flex items-center gap-3 px-4 py-2.5 min-w-[240px]">
            <div className="w-7 h-7 rounded-full bg-lime-500/20 border border-lime-400/50 flex items-center justify-center text-lime-400">
              {state.mode === 'listening_ask' ? <Sparkles className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold tracking-tight text-lime-300">
                {state.mode === 'listening_ask' ? 'Ask Lime (Screen Captured)' : 'Dictating...'}
              </span>
              {state.activeApp && (
                <span className="text-[11px] text-[#8fa193] truncate max-w-[160px]">{state.activeApp}</span>
              )}
            </div>
            <div className="ml-auto pl-2">
              <AudioBars level={state.audioLevel ?? 0} />
            </div>
          </div>
        )}

        {/* Processing on GPU */}
        {state.mode === 'processing' && (
          <div className="flex items-center gap-3 px-4 py-2.5 min-w-[260px]">
            <div className="w-5 h-5 rounded-full border-2 border-lime-400/30 border-t-lime-400 animate-spin shrink-0" />
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-lime-300">{state.title || 'Processing locally...'}</span>
              {state.subtitle && (
                <span className="text-[11px] text-[#8fa193] truncate max-w-[260px]">{state.subtitle}</span>
              )}
            </div>
          </div>
        )}

        {/* Voice Ask Response Card */}
        {state.mode === 'response' && (
          <div className="w-[420px] p-3.5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-lime-400 shrink-0" />
                <span className="text-xs font-semibold text-lime-300 truncate">
                  Lime {state.activeApp ? `• ${state.activeApp}` : ''}
                </span>
              </div>
              <button
                onClick={() => void window.lime.widgetAction({ type: 'dismiss' })}
                className="p-1 rounded-md text-[#8fa193] hover:text-white hover:bg-white/10"
                title="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {state.transcriptText && (
              <p className="text-[11px] text-[#8fa193] mb-1.5 line-clamp-1 italic">“{state.transcriptText}”</p>
            )}
            <div className="text-xs leading-relaxed text-[#eef4ee] max-h-[145px] overflow-y-auto whitespace-pre-wrap pr-1">
              {state.responseText}
            </div>
            <div className="flex items-center gap-1.5 mt-3 pt-2 border-t border-white/10">
              <button
                onClick={() => void window.lime.widgetAction({ type: 'paste', payload: state.responseText })}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-lime-500 hover:bg-lime-400 text-[#0c110d] text-xs font-semibold"
              >
                <Clipboard className="w-3 h-3" /> Paste
              </button>
              <button
                onClick={() => void window.lime.widgetAction({ type: 'copy', payload: state.responseText })}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium"
              >
                <Copy className="w-3 h-3" /> Copy
              </button>
              <button
                onClick={() => void window.lime.widgetAction({ type: 'open_chat', payload: state.responseText })}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium ml-auto"
              >
                <MessageSquare className="w-3 h-3" /> Chat
              </button>
            </div>
          </div>
        )}

        {/* Meeting Auto-Detected Prompt */}
        {state.mode === 'meeting_prompt' && (
          <div className="flex items-center gap-3 px-4 py-2.5 w-[390px]">
            <div className="w-8 h-8 rounded-xl bg-lime-500/20 border border-lime-400/40 flex items-center justify-center text-lime-400 shrink-0">
              <Radio className="w-4 h-4" />
            </div>
            <div className="flex flex-col min-w-0 flex-1">
              <span className="text-xs font-semibold text-white truncate">{state.title || 'Meeting detected'}</span>
              <span className="text-[11px] text-[#8fa193] truncate">{state.subtitle}</span>
            </div>
            <button
              onClick={() => void window.lime.widgetAction({ type: 'meeting_start', payload: state.meetingApp })}
              className="px-3 py-1.5 rounded-lg bg-lime-500 hover:bg-lime-400 text-[#0b100c] text-xs font-bold shrink-0"
            >
              Start
            </button>
            <button
              onClick={() => void window.lime.widgetAction({ type: 'meeting_dismiss' })}
              className="p-1.5 rounded-lg text-[#8fa193] hover:text-white hover:bg-white/10"
              title="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Active Meeting Recording Pill */}
        {state.mode === 'meeting_recording' && (
          <div className="flex items-center gap-3 px-3.5 py-2 min-w-[330px]">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-white truncate max-w-[130px]">
                {state.meetingApp || 'Recording'}
              </span>
              <span className="text-[11px] font-mono text-lime-300">{formatElapsed(state.elapsedSec ?? 0)}</span>
            </div>

            {/* Dual MIC / SYS live health bars */}
            <div className="flex items-center gap-2 ml-1 text-[10px] text-[#8fa193]">
              <div className="flex items-center gap-1">
                <span>MIC</span>
                <div className="w-8 h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-lime-400 transition-all duration-100"
                    style={{ width: `${Math.round((state.micLevel ?? 0) * 100)}%` }}
                  />
                </div>
              </div>
              <div className="flex items-center gap-1">
                <span>SYS</span>
                <div className="w-8 h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-100"
                    style={{ width: `${Math.round((state.systemLevel ?? 0) * 100)}%` }}
                  />
                </div>
              </div>
            </div>

            <button
              onClick={() => void window.lime.widgetAction({ type: 'meeting_stop' })}
              className="ml-auto flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500 hover:bg-red-400 text-white text-xs font-semibold shrink-0"
            >
              <Square className="w-3 h-3 fill-current" /> Stop
            </button>
          </div>
        )}

        {/* Meeting Call Ended Confirmation */}
        {state.mode === 'meeting_end_prompt' && (
          <div className="flex items-center gap-3 px-4 py-2.5 w-[395px]">
            <div className="flex flex-col min-w-0 flex-1">
              <span className="text-xs font-semibold text-white">{state.title || 'Meeting ended?'}</span>
              <span className="text-[11px] text-[#8fa193]">{state.subtitle}</span>
            </div>
            <button
              onClick={() => void window.lime.widgetAction({ type: 'meeting_stop' })}
              className="px-3 py-1.5 rounded-lg bg-lime-500 hover:bg-lime-400 text-[#0c110d] text-xs font-bold shrink-0"
            >
              Stop & Notes
            </button>
            <button
              onClick={() => void window.lime.widgetAction({ type: 'dismiss' })}
              className="p-1 rounded-lg text-[#8fa193] hover:text-white hover:bg-white/10"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Toast Notification */}
        {state.mode === 'toast' && (
          <div className="flex items-center gap-2.5 px-4 py-2.5 max-w-[400px]">
            <div
              className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                state.toastTone === 'error'
                  ? 'bg-red-500/20 text-red-400'
                  : state.toastTone === 'warn'
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'bg-lime-500/20 text-lime-400'
              }`}
            >
              <Check className="w-3 h-3" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-white truncate">{state.title}</span>
              {state.subtitle && <span className="text-[11px] text-[#8fa193] truncate">{state.subtitle}</span>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById('floating-root')!).render(<FloatingOverlay />);
