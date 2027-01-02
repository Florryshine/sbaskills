import { TEMPLATE_CATALOG, getTemplateVisualAdapter } from '../template-studio/catalog.mjs';

// Every engine listed here has a real production adapter in
// lib/mixed-visual-studio/adapters.mjs that renders an actual narrated MP4
// segment. The Whiteboard engine is deliberately excluded (it remains a
// separate, untouched engine).
export const MIXED_VISUAL_ENGINES = Object.freeze({
  'story-motion': {
    id: 'story-motion',
    label: 'Story Motion 2D',
    adapterId: 'story-motion-scene',
    status: 'production',
    renderer: 'remotion',
  },
  'stick-figure': {
    id: 'stick-figure',
    label: 'Stick Figure 2D',
    adapterId: 'stick-figure-shot',
    status: 'production',
    renderer: 'upstream-canvas',
  },
  'zach-3d': {
    id: 'zach-3d',
    label: 'Zach-style 3D',
    adapterId: 'zach-3d-scene',
    status: 'production',
    renderer: 'upstream-threejs',
  },
  'motion-graphics': {
    id: 'motion-graphics',
    label: 'Motion Graphics',
    adapterId: 'motion-graphics-scene',
    status: 'production',
    renderer: 'remotion',
  },
});

const byTemplateId = new Map(TEMPLATE_CATALOG.map((template) => [template.id, template]));

