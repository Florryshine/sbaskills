# Video Engine Production Audit — 14 December 2026

This audit distinguishes production rendering pipelines from browser-only previews. It is based on the current `master` source, production Supabase schema/migration history, and the latest completed jobs visible during the audit.

## Character Animation: two different routes, two different capabilities

### `/admin/camera-animation` — Three.js prototype
- Loads GLB characters, environments and props with Three.js/GLTFLoader.
- Imported assets are stored in browser IndexedDB only; they are not uploaded to a shared asset library or attached to a server-side render job.
- The current page records the browser canvas through MediaRecorder and downloads WebM. It does not submit a project to the MP4 worker.
- Its playback loop evaluates only the first scene and uses a fixed sample-project duration; it is not yet a complete multi-scene production timeline.
- The Poly Haven `asset-studio.js` component is not mounted by the current route. Its separate IndexedDB `models` store does not match the canonical runtime asset store (`assets`). Its current search route returns catalog metadata, not a downloadable/importable rigged model.
- The open PR chain #164/#165 contains Story Director and Asset Studio experiments, but these branches are not merged into master and do not yet connect downloaded models to the final render worker. They should not be merged blindly.

### `/admin/character-animation` — Remotion MP4 pipeline
- Supports multiple scenes, script parsing, narration, preview and a queued MP4 render.
- Its current Remotion composition paints procedural SVG/vector characters and environments. It does not load the GLB assets used by the Three.js prototype.
- Production has no `character_animation_jobs` relation. The existing migrations `20261202000000_character_animation_jobs.sql` and `20261202000100_character_animation_dispatch.sql` are present in the repository but absent from production migration history. Consequently the API/worker claim path cannot work in production until those migrations are applied.
- The worker workflow already listens for `character-job` and has a 15-minute schedule fallback.

### Required Character Animation integration
1. Make the Three.js studio the canonical authoring experience while preserving existing script/editor capabilities.
2. Replace browser-only asset storage with a shared, license-aware library: provider search, actual model download/import, rig inspection, attribution, Supabase Storage persistence and reusable asset IDs.
3. Persist scene projects with asset storage references, not browser object URLs or IndexedDB-only IDs.
4. Teach the production worker to stage the referenced GLB files and render the same Three.js scene/timeline to H.264 MP4. Preview and worker must use the same scene evaluator.
5. Add multi-scene story direction, narration/audio synchronization, per-scene camera shots, actor actions/facial cues, props, aspect ratio and duration controls.
6. Apply the existing Character Animation table/claim/dispatch migrations and prove a real queued MP4 render.

The current PR contains the queue/worker audit and the existing production migrations are identified above. The complete GLB-to-MP4 consolidation is a larger renderer integration; it is not being misrepresented as complete.

## Image Explainer: fetched assets do reach the final composition

The source path is connected end to end:
- Research returns media candidates with source, provider and license metadata.
- Only admin-approved, license-verified assets are eligible for the timeline.
- `buildExplainerTimeline` attaches eligible assets to scene `supporting_assets`.
- The render worker validates the host/license, downloads approved images/videos into the job's Remotion public directory and sets each scene's `asset_file`.
- `remotion/ImageExplainerVideo.jsx` renders those files as image/video overlays with attribution.

Production evidence: the completed `understanding human heart` job has 7 timeline scenes and 6 supporting assets in its saved timeline. This is a real completed render record, not merely a search result. Unapproved optional assets are intentionally skipped; the uploaded source image remains the fallback.

## AI Image Presenter: render path verified and hardened in this PR

- The admin route acquires images from the existing Pexels, Pixabay, Wikimedia Commons and Openverse provider chain, normalizes them and uploads them to the existing `lesson-videos` bucket.
- The existing Stickman worker compiles frame-accurate image/annotation events; `StickmanComposition` draws those image events into the video.
- Production evidence: completed job `Celll` is marked `ready`, has a 120.8-second duration and 9 persisted image events. Its first image event points to the acquired Supabase Storage object.

Hardening added in this PR:
- The authoring page now retains the Storage bucket/object path in each scene asset.
- The worker downloads acquired assets into the job's Remotion public directory before compiling.
- The timeline receives local file references, so render frames no longer depend on browser-time cross-origin fetches of remote image URLs.
- Legacy jobs that only stored a public Supabase URL can recover the object path; external legacy URLs retain their previous fallback.
- Added unit tests for Storage staging, legacy URL recovery, remote-only fallback and path validation.

## Verification boundary

A saved image event or completed job row is useful production evidence, but it is not a substitute for inspecting final video frames. The Image Presenter smoke workflow renders the four scene modes; the new staging tests run in the existing Image Presenter workflow. Character Animation still requires the GLB-to-MP4 integration and production migration application described above.


## GLB-to-MP4 implementation added on PR #201

The original audit above recorded the missing bridge. The following implementation has since been added to the PR branch; it is not production-live until the PR is merged and the required database migrations are applied.

- The Camera-Directed Animation page now obtains a signed upload token from the admin API and uploads each imported character, environment and prop directly to the new private `character-animation-assets` Storage bucket. This avoids routing large GLB bodies through the Next.js/Vercel request limit.
- The canonical project retains `assetPath` and `assetBucket` references for each uploaded GLB while preserving the existing local IndexedDB library.
- The Camera Animation page now offers **Render production MP4**. It submits the same normalized project JSON to the existing Character Animation job API; local WebM recording remains available as a fallback.
- The worker detects cloud GLB references, validates and stages the objects into an isolated per-job Remotion public directory, and selects the new `CharacterEngine3DVideo` composition. Jobs without GLB references continue using the existing `CharacterEngineVideo` composition.
- The new Three.js composition loads the staged GLBs with GLTFLoader, clones skinned models safely, applies the same model fitting rules as the browser preview, evaluates the canonical scene/camera/action timeline, animates supported embedded clips or mapped humanoid rigs, renders environments and props, and includes dialogue/narration audio.
- Each render gets its own Remotion bundle/public directory to prevent concurrent jobs from mixing GLB files. Headless workers use Remotion's `swangle` WebGL backend.
- Added storage-staging unit tests, schema preservation assertions, a Remotion composition registration/bundle check, and a smoke test that creates a minimal GLB and verifies an actual H.264 MP4 render. The smoke suite is wired to run on pull requests.

### Remaining production gates

1. The PR and its CI checks must pass.
2. Merge PR #201.
3. Apply the existing Character Animation migrations `20261202000000_character_animation_jobs.sql` and `20261202000100_character_animation_dispatch.sql` to production; they are still absent from the production migration history observed in the audit.
4. Apply the upstream-template worker migrations included in this PR.
5. Upload one real rigged GLB through Camera Animation and verify the completed production MP4, including camera motion and embedded character animation.

The current implementation deliberately does not claim that Poly Haven catalog search is a complete in-app character marketplace. It makes user-imported, self-contained GLB files renderable end to end first.
