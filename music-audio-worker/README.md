# SBA Music Studio 2 — CPU Audio Production Worker

This worker adds a CPU audio-production stage without creating a second queue. It claims `cpu_audio` jobs from the existing `music_render_jobs` table and uses the existing lease/heartbeat RPCs.

## What it does

- Downloads up to 16 source tracks from the two approved SBA music buckets.
- Applies per-track gain, stereo pan, millisecond offset, optional tempo matching, and optional manual semitone shift.
- Produces individual 24-bit WAV stems, a mastered 24-bit WAV, and a 320 kbps MP3.
- Uses FFmpeg EBU R128 loudness normalization (target -14 LUFS, -1 dBTP ceiling).
- Writes outputs and metadata back to the same music job row.

## Runtime

Use Python 3.12 or the supplied Dockerfile (`python:3.12-slim`). The pinned librosa 1.0.1 dependency requires Python 3.12+.

## Deploy

Apply Phase 1, Phase 2, then Phase 3 migrations in order. Deploy this worker on a persistent CPU host with FFmpeg available. Do not run audio processing in Next.js/Vercel functions.

```bash
docker build -t sba-music-audio-worker .
docker run --env-file .env sba-music-audio-worker
```

The worker requires service-role access to the existing Supabase project. Keep the key server-side and never expose it in the browser.

## Queue payload

```json
{
  "tracks": [
    {
      "bucket": "music-studio-beats",
      "storage_path": "admin/beat-file.mp3",
      "role": "instrumental",
      "settings": {"bpm": 100, "gain_db": -3, "offset_ms": 0, "pan": 0}
    },
    {
      "bucket": "music-studio-media",
      "storage_path": "music-render/source-vocal.wav",
      "role": "lead-vocal",
      "settings": {"gain_db": 1.5, "pitch_shift_semitones": 0, "offset_ms": 0}
    }
  ],
  "options": {"target_bpm": 100}
}
```

Track references must be storage paths, not arbitrary URLs or local paths. Tempo matching is limited to +/-18%; semitone shift is limited to +/-6. These are creative alignment controls, not automatic vocal pitch correction. The librosa phase-vocoder method can introduce transient artifacts; listen before publishing. No proprietary Rubber Band dependency is bundled.

## Limits

- 1–16 tracks; 15 minutes maximum per input.
- Source objects are capped at 200 MB.
- Exports are stored under `music-audio/<job-id>/`.
- The worker is not automatically deployed by Vercel. A persistent CPU worker must be running before `cpu_audio` jobs can complete.