function requireText(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} is required.`);
  }
  return value.trim();
}

/**
 * Builds the production manifest for a multi-engine video. Segments keep
 * their order, each carries its engine assignment, and the plan is renderable
 * by the mixed-visual worker: narration is generated per segment (shared
 * narration timeline), each adapter renders an MP4 segment, and the worker
 * concatenates + mixes + validates the final video.
 */
export function buildMixedVisualPlan({ topic, segments } = {}) {
  const cleanTopic = requireText(topic, 'Topic');
  if (!Array.isArray(segments) || segments.length < 2) {
    throw new Error('A mixed visual plan requires at least two segments.');
  }

  const seenIds = new Set();
  const plannedSegments = segments.map((segment, index) => {
    const id = requireText(segment?.id, `Segment ${index + 1} ID`);
    if (seenIds.has(id)) throw new Error(`Duplicate segment ID: ${id}.`);
    seenIds.add(id);

    const engine = MIXED_VISUAL_ENGINES[segment?.engine];
    if (!engine) throw new Error(`Unsupported engine: ${segment?.engine || 'missing'}.`);

    const title = requireText(segment?.title, `Segment ${id} title`);
    const narration = requireText(segment?.narration, `Segment ${id} narration`);
    const durationSeconds = Number(segment?.durationSeconds);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 600) {
      throw new Error(`Segment ${id} duration must be greater than 0 and no more than 600 seconds.`);
    }

    let template = null;
    if (segment.templateId) {
      template = byTemplateId.get(segment.templateId);
      if (!template) throw new Error(`Unknown template: ${segment.templateId}.`);
      if (template.engineTarget !== engine.id) {
        throw new Error(`Template ${template.id} is not compatible with ${engine.label}.`);
      }
      const visualAdapter = getTemplateVisualAdapter(template.id);
      if (!visualAdapter) throw new Error(`Template ${template.id} has no visual adapter.`);
    }

    return {
      order: index,
      id,
      title,
      narration,
      durationSeconds,
      engine: engine.id,
      engineLabel: engine.label,
      engineAdapterId: engine.adapterId,
      engineStatus: engine.status,
      engineRenderer: engine.renderer,
      templateId: template?.id ?? null,
      templateAdapterId: template?.adapterId ?? null,
      visualMode: template ? getTemplateVisualAdapter(template.id).mode : 'native-engine-style',
      status: 'planned',
    };
  });

  const distinctEngines = new Set(plannedSegments.map((segment) => segment.engine));
  if (distinctEngines.size < 2) {
    throw new Error('A mixed visual plan must use at least two different engines.');
  }

  const totalDurationSeconds = plannedSegments.reduce((sum, segment) => sum + segment.durationSeconds, 0);
  const topicKey = cleanTopic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'topic';
  const sequenceKey = plannedSegments.map((segment) => segment.id).join('-').replace(/[^a-zA-Z0-9-]+/g, '').slice(0, 40);
  return {
    schemaVersion: 2,
    planId: `mixed-${topicKey}-${sequenceKey}`,
    topic: cleanTopic,
    status: 'planned',
    productionReady: true,
    renderable: true,
    engines: [...distinctEngines],
    totalDurationSeconds,
    segments: plannedSegments,
    excludedEngines: ['whiteboard'],
  };
}

// ---------------------------------------------------------------------------
// Topic -> segment auto-planning: splits a script into segments and assigns
// engines in the standard production shape (2D open -> 3D demo -> story
// explain -> motion graphics takeaways) without any manual scene entry.
const AUTO_SEQUENCE = ['stick-figure', 'zach-3d', 'story-motion', 'motion-graphics'];

export function autoPlanSegmentsFromScript({ topic, script, segmentCount = 4 }) {
  const cleanTopic = requireText(topic, 'Topic');
  const sentences = String(script || '').split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  if (sentences.length < 4) throw new Error('Auto-planning needs a script of at least four sentences.');
  const count = Math.max(2, Math.min(8, Math.round(Number(segmentCount) || 4)));
  const per = Math.max(1, Math.floor(sentences.length / count));
  const segments = [];
  for (let index = 0; index < count; index++) {
    const slice = sentences.slice(index * per, index === count - 1 ? sentences.length : (index + 1) * per);
    if (!slice.length) break;
    const engineId = AUTO_SEQUENCE[index % AUTO_SEQUENCE.length];
    const engine = MIXED_VISUAL_ENGINES[engineId];
    const narration = slice.join(' ');
    segments.push({
      id: `segment-${index + 1}`,
      title: slice[0].split(/\s+/).slice(0, 6).join(' ').replace(/[.!?]+$/, ''),
      narration,
      durationSeconds: Number((narration.split(/\s+/).length / 2.6 + 1.2).toFixed(2)),
      engine: engineId,
      engineLabel: engine.label,
    });
  }
  if (new Set(segments.map((s) => s.engine)).size < 2) {
    // Guarantee the plan stays mixed even for tiny scripts.
    segments[segments.length - 1].engine = AUTO_SEQUENCE[segments.length % AUTO_SEQUENCE.length];
  }
  return buildMixedVisualPlan({ topic: cleanTopic, segments });
}

export async function autoPlanMixedVisualVideo({ topic, targetDurationSeconds = 40, script = null }) {
  const cleanTopic = requireText(topic, 'Topic');
  let narration = String(script || '').trim();
  let usedAI = false;
  let llmError = null;
  if (narration.length < 60) {
    try {
      const { generateWithFallback } = await import('../llmFallbackChain.js');
      const target = Math.max(20, Math.min(600, Number(targetDurationSeconds) || 40));
      narration = await generateWithFallback(
        `Write the narration for a mixed-style educational video for Shiney Brain Academy about "${cleanTopic}".
Rules:
- About ${Math.round(target * 2.4)} spoken words in short clear sentences.
- Structure it as: a hook, a demonstration, an explanation of why it works, and key takeaways.
- No markdown, no headings — plain sentences only.`,
        { maxTokens: 2000, temperature: 0.8 },
      );
      usedAI = true;
    } catch (error) {
      llmError = error.message;
      narration = [
        `Here is the smart way to master ${cleanTopic}.`,
        'First, picture someone actually doing it well.',
        'Watch how the pieces move: start small, keep the rhythm, adjust early.',
        'It works because every step feeds the next one.',
        'The top students test themselves before they feel ready.',
        'Review what you miss after a day, then three, then a week.',
        'That is the whole system. Now go practise it.',
      ].join(' ');
    }
  }
  const plan = autoPlanSegmentsFromScript({ topic: cleanTopic, script: narration });
  return { ...plan, script: narration, usedAI, llmError };
}
