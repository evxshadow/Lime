import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  CircleDot,
  GripVertical,
  Mail,
  MessageCircle,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CustomInstruction,
  LimeSettings,
  WritingCategory,
  WritingTonePreset,
} from '../../shared/types';
import { ToggleSwitch } from '../components/ToggleSwitch';

export type PersonalizationTab = 'instructions' | 'styles' | 'dictionary';

interface PersonalizationViewProps {
  settings: LimeSettings;
  activeTab: PersonalizationTab;
  onSelectTab: (tab: PersonalizationTab) => void;
  onUpdateSettings: (patch: Partial<LimeSettings>) => void;
}

const STYLE_CARDS: Array<{
  cat: WritingCategory;
  title: string;
  subtitle: string;
  accentColor: string;
  tintBg: string;
  icon: React.ReactNode;
  examples: Record<WritingTonePreset, string>;
}> = [
  {
    cat: 'personal',
    title: 'Personal',
    subtitle: 'WhatsApp, Messages, Telegram',
    accentColor: '#76a83a',
    tintBg: 'rgba(188, 236, 112, 0.14)',
    icon: <MessageCircle className="w-4 h-4 text-[#5f8a2b]" />,
    examples: {
      formal: 'Are you available for lunch tomorrow at noon? Please let me know.',
      casual: 'Hey, are you free for lunch tomorrow? Let us do 12 if that works.',
      very_casual: 'hey are you free for lunch tomorrow lets do 12 if that works',
      custom: 'Matched to your custom Personal tone rule.',
    },
  },
  {
    cat: 'work',
    title: 'Work',
    subtitle: 'Slack, Microsoft Teams, IDEs',
    accentColor: '#4c73b8',
    tintBg: 'rgba(76, 115, 184, 0.08)',
    icon: <Briefcase className="w-4 h-4 text-[#4c73b8]" />,
    examples: {
      formal: 'Could you please share the updated presentation deck prior to our 3:00 PM sync?',
      casual: 'Can you drop the latest deck before our 3pm sync? Thanks',
      very_casual: 'hey drop the latest deck before our 3pm sync pls',
      custom: 'Matched to your custom Work tone rule.',
    },
  },
  {
    cat: 'email',
    title: 'Email',
    subtitle: 'Gmail, Outlook, Superhuman',
    accentColor: '#7b61d1',
    tintBg: 'rgba(123, 97, 209, 0.08)',
    icon: <Mail className="w-4 h-4 text-[#7b61d1]" />,
    examples: {
      formal: 'Dear Team, Please find attached the revised proposal for your review.',
      casual: 'Hi team, attaching the updated proposal — let me know what you think',
      very_casual: 'hi team heres the updated deck lmk thoughts',
      custom: 'Matched to your custom Email tone rule.',
    },
  },
  {
    cat: 'other',
    title: 'Other',
    subtitle: 'Anything not in the categories above',
    accentColor: '#6a6a5c',
    tintBg: 'var(--lime-tint)',
    icon: <CircleDot className="w-4 h-4 text-[var(--lime-text-secondary)]" />,
    examples: {
      formal: 'The release has been deployed successfully.',
      casual: 'We just shipped the release!',
      very_casual: 'we just shipped it',
      custom: 'Matched to your custom Other tone rule.',
    },
  },
];

const TONE_OPTIONS: Array<{ id: WritingTonePreset; label: string }> = [
  { id: 'formal', label: 'Formal' },
  { id: 'casual', label: 'Casual' },
  { id: 'very_casual', label: 'Very casual' },
  { id: 'custom', label: 'Custom' },
];

