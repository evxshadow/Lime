import fs from 'node:fs';
import path from 'node:path';
import type { AudioHealthReport, LimeSettings, MeetingRecord } from '../../shared/types';
import type { LimeStore } from '../db/store';
import { exportMarkdownToDocx } from './docxExporter';
import type { GpuLeaseManager } from './gpuManager';
import type { OllamaService } from './ollamaService';
import type { WhisperService } from './whisperService';

export function syncMeetingsFromDirectory(
  store: LimeStore,
  meetingsDir: string
): { imported: number; restored: number; archivedOrphans: number; meetings: MeetingRecord[] } {
  const archivedOrphans = store.archiveOrphanedMeetings();
  let imported = 0;
  let restored = 0;

  if (meetingsDir && fs.existsSync(meetingsDir)) {
    const entries = fs.readdirSync(meetingsDir, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const folderPath = path.join(meetingsDir, ent.name);
      let files: string[] = [];
      try {
        files = fs.readdirSync(folderPath);
      } catch {
        continue;
      }
      const notesFile = files.find((f) => /_Notes_and_Summary\.md$/i.test(f)) ?? files.find((f) => /notes.*\.md$/i.test(f));
      const txFile = files.find((f) => /_Full_Transcript\.md$/i.test(f)) ?? files.find((f) => /transcript.*\.md$/i.test(f));
      const docxFile = files.find((f) => /\.docx$/i.test(f));
      const wavFile = files.find((f) => /\.wav$/i.test(f));
      if (!notesFile && !txFile && !wavFile) continue;

      const match = ent.name.match(/^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})_(.+)$/);
      let startedAt: string;
      let title: string;
      if (match) {
        const [, y, mo, d, hh, mm, rest] = match;
        startedAt = new Date(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm)).toISOString();
        title = rest.replace(/_/g, ' ').trim();
      } else {
        const st = fs.statSync(folderPath);
        startedAt = st.mtime.toISOString();
        title = ent.name.replace(/_/g, ' ').trim();
      }

      const notesMdPath = notesFile ? path.join(folderPath, notesFile) : null;
      const transcriptMdPath = txFile ? path.join(folderPath, txFile) : null;
      const docxPath = docxFile ? path.join(folderPath, docxFile) : null;
      const wavPath = wavFile ? path.join(folderPath, wavFile) : path.join(folderPath, 'Recording.wav');

      let durationSec = 0;
      let summaryTldr: string | null = null;
      if (notesMdPath && fs.existsSync(notesMdPath)) {
        try {
          const md = fs.readFileSync(notesMdPath, 'utf8');
          const tldrM = md.match(/##\s*TL;?DR[^\n]*\n([\s\S]*?)(?:\n##\s|$)/i);
          summaryTldr = tldrM ? tldrM[1].trim().slice(0, 600) : md.slice(0, 300);
        } catch {
          // ignore
        }
      }
      if (transcriptMdPath && fs.existsSync(transcriptMdPath)) {
        try {
          const tx = fs.readFileSync(transcriptMdPath, 'utf8');
          const durM = tx.match(/Duration:\*?\*?\s*[^(]*\((\d+(?:\.\d+)?)s\)/i);
          if (durM?.[1]) durationSec = Number(durM[1]);
        } catch {
          // ignore
        }
      }

      const res = store.upsertImportedMeeting({
        title,
        appName: 'Imported',
        startedAt,
        durationSec,
        wavPath,
        folderPath,
        transcriptMdPath,
        notesMdPath,
        docxPath,
        summaryTldr,
      });
      if (res.kind === 'imported') imported += 1;
      else if (res.kind === 'restored') restored += 1;
    }
  }

  return { imported, restored, archivedOrphans, meetings: store.listMeetings(100) };
}

