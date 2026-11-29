# SBA Music Studio — ACE-Step GPU worker

This is a separate, long-running Python worker for the existing SBA music render queue. It does not run on Vercel or GitHub-hosted CPU runners.

## Architecture

1. The admin UI creates a `music_render_jobs` row with `worker_pool=gpu_music` and `generation_mode=ace_step`.
2. This worker polls `claim_music_render_job(p_worker_id, p_worker_pool='gpu_music')` using the Supabase service role.
3. It sends the approved SongSpec lyrics, genre, mood, BPM, key and target duration to the private ACE-Step 1.5 REST API.
4. It downloads the generated WAV and uploads it to the existing `music-studio-media` bucket.
5. It changes the job's pool to `cpu_render` and status to `queued`. The existing GitHub Actions renderer then creates the synchronized video and attaches the audio/video to the existing content asset.

The worker is intentionally separate from the ACE-Step server. The GPU host runs ACE-Step; this small process orchestrates jobs and storage. Keep both services on a private network where possible.

## ACE-Step model

Default model: `acestep-v15-turbo`. Override with `ACE_STEP_MODEL`.

ACE-Step 1.5 upstream repository: https://github.com/ace-step/ACE-Step-1.5

The upstream project declares MIT in its pyproject. Verify the exact model checkpoint and any additional assets used before production deployment. GPU requirements vary by model and configuration; see upstream GPU compatibility and installation docs. CPU inference is supported upstream but is significantly slower and is not the intended production setup here.

## Run

1. Apply the SBA Phase 2 Supabase migration.
2. Deploy ACE-Step 1.5 on a GPU host using its official installation guide. Configure the API key and start its authenticated REST API on port 8001. The upstream CLI documents this pattern:

```bash
export ACESTEP_API_KEY='your-long-random-secret'
uv run acestep --server-name 127.0.0.1 --port 8001 --enable-api --api-key "$ACESTEP_API_KEY" --init_service true
```

Keep the API bound to localhost or a private network; do not expose an unauthenticated inference endpoint to the public internet.
3. Set the environment variables in `.env` (copy from `.env.example`).
4. Start this worker:

```bash
docker build -t sba-ace-step-worker .
docker run --network host --restart unless-stopped --env-file .env sba-ace-step-worker
```

The example uses host networking so `127.0.0.1:8001` inside the worker reaches the ACE-Step API running on the same GPU host. If ACE-Step runs on another private host/container, change `ACE_STEP_API_URL` to that private service address and use a shared private network.

For local development without Docker:

```bash
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
python worker.py
```

## Required SBA/Vercel setting

Set `MUSIC_STUDIO_NEURAL_ENABLED=true` only after the GPU worker and ACE-Step API are reachable and the Phase 2 migration has been applied. Until then the UI keeps the neural option disabled. Never put the Supabase service-role key or ACE-Step API key in browser code.

## Operational notes

- One process claims one job at a time. Run one worker per GPU initially; benchmark before increasing concurrency.
- The worker uses the existing lease heartbeat and claim token. It never claims CPU render jobs.
- A successful generation moves the job to the CPU render pool. The existing renderer consumes the saved neural WAV instead of synthesizing replacement audio.
- Lyrics are supplied as authored. Music-generation models may still alter, omit or mispronounce words; listen and review before publishing.
- Generated audio is stored under `music-render/{job_id}/neural-source.wav`.