export function PersonalizationView({
  settings,
  activeTab,
  onSelectTab,
  onUpdateSettings,
}: PersonalizationViewProps) {
  const [newInstruction, setNewInstruction] = useState('');
  const [draggedApp, setDraggedApp] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<WritingCategory | null>(null);
  const [newAppInput, setNewAppInput] = useState('');

  const [newTermInput, setNewTermInput] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [glossaryDraft, setGlossaryDraft] = useState(settings.dealGlossary);
  const [savedDict, setSavedDict] = useState(false);

  const glossaryTerms = useMemo(
    () =>
      settings.dealGlossary
        .split(/[,\n]+/)
        .map((t) => t.trim().replace(/\.$/, ''))
        .filter(Boolean),
    [settings.dealGlossary]
  );

  // Build app buckets per category + unassigned tracked apps
  const { appsByCategory, unassignedApps } = useMemo(() => {
    const map: Record<WritingCategory, string[]> = {
      personal: [],
      work: [],
      email: [],
      other: [],
    };
    const seenKeys = new Set<string>();
    const tracked = settings.trackedApps ?? [];
    const entries = Object.entries(settings.appStyleMap ?? {});

    for (const [appKey, cat] of entries) {
      const display =
        tracked.find((t) => t.toLowerCase() === appKey.toLowerCase()) ??
        appKey.replace(/(^\w)/, (c) => c.toUpperCase());
      if (!seenKeys.has(display.toLowerCase())) {
        seenKeys.add(display.toLowerCase());
        map[cat]?.push(display);
      }
    }

    const unassigned = tracked.filter((t) => {
      const low = t.toLowerCase();
      return !Object.keys(settings.appStyleMap ?? {}).some((k) => k.toLowerCase() === low);
    });
    return { appsByCategory: map, unassignedApps: unassigned };
  }, [settings.appStyleMap, settings.trackedApps]);

  const handleAssignApp = (appName: string, category: WritingCategory) => {
    const clean = appName.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    const nextMap = { ...(settings.appStyleMap ?? {}), [key]: category };
    const tracked = settings.trackedApps ?? [];
    const nextTracked = tracked.some((t) => t.toLowerCase() === key) ? tracked : [...tracked, clean];
    onUpdateSettings({ appStyleMap: nextMap, trackedApps: nextTracked });
  };

  const handleUnassignApp = (appName: string) => {
    const low = appName.trim().toLowerCase();
    const nextMap = { ...(settings.appStyleMap ?? {}) };
    for (const k of Object.keys(nextMap)) {
      if (k.toLowerCase() === low) delete nextMap[k];
    }
    onUpdateSettings({ appStyleMap: nextMap });
  };

  const handleAddCustomApp = () => {
    const clean = newAppInput.trim();
    if (!clean) return;
    const tracked = settings.trackedApps ?? [];
    if (!tracked.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      onUpdateSettings({ trackedApps: [...tracked, clean] });
    }
    setNewAppInput('');
  };

  const handleAddInstruction = () => {
    const text = newInstruction.trim();
    if (!text) return;
    const next: CustomInstruction[] = [
      ...(settings.customInstructions ?? []),
      { id: `${Date.now()}`, text, enabled: true },
    ];
    onUpdateSettings({ customInstructions: next });
    setNewInstruction('');
  };

  const handleToggleInstruction = (id: string, enabled: boolean) => {
    const next = (settings.customInstructions ?? []).map((item) =>
      item.id === id ? { ...item, enabled } : item
    );
    onUpdateSettings({ customInstructions: next });
  };

  const handleRemoveInstruction = (id: string) => {
    const next = (settings.customInstructions ?? []).filter((item) => item.id !== id);
    onUpdateSettings({ customInstructions: next });
  };

  const handleAddTerm = () => {
    const clean = newTermInput.trim();
    if (!clean) return;
    const exists = glossaryTerms.some((t) => t.toLowerCase() === clean.toLowerCase());
    if (!exists) {
      const updated = [...glossaryTerms, clean].join(', ') + '.';
      onUpdateSettings({ dealGlossary: updated });
      setGlossaryDraft(updated);
    }
    setNewTermInput('');
  };

  const handleRemoveTerm = (term: string) => {
    const next = glossaryTerms.filter((t) => t !== term).join(', ');
    onUpdateSettings({ dealGlossary: next ? `${next}.` : '' });
    setGlossaryDraft(next ? `${next}.` : '');
  };

  const handleSaveBulkGlossary = () => {
    onUpdateSettings({ dealGlossary: glossaryDraft });
    setSavedDict(true);
    setTimeout(() => setSavedDict(false), 1500);
  };

  return (
    <div className="h-full overflow-y-auto px-8 pt-6 pb-14 lg:px-14">
      <div className="max-w-5xl mx-auto">
        <h1 className="font-serif-display text-[30px] font-medium tracking-[-0.02em]">Personalization</h1>

        {/* Underline Sub-Tabs matching Lemon */}
        <div className="mt-4 flex items-center gap-6 border-b border-[var(--lime-border)]">
          {(
            [
              { id: 'instructions', label: 'CUSTOM INSTRUCTIONS' },
              { id: 'styles', label: 'WRITING STYLES' },
              { id: 'dictionary', label: 'DICTIONARY' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTab(t.id)}
              className={`pb-2.5 -mb-px font-mono text-[11px] font-medium uppercase tracking-[0.08em] border-b-2 transition cursor-pointer ${
                activeTab === t.id
                  ? 'border-[var(--lime-text)] text-[var(--lime-text)]'
                  : 'border-transparent text-[var(--lime-text-muted)] hover:text-[var(--lime-text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* ========================================================== */}
        {/* TAB 1: CUSTOM INSTRUCTIONS                                */}
        {/* ========================================================== */}
        {activeTab === 'instructions' && (
          <div className="mt-7 max-w-3xl space-y-5">
            <div>
              <h2 className="font-serif-display text-[20px] font-medium">Custom Instructions</h2>
              <p className="mt-1 text-[13.5px] text-[var(--lime-text-secondary)]">
                What Lime remembers across every Ask reply.
              </p>
            </div>

            <div className="flex gap-2">
              <input
                value={newInstruction}
                onChange={(e) => setNewInstruction(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddInstruction()}
                placeholder='e.g. "Always write in a direct, no-fluff style"'
                className="flex-1 h-10 px-3.5 rounded-[12px] bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[13px]"
              />
              <button
                type="button"
                onClick={handleAddInstruction}
                className="h-10 px-5 rounded-full bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>

            <div className="rounded-[16px] border border-[var(--lime-border)] bg-[var(--lime-surface)] divide-y divide-[var(--lime-border)] overflow-hidden">
              {(settings.customInstructions ?? []).length === 0 ? (
                <div className="px-6 py-10 text-center space-y-1.5">
                  <p className="text-[15px] font-semibold">Lime remembers what you tell it.</p>
                  <p className="text-[13px] text-[var(--lime-text-muted)] max-w-md mx-auto">
                    Add an instruction once and it shapes every Ask response automatically.
                  </p>
                </div>
              ) : (
                (settings.customInstructions ?? []).map((item) => (
                  <div
                    key={item.id}
                    className="group flex items-center gap-3 px-4 py-3.5 hover:bg-[var(--lime-row-hover)] transition"
                  >
                    <span
                      className={`flex-1 text-[13.5px] ${
                        item.enabled ? 'text-[var(--lime-text)]' : 'text-[var(--lime-text-muted)] line-through'
                      }`}
                    >
                      {item.text}
                    </span>
                    <ToggleSwitch
                      checked={item.enabled}
                      onChange={(checked) => handleToggleInstruction(item.id, checked)}
                      ariaLabel={`Toggle instruction: ${item.text}`}
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveInstruction(item.id)}
                      className="opacity-0 group-hover:opacity-100 size-7 inline-flex items-center justify-center rounded-lg text-[var(--lime-text-muted)] hover:text-red-600 cursor-pointer"
                      title="Remove instruction"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ========================================================== */}
        {/* TAB 2: WRITING STYLES (2x2 Grid + Drag-and-Drop Apps)     */}
        {/* ========================================================== */}
        {activeTab === 'styles' && (
          <div className="mt-7 space-y-6">
            <div>
              <h2 className="font-serif-display text-[20px] font-medium">Default tones</h2>
              <p className="mt-1 text-[13.5px] text-[var(--lime-text-secondary)]">
                Same message, different room — Lime matches the app you're in. Drag detected apps onto any room below.
              </p>
            </div>

            {/* 2x2 Grid matching Lemon */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {STYLE_CARDS.map((card) => {
                const cfg = settings.writingStyles?.[card.cat] ?? { preset: 'casual' as WritingTonePreset };
                const isDropping = dropTarget === card.cat;
                const assignedApps = appsByCategory[card.cat] ?? [];

                return (
                  <div
                    key={card.cat}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropTarget(card.cat);
                    }}
                    onDragLeave={() => setDropTarget((cur) => (cur === card.cat ? null : cur))}
                    onDrop={(e) => {
                      e.preventDefault();
                      const droppedApp = e.dataTransfer.getData('text/plain') || draggedApp;
                      setDropTarget(null);
                      setDraggedApp(null);
                      if (droppedApp) handleAssignApp(droppedApp, card.cat);
                    }}
                    className={`rounded-[16px] border p-4 bg-[var(--lime-surface)] transition-all space-y-3 ${
                      isDropping
                        ? 'border-[var(--lime-text)] ring-2 ring-[var(--lime-active-nav)]'
                        : 'border-[var(--lime-border)]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="size-8 rounded-[10px] bg-[var(--lime-tint)] border border-[var(--lime-border)] flex items-center justify-center shrink-0">
                        {card.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold leading-tight">{card.title}</div>
                        <div className="text-[11.5px] text-[var(--lime-text-muted)]">{card.subtitle}</div>
                      </div>
                    </div>

                    {/* 4-way Segmented Tone Picker */}
                    <div className="grid grid-cols-4 rounded-full bg-[var(--lime-tint)] p-1 gap-1">
                      {TONE_OPTIONS.map((opt) => {
                        const selected = cfg.preset === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              onUpdateSettings({
                                writingStyles: {
                                  ...settings.writingStyles,
                                  [card.cat]: { ...cfg, preset: opt.id },
                                },
                              })
                            }
                            className={`h-7 rounded-full text-[11.5px] font-medium transition cursor-pointer ${
                              selected
                                ? 'bg-[var(--lime-active-nav)] text-[#1a1a17] font-semibold shadow-xs'
                                : 'text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {cfg.preset === 'custom' && (
                      <input
                        value={cfg.customPrompt ?? ''}
                        onChange={(e) =>
                          onUpdateSettings({
                            writingStyles: {
                              ...settings.writingStyles,
                              [card.cat]: { ...cfg, customPrompt: e.target.value },
                            },
                          })
                        }
                        placeholder="Describe your custom tone rule..."
                        className="w-full h-8 px-3 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12px]"
                      />
                    )}

                    {/* Tinted Live Example Box */}
                    <div>
                      <div className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-[var(--lime-text-muted)] mb-1">
                        LIVE EXAMPLE
                      </div>
                      <div
                        className="rounded-[10px] px-3.5 py-2.5 text-[12.5px] border-l-2"
                        style={{
                          background: card.tintBg,
                          borderLeftColor: card.accentColor,
                        }}
                      >
                        {cfg.preset === 'custom' && cfg.customPrompt?.trim()
                          ? cfg.customPrompt.trim()
                          : card.examples[cfg.preset]}
                      </div>
                    </div>

                    {/* Assigned App Pills (Draggable across categories) */}
                    {assignedApps.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {assignedApps.map((app) => (
                          <span
                            key={app}
                            draggable
                            onDragStart={(e) => {
                              setDraggedApp(app);
                              e.dataTransfer.setData('text/plain', app);
                            }}
                            onDragEnd={() => {
                              setDraggedApp(null);
                              setDropTarget(null);
                            }}
                            className="inline-flex items-center gap-1 pl-2 pr-1.5 py-0.5 rounded-full border border-[var(--lime-border)] bg-[var(--lime-tint)] text-[11px] font-medium cursor-grab active:cursor-grabbing"
                          >
                            <GripVertical className="w-2.5 h-2.5 text-[var(--lime-text-muted)]" />
                            <span>{app}</span>
                            <button
                              type="button"
                              onClick={() => handleUnassignApp(app)}
                              className="p-0.5 rounded-full hover:bg-[var(--lime-tan)] text-[var(--lime-text-muted)] hover:text-[var(--lime-text)] cursor-pointer"
                              title="Unassign app"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Detected Apps Tray for Drag-and-Drop */}
            <div className="rounded-[16px] border border-[var(--lime-border)] bg-[var(--lime-surface)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[13.5px] font-semibold">Detected Apps</h3>
                  <p className="text-[12px] text-[var(--lime-text-muted)]">
                    Apps Lime has seen when you dictate or ask. Drag any app into a room above or assign it directly.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    value={newAppInput}
                    onChange={(e) => setNewAppInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddCustomApp()}
                    placeholder="Add app name..."
                    className="h-8 w-40 px-3 rounded-full bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12px]"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomApp}
                    className="h-8 px-3 rounded-full border border-[var(--lime-border)] text-[11.5px] font-medium hover:bg-[var(--lime-row-hover)] cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>

              {unassignedApps.length === 0 ? (
                <p className="text-[12px] text-[var(--lime-text-muted)]">
                  No unassigned apps yet — dictating or asking in a new app automatically adds it here.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {unassignedApps.map((app) => (
                    <div
                      key={app}
                      draggable
                      onDragStart={(e) => {
                        setDraggedApp(app);
                        e.dataTransfer.setData('text/plain', app);
                      }}
                      onDragEnd={() => {
                        setDraggedApp(null);
                        setDropTarget(null);
                      }}
                      className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full border border-[var(--lime-border-strong)] bg-[var(--lime-tint)] text-[12px] font-medium cursor-grab active:cursor-grabbing"
                    >
                      <GripVertical className="w-3 h-3 text-[var(--lime-text-muted)]" />
                      <span>{app}</span>
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value) handleAssignApp(app, e.target.value as WritingCategory);
                        }}
                        aria-label={`Assign ${app} to writing style`}
                        className="ml-1 rounded-full bg-[var(--lime-surface)] border border-[var(--lime-border)] px-1.5 py-0.5 text-[10.5px] text-[var(--lime-text-secondary)] cursor-pointer"
                      >
                        <option value="">Assign...</option>
                        <option value="personal">Personal</option>
                        <option value="work">Work</option>
                        <option value="email">Email</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-3 border-t border-[var(--lime-border)] flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium">Apply writing style to Dictation</div>
                  <div className="text-[11.5px] text-[var(--lime-text-muted)]">
                    Runs a fast local LLM rewrite on dictated text. Leave off for instant ~2.6s verbatim Whisper.
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.applyWritingStyleToDictation}
                  onChange={(checked) => onUpdateSettings({ applyWritingStyleToDictation: checked })}
                  ariaLabel="Apply writing style to Dictation"
                />
              </div>
            </div>
          </div>
        )}

        {/* ========================================================== */}
        {/* TAB 3: DICTIONARY / DEAL GLOSSARY                          */}
        {/* ========================================================== */}
        {activeTab === 'dictionary' && (
          <div className="mt-7 max-w-3xl space-y-5">
            <div>
              <h2 className="font-serif-display text-[20px] font-medium">Dictionary & Deal Glossary</h2>
              <p className="mt-1 text-[13.5px] text-[var(--lime-text-secondary)]">
                Names, companies, and deal acronyms Whisper should spell accurately.
              </p>
            </div>

            <div className="flex gap-2">
              <input
                value={newTermInput}
                onChange={(e) => setNewTermInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddTerm()}
                placeholder="Add custom name, acronym, or term..."
                className="flex-1 h-10 px-3.5 rounded-[12px] bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[13px]"
              />
              <button
                type="button"
                onClick={handleAddTerm}
                className="h-10 px-5 rounded-full bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>

            <div className="rounded-[16px] border border-[var(--lime-border)] bg-[var(--lime-surface)] p-4 space-y-4">
              <div className="flex flex-wrap gap-1.5 max-h-56 overflow-y-auto">
                {glossaryTerms.map((term) => (
                  <span
                    key={term}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12px]"
                  >
                    <span>{term}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTerm(term)}
                      className="text-[var(--lime-text-muted)] hover:text-[var(--lime-text)] cursor-pointer"
                      aria-label={`Remove ${term}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>

              <div className="pt-3 border-t border-[var(--lime-border)] space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium">Use glossary in fast Dictation</div>
                    <div className="text-[11.5px] text-[var(--lime-text-muted)]">
                      Always active for Meetings. Turn on for Dictation only when dictating deal/acronyms heavy copy.
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={settings.useGlossaryInDictation}
                    onChange={(checked) => onUpdateSettings({ useGlossaryInDictation: checked })}
                    ariaLabel="Use glossary in Dictation"
                  />
                </div>

                <div className="pt-2 border-t border-[var(--lime-border)]">
                  <button
                    type="button"
                    onClick={() => {
                      setGlossaryDraft(settings.dealGlossary);
                      setBulkOpen((v) => !v);
                    }}
                    className="text-[12px] font-medium text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] underline underline-offset-2 cursor-pointer"
                  >
                    {bulkOpen ? 'Hide bulk editor' : 'Edit full list as comma-separated text'}
                  </button>

                  {bulkOpen && (
                    <div className="mt-2.5 space-y-2">
                      <textarea
                        rows={4}
                        value={glossaryDraft}
                        onChange={(e) => setGlossaryDraft(e.target.value)}
                        className="w-full p-3 rounded-[12px] bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[12px] font-mono"
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleSaveBulkGlossary}
                          className="h-8 px-4 rounded-full bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" /> {savedDict ? 'Saved' : 'Save glossary'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
