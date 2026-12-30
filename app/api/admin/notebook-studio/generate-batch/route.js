import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { generateWithFallback } from '@/lib/llmFallbackChain';
import { parseJsonFromText } from '@/lib/robustJsonParse';
import { renderNotebookImage, renderNotebookPages } from '@/lib/notebook-studio/render';
import { resolveImageBlocks, findPicture } from '@/lib/notebook-studio/images';
import { generateIllustration } from '@/lib/notebook-studio/illustrate.mjs';
import { uploadStoredAsset, removeStoredAsset } from '@/lib/storage/videoStorage.js';

export const maxDuration = 300;

const CATEGORIES = [
  { key: 'topic_of_the_day', label: 'Topic of the Day', instruction: 'Create a clear mini-lesson introducing a JAMB topic, why it matters, and 3 key learning points.' },
  { key: 'question_of_the_day', label: 'Question of the Day', instruction: 'Create one challenging JAMB-style multiple-choice question with four plausible options A-D, the correct answer, and a concise explanation. Put the answer in a clearly labelled Answer section at the end.' },
  { key: 'fact_of_the_day', label: 'Fact of the Day', instruction: 'Create one surprising but verifiable subject fact, explain why it is true, and add one useful takeaway.' },
  { key: 'lesson_note', label: 'Lesson Notes', instruction: 'Create concise, well-structured JAMB lesson notes with definitions, key points, examples and a short check-your-understanding question.' },
  { key: 'quick_revision', label: 'Quick Revision', instruction: 'Create a compact last-minute revision sheet with must-know facts, formulas or rules where relevant, and common exam traps.' },
  { key: 'exam_tips', label: 'Exam Tips', instruction: 'Create practical JAMB examination advice specific to this subject/topic. Avoid generic motivational filler.' },
];

const TEXT_TYPES = ['heading', 'subheading', 'paragraph', 'bullet', 'numbered', 'definition', 'example', 'formula', 'question', 'answer', 'note', 'keypoint', 'examfocus'];
const VISUAL_TYPES = ['flow', 'table', 'mindmap', 'diagram', 'image'];
const SECTION_TYPES = [...TEXT_TYPES, ...VISUAL_TYPES];
const IMAGE_MODES = ['off', 'diagrams', 'illustrated', 'photos'];
const MAX_DIAGRAMS_PER_RUN = Math.max(0, Number(process.env.NOTEBOOK_MAX_DIAGRAMS ?? 6)); // each one is a paid image call
const DIAGRAM_TIME_BUDGET_MS = 235_000; // stay inside maxDuration: after this, no new illustrations are started

// A block is valid when it has what its type needs: text for text blocks, steps for a flow,
// a header and rows for a table, a search query and caption for an image.
function validSection(section) {
  if (!section || typeof section !== 'object' || !SECTION_TYPES.includes(section.type)) return false;
  const hasText = typeof section.text === 'string' && section.text.trim();
  if (section.type === 'flow') return Array.isArray(section.steps) && section.steps.filter((step) => typeof step === 'string' && step.trim()).length >= 2;
  if (section.type === 'table') return Array.isArray(section.header) && section.header.length >= 2 && Array.isArray(section.rows) && section.rows.length >= 1 && section.rows.every(Array.isArray);
  if (section.type === 'image') return typeof section.query === 'string' && section.query.trim() && hasText;
  if (section.type === 'diagram') return hasText && typeof section.draw === 'string' && section.draw.trim().length >= 12 && Array.isArray(section.labels) && section.labels.filter((l) => typeof l === 'string' && l.trim()).length >= 3;
  if (section.type === 'mindmap') return hasText && Array.isArray(section.branches) && section.branches.filter((b) => b && typeof b.label === 'string' && b.label.trim()).length >= 3;
  return Boolean(hasText);
}

// Plain-text version of a block, used for the draft body (search, captions, accessibility).
function sectionText(section) {
  if (section.type === 'flow') return `${section.text ? `${section.text.trim()}: ` : ''}${section.steps.join(' -> ')}`;
  if (section.type === 'table') return [section.header.join(' | '), ...section.rows.map((row) => row.join(' | '))].join('\n');
  if (section.type === 'mindmap') return `${section.text}: ${section.branches.map((b) => `${b.label}${b.note ? ` (${b.note})` : ''}`).join('; ')}`;
  if (section.type === 'diagram') return `Figure: ${section.text}. Parts: ${(section.labels || []).join(', ')}`;
  return String(section.text || '').trim();
}

