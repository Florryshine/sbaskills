import { generateWithFallback } from '../llmFallbackChain.js';
import { parseJsonFromText } from '../robustJsonParse.js';
import { validateStickFigureRequest, validateStickFigureScript, validateStickFigureScenePlan } from './scene-contract.mjs';

async function generateStructured(stage, prompt, validate) {
  const result = await generateWithFallback(prompt, parseJsonFromText, validate, 8192);
  if (!result?.result) throw new Error('Stick Figure ' + stage + ' generation failed: ' + (result?.errors?.slice(-4).join('; ') || 'No provider returned valid JSON.'));
  return result.result;
}
const normalized = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

function scriptPrompt(request, source) {
  const modeInstructions = {
    topic: 'Interpret the topic and teach the clearest explanation through a visual story.',
    question: 'Answer the question directly, with a strong hook and a satisfying explanatory payoff.',
    story: 'Adapt the supplied story while preserving its important events, character motivations and ending.',
    script: 'Treat the supplied text as the source script. Preserve its meaning, key details and factual claims; only polish spoken clarity and timing.',
    explanation: 'Turn the supplied explanation into a compelling visual lesson without changing its factual meaning.',
  };
  return `Write an original, factually responsible Stick Figure 2D explainer/story for Shiney Brain Academy.
Input mode: ${request.inputMode}. Topic/source: ${request.topic}
Mode instructions: ${modeInstructions[request.inputMode]}
Audience: ${request.audience}. Target maximum runtime: ${request.durationSeconds} seconds.
${source ? 'SOURCE OF TRUTH (do not contradict or invent facts beyond this material):\n' + source.slice(0,8000) : 'Use well-established facts only. Flag claims that need verification.'}
Build a strong spoken hook, clear progression, visual moments and satisfying payoff. Use natural Nigerian-English-friendly international English, not pidgin. No fake statistics. Do not pad narration.
Return JSON only: {title,hook,narration,beats:[{id,narration,visualIntent}],factualNotes:[...]}. Create 4–24 beats. Each beat narration must be a contiguous excerpt; concatenating all beat narration in order must reproduce the full narration exactly (apart from whitespace). Aim for ${Math.max(4,Math.min(24,Math.round(request.durationSeconds/4)))} beats.`;
}
function scenePrompt(request, script) {
  return `Create a complete visual scene plan for the approved Stick Figure 2D narration below.
Use the original SBA Stick Figure visual language: bold dark ink outlines, expressive white round heads, colourful clothes, large readable props, vivid illustrated environments, deliberate camera push/pan, whip transitions and clear physical storytelling. Never use emoji or generic slides.
Request: ${JSON.stringify(request)}
Approved script: ${JSON.stringify(script)}
Return JSON only: {version:1,title,durationSeconds,aspectRatio,fps,characters,scenes}.
Characters: 1–6 objects {id,name,color:"#RRGGBB",hat:"none"|"bandana"|"sailor"|"captain"}.
Scenes: exactly one per approved beat, in order. Each scene: {id,start,end,narration,environment,transition,caption,camera:{x,y,zoom,drift},characters:[{characterId,x,y,scale,pose,expression,facing,speaking}],props:[{type,x,y,scale,label}],effects}.
SEMANTIC VARIETY IS MANDATORY: vary the environment between scenes when the story allows, vary poses, expressions, camera zoom and transitions so no two consecutive scenes look alike, and illustrate the narration's meaning (a scene about sleep shows a character sleeping, a scene about exercise shows running).
Environments: deck,classroom,laboratory,hospital,office,home,city,street,farm,gym,library,restaurant,museum,space,nature,park,beach,underground,night,stage,underwater,abstract.
Poses: idle,walk,run,jump,point,think,hands-up,celebrate,sit,fall,hold,talk,dance,wave,shrug,cheer,throw,push,carry,read,write,phone,listen,sleep,dodge.
Expressions: neutral,happy,curious,surprised,worried,angry,sad,focused,laughing,excited,confused,proud,shocked,smug,tired.
Props: book,ball,table,chair,barrel,crate,ship,microscope,flask,blackboard,phone,laptop,lamp,plant,box,sign,sun,cloud,clock,calendar,brain,heart,bed,trophy,flag.
Transitions: cut,whip,fade,impact. Set speaking:true on exactly the character who says that scene's narration so only their mouth moves.
Canvas is 1080x1920. Keep every character x between 80 and 1000, y between 700 and 1880, and scale between 120 and 900. Props must stay inside x 0–1080 and y 0–1920. Camera x 0–1080, y 0–1920, zoom 0.65–1.5, drift -80–80. Use only numeric values inside these ranges.
All scene narration must exactly match its corresponding approved beat. Scene intervals start at zero, are contiguous with no gaps/overlap, and their final end should match the estimated spoken narration runtime. Use a range of camera framings and character actions. Do not place characters over the lower caption-safe area. At least half the scenes should have deliberate movement or camera changes. No code, functions, URLs, external assets or arbitrary renderer instructions in the plan.`;
}

export async function generateStickFigurePackage({ request: input, sourceMaterial = '', generateStructuredWithLLM = null, onStage = null }) {
  const request = validateStickFigureRequest(input);
  const generate = generateStructuredWithLLM || generateStructured;
  if (onStage) await onStage('generating_script');
  const scriptValidator = value => { try { validateStickFigureScript(value,request.durationSeconds); return true; } catch { return false; } };
  scriptValidator.describe = value => { try { validateStickFigureScript(value,request.durationSeconds); return 'valid'; } catch(e) { return e.message; } };
  const script = validateStickFigureScript(await generate('script',scriptPrompt(request,sourceMaterial),scriptValidator),request.durationSeconds);
  if (onStage) await onStage('planning_scenes');
  const sceneValidator = value => {
    try {
      const plan=validateStickFigureScenePlan(value,request,script);
      return normalized(plan.scenes.map(s=>s.narration).join(' '))===normalized(script.narration);
    } catch { return false; }
  };
  sceneValidator.describe = value => { try { validateStickFigureScenePlan(value,request,script); return 'valid'; } catch(e) { return e.message; } };
  const scenePlan = validateStickFigureScenePlan(await generate('scene-plan',scenePrompt(request,script),sceneValidator),request,script);
  return Object.freeze({request,script,scenePlan});
}
