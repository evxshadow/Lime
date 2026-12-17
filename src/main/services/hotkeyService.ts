import { uIOhook, UiohookKey, type UiohookKeyboardEvent } from 'uiohook-napi';
import type { HotkeyMode, LimeSettings } from '../../shared/types';

export interface ParsedHotkey {
  raw: string;
  keycodes: number[];
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  isStandaloneModifier: boolean;
}

const STANDALONE_MOD_CODES = new Set<number>([
  UiohookKey.AltRight,
  UiohookKey.Alt,
  UiohookKey.CtrlRight,
  UiohookKey.Ctrl,
  UiohookKey.ShiftRight,
  UiohookKey.Shift,
  UiohookKey.Meta,
  UiohookKey.MetaRight,
]);

const CODE_TO_DISPLAY: Record<number, string> = {
  [UiohookKey.AltRight]: 'RightAlt',
  [UiohookKey.Alt]: 'LeftAlt',
  [UiohookKey.CtrlRight]: 'RightCtrl',
  [UiohookKey.Ctrl]: 'LeftCtrl',
  [UiohookKey.ShiftRight]: 'RightShift',
  [UiohookKey.Shift]: 'LeftShift',
  [UiohookKey.Meta]: 'Meta',
  [UiohookKey.MetaRight]: 'RightMeta',
};

const KEY_NAME_MAP: Record<string, number> = {
  rightalt: UiohookKey.AltRight,
  ralt: UiohookKey.AltRight,
  altright: UiohookKey.AltRight,
  leftalt: UiohookKey.Alt,
  rightctrl: UiohookKey.CtrlRight,
  rctrl: UiohookKey.CtrlRight,
  ctrlright: UiohookKey.CtrlRight,
  leftctrl: UiohookKey.Ctrl,
  rightshift: UiohookKey.ShiftRight,
  shiftright: UiohookKey.ShiftRight,
  leftshift: UiohookKey.Shift,
  rightmeta: UiohookKey.MetaRight,
  metaright: UiohookKey.MetaRight,
};

// Populate all UiohookKey entries automatically (0-9, A-Z, F1-F24, Numpad*, etc.)
for (const [name, code] of Object.entries(UiohookKey)) {
  if (typeof code === 'number') {
    KEY_NAME_MAP[name.toLowerCase()] = code;
    if (CODE_TO_DISPLAY[code] === undefined) {
      CODE_TO_DISPLAY[code] = name;
    }
  }
}

export function keycodeToName(keycode: number): string {
  return CODE_TO_DISPLAY[keycode] ?? `Key#${keycode}`;
}

export function shouldLatchOnRelease(mode: HotkeyMode, heldMs: number): boolean {
  return mode === 'hold' && heldMs < 360;
}

function effectiveModifiers(ev: UiohookKeyboardEvent, heldMods?: Set<number>) {
  const ctrl =
    Boolean(ev.ctrlKey) ||
    Boolean(heldMods && (heldMods.has(UiohookKey.Ctrl) || heldMods.has(UiohookKey.CtrlRight)));
  const shift =
    Boolean(ev.shiftKey) ||
    Boolean(heldMods && (heldMods.has(UiohookKey.Shift) || heldMods.has(UiohookKey.ShiftRight)));
  const alt =
    Boolean(ev.altKey) ||
    Boolean(heldMods && (heldMods.has(UiohookKey.Alt) || heldMods.has(UiohookKey.AltRight)));
  const meta =
    Boolean(ev.metaKey) ||
    Boolean(heldMods && (heldMods.has(UiohookKey.Meta) || heldMods.has(UiohookKey.MetaRight)));
  return { ctrl, shift, alt, meta };
}

export function formatHotkeyEvent(ev: UiohookKeyboardEvent, heldMods?: Set<number>): string {
  if (STANDALONE_MOD_CODES.has(ev.keycode)) {
    return keycodeToName(ev.keycode);
  }
  const m = effectiveModifiers(ev, heldMods);
  const mods: string[] = [];
  if (m.ctrl) mods.push('Ctrl');
  if (m.shift) mods.push('Shift');
  if (m.alt) mods.push('Alt');
  if (m.meta) mods.push('Meta');
  mods.push(keycodeToName(ev.keycode));
  return mods.join('+');
}

