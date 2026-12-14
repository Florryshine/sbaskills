// local-video-renderer/character-worker.js
// Camera-Directed Character Animation Engine — render worker.
// Claims queued jobs from Supabase, renders the CharacterEngineVideo
// composition with Remotion, uploads the MP4 to the character-animations
// storage bucket and updates the job row. Free toolchain only: Remotion +
// ffmpeg (bundled by @remotion/renderer). Run with Bun or Node from the repo
// root so the existing dependencies resolve:
//   bun local-video-renderer/character-worker.js
//   node local-video-renderer/character-worker.js
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_KEY),
//      CHARACTER_WORKER_ID (optional), PUBLIC_BASE_URL (optional).

const path = require('path');
const fs = require('fs');
const os = require('os');
const { createClient } = require('@supabase/supabase-js');
const { execFileSync } = require('child_process');
const { bundle } = require('@remotion/bundler');
const { selectComposition, renderMedia } = require('@remotion/renderer');

const WORKER_ID = process.env.CHARACTER_WORKER_ID || `char-${os.hostname()}-${process.pid}`;
const POLL_MS = 15 * 1000;
// Same bucket as every other engine (no extra bucket to create); override with CHARACTER_VIDEO_BUCKET.
const BUCKET = process.env.CHARACTER_VIDEO_BUCKET || 'lesson-videos';
const ENTRY = path.join(__dirname, '..', 'remotion', 'index.js');

const supabase = createClient(
  process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY,
  { auth: { persistSession: false } }
);

let cachedBundle = null;
async function getBundle() {
  if (cachedBundle) return cachedBundle;
  console.log('[character-worker] bundling remotion project…');
  cachedBundle = await bundle({ entryPoint: ENTRY, onProgress: () => {} });
  return cachedBundle;
}

let leaseLost = false;

async function updateClaimedJob(job, patch, label = 'job update', db = supabase) {
  const { data, error } = await db
    .from('character_animation_jobs')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', job.id)
    .eq('claim_token', job.claim_token)
    .eq('status', 'rendering')
    .select('id')
    .maybeSingle();
  if (error) throw new Error(`Could not save character animation ${label}: ${error.message}`);
  if (!data) {
    leaseLost = true;
    throw new Error(`Character animation lease was lost before ${label}.`);
  }
}

async function heartbeat(job) {
  await updateClaimedJob(job, { heartbeat_at: new Date().toISOString() }, 'heartbeat');
}

// Atomically claim one job via the claim_character_job RPC (FOR UPDATE SKIP LOCKED, lease recovery,
// attempt cap). Replaces update().limit(1), which PostgREST does not honour for updates.
async function claimJob() {
  const { data, error } = await supabase.rpc('claim_character_job', {
    p_worker_id: WORKER_ID, p_lease_seconds: 600, p_max_attempts: 3,
  });
  if (error) {
    console.error('[character-worker] claim failed:', error.message);
    return null;
  }
  const job = Array.isArray(data) ? data[0] : data;
  return job && job.id ? { job, token: job.claim_token } : null;
}

