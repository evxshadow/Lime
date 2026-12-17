import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  Clipboard,
  Copy,
  FolderSync,
  Keyboard,
  MessageCircleHeart,
  Mic,
  Monitor,
  MonitorOff,
  PanelRightClose,
  PanelRightOpen,
  Radio,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DashboardStats,
  DictationRecord,
  LimeSettings,
  MeetingRecord,
  WritingCategory,
  WritingTonePreset,
} from '../../shared/types';
import heroLight from '../assets/lime-hero-light.png';
import heroDark from '../assets/lime-hero-dark.png';
import type { PersonalizationTab } from './PersonalizationView';

type FilterTab = 'all' | 'dictate' | 'ask' | 'meetings';

interface HomeViewProps {
  settings: LimeSettings;
  isDark: boolean;
  stats: DashboardStats;
  dictations: DictationRecord[];
  meetings: MeetingRecord[];
  isCapturingVoice: 'dictate' | 'ask' | null;
  isRecordingMeeting: boolean;
  onStartVoice: (mode: 'dictate' | 'ask') => void;
  onStopVoice: () => void;
  onCancelVoice: () => void;
  onToggleAskScreen: () => void;
  onToggleMeeting: () => void;
  onOpenMeeting: (meetingId: string) => void;
  onArchiveDictation: (id: string) => void;
  onArchiveMeeting: (id: string) => void;
  onClearHistory: (scope: FilterTab) => void;
  onLoadMeetingsFromFolder: () => void;
  onOpenPersonalization: (sub: PersonalizationTab) => void;
}

function cleanPreviewText(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\*\*+/g, '')
    .replace(/^[-•*\s]+/gm, '')
    .trim();
}

const TONE_LABELS: Record<WritingTonePreset, string> = {
  formal: 'Formal',
  casual: 'Casual',
  very_casual: 'Very casual',
  custom: 'Custom',
};

const STYLE_ROWS: Array<{ cat: WritingCategory; label: string }> = [
  { cat: 'personal', label: 'Personal' },
  { cat: 'work', label: 'Work' },
  { cat: 'email', label: 'Email' },
  { cat: 'other', label: 'Other' },
];

function formatDateGroup(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfItem = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfItem) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

function resolveGreeting(displayName?: string): string {
  const h = new Date().getHours();
  const suffix = displayName?.trim() ? `, ${displayName.trim()}` : '';
  if (h < 12) return `Good morning${suffix}`;
  if (h < 18) return `Good afternoon${suffix}`;
  return `Good evening${suffix}`;
}

