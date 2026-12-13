import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  BrowserWindow: class {},
  screen: {},
}));

import { LimeStore, normalizePhoneE164 } from '../src/main/db/store';
import { ArtifactsService } from '../src/main/services/artifactsService';
import { exportMarkdownToDocx } from '../src/main/services/docxExporter';
import { shouldSuppressToast } from '../src/main/services/floatingWindow';
import { parseHotkey, shouldLatchOnRelease } from '../src/main/services/hotkeyService';
import { parseMicRegistryOutput } from '../src/main/services/meetingDetector';
import { buildWavHeader, MeetingRecorder } from '../src/main/services/meetingRecorder';
import { evaluateWhatsAppPolicy, jidToPhoneE164 } from '../src/main/services/whatsappService';

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(d);
  return d;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      // ignore on Windows file lock
    }
  }
});

describe('LimeStore (SQLite)', () => {
  it('persists custom settings, dictations, meetings, chats, and WhatsApp contacts', () => {
    const dir = makeTempDir('lime-store-');
    const store = new LimeStore(path.join(dir, 'lime.db'), dir);
    try {
      const defaults = store.getSettings();
      expect(defaults.gpuUnloadMode).toBe('immediate');
      expect(defaults.whatsappPolicyMode).toBe('self_only');
      expect(defaults.askIncludeScreen).toBe(false);
      expect(defaults.dictationLanguage).toBe('en');
      expect(defaults.useGlossaryInDictation).toBe(false);
      expect(defaults.visionModel).toBe('qwen2.5vl:7b');
      expect(defaults.theme).toBe('light');

      const customArtifacts = path.join(dir, 'CustomArtifacts');
      const updated = store.updateSettings({
        artifactsDir: customArtifacts,
        dictateHotkey: 'F13',
        askIncludeScreen: true,
      });
      expect(updated.artifactsDir).toBe(customArtifacts);
      expect(updated.dictateHotkey).toBe('F13');
      expect(updated.askIncludeScreen).toBe(true);

      const dic = store.addDictation({
        mode: 'ask',
        activeApp: 'chrome',
        windowTitle: 'Acme Project Proposal',
        screenshotPath: null,
        transcript: 'Summarize this page',
        response: 'Key summary here.',
        pasted: false,
        durationMs: 2400,
        language: 'en',
      });
      expect(store.listDictations(10)[0].id).toBe(dic.id);

      const mtg = store.createMeeting({ title: 'Acme Planning Call', appName: 'Zoom', wavPath: 'test.wav' });
      const mtg2 = store.updateMeeting(mtg.id, { status: 'done', durationSec: 120, speakerMap: { SPEAKER_00: 'Alex' } });
      expect(mtg2?.status).toBe('done');
      expect(mtg2?.speakerMap.SPEAKER_00).toBe('Alex');

      const conv = store.createConversation('Deal Prep', 'qwen3.8:27b');
      store.addMessage(conv.id, 'user', 'Draft an email');
      store.addMessage(conv.id, 'assistant', 'Hi team...');
      expect(store.getMessages(conv.id)).toHaveLength(2);
      store.deleteConversation(conv.id);
      expect(store.getMessages(conv.id)).toHaveLength(0);

      store.upsertWhatsAppContact('+1 (403) 555-0199', 'Jordan', 'transcribe');
      const contacts = store.listWhatsAppContacts();
      expect(contacts).toHaveLength(1);
      expect(contacts[0].phoneE164).toBe('+14035550199');
    } finally {
      store.close();
    }
  });
});

describe('MeetingRecorder (crash-safe WAV)', () => {
  it('writes valid crash-safe RIFF/data headers during append and computes RMS dB', async () => {
    const dir = makeTempDir('lime-rec-');
    const rec = new MeetingRecorder(dir);
    const wavPath = await rec.start('m1');

    const chunk1 = new Uint8Array(3200); // 100ms at 16kHz 16-bit mono
    const chunk2 = new Uint8Array(3200);
    await rec.append(chunk1, 0.25, 0.1);
    await rec.append(chunk2, 0.25, 0.1);

    // Even BEFORE finalize(), WAV header on disk must already report 6400 data bytes
    const liveBuf = fs.readFileSync(wavPath);
    expect(liveBuf.toString('ascii', 0, 4)).toBe('RIFF');
    expect(liveBuf.readUInt32LE(4)).toBe(36 + 6400);
    expect(liveBuf.readUInt32LE(40)).toBe(6400);

    const fin = await rec.finalize();
    expect(fin?.durationSec).toBeCloseTo(0.2, 1);
    expect(fin?.micRmsDb).toBeLessThan(0);
    expect(fin?.systemRmsDb).toBeLessThan(0);

    const hdr = buildWavHeader(1000);
    expect(hdr.length).toBe(44);
    expect(hdr.readUInt32LE(40)).toBe(1000);
  });
});