// Applies the admin's Images setting to what the AI returned:
//   off         removes every visual block
//   diagrams    keeps the diagrams we draw ourselves: flows, tables and mind maps
//   illustrated also asks an image model for labelled illustrations (needs a billing-enabled Gemini key)
//   photos      everything above plus stock pictures from Wikimedia Commons, Pexels and Pixabay
// Anything that cannot be produced is dropped (never an empty frame) and explained in `warnings`.
async function applyImageMode(pages, imageMode, ctx = {}) {
  const warnings = ctx.warnings || [];
  const own = ['flow', 'table', 'mindmap'];
  const allowed = imageMode === 'off' ? [] : imageMode === 'diagrams' ? own : imageMode === 'illustrated' ? [...own, 'diagram'] : [...own, 'diagram', 'image'];
  let result = pages.map((page) => ({ ...page, sections: page.sections.filter((section) => !VISUAL_TYPES.includes(section.type) || allowed.includes(section.type)) }));

  if (allowed.includes('diagram')) {
    // one illustration per page, a few per note, generated in parallel; each failure only costs that figure
    const budget = ctx.diagramBudget || { left: MAX_DIAGRAMS_PER_RUN, dropped: 0 };
    const jobs = [];
    result = result.map((page, pi) => {
      let usedOnPage = 0;
      return {
        ...page,
        sections: page.sections.filter((section, si) => {
          if (section.type !== 'diagram') return true;
          if (usedOnPage >= 1) return false;
          if (budget.left <= 0) { budget.dropped += 1; return false; }
          usedOnPage += 1; budget.left -= 1;
          jobs.push({ pi, section });
          return true;
        }),
      };
    });
    const resolved = await Promise.all(jobs.map(async ({ section }) => {
      if (Date.now() > (ctx.deadline || Infinity)) { warnings.push(`Illustration "${section.text}" skipped: not enough time left in this run. Generate fewer notes at once.`); return { section, ok: null }; }
      try {
        const art = await generateIllustration({ draw: section.draw, labels: section.labels });
        if (!art.pins.length) warnings.push(`Illustration "${section.text}" has no labels: the labelling step could not place any part with confidence, so the picture is shown without labels.`);
        return { section, ok: { ...section, dataUri: art.dataUri, imgW: art.imgW, imgH: art.imgH, pins: art.pins } };
      } catch (error) {
        // fall back to a credited web picture of the same subject rather than leaving the page without a figure
        const stock = await findPicture(String(section.text).replace(/[^\w\s-]/g, ' ').trim()).catch(() => null);
        warnings.push(`Illustration "${section.text}" could not be generated (${String(error.message).slice(0, 160)})${stock ? '; a credited web picture was used instead, check it matches' : '; the figure was left out'}.`);
        return { section, ok: stock ? { type: 'image', text: section.text, ...stock } : null };
      }
    }));
    const byRef = new Map(resolved.map((r) => [r.section, r.ok]));
    result = result.map((page) => ({
      ...page,
      sections: page.sections.map((section) => (section.type === 'diagram' ? byRef.get(section) : section)).filter(Boolean),
    }));
  }
  return imageMode === 'photos' ? resolveImageBlocks(result) : result;
}

