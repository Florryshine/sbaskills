# Original upstream Template Studio renderers in SBA

Eight vendored styles now have an asynchronous SBA render path. Template Studio submits a template-specific JSON spec to the admin route; the route queues a durable Supabase job; the persistent renderer worker runs the original upstream `build.py` and `template.html`; the MP4 is uploaded through SBA's shared `uploadFinalVideo` storage abstraction (R2 when configured), then linked to `media_files` when a Content Asset was supplied.

## One-time renderer host setup

Run on the existing persistent local-video-renderer host, from repository root:

```bash
bash vendor/claude-animation-skills/kit/setup.sh
```

This installs the original upstream kit dependencies and GSAP assets. The host also needs Python 3.9+, Node.js, FFmpeg/ffprobe, and repository Node dependencies. Configure the same Supabase URL and service-role key used by SBA workers, plus the existing video-storage environment variables (for R2: `VIDEO_STORAGE_PROVIDER=r2`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL`).

Start it alongside existing renderer processes:

```bash
node local-video-renderer/upstream-template-worker.js
```

It polls every 12 seconds by default. `UPSTREAM_TEMPLATE_RUN_ONCE=1` performs one queue check. This worker is additive and does not replace existing workers.

## Queue API

`POST /api/admin/template-studio/render` (admin session required):

```json
{
  "templateId": "graph",
  "title": "JAMB Biology: Population Growth",
  "knowledgeAssetId": "optional-knowledge-asset-uuid",
  "contentAssetId": "optional-content-asset-uuid",
  "spec": {
    "label": "Population growth",
    "values": [12, 18, 25, 41, 58],
    "labels": ["2018", "2020", "2022", "2024", "2026"],
    "final": 58,
    "suffix": "%"
  }
}
```

The `spec` must match the selected original builder's schema; the upstream builder remains the final validator. Response returns a job ID. Poll `GET /api/admin/template-studio/render?id=<job-id>` for status and `video_url`.

Supported IDs: `kurzgesagt`, `dan-koe`, `breakdown`, `graph`, `map-route`, `low-poly`, `minecraft`, `minimalistic-graphics`.

## Current boundary

This wires actual MP4 rendering, durable queueing, upload, and optional Content Asset attachment. It does not yet generate a spec from a plain topic: each original renderer has its own schema and content requirements. Narration is not produced by these upstream short-form visual templates; a future narration/mux step can attach SBA TTS without altering original visual renderers. These templates render their original short vertical compositions, not long-form lesson videos.