describe('MeetingDetector registry parser', () => {
  it('detects active Zoom, WhatsApp, and Chrome calls while ignoring stopped apps and Lime itself', () => {
    const sample = `
HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged\\C:#Users#Demo#AppData#Roaming#Zoom#bin#Zoom.exe
    LastUsedTimeStart    REG_QWORD    0x1db4f1234567890
    LastUsedTimeStop    REG_QWORD    0x0

HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\5319275A.WhatsAppDesktop_cv1g1gvanyjgm
    LastUsedTimeStart    REG_QWORD    0x1db4f1234567890
    LastUsedTimeStop    REG_QWORD    0x0

HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged\\C:#Program Files#obs-studio#bin#64bit#obs64.exe
    LastUsedTimeStart    REG_QWORD    0x1db4f1234567890
    LastUsedTimeStop    REG_QWORD    0x0

HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged\\C:#Users#Demo#AppData#Local#Programs#lime#Lime.exe
    LastUsedTimeStart    REG_QWORD    0x1db4f1234567890
    LastUsedTimeStop    REG_QWORD    0x0

HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged\\C:#Program Files#Google#Chrome#Application#chrome.exe
    LastUsedTimeStart    REG_QWORD    0x1db4f1234567890
    LastUsedTimeStop    REG_QWORD    0x1db4f9999999999
`;
    const parsed = parseMicRegistryOutput(sample);
    const active = parsed.filter((x) => x.isUsingMic);
    expect(active.map((x) => x.displayName)).toEqual(['Zoom', 'WhatsApp']);
    const chrome = parsed.find((x) => x.processName === 'chrome.exe');
    expect(chrome?.isUsingMic).toBe(false);
  });
});

describe('WhatsApp Contact Policy Safety Lock', () => {
  const selfPhone = '+15550001111';
  const contacts = [
    { phoneE164: '+15552223333', displayName: 'Dad', tier: 'transcribe' as const, updatedAt: '' },
    { phoneE164: '+15554445555', displayName: 'Partner', tier: 'assistant' as const, updatedAt: '' },
    { phoneE164: '+15556667777', displayName: 'Blocked', tier: 'off' as const, updatedAt: '' },
  ];

  it('always blocks groups and broadcasts', () => {
    expect(
      evaluateWhatsAppPolicy({
        remoteJid: '12036301234567@g.us',
        fromMe: false,
        selfPhoneE164: selfPhone,
        policyMode: 'whitelist',
        contacts,
        messageKind: 'voice',
      }).allowed
    ).toBe(false);
  });

  it('allows only self-chat in self_only mode and blocks all other contacts', () => {
    expect(
      evaluateWhatsAppPolicy({
        remoteJid: '15550001111:12@s.whatsapp.net',
        fromMe: true,
        selfPhoneE164: selfPhone,
        policyMode: 'self_only',
        contacts,
        messageKind: 'voice',
      }).allowed
    ).toBe(true);

    expect(
      evaluateWhatsAppPolicy({
        remoteJid: '15554445555@s.whatsapp.net',
        fromMe: false,
        selfPhoneE164: selfPhone,
        policyMode: 'self_only',
        contacts,
        messageKind: 'voice',
      }).allowed
    ).toBe(false);
  });

  it('enforces transcribe-only vs assistant vs off in whitelist mode', () => {
    // Dad (transcribe): voice allowed, plain text blocked
    expect(
      evaluateWhatsAppPolicy({
        remoteJid: '15552223333@s.whatsapp.net',
        fromMe: false,
        selfPhoneE164: selfPhone,
        policyMode: 'whitelist',
        contacts,
        messageKind: 'voice',
      }).allowed
    ).toBe(true);

    expect(
      evaluateWhatsAppPolicy({
        remoteJid: '15552223333@s.whatsapp.net',
        fromMe: false,
        selfPhoneE164: selfPhone,
        policyMode: 'whitelist',
        contacts,
        messageKind: 'text',
      }).allowed
    ).toBe(false);

    // Partner (assistant): text allowed, outgoing fromMe to Partner NEVER auto-replied
    expect(
      evaluateWhatsAppPolicy({
        remoteJid: '15554445555@s.whatsapp.net',
        fromMe: false,
        selfPhoneE164: selfPhone,
        policyMode: 'whitelist',
        contacts,
        messageKind: 'text',
      }).allowed
    ).toBe(true);

    expect(
      evaluateWhatsAppPolicy({
        remoteJid: '15554445555@s.whatsapp.net',
        fromMe: true,
        selfPhoneE164: selfPhone,
        policyMode: 'whitelist',
        contacts,
        messageKind: 'text',
      }).allowed
    ).toBe(false);

    // Unknown stranger: blocked
    expect(
      evaluateWhatsAppPolicy({
        remoteJid: '19998887777@s.whatsapp.net',
        fromMe: false,
        selfPhoneE164: selfPhone,
        policyMode: 'whitelist',
        contacts,
        messageKind: 'voice',
      }).allowed
    ).toBe(false);
  });

  it('normalizes WhatsApp JIDs and E.164 numbers accurately', () => {
    expect(jidToPhoneE164('14035551234:5@s.whatsapp.net')).toBe('+14035551234');
    expect(normalizePhoneE164('+1 (403) 555-1234')).toBe('+14035551234');
  });
});

