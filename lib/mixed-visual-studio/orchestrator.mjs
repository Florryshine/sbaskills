import { TEMPLATE_CATALOG, getTemplateVisualAdapter } from '../template-studio/catalog.mjs';

export const MIXED_VISUAL_ENGINES = Object.freeze({
  'story-motion': {
    id: 'story-motion',
    label: 'Story Motion 2D',
    adapterId: 'story-motion-scene',
    status: 'preview-only',
  },
  'stick-figure': {
    id: 'stick-figure',
    label: 'Stick Figure 2D',
    adapterId: 'stick-figure-shot',
    status: 'preview-only',
  },
  'zach-3d': {
    id: 'zach-3d',
    label: 'Zach-style 3D',
    adapterId: 'zach-3d-scene',
    status: 'preview-only',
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
 * Creates a deterministic hand-off manifest for a future automatic scene planner.
 * It deliberately does not claim to render: the independent engine production
 * adapters and their topic-to-MP4 pipelines are not yet production-ready.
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
      templateId: template?.id ?? null,
      templateAdapterId: template?.adapterId ?? null,
      visualMode: template ? getTemplateVisualAdapter(template.id).mode : 'native-engine-style',
      status: 'awaiting-production-adapter',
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
    schemaVersion: 1,
    planId: `mixed-${topicKey}-${sequenceKey}`,
    topic: cleanTopic,
    status: 'planned',
    productionReady: false,
    renderable: false,
    reason: 'Engine-specific production adapters, narration/audio hand-off and final composition rendering are not yet connected.',
    engines: [...distinctEngines],
    totalDurationSeconds,
    segments: plannedSegments,
    excludedEngines: ['whiteboard'],
  };
}
