import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AudioHealthReport,
  ChatAttachment,
  ChatConversation,
  ChatMessage,
  DashboardStats,
  DictationRecord,
  LimeSettings,
  MeetingRecord,
  MeetingStatus,
  WhatsAppContact,
  WhatsAppContactTier,
  WhatsAppLogEntry,
} from '../../shared/types';
import { DEFAULT_DEAL_GLOSSARY } from '../../shared/types';

export function sanitizeSpeakerName(raw: string): string {
  return String(raw ?? '')
    .replace(/^[\s*_\-:;"'`•]+/, '')
    .replace(/[\s*_\-:;"'`]+$/, '')
    .replace(/\*\*+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeSpeakerMap(raw: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw || {})) {
    const cleanKey = sanitizeSpeakerName(k) || k;
    const cleanVal = sanitizeSpeakerName(v);
    out[cleanKey] = cleanVal || cleanKey;
  }
  return out;
}

// Node 22+ built-in SQLite (bundled with Electron 35+)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (location: string) => {
    exec(sql: string): void;
    prepare(sql: string): {
      run(...params: unknown[]): { changes: number; lastInsertRowid: number };
      get(...params: unknown[]): Record<string, unknown> | undefined;
      all(...params: unknown[]): Record<string, unknown>[];
    };
    close(): void;
  };
};

export function createDefaultSettings(homeDir: string): LimeSettings {
  const defaultMeetings = path.join(homeDir, 'Documents', 'Lime Meetings');
  const defaultArtifacts = path.join(homeDir, 'Documents', 'Lime Artifacts');

  return {
    artifactsDir: defaultArtifacts,
    meetingsDir: defaultMeetings,
    dictateHotkey: 'RightAlt',
    askHotkey: 'Ctrl+Shift+Space',
    hotkeyMode: 'hold',
    askIncludeScreen: false,
    dictationLanguage: 'en',
    useGlossaryInDictation: false,
    micDeviceId: 'default',
    dictationWhisperModel: 'large-v3-turbo',
    chatModel: 'qwen3.8:27b',
    fastModel: 'qwen3:8b',
    visionModel: 'qwen2.5vl:7b',
    notesModel: 'qwen3.8:27b',
    gpuUnloadMode: 'immediate',
    gpuCooldownSec: 0,
    comfySafetyGuard: true,
    preserveClipboard: true,
    autoPasteDictation: true,
    meetingDetectionEnabled: true,
    autoProcessMeetings: true,
    autoExportDocx: true,
    updateMasterIndex: true,
    audioHealthCheckEnabled: true,
    dealGlossary: DEFAULT_DEAL_GLOSSARY,
    whatsappPolicyMode: 'self_only',
    whatsappAutoTranscribeVoice: true,
    whatsappIncludeTldr: true,
    launchAtStartup: false,
    minimizeToTray: true,
    theme: 'light',
    displayName: '',
    ollamaPath: 'ollama',
    ollamaModelsDir: path.join(homeDir, '.ollama', 'models'),
    ollamaContextAuto: true,
    ollamaContextLength: 16384,
    pythonPath: path.join(homeDir, '.cache', 'lime', 'whisper-venv', 'Scripts', 'python.exe'),
    customInstructions: [],
    writingStyles: {
      personal: { preset: 'very_casual' },
      work: { preset: 'casual' },
      email: { preset: 'casual' },
      other: { preset: 'very_casual' },
    },
    appStyleMap: {
      whatsapp: 'personal',
      telegram: 'personal',
      discord: 'personal',
      slack: 'work',
      teams: 'work',
      'ms-teams': 'work',
      outlook: 'email',
      gmail: 'email',
      thunderbird: 'email',
    },
    trackedApps: [],
    applyWritingStyleToDictation: false,
    meetingProjects: [],
  };
}

export class LimeStore {
  private db: InstanceType<typeof DatabaseSync>;
  private defaults: LimeSettings;

  constructor(dbPath: string, homeDir: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.defaults = createDefaultSettings(homeDir);
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS dictations (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        mode TEXT NOT NULL,
        active_app TEXT,
        window_title TEXT,
        screenshot_path TEXT,
        transcript TEXT NOT NULL,
        response TEXT,
        pasted INTEGER NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        language TEXT
      );

      CREATE TABLE IF NOT EXISTS meetings (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        app_name TEXT NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT,
        duration_sec REAL NOT NULL DEFAULT 0,
        wav_path TEXT NOT NULL,
        folder_path TEXT,
        transcript_md_path TEXT,
        notes_md_path TEXT,
        docx_path TEXT,
        status TEXT NOT NULL,
        stage_message TEXT,
        audio_health_json TEXT,
        speaker_map_json TEXT NOT NULL DEFAULT '{}',
        summary_tldr TEXT,
        error_message TEXT
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        model TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        attachments_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS whatsapp_contacts (
        phone_e164 TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        tier TEXT NOT NULL DEFAULT 'transcribe',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS whatsapp_logs (
        id TEXT PRIMARY KEY,
        phone_e164 TEXT NOT NULL,
        direction TEXT NOT NULL,
        kind TEXT NOT NULL,
        input_preview TEXT NOT NULL,
        reply_preview TEXT NOT NULL,
        blocked INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_meetings_started ON meetings(started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_dictations_created ON dictations(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_wa_logs_created ON whatsapp_logs(created_at DESC);
    `);

    // Idempotent column migrations for existing live lime.db databases
    this.ensureColumn('meetings', 'user_notes', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('meetings', 'project', 'TEXT');
    this.ensureColumn('meetings', 'archived', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('meetings', 'summary_model', 'TEXT');
    this.ensureColumn('dictations', 'archived', 'INTEGER NOT NULL DEFAULT 0');
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: string }>;
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  // ---- Settings ----
  getSettings(): LimeSettings {
    const rows = this.db.prepare('SELECT key, value_json FROM settings').all();
    const overrides: Partial<LimeSettings> = {};
    for (const row of rows) {
      const k = String(row.key) as keyof LimeSettings;
      try {
        (overrides as Record<string, unknown>)[k] = JSON.parse(String(row.value_json));
      } catch {
        // ignore malformed setting
      }
    }
    return { ...this.defaults, ...overrides };
  }

  updateSettings(patch: Partial<LimeSettings>): LimeSettings {
    const stmt = this.db.prepare(
      'INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json'
    );
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) {
        stmt.run(k, JSON.stringify(v));
      }
    }
    return this.getSettings();
  }

  // ---- Dictations ----
  addDictation(input: Omit<DictationRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string }): DictationRecord {
    const rec: DictationRecord = {
      id: input.id ?? crypto.randomUUID(),
      createdAt: input.createdAt ?? new Date().toISOString(),
      mode: input.mode,
      activeApp: input.activeApp,
      windowTitle: input.windowTitle,
      screenshotPath: input.screenshotPath,
      transcript: input.transcript,
      response: input.response,
      pasted: input.pasted,
      durationMs: input.durationMs,
      language: input.language,
    };
    this.db
      .prepare(
        `INSERT INTO dictations
         (id, created_at, mode, active_app, window_title, screenshot_path, transcript, response, pasted, duration_ms, language)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.createdAt,
        rec.mode,
        rec.activeApp,
        rec.windowTitle,
        rec.screenshotPath,
        rec.transcript,
        rec.response,
        rec.pasted ? 1 : 0,
        rec.durationMs,
        rec.language
      );
    return rec;
  }

  listDictations(limit = 60, includeArchived = false): DictationRecord[] {
    const sql = includeArchived
      ? 'SELECT * FROM dictations ORDER BY created_at DESC LIMIT ?'
      : 'SELECT * FROM dictations WHERE COALESCE(archived, 0) = 0 ORDER BY created_at DESC LIMIT ?';
    const rows = this.db.prepare(sql).all(limit);
    return rows.map((r) => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      mode: r.mode === 'ask' ? 'ask' : 'dictate',
      activeApp: r.active_app ? String(r.active_app) : null,
      windowTitle: r.window_title ? String(r.window_title) : null,
      screenshotPath: r.screenshot_path ? String(r.screenshot_path) : null,
      transcript: String(r.transcript),
      response: r.response ? String(r.response) : null,
      pasted: Number(r.pasted) === 1,
      durationMs: Number(r.duration_ms ?? 0),
      language: r.language ? String(r.language) : null,
      archived: Number(r.archived ?? 0) === 1,
    }));
  }

  archiveDictations(scope: 'all' | 'dictate' | 'ask' = 'all'): number {
    if (scope === 'all') {
      return this.db.prepare('UPDATE dictations SET archived = 1 WHERE COALESCE(archived, 0) = 0').run().changes;
    }
    return this.db
      .prepare('UPDATE dictations SET archived = 1 WHERE COALESCE(archived, 0) = 0 AND mode = ?')
      .run(scope).changes;
  }

  archiveDictation(id: string): void {
    this.db.prepare('UPDATE dictations SET archived = 1 WHERE id = ?').run(id);
  }

  archiveEmptyDictations(): number {
    return this.db
      .prepare(
        "UPDATE dictations SET archived = 1 WHERE COALESCE(archived, 0) = 0 AND TRIM(COALESCE(transcript, '')) = '' AND TRIM(COALESCE(response, '')) = ''"
      )
      .run().changes;
  }

  recordTrackedApp(appName: string | null | undefined): void {
    const clean = (appName ?? '').trim();
    if (!clean || /^lime$/i.test(clean) || /^unknown$/i.test(clean)) return;
    const settings = this.getSettings();
    const exists = settings.trackedApps.some((a) => a.toLowerCase() === clean.toLowerCase());
    if (!exists) {
      this.updateSettings({ trackedApps: [...settings.trackedApps, clean] });
    }
  }

  seedTrackedAppsFromHistory(): void {
    const rows = this.db
      .prepare("SELECT DISTINCT active_app FROM dictations WHERE active_app IS NOT NULL AND TRIM(active_app) != ''")
      .all();
    const settings = this.getSettings();
    const existing = new Set(settings.trackedApps.map((a) => a.toLowerCase()));
    const next = [...settings.trackedApps];
    let changed = false;
    for (const r of rows) {
      const clean = String(r.active_app).trim();
      if (!clean || /^lime$/i.test(clean) || /^unknown$/i.test(clean)) continue;
      if (!existing.has(clean.toLowerCase())) {
        existing.add(clean.toLowerCase());
        next.push(clean);
        changed = true;
      }
    }
    if (changed) {
      this.updateSettings({ trackedApps: next });
    }
  }

  getDashboardStats(): DashboardStats {
    const dicRows = this.db.prepare('SELECT transcript, response FROM dictations').all();
    let totalWords = 0;
    for (const r of dicRows) {
      const text = `${String(r.transcript ?? '')} ${String(r.response ?? '')}`.trim();
      if (text) totalWords += text.split(/\s+/).filter(Boolean).length;
    }
    const mtgRow = this.db
      .prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(duration_sec), 0) AS total_sec FROM meetings WHERE status = 'done'")
      .get() as { cnt?: number; total_sec?: number } | undefined;
    const completedMeetings = Number(mtgRow?.cnt ?? 0);
    const totalTasks = dicRows.length + completedMeetings;
    // Average voice-to-text ~140 WPM vs typing ~35 WPM plus automated meeting note summaries (~60% time saved)
    const typingMins = totalWords / 35;
    const speakingMins = totalWords / 140;
    const meetingMinsSaved = (Number(mtgRow?.total_sec ?? 0) / 60) * 0.6;
    const timeSavedMins = Math.max(0, Math.round(typingMins - speakingMins + meetingMinsSaved));
    const productivityMultiplier = totalTasks > 0 ? Number(Math.min(4.5, 1.4 + totalWords / 1500).toFixed(1)) : 1.0;
    return { totalWords, totalTasks, timeSavedMins, productivityMultiplier };
  }

  // ---- Meetings ----
  createMeeting(input: {
    id?: string;
    title: string;
    appName: string;
    wavPath: string;
    startedAt?: string;
  }): MeetingRecord {
    const rec: MeetingRecord = {
      id: input.id ?? crypto.randomUUID(),
      title: input.title,
      appName: input.appName,
      startedAt: input.startedAt ?? new Date().toISOString(),
      endedAt: null,
      durationSec: 0,
      wavPath: input.wavPath,
      folderPath: null,
      transcriptMdPath: null,
      notesMdPath: null,
      docxPath: null,
      status: 'recording',
      stageMessage: 'Recording audio...',
      audioHealth: null,
      speakerMap: {},
      summaryTldr: null,
      errorMessage: null,
      userNotes: '',
      project: null,
      archived: false,
      summaryModel: null,
    };
    this.db
      .prepare(
        `INSERT INTO meetings
         (id, title, app_name, started_at, ended_at, duration_sec, wav_path, folder_path, transcript_md_path, notes_md_path, docx_path, status, stage_message, audio_health_json, speaker_map_json, summary_tldr, error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.title,
        rec.appName,
        rec.startedAt,
        rec.endedAt,
        rec.durationSec,
        rec.wavPath,
        rec.folderPath,
        rec.transcriptMdPath,
        rec.notesMdPath,
        rec.docxPath,
        rec.status,
        rec.stageMessage,
        null,
        '{}',
        null,
        null
      );
    return rec;
  }

  updateMeeting(
    id: string,
    patch: Partial<{
      title: string;
      endedAt: string | null;
      durationSec: number;
      wavPath: string;
      folderPath: string | null;
      transcriptMdPath: string | null;
      notesMdPath: string | null;
      docxPath: string | null;
      status: MeetingStatus;
      stageMessage: string | null;
      audioHealth?: AudioHealthReport | null;
      speakerMap?: Record<string, string>;
      summaryTldr?: string | null;
      errorMessage?: string | null;
      userNotes?: string;
      project?: string | null;
      archived?: boolean;
      summaryModel?: string | null;
    }>
  ): MeetingRecord | null {
    const sets: string[] = [];
    const vals: unknown[] = [];
    const add = (col: string, v: unknown) => {
      sets.push(`${col} = ?`);
      vals.push(v);
    };
    if (patch.title !== undefined) add('title', patch.title);
    if (patch.endedAt !== undefined) add('ended_at', patch.endedAt);
    if (patch.durationSec !== undefined) add('duration_sec', patch.durationSec);
    if (patch.wavPath !== undefined) add('wav_path', patch.wavPath);
    if (patch.folderPath !== undefined) add('folder_path', patch.folderPath);
    if (patch.transcriptMdPath !== undefined) add('transcript_md_path', patch.transcriptMdPath);
    if (patch.notesMdPath !== undefined) add('notes_md_path', patch.notesMdPath);
    if (patch.docxPath !== undefined) add('docx_path', patch.docxPath);
    if (patch.status !== undefined) add('status', patch.status);
    if (patch.stageMessage !== undefined) add('stage_message', patch.stageMessage);
    if (patch.audioHealth !== undefined)
      add('audio_health_json', patch.audioHealth ? JSON.stringify(patch.audioHealth) : null);
    if (patch.speakerMap !== undefined)
      add('speaker_map_json', JSON.stringify(sanitizeSpeakerMap(patch.speakerMap)));
    if (patch.summaryTldr !== undefined) add('summary_tldr', patch.summaryTldr);
    if (patch.errorMessage !== undefined) add('error_message', patch.errorMessage);
    if (patch.userNotes !== undefined) add('user_notes', patch.userNotes);
    if (patch.project !== undefined) add('project', patch.project);
    if (patch.archived !== undefined) add('archived', patch.archived ? 1 : 0);
    if (patch.summaryModel !== undefined) add('summary_model', patch.summaryModel);
    if (sets.length > 0) {
      vals.push(id);
      this.db.prepare(`UPDATE meetings SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
    }
    return this.getMeeting(id);
  }

  getMeeting(id: string): MeetingRecord | null {
    const r = this.db.prepare('SELECT * FROM meetings WHERE id = ?').get(id);
    return r ? this.mapMeeting(r) : null;
  }

  listMeetings(limit = 100, includeArchived = false): MeetingRecord[] {
    const sql = includeArchived
      ? 'SELECT * FROM meetings ORDER BY started_at DESC LIMIT ?'
      : 'SELECT * FROM meetings WHERE COALESCE(archived, 0) = 0 ORDER BY started_at DESC LIMIT ?';
    const rows = this.db.prepare(sql).all(limit);
    return rows.map((r) => this.mapMeeting(r));
  }

  archiveMeeting(id: string): void {
    this.db.prepare('UPDATE meetings SET archived = 1 WHERE id = ?').run(id);
  }

  unarchiveMeeting(id: string): void {
    this.db.prepare('UPDATE meetings SET archived = 0 WHERE id = ?').run(id);
  }

  archiveAllMeetings(): number {
    return this.db.prepare("UPDATE meetings SET archived = 1 WHERE COALESCE(archived, 0) = 0 AND status != 'recording'").run().changes;
  }

  archiveOrphanedMeetings(): number {
    const rows = this.db
      .prepare("SELECT id, folder_path FROM meetings WHERE COALESCE(archived, 0) = 0 AND status IN ('done', 'error') AND folder_path IS NOT NULL")
      .all();
    let count = 0;
    const stmt = this.db.prepare('UPDATE meetings SET archived = 1 WHERE id = ?');
    for (const r of rows) {
      const fp = String(r.folder_path ?? '');
      if (fp && !fs.existsSync(fp)) {
        stmt.run(r.id);
        count += 1;
      }
    }
    return count;
  }

  archiveWrapperMeetings(): number {
    return this.db
      .prepare(
        "UPDATE meetings SET archived = 1 WHERE COALESCE(archived, 0) = 0 AND LOWER(TRIM(title)) IN ('meetings', 'chats', 'whatsapp') AND duration_sec <= 0"
      )
      .run().changes;
  }

  upsertImportedMeeting(input: {
    title: string;
    appName: string;
    startedAt: string;
    durationSec: number;
    wavPath: string;
    folderPath: string;
    transcriptMdPath: string | null;
    notesMdPath: string | null;
    docxPath: string | null;
    summaryTldr: string | null;
  }): { record: MeetingRecord; kind: 'imported' | 'restored' | 'existing' } {
    const targetLower = path.resolve(input.folderPath).toLowerCase();
    const all = this.listMeetings(1000, true);
    const match = all.find((m) => m.folderPath && path.resolve(m.folderPath).toLowerCase() === targetLower);
    if (match) {
      const wasArchived = match.archived;
      const updated = this.updateMeeting(match.id, {
        archived: false,
        durationSec: match.durationSec > 0 ? match.durationSec : input.durationSec,
        transcriptMdPath: input.transcriptMdPath ?? match.transcriptMdPath,
        notesMdPath: input.notesMdPath ?? match.notesMdPath,
        docxPath: input.docxPath ?? match.docxPath,
        summaryTldr: input.summaryTldr ?? match.summaryTldr,
      })!;
      return { record: updated, kind: wasArchived ? 'restored' : 'existing' };
    }

    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO meetings
         (id, title, app_name, started_at, ended_at, duration_sec, wav_path, folder_path, transcript_md_path, notes_md_path, docx_path, status, stage_message, audio_health_json, speaker_map_json, summary_tldr, error_message, user_notes, project, archived, summary_model)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'done', NULL, NULL, '{}', ?, NULL, '', NULL, 0, NULL)`
      )
      .run(
        id,
        input.title,
        input.appName,
        input.startedAt,
        input.startedAt,
        input.durationSec,
        input.wavPath,
        input.folderPath,
        input.transcriptMdPath,
        input.notesMdPath,
        input.docxPath,
        input.summaryTldr
      );
    return { record: this.getMeeting(id)!, kind: 'imported' };
  }

  private mapMeeting(r: Record<string, unknown>): MeetingRecord {
    let audioHealth: AudioHealthReport | null = null;
    if (r.audio_health_json) {
      try {
        audioHealth = JSON.parse(String(r.audio_health_json));
      } catch {
        audioHealth = null;
      }
    }
    let speakerMap: Record<string, string> = {};
    if (r.speaker_map_json) {
      try {
        speakerMap = sanitizeSpeakerMap(JSON.parse(String(r.speaker_map_json)));
      } catch {
        speakerMap = {};
      }
    }
    return {
      id: String(r.id),
      title: String(r.title),
      appName: String(r.app_name),
      startedAt: String(r.started_at),
      endedAt: r.ended_at ? String(r.ended_at) : null,
      durationSec: Number(r.duration_sec ?? 0),
      wavPath: String(r.wav_path),
      folderPath: r.folder_path ? String(r.folder_path) : null,
      transcriptMdPath: r.transcript_md_path ? String(r.transcript_md_path) : null,
      notesMdPath: r.notes_md_path ? String(r.notes_md_path) : null,
      docxPath: r.docx_path ? String(r.docx_path) : null,
      status: String(r.status) as MeetingStatus,
      stageMessage: r.stage_message ? String(r.stage_message) : null,
      audioHealth,
      speakerMap,
      summaryTldr: r.summary_tldr ? String(r.summary_tldr) : null,
      errorMessage: r.error_message ? String(r.error_message) : null,
      userNotes: r.user_notes ? String(r.user_notes) : '',
      project: r.project ? String(r.project) : null,
      archived: Number(r.archived ?? 0) === 1,
      summaryModel: r.summary_model ? String(r.summary_model) : null,
    };
  }

  // ---- Conversations & Messages ----
  createConversation(title: string, model: string): ChatConversation {
    const now = new Date().toISOString();
    const conv: ChatConversation = {
      id: crypto.randomUUID(),
      title: title.trim() || 'New Chat',
      model,
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
    };
    this.db
      .prepare('INSERT INTO conversations (id, title, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(conv.id, conv.title, conv.model, conv.createdAt, conv.updatedAt);
    return conv;
  }

  listConversations(): ChatConversation[] {
    const rows = this.db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c ORDER BY c.updated_at DESC`
      )
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      model: String(r.model),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      messageCount: Number(r.message_count ?? 0),
    }));
  }

  renameConversation(id: string, title: string): void {
    this.db
      .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?')
      .run(title.trim() || 'Untitled Chat', new Date().toISOString(), id);
  }

  updateConversationModel(id: string, model: string): void {
    this.db
      .prepare('UPDATE conversations SET model = ?, updated_at = ? WHERE id = ?')
      .run(model, new Date().toISOString(), id);
  }

  deleteConversation(id: string): void {
    this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
  }

  addMessage(
    conversationId: string,
    role: 'user' | 'assistant' | 'system',
    content: string,
    attachments: ChatAttachment[] = []
  ): ChatMessage {
    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      conversationId,
      role,
      content,
      attachments,
      createdAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        'INSERT INTO messages (id, conversation_id, role, content, attachments_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(msg.id, msg.conversationId, msg.role, msg.content, JSON.stringify(attachments), msg.createdAt);
    this.db
      .prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
      .run(msg.createdAt, conversationId);
    return msg;
  }

  getMessages(conversationId: string): ChatMessage[] {
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
      .all(conversationId);
    return rows.map((r) => {
      let attachments: ChatAttachment[] = [];
      try {
        attachments = JSON.parse(String(r.attachments_json ?? '[]'));
      } catch {
        attachments = [];
      }
      return {
        id: String(r.id),
        conversationId: String(r.conversation_id),
        role: String(r.role) as 'user' | 'assistant' | 'system',
        content: String(r.content),
        attachments,
        createdAt: String(r.created_at),
      };
    });
  }

  // ---- WhatsApp Contacts & Logs ----
  listWhatsAppContacts(): WhatsAppContact[] {
    const rows = this.db
      .prepare('SELECT * FROM whatsapp_contacts ORDER BY updated_at DESC')
      .all();
    return rows.map((r) => ({
      phoneE164: String(r.phone_e164),
      displayName: String(r.display_name),
      tier: String(r.tier) as WhatsAppContactTier,
      updatedAt: String(r.updated_at),
    }));
  }

  upsertWhatsAppContact(phoneE164: string, displayName: string, tier: WhatsAppContactTier): WhatsAppContact {
    const normalized = normalizePhoneE164(phoneE164);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO whatsapp_contacts (phone_e164, display_name, tier, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(phone_e164) DO UPDATE SET display_name = excluded.display_name, tier = excluded.tier, updated_at = excluded.updated_at`
      )
      .run(normalized, displayName.trim() || normalized, tier, now);
    return { phoneE164: normalized, displayName: displayName.trim() || normalized, tier, updatedAt: now };
  }

  removeWhatsAppContact(phoneE164: string): void {
    this.db.prepare('DELETE FROM whatsapp_contacts WHERE phone_e164 = ?').run(normalizePhoneE164(phoneE164));
  }

  addWhatsAppLog(entry: Omit<WhatsAppLogEntry, 'id' | 'createdAt'>): WhatsAppLogEntry {
    const full: WhatsAppLogEntry = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...entry,
    };
    this.db
      .prepare(
        `INSERT INTO whatsapp_logs
         (id, phone_e164, direction, kind, input_preview, reply_preview, blocked, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        full.id,
        full.phoneE164,
        full.direction,
        full.kind,
        full.inputPreview,
        full.replyPreview,
        full.blocked ? 1 : 0,
        full.createdAt
      );
    return full;
  }

  listWhatsAppLogs(limit = 80): WhatsAppLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM whatsapp_logs ORDER BY created_at DESC LIMIT ?')
      .all(limit);
    return rows.map((r) => ({
      id: String(r.id),
      phoneE164: String(r.phone_e164),
      direction: r.direction === 'outbound' ? 'outbound' : 'inbound',
      kind: r.kind === 'voice' ? 'voice' : 'text',
      inputPreview: String(r.input_preview),
      replyPreview: String(r.reply_preview),
      blocked: Number(r.blocked) === 1,
      createdAt: String(r.created_at),
    }));
  }
}

export function normalizePhoneE164(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  return '+' + digits;
}
