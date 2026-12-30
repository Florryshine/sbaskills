# Reference Video Analysis — Four FuseSchool Explainer Videos

**Purpose:** ground the new AI Educational Video Production Engine in real, observed visual-storytelling practice.

**Method & honesty note:** All four videos were *not* streamable from the research sandbox — YouTube blocks anonymous datacenter playback ("Sign in to confirm you're not a bot") across every route tried (yt-dlp with 5 player clients, headless browser, Invidious/Piped mirrors, oEmbed, timedtext captions, transcript aggregator sites). This limitation is reported explicitly.

What WAS obtained legitimately and analysed:
1. **Identification** of all four videos via web search + noembed oEmbed aggregator: all four are by **FuseSchool – Global Education**.
2. **Real video frames** — YouTube's image CDN (`i.ytimg.com`) serves actual frames from the videos at 25% / 50% / 75% of runtime (`hq1/hq2/hq3`) plus the thumbnail. 4 real frames per video were downloaded and analysed with a vision model (VLM).
3. **Published descriptions** from search snippets.

So: every visual claim below is grounded in actual observed frames; narration-wording claims are marked as inferred from FuseSchool's published format where the transcript could not be read.

| # | Video | ID | Subject |
|---|---|---|---|
| 1 | The Lymphatic System \| Health \| Biology | `o0-1OknbO3M` | Biology/Anatomy |
| 2 | Resistors \| Electricity \| Physics | `ue6w5aXhxjU` | Physics/Electricity |
| 3 | What is a drug? \| Health \| Biology | `C3Na592f9oc` | Biology/Health |
| 4 | Conservation Of Energy \| Energy \| Physics | `Um04eHOqGlM` | Physics/Energy |

---

## VIDEO 1 — The Lymphatic System (Biology)

Observed frames: title card; lymph-node vessel diagram; full-body anatomy map; gym/human-context scene.

**Animation quality & style.** Clean 2D flat-vector motion graphics (the FuseSchool house style). Shapes are geometric, smooth-edged, no outlines, no textures; movement is transform-based (cut-out animation: pops, slides, scaling), not frame-by-frame drawing. Minor faux-3D appears for depth. Professional After-Effects/Illustrator-grade polish.

**Colour.** High-saturation, symbolic palette: teal/green title field, purple diagram fields, magenta/pink dominant family (deep magenta node circles, hot-pink gym scene), lime/apple-green lymph vessels, cream organs, navy arrows, red highlight accents. Colour codes *meaning* (green = lymph) rather than depicting reality.

**Characters.** Chunky rounded vector figures — a pink-tracksuit "gym man" with dot eyes, comedic exaggerated proportions; plus a semi-transparent white full-body anatomy silhouette with colour-coded organs. Faceless-adjacent, instantly readable.

**Backgrounds.** Flat single-colour "stages" (teal, purple, pink room) with minimal furniture silhouettes. No gradients (except title transition panel), no textures.

**Graphics & diagrams.** The core teaching instrument: lime-green vessel tubes converging on a large green node; dotted navy flow arrows; white cell blobs inside; a full-body map with labelled organ masses and vessel pathways; a magnifying-glass "zoom into the body" motif; circular icon badges on the title card as a topic roadmap.

**Typography.** Bold uppercase geometric sans (Gotham/Montserrat-like), generous letter-spacing, white-on-dark or dark-on-white rounded pill containers; subject tag ("Biology") as a smaller mixed-case badge; consistent logo lockup.

**Composition & camera.** Static centred framing — motion comes from element animation, not camera moves; title card is asymmetric (text left, icon grid right); diagrams centred and symmetrical; 16:9.

**Metaphors.** Magnifier = zoom into anatomy; gym scene = exercise/health link; colour-coded systems as reusable visual shorthand; icon badges as "what you'll learn" roadmap.

**Engagement drivers.** Vibrant clashing palette holds attention; iconic simplified diagrams reduce cognitive load; humorous character beat adds narrative variety between diagram scenes; fast variety of scene *types* (title → diagram → character → anatomy) sustains pacing.

