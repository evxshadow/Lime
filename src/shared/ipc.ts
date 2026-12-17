import type {
  ActiveWindowSnapshot,
  ArtifactItem,
  ChatAttachment,
  ChatConversation,
  ChatMessage,
  DashboardStats,
  DictationRecord,
  FloatingWidgetState,
  GpuSystemStatus,
  LimeSettings,
  MeetingRecord,
  WhatsAppContact,
  WhatsAppContactTier,
  WhatsAppLogEntry,
  WhatsAppStatus,
} from './types';

export interface LimeApi {
  // Settings & Folders
  getSettings(): Promise<LimeSettings>;
  updateSettings(patch: Partial<LimeSettings>): Promise<LimeSettings>;
  pickFolder(title?: string, defaultPath?: string): Promise<string | null>;
  pickFile(
    title?: string,
    defaultPath?: string,
    filters?: Array<{ name: string; extensions: string[] }>
  ): Promise<string | null>;
  pickFiles(title?: string): Promise<ChatAttachment[]>;
  openPath(absPath: string): Promise<void>;
  showInFolder(absPath: string): Promise<void>;

  // GPU & Ollama Models
  getGpuStatus(): Promise<GpuSystemStatus>;
  listOllamaModels(): Promise<string[]>;
  unloadGpuModels(): Promise<GpuSystemStatus>;
  onGpuStatus(cb: (status: GpuSystemStatus) => void): () => void;

  // Dictation & Voice AI (Zero-VRAM Capture -> On-Demand GPU -> Auto-Unload)
  startManualCapture(mode: 'dictate' | 'ask'): Promise<{ captureId: string; snapshot: ActiveWindowSnapshot }>;
  cancelVoiceCapture(): Promise<void>;
  submitVoiceAudio(payload: {
    captureId: string;
    mode: 'dictate' | 'ask';
    pcm16: ArrayBuffer;
    sampleRate: number;
    durationMs: number;
  }): Promise<DictationRecord | null>;
  listDictations(limit?: number): Promise<DictationRecord[]>;
  archiveDictation(id: string): Promise<void>;
  clearDictations(scope?: 'all' | 'dictate' | 'ask'): Promise<number>;
  getDashboardStats(): Promise<DashboardStats>;
  pasteText(text: string): Promise<boolean>;
  copyText(text: string): Promise<void>;
  onCaptureTrigger(
    cb: (ev: { action: 'start' | 'stop' | 'cancel'; mode: 'dictate' | 'ask'; captureId: string; snapshot?: ActiveWindowSnapshot }) => void
  ): () => void;
  onDictationAdded(cb: (record: DictationRecord) => void): () => void;

  // Hotkey Recorder
  startHotkeyRecord(): Promise<{ hotkey: string } | null>;
  cancelHotkeyRecord(): Promise<void>;

  // Floating Widget
  reportAudioLevel(level: number, micLevel?: number, systemLevel?: number): void;
  widgetAction(action: {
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
  }): Promise<void>;
  widgetSetInteractive(interactive: boolean): void;
  widgetSetHitRect(rect: { x: number; y: number; width: number; height: number } | null): void;
  onWidgetState(cb: (state: FloatingWidgetState) => void): () => void;
  onWidgetAudioLevel(cb: (ev: { level: number; micLevel?: number; systemLevel?: number }) => void): () => void;
  onWidgetElapsed(cb: (elapsedSec: number) => void): () => void;
  onWidgetClickFallback(cb: (pt: { x: number; y: number }) => void): () => void;

  // Meetings
  prepareMeetingAudioCapture(): Promise<{ success: boolean; error?: string }>;
  startMeetingRecording(opts?: { title?: string; appName?: string }): Promise<MeetingRecord>;
  appendMeetingAudio(pcm16: ArrayBuffer, micRms?: number, sysRms?: number): Promise<{ success: boolean }>;
  stopMeetingRecording(meetingId?: string): Promise<MeetingRecord | null>;
  reprocessMeeting(meetingId: string): Promise<MeetingRecord | null>;
  rewriteMeetingSummary(meetingId: string, model: string): Promise<MeetingRecord | null>;
  cancelMeetingProcessing(meetingId: string): Promise<MeetingRecord | null>;
  updateMeetingMeta(
    meetingId: string,
    patch: { title?: string; project?: string | null; userNotes?: string }
  ): Promise<MeetingRecord | null>;
  archiveMeeting(meetingId: string): Promise<void>;
  clearMeetingsView(): Promise<number>;
  syncMeetingsFromFolder(): Promise<{
    imported: number;
    restored: number;
    archivedOrphans: number;
    meetings: MeetingRecord[];
  }>;
  listMeetings(): Promise<MeetingRecord[]>;
  getMeetingContent(meetingId: string): Promise<{ transcriptMd: string; notesMd: string }>;
  updateMeetingSpeakers(meetingId: string, speakerMap: Record<string, string>, title?: string): Promise<MeetingRecord | null>;
  exportMeetingDocx(meetingId: string): Promise<string | null>;
  onMeetingUpdated(cb: (meeting: MeetingRecord) => void): () => void;
  onMeetingControl(cb: (ev: { action: 'start' | 'stop'; appName?: string; meetingId?: string }) => void): () => void;

  // Agent Chats
  listConversations(): Promise<ChatConversation[]>;
  createConversation(title?: string, model?: string): Promise<ChatConversation>;
  renameConversation(id: string, title: string): Promise<void>;
  updateConversationModel(id: string, model: string): Promise<void>;
  deleteConversation(id: string): Promise<void>;
  getMessages(conversationId: string): Promise<ChatMessage[]>;
  sendChatMessage(payload: {
    conversationId: string;
    content: string;
    model?: string;
    attachments?: ChatAttachment[];
    captureScreen?: boolean;
  }): Promise<ChatMessage>;
  abortChat(conversationId: string): Promise<void>;
  onChatDelta(cb: (ev: { conversationId: string; delta: string; done?: boolean; error?: string }) => void): () => void;

  // Artifacts (wired to user-selected artifactsDir)
  listArtifacts(): Promise<ArtifactItem[]>;
  readArtifactPreview(absPath: string): Promise<{ kind: 'text' | 'image' | 'binary'; content: string }>;
  saveArtifact(payload: { filename: string; content: string; subdir?: string }): Promise<ArtifactItem>;

  // WhatsApp Bridge & Contact Policies
  getWhatsAppStatus(): Promise<WhatsAppStatus>;
  connectWhatsApp(): Promise<WhatsAppStatus>;
  disconnectWhatsApp(): Promise<WhatsAppStatus>;
  listWhatsAppContacts(): Promise<WhatsAppContact[]>;
  upsertWhatsAppContact(phoneE164: string, displayName: string, tier: WhatsAppContactTier): Promise<WhatsAppContact>;
  removeWhatsAppContact(phoneE164: string): Promise<void>;
  listWhatsAppLogs(): Promise<WhatsAppLogEntry[]>;
  onWhatsAppStatus(cb: (status: WhatsAppStatus) => void): () => void;
  onWhatsAppLog(cb: (entry: WhatsAppLogEntry) => void): () => void;

  // Window controls
  windowMinimize(): void;
  windowMaximize(): void;
  windowClose(): void;
  openMainWindow(route?: string): void;
  onNavigate(cb: (route: string) => void): () => void;
}
