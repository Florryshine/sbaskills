import * as THREE from 'three';
import { makeHuman } from './human.js';
import { materials } from './materials.js';
import { sparks, glowSprite, rippleOverlay } from './props.js';
import { evaluateZachCharacterState } from './action-runtime.mjs';
import { ikArm } from './anim.js';
import { resolveZachV2Asset, resolveZachEnvironment, ZACH_LIGHTING_PRESETS, validateZachPrimitiveRecipe } from './v2-foundations.mjs';

const COLORS = {
  floor: 0x9ba9b8, wall: 0xd9e0e8, road: 0x303943, line: 0xf3d35c,
  wood: 0x8a5a35, metal: 0x8794a1, rubber: 0x20252c, glass: 0x83c8e8,
};
const box = (w, h, d, material, position = [0, 0, 0]) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(...position); mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
};
const mat = (color, roughness = 0.72, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const group = () => new THREE.Group();
const addCylinder = (parent, radiusTop, radiusBottom, height, material, position, rotation = [0, 0, 0]) => {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 32), material);
  mesh.position.set(...position); mesh.rotation.set(...rotation); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
};
const paletteOutfit = value => ['vest', 'chainmail', 'plate', 'knight', 'archer', 'lab-coat', 'scrubs', 'suit', 'uniform', 'shirt', 'jacket', 'dress', 'apron', 'chef-uniform'].includes(String(value).toLowerCase()) ? String(value).toLowerCase() : 'vest';

function resolvePropAsset(key) {
  const requested = String(key || 'unknown-prop').trim();
  const name = requested.toLowerCase();
  if (globalThis.ZACH_3D_ENGINE_V2 === true || new URLSearchParams(location.search).get('v2') === '1') {
    const result = resolveZachV2Asset(requested);
    if (result.status === 'resolved') return { requested, resolved: result.asset.id, substituted: false, registryAsset: result.asset };
    return { requested, resolved: requested, substituted: true, reason: 'unregistered-prop', fallback: result.fallback };
  }
  const known = [
    /(car|sedan|vehicle)/, /(steel-bar|metal-bar|barbell)/, /(dumbbell)/,
    /(table|desk)/, /(chair)/, /(box|crate|package)/, /(ball|sphere)/,
    /(boulder|rock)/, /(tree)/, /(phone|smartphone)/, /(laptop|computer)/, /(door)/,
    /(airplane|aircraft|jet|plane)/, /(rocket|missile)/, /(microscope)/, /(test.?tube|beaker|flask|bottle)/,
    /(thermometer)/, /(stethoscope)/, /(book|notebook)/, /(bed)/, /(globe)/, /(sign|road.?sign)/,
  ];
  if (known.some(pattern => pattern.test(name))) return { requested, resolved: requested, substituted: false };
  const aliases = [
    [/(truck|bus|van|lorry)/, 'car-sedan'],
    [/(weight|gym bar|lifting bar)/, 'barbell'],
    [/(seat|stool|sofa)/, 'chair'],
    [/(parcel|carton|container)/, 'crate'],
    [/(basketball|football|soccer ball)/, 'ball'],
    [/(stone|boulder)/, 'rock'],
    [/(plant|palm)/, 'tree'],
    [/(mobile|cellphone)/, 'smartphone'],
    [/(pc|desktop computer)/, 'laptop'],
  ];
  const alias = aliases.find(([pattern]) => pattern.test(name));
  if (alias) return { requested, resolved: alias[1], substituted: true };
  return { requested, resolved: 'crate', substituted: true };
}

function resolveEnvironment(key) {
  const requested = String(key || 'outdoor').trim();
  const name = requested.toLowerCase();
  if (globalThis.ZACH_3D_ENGINE_V2 === true || new URLSearchParams(location.search).get('v2') === '1') {
    const result = resolveZachEnvironment(requested);
    return { requested, resolved: result.id, substituted: result.substituted === true, reason: result.reason, kit: result.kit };
  }
  const known = /(city|street|urban|home|house|interior|office|classroom|school|hospital|laboratory|lab|clinic|space|planet|underwater|ocean|sea|forest|nature|park|industrial|factory|warehouse|outdoor|beach|mountain|volcano)/;
  return { requested, resolved: known.test(name) ? requested : 'outdoor', substituted: !known.test(name) };
}