---

## VIDEO 2 — Resistors (Physics)

Observed frames: title card with atom motif; wire cross-section with vibrating electron dots; V=I×R equation pills; worked-example R = V/I with colour-coded unit badges.

**Animation quality & style.** Same flat-vector explainer style, information-first. Implied motion: electron dots drift/jitter along the wire, equations build term-by-term, text slides in. Minimal, disciplined.

**Colour — the standout lesson.** A *quantities-as-identities* system: **V = yellow, I = red/orange, R = teal**, applied consistently across every frame — equation pills, unit badges ("AMPS" red, "VOLTS" yellow, "OHMS" teal), and even the numbers in worked examples. Muted purple primary background; cyan-blue gradient diagonal on the title card; white typography.

**Characters.** Essentially characterless — the only figure is a tiny cartoon head silhouette of Ohm as a playful mascot over "OHM'S LAW". Abstract blobs (V, I, R in coloured ovals) act as the visual actors.

**Backgrounds.** Pure flat colour fields; the only "space" is a schematic wire cross-section (purple band bordered by orange-red strips).

**Graphics & diagrams.** Electron-flow diagram (red dots + one blue electron inside the wire band); equation-as-tokens (coloured pills joined by × and =); worked example with real numbers (80V ÷ 5A = 16Ω) and colour-matched units; stylised atom icon as brand motif.

**Typography.** One rounded geometric sans family; ALL-CAPS labels in coloured rounded capsules ("HEAT", "AMPS"); answers highlighted in the result colour (teal 16Ω) to mark resolution.

**Composition.** Static centred "stage"; equations centre-stacked; the title card's diagonal split is the one flourish. Progressive disclosure — one idea per screen, equation built line by line.

**Metaphors.** Red dots = vibrating electrons (density implies heat); bordered band = wire in cross-section; pill badges = units as tangible objects you can handle; heat *labelled* rather than shown with flames — schematic abstraction kept.

**Engagement drivers.** Strict colour-coding turns abstract quantities into memorable visual identities; progressive equation disclosure; high contrast purple vs saturated accents; playful touches (Ohm mascot) to humanise physics.

---

## VIDEO 3 — What is a Drug? (Health/Biology)

Observed frames: teal title card with circular topic badges; split-screen neuron diagram + full-body nervous-system infographic; two-figure curare/hunter scene.

**Animation quality & style.** Flat 2D vector, rigged-puppet implied motion, snappy eased movement typical of the genre.

**Colour.** Per-scene colour blocking that resets attention: teal/green title, orange + cornflower-blue neurons scene (split-screen), purple curare scene; recurring magenta/red/white. Colour changes ARE the scene transition language.

**Characters.** Minimal faceless pictogram humans (rounded torsos, simple limbs) identified by props: a hunter-gatherer with blowpipe, headband, foliage — character identity through props, not faces. Body-part diagrams (brain, muscles, kidneys) as colour-blocked organ shapes on a grey silhouette.

**Backgrounds.** Flat single-colour stages; split-screen two-tone for the neurons scene; letterboxed with black bars as a consistent framing device.

**Graphics & diagrams.** Circular icon badges as topic roadmap (neurons, embryo, virus, plant); full-body anatomical infographic with nervous system in yellow, brain pink, organs colour-coded; neuron diagram (dendrites, soma, axon, terminal buds) in red/orange on blue.

**Typography.** Clean geometric sans; hierarchy by scale/weight; title in rounded-rect outlined pill banner; single-word labels ("Neurons", "Curare") in plain white — sparse, never cluttering.

**Composition.** Title: text left, icon grid right; neurons: 50/50 split; curare: two figures facing each other with title above (cause/effect staging); generous negative space throughout.

**Metaphors.** Faceless everyman figures = people generically; blowpipe + plant = natural drug origins told through props; colour-coded body systems; DNA helix on thumbnail = molecular-level effects.

**Engagement drivers.** Bold colour blocking resets attention each scene; one-frame-readability (concept graspable from a still); iconic simplicity for all ages; strong thumbnail design. Weakness noted: generic characters, static feel without strong motion — the flat style needs motion discipline to stay alive.

