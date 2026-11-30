#!/usr/bin/env python3
"""SBA Music Studio 2 CPU audio production worker.

Consumes audio_production jobs from the existing music_render_jobs queue.
Inputs are storage references, never arbitrary URLs or local filesystem paths.
"""
from __future__ import annotations

import json
import logging
import os
import socket
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import quote

import librosa
import numpy as np
import requests
import soundfile as sf

LOG = logging.getLogger("sba-audio-production")
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper(),
                    format="%(asctime)s %(levelname)s %(message)s")

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SERVICE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
OUTPUT_BUCKET = os.getenv("MUSIC_OUTPUT_BUCKET", "music-studio-media")
POLL_SECONDS = max(2, int(os.getenv("QUEUE_POLL_SECONDS", "5")))
MAX_TRACKS = 16
MAX_DURATION_SECONDS = 900
WORKER_ID = f"{socket.gethostname()}-audio-{uuid.uuid4().hex[:8]}"
HTTP = requests.Session()
HEADERS = {"apikey": SERVICE_KEY, "Authorization": f"Bearer {SERVICE_KEY}"}


def rest(path: str) -> str:
    return f"{SUPABASE_URL}/rest/v1/{path.lstrip('/')}"


def rpc(name: str, body: dict[str, Any]) -> Any:
    response = HTTP.post(rest(f"rpc/{name}"), headers={**HEADERS, "Content-Type": "application/json"}, json=body, timeout=30)
    response.raise_for_status()
    return response.json()


def patch_job(job: dict[str, Any], values: dict[str, Any]) -> None:
    response = HTTP.patch(
        rest(f"music_render_jobs?id=eq.{quote(str(job['id']))}&claim_token=eq.{quote(str(job['claim_token']))}"),
        headers={**HEADERS, "Content-Type": "application/json", "Prefer": "return=minimal"},
        json=values, timeout=30,
    )
    response.raise_for_status()


def heartbeat(job: dict[str, Any], stage: str, progress: int, message: str) -> None:
    result = rpc("music_render_heartbeat", {
        "p_job_id": job["id"], "p_claim_token": job["claim_token"],
        "p_stage": stage, "p_progress": progress, "p_message": message,
    })
    if result is not True:
        raise RuntimeError("Audio worker lost its queue lease.")


def register_worker(current_job: str | None = None) -> None:
    body = {"worker_id": WORKER_ID, "last_seen_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "current_job_id": current_job,
            "info": {"runtime": "python+ffmpeg+librosa", "pool": "cpu_audio"}}
    response = HTTP.post(rest("music_render_workers?on_conflict=worker_id"),
                         headers={**HEADERS, "Content-Type": "application/json",
                                  "Prefer": "resolution=merge-duplicates,return=minimal"},
                         json=body, timeout=20)
    response.raise_for_status()


def download_track(track: dict[str, Any], destination: Path) -> None:
    bucket = str(track.get("bucket") or "")
    storage_path = str(track.get("storage_path") or "")
    if bucket not in {"music-studio-beats", "music-studio-media", "lesson-videos"}:
        raise ValueError("Track bucket is not an approved SBA music bucket.")
    if not storage_path or storage_path.startswith("/") or ".." in Path(storage_path).parts:
        raise ValueError("Track storage path is invalid.")
    url = f"{SUPABASE_URL}/storage/v1/object/{quote(bucket, safe='')}/{quote(storage_path, safe='/')}"
    response = HTTP.get(url, headers=HEADERS, timeout=180)
    response.raise_for_status()
    if not response.content or len(response.content) > 200 * 1024 * 1024:
        raise ValueError("Track is empty or exceeds the 200 MB processing limit.")
    destination.write_bytes(response.content)