function buildProp(key, recipe = null) {
  const v2 = globalThis.ZACH_3D_ENGINE_V2 === true || new URLSearchParams(location.search).get('v2') === '1';
  const registryResult = v2 ? resolveZachV2Asset(key, { recipe }) : null;
  if (v2 && registryResult?.status === 'unresolved') {
    throw new Error('Unresolved Zach 3D v2 prop "' + String(key) + '": no registry builder or approved recipe.');
  }
  const name = String(v2 && registryResult?.asset?.builder ? registryResult.asset.builder : key || '').toLowerCase();
  const g = group();
  if (recipe && v2) {
    const safeRecipe=validateZachPrimitiveRecipe(recipe);
    g.userData.zachAsset={id:name,licence:safeRecipe.licence,source:safeRecipe.source};
    for (const part of safeRecipe.parts) {
      const material=mat(Number.isInteger(part.color) ? part.color : 0x8ca6bd,0.55,0.1);
      let mesh;
      if(part.shape==='box') mesh=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),material);
      else if(part.shape==='cylinder') mesh=new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.5,1,24),material);
      else if(part.shape==='sphere') mesh=new THREE.Mesh(new THREE.SphereGeometry(0.5,24,16),material);
      else if(part.shape==='curve') { const points=(part.points||[[0,0,0],[0,1,0],[1,1,0]]).map(point=>new THREE.Vector3(...point)); mesh=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),32,0.025,8,false),material); }
      else if(part.shape==='particles') { const points=part.points||[[0,0,0]]; const geo=new THREE.BufferGeometry(); geo.setAttribute('position',new THREE.Float32BufferAttribute(points.flat(),3)); mesh=new THREE.Points(geo,new THREE.PointsMaterial({color:0xb7d9ff,size:0.035})); }
      else { const canvas=document.createElement('canvas'); canvas.width=512; canvas.height=128; const ctx=canvas.getContext('2d'); ctx.fillStyle='#ffffff'; ctx.font='bold 38px sans-serif'; ctx.fillText(String(part.text||'LABEL').slice(0,30),12,76); const texture=new THREE.CanvasTexture(canvas); mesh=new THREE.Mesh(new THREE.PlaneGeometry(1.5,0.38),new THREE.MeshBasicMaterial({map:texture,transparent:true,side:THREE.DoubleSide})); }
      mesh.position.set(...part.position); mesh.scale.set(...part.scale); mesh.castShadow=true; mesh.receiveShadow=true; g.add(mesh);
    }
    return g;
  }
  const M = materials();
  const steel = M.steel, wood = M.wood, dark = mat(COLORS.rubber), glass = mat(COLORS.glass, 0.18, 0.1);
  if (/(car|sedan|vehicle)/.test(name)) {
    g.add(box(1.75, 0.38, 0.78, mat(0x286da8, 0.32, 0.28), [0, 0.48, 0]));
    g.add(box(0.92, 0.38, 0.68, glass, [-0.12, 0.83, 0]));
    for (const x of [-0.58, 0.58]) for (const z of [-0.42, 0.42]) addCylinder(g, 0.2, 0.2, 0.12, dark, [x, 0.2, z], [Math.PI / 2, 0, 0]);
    g.add(box(0.08, 0.08, 0.06, mat(0xffe6a0), [0.89, 0.5, 0.25]));
  } else if (/(steel-bar|metal-bar|barbell)/.test(name)) {
    addCylinder(g, 0.045, 0.045, 2.0, steel, [0, 0.9, 0], [0, 0, Math.PI / 2]);
    for (const x of [-0.78, -0.62, 0.62, 0.78]) addCylinder(g, 0.23, 0.23, 0.09, steel, [x, 0.9, 0], [0, 0, Math.PI / 2]);
  } else if (/(dumbbell)/.test(name)) {
    addCylinder(g, 0.035, 0.035, 0.48, steel, [0, 0.18, 0], [0, 0, Math.PI / 2]);
    for (const x of [-0.22, 0.22]) addCylinder(g, 0.16, 0.16, 0.12, steel, [x, 0.18, 0], [0, 0, Math.PI / 2]);
  } else if (/(table|desk)/.test(name)) {
    g.add(box(1.5, 0.12, 0.85, wood, [0, 0.85, 0]));
    for (const x of [-0.62, 0.62]) for (const z of [-0.32, 0.32]) g.add(box(0.1, 0.82, 0.1, wood, [x, 0.42, z]));
  } else if (/(chair)/.test(name)) {
    g.add(box(0.62, 0.12, 0.62, wood, [0, 0.55, 0]));
    g.add(box(0.62, 0.72, 0.12, wood, [0, 0.95, -0.25]));
    for (const x of [-0.24, 0.24]) for (const z of [-0.24, 0.24]) g.add(box(0.08, 0.55, 0.08, wood, [x, 0.28, z]));
  } else if (v2 ? /^(box|crate|package)$/.test(name) : /(box|crate|package)/.test(name)) {
    g.add(box(0.72, 0.72, 0.72, mat(0xb58a55), [0, 0.38, 0]));
    g.add(box(0.08, 0.74, 0.74, mat(0x79512f), [0, 0.38, 0.37]));
  } else if (/(ball|sphere)/.test(name)) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.38, 40, 28), mat(0xe85a45, 0.35));
    ball.position.y = 0.4; ball.castShadow = true; g.add(ball);
  } else if (/(boulder|rock)/.test(name)) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62, 1), mat(0x68727c));
    rock.position.y = 0.48; rock.scale.set(1.2, 0.8, 1); rock.castShadow = true; g.add(rock);
  } else if (/(tree)/.test(name)) {
    addCylinder(g, 0.12, 0.18, 1.3, wood, [0, 0.65, 0]);
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 2), mat(0x3d8050));
    crown.position.y = 1.65; crown.castShadow = true; g.add(crown);
  } else if (/(phone|smartphone)/.test(name)) {
    g.add(box(0.24, 0.42, 0.035, dark, [0, 0.22, 0]));
    g.add(box(0.205, 0.34, 0.012, glass, [0, 0.23, 0.025]));
  } else if (/(laptop|computer)/.test(name)) {
    g.add(box(0.9, 0.055, 0.62, dark, [0, 0.05, 0]));
    g.add(box(0.88, 0.58, 0.055, dark, [0, 0.34, -0.28]));
    g.add(box(0.8, 0.48, 0.012, glass, [0, 0.35, -0.245]));
  } else if (/(door)/.test(name)) {
    g.add(box(0.9, 2.0, 0.12, wood, [0, 1, 0]));
    addCylinder(g, 0.035, 0.035, 0.04, steel, [0.32, 1, 0.08], [Math.PI / 2, 0, 0]);
  } else if (v2 ? /^(airplane|aircraft|jet|plane)$/.test(name) : /(airplane|aircraft|jet|plane)/.test(name)) {
    addCylinder(g, 0.18, 0.18, 2.5, mat(0xe4e9ef, 0.38, 0.35), [0, 0.75, 0], [0, 0, Math.PI / 2]);
    g.add(box(0.14, 0.08, 1.9, mat(0xb7c6d6, 0.4, 0.35), [0, 0.72, 0]));
    g.add(box(0.1, 0.06, 0.72, mat(0xb7c6d6), [-0.95, 0.83, 0]));
    g.add(box(0.08, 0.34, 0.38, mat(0xd04a43), [-1.05, 0.92, 0]));
    g.add(box(0.3, 0.12, 0.25, glass, [0.72, 0.82, 0]));
  } else if (/(rocket|missile)/.test(name)) {
    addCylinder(g, 0.23, 0.23, 1.35, mat(0xe5e9ef, 0.4, 0.25), [0, 0.8, 0]);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.55, 32), mat(0xd94e42));
    nose.position.y = 1.75; g.add(nose);
    for (const side of [-1, 1]) g.add(box(0.08, 0.35, 0.34, mat(0xd94e42), [side * 0.2, 0.25, 0]));
  } else if (/(microscope)/.test(name)) {
    g.add(box(0.72, 0.1, 0.46, steel, [0, 0.08, 0]));
    addCylinder(g, 0.045, 0.06, 0.78, steel, [-0.2, 0.48, 0], [0, 0, -0.25]);
    addCylinder(g, 0.07, 0.07, 0.42, dark, [0.02, 0.9, 0], [0, 0, 0.18]);
    addCylinder(g, 0.055, 0.055, 0.16, glass, [0.02, 1.17, 0], [0, 0, 0.18]);
    g.add(box(0.46, 0.055, 0.38, steel, [0.12, 0.35, 0]));
  } else if (/(test.?tube|beaker|flask|bottle)/.test(name)) {
    const height = /test.?tube/.test(name) ? 0.72 : /beaker/.test(name) ? 0.62 : 0.78;
    addCylinder(g, /test.?tube/.test(name) ? 0.065 : 0.16, /test.?tube/.test(name) ? 0.065 : 0.19, height, glass, [0, height / 2 + 0.04, 0]);
    addCylinder(g, 0.055, 0.055, 0.14, glass, [0, height + 0.13, 0]);
    if (/flask/.test(name)) { const flaskBody = new THREE.Mesh(new THREE.SphereGeometry(0.25, 24, 18), glass); flaskBody.position.set(0, 0.3, 0); g.add(flaskBody); }
    if (/bottle/.test(name)) addCylinder(g, 0.08, 0.08, 0.06, mat(0x286da8), [0, height + 0.22, 0]);
    if (/beaker/.test(name)) g.add(box(0.25, 0.025, 0.02, mat(0x54a6c4, 0.25), [0, 0.25, 0.15]));
  } else if (/(thermometer)/.test(name)) {
    addCylinder(g, 0.035, 0.035, 0.82, glass, [0, 0.45, 0]);
    addCylinder(g, 0.06, 0.06, 0.12, mat(0xd84b43), [0, 0.03, 0]);
    addCylinder(g, 0.012, 0.012, 0.55, mat(0xd84b43), [0, 0.45, 0.035]);
  } else if (/(stethoscope)/.test(name)) {
    addCylinder(g, 0.025, 0.025, 0.62, mat(0x2d667b), [-0.16, 0.58, 0], [0, 0, -0.3]);
    addCylinder(g, 0.025, 0.025, 0.62, mat(0x2d667b), [0.16, 0.58, 0], [0, 0, 0.3]);
    addCylinder(g, 0.06, 0.06, 0.08, steel, [0, 0.2, 0]);
  } else if (/(book|notebook)/.test(name)) {
    g.add(box(0.62, 0.09, 0.82, mat(0x275b92), [0, 0.08, 0]));
    g.add(box(0.56, 0.07, 0.78, mat(0xf3eee0), [0, 0.13, 0]));
    g.add(box(0.05, 0.1, 0.84, mat(0xc4b7a1), [-0.28, 0.1, 0]));
  } else if (/(bed)/.test(name)) {
    g.add(box(1.4, 0.25, 2.1, wood, [0, 0.38, 0]));
    g.add(box(1.34, 0.22, 1.9, mat(0xe9edf2), [0, 0.58, 0]));
    g.add(box(1.34, 0.22, 0.45, mat(0x7ca7c4), [0, 0.75, -0.65]));
    g.add(box(1.4, 0.95, 0.12, wood, [0, 0.82, -1.02]));
  } else if (/(globe)/.test(name)) {
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.42, 32, 24), mat(0x3684a8, 0.48));
    globe.position.y = 0.82; g.add(globe);
    addCylinder(g, 0.025, 0.025, 0.85, steel, [0, 0.43, 0]);
    addCylinder(g, 0.28, 0.28, 0.08, wood, [0, 0.06, 0]);
  } else if (/(sign|road.?sign)/.test(name)) {
    addCylinder(g, 0.035, 0.035, 1.8, steel, [0, 0.9, 0]);
    g.add(box(0.92, 0.62, 0.08, mat(0x2873a6), [0, 1.35, 0]));
  } else if (/^(ring)$/.test(name)) {
    const band=new THREE.Mesh(new THREE.TorusGeometry(0.075,0.014,10,32),mat(0xd9b76e,0.2,0.8)); band.position.y=0.09; g.add(band);
    const gem=new THREE.Mesh(new THREE.OctahedronGeometry(0.028,1),mat(0x9ed5ef,0.12,0.45)); gem.position.y=0.17; g.add(gem);
  } else if (/(ring-box)/.test(name)) {
    g.add(box(0.42,0.18,0.34,mat(0x30243d),[0,0.1,0]));
    g.add(box(0.44,0.045,0.36,mat(0x795b91),[0,0.215,-0.015]));
    g.add(box(0.08,0.035,0.035,mat(0xd8bd75),[0,0.13,0.08]));
  } else if (/(wine-glass)/.test(name)) {
    addCylinder(g,0.012,0.012,0.18,glass,[0,0.12,0]);
    addCylinder(g,0.075,0.075,0.018,glass,[0,0.025,0]);
    const bowl=new THREE.Mesh(new THREE.SphereGeometry(0.09,24,16),glass); bowl.position.y=0.27; bowl.scale.y=1.25; g.add(bowl);
  } else if (/(dinner-plate)/.test(name)) {
    addCylinder(g,0.25,0.25,0.035,mat(0xf2eee4,0.22),[0,0.04,0]);
    addCylinder(g,0.19,0.19,0.012,mat(0xd9e4ed,0.18),[0,0.062,0]);
  } else if (/(candle)/.test(name)) {
    addCylinder(g,0.045,0.05,0.32,mat(0xf3e6c7),[0,0.17,0]);
    addCylinder(g,0.009,0.009,0.045,mat(0x29231d),[0,0.35,0]);
    const flame=new THREE.Mesh(new THREE.ConeGeometry(0.025,0.08,12),mat(0xffb347,0.3)); flame.position.y=0.41; g.add(flame);
  } else if (/(serving-tray)/.test(name)) {
    g.add(box(0.52,0.035,0.36,mat(0x9ba6b2,0.25,0.55),[0,0.08,0]));
    for(const x of [-0.24,0.24]) g.add(box(0.025,0.06,0.36,steel,[x,0.12,0]));
  } else if (/(spear)/.test(name)) {
    addCylinder(g,0.035,0.035,2.15,wood,[0,1.08,0]);
    const tip=new THREE.Mesh(new THREE.ConeGeometry(0.075,0.34,8),steel); tip.position.y=2.32; g.add(tip);
  } else if (/(sword)/.test(name)) {
    g.add(box(0.055,0.82,0.025,steel,[0,0.65,0]));
    g.add(box(0.28,0.045,0.07,mat(0xb58a55),[0,0.22,0]));
    addCylinder(g,0.055,0.055,0.08,wood,[0,0.1,0]);
  } else if (/(spaceship)/.test(name)) {
    g.add(box(1.65,0.32,0.72,mat(0x9aa9bb,0.32,0.55),[0,0.45,0]));
    const nose=new THREE.Mesh(new THREE.ConeGeometry(0.38,0.8,8),mat(0x6c829a,0.3,0.5)); nose.rotation.z=-Math.PI/2; nose.position.x=1.15; nose.position.y=0.45; g.add(nose);
    g.add(box(0.48,0.08,1.8,mat(0x6b8299,0.4,0.4),[-0.15,0.35,0]));
  } else if (/(planet-earth)/.test(name)) {
    const earth=new THREE.Mesh(new THREE.SphereGeometry(0.8,48,32),mat(0x2876a8,0.42)); earth.position.y=0.85; g.add(earth);
    const land=new THREE.Mesh(new THREE.IcosahedronGeometry(0.82,2),mat(0x4d9a67,0.85)); land.position.y=0.85; land.scale.set(1,0.25,0.9); g.add(land);
  } else if (/(human-heart)/.test(name)) {
    const heartMat=mat(0xc83e50,0.38,0.04);
    const left=new THREE.Mesh(new THREE.SphereGeometry(0.22,24,18),heartMat); left.position.set(-0.13,0.72,0); left.scale.set(1,1.12,0.82); g.add(left);
    const right=left.clone(); right.position.x=0.13; g.add(right);
    const tip=new THREE.Mesh(new THREE.ConeGeometry(0.22,0.42,24),heartMat); tip.position.set(0,0.43,0); tip.rotation.z=Math.PI; g.add(tip);
    addCylinder(g,0.055,0.075,0.3,mat(0x9d3b4b),[-0.1,1.02,0],[0,0,-0.28]);
    addCylinder(g,0.05,0.07,0.28,mat(0x9d3b4b),[0.12,1.03,0],[0,0,0.24]);
  } else if (/(human-brain)/.test(name)) {
    const brainMat=mat(0xe5a5a0,0.72);
    for(let i=0;i<9;i++){const a=i*Math.PI*2/9;const lobe=new THREE.Mesh(new THREE.SphereGeometry(0.16,20,14),brainMat);lobe.position.set(Math.cos(a)*0.18,0.82+Math.sin(a)*0.12,Math.sin(a)*0.1);lobe.scale.set(1,0.85,0.9);g.add(lobe);}
    g.add(box(0.035,0.42,0.035,mat(0xb77b79),[0,0.45,0]));
  } else if (/(black-hole)/.test(name)) {
    const core=new THREE.Mesh(new THREE.SphereGeometry(0.42,32,24),new THREE.MeshBasicMaterial({color:0x02030a})); core.position.y=1; g.add(core);
    const disk=new THREE.Mesh(new THREE.TorusGeometry(0.8,0.12,12,64),mat(0xf28b43,0.28,0.2)); disk.position.y=1; disk.rotation.x=Math.PI/2.35; g.add(disk);
  } else if (/(galaxy)/.test(name)) {
    const positions=[]; for(let i=0;i<900;i++){const a=i*2.399, r=0.08+Math.sqrt(i/900)*1.25; positions.push(Math.cos(a)*r,Math.sin(a)*r*0.58,Math.sin(a*0.37)*0.08);}
    const geo=new THREE.BufferGeometry(); geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    const stars=new THREE.Points(geo,new THREE.PointsMaterial({color:0xb7d9ff,size:0.035,transparent:true,opacity:0.9})); stars.position.y=1; g.add(stars);
  } else {
    const fallback = key || 'Unknown object';
    g.add(box(0.62,0.62,0.62,mat(0x9aa8b8),[0,0.38,0]));
    if (typeof document !== 'undefined') {
      const canvas=document.createElement('canvas'); canvas.width=512; canvas.height=128;
      const ctx=canvas.getContext('2d'); ctx.fillStyle='#101820'; ctx.fillRect(0,0,512,128);
      ctx.fillStyle='#ffffff'; ctx.font='bold 34px sans-serif'; ctx.textAlign='center'; ctx.fillText(String(fallback).slice(0,24),256,78);
      const texture=new THREE.CanvasTexture(canvas); const label=new THREE.Mesh(new THREE.PlaneGeometry(1.5,0.38),new THREE.MeshBasicMaterial({map:texture,transparent:true,side:THREE.DoubleSide}));
      label.position.set(0,1.05,0.02); g.add(label);
    }
  }
  return g;
}

