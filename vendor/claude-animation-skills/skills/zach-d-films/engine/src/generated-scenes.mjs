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
    /(human[- ]?heart|^heart)/, /(human[- ]?brain|^brain)/, /(lungs?)/, /(dna|helix)/, /(cell)/, /(atom)/,
    /(moon|planet)/, /(\bkey\b|keys)/, /(clock|watch)/, /(calendar|planner|schedule)/,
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
  // Mirrors the ENVIRONMENT_FAMILIES vocabulary so v1 plans using any family
  // name resolve to that family's build instead of a silent outdoor fallback.
  const known = /(city|street|urban|home|house|interior|office|workplace|classroom|school|lecture|exam|hospital|clinic|medical|laboratory|lab|research|chemistry|restaurant|cafe|cafeteria|bistro|diner|library|archive|gym|fitness|sport|stadium|arena|factory|industrial|warehouse|manufactur|workshop|farm|field|countryside|barn|park|garden|playground|meadow|nature|forest|woods|jungle|beach|shore|coast|island|desert|museum|gallery|temple|palace|ancient|monument|histor|stage|presentation|void|space|orbit|planet|cosmos|nebula|galaxy|underwater|ocean|sea|reef|seabed|outdoor|mountain|volcano|bedroom|kitchen|dining)/;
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
  } else if (/(human[- ]?heart|^heart\b|heart_?(icon|3d|model))/.test(name)) {
    // Anatomical heart: two chambers, vessels, anatomical red-blue coloring.
    const muscle = mat(0xb03a3a, 0.55, 0.05);
    const vein = mat(0x5a4ac4, 0.5, 0.1);
    const leftVentricle = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 18), muscle);
    leftVentricle.position.set(-0.08, 0.55, 0); leftVentricle.scale.set(1, 1.15, 0.85); g.add(leftVentricle);
    const rightVentricle = new THREE.Mesh(new THREE.SphereGeometry(0.19, 24, 18), mat(0x8f3648, 0.55, 0.05));
    rightVentricle.position.set(0.15, 0.52, 0.02); rightVentricle.scale.set(1, 1.05, 0.85); g.add(rightVentricle);
    const atrium = new THREE.Mesh(new THREE.SphereGeometry(0.14, 20, 14), mat(0xc45a5a, 0.5, 0.05));
    atrium.position.set(0.02, 0.82, -0.02); g.add(atrium);
    const aorta = addCylinder(g, 0.05, 0.065, 0.42, mat(0xb04a4a, 0.45, 0.15), [-0.05, 1.05, 0], [0.25, 0, -0.35]);
    addCylinder(g, 0.04, 0.04, 0.3, vein, [0.2, 0.85, -0.1], [0.5, 0, 0.4]);
    const pulse = glowSprite(0xe86a6a, 0.5); pulse.position.set(0, 0.75, 0.22); g.add(pulse);
    g.userData.pulseSprite = pulse;
  } else if (/(human[- ]?brain|^brain\b|brain_?model)/.test(name)) {
    const tissue = mat(0xd88a9a, 0.6, 0.03);
    const leftH = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 2), tissue);
    leftH.position.set(-0.11, 0.62, 0); leftH.scale.set(0.8, 1, 1.05); g.add(leftH);
    const rightH = leftH.clone(); rightH.position.x = 0.11; g.add(rightH);
    const cerebellum = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), mat(0xc47a8a, 0.6));
    cerebellum.position.set(0, 0.42, -0.12); cerebellum.scale.set(1.3, 0.7, 0.9); g.add(cerebellum);
    const stem = addCylinder(g, 0.035, 0.045, 0.18, mat(0xb8988a, 0.65), [0, 0.32, -0.06]);
    stem.castShadow = true;
    for (let i = 0; i < 5; i++) {
      const fold = new THREE.Mesh(new THREE.TorusGeometry(0.16 - i * 0.02, 0.012, 8, 24, Math.PI), tissue);
      fold.position.set(0, 0.52 + i * 0.05, 0.08); fold.rotation.set(Math.PI / 2, 0, i * 0.7); g.add(fold);
    }
  } else if (/(^lungs?\b|lungs?_?model)/.test(name)) {
    const lungTissue = mat(0xd49a9a, 0.6, 0.03);
    const airway = mat(0xe8e2dc, 0.55);
    addCylinder(g, 0.045, 0.055, 0.3, airway, [0, 0.95, 0]);
    const branch = (x, z) => addCylinder(g, 0.032, 0.038, 0.22, airway, [x, 0.8, z], [0, 0, x > 0 ? -0.5 : 0.5]);
    branch(-0.09, 0.03); branch(0.09, 0.03);
    const lobe = (x, s) => {
      const lobeMesh = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 16), lungTissue);
      lobeMesh.position.set(x, 0.62, 0.02); lobeMesh.scale.set(0.85, 1.25, 0.8); g.add(lobeMesh);
    };
    lobe(-0.17); lobe(0.17);
    const bronchiole = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 12), mat(0xd8b0a8, 0.5));
    bronchiole.position.set(-0.16, 0.45, 0.02); bronchiole.rotation.x = Math.PI; g.add(bronchiole);
    const bronchiole2 = bronchiole.clone(); bronchiole2.position.x = 0.16; g.add(bronchiole2);
  } else if (/(dna|double[- ]?helix|genome)/.test(name)) {
    const strandA = mat(0x4a8fd8, 0.4, 0.2), strandB = mat(0xe0a04a, 0.4, 0.2);
    const rung = mat(0x9aa8b8, 0.5, 0.1);
    for (let i = 0; i < 22; i++) {
      const y = 0.12 + i * 0.055;
      const angle = i * 0.58;
      const nucleotideA = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 8), strandA);
      nucleotideA.position.set(Math.cos(angle) * 0.13, y, Math.sin(angle) * 0.13); g.add(nucleotideA);
      const nucleotideB = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 8), strandB);
      nucleotideB.position.set(Math.cos(angle + Math.PI) * 0.13, y, Math.sin(angle + Math.PI) * 0.13); g.add(nucleotideB);
      if (i % 2 === 0) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.26, 8), rung);
        bar.position.set(Math.cos(angle) * 0.065, y, Math.sin(angle) * 0.065);
        bar.rotation.set(0, -angle, Math.PI / 2); g.add(bar);
      }
    }
    g.scale.set(1.6, 1.6, 1.6);
  } else if (/(^cell\b|cell_?model|biological cell)/.test(name)) {
    const membrane = new THREE.Mesh(new THREE.SphereGeometry(0.42, 32, 24), mat(0x8ad4b0, 0.25, 0.1));
    membrane.material.transparent = true; membrane.material.opacity = 0.55;
    membrane.position.y = 0.5; g.add(membrane);
    const nucleus = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), mat(0x6a4ac4, 0.4, 0.1));
    nucleus.position.set(-0.05, 0.52, 0.05); g.add(nucleus);
    for (let i = 0; i < 7; i++) {
      const organell = new THREE.Mesh(new THREE.SphereGeometry(0.035 + (i % 3) * 0.012, 12, 8), mat([0xe0a04a, 0xd85a7a, 0x4ac4c4][i % 3], 0.4));
      const a = i * 0.9;
      organell.position.set(Math.cos(a) * 0.26, 0.5 + Math.sin(i * 1.7) * 0.16, Math.sin(a) * 0.26); g.add(organell);
    }
  } else if (/(moon|planet|luna)/.test(name) && !/monday/.test(name)) {
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.55, 32, 24), mat(0xc9c4ba, 0.95));
    body.position.y = 0.62; body.castShadow = true; g.add(body);
    const craters = [[-0.18, 0.75, 0.38, 0.09], [0.2, 0.8, 0.3, 0.07], [0.05, 0.5, 0.5, 0.06], [-0.3, 0.55, 0.42, 0.05]];
    for (const [x, y, z, r] of craters) {
      const crater = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), mat(0xb0aba0, 0.98));
      crater.position.set(x, y, z); g.add(crater);
    }
  } else if (/(key\b|keys)/.test(name)) {
    addCylinder(g, 0.02, 0.02, 0.34, steel, [0, 0.5, 0], [0, 0, Math.PI / 2]);
    const head = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.024, 10, 24), steel);
    head.position.set(-0.22, 0.5, 0); g.add(head);
    for (const x of [0.08, 0.14]) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.07, 0.02), steel);
      tooth.position.set(x, 0.455, 0); g.add(tooth);
    }
  } else if (/(clock|watch|timepiece)/.test(name)) {
    addCylinder(g, 0.4, 0.4, 0.08, mat(0xf3f0e8, 0.4), [0, 0.9, 0], [Math.PI / 2, 0, 0]);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.03, 10, 40), steel);
    rim.position.set(0, 0.9, 0.05); g.add(rim);
    addCylinder(g, 0.02, 0.02, 0.45, mat(0x30343a, 0.5), [0, 0.92, 0], [Math.PI / 2, 0, 0]);
    const minuteHand = addCylinder(g, 0.014, 0.014, 0.34, mat(0x30343a, 0.5), [0.09, 0.9, 0.09], [Math.PI / 2, 0, 0.9]);
    const hourHand = addCylinder(g, 0.017, 0.017, 0.24, mat(0xd85454, 0.5), [-0.06, 0.9, -0.03], [Math.PI / 2, 0, -0.5]);
    addCylinder(g, 0.06, 0.07, 0.6, wood, [0, 0.3, 0]);
  } else if (/(calendar|planner|schedule)/.test(name)) {
    g.add(box(0.78, 0.55, 0.05, mat(0xf6f3ec, 0.6), [0, 0.85, 0]));
    g.add(box(0.78, 0.14, 0.052, mat(0x3e6e8f, 0.5), [0, 1.06, 0.001]));
    for (let row = 0; row < 4; row++) for (let col = 0; col < 6; col++) {
      const marked = (row * 6 + col) % 7 === 3;
      g.add(box(0.09, 0.07, 0.01, mat(marked ? 0xd8b64a : 0xdcd8ce, 0.6), [-0.28 + col * 0.115, 0.92 - row * 0.11, 0.03]));
    }
    for (const x of [-0.28, 0.28]) addCylinder(g, 0.016, 0.016, 0.16, steel, [x, 1.18, 0], [Math.PI / 2, 0, 0.3]);
    const spiral = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 8, 20), steel);
    spiral.position.set(0, 1.18, 0.1); g.add(spiral);
  } else if (/(^atom\b|atom_?model)/.test(name)) {
    const nucleusA = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), mat(0xd85a5a, 0.4, 0.3));
    nucleusA.position.y = 0.6; g.add(nucleusA);
    const nucleusB = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), mat(0x5a7ad8, 0.4, 0.3));
    nucleusB.position.set(0.06, 0.66, 0.02); g.add(nucleusB);
    for (const tilt of [0.5, -0.5, 1.57]) {
      const orbit = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.006, 8, 40), mat(0x9ad4e8, 0.3, 0.4));
      orbit.position.y = 0.6; orbit.rotation.set(tilt, tilt * 0.7, 0); g.add(orbit);
      const electron = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), mat(0x4a8fd8, 0.35));
      electron.position.set(0.3, 0.6, 0); g.add(electron);
      g.userData['electron' + Math.round(tilt * 100)] = electron;
    }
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
    // Unknown keys resolve to a clean neutral display prop. Substitutions are
    // reported through asset-substitutions.json for the admin review panel —
    // rendering the raw key as on-screen text would look like debug garbage.
    g.add(box(0.62, 0.62, 0.62, mat(0x9aa8b8), [0, 0.38, 0]));
    g.add(box(0.68, 0.1, 0.68, mat(0x7f8ea0), [0, 0.72, 0]));
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 12), mat(0xc4ced8, 0.4, 0.3));
    cap.position.y = 0.86; g.add(cap);
  }
  return g;
}

