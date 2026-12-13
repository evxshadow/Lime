import path from 'node:path';
import koffi from 'koffi';

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const INPUT_KEYBOARD = 1;
const KEYEVENTF_KEYUP = 0x0002;
const VK_CONTROL = 0x11;
const VK_V = 0x56;

interface Win32Bindings {
  GetForegroundWindow: () => number;
  GetWindowTextW: (hwnd: number, buf: Buffer, maxCount: number) => number;
  GetWindowThreadProcessId: (hwnd: number, pidOut: Uint32Array) => number;
  OpenProcess: (access: number, inherit: number, pid: number) => number;
  QueryFullProcessImageNameW: (handle: number, flags: number, buf: Buffer, sizeInOut: Uint32Array) => number;
  CloseHandle: (handle: number) => number;
  SendInput: (count: number, inputs: unknown[], size: number) => number;
  inputSize: number;
}

let cached: Win32Bindings | null = null;
let loadError: string | null = null;

function getBindings(): Win32Bindings | null {
  if (cached) return cached;
  if (loadError) return null;
  if (process.platform !== 'win32') return null;

  try {
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');

    // Exact x64 Windows INPUT struct layout (40 bytes total):
    // DWORD type (4) + 4 bytes alignment padding + union (32 bytes)
    const KEYBDINPUT = koffi.struct('LIME_KEYBDINPUT', {
      wVk: 'uint16',
      wScan: 'uint16',
      dwFlags: 'uint32',
      time: 'uint32',
      dwExtraInfo: 'uintptr_t',
      _pad0: 'uint64',
    });

    const INPUT = koffi.struct('LIME_INPUT', {
      type: 'uint32',
      _pad: 'uint32',
      ki: KEYBDINPUT,
    });

    const inputSize = koffi.sizeof(INPUT);

    cached = {
      GetForegroundWindow: user32.func('uintptr_t __stdcall GetForegroundWindow()'),
      GetWindowTextW: user32.func('int __stdcall GetWindowTextW(uintptr_t hWnd, void *lpString, int nMaxCount)'),
      GetWindowThreadProcessId: user32.func('uint32 __stdcall GetWindowThreadProcessId(uintptr_t hWnd, uint32 *lpdwProcessId)'),
      OpenProcess: kernel32.func('uintptr_t __stdcall OpenProcess(uint32 dwDesiredAccess, int bInheritHandle, uint32 dwProcessId)'),
      QueryFullProcessImageNameW: kernel32.func(
        'int __stdcall QueryFullProcessImageNameW(uintptr_t hProcess, uint32 dwFlags, void *lpExeName, uint32 *lpdwSize)'
      ),
      CloseHandle: kernel32.func('int __stdcall CloseHandle(uintptr_t hObject)'),
      SendInput: user32.func('uint32 __stdcall SendInput(uint32 cInputs, LIME_INPUT *pInputs, int cbSize)'),
      inputSize,
    };
    return cached;
  } catch (err) {
    loadError = String(err);
    return null;
  }
}

export interface ForegroundWindowInfo {
  hwnd: string;
  title: string;
  processId: number;
  appName: string;
}

export function getForegroundWindowInfo(): ForegroundWindowInfo {
  const b = getBindings();
  if (!b) {
    return { hwnd: '0', title: '', processId: 0, appName: '' };
  }
  try {
    const hwnd = b.GetForegroundWindow();
    if (!hwnd) {
      return { hwnd: '0', title: '', processId: 0, appName: '' };
    }

    const titleBuf = Buffer.alloc(1024);
    const len = b.GetWindowTextW(hwnd, titleBuf, 512);
    const title = len > 0 ? titleBuf.toString('utf16le', 0, len * 2).replace(/\0+$/, '') : '';

    const pidArr = new Uint32Array(1);
    b.GetWindowThreadProcessId(hwnd, pidArr);
    const processId = pidArr[0] ?? 0;

    let appName = '';
    if (processId > 0) {
      const proc = b.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, processId);
      if (proc) {
        try {
          const pathBuf = Buffer.alloc(1024);
          const sizeArr = new Uint32Array([512]);
          if (b.QueryFullProcessImageNameW(proc, 0, pathBuf, sizeArr) !== 0 && sizeArr[0] > 0) {
            const exePath = pathBuf.toString('utf16le', 0, sizeArr[0] * 2);
            appName = path.basename(exePath, path.extname(exePath));
          }
        } finally {
          b.CloseHandle(proc);
        }
      }
    }

    return { hwnd: String(hwnd), title, processId, appName };
  } catch {
    return { hwnd: '0', title: '', processId: 0, appName: '' };
  }
}

export function sendCtrlV(): boolean {
  const b = getBindings();
  if (!b) return false;

  const makeKey = (vk: number, up: boolean) => ({
    type: INPUT_KEYBOARD,
    _pad: 0,
    ki: {
      wVk: vk,
      wScan: 0,
      dwFlags: up ? KEYEVENTF_KEYUP : 0,
      time: 0,
      dwExtraInfo: 0,
      _pad0: 0,
    },
  });

  const events = [
    makeKey(VK_CONTROL, false),
    makeKey(VK_V, false),
    makeKey(VK_V, true),
    makeKey(VK_CONTROL, true),
  ];

  const sent = b.SendInput(events.length, events, b.inputSize);
  return sent === events.length;
}
