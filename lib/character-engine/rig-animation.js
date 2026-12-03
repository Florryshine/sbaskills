// Local GLTF rig discovery and deterministic character animation driver.
// Supports common Mixamo, Rigify, VRM and humanoid naming conventions.
// No hosted animation API or generated video service is used.

function normalizeBoneName(name) {
  return String(name || '').toLowerCase().replace(/mixamorig|armature|skeleton|j_bip_c_|bip01|bip001/g, '').replace(/[^a-z0-9]/g, '');
}

const BONE_ALIASES = {
  hips: ['hips', 'pelvis', 'root'],
  spine: ['spine', 'spine1', 'chest'],
  chest: ['spine2', 'chest', 'upperchest'],
  neck: ['neck'],
  head: ['head'],
  rightShoulder: ['rightshoulder', 'shoulderr'],
  rightUpperArm: ['rightarm', 'upperarmr', 'rightupperarm'],
  rightForeArm: ['rightforearm', 'forearmr', 'lowerarmr'],
  rightHand: ['righthand', 'handr'],
  leftShoulder: ['leftshoulder', 'shoulderl'],
  leftUpperArm: ['leftarm', 'upperarml', 'leftupperarm'],
  leftForeArm: ['leftforearm', 'forearml', 'lowerarml'],
  leftHand: ['lefthand', 'handl'],
  rightThigh: ['rightupleg', 'thighr', 'rightthigh'],
  rightShin: ['rightleg', 'calfr', 'shinr', 'rightshin'],
  rightFoot: ['rightfoot', 'footr'],
  leftThigh: ['leftupleg', 'thighl', 'leftthigh'],
  leftShin: ['leftleg', 'calfl', 'shinl', 'leftshin'],
  leftFoot: ['leftfoot', 'footl'],
};

function discoverHumanoidRig(model) {
  const nodes = [];
  model?.traverse?.((node) => { if (node.isBone) nodes.push(node); });
  const normalized = nodes.map((node) => ({ node, key: normalizeBoneName(node.name) }));
  const bones = {};
  for (const [slot, aliases] of Object.entries(BONE_ALIASES)) {
    const exact = normalized.find(({ key }) => aliases.some((alias) => key === alias));
    const partial = exact || normalized.find(({ key }) => aliases.some((alias) => key.endsWith(alias) || key.includes(alias)));
    if (partial) bones[slot] = partial.node;
  }
  const morphs = [];
  model?.traverse?.((node) => {
    if (!node.isMesh || !node.morphTargetDictionary || !node.morphTargetInfluences) return;
    for (const [name, index] of Object.entries(node.morphTargetDictionary)) {
      morphs.push({ mesh: node, name: normalizeBoneName(name), index });
    }
  });
  return { bones, morphs, boneCount: nodes.length, mappedBoneCount: Object.keys(bones).length };
}

function createRigController(model, clips = []) {
  const rig = discoverHumanoidRig(model);
  const rest = new Map();
  Object.values(rig.bones).forEach((bone) => {
    rest.set(bone, { x: bone.rotation.x, y: bone.rotation.y, z: bone.rotation.z });
  });
  const actions = (clips || []).map((clip) => ({ clip, normalizedName: normalizeBoneName(clip.name) }));
  return {
    rig,
    rest,
    actions,
    activeAction: null,
    mixer: null,
    lastExpression: 'neutral',
  };
}

function findActionClip(controller, actionName) {
  const aliases = {
    idle: ['idle', 'stand', 'breath'],
    walk: ['walk', 'walking'],
    run: ['run', 'running', 'sprint'],
    wave: ['wave', 'waving'],
    point: ['point', 'pointing'],
    present: ['present', 'explain', 'gesture'],
    nod: ['nod'],
    shake: ['shake', 'no'],
    talk: ['talk', 'speak', 'speaking'],
    reactSurprise: ['surprise', 'startled'],
    reactConfused: ['confused'],
    cheer: ['cheer', 'celebrate'],
    laugh: ['laugh'],
    sit: ['sit', 'sitting'],
    stand: ['stand', 'standing'],
    turn: ['turn'],
  };
  const needles = aliases[actionName] || [actionName];
  return controller.actions.find(({ normalizedName }) => needles.some((needle) => normalizedName.includes(needle)))?.clip || null;
}

function selectActiveAction(scene, charId, time, controller) {
  const candidates = (scene.actions || []).filter((action) => {
    if (action.charId !== charId) return false;
    const start = Number(action.at) || 0;
    const duration = Math.max(0.2, Number(action.dur) || 1.5);
    return time >= start && time <= start + duration;
  });
  if (!candidates.length) return 'idle';
  // Prefer the latest active cue with a matching embedded clip. If none match,
  // the full procedural pose evaluator still blends simultaneous cues.
  if (controller) {
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
      if (findActionClip(controller, candidates[index].do)) return candidates[index].do;
    }
  }
  return candidates[candidates.length - 1].do || 'idle';
}

function setBoneRotation(controller, slot, x = 0, y = 0, z = 0) {
  const bone = controller.rig.bones[slot];
  const base = controller.rest.get(bone);
  if (!bone || !base) return;
  bone.rotation.set(base.x + x, base.y + y, base.z + z);
}