def process_track(source: Path, target: Path, settings: dict[str, Any], target_bpm: float | None) -> tuple[np.ndarray, int, dict[str, Any]]:
    audio, sr = librosa.load(source, sr=44100, mono=False)
    if audio.ndim == 1:
        audio = np.vstack([audio, audio])
    if audio.shape[0] > 2:
        audio = audio[:2]
    original_duration = audio.shape[-1] / sr
    if original_duration > MAX_DURATION_SECONDS:
        raise ValueError("A source track exceeds the 15-minute limit.")

    detected_bpm = None
    supplied_bpm = settings.get("bpm")
    if isinstance(supplied_bpm, (int, float)) and 40 <= float(supplied_bpm) <= 240:
        detected_bpm = float(supplied_bpm)
    elif settings.get("auto_detect_bpm", False):
        detected_bpm = float(librosa.beat.tempo(y=librosa.to_mono(audio), sr=sr)[0])

    stretch_ratio = 1.0
    if target_bpm and detected_bpm and abs(target_bpm - detected_bpm) > 0.5:
        stretch_ratio = target_bpm / detected_bpm
        if not 0.85 <= stretch_ratio <= 1.18:
            raise ValueError("Requested tempo match exceeds the safe 18% stretch range.")
        audio = librosa.effects.time_stretch(audio, rate=stretch_ratio)

    pitch = float(settings.get("pitch_shift_semitones", 0) or 0)
    if pitch:
        if not -6 <= pitch <= 6:
            raise ValueError("Manual pitch shift must be between -6 and +6 semitones.")
        audio = librosa.effects.pitch_shift(audio, sr=sr, n_steps=pitch)

    gain_db = float(settings.get("gain_db", 0) or 0)
    if not -24 <= gain_db <= 12:
        raise ValueError("Track gain must be between -24 and +12 dB.")
    audio *= 10 ** (gain_db / 20.0)
    pan = float(settings.get("pan", 0) or 0)
    if not -1 <= pan <= 1:
        raise ValueError("Pan must be between -1 and +1.")
    if pan > 0:
        audio[0] *= 1 - pan
    elif pan < 0:
        audio[1] *= 1 + pan

    offset_ms = int(settings.get("offset_ms", 0) or 0)
    if abs(offset_ms) > 30000:
        raise ValueError("Track offset must be within +/-30 seconds.")
    if offset_ms > 0:
        audio = np.pad(audio, ((0, 0), (round(sr * offset_ms / 1000), 0)))
    elif offset_ms < 0:
        audio = audio[:, min(audio.shape[-1], round(sr * abs(offset_ms) / 1000)):]
    if audio.shape[-1] == 0:
        raise ValueError('Track offset removes the entire source audio.')

    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    if peak > 0.999:
        audio *= 0.999 / peak
    sf.write(target, audio.T, sr, subtype="PCM_24")
    return audio, sr, {"source_duration_seconds": round(original_duration, 3),
                       "output_duration_seconds": round(audio.shape[-1] / sr, 3),
                       "source_bpm": detected_bpm, "target_bpm": target_bpm,
                       "tempo_ratio": round(stretch_ratio, 5),
                       "pitch_shift_semitones": pitch, "gain_db": gain_db,
                       "offset_ms": offset_ms, "pan": pan, "sample_rate": sr}


def mix_tracks(processed: list[tuple[str, np.ndarray, int]], output: Path) -> dict[str, Any]:
    if not processed:
        raise ValueError("No audio tracks were provided.")
    sample_rate = processed[0][2]
    length = max(data.shape[-1] for _, data, _ in processed)
    mix = np.zeros((2, length), dtype=np.float64)
    for _, data, sr in processed:
        if sr != sample_rate:
            raise ValueError("Internal sample-rate mismatch.")
        mix[:, :data.shape[-1]] += data
    # Conservative headroom before loudness normalization.
    peak = float(np.max(np.abs(mix))) if mix.size else 0.0
    if peak > 0.90:
        mix *= 0.90 / peak
    sf.write(output, mix.T, sample_rate, subtype="PCM_24")
    return {"sample_rate": sample_rate, "channels": 2,
            "duration_seconds": round(length / sample_rate, 3),
            "pre_master_peak": round(float(np.max(np.abs(mix))), 6)}


