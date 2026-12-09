export const TEMPLATE_CATALOG = [
  { id: 'kurzgesagt', name: 'Kurzgesagt', family: 'Layered flat-vector explainer', description: 'Deep-space palette, orbital diagrams, bold illustrated objects and layered educational compositions.', bestFor: 'Space, biology, science and big ideas', previewAvailable: true, productionReady: false, engineTarget: 'story-motion', adapterId: 'flat-vector-orbits', source: 'claude-animation-skills/skills/kurzgesagt' },
  { id: 'dan-koe', name: 'Dan Koe', family: 'Minimal editorial motion', description: 'Restrained dark editorial layouts, fine branching line art, deliberate typography and slow visual reveals.', bestFor: 'Choices, habits, compounding and personal growth', previewAvailable: true, productionReady: false, engineTarget: 'story-motion', adapterId: 'editorial-line-art', source: 'claude-animation-skills/skills/dan-koe' },
  { id: 'breakdown', name: 'Breakdown', family: 'Exploded-view explanation', description: 'Layered component separation, numbered callouts and structured step-by-step visual breakdowns.', bestFor: 'How things work, product teardowns and mechanisms', previewAvailable: true, productionReady: false, engineTarget: 'zach-3d', adapterId: 'exploded-view', source: 'claude-animation-skills/skills/breakdown' },
  { id: 'graph', name: 'Graph', family: 'Animated data visualisation', description: 'Grid-based charts, animated data paths, data labels and emphasis on real values.', bestFor: 'Statistics, trends, comparisons and exam data', previewAvailable: true, productionReady: false, engineTarget: 'story-motion', adapterId: 'data-graph', source: 'claude-animation-skills/skills/graph' },
  { id: 'map-route', name: 'Map Route', family: 'Map journey visualisation', description: 'A route is drawn across a map with waypoints, location labels and a moving journey focus.', bestFor: 'Geography, historical journeys and routes', previewAvailable: true, productionReady: false, engineTarget: 'zach-3d', adapterId: 'map-journey', source: 'claude-animation-skills/skills/map-route' },
  { id: 'low-poly', name: 'Low-Poly', family: 'Stylised low-poly 3D', description: 'Faceted geometry, simplified environments, dramatic silhouettes and stylised cinematic scenes.', bestFor: 'Short cinematic stories and visual demonstrations', previewAvailable: true, productionReady: false, engineTarget: 'zach-3d', adapterId: 'low-poly-scene', source: 'claude-animation-skills/skills/low-poly' },
  { id: 'minecraft', name: 'Minecraft', family: 'Voxel-world storytelling', description: 'Block-built environments, voxel props, construction sequences and block-character storytelling.', bestFor: 'Student-friendly builds, stories and demonstrations', previewAvailable: true, productionReady: false, engineTarget: 'zach-3d', adapterId: 'voxel-world', source: 'claude-animation-skills/skills/minecraft' },
  { id: 'minimalistic-graphics', name: 'Minimalistic Graphics', family: 'Minimal line-art motion', description: 'Clean outlined shapes, sequential reveals, restrained colour and clear visual hierarchy.', bestFor: 'Habits, processes, steady progress and simple explanations', previewAvailable: true, productionReady: false, engineTarget: 'story-motion', adapterId: 'minimal-line-art', source: 'claude-animation-skills/skills/minimalistic-graphics' },
];

export const TEMPLATE_ENGINE_ADAPTERS = {
  'story-motion': {
    id: 'story-motion',
    label: 'Story Motion 2D',
    compositionId: 'SBAStoryAnimation',
    status: 'integration-pending',
    supportedTemplateAdapters: ['flat-vector-orbits','editorial-line-art','data-graph','minimal-line-art'],
  },
  'zach-3d': {
    id: 'zach-3d',
    label: 'Zach-style 3D',
    compositionId: 'SBAZach3DPreview',
    status: 'integration-pending',
    supportedTemplateAdapters: ['exploded-view','map-journey','low-poly-scene','voxel-world'],
  },
};

export const TEMPLATE_VISUAL_ADAPTERS = {
  'flat-vector-orbits': { id: 'flat-vector-orbits', templateId: 'kurzgesagt', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
  'editorial-line-art': { id: 'editorial-line-art', templateId: 'dan-koe', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
  'exploded-view': { id: 'exploded-view', templateId: 'breakdown', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
  'data-graph': { id: 'data-graph', templateId: 'graph', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
  'map-journey': { id: 'map-journey', templateId: 'map-route', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
  'low-poly-scene': { id: 'low-poly-scene', templateId: 'low-poly', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
  'voxel-world': { id: 'voxel-world', templateId: 'minecraft', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
  'minimal-line-art': { id: 'minimal-line-art', templateId: 'minimalistic-graphics', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
};

export function getTemplateById(id) {
  return TEMPLATE_CATALOG.find((template) => template.id === id) ?? null;
}

export function getTemplateVisualAdapter(id) {
  const template = getTemplateById(id);
  if (!template) return null;
  return TEMPLATE_VISUAL_ADAPTERS[template.adapterId] ?? null;
}

export function getTemplateEngineAdapter(id) {
  const template = getTemplateById(id);
  if (!template) return null;
  return TEMPLATE_ENGINE_ADAPTERS[template.engineTarget] ?? null;
}

export function getProductionTemplates() {
  return TEMPLATE_CATALOG.filter((template) => template.productionReady);
}

export function getTemplateAvailability(id) {
  const template = getTemplateById(id);
  if (!template) return { available: false, reason: 'Unknown template.' };
  if (!template.previewAvailable) return { available: false, reason: 'Preview renderer is not implemented.' };
  if (!template.productionReady) return { available: true, previewOnly: true, reason: 'Visual preview is available; the selected engine production adapter is not connected yet.' };
  return { available: true, previewOnly: false, reason: null };
}
