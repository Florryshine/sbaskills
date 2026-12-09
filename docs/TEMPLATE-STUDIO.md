# SBA Template Studio

## Scope

Template Studio is a separate admin destination at `/admin/template-studio`. It is a visual-template catalogue and preview workspace. It is not a new animation engine and does not replace the engine that renders a production video.

The existing SBA Whiteboard is deliberately excluded. It remains untouched and is not a selectable template in this studio.

## Included templates

| Template | Intended engine | Visual adapter |
| --- | --- | --- |
| Kurzgesagt | Story Motion 2D | flat-vector-orbits |
| Dan Koe | Story Motion 2D | editorial-line-art |
| Breakdown | Zach-style 3D | exploded-view |
| Graph | Story Motion 2D | data-graph |
| Map Route | Zach-style 3D | map-journey |
| Low-Poly | Zach-style 3D | low-poly-scene |
| Minecraft | Zach-style 3D | voxel-world |
| Minimalistic Graphics | Story Motion 2D | minimal-line-art |

## Adapter contract

`lib/template-studio/catalog.mjs` is the source of truth for:
- template identity, description and intended use;
- one visual preview adapter per template;
- intended production engine and its Remotion composition identifier;
- explicit adapter compatibility lists;
- production status.

The preview renderer lives in `remotion/template-studio/TemplateStudioVideo.jsx`. All eight options currently render through a dedicated template-specific branch in that composition. The preview branches are 2D Remotion/SVG artwork. They are not evidence that the corresponding Zach-style 3D production adapter has been implemented; the low-poly, map and voxel previews are style mock-ups, not fully modelled 3D scenes.

## Current implementation boundary

- All eight styles are selectable and have animated topic-aware previews.
- Every style maps to an intended production engine and a named visual adapter.
- Tests verify all eight mappings, supported adapter lists, and the exclusion of Whiteboard.
- Production integration remains pending. The template renderer is not yet injected into Story Motion or Zach 3D scene generation. Production generation therefore remains disabled.
- Do not mark a template production-ready until its target engine consumes the template adapter in its own scene planning/render pipeline and a topic-to-MP4 test passes.

## Shared services

When production integration is implemented, templates may use shared script, narration, audio-sync, asset, rendering, R2 export and Supabase metadata services. They must not share or overwrite engine-specific visual configuration.

## Tests

Run `npm run test:template-studio` or `npm run test:story-animation`.
