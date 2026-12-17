import { contextBridge, ipcRenderer } from 'electron';
import type { LimeApi } from '../shared/ipc';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_ev: Electron.IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: LimeApi = {
  // Settings & Folders
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  pickFolder: (title, defaultPath) => ipcRenderer.invoke('dialog:pickFolder', title, defaultPath),
  pickFile: (title, defaultPath, filters) => ipcRenderer.invoke('dialog:pickFile', title, defaultPath, filters),
  pickFiles: (title) => ipcRenderer.invoke('dialog:pickFiles', title),
  openPath: (absPath) => ipcRenderer.invoke('shell:openPath', absPath),
  showInFolder: (absPath) => ipcRenderer.invoke('shell:showInFolder', absPath),

  // GPU & Ollama Models
  getGpuStatus: () => ipcRenderer.invoke('gpu:status'),
  listOllamaModels: () => ipcRenderer.invoke('gpu:listModels'),
  unloadGpuModels: () => ipcRenderer.invoke('gpu:unload'),
  onGpuStatus: (cb) => subscribe('gpu:status-update', cb),

  // Dictation & Voice AI
  startManualCapture: (mode) => ipcRenderer.invoke('voice:startManual', mode),
  cancelVoiceCapture: () => ipcRenderer.invoke('voice:cancel'),
  submitVoiceAudio: (payload) => ipcRenderer.invoke('voice:submitAudio', payload),
  listDictations: (limit) => ipcRenderer.invoke('voice:listDictations', limit),
  archiveDictation: (id) => ipcRenderer.invoke('voice:archiveOne', id),
  clearDictations: (scope) => ipcRenderer.invoke('voice:clearDictations', scope),
  getDashboardStats: () => ipcRenderer.invoke('stats:dashboard'),
  pasteText: (text) => ipcRenderer.invoke('paste:text', text),
  copyText: (text) => ipcRenderer.invoke('paste:copy', text),
  onCaptureTrigger: (cb) => subscribe('voice:capture-trigger', cb),
  onDictationAdded: (cb) => subscribe('voice:dictation-added', cb),

  // Hotkey Recorder
  startHotkeyRecord: () => ipcRenderer.invoke('hotkey:record-start'),
  cancelHotkeyRecord: () => ipcRenderer.invoke('hotkey:record-cancel'),

  // Floating Widget
  reportAudioLevel: (level, micLevel, systemLevel) =>
    ipcRenderer.send('widget:audio-level', level, micLevel, systemLevel),
  widgetAction: (action) => ipcRenderer.invoke('widget:action', action),
  widgetSetInteractive: (interactive) => ipcRenderer.send('widget:interactive', interactive),
  widgetSetHitRect: (rect) => ipcRenderer.send('widget:hit-rect', rect),
  onWidgetState: (cb) => subscribe('widget:state', cb),
  onWidgetAudioLevel: (cb) => subscribe('widget:level', cb),
  onWidgetElapsed: (cb) => subscribe('widget:elapsed', cb),
  onWidgetClickFallback: (cb) => subscribe('widget:click-fallback', cb),

  // Meetings
  prepareMeetingAudioCapture: () => ipcRenderer.invoke('meeting:prepareAudio'),
  startMeetingRecording: (opts) => ipcRenderer.invoke('meeting:start', opts),
  appendMeetingAudio: (pcm16, micRms, sysRms) =>
    ipcRenderer.invoke('meeting:append', new Uint8Array(pcm16), micRms, sysRms),
  stopMeetingRecording: (meetingId) => ipcRenderer.invoke('meeting:stop', meetingId),
  reprocessMeeting: (meetingId) => ipcRenderer.invoke('meeting:reprocess', meetingId),
  rewriteMeetingSummary: (meetingId, model) => ipcRenderer.invoke('meeting:rewriteSummary', meetingId, model),
  cancelMeetingProcessing: (meetingId) => ipcRenderer.invoke('meeting:cancelProcessing', meetingId),
  updateMeetingMeta: (meetingId, patch) => ipcRenderer.invoke('meeting:updateMeta', meetingId, patch),
  archiveMeeting: (meetingId) => ipcRenderer.invoke('meeting:archive', meetingId),
  clearMeetingsView: () => ipcRenderer.invoke('meeting:clearView'),
  syncMeetingsFromFolder: () => ipcRenderer.invoke('meeting:syncFromFolder'),
  listMeetings: () => ipcRenderer.invoke('meeting:list'),
  getMeetingContent: (meetingId) => ipcRenderer.invoke('meeting:getContent', meetingId),
  updateMeetingSpeakers: (meetingId, speakerMap, title) =>
    ipcRenderer.invoke('meeting:updateSpeakers', meetingId, speakerMap, title),
  exportMeetingDocx: (meetingId) => ipcRenderer.invoke('meeting:exportDocx', meetingId),
  onMeetingUpdated: (cb) => subscribe('meeting:updated', cb),
  onMeetingControl: (cb) => subscribe('meeting:control', cb),

  // Agent Chats
  listConversations: () => ipcRenderer.invoke('chat:listConversations'),
  createConversation: (title, model) => ipcRenderer.invoke('chat:createConversation', title, model),
  renameConversation: (id, title) => ipcRenderer.invoke('chat:renameConversation', id, title),
  updateConversationModel: (id, model) => ipcRenderer.invoke('chat:updateModel', id, model),
  deleteConversation: (id) => ipcRenderer.invoke('chat:deleteConversation', id),
  getMessages: (conversationId) => ipcRenderer.invoke('chat:getMessages', conversationId),
  sendChatMessage: (payload) => ipcRenderer.invoke('chat:send', payload),
  abortChat: (conversationId) => ipcRenderer.invoke('chat:abort', conversationId),
  onChatDelta: (cb) => subscribe('chat:delta', cb),

  // Artifacts
  listArtifacts: () => ipcRenderer.invoke('artifacts:list'),
  readArtifactPreview: (absPath) => ipcRenderer.invoke('artifacts:preview', absPath),
  saveArtifact: (payload) => ipcRenderer.invoke('artifacts:save', payload),

  // WhatsApp
  getWhatsAppStatus: () => ipcRenderer.invoke('wa:status'),
  connectWhatsApp: () => ipcRenderer.invoke('wa:connect'),
  disconnectWhatsApp: () => ipcRenderer.invoke('wa:disconnect'),
  listWhatsAppContacts: () => ipcRenderer.invoke('wa:listContacts'),
  upsertWhatsAppContact: (phoneE164, displayName, tier) =>
    ipcRenderer.invoke('wa:upsertContact', phoneE164, displayName, tier),
  removeWhatsAppContact: (phoneE164) => ipcRenderer.invoke('wa:removeContact', phoneE164),
  listWhatsAppLogs: () => ipcRenderer.invoke('wa:listLogs'),
  onWhatsAppStatus: (cb) => subscribe('wa:status-update', cb),
  onWhatsAppLog: (cb) => subscribe('wa:log-added', cb),

  // Window Controls
  windowMinimize: () => ipcRenderer.send('window:minimize'),
  windowMaximize: () => ipcRenderer.send('window:maximize'),
  windowClose: () => ipcRenderer.send('window:close'),
  openMainWindow: (route) => ipcRenderer.send('window:openMain', route),
  onNavigate: (cb) => subscribe('window:navigate', cb),
};

contextBridge.exposeInMainWorld('lime', api);
