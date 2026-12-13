import React, { useEffect, useState } from 'react';
import { Lock, Plus, QrCode, ShieldCheck, Smartphone, Trash2, Unlink } from 'lucide-react';
import type {
  LimeSettings,
  WhatsAppContact,
  WhatsAppContactTier,
  WhatsAppLogEntry,
  WhatsAppStatus,
} from '../../shared/types';

interface WhatsAppViewProps {
  settings: LimeSettings;
  onUpdateSettings: (patch: Partial<LimeSettings>) => void;
}

export function WhatsAppView({ settings, onUpdateSettings }: WhatsAppViewProps) {
  const [status, setStatus] = useState<WhatsAppStatus>({
    state: 'disconnected',
    qrDataUrl: null,
    selfPhoneE164: null,
    selfName: null,
    error: null,
  });
  const [contacts, setContacts] = useState<WhatsAppContact[]>([]);
  const [logs, setLogs] = useState<WhatsAppLogEntry[]>([]);
  const [phoneInput, setPhoneInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [tierInput, setTierInput] = useState<WhatsAppContactTier>('transcribe');

  useEffect(() => {
    void window.lime.getWhatsAppStatus().then(setStatus);
    void window.lime.listWhatsAppContacts().then(setContacts);
    void window.lime.listWhatsAppLogs().then(setLogs);

    const u1 = window.lime.onWhatsAppStatus(setStatus);
    const u2 = window.lime.onWhatsAppLog((entry) => setLogs((prev) => [entry, ...prev].slice(0, 100)));
    return () => {
      u1();
      u2();
    };
  }, []);

  const handleAddContact = async () => {
    if (!phoneInput.trim()) return;
    await window.lime.upsertWhatsAppContact(phoneInput.trim(), nameInput.trim(), tierInput);
    setPhoneInput('');
    setNameInput('');
    setContacts(await window.lime.listWhatsAppContacts());
  };

  const handleTierChange = async (c: WhatsAppContact, tier: WhatsAppContactTier) => {
    await window.lime.upsertWhatsAppContact(c.phoneE164, c.displayName, tier);
    setContacts(await window.lime.listWhatsAppContacts());
  };

  const handleRemove = async (phone: string) => {
    await window.lime.removeWhatsAppContact(phone);
    setContacts(await window.lime.listWhatsAppContacts());
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Local WhatsApp Bridge</h1>
          <p className="text-xs text-[var(--lime-muted)] mt-0.5">
            Forward voice notes or message Lime from your phone. Transcribes EN+HE on your RTX 3080s, replies with TL;DR, and immediately unloads VRAM.
          </p>
        </div>

        {status.state === 'connected' ? (
          <button
            onClick={() => void window.lime.disconnectWhatsApp()}
            className="px-4 py-2 rounded-xl bg-red-500/15 border border-red-500/40 text-red-400 hover:bg-red-500/25 text-xs font-semibold flex items-center gap-2"
          >
            <Unlink className="w-3.5 h-3.5" /> Disconnect
          </button>
        ) : (
          <button
            onClick={() => void window.lime.connectWhatsApp()}
            disabled={status.state === 'connecting'}
            className="px-4 py-2 rounded-xl bg-lime-500 hover:bg-lime-400 disabled:opacity-50 text-[#0c110d] text-xs font-bold flex items-center gap-2"
          >
            <QrCode className="w-3.5 h-3.5" /> {status.state === 'qr' ? 'Waiting for Scan...' : 'Link WhatsApp (QR)'}
          </button>
        )}
      </div>

      {/* Connection + QR Card */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[var(--lime-surface)] border border-[var(--lime-border)] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <Smartphone className="w-4 h-4 text-lime-400" />
              <span className="text-sm font-semibold">Connection Status</span>
              <span
                className={`ml-auto px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                  status.state === 'connected'
                    ? 'bg-lime-500/20 text-lime-400'
                    : status.state === 'qr' || status.state === 'connecting'
                      ? 'bg-amber-500/20 text-amber-400'
                      : 'bg-[var(--lime-surface-2)] text-[var(--lime-muted)]'
                }`}
              >
                {status.state}
              </span>
            </div>

            {status.state === 'connected' ? (
              <div className="mt-4 p-3.5 rounded-xl bg-lime-500/10 border border-lime-500/30 text-xs space-y-1">
                <div className="font-semibold text-lime-300">
                  Linked to {status.selfName || 'Your Phone'} ({status.selfPhoneE164})
                </div>
                <div className="text-[var(--lime-muted)]">
                  Open WhatsApp → message or forward voice notes to <strong>yourself (&quot;Message Yourself&quot;)</strong> to transcribe or ask Lime locally.
                </div>
              </div>
            ) : status.state === 'qr' && status.qrDataUrl ? (
              <div className="mt-4 flex flex-col items-center p-4 rounded-xl bg-white">
                <img src={status.qrDataUrl} alt="WhatsApp QR" className="w-52 h-52" />
                <p className="text-xs text-neutral-700 font-medium mt-2">
                  WhatsApp on Phone → Linked Devices → Link a Device
                </p>
              </div>
            ) : (
              <p className="text-xs text-[var(--lime-muted)] mt-3 leading-relaxed">
                Click <strong>Link WhatsApp (QR)</strong> to pair locally. Your session stays 100% on this PC (`%APPDATA%\lime\whatsapp-auth`) — no third-party servers.
              </p>
            )}

            {status.error && (
              <div className="mt-3 p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                {status.error}
              </div>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-[var(--lime-border)] flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.whatsappAutoTranscribeVoice}
                onChange={(e) => onUpdateSettings({ whatsappAutoTranscribeVoice: e.target.checked })}
                className="accent-lime-500"
              />
              Auto-transcribe voice notes
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.whatsappIncludeTldr}
                onChange={(e) => onUpdateSettings({ whatsappIncludeTldr: e.target.checked })}
                className="accent-lime-500"
              />
              Include AI TL;DR summary
            </label>
          </div>
        </div>

        {/* Contact Policy Safety Lock */}
        <div className="rounded-2xl bg-[var(--lime-surface)] border border-[var(--lime-border)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-lime-400" />
            <span className="text-sm font-semibold">Contact Policy (Safety Lock)</span>
          </div>
          <p className="text-xs text-[var(--lime-muted)] leading-relaxed">
            Groups and broadcasts are <strong>always blocked</strong>. Choose whether only your own &quot;Message Yourself&quot; chat can talk to Lime, or add specific whitelisted phone numbers.
          </p>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={() => onUpdateSettings({ whatsappPolicyMode: 'self_only' })}
              className={`p-3 rounded-xl border text-left transition ${
                settings.whatsappPolicyMode === 'self_only'
                  ? 'bg-lime-500/15 border-lime-500/50'
                  : 'bg-[var(--lime-surface-2)] border-[var(--lime-border)]'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <Lock className="w-3.5 h-3.5 text-lime-400" /> Owner Self-Chat Only
              </div>
              <div className="text-[11px] text-[var(--lime-muted)] mt-1">
                Safest default. Only responds when you message/forward to yourself.
              </div>
            </button>

            <button
              onClick={() => onUpdateSettings({ whatsappPolicyMode: 'whitelist' })}
              className={`p-3 rounded-xl border text-left transition ${
                settings.whatsappPolicyMode === 'whitelist'
                  ? 'bg-lime-500/15 border-lime-500/50'
                  : 'bg-[var(--lime-surface-2)] border-[var(--lime-border)]'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <ShieldCheck className="w-3.5 h-3.5 text-lime-400" /> Self + Whitelist
              </div>
              <div className="text-[11px] text-[var(--lime-muted)] mt-1">
                Allows your self-chat plus explicitly approved numbers below.
              </div>
            </button>
          </div>

          {settings.whatsappPolicyMode === 'whitelist' && (
            <div className="space-y-2.5 pt-2 border-t border-[var(--lime-border)]">
              <div className="flex gap-2">
                <input
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+15551234567"
                  className="w-36 px-2.5 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs font-mono"
                />
                <input
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Contact Name"
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs"
                />
                <select
                  value={tierInput}
                  onChange={(e) => setTierInput(e.target.value as WhatsAppContactTier)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--lime-surface-2)] border border-[var(--lime-border)] text-xs"
                >
                  <option value="transcribe">Transcribe Voice Only</option>
                  <option value="assistant">Full AI Assistant</option>
                  <option value="off">Off</option>
                </select>
                <button
                  onClick={() => void handleAddContact()}
                  className="px-3 py-1.5 rounded-lg bg-lime-500 text-[#0c110d] text-xs font-bold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>

              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {contacts.length === 0 ? (
                  <div className="text-[11px] text-[var(--lime-muted)]">No whitelisted contacts yet.</div>
                ) : (
                  contacts.map((c) => (
                    <div
                      key={c.phoneE164}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--lime-surface-2)] text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold">{c.displayName}</span>{' '}
                        <span className="font-mono text-[11px] text-[var(--lime-muted)]">{c.phoneE164}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={c.tier}
                          onChange={(e) => void handleTierChange(c, e.target.value as WhatsAppContactTier)}
                          className="px-2 py-1 rounded bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[11px]"
                        >
                          <option value="transcribe">Transcribe Voice Only</option>
                          <option value="assistant">Full AI Assistant</option>
                          <option value="off">Off</option>
                        </select>
                        <button
                          onClick={() => void handleRemove(c.phoneE164)}
                          className="p-1 rounded hover:bg-red-500/20 text-[var(--lime-muted)] hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Activity Log */}
      <div className="rounded-2xl bg-[var(--lime-surface)] border border-[var(--lime-border)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--lime-border)] text-xs font-semibold uppercase tracking-wider text-[var(--lime-muted)]">
          Recent WhatsApp Bridge Activity ({logs.length})
        </div>
        <div className="divide-y divide-[var(--lime-border)] max-h-72 overflow-y-auto">
          {logs.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--lime-muted)]">No bridge messages logged yet.</div>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="px-4 py-3 text-xs flex items-start justify-between gap-4">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold">{l.phoneE164}</span>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--lime-surface-2)] uppercase text-[10px]">{l.kind}</span>
                    {l.blocked && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[10px] font-semibold">
                        Blocked by Policy
                      </span>
                    )}
                  </div>
                  <div className="text-[var(--lime-muted)] truncate">In: {l.inputPreview}</div>
                  <div className="truncate">Out: {l.replyPreview}</div>
                </div>
                <span className="text-[10px] text-[var(--lime-muted)] shrink-0">
                  {new Date(l.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