// ---------------------------------------------------------------------------
// Environment library. Each named family builds a distinct, recognizable set
// dressing so different scenes read as genuinely different places. All
// geometry is original procedural SBA work (boxes/cylinders/spheres) — no
// downloaded media.
// ---------------------------------------------------------------------------
const hashString = value => { let h = 2166136261; for (let i = 0; i < value.length; i++) { h ^= value.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const makeRng = seed => { let s = seed >>> 0 || 7; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };

function addFloor(scene, color, roughness = 0.88, size = 70) {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(color, roughness));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.04; floor.receiveShadow = true; scene.add(floor);
  return floor;
}
function addRoomShell(scene, wallColor = 0xdfe4ea, accent = 0x7ca7c4, wallHeight = 4.4, depth = 7) {
  const M = mat(wallColor, 0.9);
  scene.add(box(20, wallHeight * 2, 0.25, M, [0, wallHeight, -depth]));
  scene.add(box(0.12, wallHeight * 2, 18, M, [-9.8, wallHeight, 0]));
  scene.add(box(0.12, wallHeight * 2, 18, M, [9.8, wallHeight, 0]));
  scene.add(box(20, 0.3, 18, mat(0xcfd6dd, 0.95), [0, wallHeight * 2 + 0.1, 0]));
  for (const x of [-6.5, 0, 6.5]) {
    scene.add(box(2.2, 1.5, 0.06, mat(0x9fc4dd, 0.25, 0.1), [x, 3.2, -depth + 0.16]));
    scene.add(box(2.35, 0.1, 0.1, mat(0xeef2f5), [x, 4, -depth + 0.2]));
  }
  scene.add(box(1.15, 2.3, 0.08, mat(0xa8b2bb, 0.85), [8.9, 1.15, -depth + 0.2]));
}
function addDeskSet(scene, { count = 4, z = -3.4, spacing = 2.0, chair = true, monitor = false, rng = null }) {
  const wood = mat(0x9a6b42, 0.8);
  const metal = mat(COLORS.metal, 0.5, 0.4);
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * spacing;
    scene.add(box(1.15, 0.08, 0.7, wood, [x, 0.78, z]));
    for (const dx of [-0.48, 0.48]) for (const dz of [-0.26, 0.26]) scene.add(box(0.07, 0.78, 0.07, metal, [x + dx, 0.39, z + dz]));
    if (chair) {
      scene.add(box(0.5, 0.07, 0.5, wood, [x, 0.46, z + 0.62]));
      scene.add(box(0.5, 0.55, 0.07, wood, [x, 0.76, z + 0.86]));
      for (const dx of [-0.2, 0.2]) for (const dz of [-0.2, 0.2]) scene.add(box(0.06, 0.46, 0.06, metal, [x + dx, 0.23, z + 0.62 + dz]));
    }
    if (monitor) {
      scene.add(box(0.62, 0.4, 0.04, mat(0x1c2128, 0.5), [x, 1.05, z - 0.12]));
      scene.add(box(0.56, 0.34, 0.012, mat(0x9adef0, 0.2, 0.1), [x, 1.05, z - 0.09]));
      scene.add(box(0.06, 0.16, 0.06, metal, [x, 0.85, z - 0.12]));
    } else if (rng && rng() > 0.5) {
      scene.add(box(0.4, 0.06, 0.3, mat([0xc46a4a, 0x4a7ac4, 0xd8b64a][Math.floor(rng() * 3)], 0.8), [x + 0.2, 0.85, z - 0.1]));
    }
  }
}
function addBookshelfRow(scene, x, z, height = 2.6) {
  const frame = mat(0x7a4f2e, 0.85);
  scene.add(box(0.5, height, 4.2, frame, [x, height / 2, z]));
  for (let s = 0; s < 4; s++) {
    scene.add(box(0.54, 0.05, 4.1, mat(0x5c3d22, 0.85), [x, 0.5 + s * (height - 0.8) / 3, z]));
    let cursor = -1.9;
    while (cursor < 1.9) {
      const w = 0.12 + (s * 7 + cursor * 3) % 0.1;
      const color = [0xb04343, 0x3e6e8f, 0x53a06a, 0xb08a3e, 0x7a4e8f][(Math.floor(Math.abs(cursor * 31 + s * 13))) % 5];
      scene.add(box(0.32, 0.42, w, mat(color, 0.85), [x + 0.02, 0.75 + s * (height - 0.8) / 3, z - 1.95 + cursor + w / 2]));
      cursor += w + 0.04;
    }
  }
}
function addTreeProp(scene, x, z, scale = 1, rng = null, pine = false) {
  const trunk = addCylinder(scene, 0.14 * scale, 0.2 * scale, 1.5 * scale, mat(0x6b4a2f, 0.9), [x, 0.75 * scale, z]);
  trunk.castShadow = true;
  if (pine) {
    for (let i = 0; i < 3; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry((1.15 - i * 0.28) * scale, 1.05 * scale, 8), mat(0x2f6b46, 0.9));
      cone.position.set(x, (1.5 + i * 0.7) * scale, z); cone.castShadow = true; scene.add(cone);
    }
  } else {
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85 * scale, 1), mat(rng && rng() > 0.5 ? 0x4a8f5c : 0x3d8050, 0.9));
    crown.position.set(x, 2.05 * scale, z); crown.scale.y = 1.15; crown.castShadow = true; scene.add(crown);
    const crown2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55 * scale, 1), mat(0x57a068, 0.9));
    crown2.position.set(x + 0.5 * scale, 1.75 * scale, z + 0.2 * scale); crown2.castShadow = true; scene.add(crown2);
  }
}
function addBuildingRow(scene, rng, { zBase = -10, spacing = 8 }) {
  const palettes = [0xb5c3d1, 0xc8b6a4, 0x9daab8, 0xc9a68f, 0xa8b8c8];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const w = 3 + rng() * 2.5, h = 4 + rng() * 7, d = 3 + rng() * 2;
      const b = box(w, h, d, mat(palettes[Math.floor(rng() * palettes.length)], 0.85), [side * (6.5 + rng() * 2.5), h / 2, zBase - i * spacing]);
      scene.add(b);
      for (let wy = 0.7; wy < h - 0.5; wy += 0.75) for (let wx = -w / 2 + 0.4; wx < w / 2 - 0.3; wx += 0.75) {
        if (rng() > 0.32) {
          const lit = rng() > 0.72;
          scene.add(box(0.42, 0.5, 0.03, mat(lit ? 0xffe9a8 : 0x8fb8d8, 0.25, 0.15), [b.position.x + wx, wy, b.position.z + d / 2 + 0.02]));
        }
      }
    }
  }
}
function addLampPost(scene, x, z) {
  addCylinder(scene, 0.05, 0.07, 3.4, mat(COLORS.metal, 0.5, 0.5), [x, 1.7, z]);
  scene.add(box(0.34, 0.1, 0.2, mat(0xffe9a8, 0.3, 0.2), [x, 3.42, z + 0.06]));
  const glow = glowSprite(0xffd98a, 0.55); glow.position.set(x, 3.45, z + 0.1); scene.add(glow);
}

