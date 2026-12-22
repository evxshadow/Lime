import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileDown,
  FolderOpen,
  FolderPlus,
  FolderSync,
  Mic,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import type { GpuSystemStatus, LimeSettings, MeetingRecord } from '../../shared/types';

interface MeetingsViewProps {
  settings: LimeSettings;
  models: string[];
  gpuStatus: GpuSystemStatus | null;
  meetings: MeetingRecord[];
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  isRecordingMeeting: boolean;
  onStartMeeting: (title?: string) => void;
  onStopMeeting: () => void;
  onArchiveMeeting: (id: string) => void;
  onSyncFromFolder: () => void;
  onUpdateSettings: (patch: Partial<LimeSettings>) => void;
}

function cleanPreviewText(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\*\*+/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-•*\s]+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtChipDur(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} SEC`;
  return `${Math.max(1, Math.round(s / 60))} MIN`;
}

function fmtTimer(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

function formatDateHeading(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startItem = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startToday - startItem) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

interface ParsedTurn {
  speaker: string;
  timestamp: string;
  text: string;
  isYou: boolean;
}

function parseTranscriptTurns(raw: string, speakerMap: Record<string, string>, ownerName = ''): ParsedTurn[] {
  const turns: ParsedTurn[] = [];
  const lines = raw.split(/\r?\n/);
  const turnRe = /^\*\*(.+?)\*\*\s*\[([^\]]+)\]\s*(.*)$/;
  const ownerLower = ownerName.trim().toLowerCase();
  for (const line of lines) {
    const m = line.match(turnRe);
    if (m) {
      let speaker = m[1].trim();
      const mapped = speakerMap[speaker];
      if (mapped && !speaker.includes(mapped)) speaker = mapped;
      else if (/\((SPEAKER_\d+)\)/.test(speaker)) {
        speaker = speaker.replace(/\s*\(SPEAKER_\d+\)\s*/, '').trim();
      }
      const lower = speaker.toLowerCase();
      const isYou = lower === 'you' || lower === 'me' || (Boolean(ownerLower) && lower === ownerLower);
      turns.push({
        speaker: isYou && lower === 'you' ? 'You' : speaker,
        timestamp: m[2].trim(),
        text: m[3].trim(),
        isYou,
      });
    } else if (turns.length > 0 && line.trim() && !line.startsWith('#') && !line.startsWith('- **') && !line.startsWith('---')) {
      turns[turns.length - 1].text = `${turns[turns.length - 1].text} ${line.trim()}`.trim();
    }
  }
  return turns;
}

function TranscriptTurnsView({
  raw,
  speakerMap,
  ownerName = '',
}: {
  raw: string;
  speakerMap: Record<string, string>;
  ownerName?: string;
}) {
  const turns = useMemo(() => parseTranscriptTurns(raw, speakerMap, ownerName), [raw, speakerMap, ownerName]);

  if (turns.length === 0) {
    return (
      <div className="lime-prose max-w-[740px]">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{raw || '_No transcript yet._'}</ReactMarkdown>
      </div>
    );
  }

  return (
    <div className="max-w-[740px] space-y-4">
      {turns.map((turn, idx) => (
        <div
          key={idx}
          className={
            turn.isYou
              ? 'rounded-[12px] bg-[var(--lime-you-turn)] border-l-2 border-[var(--lime-active-nav)] px-4 py-3'
              : 'px-1 py-1'
          }
        >
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[12.5px] font-semibold text-[var(--lime-text)]">{turn.speaker}</span>
            <span className="font-mono text-[10.5px] text-[var(--lime-text-muted)]">{turn.timestamp}</span>
          </div>
          <p className="text-[13.5px] leading-[1.62] text-[var(--lime-text)] select-text">{turn.text}</p>
        </div>
      ))}
    </div>
  );
}

export function MeetingsView({
  settings,
  models,
  gpuStatus,
  meetings,
  selectedId,
  onSelectId,
  isRecordingMeeting,
  onStartMeeting,
  onStopMeeting,
  onArchiveMeeting,
  onSyncFromFolder,
  onUpdateSettings,
}: MeetingsViewProps) {
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [showActiveMeeting, setShowActiveMeeting] = useState(true);

  const [detailTab, setDetailTab] = useState<'summary' | 'transcript' | 'notes'>('summary');
  const [content, setContent] = useState<{ notesMd: string; transcriptMd: string }>({ notesMd: '', transcriptMd: '' });
  const [userNotesDraft, setUserNotesDraft] = useState('');
  const [notesSaveStatus, setNotesSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  const [showSpeakerEditor, setShowSpeakerEditor] = useState(false);
  const [speakerDraft, setSpeakerDraft] = useState<Record<string, string>>({});
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [pendingRewriteModel, setPendingRewriteModel] = useState<string | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ meeting: MeetingRecord; x: number; y: number } | null>(null);
  const [liveElapsedSec, setLiveElapsedSec] = useState(0);

  const notesSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeMeeting = meetings.find((m) => m.status === 'recording') ?? null;
  const selected = meetings.find((m) => m.id === selectedId) ?? null;

  // Auto-open live active view when a new recording starts
  const prevActiveIdRef = useRef<string | null>(null);
  useEffect(() => {
    const curId = activeMeeting?.id ?? null;
    if (curId && curId !== prevActiveIdRef.current) {
      setShowActiveMeeting(true);
      onSelectId(null);
      setUserNotesDraft(activeMeeting?.userNotes ?? '');
    }
    prevActiveIdRef.current = curId;
  }, [activeMeeting?.id]);

  // Live timer during active recording
  useEffect(() => {
    if (!activeMeeting) {
      setLiveElapsedSec(0);
      return;
    }
    const tick = () => {
      setLiveElapsedSec(Math.max(0, Math.floor((Date.now() - new Date(activeMeeting.startedAt).getTime()) / 1000)));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [activeMeeting?.id, activeMeeting?.startedAt]);

  // Load markdown content & notes for selected meeting
  useEffect(() => {
    if (!selected) {
      setContent({ notesMd: '', transcriptMd: '' });
      return;
    }
    setTitleDraft(selected.title);
    setUserNotesDraft(selected.userNotes ?? '');
    setSpeakerDraft(selected.speakerMap ?? {});
    setEditingTitle(false);
    setShowSpeakerEditor(false);
    void window.lime.getMeetingContent(selected.id).then(setContent);
  }, [selected?.id, selected?.status, selected?.notesMdPath, selected?.transcriptMdPath]);

  // Dismiss popups on outside click
  useEffect(() => {
    if (!ctxMenu && !modelMenuOpen && !exportMenuOpen) return;
    const onDown = () => {
      setCtxMenu(null);
      setModelMenuOpen(false);
      setExportMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [ctxMenu, modelMenuOpen, exportMenuOpen]);

  const scheduleNotesSave = (meetingId: string, nextNotes: string) => {
    setUserNotesDraft(nextNotes);
    setNotesSaveStatus('saving');
    if (notesSaveTimerRef.current) clearTimeout(notesSaveTimerRef.current);
    notesSaveTimerRef.current = setTimeout(() => {
      void window.lime.updateMeetingMeta(meetingId, { userNotes: nextNotes }).then(() => {
        setNotesSaveStatus('saved');
        setTimeout(() => setNotesSaveStatus((s) => (s === 'saved' ? 'idle' : s)), 1400);
      });
    }, 450);
  };

  const handleSaveSpeakers = async () => {
    if (!selected) return;
    await window.lime.updateMeetingSpeakers(selected.id, speakerDraft);
    const refreshed = await window.lime.getMeetingContent(selected.id);
    setContent(refreshed);
    setShowSpeakerEditor(false);
  };

  const handleCommitTitle = async () => {
    if (!selected) return;
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== selected.title) {
      await window.lime.updateMeetingMeta(selected.id, { title: trimmed });
    }
  };

  const handleAddProject = () => {
    const clean = newProjectName.trim();
    if (!clean) return;
    const existing = settings.meetingProjects ?? [];
    if (!existing.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      onUpdateSettings({ meetingProjects: [...existing, clean] });
    }
    setProjectFilter(clean);
    setNewProjectName('');
    setNewProjectOpen(false);
  };

  const requestRewriteWithModel = (model: string) => {
    if (!selected) return;
    setModelMenuOpen(false);
    setPendingRewriteModel(model);
  };

  const handleConfirmRewrite = async () => {
    if (!selected || !pendingRewriteModel) return;
    const chosen = pendingRewriteModel;
    setPendingRewriteModel(null);
    setDetailTab('summary');
    await window.lime.rewriteMeetingSummary(selected.id, chosen);
  };

  const handleExportDocx = async () => {
    if (!selected) return;
    setExportMenuOpen(false);
    const path = await window.lime.exportMeetingDocx(selected.id);
    if (path) await window.lime.showInFolder(path);
  };

  const handleCopyMarkdown = async () => {
    if (!selected) return;
    setExportMenuOpen(false);
    const body = detailTab === 'transcript' ? content.transcriptMd : detailTab === 'notes' ? userNotesDraft : content.notesMd;
    await window.lime.copyText(body || '');
  };

  const filteredMeetings = useMemo(() => {
    return meetings.filter((m) => {
      if (projectFilter === 'all') return true;
      return (m.project ?? '') === projectFilter;
    });
  }, [meetings, projectFilter]);

  const groupedMeetings = useMemo(() => {
    const map = new Map<string, MeetingRecord[]>();
    for (const m of filteredMeetings) {
      const label = formatDateHeading(m.startedAt);
      const list = map.get(label) ?? [];
      list.push(m);
      map.set(label, list);
    }
    return Array.from(map.entries());
  }, [filteredMeetings]);

  const availableModels = useMemo(
    () => Array.from(new Set([settings.notesModel, settings.chatModel, ...models].filter(Boolean))),
    [models, settings.notesModel, settings.chatModel]
  );

  // ==========================================================
  // VIEW 1: ACTIVE MEETING LIVE NOTEPAD (Matching Lemon)
  // ==========================================================
  if (activeMeeting && isRecordingMeeting && showActiveMeeting && !selected) {
    return (
      <div className="h-full overflow-y-auto px-8 pt-6 pb-12 lg:px-14">
        <div className="max-w-4xl mx-auto flex flex-col min-h-[calc(100%-1rem)]">
          <div className="flex items-start gap-3.5">
            <button
              type="button"
              onClick={() => setShowActiveMeeting(false)}
              className="mt-1 size-8 inline-flex items-center justify-center rounded-full border border-[var(--lime-border)] bg-[var(--lime-surface)] text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] cursor-pointer"
              title="Back to meetings list"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-baseline gap-3">
              <h1 className="font-serif-display text-[28px] font-medium tracking-[-0.02em]">
                {activeMeeting.title}
              </h1>
              <span className="text-[12.5px] text-[var(--lime-text-secondary)]">
                Started {new Date(activeMeeting.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </span>
            </div>
          </div>

          <div className="mt-5 pl-[46px] flex-1 flex flex-col">
            <div className="rounded-[14px] border border-[var(--lime-border)] bg-[var(--lime-surface)] px-4 py-3 flex items-center justify-between gap-4 shadow-[0_3px_12px_rgba(0,0,0,0.03)]">
              <div className="flex items-center gap-3 min-w-0">
                <span className="size-2.5 rounded-full bg-red-600 animate-pulse shrink-0" />
                <div className="min-w-0">
                  <span className="text-[13px] font-semibold">Lime is listening</span>
                  <span className="ml-2.5 text-[12.5px] text-[var(--lime-text-secondary)]">
                    Your summary and transcript arrive the moment you stop.
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono text-[13px] font-medium tabular-nums text-[var(--lime-text)]">
                  {fmtTimer(liveElapsedSec)}
                </span>
                <button
                  type="button"
                  onClick={onStopMeeting}
                  className="inline-flex h-[34px] items-center gap-1.5 rounded-full bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] px-4 text-[12.5px] font-medium hover:opacity-90 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Stop recording
                </button>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between">
              <span className="font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--lime-text-muted)]">
                MY NOTES
              </span>
              <span className="text-[11px] text-[var(--lime-text-muted)]">
                {notesSaveStatus === 'saving' ? 'Saving...' : notesSaveStatus === 'saved' ? 'Saved with the meeting' : 'Folded into summary automatically'}
              </span>
            </div>

            <textarea
              value={userNotesDraft}
              onChange={(e) => scheduleNotesSave(activeMeeting.id, e.target.value)}
              placeholder="Jot down anything you want in the write-up — Lime folds your notes into the summary."
              className="mt-2.5 flex-1 min-h-[340px] w-full resize-none bg-transparent border-none focus:outline-none text-[14px] leading-[1.7] text-[var(--lime-text)] placeholder:text-[var(--lime-text-muted)]"
            />
          </div>
        </div>
      </div>
    );
  }

  // ==========================================================
  // VIEW 2: FULL-WIDTH MEETING DETAIL (SUMMARY | TRANSCRIPT | NOTES)
  // ==========================================================
  if (selected) {
    const cleanModelLabel = selected.summaryModel || settings.notesModel;
    return (
      <div className="h-full overflow-y-auto px-8 pt-6 pb-14 lg:px-14">
        <div className="max-w-4xl mx-auto">
          {/* Header Row */}
          <div className="flex items-start gap-3.5">
            <button
              type="button"
              onClick={() => onSelectId(null)}
              className="mt-1 size-8 inline-flex items-center justify-center rounded-full border border-[var(--lime-border)] bg-[var(--lime-surface)] text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] cursor-pointer shrink-0"
              title="Back to meetings"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div className="min-w-0 flex-1">
              {editingTitle ? (
                <input
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => void handleCommitTitle()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCommitTitle();
                    if (e.key === 'Escape') {
                      setTitleDraft(selected.title);
                      setEditingTitle(false);
                    }
                  }}
                  autoFocus
                  className="font-serif-display text-[26px] font-medium leading-[1.2] tracking-[-0.015em] w-full bg-[var(--lime-tint)] px-2.5 py-0.5 rounded-lg border border-[var(--lime-border-strong)]"
                />
              ) : (
                <div className="flex flex-wrap items-baseline gap-3">
                  <h1
                    onClick={() => setEditingTitle(true)}
                    className="font-serif-display text-[26px] font-medium leading-[1.2] tracking-[-0.015em] cursor-pointer hover:opacity-80"
                    title="Click to rename"
                  >
                    {selected.title}
                  </h1>
                  <span className="text-[12.5px] text-[var(--lime-text-secondary)]">
                    {new Date(selected.startedAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}{' '}
                    · {Math.floor(selected.durationSec / 60)}m {Math.round(selected.durationSec % 60)}s
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Underline TabBar + Clean Trailing Actions */}
          <div className="pl-[46px]">
            <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--lime-border)]">
              <div className="flex items-center gap-6">
                {(['summary', 'transcript', 'notes'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDetailTab(t)}
                    className={`pb-2.5 -mb-px font-mono text-[11px] font-medium uppercase tracking-[0.08em] border-b-2 transition cursor-pointer ${
                      detailTab === t
                        ? 'border-[var(--lime-text)] text-[var(--lime-text)]'
                        : 'border-transparent text-[var(--lime-text-muted)] hover:text-[var(--lime-text)]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 pb-2">
                {Object.keys(selected.speakerMap ?? {}).length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowSpeakerEditor((v) => !v)}
                    className={`inline-flex h-[30px] items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-medium transition cursor-pointer ${
                      showSpeakerEditor
                        ? 'border-[var(--lime-text)] bg-[var(--lime-tint)]'
                        : 'border-[var(--lime-border)] bg-[var(--lime-surface)] hover:border-[var(--lime-border-strong)]'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    Speakers
                  </button>
                )}

                {/* Model / Rewrite Dropdown */}
                {selected.status !== 'recording' && selected.status !== 'processing' && (
                  <div className="relative" onMouseDown={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setModelMenuOpen((v) => !v)}
                      className="inline-flex h-[30px] items-center gap-1.5 rounded-full border border-[var(--lime-border)] bg-[var(--lime-surface)] px-3 text-[11.5px] font-medium hover:border-[var(--lime-border-strong)] cursor-pointer"
                      title="Rewrite summary with another local Ollama model"
                    >
                      <span className="max-w-[140px] truncate">{cleanModelLabel}</span>
                      <ChevronDown className="w-3 h-3 opacity-60" />
                    </button>

                    {modelMenuOpen && (
                      <div className="absolute right-0 top-full mt-1.5 w-60 rounded-[14px] border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] shadow-xl py-1.5 z-40">
                        <div className="px-3 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--lime-text-muted)]">
                          Rewrite Summary With
                        </div>
                        {availableModels.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => requestRewriteWithModel(m)}
                            className="w-full px-3 py-2 text-left text-[12px] flex items-center justify-between hover:bg-[var(--lime-row-hover)] cursor-pointer"
                          >
                            <span className="truncate font-mono">{m}</span>
                            {cleanModelLabel === m && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        ))}
                        <div className="my-1 border-t border-[var(--lime-border)]" />
                        <button
                          type="button"
                          onClick={() => {
                            setModelMenuOpen(false);
                            void window.lime.reprocessMeeting(selected.id);
                          }}
                          className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] hover:bg-[var(--lime-row-hover)] cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Re-transcribe audio
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {selected.folderPath && (
                  <button
                    type="button"
                    onClick={() => void window.lime.openPath(selected.folderPath!)}
                    className="inline-flex h-[30px] items-center gap-1.5 rounded-full border border-[var(--lime-border)] bg-[var(--lime-surface)] px-3 text-[11.5px] font-medium hover:border-[var(--lime-border-strong)] cursor-pointer"
                    title="Open meeting folder"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Folder
                  </button>
                )}

                {/* Export Dropdown (.docx + Copy Markdown tucked cleanly) */}
                <div className="relative" onMouseDown={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => setExportMenuOpen((v) => !v)}
                    className="inline-flex h-[30px] items-center gap-1 rounded-full bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] px-3.5 text-[11.5px] font-medium hover:opacity-90 cursor-pointer"
                  >
                    Export
                    <ChevronDown className="w-3 h-3 opacity-80" />
                  </button>
                  {exportMenuOpen && (
                    <div className="absolute right-0 top-full mt-1.5 w-44 rounded-[14px] border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] shadow-xl py-1.5 z-40">
                      <button
                        type="button"
                        onClick={() => void handleCopyMarkdown()}
                        className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 hover:bg-[var(--lime-row-hover)] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy Markdown
                      </button>
                      {selected.notesMdPath && (
                        <button
                          type="button"
                          onClick={() => void handleExportDocx()}
                          className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 hover:bg-[var(--lime-row-hover)] cursor-pointer"
                        >
                          <FileDown className="w-3.5 h-3.5" /> Export .docx
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {selected.audioHealth && !selected.audioHealth.ok && (
              <div className="mt-5 p-3.5 rounded-[12px] bg-amber-500/10 border border-amber-500/25 text-[12.5px] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium">Audio notice</div>
                  {selected.audioHealth.warnings.map((w, i) => (
                    <div key={i} className="text-[var(--lime-text-secondary)] mt-0.5">
                      {w}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {showSpeakerEditor && (
              <div className="mt-5 p-4 rounded-[14px] bg-[var(--lime-tint)] border border-[var(--lime-border)] space-y-3">
                <div className="text-[12.5px] font-semibold">Speaker names</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {Object.keys(speakerDraft).map((spk) => (
                    <div key={spk} className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-[var(--lime-text-muted)] w-24 shrink-0">{spk}</span>
                      <input
                        value={speakerDraft[spk] ?? ''}
                        onChange={(e) => setSpeakerDraft((prev) => ({ ...prev, [spk]: e.target.value }))}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[12.5px]"
                        placeholder="Real name"
                      />
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSpeakerEditor(false)}
                    className="px-3.5 py-1.5 rounded-full text-[12px] hover:bg-[var(--lime-tan)] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveSpeakers()}
                    className="px-4 py-1.5 rounded-full bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-[12px] font-medium cursor-pointer"
                  >
                    Save names
                  </button>
                </div>
              </div>
            )}

            {/* Main Content Body */}
            <div className="pt-7">
              {selected.status === 'processing' && detailTab !== 'notes' ? (
                <div className="rounded-[14px] border border-[var(--lime-border)] bg-[var(--lime-tint)] px-5 py-4 flex items-center justify-between gap-4 max-w-xl">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="size-4 rounded-full border-2 border-[var(--lime-border-strong)] border-t-[var(--lime-text)] animate-spin shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium flex items-center gap-2">
                        <span>Lime is working locally</span>
                        {(gpuStatus?.queueDepth ?? 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[10.5px] font-mono text-[var(--lime-text-secondary)]">
                            {gpuStatus!.queueDepth} queued
                          </span>
                        )}
                      </div>
                      <div className="text-[12px] text-[var(--lime-text-secondary)] truncate">
                        {selected.stageMessage || 'Transcribing & formatting notes...'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void window.lime.cancelMeetingProcessing(selected.id)}
                    className="h-8 px-3.5 rounded-full border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] hover:bg-[var(--lime-row-hover)] text-[12px] font-medium shrink-0 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : selected.status === 'error' && detailTab !== 'notes' ? (
                <div className="p-4 rounded-[14px] bg-red-500/10 border border-red-500/25 text-[12.5px] max-w-xl space-y-3">
                  <div className="break-words">{selected.errorMessage}</div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (selected.transcriptMdPath) {
                          void window.lime.rewriteMeetingSummary(
                            selected.id,
                            selected.summaryModel || settings.notesModel || settings.chatModel
                          );
                        } else {
                          void window.lime.reprocessMeeting(selected.id);
                        }
                      }}
                      className="h-8 px-4 rounded-full bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-[12px] font-medium inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {selected.transcriptMdPath ? 'Retry Summary' : 'Retry Processing'}
                    </button>
                  </div>
                </div>
              ) : detailTab === 'summary' ? (
                <div className="lime-prose max-w-[740px] select-text">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {content.notesMd || '_No summary yet._'}
                  </ReactMarkdown>
                </div>
              ) : detailTab === 'transcript' ? (
                <TranscriptTurnsView
                  raw={content.transcriptMd}
                  speakerMap={selected.speakerMap ?? {}}
                  ownerName={settings.displayName ?? ''}
                />
              ) : (
                <div className="max-w-[740px]">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--lime-text-muted)]">
                      YOUR MEETING NOTES
                    </span>
                    <span className="text-[11px] text-[var(--lime-text-muted)]">
                      {notesSaveStatus === 'saving'
                        ? 'Saving...'
                        : notesSaveStatus === 'saved'
                          ? 'Saved'
                          : 'Saved alongside this meeting'}
                    </span>
                  </div>
                  <textarea
                    value={userNotesDraft}
                    onChange={(e) => scheduleNotesSave(selected.id, e.target.value)}
                    placeholder="Anything you type here is saved alongside the meeting — and you can rewrite the summary above to include it."
                    className="w-full min-h-[280px] rounded-[14px] border border-[var(--lime-border)] bg-[var(--lime-tint)]/50 p-4 text-[13.5px] leading-[1.65] resize-y focus:bg-[var(--lime-surface)]"
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Confirm Rewrite Modal */}
        {pendingRewriteModel && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[2px]"
            onClick={() => setPendingRewriteModel(null)}
          >
            <div
              className="w-[400px] rounded-[20px] border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] p-6 shadow-2xl space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="font-serif-display text-[19px] font-medium">Rewrite meeting summary?</h3>
              <p className="text-[13px] leading-relaxed text-[var(--lime-text-secondary)]">
                Lime will regenerate the Summary and <span className="font-mono">.docx</span> using{' '}
                <strong className="font-mono text-[var(--lime-text)]">{pendingRewriteModel}</strong> without touching your
                transcript or original recording.
              </p>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingRewriteModel(null)}
                  className="px-4 py-1.5 rounded-full border border-[var(--lime-border)] text-[12.5px] font-medium hover:bg-[var(--lime-row-hover)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmRewrite()}
                  className="px-4 py-1.5 rounded-full bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-[12.5px] font-medium cursor-pointer"
                >
                  Rewrite summary
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==========================================================
  // VIEW 3: CALM SINGLE-CANVAS MEETINGS LIST (Matching Lemon)
  // ==========================================================
  return (
    <div className="h-full overflow-y-auto px-8 pt-6 pb-14 lg:px-14">
      <div className="max-w-4xl mx-auto">
        {/* Header with Start recording on the right */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-serif-display text-[30px] font-medium tracking-[-0.02em]">Meetings</h1>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onSyncFromFolder}
              className="inline-flex h-[36px] items-center gap-1.5 rounded-full border border-[var(--lime-border)] bg-[var(--lime-surface)] px-4 text-[12.5px] font-medium text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] hover:border-[var(--lime-border-strong)] transition cursor-pointer"
              title={`Scan ${settings.meetingsDir} for meetings`}
            >
              <FolderSync className="w-3.5 h-3.5" />
              Load from folder
            </button>

            {isRecordingMeeting ? (
              <button
                type="button"
                onClick={onStopMeeting}
                className="inline-flex h-[36px] items-center gap-1.5 rounded-full bg-red-600 text-white px-5 text-[12.5px] font-medium hover:opacity-90 cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                Stop recording
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStartMeeting()}
                className="inline-flex h-[36px] items-center gap-1.5 rounded-full bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] px-5 text-[12.5px] font-medium hover:opacity-90 cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                Start recording
              </button>
            )}
          </div>
        </div>

        {/* Project Filter Underline Bar */}
        <div className="mt-4 flex flex-wrap items-center gap-6 border-b border-[var(--lime-border)]">
          <button
            type="button"
            onClick={() => setProjectFilter('all')}
            className={`pb-2.5 -mb-px font-mono text-[11px] font-medium uppercase tracking-[0.08em] border-b-2 transition cursor-pointer ${
              projectFilter === 'all'
                ? 'border-[var(--lime-text)] text-[var(--lime-text)]'
                : 'border-transparent text-[var(--lime-text-muted)] hover:text-[var(--lime-text)]'
            }`}
          >
            ALL MEETINGS
          </button>

          {(settings.meetingProjects ?? []).map((proj) => (
            <button
              key={proj}
              type="button"
              onClick={() => setProjectFilter(proj)}
              className={`pb-2.5 -mb-px font-mono text-[11px] font-medium uppercase tracking-[0.08em] border-b-2 transition cursor-pointer ${
                projectFilter === proj
                  ? 'border-[var(--lime-text)] text-[var(--lime-text)]'
                  : 'border-transparent text-[var(--lime-text-muted)] hover:text-[var(--lime-text)]'
              }`}
            >
              {proj}
            </button>
          ))}

          {newProjectOpen ? (
            <div className="flex items-center gap-1.5 pb-1.5">
              <input
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddProject();
                  if (e.key === 'Escape') setNewProjectOpen(false);
                }}
                placeholder="Project name..."
                autoFocus
                className="h-6 px-2.5 rounded-full bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[11.5px]"
              />
              <button
                type="button"
                onClick={handleAddProject}
                className="h-6 px-2.5 rounded-full bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-[11px] font-medium cursor-pointer"
              >
                Add
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setNewProjectOpen(true)}
              className="pb-2.5 -mb-px inline-flex items-center gap-1 text-[11px] text-[var(--lime-text-muted)] hover:text-[var(--lime-text)] cursor-pointer"
            >
              <Plus className="w-3 h-3" /> Project
            </button>
          )}
        </div>

        {/* Date-Grouped Borderless Meetings List */}
        <div className="pt-2">
          {groupedMeetings.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <p className="text-[14px] text-[var(--lime-text-secondary)]">
                No meetings visible{projectFilter !== 'all' ? ` in ${projectFilter}` : ''}.
              </p>
              <button
                type="button"
                onClick={onSyncFromFolder}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--lime-border)] px-4 text-[12px] font-medium hover:bg-[var(--lime-row-hover)] cursor-pointer"
              >
                <FolderSync className="w-3.5 h-3.5" /> Load from {settings.meetingsDir}
              </button>
            </div>
          ) : (
            groupedMeetings.map(([dateLabel, items]) => (
              <div key={dateLabel} className="mt-6">
                <h2 className="text-[13.5px] font-semibold text-[var(--lime-text)] mb-1 px-2">{dateLabel}</h2>
                <div>
                  {items.map((m) => {
                    const isProcessing = m.status === 'processing';
                    const isLive = m.status === 'recording';
                    const timeStr = new Date(m.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
                    return (
                      <div
                        key={m.id}
                        onClick={() => {
                          if (isLive) {
                            setShowActiveMeeting(true);
                            onSelectId(null);
                          } else {
                            onSelectId(m.id);
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setCtxMenu({ meeting: m, x: e.clientX, y: e.clientY });
                        }}
                        className="group relative flex items-start gap-3.5 px-2.5 py-[17px] border-b border-[var(--lime-border)] hover:bg-[var(--lime-row-hover)] rounded-[10px] transition-colors cursor-pointer"
                      >
                        <div className="mt-0.5 size-8 rounded-[10px] border border-[var(--lime-border)] bg-[var(--lime-tint)] flex items-center justify-center shrink-0 text-[var(--lime-text-secondary)]">
                          <Video className="w-3.5 h-3.5" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13.5px] font-semibold text-[var(--lime-text)] truncate">
                              {m.title}
                            </span>
                            {isProcessing ? (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--lime-processing-bg)] border border-[var(--lime-processing-border)] font-mono text-[9.5px] font-semibold tracking-[0.06em] text-[var(--lime-processing-text)]">
                                <span className="size-1.5 rounded-full bg-current animate-pulse" />
                                PROCESSING
                              </span>
                            ) : isLive ? (
                              <span className="px-2 py-0.5 rounded-md bg-[var(--lime-active-nav)] font-mono text-[9.5px] font-semibold tracking-[0.06em] text-[var(--lime-active-nav-text)]">
                                LIVE · {fmtTimer(liveElapsedSec)}
                              </span>
                            ) : m.durationSec > 0 ? (
                              <span className="px-2 py-0.5 rounded-md bg-[var(--lime-tint)] font-mono text-[9.5px] font-medium tracking-[0.06em] text-[var(--lime-text-muted)]">
                                {fmtChipDur(m.durationSec)}
                              </span>
                            ) : null}
                            {m.project && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--lime-accent-soft)] text-[10.5px] font-medium text-[var(--lime-text)]">
                                {m.project}
                              </span>
                            )}
                          </div>

                          <div className="mt-0.5 text-[11.5px] text-[var(--lime-text-muted)]">
                            {timeStr} · {m.appName}
                          </div>

                          {isProcessing ? (
                            <p className="mt-1.5 text-[12.5px] text-[var(--lime-text-secondary)]">
                              {m.stageMessage || 'Transcribing locally...'}
                            </p>
                          ) : m.summaryTldr ? (
                            <p className="mt-1.5 text-[12.5px] leading-[1.5] text-[var(--lime-text-secondary)] line-clamp-2">
                              {cleanPreviewText(m.summaryTldr)}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-1 shrink-0 mt-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              setCtxMenu({ meeting: m, x: rect.left - 140, y: rect.bottom + 4 });
                            }}
                            className="opacity-0 group-hover:opacity-100 size-7 inline-flex items-center justify-center rounded-lg hover:bg-[var(--lime-tan)] text-[var(--lime-text-muted)] cursor-pointer"
                            title="More actions"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                          <ChevronRight className="w-3.5 h-3.5 text-[var(--lime-text-muted)] opacity-35 group-hover:opacity-100 transition-opacity" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right-Click Context Menu (Non-destructive Remove + Projects + Open Folder) */}
      {ctxMenu && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            left: Math.min(ctxMenu.x, window.innerWidth - 220),
            top: Math.min(ctxMenu.y, window.innerHeight - 250),
          }}
          className="w-52 rounded-[14px] border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] shadow-xl py-1.5 z-50"
        >
          <button
            type="button"
            onClick={() => {
              const target = ctxMenu.meeting;
              setCtxMenu(null);
              onSelectId(target.id);
            }}
            className="w-full px-3.5 py-2 text-left text-[12.5px] flex items-center gap-2 hover:bg-[var(--lime-row-hover)] cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" /> Open / Rename
          </button>

          {ctxMenu.meeting.folderPath && (
            <button
              type="button"
              onClick={() => {
                const fp = ctxMenu.meeting.folderPath!;
                setCtxMenu(null);
                void window.lime.openPath(fp);
              }}
              className="w-full px-3.5 py-2 text-left text-[12.5px] flex items-center gap-2 hover:bg-[var(--lime-row-hover)] cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" /> Open folder
            </button>
          )}

          {(settings.meetingProjects ?? []).length > 0 && (
            <>
              <div className="my-1 border-t border-[var(--lime-border)]" />
              <div className="px-3.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.08em] text-[var(--lime-text-muted)] flex items-center gap-1">
                <FolderPlus className="w-3 h-3" /> Project
              </div>
              <button
                type="button"
                onClick={() => {
                  const id = ctxMenu.meeting.id;
                  setCtxMenu(null);
                  void window.lime.updateMeetingMeta(id, { project: null });
                }}
                className="w-full px-3.5 py-1.5 text-left text-[12px] flex items-center justify-between hover:bg-[var(--lime-row-hover)] cursor-pointer"
              >
                <span className="text-[var(--lime-text-secondary)]">None</span>
                {!ctxMenu.meeting.project && <Check className="w-3 h-3" />}
              </button>
              {(settings.meetingProjects ?? []).map((proj) => (
                <button
                  key={proj}
                  type="button"
                  onClick={() => {
                    const id = ctxMenu.meeting.id;
                    setCtxMenu(null);
                    void window.lime.updateMeetingMeta(id, { project: proj });
                  }}
                  className="w-full px-3.5 py-1.5 text-left text-[12px] flex items-center justify-between hover:bg-[var(--lime-row-hover)] cursor-pointer"
                >
                  <span className="truncate">{proj}</span>
                  {ctxMenu.meeting.project === proj && <Check className="w-3 h-3" />}
                </button>
              ))}
            </>
          )}

          <div className="my-1 border-t border-[var(--lime-border)]" />
          <button
            type="button"
            onClick={() => {
              const id = ctxMenu.meeting.id;
              setCtxMenu(null);
              onArchiveMeeting(id);
            }}
            className="w-full px-3.5 py-2 text-left text-[12.5px] text-red-600 flex items-center gap-2 hover:bg-red-500/10 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Remove from list
          </button>
          <div className="px-3.5 pb-1 text-[10px] text-[var(--lime-text-muted)]">
            Keeps your files safely on disk
          </div>
        </div>
      )}
    </div>
  );
}
