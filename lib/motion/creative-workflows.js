/**
 * Creative workflow recipes adapted from Motion Graphics Skills.
 * These are planning hints, not content generators: they only surface CTA
 * copy and evidence already present in the supplied script.
 */
const CTA_PATTERN = /\b(subscribe|follow|join|register|sign\s?up|download|visit|try|start|order|buy|book|contact|message|apply|learn\s+more|get\s+started)\b/i;
const LAUNCH_PATTERN = /\b(launch(?:ing)?|introducing|now\s+available|coming\s+soon|new\s+product|release)\b/i;
const MILESTONE_PATTERN = /\b(milestone|results?\s+(?:are|were|show|reveal)|record\s+(?:score|result)|achievement|top\s+scorer|passed\s+\d+|scored\s+\d+|success\s+rate|pass\s+rate)\b/i;

function sentencesOf(text) {
  return String(text || '').match(/[^.!?]+[.!?]?/g)?.map((s) => s.trim()).filter(Boolean) || [];
}

export function buildCreativeWorkflow(scriptText, analysis = {}) {
  const text = String(scriptText || '').trim();
  const lower = text.toLowerCase();
  const proofPoints = (Array.isArray(analysis.numbers) ? analysis.numbers : [])
    .filter((value) => /\d/.test(String(value)))
    .slice(0, 12)
    .map((value) => String(value));
  const cta = sentencesOf(text).find((sentence) => CTA_PATTERN.test(sentence)) || null;

  let kind = 'explainer';
  if (LAUNCH_PATTERN.test(lower)) kind = 'launch';
  else if (MILESTONE_PATTERN.test(lower)) kind = 'milestone';
  else if (proofPoints.length >= 2) kind = 'data_story';

  const warnings = [];
  if (kind === 'launch' && !cta) {
    warnings.push('No explicit call to action was found in the source script; do not invent CTA copy.');
  }
  if (kind === 'milestone' && proofPoints.length === 0) {
    warnings.push('No numeric evidence was found in the source script; do not invent student results or metrics.');
  }

  return {
    kind,
    cta,
    proofPoints,
    evidenceStatus: proofPoints.length ? 'script-backed' : 'no-numeric-evidence',
    warnings,
  };
}
