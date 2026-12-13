import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ExternalLink, FileText, FolderCog, FolderOpen, Image, RefreshCw } from 'lucide-react';
import type { ArtifactItem, LimeSettings } from '../../shared/types';

interface ArtifactsViewProps {
  settings: LimeSettings;
  refreshTick: number;
  onChangeArtifactsFolder: () => void;
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ArtifactsView({ settings, refreshTick, onChangeArtifactsFolder }: ArtifactsViewProps) {
  const [items, setItems] = useState<ArtifactItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'meeting' | 'chat' | 'whatsapp'>('all');
  const [selected, setSelected] = useState<ArtifactItem | null>(null);
  const [preview, setPreview] = useState<{ kind: 'text' | 'image' | 'binary'; content: string } | null>(null);

  const load = async () => {
    const list = await window.lime.listArtifacts();
    setItems(list);
    if (selected) {
      const stillThere = list.find((i) => i.absPath === selected.absPath);
      if (stillThere) setSelected(stillThere);
    } else if (list.length > 0) {
      setSelected(list[0]);
    }
  };

  useEffect(() => {
    void load();
  }, [settings.artifactsDir, refreshTick]);

  useEffect(() => {
    if (!selected) {
      setPreview(null);
      return;
    }
    void window.lime.readArtifactPreview(selected.absPath).then(setPreview);
  }, [selected?.absPath]);

  const filtered = items.filter((i) => (filter === 'all' ? true : i.source === filter));

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Header Bar */}
      <div className="px-6 py-4 border-b border-[var(--lime-border)] bg-[var(--lime-surface)] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-bold tracking-tight">Artifacts</h1>
          <div className="flex items-center gap-2 mt-0.5 text-xs text-[var(--lime-muted)]">
            <span className="font-mono truncate max-w-[460px]">{settings.artifactsDir}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onChangeArtifactsFolder}
            className="px-3 py-1.5 rounded-xl bg-lime-500/15 border border-lime-500/40 text-lime-300 hover:bg-lime-500/25 text-xs font-semibold flex items-center gap-1.5"
          >
            <FolderCog className="w-3.5 h-3.5" /> Select Folder
          </button>
          <button
            onClick={() => void window.lime.openPath(settings.artifactsDir)}
            className="px-3 py-1.5 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] hover:border-lime-500/50 text-xs flex items-center gap-1.5"
          >
            <FolderOpen className="w-3.5 h-3.5" /> Open Folder
          </button>
          <button
            onClick={() => void load()}
            className="p-2 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] hover:border-lime-500/50"
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="px-6 py-2.5 border-b border-[var(--lime-border)] flex items-center gap-2">
        {(['all', 'meeting', 'chat', 'whatsapp'] as const).map((key) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            className={`px-3 py-1 rounded-lg text-xs font-medium capitalize transition ${
              filter === key
                ? 'bg-lime-500 text-[#0c110d] font-bold'
                : 'bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[var(--lime-muted)] hover:text-[var(--lime-text)]'
            }`}
          >
            {key}
          </button>
        ))}
        <span className="ml-auto text-xs text-[var(--lime-muted)]">{filtered.length} files</span>
      </div>

      {/* Split View */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="w-80 border-r border-[var(--lime-border)] overflow-y-auto p-2 space-y-1 bg-[var(--lime-surface)]/50">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--lime-muted)] leading-relaxed">
              No artifacts in this folder yet. Saved meeting notes, `.docx` files, chat exports, and WhatsApp voice note transcripts appear here automatically.
            </div>
          ) : (
            filtered.map((item) => (
              <div
                key={item.id}
                onClick={() => setSelected(item)}
                className={`p-3 rounded-xl cursor-pointer border transition ${
                  selected?.id === item.id
                    ? 'bg-lime-500/12 border-lime-500/40'
                    : 'border-transparent hover:bg-[var(--lime-surface-2)]'
                }`}
              >
                <div className="flex items-center gap-2">
                  {item.kind === 'image' ? (
                    <Image className="w-3.5 h-3.5 text-lime-400 shrink-0" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-lime-400 shrink-0" />
                  )}
                  <span className="text-xs font-semibold truncate">{item.name}</span>
                </div>
                <div className="flex items-center justify-between text-[10px] text-[var(--lime-muted)] mt-1">
                  <span className="truncate max-w-[160px]">{item.relativePath}</span>
                  <span>{fmtSize(item.sizeBytes)}</span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {!selected ? (
            <div className="h-full flex items-center justify-center text-xs text-[var(--lime-muted)]">
              Select a file to preview.
            </div>
          ) : (
            <>
              <div className="px-5 py-3 border-b border-[var(--lime-border)] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{selected.name}</div>
                  <div className="text-[11px] font-mono text-[var(--lime-muted)] truncate">{selected.absPath}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => void window.lime.openPath(selected.absPath)}
                    className="px-2.5 py-1.5 rounded-lg bg-lime-500 text-[#0c110d] text-xs font-bold flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open
                  </button>
                  <button
                    onClick={() => void window.lime.showInFolder(selected.absPath)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs flex items-center gap-1"
                  >
                    <FolderOpen className="w-3.5 h-3.5" /> Explorer
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-6">
                {preview?.kind === 'image' ? (
                  <img src={preview.content} alt={selected.name} className="max-w-full rounded-xl border border-[var(--lime-border)]" />
                ) : preview?.kind === 'text' ? (
                  selected.kind === 'markdown' ? (
                    <div className="lime-prose text-sm max-w-3xl">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{preview.content}</ReactMarkdown>
                    </div>
                  ) : (
                    <pre className="text-xs font-mono whitespace-pre-wrap leading-relaxed">{preview.content}</pre>
                  )
                ) : (
                  <div className="p-8 rounded-2xl bg-[var(--lime-surface)] border border-[var(--lime-border)] text-center max-w-md mx-auto">
                    <FileText className="w-8 h-8 text-lime-400 mx-auto mb-2" />
                    <div className="text-sm font-semibold">{selected.name}</div>
                    <p className="text-xs text-[var(--lime-muted)] mt-1">
                      Binary file ({fmtSize(selected.sizeBytes)}). Click Open to launch in Word or its default app.
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
