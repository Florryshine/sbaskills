# SBA Shared Music Intelligence — implementation job

## Objective
Upgrade the existing Musical Learning Studio and Music Studio 2 with one reusable, local-first audio-analysis layer. Do not create a third music engine, replace existing timelines, or introduce a paid analysis API.

## Current architecture confirmed
- Musical Learning Studio (`lib/studio/*`, `components/studio/MusicStudioClient.tsx`, `local-video-renderer/music-worker.js`) generates its own musical specification. Its `Timeline` already contains BPM, beat timestamps, sections, line/word/syllable timing. This is the authoritative timing source for generated songs.
- Music Studio 2 audio production (`app/api/admin/music-studio/audio-production/route.ts`, `local-video-renderer/music-audio-production-worker.js`) processes existing tracks. It already supports optional Aubio BPM detection, tempo matching, pitch, offsets, gain, panning, mixing and WAV/MP3/stems.
- Music Studio 2 draft PR #151 is open but its branch is substantially behind and diverged from current master. Do not merge it or build this upgrade on its stale head. Reconcile its Phase 3/4 UI and Python/librosa work separately against current master before adopting those changes.

## Shared analysis contract
Persist per-track analysis with:
- BPM estimate and confidence
- beat timestamps and downbeats (when detected)
- onset/transient timestamps
- energy envelope and section boundaries
- optional key/chord estimates
- source duration and analyser/version metadata

Never fabricate analysis values. Missing analyser output must be represented as unavailable with a confidence of zero/null.

## Delivery sequence

### Stage 1 — rhythm analysis foundation (this PR)
- Add a dependency-light shared normalizer for analyser timestamps and beat-grid confidence.
- Extend the existing CPU audio-production worker to collect Aubio beat and onset events, while preserving existing BPM/tempo/mix behavior.
- Persist per-stem analysis metadata with exported stems and job metadata.
- Make analysis graceful when Aubio is unavailable; audio production must still complete.
- Add focused Node tests for timestamp parsing, deduplication, BPM derivation and confidence.

### Stage 2 — full audio feature extraction (implemented in this PR)
- Adds a local Python/librosa DSP analyzer under `music-analysis/`; no hosted service, paid API, GPU or Vercel Function is involved.
- Both existing workers call the same Node bridge. If Python/librosa is unavailable or analysis fails, the jobs continue using Stage 1 Aubio rhythm analysis; no made-up feature values are written.
- Extracts a bounded RMS energy envelope (250 ms sampling), beat and onset timestamps, tempo confidence, 4/4 downbeat hypotheses, coarse novelty-based section boundaries, key candidates and per-window chord candidates with confidence.
- Adds deterministic synthetic-audio tests and installs the Python runtime/dependencies in the existing worker validation and render workflows.
- The downbeat detector is explicitly a 4/4 phase hypothesis, not reliable meter recognition. Section boundaries are coarse novelty peaks and are not semantic verse/chorus labels. Key/chord output is candidate-level analysis and must be shown with confidence rather than presented as ground truth.
- PR #151 was inspected selectively. Its separate Python audio-production worker, queue migration and UI are not transplanted wholesale because they are tied to its stale base branch. The DSP extraction is independently implemented against current master architecture.
- Do not run heavy DSP in Vercel Functions.

### Stage 3 — Music Studio 2 user controls (implemented in this PR)
- Adds an Audio Production and Music Intelligence panel to the existing authenticated Musical Learning Studio route. It reuses the existing saved-beat library, saved-song sources, audio-production API, durable job queue and worker; no duplicate studio or queue is introduced.
- Displays per-track BPM and confidence, beat-grid preview, energy envelope, detected sections, key candidates, chord candidates and analyzer/version metadata.
- Adds analysis on/off, manual vocal BPM override, target BPM, gain, pitch and editable timing offset controls.
- Adds confidence-gated auto-alignment. It compares the first reliable downbeat/beat event from the instrumental and vocal stems and proposes an offset correction. The user must explicitly click the control; the offset remains editable and is never silently overwritten.
- Adds re-analysis by re-running the mix with analysis enabled. Job polling refreshes analysis and exposes WAV, MP3 and stem exports.
- Fixes source-bucket resolution for saved generated/mastered audio so the UI passes the actual SBA bucket and the API validates the source against existing media/job records.
- Extends the existing jobs API response with the audio storage paths and analysis/export metadata needed by the panel. No database migration is introduced.

### Stage 4 — Musical Learning Studio verification
- Keep generated `Timeline` as the source of truth for authored beat/word/section timing.
- Analyse the rendered song and compare actual beat/onset positions with the generated timeline.
- Report timing drift and lyric coverage; allow a non-destructive alignment correction only when confidence is adequate.
- Use measured musical events to trigger typography accents, scene transitions, impact effects and visual intensity.

### Stage 5 — reusable music-reactive skills
- Expose a shared event stream to Motion Graphics, Cartoon, Stickman and other video engines.
- Add reusable recipes: beat-synced kinetic type, chorus/section reveal, downbeat impact, energy-driven camera/scale, transient particles, waveform/spectrum visualisation, and lyric-word emphasis.
- Keep recipes deterministic and render locally through SBA's existing Remotion/workers.

## Safety and release gates
- Preserve existing music creation, editing, saving, publishing and export behavior.
- No production migrations or worker deployment without explicit review.
- No paid APIs or external hosted rendering.
- Test the existing music worker and audio production worker; run type/build checks and render/listen to representative generated and uploaded tracks.
- This PR is a staged implementation, not a claim that all five stages are production-ready.
