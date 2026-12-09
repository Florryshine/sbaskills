#!/usr/bin/env python3
"""Local, best-effort musical feature extraction for SBA workers.

Reads one audio file and writes a bounded JSON feature document to stdout.
No network calls, model downloads, or paid services are used.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import librosa
import numpy as np
from scipy.signal import find_peaks

MAX_SECONDS = 900
ENERGY_HOP_SECONDS = 0.25
MAX_ENERGY_POINTS = 3600
MAX_CHORD_EVENTS = 600
MAX_SECTIONS = 120

PITCH_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])


def confidence_from_intervals(times: np.ndarray) -> float:
    if len(times) < 4:
        return 0.0
    intervals = np.diff(times)
    intervals = intervals[(intervals >= 0.25) & (intervals <= 1.5)]
    if len(intervals) < 3:
        return 0.0
    mean = float(np.mean(intervals))
    cv = float(np.std(intervals) / mean) if mean else 1.0
    return round(float(np.clip(1.0 - cv * 2.5, 0.0, 1.0)), 3)


def normalized_correlation(a: np.ndarray, b: np.ndarray) -> float:
    a = a - np.mean(a)
    b = b - np.mean(b)
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    return float(np.dot(a, b) / denom) if denom > 1e-12 else 0.0


def estimate_key(chroma: np.ndarray) -> dict:
    profile = np.mean(chroma, axis=1)
    if float(np.linalg.norm(profile)) < 1e-6:
        return {"tonic": None, "mode": None, "confidence": 0.0, "alternatives": []}
    candidates = []
    for root in range(12):
        major_score = normalized_correlation(profile, np.roll(MAJOR, root))
        minor_score = normalized_correlation(profile, np.roll(MINOR, root))
        candidates.append((major_score, PITCH_NAMES[root], "major"))
        candidates.append((minor_score, PITCH_NAMES[root], "minor"))
    candidates.sort(reverse=True)
    top = candidates[0]
    margin = max(0.0, top[0] - candidates[1][0])
    confidence = float(np.clip(margin * 5.0, 0.0, 1.0))
    return {
        "tonic": top[1],
        "mode": top[2],
        "confidence": round(confidence, 3),
        "alternatives": [
            {"tonic": name, "mode": mode, "score": round(float(score), 4)}
            for score, name, mode in candidates[:3]
        ],
    }


def chord_candidates(chroma: np.ndarray, times: np.ndarray) -> list:
    templates = []
    for root in range(12):
        for mode, intervals in (("maj", [0, 4, 7]), ("min", [0, 3, 7])):
            vector = np.zeros(12, dtype=np.float32)
            vector[(np.array(intervals) + root) % 12] = 1.0
            templates.append((root, mode, vector))
    events = []
    # Chroma is sampled at roughly 2.15 frames/second with hop_length=512.
    frames_per_window = max(1, int(round(2.0 * 22050 / 512)))
    for start in range(0, chroma.shape[1], frames_per_window):
        segment = np.mean(chroma[:, start:start + frames_per_window], axis=1)
        if float(np.linalg.norm(segment)) < 1e-5:
            continue
        scored = []
        for root, mode, template in templates:
            score = normalized_correlation(segment, template)
            scored.append((score, root, mode))
        scored.sort(reverse=True)
        best = scored[0]
        margin = max(0.0, best[0] - scored[1][0])
        events.append({
            "start_sec": round(float(times[min(start, len(times) - 1)]), 3) if len(times) else 0.0,
            "chord": f"{PITCH_NAMES[best[1]]}{best[2]}",
            "confidence": round(float(np.clip(margin * 4.0, 0.0, 1.0)), 3),
            "alternatives": [f"{PITCH_NAMES[r]}{m}" for _, r, m in scored[:2]],
        })
        if len(events) >= MAX_CHORD_EVENTS:
            break
    return events


def analyse(path: Path) -> dict:
    audio, sr = librosa.load(path, sr=22050, mono=True)
    if audio.size == 0:
        raise ValueError("Audio file is empty.")
    duration = float(audio.size / sr)
    if duration > MAX_SECONDS:
        raise ValueError("Audio exceeds the 15-minute analysis limit.")

    hop = 512
    rms = librosa.feature.rms(y=audio, frame_length=2048, hop_length=hop)[0]
    frame_times = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=hop)
    chroma = librosa.feature.chroma_stft(y=audio, sr=sr, hop_length=hop)
    onset_env = librosa.onset.onset_strength(y=audio, sr=sr, hop_length=hop)
    tempo, beat_frames = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr, hop_length=hop, units="frames")
    beat_times = librosa.frames_to_time(beat_frames, sr=sr, hop_length=hop)
    beat_confidence = confidence_from_intervals(beat_times)

    energy_stride = max(1, int(round(ENERGY_HOP_SECONDS * sr / hop)))
    energy = [
        {"time_sec": round(float(frame_times[i]), 2), "rms": round(float(rms[i]), 5)}
        for i in range(0, len(rms), energy_stride)
    ][:MAX_ENERGY_POINTS]
    max_rms = float(np.max(rms)) if len(rms) else 0.0
    for point in energy:
        point["normalized"] = round(float(point["rms"] / max_rms), 4) if max_rms > 1e-9 else 0.0

    # Compare adjacent multi-second chroma/energy windows to find coarse
    # structural changes; this is deliberately not semantic verse/chorus labelling.
    feature_energy = rms / max(float(np.max(rms)), 1e-9)
    structure = np.vstack([chroma, feature_energy.reshape(1, -1)])
    cumulative = np.pad(np.cumsum(structure, axis=1), ((0, 0), (1, 0)))
    window_frames = max(2, int(round(4.0 * sr / hop)))
    step_frames = max(1, int(round(2.0 * sr / hop)))
    novelty = np.zeros(structure.shape[1], dtype=np.float32)
    for frame in range(window_frames, structure.shape[1] - window_frames, step_frames):
        left = (cumulative[:, frame] - cumulative[:, frame - window_frames]) / window_frames
        right = (cumulative[:, frame + window_frames] - cumulative[:, frame]) / window_frames
        denom = float(np.linalg.norm(left) * np.linalg.norm(right))
        novelty[frame] = 1.0 - float(np.dot(left, right) / denom) if denom > 1e-9 else 0.0
    smooth = np.convolve(novelty, np.ones(5, dtype=np.float32) / 5, mode="same") if len(novelty) >= 5 else novelty
    peaks, _ = find_peaks(
        smooth,
        distance=max(1, int(8 * sr / hop)),
        prominence=max(0.025, float(np.std(smooth) * 0.5)),
    )
    boundaries = [0.0] + [
        float(librosa.frames_to_time(p, sr=sr, hop_length=hop))
        for p in peaks
        if 2.0 < librosa.frames_to_time(p, sr=sr, hop_length=hop) < duration - 2.0
    ]
    boundaries = sorted(set(round(x, 2) for x in boundaries))[:MAX_SECTIONS]
    sections = []
    for idx, start in enumerate(boundaries):
        end = boundaries[idx + 1] if idx + 1 < len(boundaries) else duration
        if end - start >= 2.0:
            sections.append({"start_sec": start, "end_sec": round(end, 2), "label": f"Section {len(sections) + 1}"})

    # Beat phase is only a 4/4 downbeat hypothesis, not a guaranteed meter.
    downbeats = []
    if len(beat_times) >= 4:
        for index in range(0, len(beat_times), 4):
            downbeats.append(round(float(beat_times[index]), 4))
    downbeat_confidence = round(beat_confidence * 0.65, 3) if downbeats else 0.0

    key = estimate_key(chroma)
    tempo_value = float(np.asarray(tempo).reshape(-1)[0]) if np.size(tempo) else 0.0
    tempo_value = round(tempo_value, 2) if 40 <= tempo_value <= 240 else None
    chord_times = frame_times
    chords = chord_candidates(chroma, chord_times)
    return {
        "version": 2,
        "analyzer": "librosa",
        "duration_seconds": round(duration, 3),
        "sample_rate": sr,
        "tempo": {
            "bpm": tempo_value,
            "confidence": beat_confidence,
        },
        "beat_times": [round(float(x), 4) for x in beat_times[:5000]],
        "downbeats": {"times": downbeats[:1250], "meter_assumption": "4/4", "confidence": downbeat_confidence},
        "onset_times": [round(float(x), 4) for x in librosa.frames_to_time(librosa.onset.onset_detect(onset_envelope=onset_env, sr=sr, hop_length=hop, backtrack=False), sr=sr, hop_length=hop)[:10000]],
        "energy_envelope": energy,
        "sections": sections,
        "key": key,
        "chord_candidates": chords,
    }


if __name__ == "__main__":
    try:
        print(json.dumps(analyse(Path(sys.argv[1])), separators=(",", ":")))
    except Exception as exc:
        print(json.dumps({"error": f"{type(exc).__name__}: {exc}"}))
        sys.exit(2)
