export const TEMPLATE_CATALOG = [
  { id: 'kurzgesagt', name: 'Kurzgesagt', family: 'Layered flat-vector explainer', description: 'Deep-space palette, orbital diagrams, bold illustrated objects and layered educational compositions.', bestFor: 'Space, biology, science and big ideas', previewAvailable: true, productionReady: true, engineTarget: 'story-motion', adapterId: 'flat-vector-orbits', source: 'vendor/claude-animation-skills/skills/kurzgesagt', upstreamSkillPath: 'vendor/claude-animation-skills/skills/kurzgesagt/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/kurzgesagt/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/kurzgesagt/template.html', renderer: 'hyperframes-2d' },
  { id: 'dan-koe', name: 'Dan Koe', family: 'Minimal editorial motion', description: 'Restrained dark editorial layouts, fine branching line art, deliberate typography and slow visual reveals.', bestFor: 'Choices, habits, compounding and personal growth', previewAvailable: true, productionReady: true, engineTarget: 'story-motion', adapterId: 'editorial-line-art', source: 'vendor/claude-animation-skills/skills/dan-koe', upstreamSkillPath: 'vendor/claude-animation-skills/skills/dan-koe/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/dan-koe/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/dan-koe/template.html', renderer: 'hyperframes-2d' },
  { id: 'breakdown', name: 'Breakdown', family: 'Exploded-view explanation', description: 'Layered component separation, numbered callouts and structured step-by-step visual breakdowns.', bestFor: 'How things work, product teardowns and mechanisms', previewAvailable: true, productionReady: true, engineTarget: 'zach-3d', adapterId: 'exploded-view', source: 'vendor/claude-animation-skills/skills/breakdown', upstreamSkillPath: 'vendor/claude-animation-skills/skills/breakdown/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/breakdown/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/breakdown/template.html', renderer: 'hyperframes-three' },
  { id: 'graph', name: 'Graph', family: 'Animated data visualisation', description: 'Grid-based charts, animated data paths, data labels and emphasis on real values.', bestFor: 'Statistics, trends, comparisons and exam data', previewAvailable: true, productionReady: true, engineTarget: 'story-motion', adapterId: 'data-graph', source: 'vendor/claude-animation-skills/skills/graph', upstreamSkillPath: 'vendor/claude-animation-skills/skills/graph/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/graph/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/graph/template.html', renderer: 'hyperframes-2d' },
  { id: 'map-route', name: 'Map Route', family: 'Map journey visualisation', description: 'A route is drawn across a map with waypoints, location labels and a moving journey focus.', bestFor: 'Geography, historical journeys and routes', previewAvailable: true, productionReady: true, engineTarget: 'zach-3d', adapterId: 'map-journey', source: 'vendor/claude-animation-skills/skills/map-route', upstreamSkillPath: 'vendor/claude-animation-skills/skills/map-route/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/map-route/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/map-route/template.html', renderer: 'hyperframes-three' },
  { id: 'low-poly', name: 'Low-Poly', family: 'Stylised low-poly 3D', description: 'Faceted geometry, simplified environments, dramatic silhouettes and stylised cinematic scenes.', bestFor: 'Short cinematic stories and visual demonstrations', previewAvailable: true, productionReady: true, engineTarget: 'zach-3d', adapterId: 'low-poly-scene', source: 'vendor/claude-animation-skills/skills/low-poly', upstreamSkillPath: 'vendor/claude-animation-skills/skills/low-poly/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/low-poly/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/low-poly/template.html', renderer: 'hyperframes-three' },
  { id: 'minecraft', name: 'Minecraft', family: 'Voxel-world storytelling', description: 'Block-built environments, voxel props, construction sequences and block-character storytelling.', bestFor: 'Student-friendly builds, stories and demonstrations', previewAvailable: true, productionReady: true, engineTarget: 'zach-3d', adapterId: 'voxel-world', source: 'vendor/claude-animation-skills/skills/minecraft', upstreamSkillPath: 'vendor/claude-animation-skills/skills/minecraft/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/minecraft/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/minecraft/template.html', renderer: 'hyperframes-three' },
  { id: 'minimalistic-graphics', name: 'Minimalistic Graphics', family: 'Minimal line-art motion', description: 'Clean outlined shapes, sequential reveals, restrained colour and clear visual hierarchy.', bestFor: 'Habits, processes, steady progress and simple explanations', previewAvailable: true, productionReady: true, engineTarget: 'story-motion', adapterId: 'minimal-line-art', source: 'vendor/claude-animation-skills/skills/minimalistic-graphics', upstreamSkillPath: 'vendor/claude-animation-skills/skills/minimalistic-graphics/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/minimalistic-graphics/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/minimalistic-graphics/template.html', renderer: 'hyperframes-2d' },
  { id: 'anthropic', name: 'Anthropic', family: 'Quiet horizon worlds', description: 'A tiny traveller crosses a locked horizon while whole worlds cut around it, under a quiet serif title.', bestFor: 'Perseverance, journeys and reflective messages', previewAvailable: true, productionReady: true, engineTarget: 'story-motion', adapterId: 'quiet-horizon-worlds', source: 'vendor/claude-animation-skills/skills/anthropic', upstreamSkillPath: 'vendor/claude-animation-skills/skills/anthropic/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/anthropic/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/anthropic/template.html', renderer: 'hyperframes-2d' },
  { id: 'ps2', name: 'PS2', family: 'Retro console game scene', description: 'A PlayStation-2-era memory: a drifting grandma, two police cars and a mission-passed overlay.', bestFor: 'Playful retro announcements and fun reveals', previewAvailable: true, productionReady: true, engineTarget: 'zach-3d', adapterId: 'retro-console-scene', source: 'vendor/claude-animation-skills/skills/ps2', upstreamSkillPath: 'vendor/claude-animation-skills/skills/ps2/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/ps2/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/ps2/template.html', renderer: 'hyperframes-three' },
  { id: 'roblox', name: 'Roblox', family: 'Blocky game people', description: 'Blocky game people in a bright classroom where the floor turns to lava, with big caption energy.', bestFor: 'Kid-friendly gags and classroom fun', previewAvailable: true, productionReady: true, engineTarget: 'zach-3d', adapterId: 'blocky-people', source: 'vendor/claude-animation-skills/skills/roblox', upstreamSkillPath: 'vendor/claude-animation-skills/skills/roblox/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/roblox/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/roblox/template.html', renderer: 'hyperframes-three' },
  { id: 'sims', name: 'Sims', family: '2004 life-sim scene', description: 'A 2004 life-sim cutaway house with needs bars, a floating crystal and a game message box.', bestFor: 'Needs, habits and life-skill metaphors', previewAvailable: true, productionReady: true, engineTarget: 'zach-3d', adapterId: 'life-sim-panel', source: 'vendor/claude-animation-skills/skills/sims', upstreamSkillPath: 'vendor/claude-animation-skills/skills/sims/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/sims/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/sims/template.html', renderer: 'hyperframes-three' },
  { id: 'vox', name: 'Vox', family: 'Paper-collage explainer', description: 'A red route crosses a paper map while a region pops up like a pop-up book and a plane swings around it.', bestFor: 'Geography, journeys and map explainers', previewAvailable: true, productionReady: true, engineTarget: 'zach-3d', adapterId: 'paper-map-popup', source: 'vendor/claude-animation-skills/skills/vox', upstreamSkillPath: 'vendor/claude-animation-skills/skills/vox/SKILL.md', upstreamBuildPath: 'vendor/claude-animation-skills/skills/vox/build.py', upstreamTemplatePath: 'vendor/claude-animation-skills/skills/vox/template.html', renderer: 'hyperframes-three' },
];

