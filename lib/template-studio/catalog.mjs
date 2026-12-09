export const TEMPLATE_CATALOG = [
  { id: 'kurzgesagt', name: 'Kurzgesagt', family: 'Illustrated explainer', description: 'Bold flat-vector worlds, layered depth, orbital motion and rich educational colour.', bestFor: 'Science, biology, space and big ideas', previewAvailable: true, productionReady: false, engineTargets: ['story-motion','zach-3d'], source: 'claude-animation-skills/skills/kurzgesagt' },
  { id: 'dan-koe', name: 'Dan Koe', family: 'Cinematic editorial', description: 'Minimal dark editorial frames, oversized typography, warm accents and deliberate pacing.', bestFor: 'Compounding, habits and choice-driven stories', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/dan-koe' },
  { id: 'breakdown', name: 'Breakdown', family: '3D exploded-view breakdown', description: 'Layer-by-layer 3D teardowns with leader lines and labelled components.', bestFor: 'Product teardowns and what-is-inside explanations', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/breakdown' },
  { id: 'graph', name: 'Graph', family: 'Data storytelling', description: 'Animated charts, labels, comparisons and progressive data reveals.', bestFor: 'Statistics, trends, comparisons and exam data', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/graph' },
  { id: 'map-route', name: 'Map Route', family: '3D map journey', description: 'A 3D city map with a route that draws itself, a destination pin and ETA.', bestFor: 'Routes, commutes and geographic journeys', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/map-route' },
  { id: 'low-poly', name: 'Low-Poly', family: 'Stylised 3D', description: 'Retro PS1/N64 low-poly scenes, chunky geometry, warm lighting and small captions.', bestFor: 'Short cinematic stories and retro 3D scenes', previewAvailable: true, productionReady: false, engineTargets: ['zach-3d'], source: 'claude-animation-skills/skills/low-poly' },
  { id: 'minecraft', name: 'Minecraft', family: 'Voxel storytelling', description: 'Voxel builds assembled block by block, with pixel textures, blocky landscapes and animated payoffs.', bestFor: 'Builds, playful demonstrations and student stories', previewAvailable: true, productionReady: false, engineTargets: ['stick-figure','zach-3d'], source: 'claude-animation-skills/skills/minecraft' },
  { id: 'minimalistic-graphics', name: 'Minimalistic Graphics', family: 'Clean motion graphics', description: 'Minimal black-and-white line art: steps rise, a dot hops upward, then an orbit draws around it.', bestFor: 'Habits, progress and compounding', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/minimalistic-graphics' },
];

export function getTemplateById(id) {
  return TEMPLATE_CATALOG.find((template) => template.id === id) ?? null;
}

export function getProductionTemplates() {
  return TEMPLATE_CATALOG.filter((template) => template.productionReady);
}