function sanitizeFileSegment(raw: string): string {
  return (
    raw
      .replace(/[<>:"/\\|?*]+/g, '')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 60) || 'Meeting'
  );
}

function formatChronoStamp(date: Date): { folderStamp: string; humanDate: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return {
    folderStamp: `${y}-${m}-${d}_${hh}${mm}`,
    humanDate: `${y}-${m}-${d} ${hh}:${mm}`,
  };
}

function formatDuration(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
}

export class MeetingPipelineService {
  private store: LimeStore;
  private whisper: WhisperService;
  private ollama: OllamaService;
  private gpu: GpuLeaseManager;
  private getSettings: () => LimeSettings;
  private onMeetingUpdated: (meeting: MeetingRecord) => void;
  private onNotify: (title: string, subtitle: string, tone?: 'lime' | 'warn' | 'error') => void;

  constructor(deps: {
    store: LimeStore;
    whisper: WhisperService;
    ollama: OllamaService;
    gpu: GpuLeaseManager;
    getSettings: () => LimeSettings;
    onMeetingUpdated: (meeting: MeetingRecord) => void;
    onNotify: (title: string, subtitle: string, tone?: 'lime' | 'warn' | 'error') => void;
  }) {
    this.store = deps.store;
    this.whisper = deps.whisper;
    this.ollama = deps.ollama;
    this.gpu = deps.gpu;
    this.getSettings = deps.getSettings;
    this.onMeetingUpdated = deps.onMeetingUpdated;
    this.onNotify = deps.onNotify;
  }

  /**
   * Automatically runs when the user stops a meeting:
   * 1. Organizes into <meetingsDir>\YYYY-MM-DD_HHMM_<Topic>\
   * 2. Dual-GPU Whisper large-v3 (GPU 0) + pyannote community-1 (GPU 1) + Audio Health Check
   * 3. Local Ollama notes & summary (clean shareable format)
   * 4. Optional .docx export + Artifacts mirror + 00_MASTER_INDEX.md update
   * 5. Unloads GPU models immediately so VRAM drops back to idle
   */
  async processMeeting(
    meetingId: string,
    channelMetrics?: { micRmsDb?: number; systemRmsDb?: number }
  ): Promise<MeetingRecord | null> {
    const meeting = this.store.getMeeting(meetingId);
    if (!meeting) return null;

    const settings = this.getSettings();
    const emit = (patch: Parameters<LimeStore['updateMeeting']>[1]): MeetingRecord => {
      const updated = this.store.updateMeeting(meetingId, patch)!;
      this.onMeetingUpdated(updated);
      return updated;
    };

    try {
      emit({ status: 'processing', stageMessage: 'Preparing meeting folder...' });

      const startedDate = new Date(meeting.startedAt);
      const { folderStamp, humanDate } = formatChronoStamp(startedDate);
      const slug = sanitizeFileSegment(meeting.title);
      const folderPath = path.join(settings.meetingsDir, `${folderStamp}_${slug}`);
      fs.mkdirSync(folderPath, { recursive: true });

      // Copy raw WAV into chronological folder (non-destructive)
      const archivedWav = path.join(folderPath, `${slug}_Recording.wav`);
      if (fs.existsSync(meeting.wavPath) && path.resolve(meeting.wavPath) !== path.resolve(archivedWav)) {
        fs.copyFileSync(meeting.wavPath, archivedWav);
      }

      const transcriptFileName = `${slug}_Full_Transcript.md`;
      const transcriptMdPath = path.join(folderPath, transcriptFileName);
      const notesMdPath = path.join(folderPath, `${slug}_Notes_and_Summary.md`);

      emit({
        folderPath,
        stageMessage: 'Transcribing on Dual RTX 3080 (Whisper large-v3 + pyannote)...',
      });

      const wRes = await this.whisper.transcribeMeeting({
        audioPath: archivedWav,
        title: meeting.title,
        transcriptOutPath: transcriptMdPath,
      });

      // Merge dual-channel live RMS check with offline Audio Health Check
      const health: AudioHealthReport = {
        ...wRes.audioHealth,
        micRmsDb: channelMetrics?.micRmsDb,
        systemRmsDb: channelMetrics?.systemRmsDb,
      };
      if (
        settings.audioHealthCheckEnabled &&
        typeof channelMetrics?.systemRmsDb === 'number' &&
        channelMetrics.systemRmsDb < -58 &&
        wRes.durationSec >= 30
      ) {
        health.ok = false;
        health.warnings.push(
          `System loopback audio was nearly silent (${channelMetrics.systemRmsDb} dB). Check Windows output routing (e.g., SteelSeries Sonar Gaming vs Chat).`
        );
      }

      if (!health.ok && health.warnings.length > 0) {
        this.onNotify('Audio Health Warning', health.warnings[0], 'warn');
      }

      const transcriptMd = fs.existsSync(transcriptMdPath)
        ? fs.readFileSync(transcriptMdPath, 'utf8')
        : wRes.text;

      emit({
        durationSec: wRes.durationSec,
        transcriptMdPath,
        audioHealth: health,
        stageMessage: `Generating Notes & Summary (${settings.notesModel})...`,
      });

      const { notesMd, tldr, speakerMap, suggestedTitle, modelUsed } = await this.ollama.generateMeetingNotes({
        title: meeting.title,
        dateStr: humanDate,
        durationLabel: formatDuration(wRes.durationSec),
        appName: meeting.appName,
        transcriptMd,
        transcriptFileName,
        speakers: wRes.speakers,
        userNotes: meeting.userNotes,
      });

      const isGenericTitle = /^(Manual|Zoom|Teams|Meet|Discord|WhatsApp|Meeting) Call \(/i.test(meeting.title);
      const finalTitle = isGenericTitle && suggestedTitle ? suggestedTitle : meeting.title;

      fs.writeFileSync(notesMdPath, notesMd, 'utf8');

      let docxPath: string | null = null;
      if (settings.autoExportDocx) {
        emit({ stageMessage: 'Exporting Word (.docx)...' });
        docxPath = path.join(folderPath, `${slug}_Notes.docx`);
        await exportMarkdownToDocx(notesMd, docxPath);
      }

      // Mirror notes into user's configured Artifacts folder so it shows up immediately in Artifacts tab
      if (settings.artifactsDir && path.resolve(settings.artifactsDir) !== path.resolve(folderPath)) {
        try {
          const destDir = path.join(settings.artifactsDir, 'Meetings');
          fs.mkdirSync(destDir, { recursive: true });
          fs.copyFileSync(notesMdPath, path.join(destDir, `${folderStamp}_${slug}_Notes.md`));
          if (docxPath && fs.existsSync(docxPath)) {
            fs.copyFileSync(docxPath, path.join(destDir, `${folderStamp}_${slug}_Notes.docx`));
          }
        } catch {
          // non-fatal mirror failure
        }
      }

      if (settings.updateMasterIndex) {
        this.appendMasterIndex(settings.meetingsDir, {
          folderStamp,
          humanDate,
          title: finalTitle,
          durationLabel: formatDuration(wRes.durationSec),
          folderName: path.basename(folderPath),
          notesFileName: path.basename(notesMdPath),
          transcriptFileName,
        });
      }

      // Guarantee models are completely evicted from VRAM when finished
      emit({ stageMessage: 'Unloading GPU models...' });
      await this.gpu.unloadAllModels();

      const doneRecord = emit({
        title: finalTitle,
        status: 'done',
        stageMessage: null,
        notesMdPath,
        docxPath,
        speakerMap,
        summaryTldr: tldr,
        summaryModel: modelUsed,
        errorMessage: null,
      });

      this.onNotify('Meeting Notes Ready', `${finalTitle} transcribed & GPUs released`, 'lime');
      return doneRecord;
    } catch (err) {
      await this.gpu.unloadAllModels();
      const message = err instanceof Error ? err.message : String(err);
      const failed = emit({
        status: 'error',
        stageMessage: null,
        errorMessage: message,
      });
      this.onNotify('Meeting Processing Failed', message.slice(0, 120), 'error');
      return failed;
    }
  }

  /**
   * Rewrites only the meeting summary/notes using an explicit Ollama model
   * without re-running Whisper/pyannote audio transcription.
   */
  async rewriteSummaryOnly(meetingId: string, model: string): Promise<MeetingRecord | null> {
    const meeting = this.store.getMeeting(meetingId);
    if (!meeting) return null;
    if (!meeting.transcriptMdPath || !fs.existsSync(meeting.transcriptMdPath)) {
      return this.processMeeting(meetingId);
    }

    const settings = this.getSettings();
    const emit = (patch: Parameters<LimeStore['updateMeeting']>[1]): MeetingRecord => {
      const updated = this.store.updateMeeting(meetingId, patch)!;
      this.onMeetingUpdated(updated);
      return updated;
    };

    try {
      emit({ status: 'processing', stageMessage: `Rewriting summary with ${model}...`, errorMessage: null });

      const transcriptMd = fs.readFileSync(meeting.transcriptMdPath, 'utf8');
      const { humanDate } = formatChronoStamp(new Date(meeting.startedAt));
      const speakers = Array.from(
        new Set(
          [...transcriptMd.matchAll(/\*\*(SPEAKER_\d+)\*\*/g)].map((m) => m[1])
        )
      );

      const { notesMd, tldr, speakerMap, modelUsed } = await this.ollama.generateMeetingNotes({
        title: meeting.title,
        dateStr: humanDate,
        durationLabel: formatDuration(meeting.durationSec),
        appName: meeting.appName,
        transcriptMd,
        transcriptFileName: path.basename(meeting.transcriptMdPath),
        speakers,
        userNotes: meeting.userNotes,
        modelOverride: model,
      });

      const notesPath =
        meeting.notesMdPath ||
        path.join(
          meeting.folderPath || path.dirname(meeting.transcriptMdPath),
          `${sanitizeFileSegment(meeting.title)}_Notes_and_Summary.md`
        );
      fs.writeFileSync(notesPath, notesMd, 'utf8');

      let docxPath = meeting.docxPath;
      if (settings.autoExportDocx) {
        docxPath = docxPath || notesPath.replace(/\.md$/i, '.docx');
        await exportMarkdownToDocx(notesMd, docxPath);
      }

      await this.gpu.unloadAllModels();

      const done = emit({
        status: 'done',
        stageMessage: null,
        notesMdPath: notesPath,
        docxPath,
        speakerMap: Object.keys(speakerMap).length > 0 ? speakerMap : meeting.speakerMap,
        summaryTldr: tldr,
        summaryModel: modelUsed,
        errorMessage: null,
      });
      this.onNotify('Summary Rewritten', `Updated using ${model}`, 'lime');
      return done;
    } catch (err) {
      await this.gpu.unloadAllModels();
      const message = err instanceof Error ? err.message : String(err);
      const failed = emit({ status: 'error', stageMessage: null, errorMessage: message });
      this.onNotify('Summary Rewrite Failed', message.slice(0, 120), 'error');
      return failed;
    }
  }

  private appendMasterIndex(
    meetingsDir: string,
    entry: {
      folderStamp: string;
      humanDate: string;
      title: string;
      durationLabel: string;
      folderName: string;
      notesFileName: string;
      transcriptFileName: string;
    }
  ): void {
    try {
      const indexPath = path.join(meetingsDir, '00_MASTER_INDEX.md');
      if (!fs.existsSync(indexPath)) {
        fs.writeFileSync(
          indexPath,
          '# Meetings Master Index\n\n| Date | Meeting | Duration | Notes | Transcript |\n| :--- | :--- | :--- | :--- | :--- |\n',
          'utf8'
        );
      }
      const line = `| ${entry.humanDate} | ${entry.title} | ${entry.durationLabel} | [Notes](./${entry.folderName}/${entry.notesFileName}) | [Transcript](./${entry.folderName}/${entry.transcriptFileName}) |\n`;
      fs.appendFileSync(indexPath, line, 'utf8');
    } catch {
      // non-fatal
    }
  }
}