function visualRules(imageMode) {
  if (imageMode === 'off') return '- Do not use flow, table, mindmap, diagram or image blocks.';
  const lines = [
    '- Make the notes visual. Use a flow block for any process, cycle or sequence: {"type":"flow","steps":["short step","short step","short step"]} with 3 to 6 steps of at most 7 words each. Use a table block for any comparison: {"type":"table","header":["Feature","A","B"],"rows":[["...","...","..."]]} with 2 to 4 columns, 2 to 5 rows and cells of at most 8 words. Use a mindmap block to organise a topic that has several parts or kinds (types of nouns, parts of speech, branches of government, types of rock): {"type":"mindmap","text":"Central topic","branches":[{"label":"Branch","note":"short explanation"}]} with 3 to 8 branches, a label of at most 3 words and a note of at most 10 words. Put a short subheading block before each flow, table or mindmap saying what it shows. Only put facts supported by the source material in them.',
  ];
  if (imageMode === 'illustrated' || imageMode === 'photos') {
    lines.push('- Add an illustrated, labelled diagram wherever a picture would genuinely help the student understand, at most one per page: {"type":"diagram","text":"Figure title, e.g. A typical bacterial cell","draw":"one precise sentence or two describing a single simple textbook illustration and where the main parts are","labels":["Part name","Part name","Part name"]}. Give 4 to 8 labels: standard textbook names of 1 to 3 words, each naming a separate, clearly visible part of that one drawing. Use diagram for things that can be drawn: cells, organs, body systems, plants, animals, apparatus, circuits, waves, geometry, maps and landforms, the water or carbon cycle. For language, literature, government, economics and other abstract topics use mindmap, table or flow instead. Do not use a diagram for something that cannot be drawn in one picture.');
  }
  if (imageMode === 'photos') {
    lines.push('- You may also add at most one image block per page: {"type":"image","query":"3 to 5 word web search","text":"short caption"}. It is a real photograph fetched from the web, so use it only for something clearly visual and never claim specific labels in the caption.');
  }
  return lines.join('\n');
}

const MORE_CONTENT_NOTE = 'Be generous with real teaching content: explain the why and how, give a worked example or concrete illustration, and add a memory aid or common mistake where it helps. Avoid filler and repetition.';
const THEME_KEYS = ['blue', 'auto', 'green', 'orange', 'purple', 'red', 'teal'];
const MAX_PAGES = 5;
const MAX_MULTI_PAGE_NOTES = 3; // each multi-page note is its own AI call plus several renders

const PAGE_PLANS = {
  2: [
    'Page 1: definitions, the core concept and how it works',
    'Page 2: worked example, key points, exam focus and practice questions with answers',
  ],
  3: [
    'Page 1: introduction - clear definitions and the core idea',
    'Page 2: how it works - step-by-step explanation, comparisons or table-style labelled points, and a worked example',
    'Page 3: key points, exam focus (common traps) and practice questions with answers',
  ],
  4: [
    'Page 1: introduction - clear definitions and the core idea',
    'Page 2: how it works - step-by-step explanation and labelled points',
    'Page 3: worked examples and comparisons',
    'Page 4: key points, exam focus (common traps) and practice questions with answers',
  ],
  5: [
    'Page 1: introduction - clear definitions and the core idea',
    'Page 2: core concepts explained step by step',
    'Page 3: comparison, process or diagram-style labelled points a student can picture',
    'Page 4: worked examples and common mistakes',
    'Page 5: key points, exam focus (common traps) and practice questions with answers',
  ],
};

const ASCII_RULE = `The text is drawn by a handwriting engine that only knows ordinary keyboard characters. Write ASCII only: powers with ^ (m/s^2, x^2, 10^-3), subscripts with _ only when needed (chemical formulas such as H2O, CO2 and C6H12O6 are written plainly), arrows as ->, multiplication as x, division as /, "<=" and ">=" for inequalities, "sqrt(x)" for roots, and write degrees as 90^o. Never use Unicode symbols such as superscript digits, subscript digits, arrows, multiplication signs, fractions or Greek letters.`;

function clean(value) {
  return String(value || '').replace(/<[^>]*>/g, '').trim();
}

