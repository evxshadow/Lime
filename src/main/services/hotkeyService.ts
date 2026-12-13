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

const KEY_NAME_MAP: Record<string, number> = {
  rightalt: UiohookKey.AltRight,
  ralt: UiohookKey.AltRight,
  leftalt: UiohookKey.Alt,
  rightctrl: UiohookKey.CtrlRight,
  rctrl: UiohookKey.CtrlRight,
  leftctrl: UiohookKey.Ctrl,
  rightshift: UiohookKey.ShiftRight,
  space: UiohookKey.Space,
  tab: UiohookKey.Tab,
  enter: UiohookKey.Enter,
  escape: UiohookKey.Escape,
  backquote: UiohookKey.Backquote,
  f1: UiohookKey.F1,
  f2: UiohookKey.F2,
  f3: UiohookKey.F3,
  f4: UiohookKey.F4,
  f5: UiohookKey.F5,
  f6: UiohookKey.F6,
  f7: UiohookKey.F7,
  f8: UiohookKey.F8,
  f9: UiohookKey.F9,
  f10: UiohookKey.F10,
  f11: UiohookKey.F11,
  f12: UiohookKey.F12,
  a: UiohookKey.A,
  b: UiohookKey.B,
  c: UiohookKey.C,
  d: UiohookKey.D,
  e: UiohookKey.E,
  f: UiohookKey.F,
  g: UiohookKey.G,
  h: UiohookKey.H,
  i: UiohookKey.I,
  j: UiohookKey.J,
  k: UiohookKey.K,
  l: UiohookKey.L,
  m: UiohookKey.M,
  n: UiohookKey.N,
  o: UiohookKey.O,
  p: UiohookKey.P,
  q: UiohookKey.Q,
  r: UiohookKey.R,
  s: UiohookKey.S,
  t: UiohookKey.T,
  u: UiohookKey.U,
  v: UiohookKey.V,
  w: UiohookKey.W,
  x: UiohookKey.X,
  y: UiohookKey.Y,
  z: UiohookKey.Z,
};

export function parseHotkey(spec: string): ParsedHotkey {
  const parts = spec
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);

  if (parts.length === 1 && KEY_NAME_MAP[parts[0]] !== undefined) {
    const code = KEY_NAME_MAP[parts[0]];
    const isMod =
      code === UiohookKey.AltRight ||
      code === UiohookKey.Alt ||
      code === UiohookKey.CtrlRight ||
      code === UiohookKey.Ctrl ||
      code === UiohookKey.ShiftRight;
    return {
      raw: spec,
      keycodes: [code],
      ctrl: false,
      shift: false,
      alt: false,
      meta: false,
      isStandaloneModifier: isMod,
    };
  }

  let ctrl = false;
  let shift = false;
  let alt = false;
  let meta = false;
  const keycodes: number[] = [];

  for (const part of parts) {
    if (part === 'ctrl' || part === 'control') ctrl = true;
    else if (part === 'shift') shift = true;
    else if (part === 'alt') alt = true;
    else if (part === 'meta' || part === 'win' || part === 'super') meta = true;
    else if (KEY_NAME_MAP[part] !== undefined) keycodes.push(KEY_NAME_MAP[part]);
  }

  return { raw: spec, keycodes, ctrl, shift, alt, meta, isStandaloneModifier: false };
}

export function matchesHotkeyDown(spec: ParsedHotkey, ev: UiohookKeyboardEvent): boolean {
  if (spec.keycodes.length === 0) return false;
  if (!spec.keycodes.includes(ev.keycode)) return false;
  if (spec.isStandaloneModifier) {
    return !ev.ctrlKey && !ev.shiftKey && !ev.metaKey;
  }
  return (
    Boolean(ev.ctrlKey) === spec.ctrl &&
    Boolean(ev.shiftKey) === spec.shift &&
    Boolean(ev.altKey) === spec.alt &&
    Boolean(ev.metaKey) === spec.meta
  );
}

export class HotkeyService {
  private started = false;
  private dictateSpec: ParsedHotkey;
  private askSpec: ParsedHotkey;
  private mode: HotkeyMode = 'hold';
  private activeKind: 'dictate' | 'ask' | null = null;
  private onTriggerStart: (kind: 'dictate' | 'ask') => void;
  private onTriggerStop: (kind: 'dictate' | 'ask') => void;

  constructor(
    settings: LimeSettings,
    callbacks: {
      onTriggerStart: (kind: 'dictate' | 'ask') => void;
      onTriggerStop: (kind: 'dictate' | 'ask') => void;
    }
  ) {
    this.dictateSpec = parseHotkey(settings.dictateHotkey);
    this.askSpec = parseHotkey(settings.askHotkey);
    this.mode = settings.hotkeyMode;
    this.onTriggerStart = callbacks.onTriggerStart;
    this.onTriggerStop = callbacks.onTriggerStop;
  }

  updateConfig(settings: LimeSettings): void {
    this.dictateSpec = parseHotkey(settings.dictateHotkey);
    this.askSpec = parseHotkey(settings.askHotkey);
    this.mode = settings.hotkeyMode;
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    uIOhook.on('keydown', (ev) => {
      let matched: 'dictate' | 'ask' | null = null;
      if (matchesHotkeyDown(this.askSpec, ev)) matched = 'ask';
      else if (matchesHotkeyDown(this.dictateSpec, ev)) matched = 'dictate';
      if (!matched) return;

      if (this.mode === 'toggle') {
        if (this.activeKind === matched) {
          const prev = this.activeKind;
          this.activeKind = null;
          this.onTriggerStop(prev);
        } else if (!this.activeKind) {
          this.activeKind = matched;
          this.onTriggerStart(matched);
        }
      } else {
        // Hold-to-talk mode: ignore key-repeat while already active
        if (!this.activeKind) {
          this.activeKind = matched;
          this.onTriggerStart(matched);
        }
      }
    });

    uIOhook.on('keyup', (ev) => {
      if (this.mode !== 'hold' || !this.activeKind) return;
      const spec = this.activeKind === 'ask' ? this.askSpec : this.dictateSpec;
      if (spec.keycodes.includes(ev.keycode)) {
        const prev = this.activeKind;
        this.activeKind = null;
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
    if (!this.started) return;
    this.started = false;
    try {
      uIOhook.stop();
    } catch {
      // ignore
    }
  }
}
