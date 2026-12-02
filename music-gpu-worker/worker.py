#!/usr/bin/env python3
"""SBA ACE-Step GPU queue worker.

This process runs beside a private ACE-Step 1.5 API server on a GPU machine.
It claims only gpu_music jobs from the existing SBA music_render_jobs queue.
"""
from __future__ import annotations

import json
import logging
import os
import socket
import tempfile
import time
import uuid
import wave
from pathlib import Path
from typing import Any
from urllib.parse import quote, urljoin

import requests

LOG = logging.getLogger("sba-ace-step-worker")
logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
ACE_STEP_API_URL = os.environ["ACE_STEP_API_URL"].rstrip("/")
ACE_STEP_API_KEY = os.getenv("ACE_STEP_API_KEY", "")
ACE_STEP_MODEL = os.getenv("ACE_STEP_MODEL", "acestep-v15-turbo")
BUCKET = os.getenv("MUSIC_OUTPUT_BUCKET", "music-studio-media")
POLL_SECONDS = max(2, int(os.getenv("QUEUE_POLL_SECONDS", "5")))
TASK_TIMEOUT_SECONDS = max(300, int(os.getenv("GENERATION_TIMEOUT_SECONDS", "2700")))
WORKER_ID = f"{socket.gethostname()}-ace-{uuid.uuid4().hex[:10]}"
SESSION = requests.Session()

SB_HEADERS = {
    "apikey": SUPABASE_SERVICE_ROLE_KEY,
    "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
    "Content-Type": "application/json",
}
ACE_HEADERS = {"Content-Type": "application/json"}
if ACE_STEP_API_KEY:
    ACE_HEADERS["Authorization"] = f"Bearer {ACE_STEP_API_KEY}"


def sb_url(path: str) -> str:
    return f"{SUPABASE_URL}/rest/v1/{path.lstrip('/')}"


def sb_rpc(name: str, payload: dict[str, Any], timeout: int = 30) -> Any:
    response = SESSION.post(sb_url(f"rpc/{name}"), headers=SB_HEADERS, json=payload, timeout=timeout)
    response.raise_for_status()
    return response.json()


def sb_patch_job(job: dict[str, Any], values: dict[str, Any]) -> None:
    headers = {**SB_HEADERS, "Prefer": "return=minimal"}
    response = SESSION.patch(
        sb_url(f"music_render_jobs?id=eq.{quote(str(job['id']))}&claim_token=eq.{quote(str(job['claim_token']))}"),
        headers=headers,
        json=values,
        timeout=30,
    )
    response.raise_for_status()


def register_worker(current_job_id: str | None = None) -> None:
    headers = {**SB_HEADERS, "Prefer": "resolution=merge-duplicates,return=minimal"}
    body = {
        "worker_id": WORKER_ID,
        "last_seen_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "current_job_id": current_job_id,
        "info": {"runtime": "python+ace-step-api", "pool": "gpu_music", "model": ACE_STEP_MODEL},
    }
    response = SESSION.post(sb_url("music_render_workers?on_conflict=worker_id"), headers=headers, json=body, timeout=20)
    response.raise_for_status()


def heartbeat(job: dict[str, Any], stage: str, progress: int, message: str) -> None:
    result = sb_rpc("music_render_heartbeat", {
        "p_job_id": job["id"],
        "p_claim_token": job["claim_token"],
        "p_stage": stage,
        "p_progress": progress,
        "p_message": message,
    })
    if result is not True:
        raise RuntimeError("GPU worker lost its music render lease.")


def claim_job() -> dict[str, Any] | None:
    result = sb_rpc("claim_music_render_job", {
        "p_worker_id": WORKER_ID,
        "p_worker_pool": "gpu_music",
    })
    if isinstance(result, list):
        return result[0] if result else None
    return result if isinstance(result, dict) and result.get("id") else None


def section_lyrics(spec: dict[str, Any]) -> str:
    lines: list[str] = []
    section_labels = {
        "intro": "Intro", "verse": "Verse", "prechorus": "Pre-Chorus",
        "chorus": "Chorus", "bridge": "Bridge", "hook": "Hook", "outro": "Outro",
    }
    verse_number = 0
    for section in spec.get("sections") or []:
        name = str(section.get("name") or "verse").lower()
        if name == "verse":
            verse_number += 1
            label = f"Verse {verse_number}"
        else:
            label = section_labels.get(name, name.title())
        lines.append(f"[{label}]")
        for line in section.get("lines") or []:
            text = str(line.get("text") or "").strip()
            if not text:
                text = " ".join(str(word.get("text") or "").strip() for word in line.get("words") or []).strip()
            if text:
                lines.append(text)
        lines.append("")
    lyrics = "\n".join(lines).strip()
    if not lyrics:
        raise ValueError("SongSpec contains no lyric lines for neural generation.")
    return lyrics[:12000]