---

## VIDEO 4 — Conservation of Energy (Physics)

Observed frames: title card (diagonal gradient split); input tiles (petrol drop + O₂ molecule in pink squares); icon triptych (chemical battery, magnet with field lines, nuclear atom); Sankey-style energy-flow diagram (BATTERY → MOTOR → BRAIN AND ENVIRONMENT → ENVIRONMENT) with labelled transfer arrows.

**Animation quality & style.** Flat vector motion graphics; no character rigs; smooth pans, pops, slide-ins; objects animated with movement/zoom rather than frame-by-frame.

**Colour.** Mustard/amber dominant in teaching scenes; sky-blue title field; pink icon-panel backgrounds; red/orange accents (magnet poles, drill); teal arrows and grass platform; white text.

**Characters.** No humans — object-icons as "characters": chunky cartoon car with exposed driver, stylised cordless drill, red petrol pump. Mascot-adjacent, object-focused.

**Graphics & diagrams — the strongest element.** Sankey-style energy transfer map: labelled boxes connected by arrows annotated with transfer pathways ("ELECTRICALLY", "MECHANICALLY (FRICTION + HEAT)", "SOUND WAVES"); input tiles as a sum equation (petrol + oxygen →); icon triptych for energy stores; drill illustration anchored *under* its own flow diagram to link real object → abstract diagram.

**Typography.** All-caps geometric sans; hierarchy via weight/colour; sub-labels lighter; text directly on background relying on contrast; occasional text-over-art overlap (minor polish flaw observed — worth avoiding).

**Composition.** Centred symmetric layouts; three-equal-columns triptych; left→right flow mirroring reading direction (pedagogically deliberate); title card diagonal split with faded teaser content.

**Metaphors.** Energy stores as labelled boxes; transfers as arrows with directional verbs; refuelling as chemical-energy input equation; real-object→abstract-diagram anchoring.

**Engagement drivers.** One-concept-per-frame discipline; diagram-first storytelling that converts abstract physics into visual flows; bold colour blocking; chunky friendly icons. Discipline of layout does the teaching.

---

## CROSS-VIDEO PATTERNS (what all four share)

1. **Flat 2D vector motion-graphics** — no 3D, no gradients on shapes, no textures, no outlines.
2. **Bold saturated symbolic colour** — colour codes *meaning* (quantities, systems, scene mood), never depicts reality; backgrounds are flat single-colour stages.
3. **One concept per frame** — centred, generous negative space, nothing cluttered; a still frame is graspable in isolation.
4. **Progressive disclosure** — equations, diagrams and labels build step-by-step in sync with narration, never dumped at once.
5. **Diagrams do the teaching** — arrows, flow maps, colour-coded parts, labels in rounded pills, highlight rings. Characters (when present) are simplified, comedic, faceless-adjacent, and appear in short *context beats* between diagram scenes.
6. **Typography discipline** — one geometric sans family; ALL-CAPS titles with wide tracking; labels in coloured rounded capsules; answers/resolutions colour-highlighted.
7. **Static camera, animated elements** — motion comes from element animation (pop/slide/scale/draw), not camera moves; title cards get the only compositional flourish (diagonal split).
8. **Scene-type variety for pacing** — title → diagram → character beat → diagram → summary alternation sustains attention; background colour changes mark scene boundaries.
9. **Icon-badge roadmaps** on title cards preview the concepts to come.
10. **Brand consistency** — same intro/title-card grammar, subject tag, logo lockup across the whole channel; recognisable identity builds trust.

