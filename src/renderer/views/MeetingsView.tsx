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
      <div className="w-[280px] border-r border-[var(--lime-border)] bg-[var(--lime-surface)] flex flex-col shrink-0">
        <div className="p-3 border-b border-[var(--lime-border)] space-y-2">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Title (optional)"
            className="w-full px-3 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs"
          />
          {isRecordingMeeting ? (
            <button
              onClick={onStopMeeting}
              className="w-full py-2 rounded-[10px] bg-red-600 text-white text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 fill-current" /> Stop
            </button>
          ) : (
            <button
              onClick={() => {
                onStartMeeting(newTitle.trim() || undefined);
                setNewTitle('');
              }}
              className="w-full py-2 rounded-[10px] bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-xs font-medium flex items-center justify-center gap-1.5 hover:opacity-90"
            >
              <Radio className="w-3.5 h-3.5" /> Record
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {meetings.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--lime-text-secondary)]">No recordings yet.</div>
          ) : (
            meetings.map((m) => (
              <div
                key={m.id}
                onClick={() => setSelectedId(m.id)}
                className={`p-3 rounded-[12px] cursor-pointer transition ${
                  selected?.id === m.id ? 'bg-[var(--lime-tan)]' : 'hover:bg-[var(--lime-tint)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium truncate">{m.title}</span>
                  <span className="text-[10.5px] capitalize text-[var(--lime-text-secondary)] shrink-0">
                    {m.status}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 mt-1 text-[11px] text-[var(--lime-text-secondary)]">
                  <span>{m.appName}</span>
                  <span>·</span>
                  <span>{fmtDur(m.durationSec)}</span>
                  {m.audioHealth && !m.audioHealth.ok && (
                    <AlertTriangle className="w-3 h-3 text-amber-600 ml-auto" />
                  )}
                </div>
                {m.stageMessage && (
                  <div className="text-[11px] text-[var(--lime-text-secondary)] mt-1 truncate">{m.stageMessage}</div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right Detail Reader */}
      <div className="flex-1 flex flex-col min-w-0">
        {!selected ? (
          <div className="h-full flex items-center justify-center text-xs text-[var(--lime-text-secondary)]">
            Select a recording.
          </div>
        ) : (
          <>
            <div className="px-6 py-4 border-b border-[var(--lime-border)] bg-[var(--lime-surface)] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-serif-display text-xl font-medium truncate">{selected.title}</h2>
                <p className="text-xs text-[var(--lime-text-secondary)] mt-0.5">
                  {new Date(selected.startedAt).toLocaleString()} · {selected.appName} · {fmtDur(selected.durationSec)}
                </p>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {selected.folderPath && (
                  <button
                    onClick={() => void window.lime.openPath(selected.folderPath!)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs flex items-center gap-1.5 hover:border-[var(--lime-border-strong)]"
                  >
                    <FolderOpen className="w-3.5 h-3.5" /> Folder
                  </button>
                )}
                {selected.notesMdPath && (
                  <button
                    onClick={() => void handleExportDocx()}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs flex items-center gap-1.5 hover:border-[var(--lime-border-strong)]"
                  >
                    <FileDown className="w-3.5 h-3.5" /> .docx
                  </button>
                )}
                {Object.keys(selected.speakerMap ?? {}).length > 0 && (
                  <button
                    onClick={() => setShowSpeakerEditor((v) => !v)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs flex items-center gap-1.5 hover:border-[var(--lime-border-strong)]"
                  >
                    <Users className="w-3.5 h-3.5" /> Speakers
                  </button>
                )}
                {(content.notesMd || content.transcriptMd) && (
                  <button
                    onClick={() => onAskAboutMeeting(selected.title, content.notesMd || content.transcriptMd)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-xs font-medium flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Ask Agent
                  </button>
                )}
                {selected.status !== 'recording' && selected.status !== 'processing' && (
                  <button
                    onClick={() => void window.lime.reprocessMeeting(selected.id)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs flex items-center gap-1.5 hover:border-[var(--lime-border-strong)]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Reprocess
                  </button>
                )}
              </div>
            </div>

            {selected.audioHealth && !selected.audioHealth.ok && (
              <div className="mx-6 mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium">Audio check warning</div>
                  {selected.audioHealth.warnings.map((w, i) => (
                    <div key={i} className="text-[var(--lime-text-secondary)] mt-0.5">
                      {w}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {showSpeakerEditor && (
              <div className="mx-6 mt-4 p-4 rounded-xl bg-[var(--lime-surface)] border border-[var(--lime-border)] space-y-2.5">
                <div className="text-xs font-medium">Speaker names</div>
                <div className="grid grid-cols-2 gap-2">
                  {Object.keys(speakerDraft).map((spk) => (
                    <div key={spk} className="flex items-center gap-2">
                      <span className="text-xs font-mono text-[var(--lime-text-secondary)] w-24">{spk}</span>
                      <input
                        value={speakerDraft[spk] ?? ''}
                        onChange={(e) => setSpeakerDraft((prev) => ({ ...prev, [spk]: e.target.value }))}
                        className="flex-1 px-2.5 py-1 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs"
                        placeholder="Name"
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
                    className="px-3 py-1 rounded-lg bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-xs font-medium"
                  >
                    Save
                  </button>
                </div>
              </div>
            )}

            <div className="px-6 pt-2 flex items-center gap-4 border-b border-[var(--lime-border)] bg-[var(--lime-surface)]">
              <button
                onClick={() => setTab('notes')}
                className={`py-2.5 text-xs font-medium border-b-2 transition ${
                  tab === 'notes'
                    ? 'border-[var(--lime-text)] text-[var(--lime-text)]'
                    : 'border-transparent text-[var(--lime-text-secondary)]'
                }`}
              >
                Notes
              </button>
              <button
                onClick={() => setTab('transcript')}
                className={`py-2.5 text-xs font-medium border-b-2 transition ${
                  tab === 'transcript'
                    ? 'border-[var(--lime-text)] text-[var(--lime-text)]'
                    : 'border-transparent text-[var(--lime-text-secondary)]'
                }`}
              >
                Transcript
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {selected.status === 'processing' ? (
                <div className="p-5 rounded-xl bg-[var(--lime-surface)] border border-[var(--lime-border)] flex items-center gap-3 max-w-xl">
                  <div className="w-4 h-4 rounded-full border-2 border-[var(--lime-border-strong)] border-t-[var(--lime-text)] animate-spin" />
                  <div className="text-xs text-[var(--lime-text-secondary)]">
                    {selected.stageMessage || 'Transcribing...'}
                  </div>
                </div>
              ) : selected.status === 'error' ? (
                <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-xs max-w-xl">
                  {selected.errorMessage}
                </div>
              ) : (
                <div className="lime-prose text-sm max-w-3xl">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {tab === 'notes'
                      ? content.notesMd || 'No notes yet.'
                      : content.transcriptMd || 'No transcript yet.'}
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
