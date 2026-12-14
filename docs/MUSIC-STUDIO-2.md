# SBA Music Studio 2

## Purpose

Music Studio 2 is the advanced song-arrangement and audio-production workspace. It is a separate admin destination from **Music Learning Video**, which remains the existing educational song-to-video studio.

Route: `/admin/music-studio-2`.

## Capabilities

- Reuses the SBA SongSpec and deterministic browser music engine for song creation.
- Offers the private, rights-labelled source-beat library.
- Supports per-section energy/dynamics and editable chord progressions.
- Supports safe AI regeneration of one selected lyric section while retaining its line count and factual notes.
- Exposes layered Duet/Choir vocal arrangements using the existing voice bank (not voice cloning).
- Uses the existing durable audio-production queue for BPM/beat analysis, track alignment, gain, pitch, offsets, mixing, WAV/MP3 masters and individual stems.
- Reuses existing saved music projects, Supabase records, storage buckets and workers; it does not create a competing queue or duplicate project database.

## Production prerequisites

The following migrations already exist on `master` but were **not present in the connected Supabase migration ledger during this implementation check**. Apply them in order before using the beat library or audio-production controls in production:

1. `20261129120000_music_studio_2_phase1_beats.sql` — private beat bucket and `music_beats` table.
2. `20261129130000_music_studio_2_phase2_neural_generation.sql` — generation mode, worker-pool and generated-audio job fields.
3. `20261129150000_music_studio_2_phase3_audio_production.sql` — audio-production pool, stem/export metadata and shared queue claim support.
4. `20261207090000_music_audio_production_github_actions.sql` — GitHub Actions dispatch for queued CPU audio-production jobs.

The production database check found `music_beats` absent, the Music Studio 2 job columns absent, and no active CPU-audio or GPU-music worker. These migrations are prerequisites, not migrations this PR silently applies. The CPU worker is dispatched by the existing GitHub Actions workflow; it is not a permanently online process.

## Runtime boundaries

- Procedural song creation and rendering use the existing CPU/browser renderer.
- Audio mastering runs in the existing `cpu_audio` worker through GitHub Actions dispatch; it does not run in a Vercel Function.
- ACE-Step is shown as unavailable unless the configured GPU worker is actually online. No GPU worker is currently included in this implementation, so the neural option must remain disabled rather than pretending to work.
- The original Music Learning Video route and client remain unchanged.

## Validation

Run `npm run test:music-studio-2` and `npx tsc --noEmit`.