Inferred (unverifiable from the research sandbox, from FuseSchool's published format): narration is single-voice, calm, British-accented, conversational; typical length ~4–6 minutes; opens with "In this video we're going to learn about…"; closes with a summary/recap and open questions for discussion.

---

# COMBINED VISUAL-PRODUCTION SPECIFICATION (for the new engine)

An original system *inspired by* these videos' quality — not a copy of FuseSchool's brand.

## 1. Visual language
- **Style:** flat 2D vector motion-graphics ("explainer" style) as the *default* visual grammar, with per-subject variants: whiteboard hand-drawn (concept derivation, worked math), stickman/cartoon character scenes (narrative beats and demonstrations), diagram/motion-graphics (systems and processes), typography-led bold-text (definitions and hooks), stock/AI imagery for real-world context.
- **Colour system:** per-video generated palette of 5–7 high-saturation flat colours + semantic assignments (accent = key concept, secondary = supporting, highlight = resolution/answer). Quantities in physics/maths get **identity colour-coding** (e.g. V=yellow, I=red, R=teal pattern from Video 2) applied consistently across every scene of that video.
- **Backgrounds:** flat single-colour fields that change per scene/act to reset attention; diagonal-split title card with faded teaser of a teaching scene.

## 2. Scene grammar (the scene types the planner may emit)
1. `title` — diagonal split, subject tag, icon-badge roadmap of the concepts ahead.
2. `hook` — bold question headline + character/object beat creating curiosity.
3. `statement`/`definition` — giant bold headline + accent word, supporting object.
4. `diagram` — colour-coded parts, arrows, flow paths, labels in rounded pills, progressive build.
5. `process` — numbered steps, left→right flow (reading-direction), staggered reveals.
6. `compare`/`versus` — split-screen two-tone, VS divider slide.
7. `equation` — colour-coded term-by-term build with unit badges; worked example resolves in highlight colour.
8. `character-scene` — stickman/cartoon narrative beat demonstrating the concept (props carry identity; actions: walk, push, point, wave).
9. `stat` — count-up number with source attribution.
10. `map`/`timeline` — for history/geography (period-era colour fields, animated map or chronology).
11. `recap` — sequential check-draws of the key points.
12. `outro` — memorable closing line + CTA.

## 3. Motion rules
- Elements animate in: pop/scale spring, slide, draw-on; equations build term-by-term; labels appear only when narration mentions them (word-sync).
- Diagram components appear in causal order (blood flows along the path as it's narrated; electrons move through the circuit as resistance is explained).
- Characters demonstrate: idle/look/bounce/grow/wave/walk/point actions; motion demonstrates the *physics* (falling, pushing, running) not decoration.
- Per-scene background colour change = scene transition language; occasional white-flash or crossfade (14 frames) cuts.
- Camera stays static by default; gentle push-in (1.03→1.0) permitted for diagram focus moments.
- Motion beat at least every 4–6 spoken words (no idle board) — matching the repo's existing whiteboard "continuous visual activity" contract.

## 4. Typography
- One geometric rounded sans family (existing repo fonts: Inter + Anton already in visual-learning-engine; handwriting set in whiteboard-engine).
- ALL-CAPS bold titles, wide letter-spacing, max ~7 words.
- Labels: coloured rounded capsules, single word or short phrase.
- Answers/resolutions in the highlight colour.
- Captions: word-synced caption bar, toggleable.

## 5. Audio
- Single narrator (voice presets already available in repo), calm conversational tone, ~150 wpm, with per-line emotion tags.
- Procedural music bed with ducking envelope under narration (already implemented in repo: `lib/motion/audio/music.js`, visual-learning `musicVolumeAtFrame`).
- SFX cues on scene transitions, pops, draws, impacts (repo has `lib/motion/audio/sfx.js` `buildSfxKit`).

## 6. Educational structure (per lesson)
hook question → title/roadmap → concept 1 (diagram-led) → context beat (character) → concept 2 → worked example (equation scene) → real-world connection → recap (check-draws) → outro. Scene duration 6–15 s; total 60–300 s default (target from user); no scene type repeated consecutively except deliberate process chains.

## 7. Honesty constraints for the AI planner
- Facts must come from research sources; statistics/figures require source attribution on-screen (stat scenes carry `source`).
- Common misconceptions explicitly addressed in a compare/versus scene.
- No fabricated numbers; refuse-and-retry validation already in repo culture (visual-learning's architect refuses to invent lessons).