function buildPrompt(category, assets, imageMode = 'diagrams') {
  const source = assets.map((asset, index) => ({
    slot: index + 1,
    knowledgeAssetId: asset.id,
    topic: asset.keyword,
    subject: asset.subject,
    summary: asset.summary,
    keyConcepts: asset.key_concepts || [],
    definitions: asset.definitions || [],
    examples: asset.examples || [],
    facts: asset.facts || [],
    commonMistakes: asset.common_mistakes || [],
  }));
  return `You are the academic content editor for Shiney Brain Academy, a Nigerian JAMB preparation platform.
Create exactly ${assets.length} distinct social-learning notebook posts for the category "${category.label}".
For each item, use the corresponding source slot below. Keep every claim scientifically/academically accurate and appropriate for JAMB candidates. Do not invent facts, formulas, syllabus claims, or past-question provenance. If the source material is insufficient for a factual claim, stay within what it supports.
Category-specific instruction: ${category.instruction}

Source slots (each output item must use the matching slot number):
${JSON.stringify(source)}

Requirements:
- Every item must be useful on its own and clearly focused on its assigned topic.
- Avoid repeating the same explanation or question angle.
- Create a genuinely useful, detailed notebook lesson: target 150-210 words across 12-20 short structured blocks. Explain the key idea, how or why it works, important facts and a relevant example; do not reduce the lesson to thin definitions or motivational filler. Keep each text block to one or two handwritten lines so the complete note remains readable on one page.
${visualRules(imageMode)}
- Organise it like a teacher's board notes: heading blocks written as "PART A: ...", "PART B: ...", "PART C: ..."; under each, subheading blocks that are short numbered labels ending in a colon (for example "1. Definition:", "2. Examples:"); then bullet blocks with the short points. Finish a lesson with a short practice question where it suits the category.
- Return structured sections, not a single paragraph. Allowed section types: heading, subheading, paragraph, bullet, numbered, definition, example, formula, question, answer, note, keypoint, examfocus${imageMode === 'off' ? '' : ', flow, table, mindmap'}${imageMode === 'illustrated' || imageMode === 'photos' ? ', diagram' : ''}${imageMode === 'photos' ? ', image' : ''}. Use keypoint for a must-remember line (at most 3) and examfocus for a common exam trap (at most 2).
- Use heading for a major section, subheading for a numbered section, bullet for short points, definition for key terms, example for worked examples, formula for equations, question for practice prompts, answer for answers, and note for exam cautions.
- For Question of the Day, include one question block, exactly four option bullet blocks (prefix each option with A), B), C), D)), one answer block and one explanation paragraph.
- Use plain text, no markdown tables, no HTML, no emojis, no hashtags.
- The text is drawn by a handwriting engine that only knows ordinary keyboard characters. Write ASCII only: powers with ^ (m/s^2, x^2, 10^-3), subscripts with _ only when needed (chemical formulas such as H2O, CO2 and C6H12O6 are written plainly), arrows as ->, multiplication as x, division as /, "<=" and ">=" for inequalities, "sqrt(x)" for roots, and write degrees as 90^o. Never use Unicode symbols such as superscript digits, subscript digits, arrows, multiplication signs, fractions or Greek letters.
- Return exactly ${assets.length} items in the same slot order.

Return ONLY JSON:
{"items":[{"slot":1,"title":"...","sections":[{"type":"heading","text":"..."}]}]}`;
}

function buildPagedPrompt(category, asset, pages, imageMode) {
  const source = {
    topic: asset.keyword,
    subject: asset.subject,
    summary: asset.summary,
    keyConcepts: asset.key_concepts || [],
    definitions: asset.definitions || [],
    examples: asset.examples || [],
    facts: asset.facts || [],
    commonMistakes: asset.common_mistakes || [],
  };
  return `You are the academic content editor for Shiney Brain Academy, a Nigerian JAMB preparation platform.
Create ONE multi-page handwritten notebook lesson of exactly ${pages} pages for the category "${category.label}" on the topic below.
Keep every claim scientifically/academically accurate and appropriate for JAMB candidates. Do not invent facts, formulas, syllabus claims, or past-question provenance. If the source material is insufficient for a factual claim, stay within what it supports.
Category-specific instruction: ${category.instruction}

Source material:
${JSON.stringify(source)}

Page plan (follow it, one entry per page, in order):
${PAGE_PLANS[pages].map((line) => `- ${line}`).join('\n')}

Requirements:
- Every page must stand on its own as a readable board-notes page, but pages must NOT repeat each other. Together they should teach the topic properly.
- Each page has its own short title (for example "Photosynthesis: Key Points") and 12-18 structured blocks, roughly 160-220 words of real content per page. ${MORE_CONTENT_NOTE} Each text block is one or two handwritten lines.
- Organise each page like a teacher's board notes: heading blocks written as "PART A: ...", "PART B: ...", then subheading blocks that are short numbered labels ending in a colon (for example "1. Definition:"), then bullet blocks with the short points.
- Allowed block types: heading, subheading, paragraph, bullet, numbered, definition, example, formula, question, answer, note, keypoint, examfocus${imageMode === 'off' ? '' : ', flow, table, mindmap'}${imageMode === 'illustrated' || imageMode === 'photos' ? ', diagram' : ''}${imageMode === 'photos' ? ', image' : ''}.
- Use keypoint for the must-remember points (one short line each, at most 4 per page) and examfocus for common exam traps or what examiners test (one short line each, at most 2 per page). Use formula for equations, example for worked examples, question and answer for practice.
${visualRules(imageMode)}
- Use plain text, no markdown tables, no HTML, no emojis, no hashtags.
- ${ASCII_RULE}

Return ONLY JSON:
{"title":"...","pages":[{"title":"...","sections":[{"type":"heading","text":"..."}]}]}
The "pages" array must contain exactly ${pages} pages.`;
}