export const TEMPLATE_ENGINE_ADAPTERS = {
  'story-motion': {
    id: 'story-motion',
    label: 'Story Motion 2D',
    compositionId: 'SBAStoryAnimation',
    status: 'preview-only',
    supportedTemplateAdapters: ['flat-vector-orbits','editorial-line-art','data-graph','minimal-line-art','quiet-horizon-worlds'],
  },
  'zach-3d': {
    id: 'zach-3d',
    label: 'Zach-style 3D',
    compositionId: 'SBAZach3DPreview',
    status: 'preview-only',
    supportedTemplateAdapters: ['exploded-view','map-journey','low-poly-scene','voxel-world','retro-console-scene','blocky-people','life-sim-panel','paper-map-popup'],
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
  'quiet-horizon-worlds': { id: 'quiet-horizon-worlds', templateId: 'anthropic', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
  'retro-console-scene': { id: 'retro-console-scene', templateId: 'ps2', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
  'blocky-people': { id: 'blocky-people', templateId: 'roblox', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
  'life-sim-panel': { id: 'life-sim-panel', templateId: 'sims', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
  'paper-map-popup': { id: 'paper-map-popup', templateId: 'vox', previewCompositionId: 'SBATemplateStudio', mode: '2d-preview' },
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
  if (!template.productionReady) return { available: true, previewOnly: false, reason: 'Original upstream renderer runs in the render worker and uploads the finished MP4.' };
  return { available: true, previewOnly: false, reason: null };
}
