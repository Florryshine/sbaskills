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

## Runtime boundaries

- Procedural song creation and rendering use the existing CPU/browser renderer.
- Audio mastering runs in the existing `cpu_audio` worker through GitHub Actions dispatch; it does not run in a Vercel Function.
- ACE-Step is shown as unavailable unless the configured GPU worker is actually online. No GPU worker is currently included in this implementation, so the neural option must remain disabled rather than pretending to work.
- The original Music Learning Video route and client remain unchanged.

## Validation

Run `npm run test:music-studio-2` and `npx tsc --noEmit`.
