// lib/character-engine/face.js
// Lightweight facial-expression system. Expressions are parametric targets
// (brow lift/angle, eye openness + direction, mouth shape) blended over time
// so changes feel natural rather than snapping.

const EXPRESSIONS = {
  neutral:   { browLift: 0, browAngle: 0, eyeOpen: 1, eyeDir: 0, mouth: 'neutral', mouthOpen: 0 },
  happy:     { browLift: 0.15, browAngle: -0.1, eyeOpen: 0.85, eyeDir: 0, mouth: 'smile', mouthOpen: 0.1 },
  sad:       { browLift: -0.2, browAngle: 0.35, eyeOpen: 0.7, eyeDir: -0.2, mouth: 'frown', mouthOpen: 0 },
  surprised: { browLift: 0.7, browAngle: -0.05, eyeOpen: 1.35, eyeDir: 0, mouth: 'o', mouthOpen: 0.7 },
  confused:  { browLift: 0.3, browAngle: 0.4, eyeOpen: 0.95, eyeDir: 0.25, mouth: 'flat', mouthOpen: 0 },
  angry:     { browLift: -0.35, browAngle: -0.5, eyeOpen: 0.8, eyeDir: 0, mouth: 'frown', mouthOpen: 0.15 },
  thoughtful:{ browLift: 0.1, browAngle: 0.25, eyeOpen: 0.75, eyeDir: -0.35, mouth: 'flat', mouthOpen: 0 },
};

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

// Evaluate the face at time t. expression: name; blend: seconds to transition;
// talking: 0..1 from the talk action (drives mouth openness); blink 0..1.
function evalFace(t, expression, talking, blink, baseSeed) {
  const target = EXPRESSIONS[expression] || EXPRESSIONS.neutral;
  // Micro-saccades: eyes drift subtly so gazes never look frozen.
  const drift = Math.sin(t * 0.7 + baseSeed * 5) * 0.08 + Math.sin(t * 1.9 + baseSeed) * 0.03;
  const talk = clamp(talking || 0, 0, 1);
  return {
    browLift: target.browLift,
    browAngle: target.browAngle,
    eyeOpen: target.eyeOpen * (1 - clamp(blink || 0, 0, 1)),
    eyeDir: clamp(target.eyeDir + drift, -1, 1),
    blink: clamp(blink || 0, 0, 1),
    mouth: target.mouth,
    mouthOpen: clamp(lerp(target.mouthOpen, Math.max(target.mouthOpen, talk), talk), 0, 1),
  };
}

module.exports = { EXPRESSIONS, evalFace };
