/* ============================================================
 * Scene planner — turns a topic or script into a structured plan.
 * Detects: single | comparison | sequential | labels | classic
 * Uses z-ai chat with strict JSON; heuristic fallback.
 * ============================================================ */
'use strict';
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileP = promisify(execFile);

const ZAI = 'z-ai';

function llm(prompt, system) {
  return new Promise((resolve, reject) => {
    execFileP(ZAI, ['chat', '-p', prompt, ...(system ? ['-s', system] : [])], { maxBuffer: 20 * 1024 * 1024, timeout: 180000 })
      .then(({ stdout }) => {
        try {
          // CLI prints banner lines before the JSON — extract the JSON object
          const start = stdout.indexOf('{');
          const end = stdout.lastIndexOf('}');
          if (start === -1 || end === -1 || end <= start) throw new Error('no JSON in CLI output');
          const j = JSON.parse(stdout.slice(start, end + 1));
          resolve(j.choices[0].message.content);
        } catch (e) { reject(new Error('LLM parse error: ' + e.message)); }
      })
      .catch(reject);
  });
}

function extractJSON(text) {
  if (!text) throw new Error('empty LLM response');
  let s = text.trim();
  // strip code fences
  s = s.replace(/^```(json)?/i, '').replace(/```$/, '').trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('no JSON object in LLM response');
  return JSON.parse(s.slice(start, end + 1));
}

/* ---------- validation ---------- */
const GESTURES = ['auto', 'point-left', 'point-right', 'point-up', 'point-down', 'explain', 'think', 'surprised', 'neutral', 'wave', 'idle'];

function validatePlan(plan, opts) {
  if (!plan || typeof plan !== 'object') throw new Error('plan not an object');
  if (!plan.title || typeof plan.title !== 'string') throw new Error('missing title');
  const MODES = ['single', 'comparison', 'sequential', 'labels', 'classic'];
  if (!MODES.includes(plan.mode)) throw new Error('bad mode ' + plan.mode);
  if (!Array.isArray(plan.scenes) || plan.scenes.length < 2) throw new Error('need >=2 scenes');
  if (plan.mode === 'comparison' && (!Array.isArray(plan.images) || plan.images.length < 2)) {
    throw new Error('comparison mode requires >= 2 independent image subjects');
  }
  if (['single', 'comparison', 'sequential'].includes(plan.mode) && (!Array.isArray(plan.images) || plan.images.length === 0)) {
    throw new Error('mode requires images manifest');
  }
  const seen = new Set();
  plan.scenes = plan.scenes.map((s, i) => {
    if (!s || typeof s.narration !== 'string' || !s.narration.trim()) throw new Error('scene ' + i + ' missing narration');
    const id = s.id || ('s' + (i + 1));
    if (seen.has(id)) throw new Error('duplicate scene id');
    seen.add(id);
    let imgIdx = null;
    if (typeof s.imageIndex === 'number') {
      if (s.imageIndex < 0 || s.imageIndex >= plan.images.length) imgIdx = null; else imgIdx = s.imageIndex;
    }
    return {
      id, role: s.role || 'point',
      narration: s.narration.trim(),
      label: typeof s.label === 'string' ? s.label : null,
      imageIndex: imgIdx,
      gesture: GESTURES.includes(s.gesture) ? s.gesture : 'auto',
      highlight: ['a', 'b', 'both', 'none'].includes(s.highlight) ? s.highlight : 'none'
    };
  });
  plan.images = plan.images.map((im, i) => ({
    id: i,
    query: String(im.query || '').trim(),
    label: String(im.label || '').slice(0, 24),
    kind: ['diagram', 'photo', 'illustration'].includes(im.kind) ? im.kind : 'photo'
  }));
  for (const im of plan.images) if (!im.query) throw new Error('image manifest missing query');
  plan.summary = String(plan.summary || plan.title);
  return plan;
}

/* ---------- prompts ---------- */
function systemPrompt() {
  return `You are the scene planner for an educational short-video studio ("SBA Stickman Studio").
A stickman presenter explains topics beside images. You output ONLY a JSON object, no markdown, no commentary.

Decide the mode:
- "comparison": the topic contrasts TWO distinct subjects (e.g. "arteries vs veins"). The images manifest MUST contain exactly 2 INDEPENDENT entries, one per subject (never one image for both).
- "single": one concept best explained with one hero image.
- "sequential": a process/stages explained with a DIFFERENT image per stage (images manifest has one entry per stage, reused across scenes via imageIndex).
- "labels": concept best explained with keyword labels and NO image (images manifest empty).
- "classic": storytelling/explanation not needing images.

JSON schema:
{
 "title": "short punchy title (max 6 words)",
 "mode": "single|comparison|sequential|labels|classic",
 "summary": "one sentence",
 "images": [{"query": "specific descriptive English image search query ... labeled diagram/photo", "label": "SHORT LABEL", "kind": "diagram|photo|illustration"}],
 "scenes": [
   {"id":"s1","role":"intro","narration":"1-2 short spoken sentences (max ~20 words)","imageIndex":0|null,"gesture":"auto","highlight":"none","label":null},
   {"id":"s2","role":"subject_a|subject_b|step|point|differences|summary","narration":"...","imageIndex":0,"gesture":"auto","highlight":"a|b|both|none","label":"LABEL or null"}
 ]
}

Rules:
- 4 to 7 scenes total. First scene role "intro", last scene role "summary".
- Narration: plain spoken English, punchy, no emoji, no markdown, no stage directions. Each scene max ~22 words.
- Image search queries must be specific and self-contained in English (e.g. "labeled diagram of human artery cross section"), and mention "labeled diagram" or "anatomy diagram" for science subjects, or "photo of ..." otherwise.
- comparison mode scene order MUST be: intro, subject_a (imageIndex 0, highlight "a"), subject_b (imageIndex 1, highlight "b"), differences (highlight "both"), summary.
- sequential mode: scenes of role "step" reference each stage image by index; every step should use a DIFFERENT imageIndex in order (only reuse when a step is truly about the same stage); the summary may reuse the first image.
- labels mode: images array empty; scenes have imageIndex null; include 3-5 short keyword labels inside narration naturally.
- kind: "diagram" for anatomy/science/structure, "photo" for real-world objects, "illustration" otherwise.
- NEVER answer with anything outside the JSON.`;
}

