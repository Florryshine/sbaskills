export const TEMPLATE_CATALOG = [
  { id: 'kurzgesagt', name: 'Kurzgesagt', family: 'Illustrated explainer', description: 'Bold flat-vector worlds, layered depth, orbital motion and rich educational colour.', bestFor: 'Science, biology, space and big ideas', previewAvailable: true, productionReady: false, engineTargets: ['story-motion','zach-3d'], source: 'claude-animation-skills/skills/kurzgesagt' },
  { id: 'dan-koe', name: 'Dan Koe', family: 'Cinematic editorial', description: 'Minimal dark editorial frames, oversized typography, warm accents and deliberate pacing.', bestFor: 'Mindset, habits, personal development and storytelling', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/dan-koe' },
  { id: 'breakdown', name: 'Breakdown', family: 'Step-by-step visual explanation', description: 'Numbered stages, focused callouts, progressive reveals and clear visual hierarchy.', bestFor: 'Processes, mechanisms and worked explanations', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/breakdown' },
  { id: 'graph', name: 'Graph', family: 'Data storytelling', description: 'Animated charts, labels, comparisons and progressive data reveals.', bestFor: 'Statistics, trends, comparisons and exam data', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/graph' },
  { id: 'map-route', name: 'Map Route', family: 'Geographic journey', description: 'Map-first scenes with route paths, location markers and journey progression.', bestFor: 'Geography, history, migration and journeys', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/map-route' },
  { id: 'low-poly', name: 'Low-Poly', family: 'Stylised 3D', description: 'Faceted geometry, simplified 3D environments, clean lighting and cinematic camera framing.', bestFor: '3D concepts, objects, environments and science', previewAvailable: true, productionReady: false, engineTargets: ['zach-3d'], source: 'claude-animation-skills/skills/low-poly' },
  { id: 'minecraft', name: 'Minecraft', family: 'Voxel storytelling', description: 'Block-built environments, voxel characters, game-like movement and playful demonstrations.', bestFor: 'Student-friendly explainers, stories and demonstrations', previewAvailable: true, productionReady: false, engineTargets: ['stick-figure','zach-3d'], source: 'claude-animation-skills/skills/minecraft' },
  { id: 'minimalistic-graphics', name: 'Minimalistic Graphics', family: 'Clean motion graphics', description: 'Restrained palettes, geometric shapes, generous space and precise animated diagrams.', bestFor: 'Concise concepts, summaries and comparisons', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/minimalistic-graphics' },
];

export function getTemplateById(id) {
  return TEMPLATE_CATALOG.find((template) => template.id === id) ?? null;
}

export function getProductionTemplates() {
  return TEMPLATE_CATALOG.filter((template) => template.productionReady);
}
