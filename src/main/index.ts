import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  session,
  shell,
  Tray,
} from 'electron';
import type { ChatAttachment, LimeSettings, MeetingRecord } from '../shared/types';
import { LimeStore, sanitizeSpeakerName } from './db/store';
import { ArtifactsService } from './services/artifactsService';
import { ContextCaptureService } from './services/contextCapture';
import { exportMarkdownToDocx } from './services/docxExporter';
import { FloatingWidgetController, resolveIconPath } from './services/floatingWindow';
import { GpuLeaseManager } from './services/gpuManager';
import { HotkeyService } from './services/hotkeyService';
import { MeetingDetectorService } from './services/meetingDetector';
import { MeetingPipelineService, syncMeetingsFromDirectory } from './services/meetingPipeline';
import { buildWavHeader, MeetingRecorder } from './services/meetingRecorder';
import { OllamaService } from './services/ollamaService';
import { PasteService } from './services/pasteService';
import { WhatsAppBridgeService } from './services/whatsappService';
import { resolveWorkerPath, WhisperService } from './services/whisperService';

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

let store: LimeStore;
let gpu: GpuLeaseManager;
let whisper: WhisperService;
let ollama: OllamaService;
let contextCapture: ContextCaptureService;
let pasteService: PasteService;
let floating: FloatingWidgetController;
let hotkeys: HotkeyService;
let meetingDetector: MeetingDetectorService;
let meetingRecorder: MeetingRecorder;
let meetingPipeline: MeetingPipelineService;
let artifacts: ArtifactsService;
let whatsapp: WhatsAppBridgeService;

const activeCaptureIds = new Map<'dictate' | 'ask', string>();
const chatAborts = new Map<string, AbortController>();
let voiceGeneration = 0;
let meetingElapsedTimer: NodeJS.Timeout | null = null;
let meetingStartedAtMs = 0;
let activeMeetingAppName = 'Meeting';

function sendMain(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function showMainWindow(route?: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  }
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (route) {
    mainWindow.webContents.send('window:navigate', route);
  }
}

function isDarkTheme(theme: LimeSettings['theme']): boolean {
  if (theme === 'dark') return true;
  if (theme === 'system') return nativeTheme.shouldUseDarkColors;
  return false;
}

function applyWindowTheme(win: BrowserWindow, theme: LimeSettings['theme']): void {
  const dark = isDarkTheme(theme);
  const bg = dark ? '#1c1d20' : '#ffffff';
  const symbol = dark ? '#e4e4df' : '#1a1a17';
  win.setBackgroundColor(bg);
  if (typeof win.setTitleBarOverlay === 'function') {
    win.setTitleBarOverlay({ color: bg, symbolColor: symbol, height: 38 });
  }
}

function createMainWindow(): void {
  const iconPath = resolveIconPath(app.getAppPath(), 'lime.png');
  const preloadPath = path.join(__dirname, '../preload/index.js');
  const dark = isDarkTheme(store.getSettings().theme);

  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'Lime',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: dark ? '#1c1d20' : '#ffffff',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: dark ? '#1c1d20' : '#ffffff',
      symbolColor: dark ? '#e4e4df' : '#1a1a17',
      height: 38,
    },
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('close', (ev) => {
    const settings = store.getSettings();
    if (!isQuitting && settings.minimizeToTray) {
      ev.preventDefault();
      mainWindow?.hide();
    }
  });
}