function buildEnvironment(scene, key, visualStyle = 'cinematic', lighting = 'daylight', environmentKit = null) {
  const name = String(key || '').toLowerCase();
  const v2 = globalThis.ZACH_3D_ENGINE_V2 === true || new URLSearchParams(location.search).get('v2') === '1';
  const outdoor = /(street|city|outdoor|park|field|forest|nature|beach|mountain|volcano|desert|countryside|farm)/.test(name);
  const space = environmentKit?.kind === 'cosmic' || /(space|orbit|moon|planet|cosmos|nebula|galaxy)/.test(name);
  const underwater = /(underwater|ocean|sea)/.test(name);
  scene.background = new THREE.Color(space ? 0x071426 : underwater ? 0x07516c : outdoor ? 0x8db9df : 0x9aa8b8);
  scene.fog = new THREE.Fog(scene.background, visualStyle === 'dramatic' ? 11 : 14, visualStyle === 'dramatic' ? 34 : 42);
  const floorColors = { wood: 0x79583f, tile: 0xd5d7d7, carpet: 0x59697d, asphalt: COLORS.road, neutral: 0x9da9b3 };
  const floorColor = v2 && environmentKit?.floor ? floorColors[environmentKit.floor] || 0x9da9b3 : outdoor ? COLORS.road : underwater ? 0x164f64 : 0x9da9b3;
  const floorMat = mat(floorColor, 0.88);
  if (!(space && v2)) {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), floorMat);
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.04; floor.receiveShadow = true; scene.add(floor);
  }
  if (outdoor) {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(9, 70), mat(COLORS.road, 0.94));
    road.rotation.x = -Math.PI / 2; road.position.set(0, -0.025, -5); scene.add(road);
    for (let z = -28; z < 28; z += 5) scene.add(box(0.12, 0.012, 2.4, mat(COLORS.line), [0, -0.012, z]));
    for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
      const building = box(3 + (i % 2), 3 + (i % 3), 3, mat([0xb5c3d1, 0xc8b6a4, 0x9daab8][i % 3]), [side * (7 + (i % 2)), 1.5 + (i % 3) / 2, -8 - i * 8]);
      scene.add(building);
    }
  } else if (/(classroom|school|laboratory|lab|hospital|clinic|home|house|office|interior|industrial|factory|warehouse|restaurant|kitchen|bedroom)/.test(name)) {
    scene.add(box(20, 9, 0.25, mat(0xd7dce3), [0, 4.4, -7]));
    scene.add(box(0.12, 9, 18, mat(0xe5e9ed), [-9.8, 4.4, 0]));
    scene.add(box(0.12, 9, 18, mat(0xe5e9ed), [9.8, 4.4, 0]));
    for (const x of [-6, 0, 6]) scene.add(box(2.2, 1.2, 0.06, mat(0x7ca7c4), [x, 3.5, -6.82]));
  } else if (space) {
    for (let i = 0; i < 90; i++) {
      const star = new THREE.Mesh(new THREE.SphereGeometry(0.018 + (i % 3) * 0.008, 8, 6), new THREE.MeshBasicMaterial({ color: 0xe5f3ff }));
      star.position.set(Math.sin(i * 12.989) * 25, 2 + (i % 13) * 1.4, -12 - (i % 9) * 3); scene.add(star);
    }
  }
  const preset = ZACH_LIGHTING_PRESETS[lighting] || ZACH_LIGHTING_PRESETS.daylight;
  const hemi = new THREE.HemisphereLight(v2 ? preset.fill : 0xdceeff, 0x49525d, v2 ? preset.ambient : visualStyle === 'bright' ? 2.0 : visualStyle === 'dramatic' ? 1.25 : 1.7); scene.add(hemi);
  const keyLight = new THREE.DirectionalLight(v2 ? preset.key : visualStyle === 'dramatic' ? 0xd7e5ff : 0xffe6c7, v2 ? preset.intensity : visualStyle === 'bright' ? 3.0 : 2.7);
  keyLight.position.set(-5, 9, 6); keyLight.castShadow = true; keyLight.shadow.mapSize.set(1024, 1024); scene.add(keyLight);
  const rim = new THREE.DirectionalLight(0x72c7ff, visualStyle === 'dramatic' ? 1.55 : 1.1); rim.position.set(5, 5, -7); scene.add(rim);
  if (v2 && typeof document !== 'undefined') {
    const canvas=document.createElement('canvas'); canvas.width=512; canvas.height=256;
    const ctx=canvas.getContext('2d'); const gradient=ctx.createLinearGradient(0,0,0,256);
    gradient.addColorStop(0,space?'#102449':'#dbe8f5'); gradient.addColorStop(0.55,space?'#24345c':'#f5e6d0'); gradient.addColorStop(1,space?'#050914':'#8998a8');
    ctx.fillStyle=gradient; ctx.fillRect(0,0,512,256);
    const reflection=new THREE.CanvasTexture(canvas); reflection.mapping=THREE.EquirectangularReflectionMapping; reflection.colorSpace=THREE.SRGBColorSpace; scene.environment=reflection;
  }
}

