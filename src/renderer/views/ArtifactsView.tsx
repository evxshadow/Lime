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
      <div className="px-6 py-4 border-b border-[var(--lime-border)] bg-[var(--lime-surface)] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-serif-display text-xl font-medium">Artifacts</h1>
          <div className="text-xs font-mono text-[var(--lime-text-secondary)] truncate max-w-[460px] mt-0.5">
            {settings.artifactsDir}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onChangeArtifactsFolder}
            className="px-3 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] hover:border-[var(--lime-border-strong)] text-xs font-medium flex items-center gap-1.5"
          >
            <FolderCog className="w-3.5 h-3.5" /> Change folder
          </button>
          <button
            onClick={() => void window.lime.openPath(settings.artifactsDir)}
            className="px-3 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] hover:border-[var(--lime-border-strong)] text-xs flex items-center gap-1.5"
          >
            <FolderOpen className="w-3.5 h-3.5" /> Open
          </button>
          <button
            onClick={() => void load()}
            className="p-2 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] hover:border-[var(--lime-border-strong)]"
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="px-6 py-2 border-b border-[var(--lime-border)] flex items-center gap-1.5 bg-[var(--lime-surface)]">
        {(['all', 'meeting', 'chat', 'whatsapp'] as const).map((key) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            className={`px-3 py-1 rounded-lg text-xs font-medium capitalize transition ${
              filter === key
                ? 'bg-[var(--lime-tan)] text-[var(--lime-text)]'
                : 'text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)] hover:bg-[var(--lime-tint)]'
            }`}
          >
            {key}
          </button>
        ))}
        <span className="ml-auto text-xs text-[var(--lime-text-secondary)]">{filtered.length} files</span>
      </div>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="w-[290px] border-r border-[var(--lime-border)] overflow-y-auto p-2 space-y-1 bg-[var(--lime-surface)]">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--lime-text-secondary)]">No files in this folder.</div>
          ) : (
            filtered.map((item) => (
              <div
                key={item.id}
                onClick={() => setSelected(item)}
                className={`p-3 rounded-[10px] cursor-pointer transition ${
                  selected?.id === item.id ? 'bg-[var(--lime-tan)]' : 'hover:bg-[var(--lime-tint)]'
                }`}
              >
                <div className="flex items-center gap-2">
                  {item.kind === 'image' ? (
                    <Image className="w-3.5 h-3.5 text-[var(--lime-text-secondary)] shrink-0" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-[var(--lime-text-secondary)] shrink-0" />
                  )}
                  <span className="text-[13px] font-medium truncate">{item.name}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[var(--lime-text-secondary)] mt-1">
                  <span className="truncate max-w-[170px]">{item.relativePath}</span>
                  <span>{fmtSize(item.sizeBytes)}</span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {!selected ? (
            <div className="h-full flex items-center justify-center text-xs text-[var(--lime-text-secondary)]">
              Select a file.
            </div>
          ) : (
            <>
              <div className="px-6 py-3 border-b border-[var(--lime-border)] bg-[var(--lime-surface)] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{selected.name}</div>
                  <div className="text-[11px] font-mono text-[var(--lime-text-secondary)] truncate">{selected.absPath}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => void window.lime.openPath(selected.absPath)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-xs font-medium flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open
                  </button>
                  <button
                    onClick={() => void window.lime.showInFolder(selected.absPath)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs flex items-center gap-1"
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
                    <pre className="text-xs font-mono whitespace-pre-wrap leading-relaxed max-w-3xl">{preview.content}</pre>
                  )
                ) : (
                  <div className="p-6 rounded-xl bg-[var(--lime-surface)] border border-[var(--lime-border)] text-center max-w-sm mx-auto">
                    <div className="text-sm font-medium">{selected.name}</div>
                    <p className="text-xs text-[var(--lime-text-secondary)] mt-1">{fmtSize(selected.sizeBytes)}</p>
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