async function fail(job, message) {
  await supabase
    .from('character_animation_jobs')
    .update({
      status: 'failed',
      stage: 'failed',
      stage_message: 'Render failed',
      error_message: String(message).slice(0, 2000),
      claim_token: null,
      worker_id: null,
      claimed_at: null,
      heartbeat_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', job.id)
    .eq('claim_token', job.claim_token)
    .eq('status', 'rendering');
}


// ── Narration ──────────────────────────────────────────────────────────────
// Every scene that has `narration` text is synthesized with the shared TTS chain (Gemini → Edge),
// scene durations are extended if the speech is longer, and the clips are laid out on one track
// aligned to scene starts. If narration text exists but cannot be synthesized the job FAILS —
// a narrated animation is never marked successful without its voice. Projects with no narration
// text at all are legitimately silent.
function probeSeconds(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]).toString().trim();
  const n = Number(out);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Could not read audio duration for ${path.basename(file)}.`);
  return n;
}

async function buildNarration(job, project, deps = {}) {
  const db = deps.supabase || supabase;
  const scenes = project.scenes || [];
  if (!scenes.some((sc) => typeof sc.narration === 'string' && sc.narration.trim())) return null;
  const { synthesizeLine, getAudioExtension } = deps.tts || await import('../lib/podcastTTS.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `char-audio-${job.id}-`));
  const parts = [];
  for (let i = 0; i < scenes.length; i += 1) {
    const sc = scenes[i];
    const text = typeof sc.narration === 'string' ? sc.narration.trim() : '';
    const out = path.join(dir, `part-${i}.wav`);
    if (!text) {
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', String(sc.duration), out], { stdio: 'ignore' });
      parts.push(out);
      continue;
    }
    let audio = null, lastError = null;
    for (let attempt = 1; attempt <= 3 && !audio; attempt += 1) {
      try { audio = await synthesizeLine(text, 'host_a', 'neutral'); }
      catch (e) { lastError = e; if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 2000)); }
    }
    if (!audio) throw new Error(`Narration failed for scene ${i + 1} after 3 attempts: ${String(lastError && lastError.message).slice(0, 200)}`);
    const raw = path.join(dir, `raw-${i}.${getAudioExtension(audio) || 'mp3'}`);
    fs.writeFileSync(raw, audio);
    const speech = probeSeconds(raw);
    sc.duration = Math.max(Number(sc.duration) || 0, Math.ceil((speech + 0.5) * 10) / 10);
    // Pad/trim every clip to its scene length so the track stays aligned with the timeline.
    execFileSync('ffmpeg', ['-y', '-i', raw, '-af', `apad=whole_dur=${sc.duration}`, '-t', String(sc.duration), '-ar', '44100', '-ac', '2', out], { stdio: 'ignore' });
    parts.push(out);
  }
  const list = path.join(dir, 'list.txt');
  fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'));
  const track = path.join(dir, 'narration.mp3');
  execFileSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c:a', 'libmp3lame', '-b:a', '128k', track], { stdio: 'ignore' });
  const storagePath = `character/${job.id}/narration.mp3`;
  const { error } = await db.storage.from(BUCKET).upload(storagePath, fs.readFileSync(track), { contentType: 'audio/mpeg', upsert: true });
  if (error) throw new Error(`Narration upload failed: ${error.message}`);
  const { data } = db.storage.from(BUCKET).getPublicUrl(storagePath);
  if (!data || !data.publicUrl) throw new Error('Could not resolve the narration URL.');
  const durationSeconds = probeSeconds(track);
  fs.rmSync(dir, { recursive: true, force: true });
  return { audioSrc: data.publicUrl, storagePath, durationSeconds };
}

async function renderJob(job) {
  const project = job.project;
  if (!project || !project.scenes || !project.scenes.length) throw new Error('Job has no project JSON.');

  const narration = await buildNarration(job, project); // may lengthen project.scenes[].duration
  if (narration) {
    await updateClaimedJob(job, {
      audio_files: [{ url: narration.audioSrc, storage_path: narration.storagePath, duration_seconds: narration.durationSeconds }],
    }, 'narration metadata');
  }

  const hasCloudGLB = [
    ...(project.characters || []),
    ...(project.props || []),
    ...(project.scenes || []).map((scene) => scene.environment || {}),
  ].some((asset) => typeof asset.assetPath === 'string' && asset.assetPath.length > 0);

  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), `character-render-${job.id}-`));
  const publicDir = path.join(workspace, 'public');
  const bundleDir = path.join(workspace, 'bundle');
  const outPath = path.join(workspace, `character-${job.id}.mp4`);
  try {
    fs.mkdirSync(publicDir, { recursive: true });
    const sharedPublic = path.join(__dirname, '..', 'public');
    if (fs.existsSync(sharedPublic)) fs.cpSync(sharedPublic, publicDir, { recursive: true });

    let renderProject = project;
    let compositionId = 'CharacterEngineVideo';
    if (hasCloudGLB) {
      await updateClaimedJob(job, { stage: 'staging_assets', stage_message: 'Downloading approved GLB assets from shared SBA Storage…' }, 'asset staging');
      const { stageCharacterAssets } = require('../lib/character-engine/stage-assets');
      const staged = await stageCharacterAssets(project, { storage: supabase.storage, publicDir });
      renderProject = staged.project;
      compositionId = 'CharacterEngine3DVideo';
      await updateClaimedJob(job, {
        project: renderProject,
        duration_seconds: require('../lib/character-engine/schema').projectDuration(renderProject),
        stage: 'bundling',
        stage_message: `Staged ${staged.stagedCount} GLB asset(s); preparing deterministic Three.js renderer.`,
      }, 'staged project');
    } else {
      await updateClaimedJob(job, {
        project,
        duration_seconds: require('../lib/character-engine/schema').projectDuration(project),
        stage: 'bundling',
        stage_message: 'Preparing the existing character animation renderer…',
      }, 'project metadata');
    }

    // Each render gets an isolated public directory and bundle so two jobs cannot
    // overwrite one another's GLBs or capture stale files from a cached bundle.
    const serveUrl = await bundle({
      entryPoint: ENTRY,
      publicDir,
      outDir: bundleDir,
      onProgress: () => {},
    });
    const inputProps = { project: renderProject, audioSrc: narration ? narration.audioSrc : null };
    const composition = await selectComposition({ serveUrl, id: compositionId, inputProps });

    await updateClaimedJob(job, { stage: 'rendering', stage_message: `Rendering ${compositionId} to H.264 MP4…` }, 'render stage');
    await renderMedia({
      composition,
      serveUrl,
      codec: 'h264',
      outputLocation: outPath,
      inputProps,
      imageFormat: 'jpeg',
      jpegQuality: 90,
      concurrency: hasCloudGLB ? 1 : Math.max(1, Math.min(4, Number(process.env.CHARACTER_RENDER_CONCURRENCY || 2))),
      chromiumOptions: hasCloudGLB ? { gl: 'swangle' } : undefined,
      onProgress: () => {},
    });

    await updateClaimedJob(job, { stage: 'uploading', stage_message: 'Uploading video…' }, 'upload stage');
    const buffer = fs.readFileSync(outPath);
    const storagePath = `${job.id}.mp4`;
    const { uploadFinalVideo } = await import('../lib/storage/videoStorage.js');
    const stored = await uploadFinalVideo({ supabase, bucket: BUCKET, storagePath, buffer });

    await updateClaimedJob(job, {
      status: 'completed',
      stage: 'completed',
      stage_message: 'Done',
      video_url: stored.videoUrl,
      claim_token: null,
      worker_id: null,
      claimed_at: null,
      heartbeat_at: null,
    }, 'completion');
    console.log(`[character-worker] job ${job.id} completed -> ${stored.videoUrl}`);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}

// Process one claimed job with a lease heartbeat so a long render is not reclaimed mid-flight.
async function processClaimed(claimed) {
  leaseLost = false;
  const timer = setInterval(() => {
    heartbeat(claimed.job).catch((err) => {
      leaseLost = true;
      console.error('[character-worker] heartbeat failed:', err.message);
    });
  }, 30 * 1000);
  try {
    await renderJob(claimed.job);
  } catch (err) {
    console.error('[character-worker] render failed:', err.message);
    if (!leaseLost) await fail(claimed.job, err.message);
  } finally {
    clearInterval(timer);
  }
}

// CHARACTER_RUN_ONCE=1 (GitHub Actions): drain the queue, then exit before CHARACTER_RUN_ONCE_MAX_MS.
async function loop() {
  const runOnce = process.env.CHARACTER_RUN_ONCE === '1';
  const deadline = Date.now() + Number(process.env.CHARACTER_RUN_ONCE_MAX_MS || 2400000);
  console.log(`[character-worker] ${WORKER_ID} ${runOnce ? 'run-once' : `polling every ${POLL_MS / 1000}s`}`);
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const claimed = await claimJob();
      if (claimed) {
        await processClaimed(claimed);
        if (runOnce && Date.now() > deadline) break;
        continue;
      }
      if (runOnce) break;
    } catch (err) {
      console.error('[character-worker] loop error:', err.message);
      if (runOnce) process.exitCode = 1;
      if (runOnce) break;
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

if (require.main === module) {
  loop().catch((err) => {
    console.error('[character-worker] fatal:', err);
    process.exit(1);
  });
}

module.exports = { claimJob, renderJob, buildNarration, updateClaimedJob };
