/**
 * Opt-in Zach 3D v2 foundations.
 * Registry entries describe original procedural assets (not downloaded media).
 * All entries are authored code and therefore carry the SBA procedural-art licence.
 */
export const ZACH_PRODUCTION_TYPES = Object.freeze([
  'story','science-space','biology-body','history-place','process-machine','data-economics','abstract',
]);

const TOPIC_RULES = [
  ['science-space', /\b(universe|space|galax(y|ies)|nebulae?|planets?|black holes?|gravity|orbit|stars?|cosmos|physics|quantum|spears?|atoms?|solar system|electricity|magnets?|magnetism|energy|light|sound|chemical reactions?|climate|weather|sky|blue|volcan(o|oes)|erupt(s|ion)?|newton|inertia|moon|photosynthesis|friction|force|forces)\b/i],
  ['biology-body', /\b(body|bodies|brains?|hearts?|blood|cells?|dna|viruses?|bacteria|organs?|muscles?|human|humans|animals?|biology|medical|immune system|lungs?|kidneys?|digestive|neurons?|vaccin(es|es|ation|ations)?|sleep|digestion|mitosis|pupp(y|ies)|dogs?|pets?|nutrition|exercise|antibod(y|ies)|hormones?)\b/i],
  ['history-place', /\b(history|historical|ancient|empires?|kingdoms?|wars?|civilization|centur(y|ies)|museums?|monuments?|countr(y|ies)|cities|cleopatra|caesar|rome|roman|egypt|pyramids?|great wall|renaissance|medieval|colonial)\b/i],
  ['process-machine', /\b(machines?|engines?|factor(y|ies)|manufactur\w*|how .* works?|process(es)?|devices?|robots?|circuits?|motors?|pipelines?|airplanes?|aircraft|flights?|turbines?|smartphones?|assembly lines?|printing press(es)?|refrigerators?|electric cars?)\b/i],
  ['data-economics', /\b(econom\w*|money|markets?|inflation|prices?|trade|business(es)?|finance|financial|statistics|data|growth|population|gdp|stocks?|unemployment|interest rates?|debts?|budgets?|currenc(y|ies)|compound interest|supply and demand)\b/i],
  ['abstract', /\b(ideas?|concepts?|time|infinity|consciousness|emotions?|dreams?|paradox(es)?|philosoph\w*|mathematics|memor(y|ies)|probability|love|identity|free will|logic|ethics)\b/i],
];
export function classifyZachTopic(topic, inputMode='topic') {
  const text=String(topic||'').trim();
  if (!text) throw new TypeError('A topic is required for classification.');
  if (inputMode==='story' || /\b(story|fiction|surprise|proposal|relationship|waiter|dinner|wedding ring|finds? a lost|returns? a lost|two friends|argue over|bargaining|bargains|lost puppy|lost wallet)\b/i.test(text)) return 'story';
  return TOPIC_RULES.find(([,pattern])=>pattern.test(text))?.[0] || 'unknown';
}

