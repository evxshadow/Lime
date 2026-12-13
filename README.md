# Lime — 100% Local Voice AI, Meetings, Agent Chats & WhatsApp Bridge

**Lime** is a 100% local Windows Electron desktop app built for local NVIDIA CUDA GPUs. Zero cloud accounts, zero telemetry, zero subscriptions.

## Core Capabilities
- **Zero-VRAM Instant Capture & Global Hotkeys (`uiohook-napi` + `koffi`):**
  - Default **Dictate**: Hold `RightAlt` -> transcribe via `faster-whisper large-v3-turbo` (EN+HE) on your freest RTX 3080 -> auto-paste (`Ctrl+V`) while preserving clipboard -> immediately release VRAM.
  - Default **Ask Lime + Screen**: Hold `Ctrl+Shift+Space` -> snapshots foreground window + display screenshot immediately (~10–40 ms, 0% VRAM) -> runs local Ollama Vision/LLM -> shows floating response card with Paste / Copy / Chat -> immediately unloads VRAM.
- **Automatic Meeting Recorder & Dual-GPU Pipeline:**
  - Auto-detects Zoom, Microsoft Teams, Webex, Discord, WhatsApp, and browser calls via Windows Microphone ConsentStore -> pops up a floating **Start** pill.
  - Captures dual-channel Mic + Windows WASAPI system loopback audio into a crash-safe streaming WAV with live **MIC / SYS** meters.
  - Clicking **Stop** automatically runs Dual-GPU parallel **Whisper `large-v3` (GPU 0, EN+HE + Deal Glossary) + `pyannote/speaker-diarization-community-1` (GPU 1)** + Audio Health Check -> generates clean shareable Notes & Summary (`qwen3.8:27b`), Full Transcript, `.docx` export, updates `00_MASTER_INDEX.md`, and **evicts all GPU models back to 0 MiB VRAM**.
- **Agent Chats & Configurable Artifacts Folder:**
  - Multi-conversation local chat with all Ollama models configured in your local Ollama library, screen/file attachments, and one-click **Save to Artifacts**.
  - Choose any **Artifacts Folder** and **Meetings Folder** in Settings via native Windows folder picker.
- **Local WhatsApp Bridge + Contact Policies:**
  - Pair locally via QR code (`%APPDATA%\lime\whatsapp-auth`).
  - Forward voice notes or message yourself ("Message Yourself") -> local GPU transcription + TL;DR -> auto-unloads VRAM.
  - Hard **Contact Policy Safety Lock**: defaults to **Owner Self-Chat Only**; groups/broadcasts are always blocked; optional per-contact whitelist (`Off` / `Transcribe Voice Only` / `Full AI Assistant`).

## Commands
```powershell
npm test             # Run unit test suite (Vitest)
npm run typecheck    # TypeScript strict check (renderer + electron main)
npm run build        # Compile Electron main/preload + Vite renderer
npm start            # Launch Lime locally
npm run pack:installer # Build Windows installer (release/Lime Setup 1.0.0.exe) + unpacked app
```