function sceneCamera(definition, width, height) {
  const camera = new THREE.PerspectiveCamera(35, width / height, 0.05, 250);
  const p = definition.position, look = definition.lookAt;
  camera.position.set(p[0], p[1], p[2]);
  camera.lookAt(look[0], look[1], look[2]);
  return camera;
}

export function buildGeneratedZachScenes(plan, width, height) {
  if (!plan || !Array.isArray(plan.scenes)) throw new TypeError('A validated Zach scene plan is required.');
  const charactersById = new Map(plan.characters.map(item => [item.id, item]));
  const assetsById = new Map(plan.assets.map(item => [item.id, item]));
  const captions = [];
  const fades = [];
  const substitutions = [];
  const shots = plan.scenes.map((definition, sceneIndex) => {
    const scene = new THREE.Scene();
    const environmentAsset = resolveEnvironment(assetsById.get(definition.environment)?.asset || definition.environment);
    if (environmentAsset.substituted) substitutions.push({ sceneId: definition.id, assetId: definition.environment, requestedAsset: environmentAsset.requested, resolvedAsset: environmentAsset.resolved, reason: environmentAsset.reason || 'unregistered-environment', type: 'environment' });
    if ((globalThis.ZACH_3D_ENGINE_V2 === true || new URLSearchParams(location.search).get('v2') === '1') && environmentAsset.substituted) {
      throw new Error('Unresolved Zach 3D v2 environment "' + environmentAsset.requested + '".');
    }
    buildEnvironment(scene, environmentAsset.resolved, plan.visualStyle, definition.lighting, environmentAsset.kit);
    const characterRoots = new Map();
    const defaultX = definition.characters.length > 1 ? -0.9 : 0;
    definition.characters.forEach((id, index) => {
      const spec = charactersById.get(id);
      const appearance = spec.appearance || {};
      const human = makeHuman(paletteOutfit(appearance.outfit), {
        skinTone: appearance.skinTone,
        hairStyle: appearance.hair,
        faceShape: appearance.faceShape,
        skinColor: appearance.skinColor,
        hairColor: appearance.hairColor,
        outfitColor: appearance.outfitColor,
      });
      const baseX = defaultX + index * (definition.characters.length > 1 ? 1.8 : 0);
      human.root.position.set(baseX, 0, 0);
      const ageScale = { child: 0.78, teen: 0.9, adult: 1, 'older-adult': 0.97 }[appearance.ageGroup] || 1;
      const scale = appearance.heightScale || ageScale;
      const bodyWidth = { slender: 0.88, average: 1, athletic: 1.08, stocky: 1.18 }[appearance.bodyType] || 1;
      const genderWidth = appearance.gender === 'female' ? 0.96 : appearance.gender === 'male' ? 1.03 : 1;
      human.root.scale.set(scale * bodyWidth * genderWidth, scale, scale * bodyWidth);
      scene.add(human.root);
      characterRoots.set(id, { human, base: [baseX, 0, 0] });
    });
    const propRoots = new Map();
    definition.props.forEach((id, index) => {
      const asset = assetsById.get(id);
      const requestedProp = asset?.asset || id;
      const propResolution = (globalThis.ZACH_3D_ENGINE_V2 === true || new URLSearchParams(location.search).get('v2') === '1') ? resolveZachV2Asset(requestedProp, { recipe: asset?.recipe || null }) : null;
      if (propResolution?.status === 'unresolved') substitutions.push({ sceneId: definition.id, assetId: id, requestedAsset: requestedProp, resolvedAsset: null, reason: propResolution.reason || 'unregistered-prop', type: 'prop' });
      const prop = buildProp(requestedProp, asset?.recipe || null);
      if (globalThis.ZACH_3D_ENGINE_V2 === true || new URLSearchParams(location.search).get('v2') === '1') {
        const metadata = asset?.asset ? resolveZachV2Asset(asset.asset, { recipe: asset?.recipe || null }) : null;
        if (metadata?.status === 'resolved') prop.userData.zachAsset = metadata.asset;
        else if (metadata?.status === 'recipe') prop.userData.zachAsset = { id, licence: metadata.recipe.licence, source: metadata.recipe.source };
      }
      const pos = Array.isArray(asset?.position) ? asset.position : [(index - (definition.props.length - 1) / 2) * 1.8, 0, -0.7];
      prop.position.set(pos[0], pos[1], pos[2]);
      scene.add(prop);
      propRoots.set(id, { object: prop, base: [...pos] });
    });
    const effectObjects = [];
    definition.effects.forEach((effect, effectIndex) => {
      const target = effect.targetId ? propRoots.get(effect.targetId)?.object : null;
      const host = target || scene;
      const position = effect.position || [0, 1.1, 0];
      if (effect.type === 'sparks') {
        const burst = sparks(48, { speed: 2.2, spread: 1.15, gravity: -5.5, life: Math.max(0.25, effect.end - effect.start), size: 0.025, seed: Math.round(effect.start * 1000) + effectIndex, dir: new THREE.Vector3(0, 1, 0) });
        burst.position.set(...position); host.add(burst);
        effectObjects.push({ type: 'sparks', object: burst, start: effect.start, end: effect.end });
      } else if (effect.type === 'glow') {
        const glow = glowSprite(effect.color || 0xff8a40, 0.45);
        glow.position.set(...position); host.add(glow);
        effectObjects.push({ type: 'glow', object: glow, start: effect.start, end: effect.end });
      } else if (effect.type === 'impact-ripple' && target) {
        let mesh = null;
        target.traverse(child => { if (!mesh && child.isMesh) mesh = child; });
        if (mesh) {
          const ripple = rippleOverlay(mesh);
          effectObjects.push({ type: 'impact-ripple', object: ripple, start: effect.start, end: effect.end });
        }
      }
    });
    const camera = sceneCamera(definition.camera, width, height);
    const actions = definition.actions;
    for (const caption of definition.captions) captions.push([caption.start, caption.text, caption.end]);
    if (definition.transition === 'fade' && sceneIndex > 0) fades.push([definition.start - 0.18, definition.start, definition.start + 0.03, definition.start + 0.2]);
    return {
      start: definition.start,
      end: definition.end,
      build: () => ({
        scene, camera,
        update(localTime, globalTime) {
          for (const [id, entry] of characterRoots) {
            const state = evaluateZachCharacterState(actions, id, globalTime);
            entry.human.root.position.set(entry.base[0] + state.position[0], entry.base[1] + (state.position[1] || 0), entry.base[2] + state.position[2]);
            const directedAction = actions.filter(action => action.characterId === id && action.targetId && characterRoots.has(action.targetId) && globalTime >= action.start && globalTime <= action.end).sort((a, b) => a.start - b.start).at(-1);
            const targetCharacter = directedAction ? characterRoots.get(directedAction.targetId) : null;
            entry.human.root.rotation.y = targetCharacter ? (targetCharacter.base[0] >= entry.base[0] ? Math.PI / 2 : -Math.PI / 2) : state.rotationY;
            entry.human.setPose(state.pose);
            entry.human.setMouth(state.mouth);
            entry.human.setExpression(state.expression);
          }
          for (const [id, entry] of propRoots) {
            entry.object.position.set(...entry.base);
            const interaction = actions.filter(action => action.targetId === id && globalTime >= action.start).sort((a, b) => a.start - b.start).at(-1);
            if (interaction) {
              const progress = Math.max(0, Math.min(1, (globalTime - interaction.start) / (interaction.end - interaction.start)));
              if (interaction.type === 'lift') entry.object.position.y += progress * 0.75;
              if (interaction.type === 'pickup' || interaction.type === 'hold') {
                const actor = characterRoots.get(interaction.characterId);
                if (actor) {
                  const actorState = evaluateZachCharacterState(actions, interaction.characterId, globalTime);
                  const hand = [actor.base[0] + actorState.position[0] + 0.48, actor.base[1] + 1.05 + (actorState.position[1] || 0), actor.base[2] + 0.18];
                  const amount = interaction.type === 'hold' ? 1 : progress;
                  entry.object.position.set(entry.base[0] + (hand[0] - entry.base[0]) * amount, entry.base[1] + (hand[1] - entry.base[1]) * amount, entry.base[2] + (hand[2] - entry.base[2]) * amount);
                }
              }
              if (interaction.type === 'throw') {
                const actor = characterRoots.get(interaction.characterId);
                if (actor) {
                  const actorState = evaluateZachCharacterState(actions, interaction.characterId, interaction.start);
                  entry.object.position.set(actor.base[0] + actorState.position[0] + 0.48 + progress * 3.2, actor.base[1] + 1.05 + Math.sin(progress * Math.PI) * 0.8, actor.base[2] + 0.18);
                } else { entry.object.position.x += progress * 3.2; }
              }
              if (interaction.type === 'push') entry.object.position.x += progress * 1.1;
              if (interaction.type === 'pull') entry.object.position.x -= progress * 0.8;
            }
          }
          for (const [id, entry] of characterRoots) {
            const interaction = actions.filter(action => action.characterId === id && action.targetId && globalTime >= action.start && globalTime <= action.end && ['point', 'pickup', 'hold', 'lift', 'push', 'pull', 'throw'].includes(action.type)).sort((a, b) => a.start - b.start).at(-1);
            if (!interaction) continue;
            const targetProp = propRoots.get(interaction.targetId);
            const targetCharacter = characterRoots.get(interaction.targetId);
            let target = null;
            if (targetProp) target = targetProp.object.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.65, 0));
            else if (targetCharacter) target = targetCharacter.human.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.15, 0));
            if (!target) continue;
            const rootPosition = entry.human.root.getWorldPosition(new THREE.Vector3());
            const hint = new THREE.Vector3(0, 0, 1);
            if (interaction.type === 'point' || interaction.type === 'throw') {
              ikArm(entry.human, 'r', target, rootPosition.clone().add(new THREE.Vector3(0.2, 0.2, 1)), hint);
            } else {
              ikArm(entry.human, 'l', target, rootPosition.clone().add(new THREE.Vector3(-0.55, 0.1, 1)), hint);
              ikArm(entry.human, 'r', target, rootPosition.clone().add(new THREE.Vector3(0.55, 0.1, 1)), hint);
            }
          }
          for (const effect of effectObjects) {
            const elapsed = globalTime - effect.start;
            const active = elapsed >= 0 && globalTime <= effect.end;
            if (effect.type === 'sparks') {
              effect.object.visible = active;
              effect.object.update(elapsed);
            } else if (effect.type === 'glow') {
              effect.object.material.opacity = active ? Math.max(0, 1 - elapsed / Math.max(0.01, effect.end - effect.start)) : 0;
            } else if (effect.type === 'impact-ripple') {
              const uniforms = effect.object.material.uniforms;
              const progress = Math.max(0, Math.min(1, elapsed / Math.max(0.01, effect.end - effect.start)));
              uniforms.uRadius.value = active ? 0.02 + progress * 0.22 : 0;
              uniforms.uAmp.value = active ? Math.sin(progress * Math.PI) : 0;
              uniforms.uTime.value = Math.max(0, elapsed);
              uniforms.uCenter.value.set(0, 0, 0);
            }
          }
          const p = definition.camera.position, target = definition.camera.lookAt;
          const u = Math.max(0, Math.min(1, localTime / Math.max(0.001, definition.end - definition.start)));
          const drift = definition.camera.movement;
          let zoom = 0;
          if (drift === 'push-in') zoom = u * 0.8;
          else if (drift === 'pull-back') zoom = -u * 0.8;
          else if (drift === 'orbit') {
            camera.position.x = p[0] + Math.sin(u * Math.PI * 0.75) * 0.9;
            camera.position.z = p[2] + Math.cos(u * Math.PI * 0.75) * 0.6;
          } else if (drift === 'pan-left') camera.position.x = p[0] - u * 1.2;
          else if (drift === 'pan-right') camera.position.x = p[0] + u * 1.2;
          else if (drift === 'handheld') {
            camera.position.x = p[0] + Math.sin(globalTime * 2.1) * 0.025;
            camera.position.y = p[1] + Math.sin(globalTime * 1.7) * 0.018;
          }
          if (zoom) camera.position.z = p[2] - zoom;
          const transitionProgress = Math.max(0, Math.min(1, localTime / 0.28));
          if (definition.transition === 'whip') {
            camera.position.x = p[0] + (1 - transitionProgress) * 1.25;
            camera.position.y = p[1] + Math.sin(transitionProgress * Math.PI) * 0.12;
          } else if (definition.transition === 'impact' && localTime < 0.28) {
            const shake = 1 - transitionProgress;
            camera.position.x = p[0] + Math.sin(globalTime * 55) * 0.055 * shake;
            camera.position.y = p[1] + Math.cos(globalTime * 47) * 0.035 * shake;
          } else if (definition.transition === 'match') {
            camera.position.z = p[2] - Math.sin(transitionProgress * Math.PI / 2) * 0.22;
          }
          camera.lookAt(target[0], target[1], target[2]);
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
          return { dof: { focus: 4, aperture: 0.0015, maxblur: 0.006 }, bloom: 0.32 };
        },
      }),
    };
  });
  captions.sort((a, b) => a[0] - b[0]);
  return { shots, captions, fades, substitutions, duration: plan.durationSeconds };
}