export function parseHotkey(spec: string): ParsedHotkey {
  const parts = spec
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);

  const resolvePart = (rawPart: string): number | undefined => {
    const low = rawPart.toLowerCase();
    if (KEY_NAME_MAP[low] !== undefined) return KEY_NAME_MAP[low];
    const codeMatch = rawPart.match(/^(?:key#|code:)(\d+)$/i);
    if (codeMatch) return Number(codeMatch[1]);
    return undefined;
  };

  if (parts.length === 1) {
    const code = resolvePart(parts[0]);
    if (code !== undefined) {
      return {
        raw: spec,
        keycodes: [code],
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        isStandaloneModifier: STANDALONE_MOD_CODES.has(code),
      };
    }
  }

  let ctrl = false;
  let shift = false;
  let alt = false;
  let meta = false;
  const keycodes: number[] = [];

  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === 'ctrl' || low === 'control') ctrl = true;
    else if (low === 'shift') shift = true;
    else if (low === 'alt') alt = true;
    else if (low === 'meta' || low === 'win' || low === 'super') meta = true;
    else {
      const code = resolvePart(part);
      if (code !== undefined) keycodes.push(code);
    }
  }

  return { raw: spec, keycodes, ctrl, shift, alt, meta, isStandaloneModifier: false };
}

export function matchesHotkeyDown(
  spec: ParsedHotkey,
  ev: UiohookKeyboardEvent,
  heldMods?: Set<number>
): boolean {
  if (spec.keycodes.length === 0) return false;
  if (!spec.keycodes.includes(ev.keycode)) return false;
  const m = effectiveModifiers(ev, heldMods);
  if (spec.isStandaloneModifier) {
    return !m.ctrl && !m.shift && !m.meta;
  }
  return m.ctrl === spec.ctrl && m.shift === spec.shift && m.alt === spec.alt && m.meta === spec.meta;
}

function isRequiredModifierReleased(spec: ParsedHotkey, keycode: number): boolean {
  if (spec.isStandaloneModifier) return false;
  if (spec.ctrl && (keycode === UiohookKey.Ctrl || keycode === UiohookKey.CtrlRight)) return true;
  if (spec.shift && (keycode === UiohookKey.Shift || keycode === UiohookKey.ShiftRight)) return true;
  if (spec.alt && (keycode === UiohookKey.Alt || keycode === UiohookKey.AltRight)) return true;
  if (spec.meta && (keycode === UiohookKey.Meta || keycode === UiohookKey.MetaRight)) return true;
  return false;
}

export class HotkeyService {
  private started = false;
  private dictateSpec: ParsedHotkey;
  private askSpec: ParsedHotkey;
  private mode: HotkeyMode = 'hold';
  private activeKind: 'dictate' | 'ask' | null = null;
  private activeStartedAtMs = 0;
  private latched = false;
  private heldMods = new Set<number>();
  private onTriggerStart: (kind: 'dictate' | 'ask') => void;
  private onTriggerStop: (kind: 'dictate' | 'ask') => void;
  private onTriggerLatched?: (kind: 'dictate' | 'ask') => void;
  private onTriggerCancel?: () => void;

  private pendingRecord: {
    resolve: (val: string | null) => void;
    timer: NodeJS.Timeout;
    heldStandaloneMod: number | null;
  } | null = null;

  constructor(
    settings: LimeSettings,
    callbacks: {
      onTriggerStart: (kind: 'dictate' | 'ask') => void;
      onTriggerStop: (kind: 'dictate' | 'ask') => void;
      onTriggerLatched?: (kind: 'dictate' | 'ask') => void;
      onTriggerCancel?: () => void;
    }
  ) {
    this.dictateSpec = parseHotkey(settings.dictateHotkey);
    this.askSpec = parseHotkey(settings.askHotkey);
    this.mode = settings.hotkeyMode;
    this.onTriggerStart = callbacks.onTriggerStart;
    this.onTriggerStop = callbacks.onTriggerStop;
    this.onTriggerLatched = callbacks.onTriggerLatched;
    this.onTriggerCancel = callbacks.onTriggerCancel;
  }

  updateConfig(settings: LimeSettings): void {
    this.dictateSpec = parseHotkey(settings.dictateHotkey);
    this.askSpec = parseHotkey(settings.askHotkey);
    this.mode = settings.hotkeyMode;
  }

  forceReset(): void {
    this.activeKind = null;
    this.latched = false;
    this.activeStartedAtMs = 0;
  }

