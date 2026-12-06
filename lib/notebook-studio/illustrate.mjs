/*
 * AI illustrations for Notebook Studio.
 *
 * Two steps, so the text on the page is always correct:
 *   1. An image model draws the artwork with NO text on it (a cell, an organ, an apparatus...).
 *   2. A Gemini vision model points to where each requested part is. The renderer then writes the
 *      labels itself in handwriting and draws leader lines to those points.
 *
 * Plain ES module with no "@/" imports so it can also run from a terminal
 * (scripts/test-notebook-illustration.mjs). Needs a Gemini API key on a billing-enabled project:
 * Google lists image output as not available on the free tier.
 *
 * Environment (all optional except a key):
 *   GEMINI_API_KEY, GEMINI_API_KEY_1..3   keys, tried in turn (same ones the rest of SBA uses)
 *   NOTEBOOK_IMAGE_MODELS                 comma list, tried in order (model ids change often)
 *   NOTEBOOK_VISION_MODELS                comma list for the label-locating step
 *   NOTEBOOK_LABELS=off                   skip the labelling step (picture only)
 */
import sharp from 'sharp';

const API = 'https://generativelanguage.googleapis.com/v1beta/models';

const list = (value, fallback) => (value ? value.split(',').map((s) => s.trim()).filter(Boolean) : fallback);
const imageModels = () => list(process.env.NOTEBOOK_IMAGE_MODELS, ['gemini-3.1-flash-image-preview', 'gemini-nano-banana-2.1', 'gemini-2.5-flash-image']);
const visionModels = () => list(process.env.NOTEBOOK_VISION_MODELS, ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.1-flash-lite']);
const apiKeys = () => [process.env.GEMINI_API_KEY_1, process.env.GEMINI_API_KEY_2, process.env.GEMINI_API_KEY_3, process.env.GEMINI_API_KEY].filter(Boolean);

let workingImageModel = null; // remembered while the serverless instance stays warm

class GeminiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function post(model, body) {
  const keys = apiKeys();
  if (!keys.length) throw new GeminiError('No Gemini API key is configured (GEMINI_API_KEY).', 0);
  let last;
  for (const key of keys) {
    const res = await fetch(`${API}/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
    });
    if (res.ok) return res.json();
    let message = `HTTP ${res.status}`;
    try { message = (await res.json())?.error?.message || message; } catch { /* keep the status text */ }
    last = new GeminiError(message, res.status);
    // A bad key, quota or billing problem can differ per key: try the next one. Anything else will not.
    if (![401, 403, 429].includes(res.status)) break;
  }
  throw last;
}

function inlineImage(json) {
  for (const candidate of json?.candidates || []) {
    for (const part of candidate?.content?.parts || []) {
      const data = part.inlineData?.data || part.inline_data?.data;
      if (data) return Buffer.from(data, 'base64');
    }
  }
  return null;
}

async function generateArt(prompt) {
  const models = [workingImageModel, ...imageModels()].filter((m, i, all) => m && all.indexOf(m) === i);
  let firstError = null;
  for (const model of models) {
    const base = { contents: [{ role: 'user', parts: [{ text: prompt }] }] };
    const attempts = [
      { ...base, generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '4:3' } } },
      { ...base, generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } },
    ];
    for (const body of attempts) {
      try {
        const buffer = inlineImage(await post(model, body));
        if (buffer) { workingImageModel = model; return { buffer, model }; }
        firstError ??= new Error('The image model returned no picture (it may have declined the request).');
        break;
      } catch (error) {
        firstError ??= error;
        if (error.status === 400) continue; // maybe imageConfig is not supported by this model: retry plain
        break; // 404 unknown model, quota, etc.: move on to the next model id
      }
    }
  }
  throw firstError || new Error('Image generation failed.');
}

function parseJsonLoose(text) {
  const cleaned = String(text || '').replace(/```json|```/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { return null; }
}

async function locateLabels(jpeg, labels) {
  if (!labels.length || process.env.NOTEBOOK_LABELS === 'off') return [];
  const prompt = `This is an educational illustration that has no text on it. Find where each of the following parts is drawn:
${labels.map((l) => `- ${l}`).join('\n')}

Return ONLY JSON: {"labels":[{"text":"<exactly as listed>","x":0,"y":0,"confidence":0.0}]}
x and y give the point ON the part where a label's leader line should touch it, as integers from 0 to 1000 (x from the left edge, y from the top edge). Only include a part if you can clearly see it; leave out anything you are not sure about. Never invent parts and never place a point on empty background.`;
  const body = { contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: jpeg.toString('base64') } }] }], generationConfig: { temperature: 0.1, responseMimeType: 'application/json' } };
  let parsed = null;
  for (const model of visionModels()) {
    try {
      const json = await post(model, body);
      parsed = parseJsonLoose(json?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join(''));
      if (parsed) break;
    } catch { /* try the next vision model */ }
  }
  const found = Array.isArray(parsed?.labels) ? parsed.labels : [];

  // Sanity check: a point on pure white background is certainly wrong, so that label is dropped.
  const { data, info } = await sharp(jpeg).resize({ width: 400 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const onArtwork = (x, y) => {
    const px = Math.min(info.width - 1, Math.max(0, Math.round((x / 1000) * info.width)));
    const py = Math.min(info.height - 1, Math.max(0, Math.round((y / 1000) * info.height)));
    let sum = 0, count = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const ix = Math.min(info.width - 1, Math.max(0, px + dx));
      const iy = Math.min(info.height - 1, Math.max(0, py + dy));
      const o = (iy * info.width + ix) * 3;
      sum += (data[o] + data[o + 1] + data[o + 2]) / 3; count += 1;
    }
    return sum / count < 244;
  };

  const wanted = new Map(labels.map((l) => [l.toLowerCase(), l]));
  const seen = new Set();
  const pins = [];
  for (const item of found) {
    const text = wanted.get(String(item?.text || '').trim().toLowerCase());
    const x = Number(item?.x), y = Number(item?.y), confidence = Number(item?.confidence ?? 1);
    if (!text || seen.has(text) || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1000 || y < 0 || y > 1000 || confidence < 0.55 || !onArtwork(x, y)) continue;
    seen.add(text);
    pins.push({ text, x, y });
  }
  return pins.length >= 2 ? pins : [];
}

export function buildArtPrompt({ draw, labels }) {
  return `Draw a clear educational textbook illustration: ${draw}
Style: clean hand-drawn school-notebook look, bold dark outlines, soft colourful pastel fills, simple shading, plain white background, the whole subject centred with a small margin around it.
Draw each of these parts clearly, separated and large enough to point at: ${labels.join(', ')}.
STRICT RULES: the image must contain absolutely no text of any kind: no letters, no numbers, no labels, no captions, no titles, no arrows and no leader lines. Only the drawing itself.`;
}

/** Returns { dataUri, imgW, imgH, pins:[{text,x,y}], model } ready for the notebook renderer. */
export async function generateIllustration({ draw, labels = [] }) {
  const cleanLabels = labels.map((l) => String(l).trim()).filter(Boolean).slice(0, 8);
  const { buffer, model } = await generateArt(buildArtPrompt({ draw, labels: cleanLabels }));
  const { data, info } = await sharp(buffer)
    .rotate()
    .resize({ width: 900, withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82 })
    .toBuffer({ resolveWithObject: true });
  const pins = await locateLabels(data, cleanLabels);
  return { dataUri: `data:image/jpeg;base64,${data.toString('base64')}`, imgW: info.width, imgH: info.height, pins, model };
}
