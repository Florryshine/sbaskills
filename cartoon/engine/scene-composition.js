// Deterministic composition defaults for Cartoon storyboard scenes.
// Explicit storyboard coordinates remain authoritative; these slots are used
// only when the generator omits a coordinate or returns a non-finite value.
const CAST_SLOTS = {
  "focus-left": [360, 720, 540],
  "focus-right": [640, 280, 460],
  "focus-center": [500, 260, 740],
  split: [300, 700, 500],
  journey: [180, 820, 500],
  diagram: [170, 310, 450],
};

const PROP_ANCHORS = {
  "focus-left": { x: 760, y: 610 },
  "focus-right": { x: 240, y: 610 },
  "focus-center": { x: 780, y: 650 },
  split: { x: 500, y: 590 },
  journey: { x: 500, y: 590 },
  diagram: { x: 700, y: 500 },
};

export function defaultCastPosition(layout, index = 0) {
  const slots = CAST_SLOTS[layout] || CAST_SLOTS["focus-center"];
  const x = slots[Math.min(Math.max(0, index), slots.length - 1)];
  return { x, y: index === 0 ? 812 : 818, scale: index === 0 ? 1 : 0.88 };
}

export function defaultPropPosition(layout, index = 0, count = 1) {
  const anchor = PROP_ANCHORS[layout] || PROP_ANCHORS["focus-center"];
  const spread = Math.max(0, count - 1);
  return {
    x: Math.max(80, Math.min(920, anchor.x + (index - spread / 2) * 110)),
    y: Math.max(100, Math.min(900, anchor.y + (index % 2) * 70)),
  };
}

export function layoutGuidance(layout) {
  const guidance = {
    "focus-left": "Place the main speaker left-of-centre (x≈360); keep teaching props on the right.",
    "focus-right": "Place the main speaker right-of-centre (x≈640); keep teaching props on the left.",
    "focus-center": "Keep the main speaker near centre (x≈500); use side positions for supporting characters and props.",
    split: "Create two clearly separated visual zones; place the first two characters around x≈300 and x≈700.",
    journey: "Show movement across the frame; spread characters or key stages from left (x≈180) to right (x≈820).",
    diagram: "Reserve the left third for the presenter and the right side for labelled teaching props or visual evidence.",
  };
  return guidance[layout] || guidance["focus-center"];
}


// Resolve the character's timed state. Positions interpolate between beats;
// action and expression switch at each beat boundary.
export function characterStateAt(scene, ref, time) {
  const member = (scene.cast || []).find((item) => item.ref === ref);
  if (!member) return null;
  const beats = (scene.beats || [])
    .filter((beat) => beat.ref === ref && Number.isFinite(beat.at))
    .slice()
    .sort((a, b) => a.at - b.at);
  if (!beats.length) return { ...member, actionStartAt: 0 };

  let active = null;
  let next = null;
  for (let i = 0; i < beats.length; i++) {
    if (beats[i].at <= time) {
      active = beats[i];
      next = beats[i + 1] || null;
    } else {
      if (!active) return { ...member, actionStartAt: 0 };
      next = beats[i];
      break;
    }
  }
  if (!active) return { ...member, actionStartAt: 0 };
  const startX = active.x ?? member.x;
  const startY = active.y ?? member.y;
  let x = startX;
  let y = startY;
  if (next && next.at > active.at) {
    const p = Math.max(0, Math.min(1, (time - active.at) / (next.at - active.at)));
    const eased = p * p * (3 - 2 * p);
    x = startX + ((next.x ?? startX) - startX) * eased;
    y = startY + ((next.y ?? startY) - startY) * eased;
  }
  return {
    ...member,
    action: active.action || member.action,
    expression: active.expression || member.expression,
    x, y, actionStartAt: active.at,
  };
}
