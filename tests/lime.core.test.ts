import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  BrowserWindow: class {},
  screen: {},
}));

import { LimeStore, normalizePhoneE164, sanitizeSpeakerName, createDefaultSettings } from '../src/main/db/store';
import {
  buildPersonalizationSystemBlock,
  parseMeetingNotesOutput,
  resolveWritingStyleCategory,
  splitTranscriptIntoChunks,
} from '../src/main/services/ollamaService';
import { resolveRecommendedContextLength } from '../src/shared/contextWindow';
import {
  parseDurationFromMarkdown,
  renameMeetingFolderForTitle,
  stripMarkdownPreview,
  syncMeetingsFromDirectory,
} from '../src/main/services/meetingPipeline';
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

  it('latches short tap/macro pulses in hold mode (<360ms) and stops long holds', () => {
    expect(shouldLatchOnRelease('hold', 80)).toBe(true);
    expect(shouldLatchOnRelease('hold', 350)).toBe(true);
    expect(shouldLatchOnRelease('hold', 500)).toBe(false);
    expect(shouldLatchOnRelease('toggle', 80)).toBe(false);
  });

  it('allows forced meeting-stop toast to override meeting_recording pill', () => {
    expect(shouldSuppressToast('meeting_recording', false)).toBe(true);
    expect(shouldSuppressToast('meeting_recording', true)).toBe(false);
    expect(shouldSuppressToast('hidden', false)).toBe(false);
  });
});

