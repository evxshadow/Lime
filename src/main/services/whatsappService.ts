import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pino from 'pino';
import QRCode from 'qrcode';
import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import type {
  LimeSettings,
  WhatsAppContact,
  WhatsAppContactTier,
  WhatsAppLogEntry,
  WhatsAppPolicyMode,
  WhatsAppStatus,
} from '../../shared/types';
import { normalizePhoneE164, type LimeStore } from '../db/store';
import type { ArtifactsService } from './artifactsService';
import type { OllamaService } from './ollamaService';
import type { WhisperService } from './whisperService';

export interface PolicyDecision {
  allowed: boolean;
  tier: WhatsAppContactTier | 'self';
  reason: string;
}

export function jidToPhoneE164(jid: string | null | undefined): string {
  if (!jid) return '';
  const userPart = jid.split('@')[0]?.split(':')[0] ?? '';
  return normalizePhoneE164(userPart);
}

/**
 * Pure contact policy gate — unit-tested to ensure unauthorized contacts
 * and group chats can NEVER trigger accidental replies.
 */
export function evaluateWhatsAppPolicy(params: {
  remoteJid: string;
  fromMe: boolean;
  selfPhoneE164: string | null;
  policyMode: WhatsAppPolicyMode;
  contacts: WhatsAppContact[];
  messageKind: 'text' | 'voice';
}): PolicyDecision {
  const jid = params.remoteJid || '';
  if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@broadcast')) {
    return { allowed: false, tier: 'off', reason: 'Group/broadcast chats are never auto-replied' };
  }

  const remotePhone = jidToPhoneE164(jid);
  const selfPhone = params.selfPhoneE164 ? normalizePhoneE164(params.selfPhoneE164) : '';
  const isSelfChat = Boolean(selfPhone && remotePhone && remotePhone === selfPhone);

  if (isSelfChat) {
    return { allowed: true, tier: 'self', reason: 'Owner self-chat' };
  }

  // Never auto-reply to messages you manually sent to OTHER people
  if (params.fromMe) {
    return { allowed: false, tier: 'off', reason: 'Outgoing message to another contact' };
  }

  if (params.policyMode === 'self_only') {
    return { allowed: false, tier: 'off', reason: 'Policy is Owner Self-Chat Only' };
  }

  const contact = params.contacts.find((c) => normalizePhoneE164(c.phoneE164) === remotePhone);
  if (!contact || contact.tier === 'off') {
    return { allowed: false, tier: 'off', reason: 'Contact not whitelisted' };
  }

  if (contact.tier === 'transcribe' && params.messageKind !== 'voice') {
    return { allowed: false, tier: 'transcribe', reason: 'Contact set to Transcribe-Only (voice notes only)' };
  }

  return { allowed: true, tier: contact.tier, reason: `Whitelisted (${contact.tier})` };
}

export class WhatsAppBridgeService {
  private authDir: string;
  private sock: WASocket | null = null;
  private status: WhatsAppStatus = {
    state: 'disconnected',
    qrDataUrl: null,
    selfPhoneE164: null,
    selfName: null,
    error: null,
  };
  private sentMessageIds = new Set<string>();
  private manualDisconnect = false;

  private store: LimeStore;
  private whisper: WhisperService;
  private ollama: OllamaService;
  private artifacts: ArtifactsService;
  private getSettings: () => LimeSettings;
  private onStatusChange: (status: WhatsAppStatus) => void;
  private onLogAdded: (entry: WhatsAppLogEntry) => void;

  constructor(deps: {
    authDir: string;
    store: LimeStore;
    whisper: WhisperService;
    ollama: OllamaService;
    artifacts: ArtifactsService;
    getSettings: () => LimeSettings;
    onStatusChange: (status: WhatsAppStatus) => void;
    onLogAdded: (entry: WhatsAppLogEntry) => void;
  }) {
    this.authDir = deps.authDir;
    this.store = deps.store;
    this.whisper = deps.whisper;
    this.ollama = deps.ollama;
    this.artifacts = deps.artifacts;
    this.getSettings = deps.getSettings;
    this.onStatusChange = deps.onStatusChange;
    this.onLogAdded = deps.onLogAdded;
  }

  getStatus(): WhatsAppStatus {
    return { ...this.status };
  }