const ENVIRONMENT_FAMILIES = [
  ['classroom', /(classroom|school|lecture|exam)/i, (scene, rng) => {
    addFloor(scene, 0xc9b9a2, 0.85);
    addRoomShell(scene, 0xe8e2d4, 0x7ca7c4);
    scene.add(box(4.6, 1.3, 0.08, mat(0x2c4a3e, 0.9), [0, 2.1, -6.85]));
    for (let i = 0; i < 5; i++) scene.add(box(0.14, 0.14, 0.6, mat(0xf3efe4, 0.9), [i % 2 ? -0.9 + i * 0.7 : -1.2 + i * 0.9, 2.05, -6.8]));
    scene.add(box(2.2, 0.9, 0.5, mat(0x9a6b42, 0.8), [3.4, 0.75, -6.3]));
    addDeskSet(scene, { count: 4, z: -3.2, spacing: 2.1, rng });
    addDeskSet(scene, { count: 4, z: -0.6, spacing: 2.1, rng });
    scene.add(box(0.9, 1.9, 0.06, mat(0x86a4b8, 0.3, 0.2), [-8.9, 1, -5.4]));
  }],
  ['laboratory', /(laboratory|lab|science lab|research|chemistry)/i, (scene, rng) => {
    addFloor(scene, 0xd5d7d7, 0.4);
    addRoomShell(scene, 0xe4e8ec, 0x9fc4dd);
    scene.add(box(5.6, 0.9, 0.7, mat(0x50606e, 0.5, 0.3), [0, 0.45, -6.2]));
    for (let i = 0; i < 5; i++) {
      const x = -2 + i;
      addCylinder(scene, 0.09, 0.12, 0.34, mat(COLORS.glass, 0.15, 0.1), [x, 1.05, -6.2 + (rng() - 0.5) * 0.2]);
      if (rng() > 0.5) addCylinder(scene, 0.05, 0.05, 0.5, mat([0x54d8a0, 0xd85454, 0x54a0d8][i % 3], 0.3), [x, 1.3, -6.2]);
    }
    addDeskSet(scene, { count: 3, z: -2.6, spacing: 2.2, chair: true, monitor: false, rng });
    scene.add(box(1.8, 2.2, 0.4, mat(0x7c8894, 0.5, 0.3), [8.2, 1.1, -6.4]));
    for (let i = 0; i < 6; i++) addCylinder(scene, 0.06, 0.06, 0.3, mat(COLORS.glass, 0.15), [7.6 + (i % 3) * 0.55, 0.35 + Math.floor(i / 3) * 0.7, -6.15]);
  }],
  ['hospital', /(hospital|clinic|medical|ward|emergency)/i, (scene, rng) => {
    addFloor(scene, 0xdfe5e8, 0.35);
    addRoomShell(scene, 0xeaf0f2, 0x9fc4dd);
    for (const x of [-3.4, 3.4]) {
      scene.add(box(1.3, 0.5, 2.4, mat(0xf2f5f7, 0.7), [x, 0.3, -4.8]));
      scene.add(box(1.35, 0.16, 2.5, mat(0x5b8fb3, 0.6), [x, 0.62, -4.8]));
      scene.add(box(1.2, 0.12, 0.5, mat(0xf2f5f7, 0.7), [x, 0.9, -5.85]));
      addCylinder(scene, 0.02, 0.02, 1.6, mat(COLORS.metal, 0.4, 0.5), [x + 0.75, 0.8, -4.2]);
      scene.add(box(0.36, 0.3, 0.3, mat(0x2c3540, 0.4), [x + 0.75, 1.75, -4.2]));
      scene.add(box(0.3, 0.22, 0.02, mat(0x54d88a, 0.2), [x + 0.75, 1.78, -4.03]));
    }
    scene.add(box(2.4, 1.0, 0.6, mat(0x9fb3c4, 0.6), [0, 0.5, -6.4]));
    scene.add(box(0.9, 0.7, 0.04, mat(0xf6e6c8, 0.5), [0, 1.3, -6.55]));
  }],
  ['office', /(office|workplace|workspace|company|startup)/i, (scene, rng) => {
    addFloor(scene, 0x8d98a5, 0.9);
    addRoomShell(scene, 0xdfe4ea, 0x7ca7c4);
    addDeskSet(scene, { count: 3, z: -3.4, spacing: 2.3, monitor: true, rng });
    addDeskSet(scene, { count: 2, z: 0.4, spacing: 2.6, monitor: true, rng });
    scene.add(box(2.6, 1.4, 0.08, mat(0xf4f4f4, 0.4), [-4.5, 2.1, -6.8]));
    for (let i = 0; i < 4; i++) scene.add(box(0.5, 0.05, 0.02, mat(0x3a78b0, 0.5), [-5.4 + (i % 2) * 1.2, 2.2 + Math.floor(i / 2) * 0.45, -6.74]));
    addCylinder(scene, 0.28, 0.32, 0.5, mat(0x8a5a35, 0.85), [7.6, 0.25, -3.2]);
    for (let i = 0; i < 5; i++) {
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.8, 6), mat(0x4e9e63, 0.85));
      leaf.position.set(7.6 + (rng() - 0.5) * 0.3, 0.75 + i * 0.22, -3.2 + (rng() - 0.5) * 0.3);
      leaf.rotation.set((rng() - 0.5) * 0.6, 0, (rng() - 0.5) * 0.6); leaf.castShadow = true; scene.add(leaf);
    }
  }],
  ['home', /(home|house|bedroom|living|apartment|kitchen|dining)/i, (scene, rng) => {
    addFloor(scene, 0x9a7a58, 0.85);
    addRoomShell(scene, 0xf0e8da, 0xc9a06a, 4.0, 7);
    scene.add(box(1.5, 0.35, 2.2, mat(0x8a5a35, 0.8), [-5.8, 0.2, -4.4]));
    scene.add(box(1.55, 0.22, 2.25, mat(0xe9edf2, 0.85), [-5.8, 0.48, -4.4]));
    scene.add(box(1.3, 0.25, 0.4, mat(0xd8c8a8, 0.85), [-5.8, 0.68, -5.35]));
    scene.add(box(0.6, 0.55, 0.45, mat(0x8a6a4a, 0.8), [-4.4, 0.28, -3.2]));
    const lampGlow = glowSprite(0xffd98a, 0.5); lampGlow.position.set(-4.4, 0.85, -3.2); scene.add(lampGlow);
    scene.add(box(2.2, 0.75, 0.7, mat(0x9a6b42, 0.8), [4.6, 0.4, -5.8]));
    for (const dx of [-0.9, 0.9]) scene.add(box(0.35, 1.05, 0.06, mat(0x7d5a3d, 0.85), [4.6 + dx, 0.9, -6.12]));
    scene.add(box(0.9, 0.5, 0.9, mat(0x526579, 0.9), [0.4, 0.25, -4.6]));
    scene.add(box(0.85, 0.45, 0.85, mat(0x74899b, 0.9), [0.4, 0.7, -4.6]));
  }],
  ['restaurant', /(restaurant|cafe|cafeteria|bistro|diner|dining hall)/i, (scene, rng) => {
    addFloor(scene, 0x7a5c44, 0.75);
    addRoomShell(scene, 0xd8c8b4, 0xb87a5a, 4.2, 7);
    for (let i = 0; i < 3; i++) {
      const x = -4 + i * 4;
      addCylinder(scene, 0.9, 0.9, 0.09, mat(0xf3eee4, 0.6), [x, 0.82, -3.6]);
      addCylinder(scene, 0.09, 0.13, 0.8, mat(COLORS.metal, 0.4, 0.5), [x, 0.4, -3.6]);
      addCylinder(scene, 0.6, 0.6, 0.05, mat(0xf3eee4, 0.6), [x, 0.83, -3.58]);
      for (const side of [-1, 1]) {
        scene.add(box(0.44, 0.06, 0.44, mat(0x8a5a35, 0.8), [x + side * 1.35, 0.5, -3.6]));
        scene.add(box(0.44, 0.5, 0.06, mat(0x8a5a35, 0.8), [x + side * 1.35, 0.78, -3.6 - 0.22]));
      }
    }
    scene.add(box(5.2, 1.05, 0.8, mat(0x6e4a32, 0.7), [0, 0.55, -6.3]));
    for (let i = 0; i < 4; i++) addCylinder(scene, 0.16, 0.18, 0.4, mat(COLORS.glass, 0.15, 0.1), [-1.8 + i * 1.2, 1.28, -6.3]);
    for (const x of [-3.5, 0, 3.5]) { const glow = glowSprite(0xffc98a, 0.7); glow.position.set(x, 3.6, -3.6); scene.add(glow); }
  }],
  ['library', /(library|book|archive|study hall)/i, (scene, rng) => {
    addFloor(scene, 0x8a6a4a, 0.85);
    addRoomShell(scene, 0xe4d8c4, 0xb87a5a, 4.6, 7);
    for (const x of [-8.2, -4.4, 4.4, 8.2]) addBookshelfRow(scene, x, -3.8, 3.2);
    addBookshelfRow(scene, -8.2, 1.4, 3.2);
    addDeskSet(scene, { count: 2, z: -1.4, spacing: 2.4, rng });
    for (const x of [-1.8, 1.8]) { const glow = glowSprite(0xffd98a, 0.55); glow.position.set(x, 2.3, -1.4); scene.add(glow); }
  }],
  ['gym', /(gym|fitness|sport|stadium|arena|workout|training)/i, (scene, rng) => {
    addFloor(scene, 0xb56a4a, 0.85);
    addRoomShell(scene, 0xd4d8dc, 0x8a94a0, 5.4, 9);
    scene.add(box(3.4, 0.08, 1.8, mat(0x3e6e8f, 0.7), [-4.4, 0.06, -4.4]));
    scene.add(box(3.4, 0.08, 1.8, mat(0x53a06a, 0.7), [-4.4, 0.13, -4.4]));
    scene.add(box(1.8, 0.5, 0.9, mat(0x30343a, 0.8), [3.4, 0.3, -5]));
    addCylinder(scene, 0.045, 0.045, 1.9, mat(COLORS.metal, 0.45, 0.5), [3.4, 1.15, -5], [0, 0, Math.PI / 2]);
    for (const x of [-0.72, -0.48, 0.48, 0.72]) addCylinder(scene, 0.22, 0.22, 0.09, mat(0x2c3138, 0.6), [3.4 + x, 1.15, -5], [0, 0, Math.PI / 2]);
    for (let i = 0; i < 5; i++) addDumbbellRack(scene, 5.6 + (i % 2) * 0.7, -4.2 + Math.floor(i / 2) * 1.1, rng);
    scene.add(box(0.16, 3.05, 0.16, mat(0xf3d35c, 0.6), [0, 1.5, -8.85]));
  }],
  ['factory', /(factory|industrial|warehouse|manufactur|workshop|plant)/i, (scene, rng) => {
    addFloor(scene, 0x8b939b, 0.8);
    addRoomShell(scene, 0xb8bfc6, 0x8a94a0, 6, 10);
    for (let i = 0; i < 3; i++) {
      const x = -5 + i * 5;
      scene.add(box(2.2, 1.8, 2.0, mat([0x7c8894, 0x94867c, 0x6e8a94][i], 0.55, 0.35), [x, 0.9, -6.4]));
      addCylinder(scene, 0.16, 0.16, 1.1, mat(COLORS.metal, 0.4, 0.55), [x - 0.6, 2.35, -6.4]);
      scene.add(box(0.5, 0.5, 0.5, mat(0xd8b64a, 0.4), [x + 0.6, 2.1, -6.4]));
      if (i < 2) scene.add(box(3.6, 0.55, 0.8, mat(0x3a4048, 0.7), [x + 2.5, 0.65, -3.2]));
    }
    for (const z of [-2, 1, 4]) scene.add(box(9, 0.02, 0.16, mat(0xf3d35c, 0.5), [0, 0.012, z * 1.9]));
    addCylinder(scene, 0.09, 0.09, 5.2, mat(0x9aa4ae, 0.5, 0.5), [8.6, 2.6, -4], [Math.PI / 2, 0, 0]);
  }],
  ['farm', /(farm|field|countryside|barn|agricultur|crop)/i, (scene, rng) => {
    addFloor(scene, 0x6f8a4e, 0.95);
    scene.background = new THREE.Color(0x9cc4e8);
    scene.add(box(5, 4.2, 3.4, mat(0xa8503c, 0.9), [-7.5, 2.1, -11]));
    scene.add(box(5.4, 1.4, 0.16, mat(0x7c3c2e, 0.9), [-7.5, 4.6, -11]));
    for (let i = 0; i < 4; i++) addTreeProp(scene, -12 + i * 1.1, -8 + (i % 2) * 1.4, 0.8 + rng() * 0.3, rng);
    for (let i = 0; i < 6; i++) {
      const z = -2 - i * 1.6;
      for (let j = 0; j < 9; j++) {
        const crop = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.7 + (i * 7 + j) % 3 * 0.12, 5), mat(0x8fae53, 0.9));
        crop.position.set(-8 + j * 2, 0.35, z + (j % 2) * 0.35); crop.castShadow = true; scene.add(crop);
      }
    }
    for (const [x, z] of [[6, -6], [8, -8.5]]) {
      addCylinder(scene, 0.7, 0.7, 0.9, mat(0xd8b64a, 0.95), [x, 0.45, z], [0, 0, Math.PI / 2]);
    }
    for (let x = -9; x <= 9; x += 1.8) addCylinder(scene, 0.05, 0.06, 0.9, mat(0x8a6a4a, 0.9), [x, 0.45, 4.4]);
    scene.add(box(18.4, 0.06, 0.06, mat(0x8a6a4a, 0.9), [0, 0.9, 4.4]));
  }],
  ['street', /(street|city|urban|road|downtown|neighbo)/i, (scene, rng) => {
    addFloor(scene, 0x9ba08f, 0.92);
    scene.background = new THREE.Color(0x9cc4e8);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(9, 70), mat(COLORS.road, 0.94));
    road.rotation.x = -Math.PI / 2; road.position.set(0, -0.025, -5); road.receiveShadow = true; scene.add(road);
    for (const side of [-1, 1]) scene.add(box(4.5, 0.12, 70, mat(0xa8a89b, 0.9), [side * 6.75, -0.005, -5]));
    for (let z = -28; z < 28; z += 5) scene.add(box(0.14, 0.012, 2.4, mat(COLORS.line, 0.6), [0, -0.012, z]));
    for (let z = -24; z < 24; z += 16) {
      for (let i = 0; i < 5; i++) scene.add(box(0.5, 0.012, 0.16, mat(0xf3f3f3, 0.7), [i % 2 ? 0 : -2 + i, -0.01, z + Math.floor(i / 2) * 0.7]));
    }
    addBuildingRow(scene, rng, { zBase: -12, spacing: 9 });
    for (const [x, z] of [[-4.9, -2], [4.9, -14], [-4.9, -26], [4.9, 8]]) addLampPost(scene, x, z);
    for (let i = 0; i < 3; i++) { const pine = rng() > 0.4; addTreeProp(scene, 4.6 + rng() * 0.5, 4 + i * 9, 0.75 + rng() * 0.3, rng, pine); }
  }],
  ['park', /(park|garden|playground|meadow|nature|forest|woods|jungle)/i, (scene, rng) => {
    addFloor(scene, 0x7aa45c, 0.95);
    scene.background = new THREE.Color(0xaed4f0);
    const path = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 40), mat(0xd8cba8, 0.9));
    path.rotation.x = -Math.PI / 2; path.position.set(0.5, -0.03, -6); path.receiveShadow = true; scene.add(path);
    for (let i = 0; i < 8; i++) addTreeProp(scene, -9 + rng() * 18, -6 - rng() * 16, 0.9 + rng() * 0.5, rng, rng() > 0.6);
    for (let i = 0; i < 6; i++) {
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45 + rng() * 0.25, 1), mat(0x52925e, 0.9));
      bush.position.set(-8 + rng() * 16, 0.3, 2 - rng() * 14); bush.castShadow = true; scene.add(bush);
    }
    for (const x of [-3.6, 4.2]) {
      scene.add(box(1.6, 0.08, 0.45, mat(0x8a5a35, 0.8), [x, 0.48, -2.4]));
      for (const dx of [-0.65, 0.65]) addCylinder(scene, 0.05, 0.05, 0.48, mat(0x6e4a2f, 0.85), [x + dx, 0.24, -2.4 - 0.16]);
      scene.add(box(1.6, 0.5, 0.07, mat(0x8a5a35, 0.8), [x, 0.75, -2.4 + 0.24]));
    }
    const pond = new THREE.Mesh(new THREE.CircleGeometry(2.6, 28), mat(0x4a90c4, 0.25, 0.3));
    pond.rotation.x = -Math.PI / 2; pond.position.set(6.5, -0.02, -9); scene.add(pond);
  }],
  ['beach', /(beach|shore|coast|island|desert)/i, (scene, rng) => {
    addFloor(scene, 0xe8d5a8, 0.95);
    scene.background = new THREE.Color(0x9fd0f0);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(70, 24), mat(0x3e8ec9, 0.22, 0.45));
    water.rotation.x = -Math.PI / 2; water.position.set(0, -0.02, -16); scene.add(water);
    for (let i = 0; i < 3; i++) {
      const foam = new THREE.Mesh(new THREE.PlaneGeometry(70, 0.6 + rng() * 0.4), mat(0xeaf6fc, 0.4));
      foam.rotation.x = -Math.PI / 2; foam.position.set(0, -0.015, -4.6 - i * 3.8); scene.add(foam);
    }
    for (let i = 0; i < 3; i++) {
      addCylinder(scene, 0.12, 0.2, 4.2, mat(0x9a7147, 0.85), [-7 + i * 6.5, 2.1, -6 - i], [0, 0, 0.18 + i * 0.12]);
      for (let f = 0; f < 6; f++) {
        const frond = new THREE.Mesh(new THREE.ConeGeometry(0.32, 2.2, 4), mat(0x4a9e5c, 0.85));
        frond.position.set(-7 + i * 6.5 + Math.cos(f) * 0.7, 4.1, -6 - i + Math.sin(f) * 0.7);
        frond.rotation.set(Math.cos(f) * 1.25, 0, Math.sin(f) * -1.25); frond.castShadow = true; scene.add(frond);
      }
    }
    scene.add(addCylinder(scene, 0.03, 0.03, 2.4, mat(0x8a6a4a, 0.8), [3.2, 1.2, -2.8]));
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.5, 0.7, 8), mat(0xd85454, 0.8));
    canopy.position.set(3.2, 2.6, -2.8); canopy.castShadow = true; scene.add(canopy);
  }],
  ['space', /(space|orbit|moon|planet|cosmos|nebula|galaxy|black hole|universe)/i, (scene, rng) => {
    scene.background = new THREE.Color(0x060b18);
    scene.fog = null;
    for (let i = 0; i < 160; i++) {
      const star = new THREE.Mesh(new THREE.SphereGeometry(0.012 + (i % 4) * 0.007, 8, 6), new THREE.MeshBasicMaterial({ color: i % 9 === 0 ? 0xaed4ff : 0xe5f3ff }));
      star.position.set(Math.sin(i * 12.989) * 26, -3 + (i % 21) * 1.7, -14 - (i % 11) * 3.4); scene.add(star);
    }
    const sun = glowSprite(0xffc98a, 2.6); sun.position.set(-9, 6, -22); scene.add(sun);
    const planet = new THREE.Mesh(new THREE.SphereGeometry(2.4, 40, 28), mat(0x3684a8, 0.55, 0.1));
    planet.position.set(8.5, 3.4, -20); planet.castShadow = true; scene.add(planet);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.16, 8, 48), mat(0xc9b28a, 0.6, 0.3));
    ring.position.copy(planet.position); ring.rotation.x = Math.PI / 2.4; scene.add(ring);
    for (let i = 0; i < 14; i++) {
      const dust = new THREE.Mesh(new THREE.SphereGeometry(0.02 + (i % 3) * 0.012, 6, 4), new THREE.MeshBasicMaterial({ color: 0x9ab8e8 }));
      dust.position.set(-6 + (i * 3.7) % 16, 0.5 + (i * 1.9) % 5, -4 - (i * 2.3) % 9); scene.add(dust);
    }
  }],
  ['underwater', /(underwater|ocean floor|seabed|reef|deep sea|sea)/i, (scene, rng) => {
    addFloor(scene, 0x5d7a6e, 0.9);
    scene.background = new THREE.Color(0x0d5878);
    scene.fog = new THREE.Fog(0x0d5878, 6, 26);
    for (let i = 0; i < 7; i++) {
      const x = -8 + (i * 3.1) % 17, z = -3 - (i * 2.7) % 12;
      const coral = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3 + (i % 3) * 0.14, 1), mat([0xd86a8a, 0xd8a04a, 0x8a6ad8][i % 3], 0.7));
      coral.position.set(x, 0.3, z); coral.castShadow = true; scene.add(coral);
    }
    for (let i = 0; i < 9; i++) {
      const x = -9 + (i * 2.9) % 19, h = 0.9 + (i * 0.7) % 1.6;
      const weed = addCylinder(scene, 0.03, 0.06, h, mat(0x3e8e6a, 0.8), [x, h / 2, -1 - (i * 2.1) % 11]);
      weed.rotation.z = (i % 2 ? 0.16 : -0.16);
    }
    for (let i = 0; i < 10; i++) {
      const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.05 + (i % 3) * 0.03, 12, 8), mat(0x9adef0, 0.1, 0.1));
      bubble.position.set(-6 + (i * 3.3) % 13, 1 + (i * 0.9) % 4, -3 - (i * 1.7) % 8); scene.add(bubble);
    }
    for (let i = 0; i < 3; i++) { const shaft = glowSprite(0x9adef0, 1.4); shaft.position.set(-4 + i * 4, 5, -8); scene.add(shaft); }
  }],
  ['museum', /(museum|history|historical|ancient|monument|gallery|temple|palace)/i, (scene, rng) => {
    addFloor(scene, 0xcfc4b2, 0.6);
    addRoomShell(scene, 0xe8e0d0, 0xb8a488, 5.6, 9);
    for (const x of [-7.6, -2.6, 2.6, 7.6]) {
      addCylinder(scene, 0.42, 0.5, 5.4, mat(0xe4dcc8, 0.75), [x, 2.7, -8.6]);
      addCylinder(scene, 0.5, 0.42, 0.28, mat(0xd8cfb8, 0.75), [x, 5.55, -8.6]);
    }
    for (let i = 0; i < 3; i++) {
      const x = -5 + i * 5;
      addCylinder(scene, 0.55, 0.65, 1.0, mat(0xb8a488, 0.7), [x, 0.5, -5.6]);
      if (i === 0) { const vase = addCylinder(scene, 0.3, 0.18, 0.8, mat(0xa8543c, 0.6), [x, 1.4, -5.6]); vase.castShadow = true; }
      if (i === 1) { const bust = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 14), mat(0xd8cfb8, 0.5)); bust.position.set(x, 1.6, -5.6); bust.scale.set(1, 1.2, 0.9); bust.castShadow = true; scene.add(bust); }
      if (i === 2) { const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), mat(0x54a0c8, 0.25, 0.3)); orb.position.set(x, 1.7, -5.6); orb.castShadow = true; scene.add(orb); }
    }
    scene.add(box(14, 0.5, 0.06, mat(0x8a5a35, 0.8), [0, 5.0, -8.85]));
  }],
  ['stage', /(stage|studio|abstract|presentation|talk show|void)/i, (scene, rng) => {
    addFloor(scene, 0x3a4250, 0.5);
    scene.background = new THREE.Color(0x1c2230);
    scene.fog = new THREE.Fog(0x1c2230, 16, 40);
    addCylinder(scene, 2.6, 2.9, 0.28, mat(0x8a94a8, 0.55, 0.25), [0, 0.14, -2.6]);
    for (const [x, z, color] of [[-5.4, -5.4, 0x4a6ed8], [5.4, -5.4, 0xd84a6e], [-5.4, 1.4, 0x3ec8a0], [5.4, 1.4, 0xd8a04a]]) {
      const panel = box(1.8, 3.2, 0.15, mat(color, 0.6, 0.2), [x, 1.6, z]);
      panel.rotation.y = x > 0 ? -0.5 : 0.5; scene.add(panel);
      const glow = glowSprite(color, 1.1); glow.position.set(x, 2.6, z + 0.4); scene.add(glow);
    }
  }],
  ['outdoor', null, (scene, rng) => {
    addFloor(scene, 0x86a86a, 0.95);
    scene.background = new THREE.Color(0x9cc4e8);
    for (let i = 0; i < 7; i++) addTreeProp(scene, -12 + i * 3.6, -7 - (i * 2.2) % 14, 0.8 + (i % 3) * 0.25, rng, i % 4 === 0);
    for (let i = 0; i < 4; i++) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4 + (i % 2) * 0.2, 0), mat(0x8b95a0, 0.9));
      rock.position.set(-6 + i * 3.6, 0.28, 2 - (i * 1.4) % 4); rock.castShadow = true; scene.add(rock);
    }
  }],
];

