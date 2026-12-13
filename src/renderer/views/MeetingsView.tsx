import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  FileDown,
  FolderOpen,
  MessageSquare,
  Radio,
  RefreshCw,
  Square,
  Users,
} from 'lucide-react';
import type { MeetingRecord } from '../../shared/types';

interface MeetingsViewProps {
  meetings: MeetingRecord[];
  isRecordingMeeting: boolean;
  onStartMeeting: (title?: string) => void;
  onStopMeeting: () => void;
  onAskAboutMeeting: (title: string, notesOrTranscript: string) => void;
}

function fmtDur(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

export function MeetingsView({
  meetings,
  isRecordingMeeting,
  onStartMeeting,
  onStopMeeting,
  onAskAboutMeeting,
}: MeetingsViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(meetings[0]?.id ?? null);
  const [tab, setTab] = useState<'notes' | 'transcript'>('notes');
  const [content, setContent] = useState<{ notesMd: string; transcriptMd: string }>({ notesMd: '', transcriptMd: '' });
  const [newTitle, setNewTitle] = useState('');
  const [speakerDraft, setSpeakerDraft] = useState<Record<string, string>>({});
  const [showSpeakerEditor, setShowSpeakerEditor] = useState(false);

  const selected = meetings.find((m) => m.id === selectedId) ?? meetings[0] ?? null;

  useEffect(() => {
    if (!selectedId && meetings.length > 0) {
      setSelectedId(meetings[0].id);
    }
  }, [meetings, selectedId]);

  useEffect(() => {
    if (!selected) {
      setContent({ notesMd: '', transcriptMd: '' });
      return;
    }
    setSpeakerDraft(selected.speakerMap ?? {});
    void window.lime.getMeetingContent(selected.id).then(setContent);
  }, [selected?.id, selected?.status, selected?.notesMdPath, selected?.transcriptMdPath]);

  const handleSaveSpeakers = async () => {
    if (!selected) return;
    await window.lime.updateMeetingSpeakers(selected.id, speakerDraft);
    const refreshed = await window.lime.getMeetingContent(selected.id);
    setContent(refreshed);
    setShowSpeakerEditor(false);
  };

  const handleExportDocx = async () => {
    if (!selected) return;
    const path = await window.lime.exportMeetingDocx(selected.id);
    if (path) await window.lime.showInFolder(path);
  };

  return (
    <div className="h-full flex overflow-hidden">
      {/* Left Meetings List */}
      <div className="w-80 border-r border-[var(--lime-border)] bg-[var(--lime-surface)] flex flex-col shrink-0">
        <div className="p-3.5 border-b border-[var(--lime-border)] space-y-2">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Optional meeting title..."
            className="w-full px-3 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs focus:outline-none focus:border-lime-500"
          />
          {isRecordingMeeting ? (
            <button
              onClick={onStopMeeting}
              className="w-full py-2 rounded-xl bg-red-500 hover:bg-red-400 text-white text-xs font-bold flex items-center justify-center gap-2"
            >
              <Square className="w-3.5 h-3.5 fill-current" /> Stop & Auto-Transcribe on GPU
            </button>
          ) : (
            <button
              onClick={() => {
                onStartMeeting(newTitle.trim() || undefined);
                setNewTitle('');
              }}
              className="w-full py-2 rounded-xl bg-lime-500 hover:bg-lime-400 text-[#0c110d] text-xs font-bold flex items-center justify-center gap-2"
            >
              <Radio className="w-3.5 h-3.5" /> Start Meeting Recording
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {meetings.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--lime-muted)] leading-relaxed">
              No recorded meetings yet. When Zoom, Teams, WhatsApp, or a browser call starts, Lime pops up a Start button automatically — click Stop when done and Dual-GPU notes generate automatically.
            </div>
          ) : (
            meetings.map((m) => (
              <div
                key={m.id}
                onClick={() => setSelectedId(m.id)}
                className={`p-3 rounded-xl cursor-pointer border transition ${
                  selected?.id === m.id
                    ? 'bg-lime-500/12 border-lime-500/40'
                    : 'bg-transparent border-transparent hover:bg-[var(--lime-surface-2)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">{m.title}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                      m.status === 'done'
                        ? 'bg-lime-500/20 text-lime-400'
                        : m.status === 'processing'
                          ? 'bg-amber-500/20 text-amber-400'
                          : m.status === 'recording'
                            ? 'bg-red-500/20 text-red-400 animate-pulse'
                            : 'bg-red-500/20 text-red-400'
                    }`}
                  >
                    {m.status}
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-1 text-[11px] text-[var(--lime-muted)]">
                  <span>{m.appName}</span>
                  <span>•</span>
                  <span>{fmtDur(m.durationSec)}</span>
                  {m.audioHealth && !m.audioHealth.ok && (
                    <AlertTriangle className="w-3 h-3 text-amber-400 ml-auto" />
                  )}
                </div>
                {m.stageMessage && (
                  <div className="text-[11px] text-amber-300 mt-1 truncate">{m.stageMessage}</div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right Detail Pane */}
      <div className="flex-1 flex flex-col min-w-0">
        {!selected ? (
          <div className="h-full flex items-center justify-center text-xs text-[var(--lime-muted)]">
            Select a meeting to inspect notes and transcript.
          </div>
        ) : (
          <>
            <div className="px-5 py-3.5 border-b border-[var(--lime-border)] bg-[var(--lime-surface)]/80 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-bold truncate">{selected.title}</h2>
                <p className="text-[11px] text-[var(--lime-muted)]">
                  {new Date(selected.startedAt).toLocaleString()} • {selected.appName} • {fmtDur(selected.durationSec)}
                </p>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {selected.folderPath && (
                  <button
                    onClick={() => void window.lime.openPath(selected.folderPath!)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] hover:border-lime-500/50 text-xs flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" /> Folder
                  </button>
                )}
                {selected.notesMdPath && (
                  <button
                    onClick={() => void handleExportDocx()}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] hover:border-lime-500/50 text-xs flex items-center gap-1.5"
                  >
                    <FileDown className="w-3.5 h-3.5" /> .docx
                  </button>
                )}
                {Object.keys(selected.speakerMap ?? {}).length > 0 && (
                  <button
                    onClick={() => setShowSpeakerEditor((v) => !v)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] hover:border-lime-500/50 text-xs flex items-center gap-1.5"
                  >
                    <Users className="w-3.5 h-3.5" /> Speakers
                  </button>
                )}
                {(content.notesMd || content.transcriptMd) && (
                  <button
                    onClick={() => onAskAboutMeeting(selected.title, content.notesMd || content.transcriptMd)}
                    className="px-2.5 py-1.5 rounded-lg bg-lime-500/15 border border-lime-500/35 text-lime-300 hover:bg-lime-500/25 text-xs flex items-center gap-1.5 font-medium"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Ask Agent
                  </button>
                )}
                {selected.status !== 'recording' && selected.status !== 'processing' && (
                  <button
                    onClick={() => void window.lime.reprocessMeeting(selected.id)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] hover:border-lime-500/50 text-xs flex items-center gap-1.5"
                    title="Re-run Dual-GPU transcription & notes"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Reprocess
                  </button>
                )}
              </div>
            </div>

            {/* Audio Health Warning Banner */}
            {selected.audioHealth && !selected.audioHealth.ok && (
              <div className="mx-5 mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 text-xs text-amber-200 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Audio Health Warning</div>
                  {selected.audioHealth.warnings.map((w, i) => (
                    <div key={i} className="mt-0.5 opacity-90">{w}</div>
                  ))}
                </div>
              </div>
            )}

            {/* Speaker Editor */}
            {showSpeakerEditor && (
              <div className="mx-5 mt-3 p-3.5 rounded-xl bg-[var(--lime-surface)] border border-[var(--lime-border)] space-y-2">
                <div className="text-xs font-semibold">Rename Speakers</div>
                <div className="grid grid-cols-2 gap-2">
                  {Object.keys(speakerDraft).map((spk) => (
                    <div key={spk} className="flex items-center gap-2">
                      <span className="text-xs font-mono text-[var(--lime-muted)] w-24">{spk}</span>
                      <input
                        value={speakerDraft[spk] ?? ''}
                        onChange={(e) => setSpeakerDraft((prev) => ({ ...prev, [spk]: e.target.value }))}
                        className="flex-1 px-2.5 py-1 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs"
                        placeholder="Real name"
                      />
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-2">
                  <button onClick={() => setShowSpeakerEditor(false)} className="px-3 py-1 rounded-lg text-xs">
                    Cancel
                  </button>
                  <button
                    onClick={() => void handleSaveSpeakers()}
                    className="px-3 py-1 rounded-lg bg-lime-500 text-[#0c110d] text-xs font-bold"
                  >
                    Apply Names
                  </button>
                </div>
              </div>
            )}

            {/* Tabs */}
            <div className="px-5 pt-3 flex items-center gap-2 border-b border-[var(--lime-border)]">
              <button
                onClick={() => setTab('notes')}
                className={`px-3 py-2 text-xs font-semibold border-b-2 transition ${
                  tab === 'notes' ? 'border-lime-400 text-lime-400' : 'border-transparent text-[var(--lime-muted)]'
                }`}
              >
                Notes & Summary
              </button>
              <button
                onClick={() => setTab('transcript')}
                className={`px-3 py-2 text-xs font-semibold border-b-2 transition ${
                  tab === 'transcript' ? 'border-lime-400 text-lime-400' : 'border-transparent text-[var(--lime-muted)]'
                }`}
              >
                Full Transcript
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-6">
              {selected.status === 'processing' ? (
                <div className="p-6 rounded-2xl bg-[var(--lime-surface)] border border-lime-500/35 flex items-center gap-3">
                  <div className="w-5 h-5 rounded-full border-2 border-lime-400/30 border-t-lime-400 animate-spin" />
                  <div>
                    <div className="text-sm font-semibold text-lime-300">Processing on Dual RTX 3080</div>
                    <div className="text-xs text-[var(--lime-muted)] mt-0.5">
                      {selected.stageMessage || 'Running local pipeline — models will unload automatically when finished.'}
                    </div>
                  </div>
                </div>
              ) : selected.status === 'error' ? (
                <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/40 text-xs text-red-300">
                  <strong>Processing failed:</strong> {selected.errorMessage}
                </div>
              ) : (
                <div className="lime-prose text-sm max-w-3xl">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {tab === 'notes'
                      ? content.notesMd || '_Notes not generated yet._'
                      : content.transcriptMd || '_Transcript not generated yet._'}
                  </ReactMarkdown>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
