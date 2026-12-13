import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ArtifactItem, LimeSettings } from '../../shared/types';

function classifyExt(ext: string): ArtifactItem['kind'] {
  const e = ext.toLowerCase();
  if (e === '.md' || e === '.markdown') return 'markdown';
  if (e === '.docx' || e === '.doc') return 'docx';
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(e)) return 'image';
  if (['.wav', '.mp3', '.ogg', '.m4a', '.flac'].includes(e)) return 'audio';
  if (['.txt', '.json', '.csv', '.log', '.ts', '.tsx', '.js', '.py', '.html', '.css', '.yml', '.yaml'].includes(e))
    return 'text';
  return 'other';
}

function classifySource(relPath: string): ArtifactItem['source'] {
  const low = relPath.toLowerCase();
  if (low.startsWith('meetings/') || low.startsWith('meetings\\')) return 'meeting';
  if (low.startsWith('chats/') || low.startsWith('chats\\')) return 'chat';
  if (low.startsWith('whatsapp/') || low.startsWith('whatsapp\\')) return 'whatsapp';
  return 'folder';
}

export class ArtifactsService {
  private getSettings: () => LimeSettings;

  constructor(getSettings: () => LimeSettings) {
    this.getSettings = getSettings;
  }

  ensureRoot(): string {
    const dir = this.getSettings().artifactsDir;
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  listArtifacts(): ArtifactItem[] {
    const root = this.ensureRoot();
    const items: ArtifactItem[] = [];

    const walk = (dir: string, depth: number) => {
      if (depth > 3) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (ent.name.startsWith('.')) continue;
        const abs = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          walk(abs, depth + 1);
        } else if (ent.isFile()) {
          try {
            const st = fs.statSync(abs);
            const rel = path.relative(root, abs).replace(/\\/g, '/');
            items.push({
              id: crypto.createHash('sha1').update(abs).digest('hex').slice(0, 16),
              name: ent.name,
              relativePath: rel,
              absPath: abs,
              kind: classifyExt(path.extname(ent.name)),
              source: classifySource(rel),
              sizeBytes: st.size,
              modifiedAt: st.mtime.toISOString(),
            });
          } catch {
            // ignore inaccessible file
          }
        }
      }
    };

    walk(root, 0);
    items.sort((a, b) => (a.modifiedAt < b.modifiedAt ? 1 : -1));
    return items.slice(0, 300);
  }

  readPreview(absPath: string): { kind: 'text' | 'image' | 'binary'; content: string } {
    if (!fs.existsSync(absPath)) {
      return { kind: 'text', content: '(File not found)' };
    }
    const ext = path.extname(absPath).toLowerCase();
    const kind = classifyExt(ext);
    if (kind === 'markdown' || kind === 'text') {
      const content = fs.readFileSync(absPath, 'utf8').slice(0, 120_000);
      return { kind: 'text', content };
    }
    if (kind === 'image') {
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.svg' ? 'image/svg+xml' : 'image/jpeg';
      const b64 = fs.readFileSync(absPath).toString('base64');
      return { kind: 'image', content: `data:${mime};base64,${b64}` };
    }
    return { kind: 'binary', content: path.basename(absPath) };
  }

  saveArtifact(filename: string, content: string, subdir = 'Chats'): ArtifactItem {
    const root = this.ensureRoot();
    const safeSub = subdir.replace(/[^a-zA-Z0-9_-]/g, '') || 'Chats';
    const safeName = filename.replace(/[<>:"/\\|?*]+/g, '_').trim() || `artifact-${Date.now()}.md`;
    const targetDir = path.join(root, safeSub);
    fs.mkdirSync(targetDir, { recursive: true });
    const absPath = path.join(targetDir, safeName);
    fs.writeFileSync(absPath, content, 'utf8');
    const st = fs.statSync(absPath);
    const rel = path.relative(root, absPath).replace(/\\/g, '/');
    return {
      id: crypto.createHash('sha1').update(absPath).digest('hex').slice(0, 16),
      name: safeName,
      relativePath: rel,
      absPath,
      kind: classifyExt(path.extname(safeName)),
      source: classifySource(rel),
      sizeBytes: st.size,
      modifiedAt: st.mtime.toISOString(),
    };
  }
}