function validPaged(value, pages) {
  return value && typeof value.title === 'string' && value.title.trim() &&
    Array.isArray(value.pages) && value.pages.length === pages &&
    value.pages.every((page) => page && typeof page.title === 'string' && page.title.trim() &&
      Array.isArray(page.sections) && page.sections.length >= 8 && page.sections.length <= 26 &&
      page.sections.every(validSection));
}

// Renders every page first (nothing is written if any page cannot be drawn), then saves the draft and
// uploads the pages. One page keeps the original storage layout and role; several pages are stored as
// carousel slides (media_files.role = 'carousel_slide', ordered by position), which the Social Engine
// already previews, downloads as a zip and publishes as an Instagram/Facebook carousel.
async function renderAndSavePost({ supabase, batchId, asset, category, title, pages, template, theme, contact, imageMode, usedProvider }) {
  const shared = { subject: asset.subject, topic: asset.keyword, template, category: category.label, exam: 'JAMB', theme, contact, autoTrim: true };
  const multi = pages.length > 1;
  const images = multi
    ? await renderNotebookPages({ pages, ...shared })
    : [await renderNotebookImage({ ...shared, title: pages[0].title, content: pages[0].sections.map(sectionText).join('\n'), sections: pages[0].sections })];

  const allSections = pages.flatMap((page) => page.sections);
  const body = multi
    ? pages.map((page, i) => `Page ${i + 1}: ${page.title}\n${page.sections.map(sectionText).join('\n')}`).join('\n\n')
    : allSections.map(sectionText).join('\n');
  // Embedded picture data stays out of the database row; the rendered PNGs hold the pictures.
  const storable = (list) => list.map((section) => { const { dataUri, imgW, imgH, pins, ...rest } = section; return rest; });

  let contentAssetId = null;
  const uploaded = [];
  try {
    const { data: inserted, error: insertError } = await supabase
      .from('content_assets')
      .insert({
        knowledge_asset_id: asset.id,
        asset_type: 'notebook_post',
        platform: null,
        format: 'image',
        title: title.trim(),
        body,
        metadata: {
          notebookStudio: true,
          batchId,
          category: category.key,
          categoryLabel: category.label,
          sections: storable(pages[0].sections),
          pages: multi ? pages.map((page) => ({ ...page, sections: storable(page.sections) })) : undefined,
          pageCount: pages.length,
          subject: asset.subject,
          topic: asset.keyword,
          exam: 'JAMB',
          template,
          theme,
          contactFooter: Boolean(contact),
          imageMode,
          generationProvider: usedProvider || null,
        },
        status: 'draft',
        generated_by: usedProvider || 'content-engine',
      })
      .select('id')
      .single();
    if (insertError) throw insertError;
    contentAssetId = inserted.id;

    const urls = [];
    for (let i = 0; i < images.length; i++) {
      const storagePath = multi
        ? `images/notebook-studio/${batchId}/${contentAssetId}-p${i + 1}.png`
        : `images/notebook-studio/${batchId}/${contentAssetId}.png`;
      const stored = await uploadStoredAsset({ supabase, bucket: 'carousel-slides', storagePath, buffer: images[i], contentType: 'image/png' });
      uploaded.push(storagePath);
      urls.push(stored.url);

      const { error: mediaError } = await supabase.from('media_files').insert({
        content_asset_id: contentAssetId,
        media_type: 'image',
        role: multi ? 'carousel_slide' : 'primary',
        position: i,
        url: stored.url,
        storage_path: storagePath,
        width: 1200,
        height: 1600,
        file_size_bytes: images[i].length,
        mime_type: 'image/png',
        source: 'render',
        alt_text: `${category.label}: ${title}${multi ? ` (page ${i + 1} of ${images.length})` : ''}`,
      });
      if (mediaError) throw mediaError;
    }
    return { id: contentAssetId, title, subject: asset.subject, topic: asset.keyword, category: category.key, imageUrl: urls[0], imageUrls: urls, pageCount: images.length, status: 'draft' };
  } catch (error) {
    // Never leave a half-saved note (no images, or only some pages) for the Social Engine to show.
    if (contentAssetId) {
      await supabase.from('media_files').delete().eq('content_asset_id', contentAssetId);
      await supabase.from('content_assets').delete().eq('id', contentAssetId);
    }
    for (const storagePath of uploaded) {
      await removeStoredAsset({ supabase, bucket: 'carousel-slides', storagePath }).catch((cleanupError) => console.error('Notebook image cleanup failed:', cleanupError.message));
    }
    throw error;
  }
}

