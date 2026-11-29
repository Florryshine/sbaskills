import { NextResponse } from 'next/server';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { generateWithFallback } from '@/lib/llmFallbackChain';
import { parseJsonFromText } from '@/lib/robustJsonParse';
import { planImagePresenter, acquireImagePresenterAssets, validateImagePresenterProject } from '../../../../stickman-engine/src/image-presenter';

export const runtime = 'nodejs';
export const maxDuration = 60;
const BUCKET = 'lesson-videos';

function buildScriptPrompt(topic, subject, audience, duration) {
  return `You are an experienced science teacher and educational video scriptwriter. Create a correct, engaging spoken lesson for an Image Presenter video.
Topic: ${topic}
Subject: ${subject || 'General'}
Audience: ${audience || 'secondary-school learners'}
Target duration: ${duration || '2-3 minutes'}

Return JSON only with this exact shape:
{
  "title": "short lesson title",
  "opening": "spoken hook and clear introduction",
  "beats": [
    {
      "title": "short beat title",
      "narration": "natural spoken explanation, accurate and self-contained",
      "visualSubject": "short literal image-search phrase naming the exact visual to show",
      "visualRole": "comparison | supporting | diagram | example | summary"
    }
  ],
  "closing": "short spoken recap"
}

Rules:
- For a comparison topic (for example plant cell vs animal cell), do NOT stop after naming the two subjects. First introduce both, then include at least 4 distinct supporting visual beats that explain useful features, similarities, differences or examples, then a recap.
- For plant cell vs animal cell, suitable supporting visuals can include a plant cell wall, chloroplasts, large central vacuole, animal-cell centrioles, nucleus in both cells, and a labelled cell structure. Do not force irrelevant features.
- Each visualSubject must be a short searchable subject, not a full sentence or abstract idea. Examples: "plant cell wall micrograph", "chloroplast structure diagram", "animal cell centrioles diagram".
- Each narration must explain the visual's educational meaning. Avoid repeating the same point.
- Keep claims scientifically accurate. Do not invent facts, measurements or citations. If a fact is uncertain, omit it.
- Use 4-8 beats. For comparisons, include 5-8 beats after the opening when useful.
- Write narration as a teacher speaking naturally, not as bullet points.
- Keep the opening and closing concise. Do not include markdown or text outside JSON.`;
}
function validateGeneratedScript(value) {
  return !!value && typeof value === 'object' && typeof value.opening === 'string' &&
    Array.isArray(value.beats) && value.beats.length >= 3 &&
    value.beats.every(beat => typeof beat.title === 'string' && typeof beat.narration === 'string' && typeof beat.visualSubject === 'string' && beat.visualSubject.trim());
}