function createTray(): void {
  const iconPath = resolveIconPath(app.getAppPath(), 'lime-tray.png');
  const img = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(img);
  tray.setToolTip('Lime — 100% Local Voice AI');
  tray.on('click', () => showMainWindow());

  const rebuildMenu = () => {
    const menu = Menu.buildFromTemplate([
      { label: 'Open Lime', click: () => showMainWindow() },
      { label: 'Start Meeting Recording', click: () => sendMain('meeting:control', { action: 'start', appName: 'Manual' }) },
      { label: 'Unload GPU Models Now', click: () => void gpu.unloadAllModels() },
      { type: 'separator' },
      { label: 'Settings', click: () => showMainWindow('/settings') },
      {
        label: 'Quit Lime',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray?.setContextMenu(menu);
  };
  rebuildMenu();
}

function startMeetingTimer(_meetingId: string, appName: string): void {
  stopMeetingTimer();
  meetingStartedAtMs = Date.now();
  activeMeetingAppName = appName;
  meetingElapsedTimer = setInterval(() => {
    const elapsedSec = Math.floor((Date.now() - meetingStartedAtMs) / 1000);
    if (floating.getState().mode === 'meeting_recording') {
      floating.updateElapsed(elapsedSec);
    }
  }, 1000);
}

function stopMeetingTimer(): void {
  if (meetingElapsedTimer) {
    clearInterval(meetingElapsedTimer);
    meetingElapsedTimer = null;
  }
}

function registerIpcHandlers(): void {
  // ---- Settings & Dialogs ----
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:update', (_ev, patch: Partial<LimeSettings>) => {
    const updated = store.updateSettings(patch);
    hotkeys.updateConfig(updated);
    meetingDetector.setEnabled(updated.meetingDetectionEnabled);
    if (patch.theme !== undefined && mainWindow && !mainWindow.isDestroyed()) {
      applyWindowTheme(mainWindow, updated.theme);
    }
    if (patch.launchAtStartup !== undefined && app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: updated.launchAtStartup });
    }
    return updated;
  });

  ipcMain.handle('dialog:pickFolder', async (_ev, title?: string, defaultPath?: string) => {
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: title || 'Select Folder',
      defaultPath: defaultPath && fs.existsSync(defaultPath) ? defaultPath : undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });

  ipcMain.handle(
    'dialog:pickFile',
    async (
      _ev,
      title?: string,
      defaultPath?: string,
      filters?: Array<{ name: string; extensions: string[] }>
    ) => {
      const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
        title: title || 'Select File',
        defaultPath: defaultPath && fs.existsSync(defaultPath) ? defaultPath : undefined,
        filters,
        properties: ['openFile'],
      });
      return res.canceled ? null : res.filePaths[0] ?? null;
    }
  );

  ipcMain.handle('dialog:pickFiles', async (_ev, title?: string) => {
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: title || 'Attach Files',
      properties: ['openFile', 'multiSelections'],
    });
    if (res.canceled) return [];
    return res.filePaths.map((abs): ChatAttachment => {
      const ext = path.extname(abs).toLowerCase();
      const isImg = ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext);
      const isTxt = ['.md', '.txt', '.json', '.csv', '.ts', '.tsx', '.js', '.py', '.log', '.html', '.css'].includes(ext);
      return {
        id: crypto.randomUUID(),
        name: path.basename(abs),
        path: abs,
        kind: isImg ? 'image' : isTxt ? 'text' : 'file',
        mimeType: isImg ? `image/${ext.slice(1)}` : 'text/plain',
      };
    });
  });

  ipcMain.handle('shell:openPath', async (_ev, absPath: string) => {
    if (absPath && fs.existsSync(absPath)) {
      await shell.openPath(absPath);
    }
  });
  ipcMain.handle('shell:showInFolder', (_ev, absPath: string) => {
    if (absPath && fs.existsSync(absPath)) {
      shell.showItemInFolder(absPath);
    }
  });

  // ---- GPU & Models ----
  ipcMain.handle('gpu:status', () => gpu.getStatus());
  ipcMain.handle('gpu:listModels', () => gpu.listLocalOllamaModels());
  ipcMain.handle('gpu:unload', () => gpu.unloadAllModels());

  // ---- Voice Dictation & Ask Lime ----
  const cancelActiveVoice = () => {
    voiceGeneration += 1;
    hotkeys.forceReset();
    activeCaptureIds.clear();
    if (floating.getState().mode !== 'meeting_recording') {
      floating.setState({ mode: 'hidden' });
    }
    sendMain('voice:capture-trigger', { action: 'cancel', mode: 'ask', captureId: '' });
  };

  ipcMain.handle('voice:startManual', async (_ev, mode: 'dictate' | 'ask') => {
    const gen = voiceGeneration;
    const settings = store.getSettings();
    const includeScreen = mode === 'ask' && settings.askIncludeScreen;
    const captured = await contextCapture.captureNow({ includeScreenshot: includeScreen });
    if (gen !== voiceGeneration) return captured;
    activeCaptureIds.set(mode, captured.captureId);
    floating.setState({
      mode: mode === 'ask' ? 'listening_ask' : 'listening_dictate',
      title: mode === 'ask' ? 'Ask Lime' : 'Dictating',
      activeApp: captured.snapshot.appName || null,
      includeScreen,
      audioLevel: 0,
    });
    return captured;
  });

  ipcMain.handle('voice:cancel', () => {
    cancelActiveVoice();
  });

  ipcMain.handle('hotkey:record-start', async () => {
    const hotkey = await hotkeys.recordNextKey(10000);
    return hotkey ? { hotkey } : null;
  });

  ipcMain.handle('hotkey:record-cancel', () => {
    hotkeys.cancelRecord();
  });

  ipcMain.handle(
    'voice:submitAudio',
    async (
      _ev,
      payload: {
        captureId: string;
        mode: 'dictate' | 'ask';
        pcm16: ArrayBuffer | Uint8Array;
        sampleRate: number;
        durationMs: number;
      }
    ) => {
      const gen = voiceGeneration;
      const snap = contextCapture.getSnapshot(payload.captureId);
      const pcmBytes =
        payload.pcm16 instanceof Uint8Array
          ? Buffer.from(payload.pcm16.buffer, payload.pcm16.byteOffset, payload.pcm16.byteLength)
          : Buffer.from(payload.pcm16);

      const tmpWav = path.join(os.tmpdir(), 'lime-captures', `voice-${payload.captureId}.wav`);
      fs.mkdirSync(path.dirname(tmpWav), { recursive: true });
      const header = buildWavHeader(pcmBytes.length, payload.sampleRate || 16000, 1);
      fs.writeFileSync(tmpWav, Buffer.concat([header, pcmBytes]));

      floating.setState({
        mode: 'processing',
        title: payload.mode === 'ask' ? 'Thinking locally...' : 'Transcribing on GPU...',
        subtitle: snap?.appName ? `Context: ${snap.appName}` : 'Local Whisper',
      });

      try {
        if (snap?.appName) {
          store.recordTrackedApp(snap.appName);
        }
        const wRes = await whisper.transcribeFast(tmpWav);
        if (gen !== voiceGeneration) {
          return null;
        }
        let transcript = wRes.text.trim();
        const settings = store.getSettings();

        let response: string | null = null;
        let pasted = false;

        if (!transcript) {
          floating.showToast('No speech detected', 'Hold the hotkey while speaking', 'warn', 2800);
          return null;
        } else if (payload.mode === 'dictate') {
          if (settings.applyWritingStyleToDictation) {
            transcript = await ollama.polishDictation(transcript, snap?.appName ?? null);
            if (gen !== voiceGeneration) return null;
          }
          if (settings.autoPasteDictation) {
            pasted = await pasteService.pasteText(transcript);
          } else {
            pasteService.copyText(transcript);
          }
          if (gen === voiceGeneration) {
            floating.showToast(
              pasted ? 'Pasted' : 'Copied to clipboard',
              transcript.slice(0, 90),
              'lime',
              2600
            );
          }
        } else {
          floating.setState({
            mode: 'processing',
            title: 'Running local Vision/LLM...',
            subtitle: transcript.slice(0, 80),
          });
          response = await ollama.answerVoiceQuery({
            transcript,
            activeApp: snap?.appName ?? null,
            windowTitle: snap?.title ?? null,
            selectedText: snap?.selectedText ?? null,
            screenshotPath: snap?.screenshotPath ?? null,
          });
          if (gen !== voiceGeneration) {
            return null;
          }
        }

        const record = store.addDictation({
          mode: payload.mode,
          activeApp: snap?.appName ?? null,
          windowTitle: snap?.title ?? null,
          screenshotPath: snap?.screenshotPath ?? null,
          transcript,
          response,
          pasted,
          durationMs: payload.durationMs,
          language: wRes.language,
        });

        sendMain('voice:dictation-added', record);

        if (payload.mode === 'ask' && response && gen === voiceGeneration) {
          floating.setState({
            mode: 'response',
            title: 'Lime',
            transcriptText: transcript,
            responseText: response,
            activeApp: snap?.appName ?? null,
            dictationId: record.id,
          });
        }

        return record;
      } catch (err) {
        if (gen === voiceGeneration) {
          const msg = err instanceof Error ? err.message : String(err);
          floating.showToast('Voice processing error', msg.slice(0, 110), 'error', 5000);
        }
        throw err;
      } finally {
        try {
          if (fs.existsSync(tmpWav)) fs.unlinkSync(tmpWav);
        } catch {
          // ignore
        }
      }
    }
  );

  ipcMain.handle('voice:listDictations', (_ev, limit = 60) => store.listDictations(limit));
  ipcMain.handle('voice:archiveOne', (_ev, id: string) => store.archiveDictation(id));
  ipcMain.handle('voice:clearDictations', (_ev, scope?: 'all' | 'dictate' | 'ask') =>
    store.archiveDictations(scope ?? 'all')
  );
  ipcMain.handle('stats:dashboard', () => store.getDashboardStats());
  ipcMain.handle('paste:text', (_ev, text: string) => pasteService.pasteText(text));
  ipcMain.handle('paste:copy', (_ev, text: string) => pasteService.copyText(text));

  // ---- Floating Widget ----
  ipcMain.on('widget:audio-level', (_ev, level: number, micLevel?: number, systemLevel?: number) => {
    floating.updateAudioLevel(level, micLevel, systemLevel);
  });

  ipcMain.on('widget:interactive', (_ev, interactive: boolean) => {
    floating.setInteractive(Boolean(interactive));
  });

  ipcMain.on('widget:hit-rect', () => {
    // Handled instantaneously via widget:interactive mouseenter/mouseleave
  });

  const stopMeetingInMain = async (meetingId?: string) => {
    stopMeetingTimer();
    meetingDetector.setRecordingState(false);
    // Clear the Dynamic Island recording pill immediately so it can never get stuck
    floating.setState({ mode: 'hidden' });

    const finalized = await meetingRecorder.finalize();
    const targetId = finalized?.meetingId ?? meetingId;
    if (!targetId) {
      return null;
    }

    const updated = store.updateMeeting(targetId, {
      endedAt: new Date().toISOString(),
      durationSec: finalized?.durationSec ?? 0,
      status: 'processing',
      stageMessage: 'Queued for Dual-GPU transcription...',
    });
    if (updated) sendMain('meeting:updated', updated);

    floating.showToast(
      'Meeting stopped — processing on GPU',
      'Transcribing & writing notes in background',
      'lime',
      3500,
      true
    );

    const settings = store.getSettings();
    if (settings.autoProcessMeetings) {
      void meetingPipeline.processMeeting(targetId, {
        micRmsDb: finalized?.micRmsDb,
        systemRmsDb: finalized?.systemRmsDb,
      });
    }
    return updated;
  };

  ipcMain.handle(
    'widget:action',
    async (
      _ev,
      action: {
        type:
          | 'dismiss'
          | 'copy'
          | 'paste'
          | 'open_chat'
          | 'voice_stop'
          | 'voice_cancel'
          | 'meeting_start'
          | 'meeting_stop'
          | 'meeting_dismiss'
          | 'open_main';
        payload?: string;
      }
    ) => {
      switch (action.type) {
        case 'dismiss':
          floating.setState({ mode: 'hidden' });
          break;
        case 'voice_stop': {
          const curMode = floating.getState().mode === 'listening_ask' ? 'ask' : 'dictate';
          const captureId = activeCaptureIds.get(curMode) ?? '';
          activeCaptureIds.delete(curMode);
          hotkeys.forceReset();
          sendMain('voice:capture-trigger', { action: 'stop', mode: curMode, captureId });
          break;
        }
        case 'voice_cancel':
          cancelActiveVoice();
          break;
        case 'copy':
          if (action.payload) pasteService.copyText(action.payload);
          floating.showToast('Copied to clipboard', undefined, 'lime', 1800);
          break;
        case 'paste':
          floating.setState({ mode: 'hidden' });
          if (action.payload) await pasteService.pasteText(action.payload);
          break;
        case 'open_chat': {
          const settings = store.getSettings();
          const conv = store.createConversation((action.payload ?? 'Voice Query').slice(0, 50), settings.chatModel);
          if (action.payload) {
            store.addMessage(conv.id, 'assistant', action.payload);
          }
          floating.setState({ mode: 'hidden' });
          showMainWindow(`/chat/${conv.id}`);
          break;
        }
        case 'meeting_start':
          sendMain('meeting:control', { action: 'start', appName: action.payload || 'Meeting' });
          break;
        case 'meeting_stop': {
          // Immediately hide pill & tell renderer to flush + stop audio; fallback stops in main if renderer misses
          floating.setState({ mode: 'hidden' });
          sendMain('meeting:control', { action: 'stop' });
          const activeId = meetingRecorder.activeMeetingId ?? undefined;
          setTimeout(() => {
            if (meetingRecorder.isRecording) {
              void stopMeetingInMain(activeId);
            }
          }, 600);
          break;
        }
        case 'meeting_dismiss':
          meetingDetector.dismissCurrent();
          floating.setState({ mode: 'hidden' });
          break;
        case 'open_main':
          showMainWindow(action.payload);
          break;
      }
    }
  );

  // ---- Meetings ----
  ipcMain.handle('meeting:prepareAudio', async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 0, height: 0 },
      });
      if (sources.length === 0) return { success: false, error: 'No screen source available for audio loopback' };
      session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
        try {
          cb({ video: sources[0], audio: 'loopback' });
        } finally {
          session.defaultSession.setDisplayMediaRequestHandler(null);
        }
      });
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('meeting:start', async (_ev, opts?: { title?: string; appName?: string }) => {
    const id = crypto.randomUUID();
    const appName = opts?.appName || 'Meeting';
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const title = opts?.title?.trim() || `${appName} Call (${nowLabel})`;

    const wavPath = await meetingRecorder.start(id);
    const rec = store.createMeeting({ id, title, appName, wavPath });
    meetingDetector.setRecordingState(true);
    floating.setState({
      mode: 'meeting_recording',
      meetingId: id,
      meetingApp: appName,
      title,
      elapsedSec: 0,
      micLevel: 0,
      systemLevel: 0,
    });
    startMeetingTimer(id, appName);
    sendMain('meeting:updated', rec);
    return rec;
  });

  ipcMain.handle('meeting:append', async (_ev, pcm: Uint8Array, micRms?: number, sysRms?: number) => {
    await meetingRecorder.append(pcm, micRms, sysRms);
    return { success: true };
  });

  ipcMain.handle('meeting:stop', async (_ev, meetingId?: string) => {
    return stopMeetingInMain(meetingId);
  });

  ipcMain.handle('meeting:reprocess', async (_ev, meetingId: string) => {
    void meetingPipeline.processMeeting(meetingId);
    return store.getMeeting(meetingId);
  });

  ipcMain.handle('meeting:rewriteSummary', async (_ev, meetingId: string, model: string) => {
    void meetingPipeline.rewriteSummaryOnly(meetingId, model);
    return store.getMeeting(meetingId);
  });

  ipcMain.handle('meeting:cancelProcessing', async (_ev, meetingId: string) => {
    return meetingPipeline.cancelMeetingProcessing(meetingId);
  });

  ipcMain.handle(
    'meeting:updateMeta',
    (_ev, meetingId: string, patch: { title?: string; project?: string | null; userNotes?: string }) => {
      const updated = store.updateMeeting(meetingId, patch);
      if (updated) sendMain('meeting:updated', updated);
      return updated;
    }
  );

  ipcMain.handle('meeting:archive', (_ev, meetingId: string) => {
    store.archiveMeeting(meetingId);
  });

  ipcMain.handle('meeting:clearView', () => {
    return store.archiveAllMeetings();
  });

  ipcMain.handle('meeting:syncFromFolder', () => {
    const settings = store.getSettings();
    return syncMeetingsFromDirectory(store, settings.meetingsDir);
  });

  ipcMain.handle('meeting:list', () => store.listMeetings(100));

  ipcMain.handle('meeting:getContent', (_ev, meetingId: string) => {
    const m = store.getMeeting(meetingId);
    if (!m) return { transcriptMd: '', notesMd: '' };
    const transcriptMd =
      m.transcriptMdPath && fs.existsSync(m.transcriptMdPath) ? fs.readFileSync(m.transcriptMdPath, 'utf8') : '';
    const notesMd = m.notesMdPath && fs.existsSync(m.notesMdPath) ? fs.readFileSync(m.notesMdPath, 'utf8') : '';
    return { transcriptMd, notesMd };
  });

  ipcMain.handle(
    'meeting:updateSpeakers',
    (_ev, meetingId: string, speakerMap: Record<string, string>, title?: string) => {
      const m = store.getMeeting(meetingId);
      if (!m) return null;
      const cleanMap: Record<string, string> = {};
      for (const [k, v] of Object.entries(speakerMap)) {
        const ck = sanitizeSpeakerName(k) || k;
        const cv = sanitizeSpeakerName(v);
        if (cv) cleanMap[ck] = cv;
      }
      // Apply speaker renames cleanly without duplicating labels
      for (const filePath of [m.transcriptMdPath, m.notesMdPath]) {
        if (filePath && fs.existsSync(filePath)) {
          let text = fs.readFileSync(filePath, 'utf8');
          for (const [spk, realName] of Object.entries(cleanMap)) {
            if (realName) {
              text = text.replace(new RegExp(`\\*\\*[^*\\n(]*\\(${spk}\\)\\*\\*`, 'g'), `**${realName} (${spk})**`);
              text = text.replace(new RegExp(`\\*\\*${spk}\\*\\*`, 'g'), `**${realName} (${spk})**`);
            }
          }
          fs.writeFileSync(filePath, text, 'utf8');
        }
      }
      const updated = store.updateMeeting(meetingId, {
        speakerMap: cleanMap,
        ...(title ? { title } : {}),
      });
      if (updated) sendMain('meeting:updated', updated);
      return updated;
    }
  );

  ipcMain.handle('meeting:exportDocx', async (_ev, meetingId: string) => {
    const m = store.getMeeting(meetingId);
    if (!m || !m.notesMdPath || !fs.existsSync(m.notesMdPath)) return null;
    const md = fs.readFileSync(m.notesMdPath, 'utf8');
    const outPath = m.docxPath || m.notesMdPath.replace(/\.md$/i, '.docx');
    await exportMarkdownToDocx(md, outPath);
    const updated = store.updateMeeting(meetingId, { docxPath: outPath });
    if (updated) sendMain('meeting:updated', updated);
    return outPath;
  });

  // ---- Agent Chats ----
  ipcMain.handle('chat:listConversations', () => store.listConversations());
  ipcMain.handle('chat:createConversation', (_ev, title?: string, model?: string) => {
    const s = store.getSettings();
    return store.createConversation(title || 'New Chat', model || s.chatModel);
  });
  ipcMain.handle('chat:renameConversation', (_ev, id: string, title: string) => {
    store.renameConversation(id, title);
  });
  ipcMain.handle('chat:updateModel', (_ev, id: string, model: string) => {
    store.updateConversationModel(id, model);
  });
  ipcMain.handle('chat:deleteConversation', (_ev, id: string) => {
    store.deleteConversation(id);
  });
  ipcMain.handle('chat:getMessages', (_ev, conversationId: string) => store.getMessages(conversationId));

  ipcMain.handle(
    'chat:send',
    async (
      _ev,
      payload: {
        conversationId: string;
        content: string;
        model?: string;
        attachments?: ChatAttachment[];
        captureScreen?: boolean;
      }
    ) => {
      const attachments = [...(payload.attachments ?? [])];
      if (payload.captureScreen) {
        const shot = await contextCapture.captureActiveDisplayJpeg();
        if (shot) {
          attachments.push({
            id: crypto.randomUUID(),
            name: path.basename(shot),
            path: shot,
            kind: 'image',
            mimeType: 'image/jpeg',
          });
        }
      }

      const existingMsgs = store.getMessages(payload.conversationId);
      store.addMessage(payload.conversationId, 'user', payload.content, attachments);
      if (existingMsgs.length === 0) {
        store.renameConversation(payload.conversationId, payload.content.slice(0, 52));
      }

      const history = store.getMessages(payload.conversationId);
      const settings = store.getSettings();
      const model = payload.model || settings.chatModel;

      const ctrl = new AbortController();
      chatAborts.set(payload.conversationId, ctrl);

      try {
        const reply = await ollama.runConversationTurn({
          history,
          model,
          signal: ctrl.signal,
          onDelta: (delta) => sendMain('chat:delta', { conversationId: payload.conversationId, delta }),
        });
        const assistantMsg = store.addMessage(payload.conversationId, 'assistant', reply);
        sendMain('chat:delta', { conversationId: payload.conversationId, delta: '', done: true });
        return assistantMsg;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sendMain('chat:delta', { conversationId: payload.conversationId, delta: '', done: true, error: message });
        throw err;
      } finally {
        chatAborts.delete(payload.conversationId);
      }
    }
  );

  ipcMain.handle('chat:abort', (_ev, conversationId: string) => {
    chatAborts.get(conversationId)?.abort();
    chatAborts.delete(conversationId);
  });

  // ---- Artifacts ----
  ipcMain.handle('artifacts:list', () => artifacts.listArtifacts());
  ipcMain.handle('artifacts:preview', (_ev, absPath: string) => artifacts.readPreview(absPath));
  ipcMain.handle('artifacts:save', (_ev, payload: { filename: string; content: string; subdir?: string }) =>
    artifacts.saveArtifact(payload.filename, payload.content, payload.subdir)
  );

  // ---- WhatsApp ----
  ipcMain.handle('wa:status', () => whatsapp.getStatus());
  ipcMain.handle('wa:connect', () => whatsapp.connect());
  ipcMain.handle('wa:disconnect', () => whatsapp.disconnect(true));
  ipcMain.handle('wa:listContacts', () => store.listWhatsAppContacts());
  ipcMain.handle('wa:upsertContact', (_ev, phoneE164: string, displayName: string, tier) =>
    store.upsertWhatsAppContact(phoneE164, displayName, tier)
  );
  ipcMain.handle('wa:removeContact', (_ev, phoneE164: string) => store.removeWhatsAppContact(phoneE164));
  ipcMain.handle('wa:listLogs', () => store.listWhatsAppLogs(100));

  // ---- Window Controls ----
  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('window:close', () => mainWindow?.close());
  ipcMain.on('window:openMain', (_ev, route?: string) => showMainWindow(route));
}

