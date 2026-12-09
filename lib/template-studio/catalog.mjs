export const TEMPLATE_CATALOG = [
  { id: 'kurzgesagt', name: 'Kurzgesagt', family: 'Flat-vector science explainer', description: 'Deep navy space, glowing flat planets, layered orbital motion, bright tags and concise captions.', bestFor: 'Space, biology, science and big ideas', previewAvailable: true, productionReady: false, engineTargets: ['story-motion','zach-3d'], source: 'claude-animation-skills/skills/kurzgesagt' },
  { id: 'dan-koe', name: 'Dan Koe', family: 'Minimal branching line art', description: 'A single dot grows into a branching tree of fine lines, with glowing tips, a pulse ring and quiet lowercase copy.', bestFor: 'Choices, habits, compounding and personal growth', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/dan-koe' },
  { id: 'breakdown', name: 'Breakdown', family: '3D exploded-view teardown', description: 'A device separates layer by layer while leader lines draw out to numbered component labels.', bestFor: 'Product teardowns and what-is-inside explanations', previewAvailable: true, productionReady: false, engineTargets: ['zach-3d'], source: 'claude-animation-skills/skills/breakdown' },
  { id: 'graph', name: 'Graph', family: 'Animated data graph', description: 'A clean line graph draws itself as a large number counts up with the moving endpoint.', bestFor: 'Real statistics, trends, comparisons and exam data', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/graph' },
  { id: 'map-route', name: 'Map Route', family: '3D map journey', description: 'A clean 3D city map follows a route as it draws, then drops a destination pin and reveals journey details.', bestFor: 'Routes, commutes and geographic journeys', previewAvailable: true, productionReady: false, engineTargets: ['zach-3d'], source: 'claude-animation-skills/skills/map-route' },
  { id: 'low-poly', name: 'Low-Poly', family: 'Retro PS1/N64 3D', description: 'Chunky low-resolution geometry, wobbly retro visuals, warm flat lighting and small outlined captions.', bestFor: 'Short cinematic stories and retro 3D scenes', previewAvailable: true, productionReady: false, engineTargets: ['zach-3d'], source: 'claude-animation-skills/skills/low-poly' },
  { id: 'minecraft', name: 'Minecraft', family: 'Voxel build animation', description: 'A block-built scene assembles piece by piece with voxel textures, blocky landscapes and a final pixel-style payoff.', bestFor: 'Student-friendly builds, stories and demonstrations', previewAvailable: true, productionReady: false, engineTargets: ['zach-3d'], source: 'claude-animation-skills/skills/minecraft' },
  { id: 'minimalistic-graphics', name: 'Minimalistic Graphics', family: 'Minimal line-art motion', description: 'Thin outlined steps rise one by one, a dot hops upward, then an orbit draws around it.', bestFor: 'Habits, steady progress and compounding', previewAvailable: true, productionReady: false, engineTargets: ['story-motion'], source: 'claude-animation-skills/skills/minimalistic-graphics' },
];

export function getTemplateById(id) {
  return TEMPLATE_CATALOG.find((template) => template.id === id) ?? null;
}

export function getProductionTemplates() {
  return TEMPLATE_CATALOG.filter((template) => template.productionReady);
}