def style_prompt(spec: dict[str, Any]) -> str:
    genre = str(spec.get("genre") or "pop").replace("_", " ")
    mood = str(spec.get("mood") or "upbeat").replace("_", " ")
    bpm = spec.get("tempoBpm")
    key = str(spec.get("key") or "").strip()
    scale = str(spec.get("scale") or "major").strip()
    style = [
        f"{genre} song",
        f"{mood} mood",
        "clear lead vocals, expressive melodic singing, polished studio production",
        "natural Nigerian English pronunciation, preserve the supplied lyrics",
    ]
    if isinstance(bpm, (int, float)) and 30 <= bpm <= 300:
        style.append(f"{int(bpm)} BPM")
    if key:
        style.append(f"{key} {scale}")
    if genre.lower() in {"afrobeats", "amapiano", "gospel", "kids"}:
        style.append("warm rhythmic percussion, memorable melodic hook, balanced bass and vocals")
    return ", ".join(style)[:1000]


def unwrap_data(payload: Any) -> Any:
    if isinstance(payload, dict) and "data" in payload:
        return payload["data"]
    return payload


def parse_task_result(payload: Any) -> tuple[int, Any, str | None]:
    data = unwrap_data(payload)
    if isinstance(data, list):
        data = data[0] if data else {}
    if not isinstance(data, dict):
        raise RuntimeError(f"Unexpected ACE-Step query response: {str(payload)[:500]}")
    try:
        status = int(data.get("status", 0))
    except (TypeError, ValueError):
        status = 0
    result = data.get("result")
    error = data.get("error") or data.get("status_message")
    if isinstance(result, str):
        try:
            result = json.loads(result)
        except json.JSONDecodeError:
            pass
    return status, result, str(error) if error else None


def find_audio_reference(result: Any) -> tuple[str | None, dict[str, Any]]:
    if isinstance(result, str):
        try:
            result = json.loads(result)
        except json.JSONDecodeError:
            return None, {}
    if isinstance(result, dict):
        if isinstance(result.get("audios"), list):
            result = result["audios"]
        else:
            return result.get("url") or result.get("file"), result.get("metas") or result.get("metadata") or {}
    if isinstance(result, list) and result:
        first = result[0]
        if isinstance(first, dict):
            return first.get("url") or first.get("file"), first.get("metas") or first.get("metadata") or {}
    return None, {}


def submit_and_wait(job: dict[str, Any], output_path: Path) -> tuple[float, dict[str, Any]]:
    payload = job.get("payload") or {}
    spec = payload.get("spec") or {}
    settings = payload.get("settings") or {}
    lyrics = section_lyrics(spec)
    duration = settings.get("durationSec") or 60
    try:
        duration = float(duration)
    except (TypeError, ValueError):
        duration = 60.0
    duration = min(600.0, max(10.0, duration))

    request_body = {
        "prompt": style_prompt(spec),
        "lyrics": lyrics,
        "thinking": True,
        "vocal_language": "en",
        "audio_format": "wav",
        "model": ACE_STEP_MODEL,
        "bpm": int(spec.get("tempoBpm") or 100),
        "key_scale": f"{spec.get('key') or 'C'} {spec.get('scale') or 'major'}",
        "audio_duration": duration,
        "use_cot_caption": False,
        "use_cot_language": False,
        "constrained_decoding": True,
    }
    response = SESSION.post(
        f"{ACE_STEP_API_URL}/release_task",
        headers=ACE_HEADERS,
        json=request_body,
        timeout=60,
    )
    response.raise_for_status()
    task_data = unwrap_data(response.json())
    task_id = task_data.get("task_id") if isinstance(task_data, dict) else None
    if not task_id:
        raise RuntimeError(f"ACE-Step did not return task_id: {str(response.text)[:500]}")

    started = time.monotonic()
    last_progress = 0
    while time.monotonic() - started < TASK_TIMEOUT_SECONDS:
        time.sleep(5)
        result_response = SESSION.post(
            f"{ACE_STEP_API_URL}/query_result",
            headers=ACE_HEADERS,
            json={"task_id_list": [task_id]},
            timeout=45,
        )
        result_response.raise_for_status()
        status, result, error = parse_task_result(result_response.json())
        elapsed = time.monotonic() - started
        progress = min(88, 12 + int((elapsed / TASK_TIMEOUT_SECONDS) * 76))
        if progress - last_progress >= 4:
            heartbeat(job, "neural_generation", progress, f"ACE-Step generating vocals and accompaniment ({int(elapsed)}s)")
            last_progress = progress
        if status == 2:
            raise RuntimeError(f"ACE-Step generation failed: {error or str(result)[:500]}")
        if status == 1:
            audio_ref, metadata = find_audio_reference(result)
            if not audio_ref:
                raise RuntimeError(f"ACE-Step completed without an audio file reference: {str(result)[:500]}")
            if audio_ref.startswith("http://") or audio_ref.startswith("https://"):
                audio_url = audio_ref
            elif audio_ref.startswith("/v1/audio?"):
                audio_url = urljoin(f"{ACE_STEP_API_URL}/", audio_ref.lstrip("/"))
            elif audio_ref.startswith("/"):
                audio_url = f"{ACE_STEP_API_URL}/v1/audio"
                audio_ref = audio_ref
            else:
                audio_url = f"{ACE_STEP_API_URL}/v1/audio"
            if audio_url.endswith("/v1/audio") or "/v1/audio?" not in audio_url:
                audio_download = SESSION.get(audio_url, headers=ACE_HEADERS, params={"path": audio_ref}, timeout=180)
            else:
                audio_download = SESSION.get(audio_url, headers=ACE_HEADERS, timeout=180)
            audio_download.raise_for_status()
            output_path.write_bytes(audio_download.content)
            with wave.open(str(output_path), "rb") as wav:
                frames = wav.getnframes()
                rate = wav.getframerate()
                channels = wav.getnchannels()
                if frames <= 0 or rate <= 0:
                    raise RuntimeError("ACE-Step returned an empty WAV file.")
                actual_duration = frames / float(rate)
            if output_path.stat().st_size < 1024:
                raise RuntimeError("ACE-Step WAV output is unexpectedly small.")
            return actual_duration, {
                "provider": "ACE-Step 1.5",
                "model": ACE_STEP_MODEL,
                "task_id": task_id,
                "requested_duration_seconds": duration,
                "actual_duration_seconds": round(actual_duration, 2),
                "sample_rate": rate,
                "channels": channels,
                "bpm": spec.get("tempoBpm"),
                "key": spec.get("key"),
                "lyrics_supplied": True,
                "lyrics_length": len(lyrics),
                "ace_metadata": metadata,
            }
    raise TimeoutError(f"ACE-Step task {task_id} exceeded {TASK_TIMEOUT_SECONDS} seconds.")


