# SBA Animation Studio

## Independent admin destinations

- `/admin/story-motion` — Story Motion 2D.
- `/admin/stick-figure` — Stick Figure 2D.
- `/admin/zach-3d` — Zach-style 3D.
- `/admin/story-animation` remains as a compatibility redirect to Story Motion 2D.

Each route locks its workspace to one engine. No cross-engine tabs or shared visual controls are rendered. The engines retain their own visual implementation and Remotion/Canvas runtime. Shared production services may be connected later only through explicit contracts.

## Story Motion 2D

- Composition: `StoryAnimationVideo`.
- Project contract: `lib/story-animation/schema.mjs`.
- Editable scene JSON, timing, captions, animated environments and procedural character actions.

## Stick Figure 2D

- Original source modules are served from `public/story-animation/stick-figure/`.
- Canvas 2D at 1080×1920 / 30 FPS.
- Shot timing, camera transforms, illustrated environments, character rig, transitions and word-timed captions.
- Preview runs in a local iframe without external services.
- Current sample narration audio is not bundled.

## Zach-style 3D

- Source rig modules: `remotion/story-animation/zach3d/`.
- Uses the existing Three.js dependency.
- Includes procedural human model, material/texture system and IK animation helpers.
- Registered as Remotion composition `SBAZach3DPreview`.

## Production completion boundary

These are independent visual workspaces and previews, not yet one-click production generators. Each still needs its own topic-to-script and scene adapter, narration/audio integration, audio synchronisation, automatic render/export, R2 output handling, Supabase project/job metadata and failure recovery. Do not mark an engine production-ready until its complete topic-to-MP4 flow is tested independently.

## Future studios

Template Studio and Mixed Visual Studio are separate future destinations. Templates will only be selectable after their adapter can produce a valid output. Mixed Visual orchestration may combine compatible engines through their interfaces. The existing SBA Whiteboard engine is not part of the new Mixed Visual examples or this new-engine scope; it remains untouched as a separate, already-established SBA engine.

## Tests

Run `npm run test:story-animation`.

## Licensing

Adapted Stick Figure and Zach-style 3D source modules retain the upstream MIT license. See `remotion/story-animation/zach3d/LICENSE-MIT.txt`.


## Template Studio

- Admin destination: `/admin/template-studio`.
- The catalog contains eight styles from the `Florryshine/claude-animation-skills` fork: Kurzgesagt, Dan Koe, Breakdown, Graph, Map Route, Low-Poly, Minecraft and Minimalistic Graphics.
- Existing SBA Whiteboard is deliberately excluded and remains untouched.
- Catalog metadata records each template's intended use and compatible engine targets.
- The current gallery produces local animated SVG/CSS visual previews from a user-entered topic. It does not call a paid generation API.
- All eight are marked preview-only. None is enabled for finished-video production yet. A template must have a real engine adapter, valid input contract, render/export path and tests before `productionReady` can be changed to true.
- The upstream fork's scripts use Python, Node, FFmpeg and (for some styles) Three.js/WebGL/HyperFrames. Those renderer dependencies and full build scripts have not been wired into SBA by this gallery implementation. Keep this distinction explicit; a preview is not the upstream production renderer.
- Test with `npm run test:template-studio` or `npm run test:story-animation`.


## Template Studio

- Admin route: `/admin/template-studio`.
- Template registry: `lib/template-studio/catalog.mjs`.
- Animated Remotion renderer: `remotion/template-studio/TemplateStudioVideo.jsx`.
- Live preview UI: `components/template-studio/TemplateStudio.jsx`.
- Eight available visual renderers: Kurzgesagt-inspired flat-vector science, Dan Koe-inspired branching line art, Breakdown exploded layers, Graph animated data line, Map Route journey line, Low-Poly geometric story scene, Minecraft-inspired block build, and Minimalistic Graphics progressive bars.
- Each preview is rendered through Remotion Player at 1920×1080, 30 FPS. The selected topic is passed into the visual composition.
- The existing SBA Whiteboard is intentionally excluded.
- Template cards describe the visual direction and intended use. They do not imply that a template is production-ready.

### Production readiness

The eight visual renderers are animated preview implementations. They are not yet complete topic-to-MP4 production adapters. Production readiness remains false until topic-to-script/scene planning, narration, audio synchronisation, render/export and failure handling are implemented and independently tested for each compatible engine target. Keep generation disabled until then.