  hasSavedSession(): boolean {
    return fs.existsSync(path.join(this.authDir, 'creds.json'));
  }

  private setStatus(patch: Partial<WhatsAppStatus>): void {
    this.status = { ...this.status, ...patch };
    this.onStatusChange(this.getStatus());
  }

  async connect(): Promise<WhatsAppStatus> {
    if (this.sock && (this.status.state === 'connected' || this.status.state === 'connecting' || this.status.state === 'qr')) {
      return this.getStatus();
    }
    this.manualDisconnect = false;
    fs.mkdirSync(this.authDir, { recursive: true });
    this.setStatus({ state: 'connecting', qrDataUrl: null, error: null });

    try {
      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
      let version: [number, number, number] | undefined;
      try {
        const latest = await fetchLatestBaileysVersion();
        version = latest.version;
      } catch {
        version = undefined;
      }

      const logger = pino({ level: 'silent' });
      const sock = makeWASocket({
        auth: state,
        ...(version ? { version } : {}),
        logger,
        printQRInTerminal: false,
        browser: ['Lime Local AI', 'Desktop', '1.0.0'],
        syncFullHistory: false,
      });
      this.sock = sock;

      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;
        if (qr) {
          try {
            const qrDataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 2 });
            this.setStatus({ state: 'qr', qrDataUrl, error: null });
          } catch (err) {
            this.setStatus({ state: 'error', error: String(err) });
          }
        }

