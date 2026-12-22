<div align="center">

<img src="resources/lime.png" alt="Lime logo" width="84" />

# Lime

**100% Local GPU Voice Dictation, Screen-Aware Ask AI, and Dual-GPU Meeting Notes for Windows.**

[![Latest Release](https://img.shields.io/badge/release-v2.3.0-d4f56e?style=flat-square&labelColor=18191c)](https://github.com/evxshadow/Lime/releases/tag/v2.3.0)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-2a2b30?style=flat-square&labelColor=18191c)](https://github.com/evxshadow/Lime/releases)
[![Inference](https://img.shields.io/badge/inference-100%25%20Local%20CUDA-2a2b30?style=flat-square&labelColor=18191c)](#architecture)
[![License: MIT](https://img.shields.io/badge/license-MIT-2a2b30?style=flat-square&labelColor=18191c)](LICENSE)

</div>

---

Lime replaces cloud voice dictation, screen assistants, and meeting notetakers with a local-first Windows Electron app powered by **faster-whisper**, **pyannote.audio**, and **Ollama**. Audio stays on disk, models run on your NVIDIA GPUs on demand, and VRAM unloads back to `0 MiB` as soon as each job completes.

<p align="center">
  <img src="docs/screenshots/home-light.png" alt="Lime Home Dashboard — Light Mode" width="85%" />
  <br>
  <img src="docs/screenshots/home-dark.png" alt="Lime Home Dashboard — Dark Mode" width="85%" />
</p>
---

## Core Capabilities

| Capability | How It Works |
| :--- | :--- |
| **Instant Dictation** | Hold `RightAlt` (or tap `<360 ms` to latch) or bind any macro key (`F13–F24`, `Key#`) via `uiohook-napi`. Speech transcribes locally with `faster-whisper large-v3-turbo` and auto-pastes into the active app while preserving your clipboard. |
| **Ask AI (+ Screen)** | Hold `Ctrl+Shift+Space` (with optional screen capture toggle). Snapshots the foreground window text or screen in `~10–40 ms` at `0%` VRAM, queries Ollama vision/chat models, and renders a floating card with Copy, Paste, and follow-up Chat actions. |
| **Auto Meeting Recorder** | Monitors Zoom, Microsoft Teams, Webex, Discord, WhatsApp, and Phone Link via Windows Microphone ConsentStore. Captures synchronized microphone + WASAPI loopback audio into a crash-safe streaming WAV. |
| **Dual-GPU Meeting Pipeline** | On Stop, runs `faster-whisper large-v3` (`cuda:0`) and `pyannote/speaker-diarization-community-1` (`cuda:1`) in parallel, performs an Audio Health Check, generates structured Markdown notes + `.docx` via Ollama, renames the chronological folder cleanly on disk, and unloads all VRAM. |
| **Personalization Engine** | Match dictations and rewrites to the active app across 4 writing-style rooms (`Personal`, `Work`, `Email`, `Other`) with drag-and-drop app assignment, toggleable Custom Instructions, and a custom Dictionary & glossary. |
| **Local WhatsApp Bridge** | Optional Baileys QR integration with an owner-first safety lock (**Self-Chat Only** by default; groups blocked; optional whitelist tiers for voice-only transcription or assistant replies). |

---

## Interface Gallery

<details open>
<summary><strong>Meetings Triage, Structured Summaries & Personalization</strong></summary>

<br />

| Meetings List & Live Processing | Meeting Summary, Speakers & Export |
| :---: | :---: |
| <img src="docs/screenshots/meetings.png" alt="Meetings list view" width="100%" /> | <img src="docs/screenshots/meeting-detail.png" alt="Meeting detail summary view" width="100%" /> |
| Chronological grouping, project tabs, non-destructive archive/restore from folder, and highlighted `PROCESSING` state. | Single-canvas `SUMMARY \| TRANSCRIPT \| NOTES` workspace with inline speaker renaming, model rewrite + cancel, folder link, and `.docx` export. |

<br />

<p align="center">
  <img src="docs/screenshots/personalization.png" alt="Personalization writing styles and app detection" width="92%" />
</p>

</details>

---

## Architecture

```mermaid
flowchart LR
    HK["Global Hotkeys<br/>(uiohook-napi + koffi)"] -->|"Dictate / Ask"| WA["Audio Capture<br/>(Mic + WASAPI Loopback)"]
    MD["Call Detector<br/>(Windows ConsentStore)"] -->|"Prompt Pill"| WA
    WA -->|"Streaming WAV"| GP["GPU Lease Queue"]
    GP -->|"cuda:0"| WH["faster-whisper<br/>(large-v3 / turbo)"]
    GP -->|"cuda:1"| PY["pyannote community-1<br/>(Diarization)"]
    WH --> OL["Ollama Runtime<br/>(Notes, Chat, Vision)"]
    PY --> OL
    OL -->|"0 MiB Idle"| UL["Auto VRAM Unload"]
    OL -->|"Markdown + .docx"| FS["SQLite + Chronological Folders"]
```

### Stack

- **Desktop Shell:** Electron 35, React 19, TypeScript, Tailwind CSS v4
- **Native Windows Hooks:** `uiohook-napi` (global hotkeys, including `F13–F24` & tap-latch), `koffi` (Win32 clipboard & foreground window helpers)
- **Speech & Diarization:** Python worker running `faster-whisper` (`large-v3-turbo` / `large-v3`) and `pyannote/speaker-diarization-community-1`
- **Local LLM & Vision:** Ollama REST API with configurable model roles (`Chat`, `Fast Rewrite`, `Vision`, `Meeting Notes`) and ComfyUI VRAM safety guard
- **Storage & Export:** Node built-in `node:sqlite`, chronological Markdown + WAV folders, OOXML `.docx` generation (`docx`), optional Baileys WhatsApp bridge

---

## Prerequisites & Quick Start

### System Requirements

- **OS:** Windows 10 / 11 (x64)
- **GPU:** NVIDIA GPU(s) with CUDA drivers (`nvidia-smi` available); dual-GPU setups parallelize Whisper (`cuda:0`) and pyannote (`cuda:1`) automatically
- **Runtime:** [Node.js 22+](https://nodejs.org/), [Ollama](https://ollama.com/), `ffmpeg` in `PATH`, and a Python environment with `faster-whisper`, `pyannote.audio`, and `numpy`

### Development & Build

```powershell
# 1. Install dependencies
npm install

# 2. Run typecheck and unit test suite
npm run typecheck
npm test

# 3. Start Electron + Vite in dev mode
npm run dev

# 4. Build production bundle and Windows NSIS installer
npm run build
npm run pack:installer
```

Installer artifacts output to `release/Lime Setup <version>.exe` and unpacked binaries to `release/win-unpacked/`.

> All user configuration, custom instructions, glossary terms, recordings, and optional phonetic overrides stay locally under `%APPDATA%\lime\` and your chosen output directories. You can customize Whisper term overrides via `%APPDATA%\lime\domain_fixes.json`.

---

## Version History

| Version | Release Highlights | Tag |
| :--- | :--- | :---: |
| **v2.3.0** | GPU-aware **Context Window Slider** (`Auto (Recommended)` + `4K → 64K` custom override), explicit `num_ctx` & `OLLAMA_CONTEXT_LENGTH` injection, **Map-Reduce hierarchical chunking** for arbitrarily long meetings (zero silent middle truncation), and one-click **Retry Summary** recovery on failed meetings. | [`v2.3.0`](https://github.com/evxshadow/Lime/releases/tag/v2.3.0) |
| **v2.2.0** | Auto-title chronological folder & file renaming on disk, vibrant lime accents in Dark mode, high-visibility yellow `PROCESSING` badge, decimal/timestamp fallback duration parser, and zero-PII showcase documentation. | [`v2.2.0`](https://github.com/evxshadow/Lime/releases/tag/v2.2.0) |
| **v2.1.0** | Sparkling Glass Light hero & Dark Glass hero art, elevated slate Dark surfaces, browse pickers for Ollama/Python paths, faster `1.5s` call detection, model rewrite confirmation + `AbortController` cancel, and `<360 ms` tap-latch pill. | [`v2.1.0`](https://github.com/evxshadow/Lime/releases/tag/v2.1.0) |
| **v2.0.0** | Editorial Light canvas redesign, collapsible 4-item sidebar, single-canvas Meetings workspace with diarized turns and speaker editor, Personalization rooms with drag-and-drop app mapping, and non-destructive archiving. | [`v2.0.0`](https://github.com/evxshadow/Lime/releases/tag/v2.0.0) |
| **v1.1.0** | Support for `F13–F24` programmable macro keys and raw keycodes, floating recording/ask notch improvements, CUDA DLL auto-discovery for `faster-whisper`, and custom generated hero artwork. | [`v1.1.0`](https://github.com/evxshadow/Lime/releases/tag/v1.1.0) |
| **v1.0.0** | Initial local release: instant voice dictation, screen-aware Ask AI, auto meeting detector + streaming dual-channel WAV recorder, Dual-GPU Whisper + pyannote pipeline, Ollama chats, artifacts browser, and WhatsApp bridge. | [`v1.0.0`](https://github.com/evxshadow/Lime/releases/tag/v1.0.0) |

---

## License

[MIT](LICENSE)
