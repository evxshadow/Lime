import fs from 'node:fs';
import type { ChatAttachment, ChatMessage, LimeSettings, WritingCategory } from '../../shared/types';
import { sanitizeSpeakerName } from '../db/store';
import type { GpuLeaseManager } from './gpuManager';

const OLLAMA_URL = 'http://127.0.0.1:11434';

export function resolveWritingStyleCategory(settings: LimeSettings, activeApp: string | null): WritingCategory {
  if (!activeApp) return 'other';
  const norm = activeApp.trim().toLowerCase();
  for (const [k, cat] of Object.entries(settings.appStyleMap ?? {})) {
    const key = k.trim().toLowerCase();
    if (!key) continue;
    if (norm === key || norm.includes(key) || key.includes(norm)) {
      return cat;
    }
  }
  return 'other';
}

const PRESET_TONE_GUIDANCE: Record<string, string> = {
  formal: 'formal, structured, complete grammar, no slang',
  casual: 'casual, friendly, concise, natural conversational phrasing',
  very_casual: 'very casual, relaxed, short sentences, lowercase/chill where natural',
};

export function buildPersonalizationSystemBlock(settings: LimeSettings, activeApp: string | null): string {
  const category = resolveWritingStyleCategory(settings, activeApp);
  const styleCfg = settings.writingStyles?.[category];
  const lines: string[] = [];
  if (styleCfg) {
    const guidance =
      styleCfg.preset === 'custom' && styleCfg.customPrompt?.trim()
        ? `custom (${styleCfg.customPrompt.trim()})`
        : PRESET_TONE_GUIDANCE[styleCfg.preset] || PRESET_TONE_GUIDANCE.casual;
    lines.push(`Writing Style for ${category}${activeApp ? ` (${activeApp})` : ''}: ${guidance}.`);
  }
  const enabledRules = (settings.customInstructions ?? []).filter((r) => r.enabled && r.text.trim());
  if (enabledRules.length > 0) {
    lines.push('Custom Instructions from the user (always follow):');
    for (const r of enabledRules) {
      lines.push(`- ${r.text.trim()}`);
    }
  }
  return lines.join('\n');
}