export async function POST(req) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  let body;
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 }); }

  try {
    const action = body?.action || 'plan';
    const topic = String(body?.topic || '').slice(0, 300).trim();
    if (!topic) return NextResponse.json({ error: 'Enter a lesson topic first.' }, { status: 400 });

    if (action === 'generate-script') {
      const prompt = buildScriptPrompt(topic, body?.subject, body?.audience, body?.duration);
      const generated = await generateWithFallback(
        prompt,
        text => { try { return parseJsonFromText(text, 'object'); } catch { return null; } },
        validateGeneratedScript,
        3500
      );
      if (!generated.result) return NextResponse.json({ error: 'The connected AI providers could not produce a valid lesson script. ' + (generated.errors || []).join('; ') }, { status: 502 });
      const result = generated.result;
      const visualBeats = [
        { title: 'Introduction', narration: result.opening, visualSubject: topic + ' overview', visualRole: 'example' },
        ...result.beats.map(beat => ({ title: beat.title, narration: beat.narration, visualSubject: beat.visualSubject, visualRole: beat.visualRole || 'supporting' })),
        { title: 'Summary', narration: result.closing, visualSubject: topic + ' summary educational diagram', visualRole: 'summary' },
      ];
      return NextResponse.json({
        success: true,
        script: visualBeats.map(beat => beat.narration).join('\\n\\n'),
        visualBeats,
        title: result.title || topic,
        usedProvider: generated.usedProvider,
      });
    }

    const planned = planImagePresenter({
      topic,
      script: String(body?.script || '').slice(0, 12000),
      visualBeats: Array.isArray(body?.visualBeats) ? body.visualBeats.slice(0, 10) : undefined,
      mode: body?.mode || 'auto',
      aspectRatio: body?.aspectRatio || '9:16',
      presenterId: 'prof',
      maxScenes: Math.max(1, Math.min(12, Number(body?.maxScenes) || 6)),
    });
    const plan = action === 'acquire' && body?.plan && Array.isArray(body.plan.scenes) ? body.plan : planned;
    if (action === 'plan') return NextResponse.json({ success: true, plan });

    if (action === 'enqueue') {
      const project = body?.project;
      const validation = validateImagePresenterProject(project);
      if (!validation.valid) return NextResponse.json({ error: 'Image Presenter project is invalid.', issues: validation.issues }, { status: 400 });
      const admin = createAdminClient();
      const subject = ['biology', 'chemistry', 'physics', 'mathematics', 'general'].includes(body?.subject) ? body.subject : 'general';
      const { data: existing, error: lookupError } = await admin.from('knowledge_assets').select('id').eq('keyword', String(project.title).slice(0, 200)).eq('subject', subject).limit(1);
      if (lookupError) throw new Error('Knowledge Asset lookup failed: ' + lookupError.message);
      let knowledgeAssetId = existing?.[0]?.id;
      if (!knowledgeAssetId) {
        const { data: created, error: createError } = await admin.from('knowledge_assets').insert({ keyword: String(project.title).slice(0, 200), topic_type: subject === 'general' ? 'creator_video' : 'curriculum_topic', subject, summary: 'Image Presenter lesson: ' + project.title, raw_content: JSON.stringify(project).slice(0, 12000), learning_objectives: [], key_concepts: project.scenes.map(scene => scene.title).slice(0, 20), definitions: [], examples: [], facts: [], common_mistakes: [], sub_topics: [], status: 'draft', source: 'stickman_image_presenter' }).select('id').single();
        if (createError) throw new Error('Knowledge Asset creation failed: ' + createError.message);
        knowledgeAssetId = created.id;
      }
      const { data: job, error: jobError } = await admin.from('stickman_jobs').insert({
        title: String(project.title).slice(0, 200), topic: String(project.subject || project.title).slice(0, 300), subject,
        knowledge_asset_id: knowledgeAssetId, auto_publish: body?.autoPublish !== false,
        image_presenter_project: project, script_text: '', status: 'queued', stage: 'queued',
        stage_message: 'Waiting for Stickman worker to narrate and render Image Presenter project',
        stage_updated_at: new Date().toISOString(), created_by: user?.id ?? null,
      }).select('id, title, status, stage').single();
      if (jobError) {
        if (/image_presenter_project|column/i.test(jobError.message)) throw new Error('Image Presenter database migration is not applied yet. Apply the new Phase 7 migration in Supabase.');
        throw new Error('Could not queue Image Presenter render: ' + jobError.message);
      }
      return NextResponse.json({ success: true, job }, { status: 201 });
    }
    if (action !== 'acquire') return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
    const workDir = await mkdtemp(join(tmpdir(), 'sba-image-presenter-'));
    const uploaded = [];
    try {
      const acquired = await acquireImagePresenterAssets(plan, {
        publicDir: workDir,
        aspectRatio: plan.aspectRatio,
        candidatesPerNeed: 8,
      });
      const admin = createAdminClient();
      const assets = {};
      for (const [needId, asset] of Object.entries(acquired.assets)) {
        const bytes = await readFile(join(workDir, asset.localFile));
        const storagePath = `stickman-image-presenter/${randomUUID()}/${basename(asset.localFile)}`;
        const { error } = await admin.storage.from(BUCKET).upload(storagePath, bytes, {
          contentType: 'image/jpeg', upsert: false,
        });
        if (error) throw new Error(`Image upload failed: ${error.message}`);
        uploaded.push(storagePath);
        const { data } = admin.storage.from(BUCKET).getPublicUrl(storagePath);
        assets[needId] = { ...asset, mediaUrl: data.publicUrl, localFile: storagePath, storageBucket: BUCKET };
      }
      return NextResponse.json({ success: true, plan, assets, warnings: acquired.warnings });
    } catch (error) {
      if (uploaded.length) await createAdminClient().storage.from(BUCKET).remove(uploaded).catch(() => {});
      throw error;
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  } catch (error) {
    return NextResponse.json({ error: error?.message || 'Image Presenter request failed.' }, { status: 400 });
  }
}
