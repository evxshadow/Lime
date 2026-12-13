import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Camera,
  FolderPlus,
  Paperclip,
  Plus,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatAttachment, ChatConversation, ChatMessage, LimeSettings } from '../../shared/types';

interface ChatsViewProps {
  settings: LimeSettings;
  models: string[];
  initialConversationId?: string | null;
  onArtifactSaved: () => void;
}

export function ChatsView({ settings, models, initialConversationId, onArtifactSaved }: ChatsViewProps) {
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialConversationId ?? null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streamingText, setStreamingText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [captureScreen, setCaptureScreen] = useState(false);
  const [selectedModel, setSelectedModel] = useState(settings.chatModel);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = async (pickId?: string | null) => {
    const list = await window.lime.listConversations();
    setConversations(list);
    if (pickId && list.some((c) => c.id === pickId)) {
      setActiveId(pickId);
    } else if (!activeId && list.length > 0) {
      setActiveId(list[0].id);
    }
  };

  useEffect(() => {
    void loadConversations(initialConversationId);
  }, [initialConversationId]);

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    const conv = conversations.find((c) => c.id === activeId);
    if (conv) setSelectedModel(conv.model);
    void window.lime.getMessages(activeId).then(setMessages);
  }, [activeId]);

  useEffect(() => {
    const unsub = window.lime.onChatDelta((ev) => {
      if (ev.conversationId !== activeId) return;
      if (ev.delta) {
        setStreamingText((prev) => prev + ev.delta);
      }
      if (ev.done) {
        setIsStreaming(false);
        setStreamingText('');
        void window.lime.getMessages(ev.conversationId).then(setMessages);
        void loadConversations(ev.conversationId);
      }
    });
    return unsub;
  }, [activeId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText]);

  const handleNewChat = async () => {
    const created = await window.lime.createConversation('New Chat', selectedModel || settings.chatModel);
    await loadConversations(created.id);
    setMessages([]);
  };

  const handleDeleteChat = async (id: string) => {
    await window.lime.deleteConversation(id);
    const nextList = await window.lime.listConversations();
    setConversations(nextList);
    if (activeId === id) {
      setActiveId(nextList[0]?.id ?? null);
    }
  };

  const handleAttach = async () => {
    const picked = await window.lime.pickFiles('Attach Images or Text Files');
    if (picked.length > 0) {
      setAttachments((prev) => [...prev, ...picked]);
    }
  };

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || isStreaming) return;

    let convId = activeId;
    if (!convId) {
      const created = await window.lime.createConversation(text.slice(0, 48), selectedModel || settings.chatModel);
      convId = created.id;
      setActiveId(convId);
      setConversations((prev) => [created, ...prev]);
    }

    const toSendAttachments = [...attachments];
    const shouldSnap = captureScreen;
    setDraft('');
    setAttachments([]);
    setCaptureScreen(false);
    setIsStreaming(true);
    setStreamingText('');

    // Optimistic user bubble
    setMessages((prev) => [
      ...prev,
      {
        id: `tmp-${Date.now()}`,
        conversationId: convId!,
        role: 'user',
        content: text,
        attachments: toSendAttachments,
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      await window.lime.sendChatMessage({
        conversationId: convId,
        content: text,
        model: selectedModel,
        attachments: toSendAttachments,
        captureScreen: shouldSnap,
      });
    } catch (err) {
      setIsStreaming(false);
      setStreamingText('');
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          conversationId: convId!,
          role: 'assistant',
          content: `**Error:** ${err instanceof Error ? err.message : String(err)}`,
          attachments: [],
          createdAt: new Date().toISOString(),
        },
      ]);
    }
  };

  const handleSaveAsArtifact = async (content: string) => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const saved = await window.lime.saveArtifact({
      filename: `chat-${stamp}.md`,
      content,
      subdir: 'Chats',
    });
    setSavedNotice(`Saved to ${saved.relativePath}`);
    onArtifactSaved();
    setTimeout(() => setSavedNotice(null), 2600);
  };

  const modelChoices = Array.from(
    new Set([selectedModel, settings.chatModel, settings.fastModel, settings.visionModel, ...models].filter(Boolean))
  );

  return (
    <div className="h-full flex overflow-hidden">
      {/* Conversations Sidebar */}
      <div className="w-64 border-r border-[var(--lime-border)] bg-[var(--lime-surface)] flex flex-col shrink-0">
        <div className="p-3 border-b border-[var(--lime-border)]">
          <button
            onClick={() => void handleNewChat()}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-lime-500 hover:bg-lime-400 text-[#0c110d] text-xs font-bold transition"
          >
            <Plus className="w-3.5 h-3.5" /> New Agent Chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {conversations.length === 0 ? (
            <div className="p-4 text-center text-xs text-[var(--lime-muted)]">No conversations yet.</div>
          ) : (
            conversations.map((c) => (
              <div
                key={c.id}
                onClick={() => setActiveId(c.id)}
                className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl cursor-pointer transition ${
                  c.id === activeId
                    ? 'bg-lime-500/15 border border-lime-500/35 text-lime-300'
                    : 'hover:bg-[var(--lime-surface-2)] border border-transparent'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">{c.title}</div>
                  <div className="text-[10px] text-[var(--lime-muted)] truncate">{c.model}</div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteChat(c.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded-md hover:bg-red-500/20 hover:text-red-400"
                  title="Delete conversation"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Chat Pane */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[var(--lime-border)] bg-[var(--lime-surface)]/70">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold truncate">
              {conversations.find((c) => c.id === activeId)?.title || 'Local Agent Chat'}
            </h2>
            <p className="text-[11px] text-[var(--lime-muted)]">
              100% local Ollama inference • GPU auto-unloads after reply
            </p>
          </div>

          <div className="flex items-center gap-2">
            {savedNotice && <span className="text-xs text-lime-400 font-medium">{savedNotice}</span>}
            <select
              value={selectedModel}
              onChange={(e) => {
                setSelectedModel(e.target.value);
                if (activeId) void window.lime.updateConversationModel(activeId, e.target.value);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono focus:outline-none focus:border-lime-500"
            >
              {modelChoices.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 && !isStreaming && (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto">
              <div className="w-11 h-11 rounded-2xl bg-lime-500/15 border border-lime-500/35 flex items-center justify-center text-lime-400 font-bold text-lg mb-3">
                L
              </div>
              <h3 className="text-base font-semibold">Ask your local Agent anything</h3>
              <p className="text-xs text-[var(--lime-muted)] mt-1 leading-relaxed">
                Runs on your Dual RTX 3080s with <span className="font-mono text-lime-400">{selectedModel}</span>. Attach screenshots, meeting transcripts, or text files — models evict automatically when finished.
              </p>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm ${
                  m.role === 'user'
                    ? 'bg-lime-500/15 border border-lime-500/35'
                    : 'bg-[var(--lime-surface)] border border-[var(--lime-border)]'
                }`}
              >
                {m.attachments && m.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {m.attachments.map((a) => (
                      <span
                        key={a.id}
                        className="px-2 py-0.5 rounded-md bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-[11px] font-mono"
                      >
                        {a.name}
                      </span>
                    ))}
                  </div>
                )}
                <div className="lime-prose text-[13.5px]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
                </div>
                {m.role === 'assistant' && (
                  <div className="mt-2 pt-2 border-t border-[var(--lime-border)] flex items-center gap-2">
                    <button
                      onClick={() => void handleSaveAsArtifact(m.content)}
                      className="flex items-center gap-1 text-[11px] text-[var(--lime-muted)] hover:text-lime-400"
                    >
                      <FolderPlus className="w-3 h-3" /> Save to Artifacts
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}

          {isStreaming && (
            <div className="flex justify-start">
              <div className="max-w-[82%] rounded-2xl px-4 py-3 bg-[var(--lime-surface)] border border-lime-500/40 text-sm">
                <div className="lime-prose text-[13.5px]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {streamingText || 'Loading model on GPU...'}
                  </ReactMarkdown>
                </div>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Composer */}
        <div className="p-4 border-t border-[var(--lime-border)] bg-[var(--lime-surface)]/80">
          {(attachments.length > 0 || captureScreen) && (
            <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
              {captureScreen && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-lime-500/15 border border-lime-500/35 text-xs text-lime-300">
                  <Camera className="w-3 h-3" /> Screen Snapshot Attached
                  <button onClick={() => setCaptureScreen(false)}>
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs"
                >
                  {att.name}
                  <button onClick={() => setAttachments((p) => p.filter((x) => x.id !== att.id))}>
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2">
            <button
              onClick={() => void handleAttach()}
              className="p-2.5 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] hover:border-lime-500/50 text-[var(--lime-muted)] hover:text-lime-400"
              title="Attach files or images"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <button
              onClick={() => setCaptureScreen((v) => !v)}
              className={`p-2.5 rounded-xl border transition ${
                captureScreen
                  ? 'bg-lime-500/20 border-lime-400 text-lime-300'
                  : 'bg-[var(--lime-surface-2)] border-[var(--lime-border)] text-[var(--lime-muted)] hover:text-lime-400'
              }`}
              title="Include current screen snapshot"
            >
              <Camera className="w-4 h-4" />
            </button>

            <textarea
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Message your local Agent... (Enter to send, Shift+Enter for newline)"
              className="flex-1 resize-none px-3.5 py-2.5 rounded-xl bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-sm focus:outline-none focus:border-lime-500"
            />

            {isStreaming ? (
              <button
                onClick={() => activeId && void window.lime.abortChat(activeId)}
                className="px-4 py-2.5 rounded-xl bg-red-500 hover:bg-red-400 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5 fill-current" /> Stop
              </button>
            ) : (
              <button
                onClick={() => void handleSend()}
                disabled={!draft.trim()}
                className="px-4 py-2.5 rounded-xl bg-lime-500 hover:bg-lime-400 disabled:opacity-40 text-[#0c110d] text-xs font-bold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" /> Send
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
