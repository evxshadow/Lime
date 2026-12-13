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
    <div className="h-full overflow-y-auto p-6 space-y-5 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-serif-display text-2xl font-medium">WhatsApp</h1>

        {status.state === 'connected' ? (
          <button
            onClick={() => void window.lime.disconnectWhatsApp()}
            className="px-3.5 py-2 rounded-xl bg-[var(--lime-surface)] border border-[var(--lime-border)] hover:border-[var(--lime-border-strong)] text-xs font-medium flex items-center gap-1.5"
          >
            <Unlink className="w-3.5 h-3.5" /> Disconnect
          </button>
        ) : (
          <button
            onClick={() => void window.lime.connectWhatsApp()}
            disabled={status.state === 'connecting'}
            className="px-4 py-2 rounded-xl bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] disabled:opacity-50 text-xs font-medium flex items-center gap-1.5"
          >
            <QrCode className="w-3.5 h-3.5" /> {status.state === 'qr' ? 'Scan QR' : 'Link QR'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Connection */}
        <div className="rounded-[16px] bg-[var(--lime-surface)] border border-[var(--lime-border)] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[var(--lime-text-secondary)]" />
              <span className="text-sm font-medium">Device link</span>
              <span className="ml-auto px-2 py-0.5 rounded-md bg-[var(--lime-tint)] text-[11px] capitalize text-[var(--lime-text-secondary)]">
                {status.state}
              </span>
            </div>

            {status.state === 'connected' ? (
              <div className="mt-4 p-3 rounded-xl bg-[var(--lime-accent-soft)] text-xs">
                Linked to <strong>{status.selfName || status.selfPhoneE164}</strong> ({status.selfPhoneE164}). Message yourself or forward voice notes.
              </div>
            ) : status.state === 'qr' && status.qrDataUrl ? (
              <div className="mt-4 flex flex-col items-center p-4 rounded-xl bg-white border border-[var(--lime-border)]">
                <img src={status.qrDataUrl} alt="WhatsApp QR" className="w-48 h-48" />
                <p className="text-xs text-[#1a1a17] mt-2">WhatsApp → Linked Devices → Link a Device</p>
              </div>
            ) : (
              <p className="text-xs text-[var(--lime-text-secondary)] mt-3">Not linked.</p>
            )}

            {status.error && (
              <div className="mt-3 p-2.5 rounded-lg bg-red-500/10 border border-red-500/25 text-xs">{status.error}</div>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-[var(--lime-border)] flex flex-wrap gap-5 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.whatsappAutoTranscribeVoice}
                onChange={(e) => onUpdateSettings({ whatsappAutoTranscribeVoice: e.target.checked })}
              />
              Transcribe voice notes
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.whatsappIncludeTldr}
                onChange={(e) => onUpdateSettings({ whatsappIncludeTldr: e.target.checked })}
              />
              Include TL;DR
            </label>
          </div>
        </div>

        {/* Contact Policy */}
        <div className="rounded-[16px] bg-[var(--lime-surface)] border border-[var(--lime-border)] p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[var(--lime-text-secondary)]" />
              <span className="text-sm font-medium">Contact policy</span>
            </div>
            <span className="text-[11px] text-[var(--lime-text-secondary)]">Groups always ignored</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => onUpdateSettings({ whatsappPolicyMode: 'self_only' })}
              className={`p-3 rounded-xl border text-left transition ${
                settings.whatsappPolicyMode === 'self_only'
                  ? 'bg-[var(--lime-tan)] border-[var(--lime-border-strong)]'
                  : 'bg-[var(--lime-tint)] border-transparent'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-medium">
                <Lock className="w-3.5 h-3.5" /> Self only
              </div>
              <div className="text-[11px] text-[var(--lime-text-secondary)] mt-0.5">Message Yourself only</div>
            </button>

            <button
              onClick={() => onUpdateSettings({ whatsappPolicyMode: 'whitelist' })}
              className={`p-3 rounded-xl border text-left transition ${
                settings.whatsappPolicyMode === 'whitelist'
                  ? 'bg-[var(--lime-tan)] border-[var(--lime-border-strong)]'
                  : 'bg-[var(--lime-tint)] border-transparent'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-medium">
                <ShieldCheck className="w-3.5 h-3.5" /> Whitelist
              </div>
              <div className="text-[11px] text-[var(--lime-text-secondary)] mt-0.5">Self + approved numbers</div>
            </button>
          </div>

          {settings.whatsappPolicyMode === 'whitelist' && (
            <div className="space-y-2.5 pt-2 border-t border-[var(--lime-border)]">
              <div className="flex gap-2">
                <input
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+15551234567"
                  className="w-32 px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs font-mono"
                />
                <input
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Name"
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs"
                />
                <select
                  value={tierInput}
                  onChange={(e) => setTierInput(e.target.value as WhatsAppContactTier)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--lime-tint)] border border-[var(--lime-border)] text-xs"
                >
                  <option value="transcribe">Voice only</option>
                  <option value="assistant">Assistant</option>
                  <option value="off">Off</option>
                </select>
                <button
                  onClick={() => void handleAddContact()}
                  className="px-3 py-1.5 rounded-lg bg-[var(--lime-primary-bg)] text-[var(--lime-primary-text)] text-xs font-medium flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>

              <div className="space-y-1 max-h-36 overflow-y-auto">
                {contacts.length === 0 ? (
                  <div className="text-xs text-[var(--lime-text-secondary)]">No whitelisted contacts.</div>
                ) : (
                  contacts.map((c) => (
                    <div
                      key={c.phoneE164}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[var(--lime-tint)] text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-medium">{c.displayName}</span>{' '}
                        <span className="font-mono text-[11px] text-[var(--lime-text-secondary)]">{c.phoneE164}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={c.tier}
                          onChange={(e) => void handleTierChange(c, e.target.value as WhatsAppContactTier)}
                          className="px-2 py-1 rounded bg-[var(--lime-surface)] border border-[var(--lime-border)] text-[11px]"
                        >
                          <option value="transcribe">Voice only</option>
                          <option value="assistant">Assistant</option>
                          <option value="off">Off</option>
                        </select>
                        <button
                          onClick={() => void handleRemove(c.phoneE164)}
                          className="p-1 text-[var(--lime-text-secondary)] hover:text-red-600"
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

      {/* Activity */}
      <div className="rounded-[16px] bg-[var(--lime-surface)] border border-[var(--lime-border)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--lime-border)] text-xs font-medium text-[var(--lime-text-secondary)]">
          Activity ({logs.length})
        </div>
        <div className="divide-y divide-[var(--lime-border)] max-h-64 overflow-y-auto">
          {logs.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--lime-text-secondary)]">No activity yet.</div>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="px-4 py-3 text-xs flex items-start justify-between gap-4">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium">{l.phoneE164}</span>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--lime-tint)] text-[10px] uppercase">{l.kind}</span>
                    {l.blocked && <span className="text-[11px] text-amber-600">Blocked</span>}
                  </div>
                  <div className="text-[var(--lime-text-secondary)] truncate">{l.inputPreview}</div>
                  <div className="truncate">{l.replyPreview}</div>
                </div>
                <span className="text-[11px] text-[var(--lime-text-secondary)] shrink-0">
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