function buildPrompt(opts) {
  let p = `Create the plan for this topic: "${opts.topic}"`;
  if (opts.script) p = `Create the plan for this narration script. Split it into scenes and choose the best mode and image queries per subject:\n"""${opts.script}"""`;
  p += `\nAudience: ${opts.audience || 'students'}. Video length target: ${opts.lengthHint || '30-50 seconds'} (4-7 scenes).`;
  if (opts.mode && opts.mode !== 'auto') p += `\nFORCE mode to "${opts.mode}" (override your own choice).`;
  p += `\nReturn ONLY the JSON object.`;
  return p;
}

/* ---------- heuristic fallback (never hard-fails) ---------- */
function subjectFromTopic(topic) {
  let s = topic.toLowerCase().trim();
  s = s.replace(/^(how|what|why|when)\s+(does|do|did|the|a|an|is|are)?\s*/i, '');
  s = s.replace(/\s+(works?|functions?|explained)\s*$/i, '');
  s = s.replace(/^the\s+/, '').replace(/\s+/g, ' ').trim();
  return s || topic.toLowerCase();
}

function heuristicPlan(opts) {
  const topic = (opts.topic || 'the topic').trim();
  const t = topic.toLowerCase();
  const isComparison = /\bvs\.?\b|\bversus\b|\bcompared to\b|difference between/.test(t) || opts.mode === 'comparison';
  if (isComparison) {
    const parts = topic.split(/\s+vs\.?\s+|\s+versus\s+|\s*—\s*/i).map(s => s.trim()).filter(Boolean);
    let a = subjectFromTopic((parts[0] || topic).replace(/[.?!]+$/, ''));
    let b = subjectFromTopic((parts[1] || topic).replace(/[.?!]+$/, ''));
    return validatePlan({
      title: topic.replace(/\s+/g, ' ').slice(0, 60),
      mode: 'comparison',
      summary: `A quick comparison of ${a} and ${b}.`,
      images: [
        { query: `labeled diagram of ${a} anatomy`, label: cap(a), kind: 'diagram' },
        { query: `labeled diagram of ${b} anatomy`, label: cap(b), kind: 'diagram' }
      ],
      scenes: [
        { id: 's1', role: 'intro', narration: `Today we compare ${a} and ${b}. Let's break it down.`, imageIndex: 0, gesture: 'auto', highlight: 'none', label: null },
        { id: 's2', role: 'subject_a', narration: `First, ${a}. Look at the diagram on the left.`, imageIndex: 0, gesture: 'auto', highlight: 'a', label: cap(a) },
        { id: 's3', role: 'subject_b', narration: `Now, ${b}. Notice the diagram on the right.`, imageIndex: 1, gesture: 'auto', highlight: 'b', label: cap(b) },
        { id: 's4', role: 'differences', narration: `The key differences matter — keep both in view as we compare them side by side.`, imageIndex: null, gesture: 'explain', highlight: 'both', label: null },
        { id: 's5', role: 'summary', narration: `That's ${a} versus ${b}. Remember the difference!`, imageIndex: null, gesture: 'neutral', highlight: 'none', label: null }
      ]
    }, opts);
  }
  // single
  const subj = subjectFromTopic(topic);
  return validatePlan({
    title: cap(topic).slice(0, 60),
    mode: 'single',
    summary: `Explaining ${subj}.`,
    images: [{ query: `labeled diagram of ${subj}`, label: cap(subj), kind: 'diagram' }],
    scenes: [
      { id: 's1', role: 'intro', narration: `Let's talk about ${subj}. Here's what you need to know.`, imageIndex: 0, gesture: 'auto', highlight: 'none', label: null },
      { id: 's2', role: 'point', narration: `Take a close look at this image — it shows the key structure.`, imageIndex: 0, gesture: 'auto', highlight: 'none', label: cap(subj) },
      { id: 's3', role: 'point', narration: `Each part plays an important role in how it all works together.`, imageIndex: 0, gesture: 'explain', highlight: 'none', label: null },
      { id: 's4', role: 'summary', narration: `That's ${subj} in a nutshell. Follow for more!`, imageIndex: 0, gesture: 'neutral', highlight: 'none', label: null }
    ]
  }, opts);
}

function cap(s) { return String(s).replace(/^./, c => c.toUpperCase()); }

/* ---------- main ---------- */
async function plan(opts, log) {
  const prompt = buildPrompt(opts);
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const out = await llm(prompt, systemPrompt());
      const plan = validatePlan(extractJSON(out), opts);
      log && log(`planner: LLM plan ok (mode=${plan.mode}, ${plan.scenes.length} scenes, ${plan.images.length} images)`);
      return plan;
    } catch (e) {
      log && log(`planner: attempt ${attempt} failed: ${e.message}`);
      if (attempt === 2) {
        log && log('planner: falling back to heuristic template');
        return heuristicPlan(opts);
      }
    }
  }
}

module.exports = { plan, validatePlan, heuristicPlan, extractJSON };