def upload_audio(job: dict[str, Any], audio_path: Path) -> tuple[str, str]:
    storage_path = f"music-render/{job['id']}/neural-source.wav"
    url = f"{SUPABASE_URL}/storage/v1/object/{quote(BUCKET, safe='')}/{quote(storage_path, safe='/')}"
    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "audio/wav",
        "x-upsert": "true",
    }
    with audio_path.open("rb") as handle:
        response = SESSION.post(url, headers=headers, data=handle, timeout=300)
    response.raise_for_status()
    public_url = f"{SUPABASE_URL}/storage/v1/object/public/{quote(BUCKET, safe='')}/{quote(storage_path, safe='/')}"
    return storage_path, public_url


def process_job(job: dict[str, Any]) -> None:
    LOG.info("Claimed neural music job %s: %s", job["id"], job.get("title"))
    register_worker(job["id"])
    heartbeat(job, "preparing_neural", 8, "Preparing lyrics and style for ACE-Step")
    with tempfile.TemporaryDirectory(prefix="sba-ace-step-") as temp_dir:
        audio_path = Path(temp_dir) / "generated.wav"
        duration, metadata = submit_and_wait(job, audio_path)
        heartbeat(job, "uploading_neural_audio", 92, "Saving generated song audio to SBA media storage")
        storage_path, public_url = upload_audio(job, audio_path)
        sb_patch_job(job, {
            "worker_pool": "cpu_render",
            "status": "queued",
            "stage": "queued",
            "stage_message": "Neural song generated; waiting for video renderer",
            "progress": 0,
            "generated_audio_storage_path": storage_path,
            "generated_audio_url": public_url,
            "generated_audio_duration_seconds": round(duration, 2),
            "generation_metadata": metadata,
            "error_message": None,
            "claim_token": None,
            "worker_id": None,
            "claimed_at": None,
            "heartbeat_at": None,
            "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        })
    LOG.info("Neural generation complete for %s (%.2fs); handed to CPU render pool", job["id"], duration)


def fail_job(job: dict[str, Any], error: Exception) -> None:
    message = f"{type(error).__name__}: {error}"[:1800]
    LOG.exception("Neural job %s failed", job.get("id"))
    try:
        sb_patch_job(job, {
            "status": "failed",
            "stage": "failed",
            "stage_message": "ACE-Step neural generation failed",
            "error_message": message,
            "claim_token": None,
            "worker_id": None,
            "claimed_at": None,
            "heartbeat_at": None,
            "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        })
    except Exception:
        LOG.exception("Could not persist failure for job %s", job.get("id"))


def check_ace_step() -> None:
    response = SESSION.get(f"{ACE_STEP_API_URL}/health", headers=ACE_HEADERS, timeout=20)
    response.raise_for_status()
    LOG.info("ACE-Step API healthy: %s", str(response.json())[:500])


def main() -> None:
    last_health_check = 0.0
    LOG.info("SBA ACE-Step GPU worker starting: %s (model=%s)", WORKER_ID, ACE_STEP_MODEL)
    while True:
        try:
            if time.monotonic() - last_health_check >= 60:
                check_ace_step()
                last_health_check = time.monotonic()
            register_worker()
            job = claim_job()
            if not job:
                time.sleep(POLL_SECONDS)
                continue
            try:
                process_job(job)
            except Exception as error:
                fail_job(job, error)
        except KeyboardInterrupt:
            LOG.info("Shutdown requested.")
            return
        except Exception:
            LOG.exception("GPU worker loop failed; retrying after %ss", POLL_SECONDS)
            time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    main()