        if (connection === 'open') {
          const selfPhone = jidToPhoneE164(sock.user?.id);
          this.setStatus({
            state: 'connected',
            qrDataUrl: null,
            selfPhoneE164: selfPhone || null,
            selfName: sock.user?.name ?? null,
            error: null,
          });
        } else if (connection === 'close') {
          const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output
            ?.statusCode;
          const loggedOut = statusCode === DisconnectReason.loggedOut;
          this.sock = null;

          if (this.manualDisconnect || loggedOut) {
            this.setStatus({
              state: 'disconnected',
              qrDataUrl: null,
              error: loggedOut ? 'Logged out from WhatsApp on phone. Scan QR to reconnect.' : null,
            });
          } else {
            this.setStatus({ state: 'connecting', qrDataUrl: null });
            setTimeout(() => {
              if (!this.manualDisconnect) void this.connect();
            }, 3000);
          }
        }
      });

      sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify' && type !== 'append') return;
        for (const msg of messages) {
          await this.handleIncomingMessage(msg);
        }
      });
    } catch (err) {
      this.setStatus({
        state: 'error',
        qrDataUrl: null,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    return this.getStatus();
  }

  async disconnect(clearAuth = false): Promise<WhatsAppStatus> {
    this.manualDisconnect = true;
    if (this.sock) {
      try {
        if (clearAuth) {
          await this.sock.logout().catch(() => undefined);
        }
        this.sock.end(undefined);
      } catch {
        // ignore
      }
      this.sock = null;
    }
    if (clearAuth && fs.existsSync(this.authDir)) {
      // Rename old auth folder to backup instead of hard delete
      const backup = `${this.authDir}-disconnected-${Date.now()}`;
      try {
        fs.renameSync(this.authDir, backup);
      } catch {
        // ignore
      }
    }
    this.setStatus({
      state: 'disconnected',
      qrDataUrl: null,
      selfPhoneE164: null,
      selfName: null,
      error: null,
    });
    return this.getStatus();
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async handleIncomingMessage(msg: any): Promise<void> {
    const remoteJid: string = msg?.key?.remoteJid ?? '';
    const msgId: string = msg?.key?.id ?? '';
    const fromMe: boolean = Boolean(msg?.key?.fromMe);
    if (!remoteJid || !msg?.message) return;

    // Prevent self-chat echo loops
    if (msgId && this.sentMessageIds.has(msgId)) return;

    const audioMsg = msg.message.audioMessage;
    const textContent: string =
      msg.message.conversation ||
      msg.message.extendedTextMessage?.text ||
      msg.message.imageMessage?.caption ||
      '';

    if (textContent.startsWith('[Lime]')) return;

    const kind: 'text' | 'voice' | null = audioMsg ? 'voice' : textContent.trim() ? 'text' : null;
    if (!kind) return;

    const settings = this.getSettings();
    const contacts = this.store.listWhatsAppContacts();
    const decision = evaluateWhatsAppPolicy({
      remoteJid,
      fromMe,
      selfPhoneE164: this.status.selfPhoneE164,
      policyMode: settings.whatsappPolicyMode,
      contacts,
      messageKind: kind,
    });

    const phone = jidToPhoneE164(remoteJid) || remoteJid;

    if (!decision.allowed) {
      if (!fromMe && !remoteJid.endsWith('@g.us') && remoteJid !== 'status@broadcast') {
        const log = this.store.addWhatsAppLog({
          phoneE164: phone,
          direction: 'inbound',
          kind,
          inputPreview: kind === 'voice' ? '[Voice note]' : textContent.slice(0, 140),
          replyPreview: `Blocked: ${decision.reason}`,
          blocked: true,
        });
        this.onLogAdded(log);
      }
      return;
    }

    try {
      let reply = '';
      let inputPreview = textContent.slice(0, 160);

      if (kind === 'voice') {
        inputPreview = '[Voice note]';
        const buffer = (await downloadMediaMessage(msg, 'buffer', {})) as Buffer;
        const tmpDir = path.join(os.tmpdir(), 'lime-wa-audio');
        fs.mkdirSync(tmpDir, { recursive: true });
        const tmpOgg = path.join(tmpDir, `wa-${Date.now()}.ogg`);
        fs.writeFileSync(tmpOgg, buffer);

        try {
          const wRes = await this.whisper.transcribeFast(tmpOgg);
          const transcript = wRes.text.trim();
          inputPreview = transcript.slice(0, 160) || '[Empty voice note]';

          if (!transcript) {
            reply = '[Lime] Could not detect speech in that voice note.';
          } else if (decision.tier === 'transcribe' || (settings.whatsappAutoTranscribeVoice && !settings.whatsappIncludeTldr)) {
            reply = `[Lime] Transcript (${wRes.language}, ${wRes.durationSec}s):\n\n${transcript}`;
          } else {
            const summary = await this.ollama.answerVoiceQuery({
              transcript: `Provide a crisp 2-4 bullet TL;DR of this voice note (same language or clear English summary if Hebrew):\n\n${transcript}`,
              activeApp: 'WhatsApp',
              windowTitle: `Voice Note (${wRes.language})`,
              selectedText: null,
              screenshotPath: null,
            });
            reply = `[Lime] TL;DR:\n${summary}\n\n--- Transcript (${wRes.language}, ${wRes.durationSec}s) ---\n${transcript}`;
          }

          // Save voice transcript to Artifacts/WhatsApp
          if (transcript) {
            this.artifacts.saveArtifact(
              `whatsapp-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.md`,
              `# WhatsApp Voice Note (${phone})\n\n${reply}\n`,
              'WhatsApp'
            );
          }
        } finally {
          try {
            fs.unlinkSync(tmpOgg);
          } catch {
            // ignore temp cleanup error
          }
        }
      } else {
        const answer = await this.ollama.answerVoiceQuery({
          transcript: textContent.trim(),
          activeApp: 'WhatsApp',
          windowTitle: phone,
          selectedText: null,
          screenshotPath: null,
        });
        reply = `[Lime] ${answer}`;
      }

      if (reply && this.sock) {
        const sent = await this.sock.sendMessage(remoteJid, { text: reply });
        if (sent?.key?.id) {
          this.sentMessageIds.add(sent.key.id);
          if (this.sentMessageIds.size > 200) {
            const first = this.sentMessageIds.values().next().value;
            if (first) this.sentMessageIds.delete(first);
          }
        }
        const log = this.store.addWhatsAppLog({
          phoneE164: phone,
          direction: 'inbound',
          kind,
          inputPreview,
          replyPreview: reply.slice(0, 220),
          blocked: false,
        });
        this.onLogAdded(log);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const log = this.store.addWhatsAppLog({
        phoneE164: phone,
        direction: 'inbound',
        kind,
        inputPreview: kind === 'voice' ? '[Voice note]' : textContent.slice(0, 140),
        replyPreview: `Error: ${errMsg.slice(0, 180)}`,
        blocked: false,
      });
      this.onLogAdded(log);
    }
  }
}