function ShortcutKeycap({ label, role }: { label: string; role: string }) {
  return (
    <div
      className="flex h-[58px] min-w-[82px] max-w-[168px] shrink-0 flex-col items-start justify-between rounded-[14px] border border-[rgba(26,26,23,0.14)] bg-gradient-to-b from-white to-[#f1f1ec] px-3 pt-1.5 pb-2 text-[#1a1a17] shadow-[0_6px_14px_rgba(26,26,23,0.14)]"
      aria-label={`${role}: ${label}`}
    >
      <div className="flex items-center gap-1 text-[10px] text-[#6a6a5c]">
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
  stats,
  dictations,
  meetings,
  isCapturingVoice,
  isRecordingMeeting,
  onStartVoice,
  onStopVoice,
  onCancelVoice,
  onToggleAskScreen,
  onToggleMeeting,
  onOpenMeeting,
  onArchiveDictation,
  onArchiveMeeting,
  onClearHistory,
  onLoadMeetingsFromFolder,
  onOpenPersonalization,
}: HomeViewProps) {
  const [filter, setFilter] = useState<FilterTab>('all');
  const [query, setQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [railExpanded, setRailExpanded] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [itemMenu, setItemMenu] = useState<{
    kind: 'dictation' | 'meeting';
    id: string;
    copyText?: string;
    x: number;
    y: number;
  } | null>(null);

  const greeting = useMemo(() => resolveGreeting(settings.displayName), [settings.displayName]);

  type FeedEntry =
    | { kind: 'dictation'; id: string; createdAt: string; item: DictationRecord }
    | { kind: 'meeting'; id: string; createdAt: string; item: MeetingRecord };

  const feedEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: FeedEntry[] = [];

    if (filter !== 'meetings') {
      for (const d of dictations) {
        if (filter === 'dictate' && d.mode !== 'dictate') continue;
        if (filter === 'ask' && d.mode !== 'ask') continue;
        if (
          q &&
          !d.transcript.toLowerCase().includes(q) &&
          !(d.response ?? '').toLowerCase().includes(q) &&
          !(d.activeApp ?? '').toLowerCase().includes(q)
        ) {
          continue;
        }
        list.push({ kind: 'dictation', id: d.id, createdAt: d.createdAt, item: d });
      }
    }

    if (filter === 'all' || filter === 'meetings') {
      for (const m of meetings) {
        if (
          q &&
          !m.title.toLowerCase().includes(q) &&
          !(m.summaryTldr ?? '').toLowerCase().includes(q) &&
          !m.appName.toLowerCase().includes(q)
        ) {
          continue;
        }
        list.push({ kind: 'meeting', id: m.id, createdAt: m.startedAt, item: m });
      }
    }

    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [dictations, meetings, filter, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, FeedEntry[]>();
    for (const entry of feedEntries) {
      const label = formatDateGroup(entry.createdAt);
      const bucket = map.get(label) ?? [];
      bucket.push(entry);
      map.set(label, bucket);
    }
    return Array.from(map.entries());
  }, [feedEntries]);

  const handleCopy = async (id: string, text: string) => {
    await window.lime.copyText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1400);
  };

  const statItems = [
    { value: `${stats.timeSavedMins} mins`, label: 'TIME SAVED' },
    {
      value: stats.totalWords >= 1000 ? `${(stats.totalWords / 1000).toFixed(1)}K` : String(stats.totalWords),
      label: 'WORDS WRITTEN',
    },
    { value: String(stats.totalTasks), label: 'TASKS DONE' },
    { value: `${stats.productivityMultiplier}x`, label: 'PRODUCTIVITY' },
  ];

  const tabs: Array<{ id: FilterTab; label: string }> = [
    { id: 'all', label: 'ALL' },
    { id: 'dictate', label: 'DICTATION' },
    { id: 'ask', label: 'ASSISTANT' },
    { id: 'meetings', label: 'MEETINGS' },
  ];

  return (
    <div
      className="h-full overflow-y-auto px-8 pt-6 pb-12 lg:px-14"
      onMouseDown={() => itemMenu && setItemMenu(null)}
    >
      <div className="max-w-6xl mx-auto flex items-start gap-8">
        {/* Main Column */}
        <div className="min-w-0 flex-1 flex flex-col">
          {/* Top Greeting & 4 Inline Stats matching Lemon */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h1 className="font-serif-display text-[28px] font-medium leading-[1.15] tracking-[-0.02em]">
              {greeting}
            </h1>

            <div className="flex items-end">
              {statItems.map((s) => (
                <div
                  key={s.label}
                  className="flex flex-col gap-0.5 px-3 first:pl-0 last:pr-0 border-l border-[var(--lime-border-strong)] first:border-l-0"
                >
                  <span className="font-serif-display text-[15px] font-medium leading-[1.2] tracking-[-0.01em]">
                    {s.value}
                  </span>
                  <span className="font-mono text-[8.5px] uppercase tracking-[0.08em] text-[var(--lime-text-muted)]">
                    {s.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Calm Lemon-style Hero Banner */}
          <section className="mt-4 relative h-[196px] w-full overflow-hidden rounded-[22px] border border-[var(--lime-border)] shadow-[0_10px_30px_rgba(26,26,23,0.06)]">
            <img
              src={isDark ? heroDark : heroLight}
              alt=""
              draggable={false}
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-right"
            />
            <div className="absolute inset-0" style={{ background: 'var(--lime-hero-veil)' }} aria-hidden="true" />

            <div className="relative h-full px-7 py-5 flex items-stretch justify-between gap-4">
              <div className="flex flex-col items-start min-w-0 flex-1">
                <h2 className="font-serif-display text-[22px] font-medium leading-[1.2] tracking-[-0.015em]">
                  {settings.dictateHotkey} is for dictation. {settings.askHotkey} is for assistant.
                </h2>
                <p className="mt-2 text-[13px] leading-[1.5] text-[var(--lime-text-secondary)]">
                  Hold <strong className="font-semibold text-[var(--lime-text)]">{settings.dictateHotkey}</strong> and speak: your words land as text.
                  <br />
                  Hold <strong className="font-semibold text-[var(--lime-text)]">{settings.askHotkey}</strong> and ask: Lime writes it for you.
                </p>

                {/* Quiet Manual Trigger Controls */}
                <div className="mt-auto flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => (isCapturingVoice === 'dictate' ? onStopVoice() : onStartVoice('dictate'))}
                    disabled={isCapturingVoice === 'ask'}
                    className={`inline-flex h-[32px] items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium transition cursor-pointer ${
                      isCapturingVoice === 'dictate'
                        ? 'bg-red-600 text-white'
                        : 'bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] hover:opacity-90'
                    }`}
                  >
                    {isCapturingVoice === 'dictate' ? (
                      <Square className="w-3 h-3 fill-current" />
                    ) : (
                      <Mic className="w-3 h-3" />
                    )}
                    {isCapturingVoice === 'dictate' ? 'Stop' : 'Dictate'}
                  </button>

                  <button
                    type="button"
                    onClick={() => (isCapturingVoice === 'ask' ? onStopVoice() : onStartVoice('ask'))}
                    disabled={isCapturingVoice === 'dictate'}
                    className={`inline-flex h-[32px] items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium border transition cursor-pointer ${
                      isCapturingVoice === 'ask'
                        ? 'bg-red-600 border-red-600 text-white'
                        : 'bg-[var(--lime-surface)]/90 border-[var(--lime-border-strong)] hover:bg-[var(--lime-tint)]'
                    }`}
                  >
                    {isCapturingVoice === 'ask' ? (
                      <Square className="w-3 h-3 fill-current" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    {isCapturingVoice === 'ask' ? 'Stop' : 'Ask'}
                  </button>

                  {isCapturingVoice && (
                    <button
                      type="button"
                      onClick={onCancelVoice}
                      className="size-[32px] inline-flex items-center justify-center rounded-full bg-[var(--lime-surface)] border border-[var(--lime-border-strong)] cursor-pointer"
                      title="Cancel"
                      aria-label="Cancel voice capture"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onToggleAskScreen}
                    className={`inline-flex h-[32px] items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium border transition cursor-pointer ${
                      settings.askIncludeScreen
                        ? 'bg-[var(--lime-active-nav)] border-[var(--lime-border-strong)] text-[var(--lime-active-nav-text)]'
                        : 'bg-[var(--lime-surface)]/85 border-[var(--lime-border)] text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)]'
                    }`}
                    title="Include screen screenshot in Ask"
                  >
                    {settings.askIncludeScreen ? <Monitor className="w-3 h-3" /> : <MonitorOff className="w-3 h-3" />}
                    <span>Screen {settings.askIncludeScreen ? 'On' : 'Off'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleMeeting}
                    className={`inline-flex h-[32px] items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium border transition cursor-pointer ${
                      isRecordingMeeting
                        ? 'bg-red-600 border-red-600 text-white'
                        : 'bg-[var(--lime-surface)]/90 border-[var(--lime-border-strong)] hover:bg-[var(--lime-tint)]'
                    }`}
                  >
                    {isRecordingMeeting ? <Square className="w-3 h-3 fill-current" /> : <Radio className="w-3 h-3" />}
                    {isRecordingMeeting ? 'Stop meeting' : 'Record'}
                  </button>
                </div>
              </div>

              <div className="hidden sm:flex shrink-0 items-end gap-3">
                <ShortcutKeycap label={settings.dictateHotkey} role="Dictation" />
                <ShortcutKeycap label={settings.askHotkey} role="Assistant" />
              </div>
            </div>
          </section>

          {/* Underline Filter Tabs + Load / Search / Clear */}
          <div className="mt-7 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--lime-border)]">
            <div className="flex items-center gap-6">
              {tabs.map((t) => {
                const active = filter === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setFilter(t.id)}
                    className={`pb-2.5 -mb-px text-[11px] font-mono font-medium tracking-[0.08em] border-b-2 transition cursor-pointer ${
                      active
                        ? 'border-[var(--lime-text)] text-[var(--lime-text)]'
                        : 'border-transparent text-[var(--lime-text-muted)] hover:text-[var(--lime-text)]'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 pb-2">
              {showSearch ? (
                <div className="relative w-48">
                  <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--lime-text-muted)]" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter..."
                    autoFocus
                    className="w-full h-7 pl-7 pr-6 rounded-full bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[11.5px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setShowSearch(false);
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--lime-text-muted)] hover:text-[var(--lime-text)] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSearch(true)}
                  className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 border border-[var(--lime-border)] bg-[var(--lime-surface)] text-[11.5px] font-medium text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] cursor-pointer"
                >
                  <Search className="w-3 h-3" />
                </button>
              )}

              {(filter === 'meetings' || filter === 'all') && (
                <button
                  type="button"
                  onClick={onLoadMeetingsFromFolder}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 border border-[var(--lime-border)] bg-[var(--lime-surface)] text-[11.5px] font-medium text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] cursor-pointer"
                  title="Scan Meetings folder and restore entries"
                >
                  <FolderSync className="w-3 h-3" />
                  Load
                </button>
              )}

              {feedEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(true)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 border border-[var(--lime-border)] bg-[var(--lime-surface)] text-[11.5px] font-medium text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Date-Grouped Borderless Editorial Feed */}
          <div className="pt-2">
            {grouped.length === 0 ? (
              <div className="py-14 text-center space-y-2">
                <p className="text-[13.5px] text-[var(--lime-text-secondary)]">
                  {filter === 'meetings'
                    ? 'No visible meetings yet. Click Load to restore from your Meetings folder or Record a call.'
                    : `Hold ${settings.dictateHotkey} to dictate, or ${settings.askHotkey} to ask Lime.`}
                </p>
              </div>
            ) : (
              grouped.map(([dateLabel, entries]) => (
                <div key={dateLabel} className="mt-5">
                  <h3 className="text-[13px] font-semibold text-[var(--lime-text)] mb-1 px-2">{dateLabel}</h3>
                  <div>
                    {entries.map((entry) => {
                      if (entry.kind === 'meeting') {
                        const m = entry.item;
                        const timeLabel = new Date(m.startedAt).toLocaleTimeString([], {
                          hour: 'numeric',
                          minute: '2-digit',
                        });
                        return (
                          <div
                            key={`m-${m.id}`}
                            onClick={() => onOpenMeeting(m.id)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setItemMenu({ kind: 'meeting', id: m.id, x: e.clientX, y: e.clientY });
                            }}
                            className="group relative px-2 py-4 border-b border-[var(--lime-border)] hover:bg-[var(--lime-row-hover)] rounded-[10px] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center justify-between text-[11.5px] text-[var(--lime-text-muted)] mb-1">
                              <span>
                                {m.appName} · Meeting{m.project ? ` · ${m.project}` : ''}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onArchiveMeeting(m.id);
                                  }}
                                  className="opacity-0 group-hover:opacity-100 size-6 inline-flex items-center justify-center rounded-full bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[var(--lime-text-muted)] hover:text-red-500 cursor-pointer"
                                  title="Remove from list (keeps files)"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                                <span>{timeLabel}</span>
                              </div>
                            </div>
                            <div className="text-[13.5px] font-semibold text-[var(--lime-text)]">{m.title}</div>
                            {m.summaryTldr && (
                              <p className="mt-1 text-[13px] text-[var(--lime-text-secondary)] line-clamp-2 leading-[1.55]">
                                {cleanPreviewText(m.summaryTldr)}
                              </p>
                            )}
                            <span className="inline-block mt-1.5 text-[11.5px] text-[var(--lime-text-muted)] group-hover:text-[var(--lime-text)]">
                              Read more
                            </span>
                          </div>
                        );
                      }

                      const d = entry.item;
                      const targetText = d.response || d.transcript;
                      const timeLabel = new Date(d.createdAt).toLocaleTimeString([], {
                        hour: 'numeric',
                        minute: '2-digit',
                      });

                      return (
                        <div
                          key={`d-${d.id}`}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setItemMenu({ kind: 'dictation', id: d.id, copyText: targetText, x: e.clientX, y: e.clientY });
                          }}
                          className="group relative px-2 py-4 border-b border-[var(--lime-border)] hover:bg-[var(--lime-row-hover)] rounded-[10px] transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--lime-text-muted)] mb-1.5">
                            <span>
                              {d.activeApp || 'Desktop'} · {d.mode === 'ask' ? 'Assistant' : 'Dictation'}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(d.id, targetText)}
                                  className="px-2 py-0.5 rounded-full bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[11px] text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Copy className="w-2.5 h-2.5" />
                                  {copiedId === d.id ? 'Copied' : 'Copy'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void window.lime.pasteText(targetText)}
                                  className="px-2 py-0.5 rounded-full bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[11px] text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Clipboard className="w-2.5 h-2.5" />
                                  Paste
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onArchiveDictation(d.id)}
                                  className="size-6 inline-flex items-center justify-center rounded-full bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[var(--lime-text-muted)] hover:text-red-500 cursor-pointer"
                                  title="Remove item"
                                  aria-label="Remove item"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                </button>
                              </div>
                              <span>{timeLabel}</span>
                            </div>
                          </div>

                          <p className="text-[13.5px] leading-[1.6] text-[var(--lime-text)]">{d.transcript}</p>
                          {d.response && (
                            <p className="mt-1.5 text-[13px] leading-[1.55] text-[var(--lime-text-secondary)] whitespace-pre-wrap">
                              {d.response}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Collapsible Right Personalize Rail matching Lemon */}
        <div
          className={`hidden xl:flex shrink-0 justify-end transition-[width] duration-300 ease-in-out overflow-hidden ${
            railExpanded ? 'w-[248px]' : 'w-[36px]'
          }`}
        >
          {railExpanded ? (
            <div className="w-[248px] space-y-5">
              {/* Writing Styles Rail Card */}
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--lime-text-muted)]">
                    WRITING STYLES
                  </span>
                  <button
                    type="button"
                    onClick={() => setRailExpanded(false)}
                    className="size-6 inline-flex items-center justify-center rounded-lg text-[var(--lime-text-muted)] hover:text-[var(--lime-text)] hover:bg-[var(--lime-row-hover)] cursor-pointer"
                    title="Hide personalize rail"
                  >
                    <PanelRightClose className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="rounded-[14px] border border-[var(--lime-border)] bg-[var(--lime-surface)] divide-y divide-[var(--lime-border)] shadow-[0_3px_12px_rgba(0,0,0,0.03)] overflow-hidden">
                  {STYLE_ROWS.map((row) => {
                    const preset = settings.writingStyles?.[row.cat]?.preset ?? 'casual';
                    return (
                      <button
                        key={row.cat}
                        type="button"
                        onClick={() => onOpenPersonalization('styles')}
                        className="w-full flex items-center justify-between px-3.5 py-2.5 text-left hover:bg-[var(--lime-row-hover)] transition cursor-pointer"
                      >
                        <span className="text-[12.5px] font-medium text-[var(--lime-text)]">{row.label}</span>
                        <span className="inline-flex items-center gap-1 text-[12px] text-[var(--lime-text-secondary)]">
                          {TONE_LABELS[preset]}
                          <ChevronRight className="w-3 h-3 opacity-50" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Personalize Quick Jumps */}
              <div className="space-y-2">
                <div className="px-1">
                  <span className="font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--lime-text-muted)]">
                    PERSONALIZE
                  </span>
                </div>

                <div className="rounded-[14px] border border-[var(--lime-border)] bg-[var(--lime-surface)] divide-y divide-[var(--lime-border)] shadow-[0_3px_12px_rgba(0,0,0,0.03)] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => onOpenPersonalization('dictionary')}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-[var(--lime-row-hover)] transition cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-[var(--lime-text-muted)]" />
                    <span className="flex-1 text-[12.5px] font-medium">Dictionary</span>
                    <ChevronRight className="w-3 h-3 text-[var(--lime-text-muted)]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPersonalization('instructions')}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-[var(--lime-row-hover)] transition cursor-pointer"
                  >
                    <MessageCircleHeart className="w-3.5 h-3.5 text-[var(--lime-text-muted)]" />
                    <span className="flex-1 text-[12.5px] font-medium">Custom instructions</span>
                    <ChevronRight className="w-3 h-3 text-[var(--lime-text-muted)]" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setRailExpanded(true)}
              className="size-8 inline-flex items-center justify-center rounded-xl border border-[var(--lime-border)] bg-[var(--lime-surface)] text-[var(--lime-text-muted)] hover:text-[var(--lime-text)] hover:bg-[var(--lime-row-hover)] cursor-pointer"
              title="Show personalize rail"
            >
              <PanelRightOpen className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Non-destructive Clear Confirmation Dialog */}
      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[2px]"
          onClick={() => setConfirmClearOpen(false)}
        >
          <div
            className="w-[380px] rounded-[20px] border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] p-6 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-serif-display text-[19px] font-medium">Clear visible items?</h3>
            <p className="text-[13px] leading-relaxed text-[var(--lime-text-secondary)]">
              This hides these items from the dashboard list. Your saved meeting folders, notes, and transcripts on disk
              will <strong>not</strong> be deleted — you can click <strong>Load</strong> anytime to restore them.
            </p>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="px-4 py-1.5 rounded-full border border-[var(--lime-border)] text-[12.5px] font-medium hover:bg-[var(--lime-row-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearHistory(filter);
                  setConfirmClearOpen(false);
                }}
                className="px-4 py-1.5 rounded-full bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-[12.5px] font-medium cursor-pointer"
              >
                Clear list
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Right-Click Item Context Menu */}
      {itemMenu && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            left: Math.min(itemMenu.x, window.innerWidth - 190),
            top: Math.min(itemMenu.y, window.innerHeight - 160),
          }}
          className="w-44 rounded-[14px] border border-[var(--lime-border-strong)] bg-[var(--lime-surface)] shadow-xl py-1.5 z-50"
        >
          {itemMenu.kind === 'dictation' && itemMenu.copyText && (
            <>
              <button
                type="button"
                onClick={() => {
                  void handleCopy(itemMenu.id, itemMenu.copyText!);
                  setItemMenu(null);
                }}
                className="w-full px-3.5 py-2 text-left text-[12.5px] flex items-center gap-2 hover:bg-[var(--lime-row-hover)] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copy
              </button>
              <button
                type="button"
                onClick={() => {
                  void window.lime.pasteText(itemMenu.copyText!);
                  setItemMenu(null);
                }}
                className="w-full px-3.5 py-2 text-left text-[12.5px] flex items-center gap-2 hover:bg-[var(--lime-row-hover)] cursor-pointer"
              >
                <Clipboard className="w-3.5 h-3.5" /> Paste
              </button>
              <div className="my-1 border-t border-[var(--lime-border)]" />
            </>
          )}
          <button
            type="button"
            onClick={() => {
              if (itemMenu.kind === 'dictation') onArchiveDictation(itemMenu.id);
              else onArchiveMeeting(itemMenu.id);
              setItemMenu(null);
            }}
            className="w-full px-3.5 py-2 text-left text-[12.5px] text-red-500 flex items-center gap-2 hover:bg-red-500/10 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Remove from list
          </button>
        </div>
      )}
    </div>
  );
}