function bootstrap(): void {
  const userData = app.getPath('userData');
  store = new LimeStore(path.join(userData, 'lime.db'), os.homedir());
  store.archiveOrphanedMeetings();
  store.archiveEmptyDictations();
  store.archiveWrapperMeetings();
  store.seedTrackedAppsFromHistory();
  const settings = store.getSettings();

  gpu = new GpuLeaseManager(
    () => store.getSettings(),
    (status) => sendMain('gpu:status-update', status)
  );
  whisper = new WhisperService(gpu, () => store.getSettings(), resolveWorkerPath(app.getAppPath()));
  ollama = new OllamaService(gpu, () => store.getSettings());
  contextCapture = new ContextCaptureService();
  pasteService = new PasteService(() => store.getSettings());
  artifacts = new ArtifactsService(() => store.getSettings());
  meetingRecorder = new MeetingRecorder(path.join(userData, 'meeting-recordings'));
  floating = new FloatingWidgetController();

  meetingPipeline = new MeetingPipelineService({
    store,
    whisper,
    ollama,
    gpu,
    getSettings: () => store.getSettings(),
    onMeetingUpdated: (m: MeetingRecord) => sendMain('meeting:updated', m),
    onNotify: (title, subtitle, tone) => {
      floating.showToast(title, subtitle, tone ?? 'lime', 5500);
      if (Notification.isSupported()) {
        new Notification({ title: `Lime — ${title}`, body: subtitle }).show();
      }
    },
  });

  meetingDetector = new MeetingDetectorService({
    onMeetingDetected: (appName) => {
      floating.setState({
        mode: 'meeting_prompt',
        meetingApp: appName,
        title: `${appName} call detected`,
        subtitle: 'Record locally & auto-generate notes when you stop',
      });
    },
    onMeetingEnded: (appName) => {
      if (meetingRecorder.isRecording) {
        floating.setState({
          mode: 'meeting_end_prompt',
          meetingApp: appName,
          meetingId: meetingRecorder.activeMeetingId ?? undefined,
          title: `${appName} call ended`,
          subtitle: 'Stop recording & run Dual-GPU notes now?',
        });
      }
    },
  });

  hotkeys = new HotkeyService(settings, {
    onTriggerStart: (mode) => {
      void (async () => {
        const curSettings = store.getSettings();
        const includeScreen = mode === 'ask' && curSettings.askIncludeScreen;
        const captured = await contextCapture.captureNow({ includeScreenshot: includeScreen });
        activeCaptureIds.set(mode, captured.captureId);
        floating.setState({
          mode: mode === 'ask' ? 'listening_ask' : 'listening_dictate',
          title: mode === 'ask' ? 'Ask Lime' : 'Dictating',
          activeApp: captured.snapshot.appName || null,
          includeScreen,
          audioLevel: 0,
        });
        sendMain('voice:capture-trigger', {
          action: 'start',
          mode,
          captureId: captured.captureId,
          snapshot: captured.snapshot,
        });
      })();
    },
    onTriggerStop: (mode) => {
      const captureId = activeCaptureIds.get(mode) ?? '';
      activeCaptureIds.delete(mode);
      sendMain('voice:capture-trigger', { action: 'stop', mode, captureId });
    },
    onTriggerLatched: (_mode) => {
      const cur = floating.getState();
      if (cur.mode === 'listening_dictate' || cur.mode === 'listening_ask') {
        floating.setState({ ...cur, latched: true });
      }
    },
    onTriggerCancel: () => {
      activeCaptureIds.clear();
      if (floating.getState().mode !== 'meeting_recording') {
        floating.setState({ mode: 'hidden' });
      }
      sendMain('voice:capture-trigger', { action: 'cancel', mode: 'ask', captureId: '' });
    },
  });

  whatsapp = new WhatsAppBridgeService({
    authDir: path.join(userData, 'whatsapp-auth'),
    store,
    whisper,
    ollama,
    artifacts,
    getSettings: () => store.getSettings(),
    onStatusChange: (status) => sendMain('wa:status-update', status),
    onLogAdded: (entry) => sendMain('wa:log-added', entry),
  });

  registerIpcHandlers();
  createMainWindow();
  createTray();

  const preloadPath = path.join(__dirname, '../preload/index.js');
  floating.create(
    preloadPath,
    isDev && process.env.VITE_DEV_SERVER_URL
      ? { devUrl: `${process.env.VITE_DEV_SERVER_URL}/floating.html` }
      : { htmlFile: path.join(__dirname, '../renderer/floating.html') }
  );

  hotkeys.start();
  meetingDetector.setEnabled(settings.meetingDetectionEnabled);

  // Auto-reconnect WhatsApp if previously paired
  if (whatsapp.hasSavedSession()) {
    void whatsapp.connect();
  }

  // Periodic lightweight nvidia-smi status refresh (every 8s while window visible)
  setInterval(() => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      void gpu.emitStatus();
    }
  }, 8000);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showMainWindow());
  app.whenReady().then(bootstrap);

  app.on('before-quit', () => {
    isQuitting = true;
    stopMeetingTimer();
    hotkeys?.stop();
    meetingDetector?.stop();
    floating?.dispose();
    void whatsapp?.disconnect(false);
    void gpu?.dispose();
    store?.close();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && isQuitting) {
      app.quit();
    }
  });
}