def master_audio(source: Path, wav_out: Path, mp3_out: Path) -> dict[str, Any]:
    # EBU R128 loudness normalization with a conservative true-peak ceiling.
    command = ["ffmpeg", "-hide_banner", "-y", "-i", str(source), "-af",
               "loudnorm=I=-14:TP=-1.0:LRA=11:print_format=json",
               "-ar", "44100", "-ac", "2", "-c:a", "pcm_s24le", str(wav_out)]
    run = subprocess.run(command, capture_output=True, text=True, timeout=900)
    if run.returncode:
        raise RuntimeError(f"FFmpeg mastering failed: {run.stderr[-1200:]}")
    metadata: dict[str, Any] = {"target_lufs": -14, "true_peak_limit_db": -1.0, "mode": "single_pass_loudnorm"}
    marker = run.stderr.rfind("{")
    if marker >= 0:
        try:
            metadata["loudnorm"] = json.loads(run.stderr[marker:])
        except json.JSONDecodeError:
            pass
    encode = subprocess.run(["ffmpeg", "-hide_banner", "-y", "-i", str(wav_out),
                             "-codec:a", "libmp3lame", "-b:a", "320k", str(mp3_out)],
                            capture_output=True, text=True, timeout=900)
    if encode.returncode:
        raise RuntimeError(f"MP3 export failed: {encode.stderr[-1200:]}")
    return metadata


def upload(path: Path, storage_path: str, content_type: str) -> str:
    url = f"{SUPABASE_URL}/storage/v1/object/{quote(OUTPUT_BUCKET, safe='')}/{quote(storage_path, safe='/')}"
    with path.open('rb') as handle:
        response = HTTP.post(url, headers={**HEADERS, "Content-Type": content_type, "x-upsert": "true"},
                             data=handle, timeout=300)
    response.raise_for_status()
    return f"{SUPABASE_URL}/storage/v1/object/public/{quote(OUTPUT_BUCKET, safe='')}/{quote(storage_path, safe='/')}"


def keep_lease_alive(job: dict[str, Any], stop: threading.Event) -> None:
    # Long DSP operations can take several minutes. Keep the existing lease
    # and worker registry fresh independently of the processing thread.
    session = requests.Session()
    while not stop.wait(25):
        try:
            now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            response = session.post(rest("rpc/music_render_heartbeat"), headers={**HEADERS, "Content-Type": "application/json"},
                                    json={"p_job_id": job["id"], "p_claim_token": job["claim_token"],
                                          "p_stage": "audio_processing", "p_progress": None,
                                          "p_message": "Audio DSP is processing source tracks"}, timeout=20)
            response.raise_for_status()
            if response.json() is not True:
                LOG.error("Audio worker lease was lost for job %s", job["id"])
                return
            session.post(rest("music_render_workers?on_conflict=worker_id"),
                         headers={**HEADERS, "Content-Type": "application/json",
                                  "Prefer": "resolution=merge-duplicates,return=minimal"},
                         json={"worker_id": WORKER_ID, "last_seen_at": now, "current_job_id": job["id"],
                               "info": {"runtime": "python+ffmpeg+librosa", "pool": "cpu_audio"}},
                         timeout=20).raise_for_status()
        except Exception:
            LOG.exception("Audio worker keepalive failed for job %s", job["id"])