export function parseMeetingNotesOutput(
  raw: string,
  speakers: string[]
): {
  notesMd: string;
  tldr: string;
  speakerMap: Record<string, string>;
  suggestedTitle: string | null;
} {
  let suggestedTitle: string | null = null;
  const titleMatch = raw.match(/<!--\s*TITLE:\s*(.+?)\s*-->/i);
  if (titleMatch?.[1]) {
    const cleanTitle = titleMatch[1].replace(/["'*`]+/g, '').trim().slice(0, 90);
    if (cleanTitle.length >= 3) suggestedTitle = cleanTitle;
  }

  const speakerMap: Record<string, string> = {};
  const speakersTagMatch = raw.match(/<!--\s*SPEAKERS:\s*([\s\S]*?)-->/i);
  if (speakersTagMatch?.[1]) {
    const pairs = speakersTagMatch[1].split(/[;\n]+/);
    for (const p of pairs) {
      const eq = p.match(/(SPEAKER_\d+)\s*=\s*(.+)/i);
      if (eq?.[1] && eq?.[2]) {
        const cleaned = sanitizeSpeakerName(eq[2]);
        if (cleaned && !/^(unknown|unidentified|speaker_\d+)$/i.test(cleaned)) {
          speakerMap[eq[1].toUpperCase()] = cleaned;
        }
      }
    }
  }

  for (const spk of speakers) {
    if (speakerMap[spk]) continue;
    const m1 = raw.match(new RegExp(`${spk}\\s*[:—-]\\s*([^\\n(]+)`, 'i'));
    const m2 = raw.match(new RegExp(`\\*\\*([^*(]+)\\(${spk}\\)\\*\\*`, 'i'));
    const candidate = sanitizeSpeakerName(m2?.[1] ?? m1?.[1] ?? '');
    if (candidate && !/^(unknown|unidentified|speaker_\d+)$/i.test(candidate)) {
      speakerMap[spk] = candidate;
    }
  }

  // Strip hidden metadata HTML comments from visible Markdown
  const notesMd = raw
    .replace(/<!--\s*TITLE:[\s\S]*?-->\s*/gi, '')
    .replace(/\s*<!--\s*SPEAKERS:[\s\S]*?-->/gi, '')
    .trim();

  const tldrMatch = notesMd.match(/##\s*TL;?DR[^\n]*\n([\s\S]*?)(?:\n##\s|$)/i);
  const tldr = tldrMatch ? tldrMatch[1].trim().slice(0, 600) : notesMd.slice(0, 300);

  return { notesMd, tldr, speakerMap, suggestedTitle };
}

export interface OllamaChatOptions {
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string; images?: string[] }>;
  signal?: AbortSignal;
  onDelta?: (delta: string) => void;
  keepAlive?: string | number;
}

export class OllamaService {
  private gpu: GpuLeaseManager;
  private getSettings: () => LimeSettings;

  constructor(gpu: GpuLeaseManager, getSettings: () => LimeSettings) {
    this.gpu = gpu;
    this.getSettings = getSettings;
  }

  async chat(opts: OllamaChatOptions): Promise<string> {
    const settings = this.getSettings();
    const keepAlive =
      opts.keepAlive !== undefined
        ? opts.keepAlive
        : settings.gpuUnloadMode === 'immediate'
          ? 0
          : `${settings.gpuCooldownSec}s`;

    await this.gpu.ensureOllamaReady();

    const supportsThink = /qwen3|deepseek-r1|qwq/i.test(opts.model);
    const body = {
      model: opts.model,
      messages: opts.messages,
      stream: true,
      ...(supportsThink ? { think: false } : {}),
      keep_alive: keepAlive,
      options: {
        temperature: 0.3,
      },
    };

    const res = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: opts.signal,
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Ollama chat failed (${res.status}): ${errText}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        try {
          const parsed = JSON.parse(line) as { message?: { content?: string }; done?: boolean; error?: string };
          if (parsed.error) throw new Error(parsed.error);
          const chunk = parsed.message?.content ?? '';
          if (chunk) {
            full += chunk;
            opts.onDelta?.(chunk);
          }
        } catch (err) {
          if (err instanceof SyntaxError) continue;
          throw err;
        }
      }
    }

    return full.trim();
  }

  async answerVoiceQuery(params: {
    transcript: string;
    activeApp: string | null;
    windowTitle: string | null;
    selectedText: string | null;
    screenshotPath: string | null;
  }): Promise<string> {
    const settings = this.getSettings();
    const images: string[] = [];
    let model = settings.fastModel;

    if (params.screenshotPath && fs.existsSync(params.screenshotPath)) {
      images.push(fs.readFileSync(params.screenshotPath).toString('base64'));
      model = settings.visionModel || settings.chatModel;
    }

    const contextParts: string[] = [];
    if (params.activeApp) contextParts.push(`Active App: ${params.activeApp}`);
    if (params.windowTitle) contextParts.push(`Window Title: ${params.windowTitle}`);
    if (params.selectedText) contextParts.push(`Selected Text:\n${params.selectedText.slice(0, 4000)}`);

    const userText =
      (contextParts.length > 0 ? `[Desktop Context]\n${contextParts.join('\n')}\n\n` : '') +
      `[Spoken Request]\n${params.transcript}`;

    const personalBlock = buildPersonalizationSystemBlock(settings, params.activeApp);
    const systemPrompt = [
      'You are Lime, a fast, sharp local Windows voice assistant. Answer concisely and directly. If the user asks to draft or rewrite text, output clean ready-to-paste text without filler preambles.',
      personalBlock,
    ]
      .filter(Boolean)
      .join('\n\n');

    return this.gpu.runWithLease(`Voice AI (${model})`, () =>
      this.chat({
        model,
        messages: [
          {
            role: 'system',
            content: systemPrompt,
          },
          {
            role: 'user',
            content: userText,
            ...(images.length > 0 ? { images } : {}),
          },
        ],
      })
    );
  }

  async polishDictation(text: string, activeApp: string | null): Promise<string> {
    const settings = this.getSettings();
    const personalBlock = buildPersonalizationSystemBlock(settings, activeApp);
    if (!personalBlock || !text.trim()) return text;
    const model = settings.fastModel;
    const polished = await this.gpu.runWithLease(`Polish (${model})`, () =>
      this.chat({
        model,
        messages: [
          {
            role: 'system',
            content:
              `Rewrite the user's dictated message to match their writing style while preserving exact meaning, numbers, names, and intent. Return ONLY the rewritten text.\n\n${personalBlock}`,
          },
          { role: 'user', content: text },
        ],
      })
    );
    return polished || text;
  }

  async runConversationTurn(params: {
    history: ChatMessage[];
    model: string;
    signal?: AbortSignal;
    onDelta?: (delta: string) => void;
  }): Promise<string> {
    const ollamaMsgs = params.history.map((m) => {
      const images: string[] = [];
      let extraText = '';
      for (const att of m.attachments as ChatAttachment[]) {
        if (att.kind === 'image' && fs.existsSync(att.path)) {
          images.push(fs.readFileSync(att.path).toString('base64'));
        } else if (att.kind === 'text' && fs.existsSync(att.path)) {
          const snippet = fs.readFileSync(att.path, 'utf8').slice(0, 12000);
          extraText += `\n\n[Attached File: ${att.name}]\n${snippet}`;
        }
      }
      return {
        role: m.role,
        content: m.content + extraText,
        ...(images.length > 0 ? { images } : {}),
      };
    });

    const hasImages = ollamaMsgs.some((m) => m.images && m.images.length > 0);
    const settings = this.getSettings();
    const chosenModel = hasImages && !/vl|vision|3\.8/i.test(params.model) ? settings.visionModel : params.model;

    return this.gpu.runWithLease(`Agent Chat (${chosenModel})`, () =>
      this.chat({
        model: chosenModel,
        messages: [
          {
            role: 'system',
            content:
              'You are Lime, a 100% local AI workspace assistant. Be direct, practical, structured, and accurate. Never invent facts not present in the conversation or attached files.',
          },
          ...ollamaMsgs,
        ],
        signal: params.signal,
        onDelta: params.onDelta,
      })
    );
  }

  async generateMeetingNotes(params: {
    title: string;
    dateStr: string;
    durationLabel: string;
    appName: string;
    transcriptMd: string;
    transcriptFileName: string;
    speakers: string[];
    userNotes?: string;
    modelOverride?: string;
    signal?: AbortSignal;
  }): Promise<{
    notesMd: string;
    tldr: string;
    speakerMap: Record<string, string>;
    suggestedTitle: string | null;
    modelUsed: string;
  }> {
    const settings = this.getSettings();
    const model = params.modelOverride || settings.notesModel || settings.chatModel;

    // Truncate extremely long transcripts safely while keeping start + end intact
    const maxChars = 48_000;
    const transcriptForPrompt =
      params.transcriptMd.length <= maxChars
        ? params.transcriptMd
        : params.transcriptMd.slice(0, 32_000) +
          '\n\n[... middle excerpt trimmed for context window ...]\n\n' +
          params.transcriptMd.slice(-14_000);

    const userNotesSection = params.userNotes?.trim()
      ? `\nUSER LIVE NOTES (fold directly into Key Discussion Points & Follow-Up where helpful):\n${params.userNotes.trim()}\n`
      : '';

    const prompt = `You are writing calm, executive-grade, shareable meeting notes from a local transcript.

Meeting Context: ${params.title} | ${params.dateStr} | ${params.durationLabel} | ${params.appName}
Detected Speaker Labels: ${params.speakers.join(', ') || 'SPEAKER_00'}
${userNotesSection}
STRICT FORMATTING RULES (match this clean structure closely):
1. Keep the notes crisp, factual, and shareable. Never include coaching scores or filler.
2. Start line 1 with an HTML comment containing a concise, descriptive 4-7 word call title:
   <!-- TITLE: Company / Person Intro Call -->
3. Output clean Markdown using EXACTLY these sections:

- **Date:** ${params.dateStr}
- **Duration:** \`${params.durationLabel}\`
- **Full Transcript:** ${params.transcriptFileName}

## Verified Speaker Map
- **Real Name (\`SPEAKER_00\`)** — Company or role if stated (or keep label cleanly).

## TL;DR (Executive Summary)
- **Outcome:** One sharp sentence summarizing the result.
- **Core Signal:** One concrete bullet with key numbers, constraints, or alignment.
- **Next Step:** Relationship status or follow-up posture.

## Detailed Call Points & Key Insights
### 1. Topic Heading (\`00:00 – 03:15\`)
- **Point Label:** Specific factual bullet using real speaker names naturally (NEVER prefix every bullet with "[04:26] SPEAKER_01:").
### 2. Next Topic Heading (\`03:15 – ...\`)
- Concrete bullets covering numbers, sites, timelines, and objections.

## Follow-Up / Action Items
- **Owner Name:** Specific next step (or "_No immediate follow-up required._").

4. At the very end, append a hidden speaker tag mapping identified names cleanly (omit unidentified labels):
   <!-- SPEAKERS: SPEAKER_00=Real Name; SPEAKER_01=Real Name -->

---
TRANSCRIPT:
${transcriptForPrompt}`;

    const raw = await this.gpu.runWithLease(`Meeting Notes (${model})`, () =>
      this.chat({
        model,
        messages: [{ role: 'user', content: prompt }],
        signal: params.signal,
      })
    );

    const parsed = parseMeetingNotesOutput(raw, params.speakers);
    return { ...parsed, modelUsed: model };
  }
}
