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
const { bundle } = require('@remotion/bundler');
const { selectComposition, renderMedia } = require('@remotion/renderer');

const WORKER_ID = process.env.CHARACTER_WORKER_ID || `char-${os.hostname()}-${process.pid}`;
const POLL_MS = 15 * 1000;
const BUCKET = 'character-animations';
const ENTRY = path.join(__dirname, '..', 'remotion', 'index.js');

const supabase = createClient(
  process.env.SUPABASE_URL,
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

async function heartbeat(jobId) {
  await supabase
    .from('character_animation_jobs')
    .update({ heartbeat_at: new Date().toISOString() })
    .eq('id', jobId);
}

// Atomically claim one queued job.
async function claimJob() {
  const token = `${WORKER_ID}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const { data, error } = await supabase
    .from('character_animation_jobs')
    .update({
      status: 'rendering',
      stage: 'rendering',
      stage_message: 'Claimed by worker',
      claim_token: token,
      worker_id: WORKER_ID,
      claimed_at: new Date().toISOString(),
      heartbeat_at: new Date().toISOString(),
      attempt_count: supabase.rpc ? undefined : undefined,
    })
    .eq('status', 'queued')
    .is('claim_token', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .select();
  if (error) {
    console.error('[character-worker] claim failed:', error.message);
    return null;
  }
  return data && data[0] ? { job: data[0], token } : null;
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
      updated_at: new Date().toISOString(),
    })
    .eq('id', job.id);
}

async function renderJob(job) {
  const project = job.project;
  if (!project || !project.scenes || !project.scenes.length) throw new Error('Job has no project JSON.');

  const bund = await getBundle();
  const inputProps = { project, audioSrc: null };
  const composition = await selectComposition({
    serveUrl: bund,
    id: 'CharacterEngineVideo',
    inputProps,
  });

  await supabase
    .from('character_animation_jobs')
    .update({ stage: 'rendering', stage_message: 'Rendering frames…' })
    .eq('id', job.id);

  const outPath = path.join(os.tmpdir(), `character-${job.id}.mp4`);
  await renderMedia({
    composition,
    serveUrl: bund,
    codec: 'h264',
    outputLocation: outPath,
    inputProps,
    imageFormat: 'jpeg',
    jpegQuality: 90,
    onProgress: () => {},
  });

  await supabase
    .from('character_animation_jobs')
    .update({ stage: 'uploading', stage_message: 'Uploading video…' })
    .eq('id', job.id);

  const buffer = fs.readFileSync(outPath);
  const storagePath = `${job.id}.mp4`;
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, buffer, { contentType: 'video/mp4', upsert: true });
  if (uploadError) throw new Error(`Upload failed: ${uploadError.message} (create the '${BUCKET}' bucket in Supabase Storage)`);
  fs.unlinkSync(outPath);

  const { data: publicUrl } = supabase.storage.from(BUCKET).getPublicUrl(storagePath);
  await supabase
    .from('character_animation_jobs')
    .update({
      status: 'completed',
      stage: 'completed',
      stage_message: 'Done',
      video_url: publicUrl.publicUrl,
      claim_token: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', job.id);
  console.log(`[character-worker] job ${job.id} completed -> ${publicUrl.publicUrl}`);
}

async function loop() {
  console.log(`[character-worker] ${WORKER_ID} polling every ${POLL_MS / 1000}s`);
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const claimed = await claimJob();
      if (claimed) {
        try {
          await renderJob(claimed.job);
        } catch (err) {
          console.error('[character-worker] render failed:', err.message);
          await fail(claimed.job, err.message);
        }
      }
    } catch (err) {
      console.error('[character-worker] loop error:', err.message);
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

module.exports = { claimJob, renderJob };