def run_job(job: dict[str, Any]) -> None:
    payload = job.get("payload") or {}
    tracks = payload.get("tracks") or []
    options = payload.get("options") or {}
    if not isinstance(tracks, list) or not 1 <= len(tracks) <= MAX_TRACKS:
        raise ValueError(f"Provide between 1 and {MAX_TRACKS} audio tracks.")
    target_bpm = options.get("target_bpm")
    if target_bpm is not None and not 40 <= float(target_bpm) <= 240:
        raise ValueError("Target BPM must be between 40 and 240.")
    register_worker(str(job["id"]))
    heartbeat(job, "downloading_tracks", 5, "Downloading source tracks")
    with tempfile.TemporaryDirectory(prefix="sba-audio-") as tmp:
        root = Path(tmp)
        processed: list[tuple[str, np.ndarray, int]] = []
        stems: list[dict[str, Any]] = []
        for index, track in enumerate(tracks):
            if not isinstance(track, dict):
                raise ValueError("Each track must be an object.")
            role = str(track.get("role") or f"track-{index + 1}")[:40]
            role = ''.join(ch if ch.isalnum() or ch in '-_' else '-' for ch in role).strip('-_') or f'track-{index + 1}'
            source = root / f"source-{index}.audio"
            stem = root / f"stem-{index}.wav"
            download_track(track, source)
            audio, sr, details = process_track(source, stem, track.get("settings") or {}, float(target_bpm) if target_bpm else None)
            processed.append((role, audio, sr))
            stem_path = f"music-audio/{job['id']}/stems/{index + 1}-{role}.wav"
            stems.append({"role": role, "storage_path": stem_path, "details": details, "_local": str(stem)})
            heartbeat(job, "processing_tracks", min(70, 10 + int((index + 1) / len(tracks) * 60)),
                      f"Processed {index + 1} of {len(tracks)} tracks")

        raw_mix = root / "mix-unmastered.wav"
        mix_meta = mix_tracks(processed, raw_mix)
        master_wav, mp3 = root / "master.wav", root / "master.mp3"
        mastering = master_audio(raw_mix, master_wav, mp3)
        heartbeat(job, "uploading_exports", 88, "Uploading master and stems")
        base = f"music-audio/{job['id']}"
        wav_path = f"{base}/master.wav"
        mp3_path = f"{base}/master.mp3"
        wav_url = upload(master_wav, wav_path, "audio/wav")
        mp3_url = upload(mp3, mp3_path, "audio/mpeg")
        public_stems = []
        for stem in stems:
            stem_url = upload(Path(stem["_local"]), stem["storage_path"], "audio/wav")
            public_stems.append({k: v for k, v in stem.items() if k != "_local"} | {"url": stem_url})
        patch_job(job, {
            "status": "completed", "stage": "complete", "stage_message": "Audio mix mastered and exported",
            "progress": 100, "audio_url": wav_url,
            "audio_stems": public_stems,
            "audio_exports": {"wav": {"url": wav_url, "storage_path": wav_path},
                              "mp3": {"url": mp3_url, "storage_path": mp3_path}},
            "audio_mastering_metadata": {"mix": mix_meta, "mastering": mastering,
                                         "format": "WAV PCM 24-bit + MP3 320 kbps"},
            "error_message": None, "completed_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "claim_token": None, "worker_id": None, "claimed_at": None, "heartbeat_at": None,
            "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        })
    LOG.info("Audio production job %s completed", job["id"])


def fail_job(job: dict[str, Any], exc: Exception) -> None:
    LOG.exception("Audio production job %s failed", job.get("id"))
    patch_job(job, {"status": "failed", "stage": "failed", "stage_message": "Audio production failed",
                    "error_message": f"{type(exc).__name__}: {exc}"[:1800],
                    "claim_token": None, "worker_id": None, "claimed_at": None, "heartbeat_at": None,
                    "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})


def main() -> None:
    LOG.info("Starting SBA CPU audio worker %s", WORKER_ID)
    while True:
        register_worker()
        job = None
        try:
            result = rpc("claim_music_render_job", {"p_worker_id": WORKER_ID, "p_worker_pool": "cpu_audio"})
            job = result[0] if isinstance(result, list) and result else result if isinstance(result, dict) and result.get("id") else None
            if job:
                stop = threading.Event()
                keeper = threading.Thread(target=keep_lease_alive, args=(job, stop), daemon=True)
                keeper.start()
                try:
                    run_job(job)
                except Exception as exc:
                    fail_job(job, exc)
                finally:
                    stop.set()
                    keeper.join(timeout=2)
            else:
                time.sleep(POLL_SECONDS)
        except Exception:
            LOG.exception("Audio worker polling failed")
            time.sleep(max(POLL_SECONDS, 10))


if __name__ == "__main__":
    main()
