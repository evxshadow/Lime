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
    const created = await window.lime.createConversation('New chat', selectedModel || settings.chatModel);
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
    const picked = await window.lime.pickFiles('Attach files');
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
          content: `Error: ${err instanceof Error ? err.message : String(err)}`,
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
    setSavedNotice(`Saved ${saved.name}`);
    onArtifactSaved();
    setTimeout(() => setSavedNotice(null), 2400);
  };

  const modelChoices = Array.from(
    new Set([selectedModel, settings.chatModel, settings.fastModel, settings.visionModel, ...models].filter(Boolean))
  );

  return (
    <div className="h-full flex overflow-hidden">
      {/* Thread list */}
      <div className="w-[240px] border-r border-[var(--lime-border)] bg-[var(--lime-surface)] flex flex-col shrink-0">
        <div className="p-3 border-b border-[var(--lime-border)]">
          <button
            onClick={() => void handleNewChat()}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-[10px] bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-xs font-medium transition hover:opacity-90"
          >
            <Plus className="w-3.5 h-3.5" /> New chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {conversations.length === 0 ? (
            <div className="p-4 text-center text-xs text-[var(--lime-text-secondary)]">No threads yet.</div>
          ) : (
            conversations.map((c) => (
              <div
                key={c.id}
                onClick={() => setActiveId(c.id)}
                className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-[10px] cursor-pointer transition ${
                  c.id === activeId
                    ? 'bg-[var(--lime-tan)] text-[var(--lime-text)]'
                    : 'hover:bg-[var(--lime-tint)] text-[var(--lime-text-secondary)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium truncate text-[var(--lime-text)]">{c.title}</div>
                  <div className="text-[11px] text-[var(--lime-text-secondary)] truncate">{c.model}</div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteChat(c.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:text-red-600"
                  title="Delete"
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
        <div className="flex items-center justify-between gap-3 px-6 py-3 border-b border-[var(--lime-border)] bg-[var(--lime-surface)]">
          <h2 className="font-serif-display text-[17px] font-medium truncate">
            {conversations.find((c) => c.id === activeId)?.title || 'Agent'}
          </h2>

          <div className="flex items-center gap-2.5">
            {savedNotice && <span className="text-xs text-[var(--lime-text-secondary)]">{savedNotice}</span>}
            <select
              value={selectedModel}
              onChange={(e) => {
                setSelectedModel(e.target.value);
                if (activeId) void window.lime.updateConversationModel(activeId, e.target.value);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
            >
              {modelChoices.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="max-w-3xl mx-auto space-y-4 h-full">
            {messages.length === 0 && !isStreaming && (
              <div className="h-full flex flex-col items-center justify-center text-center">
                <h3 className="font-serif-display text-2xl font-medium">Ask anything.</h3>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm ${
                    m.role === 'user'
                      ? 'bg-[var(--lime-tan)] text-[var(--lime-text)]'
                      : 'bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[var(--lime-text)]'
                  }`}
                >
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {m.attachments.map((a) => (
                        <span
                          key={a.id}
                          className="px-2 py-0.5 rounded-md bg-[var(--lime-tint)] border border-[var(--lime-border)] text-[11px] font-mono"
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
                        className="flex items-center gap-1 text-[11.5px] text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)]"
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
                <div className="max-w-[82%] rounded-2xl px-4 py-3 bg-[var(--lime-surface)] border border-[var(--lime-border)] text-sm">
                  <div className="lime-prose text-[13.5px]">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamingText || 'Thinking...'}</ReactMarkdown>
                  </div>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="p-4 border-t border-[var(--lime-border)] bg-[var(--lime-surface)]">
          <div className="max-w-3xl mx-auto">
            {(attachments.length > 0 || captureScreen) && (
              <div className="flex flex-wrap items-center gap-1.5 mb-2">
                {captureScreen && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--lime-accent-soft)] text-xs font-medium">
                    <Camera className="w-3 h-3" /> Screen attached
                    <button onClick={() => setCaptureScreen(false)}>
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {attachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs"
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
                className="p-2.5 rounded-xl bg-[var(--lime-tint)] border border-[var(--lime-border)] hover:border-[var(--lime-border-strong)] text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)]"
                title="Attach files"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <button
                onClick={() => setCaptureScreen((v) => !v)}
                className={`p-2.5 rounded-xl border transition ${
                  captureScreen
                    ? 'bg-[var(--lime-accent)] border-[var(--lime-border-strong)] text-[#1a1a17]'
                    : 'bg-[var(--lime-tint)] border-[var(--lime-border)] text-[var(--lime-text-secondary)] hover:text-[var(--lime-text)]'
                }`}
                title="Attach screen snapshot"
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
                placeholder="Message..."
                className="flex-1 resize-none px-3.5 py-2.5 rounded-xl bg-[var(--lime-tint)] border border-[var(--lime-border)] text-sm focus:border-[var(--lime-border-strong)]"
              />

              {isStreaming ? (
                <button
                  onClick={() => activeId && void window.lime.abortChat(activeId)}
                  className="px-4 py-2.5 rounded-xl bg-red-600 text-white text-xs font-medium flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5 fill-current" /> Stop
                </button>
              ) : (
                <button
                  onClick={() => void handleSend()}
                  disabled={!draft.trim()}
                  className="px-4 py-2.5 rounded-xl bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] disabled:opacity-40 text-xs font-medium flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> Send
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