  recordNextKey(timeoutMs = 10000): Promise<string | null> {
    this.cancelRecord();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingRecord) {
          this.pendingRecord = null;
          resolve(null);
        }
      }, timeoutMs);
      this.pendingRecord = { resolve, timer, heldStandaloneMod: null };
    });
  }

  cancelRecord(): void {
    if (!this.pendingRecord) return;
    clearTimeout(this.pendingRecord.timer);
    const { resolve } = this.pendingRecord;
    this.pendingRecord = null;
    resolve(null);
  }

  private finishRecord(value: string | null): void {
    if (!this.pendingRecord) return;
    clearTimeout(this.pendingRecord.timer);
    const { resolve } = this.pendingRecord;
    this.pendingRecord = null;
    resolve(value);
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    uIOhook.on('keydown', (ev) => {
      if (STANDALONE_MOD_CODES.has(ev.keycode)) {
        this.heldMods.add(ev.keycode);
      }

      // 1. Live Hotkey Recording mode (supports Lemokey L3 F13-F24 / custom keycodes & macro chords)
      if (this.pendingRecord) {
        if (ev.keycode === UiohookKey.Escape) {
          this.finishRecord(null);
          return;
        }
        if (STANDALONE_MOD_CODES.has(ev.keycode)) {
          this.pendingRecord.heldStandaloneMod = ev.keycode;
          return;
        }
        this.pendingRecord.heldStandaloneMod = null;
        this.finishRecord(formatHotkeyEvent(ev, this.heldMods));
        return;
      }

      // 2. Escape always aborts an active capture cleanly
      if (ev.keycode === UiohookKey.Escape && this.activeKind) {
        this.activeKind = null;
        this.latched = false;
        this.activeStartedAtMs = 0;
        this.onTriggerCancel?.();
        return;
      }

      // 3. Normal Dictate / Ask matching
      let matched: 'dictate' | 'ask' | null = null;
      if (matchesHotkeyDown(this.askSpec, ev, this.heldMods)) matched = 'ask';
      else if (matchesHotkeyDown(this.dictateSpec, ev, this.heldMods)) matched = 'dictate';
      if (!matched) return;

      if (this.mode === 'toggle' || this.latched) {
        if (this.activeKind === matched) {
          const prev = this.activeKind;
          this.activeKind = null;
          this.latched = false;
          this.activeStartedAtMs = 0;
          this.onTriggerStop(prev);
        } else if (!this.activeKind) {
          this.activeKind = matched;
          this.latched = false;
          this.activeStartedAtMs = Date.now();
          this.onTriggerStart(matched);
        }
      } else {
        if (!this.activeKind) {
          this.activeKind = matched;
          this.latched = false;
          this.activeStartedAtMs = Date.now();
          this.onTriggerStart(matched);
        }
      }
    });

    uIOhook.on('keyup', (ev) => {
      if (STANDALONE_MOD_CODES.has(ev.keycode)) {
        this.heldMods.delete(ev.keycode);
      }

      // Allow recording a standalone modifier key (like RightAlt or RightCtrl) on release
      if (this.pendingRecord && this.pendingRecord.heldStandaloneMod === ev.keycode) {
        this.finishRecord(keycodeToName(ev.keycode));
        return;
      }

      if (this.mode !== 'hold' || !this.activeKind || this.latched) return;
      const spec = this.activeKind === 'ask' ? this.askSpec : this.dictateSpec;
      if (spec.keycodes.includes(ev.keycode) || isRequiredModifierReleased(spec, ev.keycode)) {
        const heldMs = Date.now() - this.activeStartedAtMs;
        if (shouldLatchOnRelease(this.mode, heldMs)) {
          // Quick tap or Lemokey L3 QMK macro pulse (<360ms): latch open until pressed again, ✓ clicked, or Esc
          this.latched = true;
          this.onTriggerLatched?.(this.activeKind);
          return;
        }
        const prev = this.activeKind;
        this.activeKind = null;
        this.latched = false;
        this.activeStartedAtMs = 0;
        this.onTriggerStop(prev);
      }
    });

    try {
      uIOhook.start();
    } catch {
      this.started = false;
    }
  }

  stop(): void {
    this.cancelRecord();
    if (!this.started) return;
    this.started = false;
    try {
      uIOhook.stop();
    } catch {
      // ignore
    }
  }
}