describe('Artifacts, Docx Exporter & Hotkey Parser', () => {
  it('saves, lists, and previews artifacts in user-configured folder', () => {
    const dir = makeTempDir('lime-art-');
    const svc = new ArtifactsService(() => ({ artifactsDir: dir } as never));
    const saved = svc.saveArtifact('summary.md', '# Hello Lime\nLocal test.', 'Chats');
    expect(fs.existsSync(saved.absPath)).toBe(true);
    const list = svc.listArtifacts();
    expect(list).toHaveLength(1);
    expect(list[0].source).toBe('chat');
    const prev = svc.readPreview(saved.absPath);
    expect(prev.kind).toBe('text');
    expect(prev.content).toContain('Hello Lime');
  });

  it('exports Markdown notes into a valid OOXML .docx archive', async () => {
    const dir = makeTempDir('lime-docx-');
    const out = path.join(dir, 'notes.docx');
    await exportMarkdownToDocx('# Meeting Notes\n\n## TL;DR\n- **Decision:** Proceed locally.', out);
    const bytes = fs.readFileSync(out);
    expect(bytes.length).toBeGreaterThan(1000);
    expect(bytes.toString('ascii', 0, 2)).toBe('PK'); // ZIP/OOXML magic header
  });

  it('parses standalone, combo, F13-F24, and raw Key# hotkeys', () => {
    const ralt = parseHotkey('RightAlt');
    expect(ralt.isStandaloneModifier).toBe(true);
    expect(ralt.keycodes).toHaveLength(1);

    const combo = parseHotkey('Ctrl+Shift+Space');
    expect(combo.ctrl).toBe(true);
    expect(combo.shift).toBe(true);
    expect(combo.alt).toBe(false);
    expect(combo.keycodes).toHaveLength(1);

    const f13 = parseHotkey('F13');
    expect(f13.isStandaloneModifier).toBe(false);
    expect(f13.keycodes).toEqual([91]);

    const f16 = parseHotkey('F16');
    expect(f16.keycodes).toEqual([99]);

    const ctrlF14 = parseHotkey('Ctrl+F14');
    expect(ctrlF14.ctrl).toBe(true);
    expect(ctrlF14.keycodes).toEqual([92]);

    const rawKey = parseHotkey('Key#91');
    expect(rawKey.keycodes).toEqual([91]);
  });

  it('latches short tap/macro pulses in hold mode and stops long holds', () => {
    expect(shouldLatchOnRelease('hold', 80)).toBe(true);
    expect(shouldLatchOnRelease('hold', 259)).toBe(true);
    expect(shouldLatchOnRelease('hold', 500)).toBe(false);
    expect(shouldLatchOnRelease('toggle', 80)).toBe(false);
  });

  it('allows forced meeting-stop toast to override meeting_recording pill', () => {
    expect(shouldSuppressToast('meeting_recording', false)).toBe(true);
    expect(shouldSuppressToast('meeting_recording', true)).toBe(false);
    expect(shouldSuppressToast('hidden', false)).toBe(false);
  });
});
