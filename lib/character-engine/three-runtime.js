// Three.js scene adapters for the canonical SBA animation project.
// These helpers adapt loaded GLTF assets to the shared project/scene contract.
// They do not generate geometry or depend on a hosted service.

function fitGLTFModel(THREE, model, options = {}) {
  const targetHeight = Number(options.targetHeight) || 2.7;
  const maxDimension = Number(options.maxDimension) || 14;
  model.updateMatrixWorld?.(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const safe = (value) => Math.max(Math.abs(Number(value) || 0), 0.001);
  const scale = options.targetHeight
    ? targetHeight / safe(size.y)
    : Math.min(maxDimension / safe(size.x), maxDimension / safe(size.y), maxDimension / safe(size.z), 1);

  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  model.updateMatrixWorld?.(true);

  return {
    scale,
    width: size.x * scale,
    height: size.y * scale,
    depth: size.z * scale,
    sourceCenter: { x: center.x, y: center.y, z: center.z },
  };
}

export function inspectGLTFModel(model, animations = []) {
  const bones = [];
  const meshes = [];
  const morphTargets = [];
  model.traverse?.((node) => {
    if (node.isBone) bones.push(node.name || 'Unnamed bone');
    if (node.isMesh) {
      meshes.push(node.name || 'Unnamed mesh');
      Object.keys(node.morphTargetDictionary || {}).forEach((name) => morphTargets.push(name));
    }
  });
  return {
    bones: [...new Set(bones)],
    meshes: [...new Set(meshes)],
    morphTargets: [...new Set(morphTargets)],
    animationClips: (animations || []).map((clip) => ({
      name: clip.name || 'Unnamed animation',
      duration: Number(clip.duration) || 0,
      tracks: Array.isArray(clip.tracks) ? clip.tracks.length : 0,
    })),
    hasSkeleton: bones.length > 0,
    hasMorphTargets: morphTargets.length > 0,
  };
}

export function createActorContainer(THREE, model, descriptor = {}) {
  const group = new THREE.Group();
  group.name = descriptor.name || descriptor.id || 'SBA character';
  group.userData.sbaAsset = {
    id: descriptor.id || null,
    kind: 'character',
    name: descriptor.name || group.name,
  };
  group.add(model);
  group.position.set(
    Number(descriptor.x) || 0,
    Number(descriptor.y) || 0,
    Number(descriptor.z) || 0,
  );
  if (Number.isFinite(Number(descriptor.rotationY))) group.rotation.y = Number(descriptor.rotationY);
  return group;
}

export function createPropContainer(THREE, model, descriptor = {}) {
  const group = new THREE.Group();
  group.name = descriptor.name || descriptor.id || 'SBA prop';
  group.userData.sbaAsset = {
    id: descriptor.id || null,
    kind: 'prop',
    name: descriptor.name || group.name,
  };
  group.add(model);
  group.position.set(
    Number(descriptor.x) || 0,
    Number(descriptor.y) || 0,
    Number(descriptor.z) || 0,
  );
  group.rotation.y = Number(descriptor.rotationY) || 0;
  const scale = Number(descriptor.instanceScale) || 1;
  group.scale.setScalar(scale);
  return group;
}

export function applyActorSceneState(group, state) {
  if (!group || !state) return;
  group.position.x = Number(state.x) || 0;
  group.position.z = Number(state.z) || 0;
  if (Number.isFinite(Number(state.facing))) {
    const facing = Number(state.facing);
    group.rotation.y = Math.abs(facing) <= 1 ? (facing < 0 ? Math.PI : 0) : facing;
  }
}

module.exports = { fitGLTFModel, inspectGLTFModel, createActorContainer, createPropContainer, applyActorSceneState };