function addDumbbellRack(scene, x, z, rng) {
  scene.add(box(1.4, 0.5, 0.7, mat(0x30343a, 0.7), [x, 0.25, z]));
  for (let i = 0; i < 3; i++) {
    addCylinder(scene, 0.025, 0.025, 0.5, mat(COLORS.metal, 0.4, 0.5), [x - 0.45 + i * 0.45, 0.55, z], [0, 0, Math.PI / 2]);
    for (const dx of [-0.2, 0.2]) addCylinder(scene, 0.11, 0.11, 0.08, mat(0x2c3138, 0.6), [x - 0.45 + i * 0.45 + dx, 0.55, z], [0, 0, Math.PI / 2]);
  }
}

function buildEnvironment(scene, key, visualStyle = 'cinematic', lighting = 'daylight', environmentKit = null) {
  const name = String(key || '').toLowerCase();
  const v2 = globalThis.ZACH_3D_ENGINE_V2 === true || new URLSearchParams(location.search).get('v2') === '1';
  const rng = makeRng(hashString(name || 'outdoor') + 5);
  const family = ENVIRONMENT_FAMILIES.find(([, pattern, build]) => pattern && build && pattern.test(name))
    || (environmentKit?.kind === 'cosmic' ? ENVIRONMENT_FAMILIES.find(([id]) => id === 'space')
    : ENVIRONMENT_FAMILIES.find(([id]) => id === 'outdoor'));
  const isSpace = family[0] === 'space' || environmentKit?.kind === 'cosmic' || /(space|orbit|moon|planet|cosmos|nebula|galaxy|black hole)/i.test(name);
  const isUnderwater = family[0] === 'underwater';
  const isOutdoorFamily = ['street', 'park', 'beach', 'farm', 'outdoor', 'forest'].includes(family[0]);
  family[2](scene, rng);
  if (isOutdoorFamily && !scene.background) scene.background = new THREE.Color(0x9cc4e8);
  if (!scene.fog && !isSpace) scene.fog = new THREE.Fog(scene.background ?? new THREE.Color(0x9aa8b8), visualStyle === 'dramatic' ? 13 : 18, visualStyle === 'dramatic' ? 36 : 46);
  if (isSpace) { scene.fog = null; }
  // Per-scene lighting finally drives real light rigs in both plan versions.
  const preset = ZACH_LIGHTING_PRESETS[lighting] || ZACH_LIGHTING_PRESETS.daylight;
  const styleBoost = visualStyle === 'bright' ? 1.15 : visualStyle === 'dramatic' ? 0.92 : 1;
  const hemi = new THREE.HemisphereLight(preset.fill, 0x49525d, preset.ambient * styleBoost); scene.add(hemi);
  const keyLight = new THREE.DirectionalLight(preset.key, preset.intensity * styleBoost);
  keyLight.position.set(-5, 9, 6); keyLight.castShadow = true; keyLight.shadow.mapSize.set(1024, 1024); scene.add(keyLight);
  const rim = new THREE.DirectionalLight(0x72c7ff, visualStyle === 'dramatic' ? 1.55 : 1.1); rim.position.set(5, 5, -7); scene.add(rim);
  if (v2 && typeof document !== 'undefined') {
    const canvas=document.createElement('canvas'); canvas.width=512; canvas.height=256;
    const ctx=canvas.getContext('2d'); const gradient=ctx.createLinearGradient(0,0,0,256);
    gradient.addColorStop(0,isSpace?'#102449':'#dbe8f5'); gradient.addColorStop(0.55,isSpace?'#24345c':'#f5e6d0'); gradient.addColorStop(1,isSpace?'#050914':'#8998a8');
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

// Deterministic shot framing: optional `camera.shot` derives position/lookAt from
// the staged cast so every scene is composed from what is actually in it.
const SHOT_FRAMES = {
  wide: { dist: 8.6, height: 2.7, lookY: 1.15, extentWeight: 0.42 },
  medium: { dist: 4.7, height: 1.6, lookY: 1.3, extentWeight: 0.18 },
  close: { dist: 3.6, height: 1.6, lookY: 1.3, extentWeight: 0 },
  'extreme-close': { dist: 1.6, height: 1.6, lookY: 1.62, extentWeight: 0 },
  'low-angle': { dist: 4.6, height: 0.45, lookY: 1.6, extentWeight: 0.1 },
  'high-angle': { dist: 6.4, height: 5.6, lookY: 0.4, extentWeight: 0.3 },
};
function computeCameraBase(definition, characterRoots) {
  const shot = definition.camera?.shot;
  const bases = [...characterRoots.values()].map(entry => entry.base);
  if (!bases.length) bases.push([0, 0, 0]);
  const focusX = bases.reduce((sum, b) => sum + b[0], 0) / bases.length;
  const focusZ = bases.reduce((sum, b) => sum + b[2], 0) / bases.length;
  const extent = Math.max(1, ...bases.map(b => Math.abs(b[0] - focusX)), ...bases.map(b => Math.abs(b[2] - focusZ)));
  if (shot === 'over-shoulder' && bases.length >= 2) {
    const [a, b] = bases;
    const dx = b[0] - a[0], dz = b[2] - a[2];
    const len = Math.hypot(dx, dz) || 1;
    // keep the foreground shoulder low in frame so both faces stay readable
    return {
      position: [a[0] - dx / len * 2.7, 2.0, a[2] - dz / len * 2.7],
      lookAt: [a[0] + dx / len * 2.4, 1.35, a[2] + dz / len * 2.4],
      followCharacterId: null,
    };
  }
  if (shot === 'follow') {
    const walker = (definition.actions || []).filter(action => ['walk', 'run', 'sneak'].includes(action.type)).at(0);
    // Keep the full body (including feet on the ground) inside the frame.
    return { position: [focusX, 1.9, focusZ + 5.2], lookAt: [focusX, 1.15, focusZ], followCharacterId: walker?.characterId ?? null };
  }
  const frame = SHOT_FRAMES[shot];
  if (!frame) return { position: definition.camera.position, lookAt: definition.camera.lookAt, followCharacterId: null };
  const dist = frame.dist + extent * frame.extentWeight;
  return {
    position: [focusX * 0.75, frame.height, focusZ + dist],
    lookAt: [focusX * 0.75, frame.lookY, focusZ],
    followCharacterId: null,
  };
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
    const v2Mode = globalThis.ZACH_3D_ENGINE_V2 === true || new URLSearchParams(location.search).get('v2') === '1';
    const actions = definition.actions;
    // ---- props are staged first so characters can snap to seats and aim walks ----
    const propRoots = new Map();
    definition.props.forEach((id, index) => {
      const asset = assetsById.get(id);
      const requestedProp = asset?.asset || id;
      const propResolution = v2Mode ? resolveZachV2Asset(requestedProp, { recipe: asset?.recipe || null }) : null;
      if (propResolution?.status === 'unresolved') substitutions.push({ sceneId: definition.id, assetId: id, requestedAsset: requestedProp, resolvedAsset: null, reason: propResolution.reason || 'unregistered-prop', type: 'prop' });
      const prop = buildProp(requestedProp, asset?.recipe || null);
      if (v2Mode) {
        const metadata = asset?.asset ? resolveZachV2Asset(asset.asset, { recipe: asset?.recipe || null }) : null;
        if (metadata?.status === 'resolved') prop.userData.zachAsset = metadata.asset;
        else if (metadata?.status === 'recipe') prop.userData.zachAsset = { id, licence: metadata.recipe.licence, source: metadata.recipe.source };
      }
      // Default staging flanks the stage left/right instead of hiding behind the
      // speaker's torso, so front cameras always see the props clearly.
      const side = index % 2 === 0 ? -1 : 1;
      const defaultX = side * (1.7 + Math.floor(index / 2) * 1.2);
      const pos = Array.isArray(asset?.position) ? asset.position : [defaultX, 0, -1.0];
      prop.position.set(pos[0], pos[1], pos[2]);
      scene.add(prop);
      prop.updateMatrixWorld(true);
      const size = new THREE.Box3().setFromObject(prop).getSize(new THREE.Vector3());
      propRoots.set(id, { object: prop, base: [...pos], size, seatable: /(dining-?chair|chair|seat|stool|bench|sofa)/i.test(String(requestedProp)) });
    });
    // ---- characters: wardrobe, seat snapping and conversation staging ----
    const wardrobeById = new Map((definition.wardrobe || []).map(change => [change.characterId, change]));
    const seatOwners = new Map(); // propId -> characterId
    for (const action of actions) {
      if (action.type === 'sit' && action.targetId && propRoots.has(action.targetId) && !seatOwners.has(action.targetId)) {
        seatOwners.set(action.targetId, action.characterId);
      }
    }
    const characterRoots = new Map();
    const characterSeats = new Map(); // characterId -> [x, z, facing]
    for (const [propId, characterId] of seatOwners) {
      if (!definition.characters.includes(characterId)) continue;
      const seat = propRoots.get(propId);
      characterSeats.set(characterId, [seat.base[0], seat.base[2] + 0.08, 0]);
    }
    const defaultX = definition.characters.length > 1 ? -0.9 : 0;
    definition.characters.forEach((id, index) => {
      const spec = charactersById.get(id);
      const appearance = spec.appearance || {};
      const wardrobe = wardrobeById.get(id) || {};
      const human = makeHuman(paletteOutfit(wardrobe.outfit || appearance.outfit), {
        skinTone: appearance.skinTone,
        hairStyle: appearance.hair,
        faceShape: appearance.faceShape,
        skinColor: appearance.skinColor,
        hairColor: appearance.hairColor,
        gender: appearance.gender,
        outfitColor: wardrobe.outfitColor || appearance.outfitColor,
      });
      const seat = characterSeats.get(id);
      const baseX = seat ? seat[0] : defaultX + index * (definition.characters.length > 1 ? 1.8 : 0);
      const baseZ = seat ? seat[1] : 0;
      human.root.position.set(baseX, 0, baseZ);
      const ageScale = { child: 0.78, teen: 0.9, adult: 1, 'older-adult': 0.97 }[appearance.ageGroup] || 1;
      const scale = appearance.heightScale || ageScale;
      const bodyWidth = { slender: 0.88, average: 1, athletic: 1.08, stocky: 1.18 }[appearance.bodyType] || 1;
      const genderWidth = appearance.gender === 'female' ? 0.96 : appearance.gender === 'male' ? 1.03 : 1;
      human.root.scale.set(scale * bodyWidth * genderWidth, scale, scale * bodyWidth);
      scene.add(human.root);
      characterRoots.set(id, { human, base: [baseX, 0, baseZ] });
    });
    // ---- derived staging actions: aim walks at their targets when no heading is set ----
    const stageActions = actions.map(action => {
      if (action.heading !== undefined || !action.targetId) return action;
      if (!['walk', 'run', 'sneak', 'point', 'gesture', 'talk', 'push', 'pull'].includes(action.type)) return action;
      const actorBase = characterRoots.get(action.characterId)?.base;
      let targetBase = null;
      if (characterRoots.has(action.targetId)) targetBase = characterRoots.get(action.targetId).base;
      else if (propRoots.has(action.targetId)) targetBase = propRoots.get(action.targetId).base;
      if (!actorBase || !targetBase) return action;
      const heading = Math.atan2(targetBase[0] - actorBase[0], targetBase[2] - actorBase[2]) * 180 / Math.PI;
      return { ...action, heading: Math.round(heading * 10) / 10 };
    });
    const effectObjects = [];
    definition.effects.forEach((effect, effectIndex) => {
      const target = effect.targetId ? propRoots.get(effect.targetId)?.object : null;
      const host = target || scene;
      // Effects attached to a prop sit relative to the prop itself (a halo above
      // its centre, not 1.1 m over its origin), so they never read as floating.
      const targetBounds = target ? new THREE.Box3().setFromObject(target) : null;
      const defaultEffectPosition = targetBounds ? [0, (targetBounds.max.y + targetBounds.min.y) / 2, 0] : [0, 1.1, 0];
      const position = effect.position || defaultEffectPosition;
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
    const cameraBase = computeCameraBase(definition, characterRoots);
    for (const caption of definition.captions) captions.push([caption.start, caption.text, caption.end]);
    if (definition.transition === 'fade' && sceneIndex > 0) fades.push([definition.start - 0.18, definition.start, definition.start + 0.03, definition.start + 0.2]);
    return {
      start: definition.start,
      end: definition.end,
      build: () => ({
        scene, camera,
        update(localTime, globalTime) {
          for (const [id, entry] of characterRoots) {
            const state = evaluateZachCharacterState(stageActions, id, globalTime);
            entry.human.root.position.set(entry.base[0] + state.position[0], entry.base[1] + (state.position[1] || 0), entry.base[2] + state.position[2]);
            const directedAction = stageActions.filter(action => action.characterId === id && action.targetId && characterRoots.has(action.targetId) && globalTime >= action.start && globalTime <= action.end).sort((a, b) => a.start - b.start).at(-1);
            const targetCharacter = directedAction ? characterRoots.get(directedAction.targetId) : null;
            if (targetCharacter) {
              // Face the interaction partner exactly, wherever they have moved.
              const tx = targetCharacter.human.root.position.x, tz = targetCharacter.human.root.position.z;
              entry.human.root.rotation.y = Math.atan2(tx - entry.human.root.position.x, tz - entry.human.root.position.z);
            } else {
              entry.human.root.rotation.y = state.rotationY;
            }
            entry.human.setPose(state.pose);
            entry.human.setMouth(state.mouth);
            entry.human.setExpression(state.expression);
          }
          for (const [id, entry] of propRoots) {
            entry.object.position.set(...entry.base);
            const touching = stageActions.filter(action => action.targetId === id && globalTime >= action.start).sort((a, b) => a.start - b.start).at(-1);
            const grabActions = ['pickup', 'hold', 'carry', 'read', 'write', 'type', 'drink', 'phone'];
            const lastGrab = stageActions
              .filter(action => action.targetId === id && grabActions.includes(action.type) && globalTime >= action.start)
              .sort((a, b) => a.start - b.start).at(-1);
            const lastRelease = stageActions
              .filter(action => action.targetId === id && ['drop', 'throw'].includes(action.type) && globalTime >= action.start)
              .sort((a, b) => a.start - b.start).at(-1);
            // A grabbed prop stays with the actor's hand through follow-up use
            // (reading, typing, drinking) until it is dropped or thrown.
            const attached = lastGrab && (!lastRelease || lastRelease.start < lastGrab.start);
            if (attached) {
              const actor = characterRoots.get(lastGrab.characterId);
              if (actor) {
                actor.human.root.updateMatrixWorld(true);
                const wrist = actor.human.j.rWr.getWorldPosition(new THREE.Vector3());
                const grab = wrist.clone().add(new THREE.Vector3(0, -0.06, 0.05));
                const amount = lastGrab.type === 'pickup' ? Math.max(0, Math.min(1, (globalTime - lastGrab.start) / (lastGrab.end - lastGrab.start))) : 1;
                entry.object.position.set(
                  entry.base[0] + (grab.x - entry.base[0]) * amount,
                  entry.base[1] + (grab.y - entry.base[1]) * amount,
                  entry.base[2] + (grab.z - entry.base[2]) * amount,
                );
              }
            }
            if (touching) {
              const progress = Math.max(0, Math.min(1, (globalTime - touching.start) / (touching.end - touching.start)));
              if (touching.type === 'lift' && !attached) entry.object.position.y += progress * 0.75;
              if (touching.type === 'throw' && (!lastGrab || touching.start >= lastGrab.start)) {
                const actor = characterRoots.get(touching.characterId);
                if (actor) {
                  actor.human.root.updateMatrixWorld(true);
                  const wrist = actor.human.j.rWr.getWorldPosition(new THREE.Vector3());
                  entry.object.position.set(wrist.x + progress * 3.2, wrist.y + Math.sin(progress * Math.PI) * 0.8, wrist.z);
                } else { entry.object.position.x += progress * 3.2; }
              }
              if (touching.type === 'push' && !attached) entry.object.position.x += progress * 1.1;
              if (touching.type === 'pull' && !attached) entry.object.position.x -= progress * 0.8;
            }
          }
          for (const [id, entry] of characterRoots) {
            // Arms reach for targets they touch (point/press/throw), but held
            // props already attach to the wrist — driving IK at them too would
            // push the hand inside the object.
            const interaction = stageActions.filter(action => action.characterId === id && action.targetId && globalTime >= action.start && globalTime <= action.end && ['point', 'lift', 'push', 'pull', 'throw', 'catch'].includes(action.type)).sort((a, b) => a.start - b.start).at(-1);
            if (!interaction) continue;
            const targetProp = propRoots.get(interaction.targetId);
            const targetCharacter = characterRoots.get(interaction.targetId);
            let target = null;
            if (targetProp) {
              // Aim at the prop's front face so the hand hovers at its surface
              // instead of clipping into its centre.
              const size = targetProp.size || new THREE.Vector3(0.4, 0.8, 0.4);
              target = targetProp.object.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, Math.max(0.35, size.y * 0.55), Math.max(0.18, size.z * 0.5 + 0.14)));
            }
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
          // ---- camera: base framing (explicit or shot-derived) plus movement ----
          let p = cameraBase.position, target = cameraBase.lookAt;
          if (cameraBase.followCharacterId && characterRoots.has(cameraBase.followCharacterId)) {
            const walker = characterRoots.get(cameraBase.followCharacterId).human.root.position;
            p = [walker.x + 2.2, 1.9, walker.z + 4.9];
            target = [walker.x, 1.15, walker.z];
          }
          const u = Math.max(0, Math.min(1, localTime / Math.max(0.001, definition.end - definition.start)));
          const drift = definition.camera.movement;
          camera.position.set(p[0], p[1], p[2]);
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
