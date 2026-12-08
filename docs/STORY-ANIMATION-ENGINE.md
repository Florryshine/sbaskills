# SBA Story Animation Engine

## Purpose
An additive, isolated animation engine inspired by the shot-based procedural 2D character and scene systems in the MIT-licensed `claude-animation-skills` fork. It does not replace or modify existing SBA animation engines.

## First test build
- Route: `/admin/story-animation`
- Composition: `StoryAnimationVideo`
- Project contract: `lib/story-animation/schema.mjs`
- Renderer: Remotion Player, deterministic frame-driven React/SVG animation
- Test: `node --test tests/story-animation-schema.test.mjs`

## Included
A procedural expressive character rig; seven character actions; scene timing; captions; animated environment layers; rain, roots, sunrise and sprout visuals; 9:16, 16:9 and 1:1 project orientations; editable JSON project.

## Current boundary
This is a playable preview build. It does not yet create an MP4, synthesize narration, align word timings, persist projects, or submit jobs to a worker. Those are deliberate next integration tasks after visual testing. No paid API or external generation service is required.

## Project schema
A project contains `title`, `orientation`, `theme`, `characters`, and an ordered `scenes` array. Each scene has `duration`, `location`, `narration`, `caption`, `action`, `mood`, and `visual`.
