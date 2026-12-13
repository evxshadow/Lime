import fs from 'node:fs';
import type { ChatAttachment, ChatMessage, LimeSettings } from '../../shared/types';
import type { GpuLeaseManager } from './gpuManager';

const OLLAMA_URL = 'http://127.0.0.1:11434';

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

    return this.gpu.runWithLease(`Voice AI (${model})`, () =>
      this.chat({
        model,
        messages: [
          {
            role: 'system',
            content:
              'You are Lime, a fast, sharp local Windows voice assistant. Answer concisely and directly. If the user asks to draft or rewrite text, output clean ready-to-paste text without filler preambles.',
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
  }): Promise<{ notesMd: string; tldr: string; speakerMap: Record<string, string> }> {
    const settings = this.getSettings();
    const model = settings.notesModel || settings.chatModel;

    // Truncate extremely long transcripts safely while keeping start + end intact
    const maxChars = 48_000;
    const transcriptForPrompt =
      params.transcriptMd.length <= maxChars
        ? params.transcriptMd
        : params.transcriptMd.slice(0, 32_000) +
          '\n\n[... middle excerpt trimmed for context window ...]\n\n' +
          params.transcriptMd.slice(-14_000);

    const prompt = `You are generating clean, shareable meeting notes from a local transcript.

Meeting Title: ${params.title}
Date: ${params.dateStr}
Duration: ${params.durationLabel}
Source App: ${params.appName}
Transcript File: ${params.transcriptFileName}
Detected Speaker Labels: ${params.speakers.join(', ') || 'SPEAKER_00'}

STRICT RULES:
1. Keep the notes clean, professional, and shareable. Never include personal coaching, performance scores, or speculation.
2. Infer real participant names for SPEAKER_00, SPEAKER_01, etc. ONLY if clearly stated in introductions or context; otherwise keep the speaker label.
3. Output clean Markdown using EXACTLY these sections:
# ${params.title} — Notes & Summary
- **Date:** ${params.dateStr}
- **Duration:** ${params.durationLabel}
- **Full Transcript:** ${params.transcriptFileName}

## Verified Speaker Map
- List each speaker label mapped to name/role if known.

## TL;DR (Executive Summary)
- 3 to 5 crisp, high-signal bullets covering outcomes, decisions, and key numbers.

## Detailed Call Points & Key Insights
- Group by topic with timestamps [MM:SS] and speaker attribution.

## Follow-Up / Action Items
- Concrete next steps with owners and deadlines if mentioned.

---
TRANSCRIPT:
${transcriptForPrompt}`;

    const notesMd = await this.gpu.runWithLease(`Meeting Notes (${model})`, () =>
      this.chat({
        model,
        messages: [{ role: 'user', content: prompt }],
      })
    );

    // Extract TL;DR section for quick list card preview
    const tldrMatch = notesMd.match(/##\s*TL;DR[^\n]*\n([\s\S]*?)(?:\n##\s|$)/i);
    const tldr = tldrMatch ? tldrMatch[1].trim().slice(0, 600) : notesMd.slice(0, 300);

    // Parse simple speaker map lines like "- SPEAKER_00: User" or "- **User (SPEAKER_00)**"
    const speakerMap: Record<string, string> = {};
    for (const spk of params.speakers) {
      const m1 = notesMd.match(new RegExp(`${spk}\\s*[:—-]\\s*([^\\n(]+)`, 'i'));
      const m2 = notesMd.match(new RegExp(`\\*\\*([^*(]+)\\(${spk}\\)\\*\\*`, 'i'));
      if (m2?.[1]) speakerMap[spk] = m2[1].trim();
      else if (m1?.[1]) speakerMap[spk] = m1[1].trim();
    }

    return { notesMd, tldr, speakerMap };
  }
}
