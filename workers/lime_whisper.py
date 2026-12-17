#!/usr/bin/env python3
"""
Lime Local GPU Speech Worker (Dual-GPU CUDA)
- Runs on demand and EXITS immediately on completion so Windows/CUDA releases 100% of VRAM.
- Mode `fast`: GPU 0 faster-whisper large-v3-turbo (or large-v3) for instant dictation & WhatsApp voice notes.
- Mode `meeting`: Dual-GPU parallel execution:
    * GPU 0 (cuda:0): faster-whisper large-v3 (float16, auto EN+HE, glossary, anti-hallucination)
    * GPU 1 (cuda:1): pyannote/speaker-diarization-community-1 (VBx + exclusive_speaker_diarization)
    * Built-in Audio Health Check (flags muted loopback / one-sided capture immediately)
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path
import numpy as np

# Pre-wire CUDA 12 DLLs for faster-whisper / CTranslate2 if present under user cache
for cache_name in ("lime", "watch"):
    for sub in ("cublas", "cudnn"):
        dll_dir = str(Path.home() / ".cache" / cache_name / "cuda12_dlls" / "nvidia" / sub / "bin")
        if os.path.isdir(dll_dir):
            os.add_dll_directory(dll_dir)
            os.environ["PATH"] = dll_dir + os.pathsep + os.environ.get("PATH", "")


def _load_domain_fixes() -> list[tuple[re.Pattern[str], str]]:
    appdata = os.environ.get("APPDATA", "")
    if not appdata:
        return []
    fixes_path = Path(appdata) / "lime" / "domain_fixes.json"
    if not fixes_path.is_file():
        return []
    try:
        entries = json.loads(fixes_path.read_text(encoding="utf-8"))
        out: list[tuple[re.Pattern[str], str]] = []
        for entry in entries:
            flags = re.I if "i" in str(entry.get("flags", "")).lower() else 0
            out.append((re.compile(str(entry["pattern"]), flags), str(entry["replace"])))
        return out
    except Exception:
        return []


DOMAIN_FIXES = _load_domain_fixes()


def clean_domain_terms(text: str) -> str:
    for pat, repl in DOMAIN_FIXES:
        text = pat.sub(repl, text)
    return text


def get_hf_token() -> str | None:
    for key in ("HF_TOKEN", "HUGGINGFACE_HUB_TOKEN"):
        if os.environ.get(key):
            return os.environ[key].strip()
    tok = Path.home() / ".cache" / "huggingface" / "token"
    if tok.is_file():
        val = tok.read_text(encoding="utf-8").strip()
        if val:
            return val
    return None


def convert_to_16k_mono_wav(input_path: str, wav_path: str) -> None:
    cmd = [
        "ffmpeg", "-y", "-i", input_path,
        "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav_path,
    ]
    res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg conversion failed: {res.stderr[-400:]}")


def load_wav_float32(wav_path: str) -> tuple[np.ndarray, int, float]:
    with wave.open(wav_path, "rb") as wf:
        sr = wf.getframerate()
        n = wf.getnframes()
        ch = wf.getnchannels()
        raw = np.frombuffer(wf.readframes(n), dtype=np.int16).astype(np.float32) / 32768.0
        if ch > 1:
            raw = raw.reshape(-1, ch).mean(axis=1)
    dur = (len(raw) / sr) if sr > 0 else 0.0
    return raw, sr, dur


def compute_audio_health(audio: np.ndarray, duration_sec: float, segs: list[dict]) -> dict:
    rms = float(np.sqrt(np.mean(audio ** 2))) if len(audio) > 0 else 0.0
    rms_db = float(20.0 * np.log10(max(rms, 1e-7)))
    speech_sec = sum(max(0.0, float(s["end"]) - float(s["start"])) for s in segs)
    coverage = (speech_sec / duration_sec * 100.0) if duration_sec > 0 else 0.0

    silent_gaps = 0
    prev_end = 0.0
    for s in segs:
        gap = float(s["start"]) - prev_end
        if gap >= 20.0:
            silent_gaps += 1
        prev_end = max(prev_end, float(s["end"]))
    if duration_sec - prev_end >= 20.0:
        silent_gaps += 1

    warnings: list[str] = []
    if duration_sec >= 60.0 and coverage < 25.0:
        warnings.append(
            f"Low speech coverage ({coverage:.1f}%). Remote/system audio may be missing — check Windows output device (e.g., SteelSeries Sonar Gaming vs Chat)."
        )
    if duration_sec >= 90.0 and silent_gaps >= 3:
        warnings.append(
            f"Detected {silent_gaps} silent gaps >=20s — one side of the call may not have been captured."
        )
    if rms_db < -42.0 and duration_sec >= 5.0:
        warnings.append(f"Very quiet audio level ({rms_db:.1f} dB RMS). Check microphone/loopback volume.")

    return {
        "ok": len(warnings) == 0,
        "warnings": warnings,
        "speechCoveragePct": round(coverage, 1),
        "durationSec": round(duration_sec, 1),
        "rmsDb": round(rms_db, 1),
        "silentGapsOver20s": silent_gaps,
    }


def pick_freest_gpu() -> int:
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=index,memory.free", "--format=csv,noheader,nounits"],
            text=True,
            timeout=5,
        )
        best_idx, best_free = 0, -1
        for line in out.strip().splitlines():
            parts = [p.strip() for p in line.split(",")]
            if len(parts) == 2:
                idx, free_mb = int(parts[0]), int(parts[1])
                if free_mb > best_free:
                    best_idx, best_free = idx, free_mb
        return best_idx
    except Exception:
        return 0


def run_whisper(audio: np.ndarray, model_name: str, lang: str | None, glossary: str, device_index: int = 0):
    t0 = time.time()
    from faster_whisper import WhisperModel

    model = WhisperModel(model_name, device="cuda", device_index=device_index, compute_type="float16")
    raw_segs, info = model.transcribe(
        audio,
        language=lang,
        beam_size=5,
        initial_prompt=glossary or None,
        condition_on_previous_text=False,
        vad_filter=True,
        vad_parameters=dict(min_silence_duration_ms=400),
        no_speech_threshold=0.6,
        compression_ratio_threshold=2.2,
        log_prob_threshold=-1.0,
        repetition_penalty=1.18,
        no_repeat_ngram_size=3,
        hallucination_silence_threshold=1.5,
    )
    segs = [
        {"start": round(float(s.start), 2), "end": round(float(s.end), 2), "text": clean_domain_terms(s.text.strip())}
        for s in raw_segs
        if s.text and s.text.strip()
    ]
    del model
    return segs, info, time.time() - t0


def run_pyannote_turns(audio: np.ndarray, sr: int, hf_token: str, gpu_index: int = 1):
    t0 = time.time()
    import torch
    from pyannote.audio import Pipeline

    model_id = "pyannote/speaker-diarization-community-1"
    try:
        pipeline = Pipeline.from_pretrained(model_id, token=hf_token)
    except TypeError:
        pipeline = Pipeline.from_pretrained(model_id, use_auth_token=hf_token)

    device_used = "cpu"
    if torch.cuda.is_available():
        idx = gpu_index if gpu_index < torch.cuda.device_count() else 0
        pipeline.to(torch.device(f"cuda:{idx}"))
        device_used = f"cuda:{idx}"

    waveform = torch.from_numpy(audio).unsqueeze(0)
    diar_out = pipeline({"waveform": waveform, "sample_rate": sr})
    annotation = getattr(diar_out, "exclusive_speaker_diarization", None) or getattr(
        diar_out, "speaker_diarization", diar_out
    )
    turns = [(float(turn.start), float(turn.end), str(speaker)) for turn, _, speaker in annotation.itertracks(yield_label=True)]
    del pipeline
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    return turns, device_used, time.time() - t0


def align_turns_to_segs(turns: list[tuple[float, float, str]], segs: list[dict]) -> tuple[list[dict], list[str]]:
    if not turns:
        out = [{**s, "speaker": "SPEAKER_00"} for s in segs]
        return out, (["SPEAKER_00"] if segs else [])

    order_map: dict[str, str] = {}
    out: list[dict] = []
    for s in segs:
        s0, s1 = s["start"], s["end"]
        best_spk, best_ov = None, 0.0
        for t0, t1, spk in turns:
            ov = max(0.0, min(s1, t1) - max(s0, t0))
            if ov > best_ov:
                best_ov, best_spk = ov, spk
        if best_spk is None:
            mid = 0.5 * (s0 + s1)
            best_spk = min(turns, key=lambda x: abs(0.5 * (x[0] + x[1]) - mid))[2]
        if best_spk not in order_map:
            order_map[best_spk] = f"SPEAKER_{len(order_map):02d}"
        out.append({**s, "speaker": order_map[best_spk]})
    return out, list(order_map.values())


def fmt_ts(sec: float) -> str:
    total = max(0, int(sec))
    h, rem = divmod(total, 3600)
    m, s = divmod(rem, 60)
    return f"{h:02d}:{m:02d}:{s:02d}" if h > 0 else f"{m:02d}:{s:02d}"


def build_transcript_markdown(title: str, duration_sec: float, language: str, segs: list[dict], health: dict) -> str:
    lines = [
        f"# {title} — Full Transcript",
        "",
        f"- **Duration:** {fmt_ts(duration_sec)} ({duration_sec:.1f}s)",
        f"- **Detected Language:** {language}",
        f"- **Segments:** {len(segs)}",
        f"- **Audio Health:** {'OK' if health['ok'] else 'WARNING'} (speech coverage {health['speechCoveragePct']}%, RMS {health['rmsDb']} dB)",
    ]
    if health["warnings"]:
        lines.append("")
        lines.append("> [!WARNING]")
        for w in health["warnings"]:
            lines.append(f"> {w}")
    lines.extend(["", "---", ""])

    last_spk = None
    for s in segs:
        spk = s.get("speaker", "SPEAKER_00")
        ts = fmt_ts(s["start"])
        if spk != last_spk:
            lines.append(f"\n**{spk}** `[{ts}]`")
            last_spk = spk
        lines.append(s["text"])
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Lime Local GPU Speech Worker")
    parser.add_argument("--mode", choices=["fast", "meeting"], required=True)
    parser.add_argument("--input", required=True, help="Path to audio/video file")
    parser.add_argument("--model", default="large-v3-turbo", help="Whisper model for fast mode")
    parser.add_argument("--language", default="", help="Optional ISO language code (empty = auto EN+HE)")
    parser.add_argument("--glossary", default="", help="Optional initial prompt glossary")
    parser.add_argument("--title", default="Meeting", help="Meeting title for markdown transcript")
    parser.add_argument("--transcript-out", default="", help="Optional output markdown file path")
    parser.add_argument("--no-diarize", action="store_true", help="Skip pyannote diarization")
    args = parser.parse_args()

    t_start = time.time()
    lang = args.language.strip() or None
    input_path = args.input

    tmp_wav = None
    try:
        # Use WAV directly if already 16kHz mono PCM, otherwise convert via ffmpeg
        use_wav = input_path
        needs_convert = True
        if input_path.lower().endswith(".wav"):
            try:
                with wave.open(input_path, "rb") as wf:
                    if wf.getframerate() == 16000 and wf.getnchannels() == 1 and wf.getsampwidth() == 2:
                        needs_convert = False
            except Exception:
                needs_convert = True

        if needs_convert:
            fd, tmp_wav = tempfile.mkstemp(prefix="lime_audio_", suffix=".wav")
            os.close(fd)
            convert_to_16k_mono_wav(input_path, tmp_wav)
            use_wav = tmp_wav

        audio, sr, duration_sec = load_wav_float32(use_wav)
        if duration_sec < 0.15:
            print(json.dumps({
                "ok": True,
                "text": "",
                "language": "unknown",
                "durationSec": round(duration_sec, 2),
                "segments": [],
                "speakers": [],
                "audioHealth": compute_audio_health(audio, duration_sec, []),
                "elapsedSec": round(time.time() - t_start, 2),
            }))
            return 0

        if args.mode == "fast":
            best_gpu = pick_freest_gpu()
            segs, info, w_sec = run_whisper(audio, args.model, lang, args.glossary, device_index=best_gpu)
            segs = [s for s in segs if re.search(r"[0-9A-Za-z\u0590-\u05FF]", s["text"])]
            full_text = " ".join(s["text"] for s in segs).strip()
            health = compute_audio_health(audio, duration_sec, segs)
            print(json.dumps({
                "ok": True,
                "text": full_text,
                "language": getattr(info, "language", "unknown"),
                "durationSec": round(duration_sec, 2),
                "segments": segs,
                "speakers": [],
                "audioHealth": health,
                "elapsedSec": round(time.time() - t_start, 2),
                "whisperSec": round(w_sec, 2),
            }, ensure_ascii=False))
            return 0

        # Meeting mode: Dual-GPU parallel Whisper large-v3 (GPU 0) + pyannote community-1 (GPU 1)
        hf_token = None if args.no_diarize else get_hf_token()
        diarize_error = None
        turns: list[tuple[float, float, str]] = []
        diar_sec = 0.0

        if hf_token:
            with ThreadPoolExecutor(max_workers=2) as pool:
                fut_w = pool.submit(run_whisper, audio, "large-v3", lang, args.glossary, 0)
                fut_d = pool.submit(run_pyannote_turns, audio, sr, hf_token, 1)
                segs, info, w_sec = fut_w.result()
                try:
                    turns, _dev, diar_sec = fut_d.result()
                except Exception as exc:
                    diarize_error = str(exc)
        else:
            segs, info, w_sec = run_whisper(audio, "large-v3", lang, args.glossary, device_index=0)

        aligned, speakers = align_turns_to_segs(turns, segs)
        health = compute_audio_health(audio, duration_sec, aligned)
        detected_lang = getattr(info, "language", "unknown")
        transcript_md = build_transcript_markdown(args.title, duration_sec, detected_lang, aligned, health)

        if args.transcript_out:
            out_path = Path(args.transcript_out)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(transcript_md, encoding="utf-8")

        print(json.dumps({
            "ok": True,
            "text": " ".join(s["text"] for s in aligned).strip(),
            "language": detected_lang,
            "durationSec": round(duration_sec, 2),
            "segments": aligned,
            "speakers": speakers,
            "audioHealth": health,
            "transcriptMdPath": args.transcript_out or None,
            "diarizeError": diarize_error,
            "elapsedSec": round(time.time() - t_start, 2),
            "whisperSec": round(w_sec, 2),
            "diarizeSec": round(diar_sec, 2),
        }, ensure_ascii=False))
        return 0
    finally:
        if tmp_wav and os.path.exists(tmp_wav):
            try:
                os.remove(tmp_wav)
            except OSError:
                pass


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as err:
        print(json.dumps({"ok": False, "error": str(err)}), file=sys.stderr)
        sys.exit(1)