describe('Lime v2 DB Migration, Non-Destructive Cleanup & Stats', () => {
  it('sanitizes speaker names by stripping stray markdown and punctuation', () => {
    expect(sanitizeSpeakerName('** Sam')).toBe('Sam');
    expect(sanitizeSpeakerName(' - **Acme Technologies**: ')).toBe('Acme Technologies');
    expect(sanitizeSpeakerName('***')).toBe('');
  });

  it('migrates legacy DB schemas idempotently, soft-archives orphans without touching disk, and computes stats', () => {
    const dir = makeTempDir('lime-v2-mig-');
    const dbPath = path.join(dir, 'lime.db');
    // Seed an older v1 schema without user_notes, project, archived, summary_model
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { DatabaseSync } = require('node:sqlite');
    const legacyDb = new DatabaseSync(dbPath);
    legacyDb.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
      CREATE TABLE dictations (
        id TEXT PRIMARY KEY, created_at TEXT NOT NULL, mode TEXT NOT NULL,
        active_app TEXT, window_title TEXT, screenshot_path TEXT,
        transcript TEXT NOT NULL, response TEXT, pasted INTEGER NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL DEFAULT 0, language TEXT
      );
      CREATE TABLE meetings (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, app_name TEXT NOT NULL,
        started_at TEXT NOT NULL, ended_at TEXT, duration_sec REAL NOT NULL DEFAULT 0,
        wav_path TEXT NOT NULL, folder_path TEXT, transcript_md_path TEXT,
        notes_md_path TEXT, docx_path TEXT, status TEXT NOT NULL, stage_message TEXT,
        audio_health_json TEXT, speaker_map_json TEXT NOT NULL DEFAULT '{}',
        summary_tldr TEXT, error_message TEXT
      );
    `);

    const realFolder = path.join(dir, '2026-12-17_1131_Real_Call');
    fs.mkdirSync(realFolder, { recursive: true });
    fs.writeFileSync(path.join(realFolder, 'notes.md'), '## TLDR\n- Real call ok', 'utf8');
    const missingFolder = path.join(dir, '2026-12-16_1003_Missing');

    legacyDb
      .prepare(
        `INSERT INTO meetings (id, title, app_name, started_at, duration_sec, wav_path, folder_path, status, speaker_map_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run('m-real', 'Real Call', 'Manual', '2026-12-17T11:31:00Z', 589, 'real.wav', realFolder, 'done', '{"SPEAKER_01":"** Sam"}');
    legacyDb
      .prepare(
        `INSERT INTO meetings (id, title, app_name, started_at, duration_sec, wav_path, folder_path, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run('m-ghost', 'Ghost Call', 'Manual', '2026-12-16T10:03:00Z', 6, 'ghost.wav', missingFolder, 'done');
    legacyDb
      .prepare(
        `INSERT INTO dictations (id, created_at, mode, active_app, transcript, response, pasted, duration_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run('d1', '2026-12-17T10:00:00Z', 'dictate', 'WhatsApp', 'Hello world testing stats count', null, 1, 1200);
    legacyDb.close();

    const store = new LimeStore(dbPath, dir);
    try {
      const archivedOrphans = store.archiveOrphanedMeetings();
      expect(archivedOrphans).toBe(1);

      const visible = store.listMeetings();
      expect(visible.map((m) => m.id)).toEqual(['m-real']);
      expect(visible[0].speakerMap.SPEAKER_01).toBe('Sam');
      expect(visible[0].userNotes).toBe('');
      expect(visible[0].archived).toBe(false);

      // Update live notes and project
      const updated = store.updateMeeting('m-real', { userNotes: 'Follow up Friday', project: 'Acme Project' });
      expect(updated?.userNotes).toBe('Follow up Friday');
      expect(updated?.project).toBe('Acme Project');

      // Soft-archiving MUST NOT delete files on disk
      store.archiveMeeting('m-real');
      expect(store.listMeetings()).toHaveLength(0);
      expect(fs.existsSync(realFolder)).toBe(true);

      // Tracked apps seeding & stats
      store.seedTrackedAppsFromHistory();
      store.recordTrackedApp('Antigravity IDE');
      store.recordTrackedApp('WhatsApp');
      const s = store.getSettings();
      expect(s.trackedApps).toContain('WhatsApp');
      expect(s.trackedApps.filter((x) => x === 'WhatsApp')).toHaveLength(1);
      expect(s.writingStyles.personal.preset).toBe('very_casual');

      const stats = store.getDashboardStats();
      expect(stats.totalWords).toBeGreaterThanOrEqual(5);
      expect(stats.totalTasks).toBeGreaterThanOrEqual(1);

      // Non-destructive dictation clear keeps DB row archived
      const cleared = store.archiveDictations('all');
      expect(cleared).toBe(1);
      expect(store.listDictations()).toHaveLength(0);
      expect(store.listDictations(10, true)).toHaveLength(1);
    } finally {
      store.close();
    }
  });
});

describe('Personalization Prompts, Clean Summary Parsing & Folder Sync', () => {
  it('resolves writing style category and injects only enabled custom instructions', () => {
    const dir = makeTempDir('lime-pers-');
    const settings = createDefaultSettings(dir);
    settings.appStyleMap = { ...settings.appStyleMap, 'antigravity ide': 'work' };
    settings.writingStyles.personal = { preset: 'very_casual' };
    settings.writingStyles.work = { preset: 'formal' };
    settings.customInstructions = [
      { id: '1', text: 'Always be ultra-concise', enabled: true },
      { id: '2', text: 'Ignored disabled rule', enabled: false },
    ];

    expect(resolveWritingStyleCategory(settings, 'WhatsApp')).toBe('personal');
    expect(resolveWritingStyleCategory(settings, 'Antigravity IDE')).toBe('work');
    expect(resolveWritingStyleCategory(settings, 'Notepad')).toBe('other');

    const block = buildPersonalizationSystemBlock(settings, 'WhatsApp');
    expect(block).toContain('very casual');
    expect(block).toContain('Always be ultra-concise');
    expect(block).not.toContain('Ignored disabled rule');
  });

  it('extracts TITLE & SPEAKERS metadata cleanly without leaving HTML comments in visible notes', () => {
    const raw = `<!-- TITLE: Northgate Platform & API Sync -->
## TLDR
- Discussed Q4 cloud migration timeline with Sam.

## Key Discussion Points
### Architecture Strategy
- **Takeaway:** Focus on zero-downtime replication.

<!-- SPEAKERS: SPEAKER_00=Alex; SPEAKER_01=** Sam -->`;
    const parsed = parseMeetingNotesOutput(raw, ['SPEAKER_00', 'SPEAKER_01']);
    expect(parsed.suggestedTitle).toBe('Northgate Platform & API Sync');
    expect(parsed.notesMd).not.toContain('<!--');
    expect(parsed.tldr).toContain('Q4 cloud migration timeline');
    expect(parsed.speakerMap).toEqual({ SPEAKER_00: 'Alex', SPEAKER_01: 'Sam' });
  });

  it('imports and un-archives meeting folders from disk without modifying or deleting files', () => {
    const dir = makeTempDir('lime-sync-');
    const meetingsDir = path.join(dir, 'Meetings');
    const folderA = path.join(meetingsDir, '2026-12-17_1131_Northgate_Site_Call');
    fs.mkdirSync(folderA, { recursive: true });
    const notesPath = path.join(folderA, 'Northgate_Site_Call_Notes_and_Summary.md');
    const txPath = path.join(folderA, 'Northgate_Site_Call_Full_Transcript.md');
    fs.writeFileSync(notesPath, '## TLDR\nReviewed Q4 infrastructure rollout.', 'utf8');
    fs.writeFileSync(txPath, '**SPEAKER_00** [00:00] Hello Sam.', 'utf8');

    const store = new LimeStore(path.join(dir, 'lime.db'), dir);
    try {
      const res1 = syncMeetingsFromDirectory(store, meetingsDir);
      expect(res1.imported).toBe(1);
      expect(store.listMeetings()).toHaveLength(1);
      expect(store.listMeetings()[0].title).toBe('Northgate Site Call');

      // Archive it (Remove from list) -> files remain on disk
      store.archiveMeeting(store.listMeetings()[0].id);
      expect(store.listMeetings()).toHaveLength(0);
      expect(fs.existsSync(notesPath)).toBe(true);

      // Re-sync ("Load from folder") restores it!
      const res2 = syncMeetingsFromDirectory(store, meetingsDir);
      expect(res2.restored).toBe(1);
      expect(store.listMeetings()).toHaveLength(1);
    } finally {
      store.close();
    }
  });
});

describe('Lime v2.1 Polish Guards (Markdown Previews, Duration, Wrapper Skip, Blank Dictations)', () => {
  it('parses human durations and strips raw markdown from previews', () => {
    expect(parseDurationFromMarkdown('- **Duration:** `9 min 36 sec`')).toBe(576);
    expect(parseDurationFromMarkdown('- **Duration:** 09:48 (588.7s)')).toBeCloseTo(588.7, 1);
    expect(stripMarkdownPreview('- **Outcome:** Friendly **pass for now** due to `API`')).toBe(
      'Outcome: Friendly pass for now due to API'
    );
  });

  it('skips wrapper folders like Meetings and imports partner call duration cleanly', () => {
    const dir = makeTempDir('lime-wrap-');
    const meetingsDir = path.join(dir, 'Meetings');
    const wrapperDir = path.join(meetingsDir, 'Meetings');
    const realDir = path.join(meetingsDir, '2026-12-17_1130_Partner_Intro_Call');
    fs.mkdirSync(wrapperDir, { recursive: true });
    fs.mkdirSync(realDir, { recursive: true });
    fs.writeFileSync(path.join(wrapperDir, '2026-12-17_1131_Manual_Call_Notes.md'), '## TL;DR\nMirror copy', 'utf8');
    fs.writeFileSync(
      path.join(realDir, 'Partner_Intro_Call_Notes_and_Summary.md'),
      '- **Duration:** `9 min 36 sec`\n\n## TL;DR (Executive Summary)\n- **Outcome:** Friendly **pass** on API.',
      'utf8'
    );

    const store = new LimeStore(path.join(dir, 'lime.db'), dir);
    try {
      const res = syncMeetingsFromDirectory(store, meetingsDir);
      expect(res.imported).toBe(1);
      const list = store.listMeetings();
      expect(list).toHaveLength(1);
      expect(list[0].title).toBe('Partner Intro Call');
      expect(list[0].durationSec).toBe(576);
      expect(list[0].summaryTldr).toBe('Outcome: Friendly pass on API.');
    } finally {
      store.close();
    }
  });

  it('archives individual dictations and cleans up blank dictation rows safely', () => {
    const dir = makeTempDir('lime-dic-clean-');
    const store = new LimeStore(path.join(dir, 'lime.db'), dir);
    try {
      const keep = store.addDictation({
        mode: 'dictate',
        activeApp: 'brave',
        windowTitle: null,
        screenshotPath: null,
        transcript: 'Keep this message',
        response: null,
        pasted: true,
        durationMs: 1200,
        language: 'en',
      });
      store.addDictation({
        mode: 'dictate',
        activeApp: 'Lime',
        windowTitle: null,
        screenshotPath: null,
        transcript: '   ',
        response: null,
        pasted: false,
        durationMs: 500,
        language: 'en',
      });

      const emptyCleaned = store.archiveEmptyDictations();
      expect(emptyCleaned).toBe(1);
      expect(store.listDictations().map((d) => d.id)).toEqual([keep.id]);

      store.archiveDictation(keep.id);
      expect(store.listDictations()).toHaveLength(0);
    } finally {
      store.close();
    }
  });
});

describe('Lime v2.2 Polish (Duration Fallback & Folder Rename)', () => {
  it('parses approximate decimal durations, Source durations, and bracket timestamp fallbacks', () => {
    expect(parseDurationFromMarkdown('**Duration:** ~43.2 minutes')).toBe(2592);
    expect(parseDurationFromMarkdown('**Duration:** ~12.9 minutes (Parts 1–3 combined)')).toBe(774);
    expect(parseDurationFromMarkdown('- **Source:** `Call_Recording.mp4` (`43.2 min`)')).toBe(2592);
    expect(
      parseDurationFromMarkdown(
        '[00:00 - 00:08] **SPEAKER_00:** Hello\n[43:03 - 43:05] **SPEAKER_00:** bye'
      )
    ).toBe(2585);
  });

  it('renames chronological folder and inner media/transcript files on auto-title generation', () => {
    const meetingsDir = makeTempDir('lime-rename-');
    const oldSlug = 'Manual_Call_(0109_PM)';
    const folderStamp = '2026-12-17_1309';
    const oldFolder = path.join(meetingsDir, `${folderStamp}_${oldSlug}`);
    fs.mkdirSync(oldFolder, { recursive: true });
    const oldWav = path.join(oldFolder, `${oldSlug}_Recording.wav`);
    const oldTx = path.join(oldFolder, `${oldSlug}_Full_Transcript.md`);
    fs.writeFileSync(oldWav, 'RIFF', 'utf8');
    fs.writeFileSync(oldTx, '# Transcript', 'utf8');

    const renamed = renameMeetingFolderForTitle({
      meetingsDir,
      folderStamp,
      currentFolderPath: oldFolder,
      currentSlug: oldSlug,
      newTitle: 'Product Feature Review & WhatsApp Integration',
      wavPath: oldWav,
      transcriptMdPath: oldTx,
    });

    const expectedSlug = 'Product_Feature_Review_&_WhatsApp_Integration';
    expect(renamed.slug).toBe(expectedSlug);
    expect(renamed.folderPath).toBe(path.join(meetingsDir, `${folderStamp}_${expectedSlug}`));
    expect(fs.existsSync(renamed.folderPath)).toBe(true);
    expect(fs.existsSync(oldFolder)).toBe(false);
    expect(renamed.wavPath).toBe(path.join(renamed.folderPath, `${expectedSlug}_Recording.wav`));
    expect(renamed.transcriptMdPath).toBe(path.join(renamed.folderPath, `${expectedSlug}_Full_Transcript.md`));
    expect(renamed.notesMdPath).toBe(path.join(renamed.folderPath, `${expectedSlug}_Notes_and_Summary.md`));
    expect(renamed.transcriptFileName).toBe(`${expectedSlug}_Full_Transcript.md`);
    expect(fs.existsSync(renamed.wavPath)).toBe(true);
    expect(fs.existsSync(renamed.transcriptMdPath)).toBe(true);

    // Safe no-op when target folder already exists (never overwrites)
    const collisionFolder = path.join(meetingsDir, `${folderStamp}_Collision_Title`);
    fs.mkdirSync(collisionFolder, { recursive: true });
    const noop = renameMeetingFolderForTitle({
      meetingsDir,
      folderStamp,
      currentFolderPath: renamed.folderPath,
      currentSlug: renamed.slug,
      newTitle: 'Collision Title',
      wavPath: renamed.wavPath,
      transcriptMdPath: renamed.transcriptMdPath,
    });
    expect(noop.folderPath).toBe(renamed.folderPath);
    expect(noop.slug).toBe(renamed.slug);
    expect(fs.existsSync(collisionFolder)).toBe(true);
  });
});

describe('Lime v2.3 Context Window Sizing & Map-Reduce Chunking', () => {
  it('computes recommended num_ctx per model size and GPU VRAM and clamps manual values', () => {
    // Dual RTX 3080 (20,480 MiB total)
    expect(
      resolveRecommendedContextLength('qwen3.8:27b', 20480, {
        ollamaContextAuto: true,
        ollamaContextLength: 8192,
      })
    ).toBe(16384);
    expect(
      resolveRecommendedContextLength('qwen3-vl:30b-a3b-instruct-q4_K_M', 20480, {
        ollamaContextAuto: true,
        ollamaContextLength: 8192,
      })
    ).toBe(12288);
    expect(
      resolveRecommendedContextLength('qwen2.5:14b', 20480, {
        ollamaContextAuto: true,
        ollamaContextLength: 8192,
      })
    ).toBe(32768);
    expect(
      resolveRecommendedContextLength('qwen3:8b', 20480, {
        ollamaContextAuto: true,
        ollamaContextLength: 8192,
      })
    ).toBe(32768);

    // Single GPU (12 GB)
    expect(
      resolveRecommendedContextLength('qwen2.5:14b', 12288, {
        ollamaContextAuto: true,
        ollamaContextLength: 16384,
      })
    ).toBe(8192);
    expect(
      resolveRecommendedContextLength('qwen3:8b', 12288, {
        ollamaContextAuto: true,
        ollamaContextLength: 16384,
      })
    ).toBe(16384);

    // Manual override clamps to [4096, 131072]
    expect(
      resolveRecommendedContextLength('qwen3.8:27b', 20480, {
        ollamaContextAuto: false,
        ollamaContextLength: 2048,
      })
    ).toBe(4096);
    expect(
      resolveRecommendedContextLength('qwen3.8:27b', 20480, {
        ollamaContextAuto: false,
        ollamaContextLength: 262144,
      })
    ).toBe(131072);
    expect(
      resolveRecommendedContextLength('qwen3.8:27b', 20480, {
        ollamaContextAuto: false,
        ollamaContextLength: 24576,
      })
    ).toBe(24576);
  });

  it('splits oversized transcripts on line boundaries with overlap without dropping lines', () => {
    const lines = Array.from({ length: 120 }, (_, i) => `**SPEAKER_${i % 2 === 0 ? '00' : '01'}** [00:${String(i % 60).padStart(2, '0')}] Line ${i} with concrete architecture notes.`);
    const transcript = lines.join('\n');
    const chunks = splitTranscriptIntoChunks(transcript, 1200, 200);
    expect(chunks.length).toBeGreaterThan(4);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(1200);
    }
    // Every single line from start to end must appear in at least one chunk
    for (const line of lines) {
      expect(chunks.some((c) => c.includes(line))).toBe(true);
    }
    // Short transcript returns single chunk untouched
    expect(splitTranscriptIntoChunks('short text', 1200, 200)).toEqual(['short text']);
  });

  it('persists ollamaContextAuto and ollamaContextLength defaults in LimeStore', () => {
    const dir = makeTempDir('lime-ctx-store-');
    const store = new LimeStore(path.join(dir, 'lime.db'), dir);
    try {
      const defaults = store.getSettings();
      expect(defaults.ollamaContextAuto).toBe(true);
      expect(defaults.ollamaContextLength).toBe(16384);
      const updated = store.updateSettings({ ollamaContextAuto: false, ollamaContextLength: 24576 });
      expect(updated.ollamaContextAuto).toBe(false);
      expect(updated.ollamaContextLength).toBe(24576);
    } finally {
      store.close();
    }
  });
});
