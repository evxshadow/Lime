export type HotkeyMode = 'hold' | 'toggle';
export type GpuUnloadMode = 'immediate' | 'cooldown';
export type ThemeMode = 'dark' | 'light' | 'system';
export type WhatsAppPolicyMode = 'self_only' | 'whitelist';
export type WhatsAppContactTier = 'off' | 'transcribe' | 'assistant';

export type WritingCategory = 'personal' | 'work' | 'email' | 'other';
export type WritingTonePreset = 'formal' | 'casual' | 'very_casual' | 'custom';

export interface WritingStyleConfig {
  preset: WritingTonePreset;
  customPrompt?: string;
}

export interface CustomInstruction {
  id: string;
  text: string;
  enabled: boolean;
}

export interface DashboardStats {
  totalWords: number;
  totalTasks: number;
  timeSavedMins: number;
  productivityMultiplier: number;
}

export interface LimeSettings {
  artifactsDir: string;
  meetingsDir: string;
  dictateHotkey: string;
  askHotkey: string;
  hotkeyMode: HotkeyMode;
  askIncludeScreen: boolean;
  dictationLanguage: 'en' | 'auto';
  useGlossaryInDictation: boolean;
  micDeviceId: string;
  dictationWhisperModel: 'large-v3-turbo' | 'large-v3';
  chatModel: string;
  fastModel: string;
  visionModel: string;
  notesModel: string;
  gpuUnloadMode: GpuUnloadMode;
  gpuCooldownSec: number;
  comfySafetyGuard: boolean;
  preserveClipboard: boolean;
  autoPasteDictation: boolean;
  meetingDetectionEnabled: boolean;
  autoProcessMeetings: boolean;
  autoExportDocx: boolean;
  updateMasterIndex: boolean;
  audioHealthCheckEnabled: boolean;
  dealGlossary: string;
  whatsappPolicyMode: WhatsAppPolicyMode;
  whatsappAutoTranscribeVoice: boolean;
  whatsappIncludeTldr: boolean;
  launchAtStartup: boolean;
  minimizeToTray: boolean;
  theme: ThemeMode;
  displayName?: string;
  ollamaPath: string;
  ollamaModelsDir: string;
  ollamaContextAuto: boolean;
  ollamaContextLength: number;
  pythonPath: string;
  customInstructions: CustomInstruction[];
  writingStyles: Record<WritingCategory, WritingStyleConfig>;
  appStyleMap: Record<string, WritingCategory>;
  trackedApps: string[];
  applyWritingStyleToDictation: boolean;
  meetingProjects: string[];
}

export const DEFAULT_DEAL_GLOSSARY = '';

export interface GpuDeviceStatus {
  index: number;
  name: string;
  usedMib: number;
  freeMib: number;
  totalMib: number;
}

export interface GpuSystemStatus {
  gpus: GpuDeviceStatus[];
  activeJob: string | null;
  queueDepth: number;
  ollamaRunning: boolean;
  loadedOllamaModels: string[];
  comfyBusy: boolean;
  comfyDetails: Record<number, { online: boolean; running: number; pending: number }>;
  lastUnloadedAt: string | null;
}

export interface ActiveWindowSnapshot {
  title: string;
  appName: string;
  processId: number;
  hwnd: string;
  capturedAt: string;
  screenshotPath: string | null;
  selectedText: string | null;
}

export interface DictationRecord {
  id: string;
  createdAt: string;
  mode: 'dictate' | 'ask';
  activeApp: string | null;
  windowTitle: string | null;
  screenshotPath: string | null;
  transcript: string;
  response: string | null;
  pasted: boolean;
  durationMs: number;
  language: string | null;
  archived?: boolean;
}

export interface AudioHealthReport {
  ok: boolean;
  warnings: string[];
  speechCoveragePct: number;
  durationSec: number;
  rmsDb: number;
  micRmsDb?: number;
  systemRmsDb?: number;
  silentGapsOver20s: number;
}

export type MeetingStatus = 'recording' | 'processing' | 'done' | 'error';

export interface MeetingRecord {
  id: string;
  title: string;
  appName: string;
  startedAt: string;
  endedAt: string | null;
  durationSec: number;
  wavPath: string;
  folderPath: string | null;
  transcriptMdPath: string | null;
  notesMdPath: string | null;
  docxPath: string | null;
  status: MeetingStatus;
  stageMessage: string | null;
  audioHealth: AudioHealthReport | null;
  speakerMap: Record<string, string>;
  summaryTldr: string | null;
  errorMessage: string | null;
  userNotes: string;
  project: string | null;
  archived: boolean;
  summaryModel: string | null;
}

export interface ChatAttachment {
  id: string;
  name: string;
  path: string;
  kind: 'image' | 'text' | 'file';
  mimeType: string;
}

export interface ChatConversation {
  id: string;
  title: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  attachments: ChatAttachment[];
  createdAt: string;
}

export interface ArtifactItem {
  id: string;
  name: string;
  relativePath: string;
  absPath: string;
  kind: 'markdown' | 'docx' | 'image' | 'audio' | 'text' | 'other';
  source: 'meeting' | 'chat' | 'whatsapp' | 'folder';
  sizeBytes: number;
  modifiedAt: string;
}

export interface WhatsAppContact {
  phoneE164: string;
  displayName: string;
  tier: WhatsAppContactTier;
  updatedAt: string;
}

export interface WhatsAppLogEntry {
  id: string;
  phoneE164: string;
  direction: 'inbound' | 'outbound';
  kind: 'text' | 'voice';
  inputPreview: string;
  replyPreview: string;
  blocked: boolean;
  createdAt: string;
}

export interface WhatsAppStatus {
  state: 'disconnected' | 'connecting' | 'qr' | 'connected' | 'error';
  qrDataUrl: string | null;
  selfPhoneE164: string | null;
  selfName: string | null;
  error: string | null;
}

export type FloatingWidgetMode =
  | 'hidden'
  | 'listening_dictate'
  | 'listening_ask'
  | 'processing'
  | 'response'
  | 'meeting_prompt'
  | 'meeting_recording'
  | 'meeting_end_prompt'
  | 'toast';

export interface FloatingWidgetState {
  mode: FloatingWidgetMode;
  title?: string;
  subtitle?: string;
  activeApp?: string | null;
  includeScreen?: boolean;
  latched?: boolean;
  audioLevel?: number;
  micLevel?: number;
  systemLevel?: number;
  responseText?: string;
  transcriptText?: string;
  dictationId?: string;
  meetingId?: string;
  meetingApp?: string;
  elapsedSec?: number;
  audioHealthWarning?: string | null;
  toastTone?: 'lime' | 'warn' | 'error';
}