function applyProceduralPose(controller, pose, time) {
  const walk = pose.walkPhase >= 0 ? pose.walkPhase : 0;
  const walking = pose.walkPhase >= 0;
  const stride = walking ? Math.sin(walk) : 0;
  const armSwing = walking ? Math.sin(walk + Math.PI) * 0.38 : 0;
  const rightLift = Number(pose.armRLift) || 0;
  const leftLift = Number(pose.armLLift) || 0;
  const rightGesture = Number(pose.armR) || 0;
  const leftGesture = Number(pose.armL) || 0;

  setBoneRotation(controller, 'hips', 0, 0, 0);
  setBoneRotation(controller, 'spine', Number(pose.lean) * 0.35, 0, 0);
  setBoneRotation(controller, 'chest', Number(pose.breathe) * 1.5, 0, 0);
  setBoneRotation(controller, 'neck', 0, 0, Number(pose.headTilt) * 0.5);
  setBoneRotation(controller, 'head', Number(pose.headNod) * 1.8, Number(pose.lookDir) * 0.2, Number(pose.headTilt));
  setBoneRotation(controller, 'rightShoulder', 0, 0, -rightLift * 0.25);
  setBoneRotation(controller, 'rightUpperArm', armSwing - rightGesture * 0.2, 0, -rightLift * 1.15 - rightGesture * 0.25);
  setBoneRotation(controller, 'rightForeArm', 0, 0, -rightLift * 0.45 - rightGesture * 0.7);
  setBoneRotation(controller, 'rightHand', 0, 0, rightLift * (0.15 + Math.sin(time * 10.5) * 0.42));
  setBoneRotation(controller, 'leftShoulder', 0, 0, leftLift * 0.25);
  setBoneRotation(controller, 'leftUpperArm', -armSwing - leftGesture * 0.2, 0, leftLift * 1.05 + leftGesture * 0.25);
  setBoneRotation(controller, 'leftForeArm', 0, 0, leftLift * 0.45 + leftGesture * 0.55);
  setBoneRotation(controller, 'leftHand', 0, 0, -leftLift * 0.15);
  setBoneRotation(controller, 'rightThigh', stride * 0.55, 0, 0);
  setBoneRotation(controller, 'leftThigh', -stride * 0.55, 0, 0);
  setBoneRotation(controller, 'rightShin', Math.max(0, -stride) * 0.65, 0, 0);
  setBoneRotation(controller, 'leftShin', Math.max(0, stride) * 0.65, 0, 0);
  setBoneRotation(controller, 'rightFoot', 0, 0, 0);
  setBoneRotation(controller, 'leftFoot', 0, 0, 0);
  const bounce = Number(pose.bounce) || 0;
  const hips = controller.rig.bones.hips;
  if (hips) {
    if (controller.hipsRestY === undefined) controller.hipsRestY = hips.position.y;
    hips.position.y = controller.hipsRestY + bounce;
  }
  const sitting = pose.sitting ? 1 : 0;
  if (sitting) {
    setBoneRotation(controller, 'rightThigh', -0.9, 0, 0);
    setBoneRotation(controller, 'leftThigh', -0.9, 0, 0);
    setBoneRotation(controller, 'rightShin', 1.25, 0, 0);
    setBoneRotation(controller, 'leftShin', 1.25, 0, 0);
  }
}

function applyMorphExpression(controller, expression, mouthOpen = 0, blink = 0) {
  const expressionNeedles = {
    happy: ['smile', 'happy'],
    sad: ['sad', 'frown'],
    surprised: ['surprised', 'shock'],
    confused: ['confused'],
    angry: ['angry'],
    thoughtful: ['think', 'thoughtful'],
  };
  for (const morph of controller.rig.morphs) {
    const name = morph.name;
    let value = 0;
    if (/blink|eyelidclose|eyeclose/.test(name)) value = blink;
    else if (/jawopen|mouthopen|visemeaa/.test(name)) value = mouthOpen;
    else {
      const needles = expressionNeedles[expression] || [];
      if (needles.some((needle) => name.includes(needle))) value = 0.65;
    }
    morph.mesh.morphTargetInfluences[morph.index] = value;
  }
}

function driveCharacter(controller, scene, characterState, time, delta, mixer) {
  if (!controller) return { mode: 'procedural', action: 'idle' };
  const action = selectActiveAction(scene, characterState.charId, time, controller);
  const clip = findActionClip(controller, action);
  if (mixer) {
    if (controller.activeAction !== clip) {
      if (controller.activeAction) controller.activeAction.fadeOut(0.18);
      controller.activeAction = clip ? mixer.clipAction(clip) : null;
      if (controller.activeAction) controller.activeAction.reset().fadeIn(0.18).play();
      else mixer.stopAllAction();
    }
    mixer.update(Math.min(Math.max(delta, 0), 0.05));
  }
  if (!clip) applyProceduralPose(controller, characterState.pose || {}, time);
  applyMorphExpression(controller, characterState.pose?.expression || 'neutral', Math.max(characterState.pose?.mouthOpen || 0, characterState.face?.mouthOpen || 0), characterState.face?.blink || 0);
  return { mode: clip ? 'embedded-clip' : 'procedural', action, clip: clip?.name || null };
}

module.exports = {
  normalizeBoneName,
  discoverHumanoidRig,
  createRigController,
  findActionClip,
  selectActiveAction,
  applyProceduralPose,
  applyMorphExpression,
  driveCharacter,
};