const asset = (id, synonyms, bounds, extra={}) => Object.freeze({
  id, synonyms:Object.freeze(synonyms), bounds:Object.freeze(bounds),
  graspPoint:Object.freeze(extra.graspPoint||[0,0.5,0]),
  seatPoint:extra.seatPoint ? Object.freeze(extra.seatPoint) : null,
  builder:id, licence:'SBA-original-procedural', source:'Shiney Brain Academy procedural geometry',
});
export const ZACH_ASSET_REGISTRY = Object.freeze([
  asset('ring',['ring','wedding ring','engagement ring'],[0.12,0.035,0.12]),
  asset('ring-box',['ring box','velvet ring box','jewellery box','jewelry box'],[0.16,0.08,0.13],{graspPoint:[0,0.06,0.06]}),
  asset('wine-glass',['wine glass','glass','goblet'],[0.08,0.2,0.08],{graspPoint:[0,0.09,0]}),
  asset('dinner-plate',['plate','dish'],[0.24,0.025,0.24]),
  asset('candle',['candle','tea light'],[0.045,0.18,0.045]),
  asset('serving-tray',['tray','serving tray'],[0.42,0.035,0.28]),
  asset('spear',['spear','javelin','lance'],[0.06,2.2,0.06],{graspPoint:[0,1.1,0]}),
  asset('sword',['sword','blade','broadsword'],[0.12,1.0,0.08],{graspPoint:[0,0.22,0]}),
  asset('spaceship',['spaceship','space ship','starship','spacecraft'],[2.4,0.7,1.4]),
  asset('planet-earth',['earth','planet earth','globe planet'],[1.6,1.6,1.6]),
  asset('black-hole',['black hole','blackhole','event horizon'],[2.0,2.0,0.25]),
  asset('galaxy',['galaxy','spiral galaxy','nebula'],[3.0,2.0,0.3]),
  asset('restaurant-table',['restaurant table','dining table'],[1.5,0.85,0.9],{seatPoint:[0,0.48,0.7]}),
  asset('dining-chair',['dining chair','chair','seat'],[0.6,1.0,0.6],{seatPoint:[0,0.55,0]}),
  asset('human-heart',['heart','human heart'],[0.35,0.3,0.25]),
  asset('human-brain',['brain','human brain'],[0.4,0.3,0.35]),
]);
const NORMALIZE = value => String(value||'').toLowerCase().trim().replace(/[_-]+/g,' ').replace(/\s+/g,' ');
const REGISTRY = new Map(ZACH_ASSET_REGISTRY.flatMap(item=>[[NORMALIZE(item.id),item],...item.synonyms.map(name=>[NORMALIZE(name),item])]));
export function resolveZachV2Asset(name, {recipe=null}={}) {
  const key=NORMALIZE(name);
  const found=REGISTRY.get(key);
  if (found) return {status:'resolved',asset:found,substituted:false};
  if (recipe) return {status:'recipe',recipe:validateZachPrimitiveRecipe(recipe),substituted:false};
  return {status:'unresolved',requested:String(name||''),fallback:{kind:'labelled-primitive',label:String(name||'Unknown object').slice(0,80),shape:'box'},substituted:true,reason:'unregistered-prop'};
}
export function validateZachPrimitiveRecipe(recipe) {
  if (!recipe || typeof recipe!=='object' || Array.isArray(recipe) || Object.keys(recipe).some(key=>key!=='parts') || !Array.isArray(recipe.parts) || recipe.parts.length<1 || recipe.parts.length>80) throw new TypeError('A procedural recipe must contain only 1-80 data-only parts.');
  const shapes=new Set(['box','cylinder','sphere','curve','particles','text']);
  const parts=recipe.parts.map((part,index)=>{
    if (!part || typeof part!=='object' || Array.isArray(part) || Object.keys(part).some(key=>!['shape','position','scale','points','color','text'].includes(key)) || !shapes.has(part.shape)) throw new TypeError('Recipe part '+index+' has an unsupported shape or non-data field.');
    const vector=(v,label)=>{if(!Array.isArray(v)||v.length!==3||!v.every(n=>Number.isFinite(n)&&Math.abs(n)<=100)) throw new TypeError('Recipe '+label+' must be a bounded 3D vector.');return v;};
    const normalized={...part,position:vector(part.position||[0,0,0],'position'),scale:vector(part.scale||[1,1,1],'scale')};
    if(part.points!==undefined){if(!Array.isArray(part.points)||part.points.length<2||part.points.length>500) throw new TypeError('Recipe points must contain 2-500 bounded vectors.');normalized.points=part.points.map(point=>vector(point,'point'));}
    if(part.color!==undefined&&(!Number.isInteger(part.color)||part.color<0||part.color>0xffffff)) throw new TypeError('Recipe colour must be a 24-bit integer.');
    if(part.text!==undefined&&(typeof part.text!=='string'||part.text.length>120)) throw new TypeError('Recipe text must be at most 120 characters.');
    return Object.freeze(normalized);
  });
  return Object.freeze({parts:Object.freeze(parts),licence:'SBA-original-procedural',source:'LLM-authored bounded data recipe rendered by the SBA procedural builder'});
}
const ENV_PROVENANCE = {licence:'SBA-original-procedural',source:'Shiney Brain Academy procedural environment kit'};
export const ZACH_ENVIRONMENT_KITS = Object.freeze({
  restaurant:{kind:'interior',walls:true,floor:'wood',lighting:'warm-interior',reflection:'studio-soft',licence:ENV_PROVENANCE.licence,source:ENV_PROVENANCE.source},
  kitchen:{kind:'interior',walls:true,floor:'tile',lighting:'daylight',reflection:'studio-soft',licence:ENV_PROVENANCE.licence,source:ENV_PROVENANCE.source},
  bedroom:{kind:'interior',walls:true,floor:'wood',lighting:'warm-interior',reflection:'studio-soft',licence:ENV_PROVENANCE.licence,source:ENV_PROVENANCE.source},
  office:{kind:'interior',walls:true,floor:'carpet',lighting:'studio',reflection:'studio-soft',licence:ENV_PROVENANCE.licence,source:ENV_PROVENANCE.source},
  street:{kind:'exterior',walls:false,floor:'asphalt',lighting:'daylight',reflection:'outdoor',licence:ENV_PROVENANCE.licence,source:ENV_PROVENANCE.source},
  space:{kind:'cosmic',walls:false,floor:null,lighting:'space',reflection:'space-dark',licence:ENV_PROVENANCE.licence,source:ENV_PROVENANCE.source},
  cosmos:{kind:'cosmic',walls:false,floor:null,lighting:'space',reflection:'space-dark',licence:ENV_PROVENANCE.licence,source:ENV_PROVENANCE.source},
  nebula:{kind:'cosmic',walls:false,floor:null,lighting:'space',reflection:'space-dark',licence:ENV_PROVENANCE.licence,source:ENV_PROVENANCE.source},
  galaxy:{kind:'cosmic',walls:false,floor:null,lighting:'space',reflection:'space-dark',licence:ENV_PROVENANCE.licence,source:ENV_PROVENANCE.source},
});
export function resolveZachEnvironment(name) {
  const key=NORMALIZE(name);
  const aliases={ 'dining room':'restaurant','dining-room':'restaurant','city street':'street' };
  const id=aliases[key]||key;
  const provenance={licence:'SBA-original-procedural',source:'Shiney Brain Academy procedural environment kit'};
  return ZACH_ENVIRONMENT_KITS[id] ? {id,kit:Object.freeze({...ZACH_ENVIRONMENT_KITS[id],...provenance}),substituted:false} : {id:'labelled-environment',kit:{kind:'neutral',walls:false,floor:'neutral',lighting:'studio',reflection:'studio-soft',label:String(name||'Unknown environment'),...provenance},substituted:true,reason:'unregistered-environment'};
}
export const ZACH_LIGHTING_PRESETS = Object.freeze({
  daylight:{key:0xffe6c7,fill:0xdceeff,intensity:2.7,ambient:1.7},
  studio:{key:0xffffff,fill:0xeaf2ff,intensity:2.4,ambient:1.8},
  night:{key:0x9bbcff,fill:0x33445f,intensity:1.2,ambient:0.65},
  sunset:{key:0xffa45e,fill:0x7e9acb,intensity:2.2,ambient:1.25},
  interior:{key:0xffd29b,fill:0xb9cde0,intensity:1.8,ambient:1.35},
  dramatic:{key:0xd7e5ff,fill:0x49525d,intensity:2.7,ambient:1.25},
  'warm-interior':{key:0xffc47d,fill:0xe8b98a,intensity:2.1,ambient:1.4},
  space:{key:0x9dbbff,fill:0x25365e,intensity:1.0,ambient:0.5,licence:ENV_PROVENANCE.licence,source:ENV_PROVENANCE.source},
});