function validBatch(value, count) {
  return value && Array.isArray(value.items) && value.items.length === count &&
    value.items.every((item, index) => item && item.slot === index + 1 &&
      typeof item.title === 'string' && item.title.trim() &&
      Array.isArray(item.sections) && item.sections.length >= 8 && item.sections.length <= 26 &&
      item.sections.every(validSection));
}

export async function POST(request) {
  const { response } = await requireAdminApi();
  if (response) return response;
  try {
    const body = await request.json();
    const subjects = Array.isArray(body.subjects) ? [...new Set(body.subjects.map(clean).filter(Boolean))] : [];
    const template = ['classic', 'premium', 'revision'].includes(body.template) ? body.template : 'classic';
    const pageCount = Math.min(MAX_PAGES, Math.max(1, Math.floor(Number(body.pages) || 1)));
    const theme = THEME_KEYS.includes(body.colorTheme) ? body.colorTheme : 'blue';
    const contact = String(body.contact || '').split(/\r?\n/).map((line) => line.replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90)).filter(Boolean).slice(0, 3).join('\n');
    const imageMode = IMAGE_MODES.includes(body.imageMode) ? body.imageMode : 'diagrams';
    const warnings = [];
    const deadline = Date.now() + DIAGRAM_TIME_BUDGET_MS;
    const diagramBudget = { left: MAX_DIAGRAMS_PER_RUN, dropped: 0 };
    const maxCount = pageCount > 1 ? MAX_MULTI_PAGE_NOTES : 30;
    const requestedCount = Math.min(maxCount, Math.max(1, Number(body.count ?? (Number(body.perCategory) || 5) * (body.category === 'all' || !body.category ? CATEGORIES.length : 1)) || maxCount));
    const categoryKey = typeof body.category === 'string' ? body.category : 'all';
    const selectedCategory = categoryKey === 'all' ? null : CATEGORIES.find((item) => item.key === categoryKey);
    if (categoryKey !== 'all' && !selectedCategory) return NextResponse.json({ error: 'Choose a valid notebook content type.' }, { status: 400 });
    if (pageCount > 1 && !selectedCategory) return NextResponse.json({ error: `Choose a content type for multi-page notes (up to ${MAX_MULTI_PAGE_NOTES} notes of ${pageCount} pages per run).` }, { status: 400 });
    if (requestedCount < 30 && !selectedCategory) return NextResponse.json({ error: 'Choose a content type when generating fewer than 30 images.' }, { status: 400 });
    const categoriesToGenerate = selectedCategory ? [selectedCategory] : CATEGORIES;
    const perCategory = selectedCategory ? requestedCount : 5;
    if (!subjects.length) return NextResponse.json({ error: 'Select at least one subject.' }, { status: 400 });

    const supabase = createAdminClient();
    const { data: allAssets, error: assetError } = await supabase
      .from('knowledge_assets')
      .select('id, keyword, subject, summary, key_concepts, definitions, examples, facts, common_mistakes, exam_type')
      .in('subject', subjects)
      .contains('exam_type', ['JAMB'])
      .order('created_at', { ascending: false })
      .limit(250);

    if (assetError) throw assetError;
    if (!allAssets?.length) return NextResponse.json({ error: 'No JAMB Knowledge Assets were found for the selected subjects.' }, { status: 404 });

    const assetsBySubject = new Map(subjects.map((subject) => [subject, allAssets.filter((asset) => asset.subject === subject)]));
    const chosenAssets = Array.from({ length: perCategory }, (_, index) => {
      const subject = subjects[index % subjects.length];
      const pool = assetsBySubject.get(subject) || [];
      return pool[index % Math.max(1, pool.length)] || allAssets[index % allAssets.length];
    }).filter(Boolean);

    if (chosenAssets.length < perCategory) {
      return NextResponse.json({ error: `Only ${chosenAssets.length} suitable topics were found; ${perCategory} are required.` }, { status: 422 });
    }

    const batchId = crypto.randomUUID();
    const results = [];
    const failures = [];

    for (const category of categoriesToGenerate) {
      if (pageCount > 1) {
        // Multi-page: one AI call per note (a whole batch of multi-page notes would not fit one response).
        for (const asset of chosenAssets) {
          try {
            const prompt = buildPagedPrompt(category, asset, pageCount, imageMode);
            const { result, usedProvider, errors } = await generateWithFallback(
              prompt,
              (text) => { try { return parseJsonFromText(text, 'object'); } catch { return null; } },
              (parsed) => validPaged(parsed, pageCount),
              8192
            );
            if (!result) throw new Error(errors?.join('; ') || 'Content generation failed.');
            const pagesReady = await applyImageMode(result.pages, imageMode, { warnings, deadline, diagramBudget });
            const saved = await renderAndSavePost({ supabase, batchId, asset, category, title: result.title, pages: pagesReady, template, theme, contact, imageMode, usedProvider });
            results.push(saved);
          } catch (itemError) {
            failures.push({ category: category.key, topic: asset.keyword, error: itemError.message });
          }
        }
        continue;
      }

      try {
        const prompt = buildPrompt(category, chosenAssets, category.key === 'question_of_the_day' ? 'off' : imageMode);
        const { result, usedProvider, errors } = await generateWithFallback(
          prompt,
          (text) => { try { return parseJsonFromText(text, 'object'); } catch { return null; } },
          (parsed) => validBatch(parsed, perCategory),
          4096
        );
        if (!result) throw new Error(errors?.join('; ') || 'Content generation failed.');

        for (let index = 0; index < result.items.length; index++) {
          const item = result.items[index];
          const asset = chosenAssets[index];
          try {
            const pagesReady = await applyImageMode([{ title: item.title, sections: item.sections }], imageMode, { warnings, deadline, diagramBudget });
            const saved = await renderAndSavePost({
              supabase, batchId, asset, category, title: item.title,
              pages: pagesReady,
              template, theme, contact, imageMode, usedProvider,
            });
            results.push(saved);
          } catch (itemError) {
            failures.push({ category: category.key, topic: asset.keyword, error: itemError.message });
          }
        }
      } catch (categoryError) {
        failures.push({ category: category.key, error: categoryError.message });
      }
    }

    return NextResponse.json({
      success: results.length > 0,
      batchId,
      requested: categoriesToGenerate.length * perCategory,
      pages: pageCount,
      warnings: diagramBudget.dropped ? [...warnings, `Only ${MAX_DIAGRAMS_PER_RUN} illustrations are generated per run (each is a paid image call), so ${diagramBudget.dropped} diagram(s) were left out. Run again for more.`] : warnings,
      generated: results.length,
      failed: failures.length,
      results,
      failures,
    });
  } catch (error) {
    console.error('Notebook Studio batch generation failed:', error);
    return NextResponse.json({ error: error.message || 'Notebook batch generation failed.' }, { status: 500 });
  }
}
