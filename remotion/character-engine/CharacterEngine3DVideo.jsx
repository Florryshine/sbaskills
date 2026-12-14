// Deterministic Three.js GLB renderer for Remotion.
// The browser studio and worker both evaluate the same project schema.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AbsoluteFill, Audio, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { evaluateScene } from '../../lib/character-engine/resolve';
import { projectDuration } from '../../lib/character-engine/schema';
import { createRigController, findActionClip, selectActiveAction, applyProceduralPose, applyMorphExpression } from '../../lib/character-engine/rig-animation';
import { fitGLTFModel } from '../../lib/character-engine/three-runtime';

const sceneAt = (project, seconds) => {
  let start = 0;
  for (let index = 0; index < project.scenes.length; index += 1) {
    const scene = project.scenes[index];
    const end = start + (Number(scene.duration) || 0);
    if (seconds < end || index === project.scenes.length - 1) return { scene, index, start, local: Math.max(0, seconds - start) };
    start = end;
  }
  const last = project.scenes[project.scenes.length - 1];
  return { scene: last, index: project.scenes.length - 1, start: 0, local: 0 };
};

function fallbackCharacter() {
  const group = new THREE.Group();
  const material = (color, roughness = 0.78) => new THREE.MeshStandardMaterial({ color, roughness });
  const skin = material('#986044');
  const shirt = material('#f1f4f7');
  const trousers = material('#263b58');
  const dark = material('#20242c');
  const white = material('#ffffff');
  const eye = material('#16191e');
  const mouth = material('#5d2928');
  const makeMesh = (geometry, mat, position, parent = group) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  makeMesh(new THREE.CapsuleGeometry(0.23, 0.48, 5, 10), shirt, [0, 1.48, 0]);
  makeMesh(new THREE.CylinderGeometry(0.12, 0.13, 0.2, 16), skin, [0, 1.86, 0]);
  makeMesh(new THREE.SphereGeometry(0.32, 24, 18), skin, [0, 2.2, 0]);
  makeMesh(new THREE.SphereGeometry(0.33, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), dark, [0, 2.31, -0.025]);
  makeMesh(new THREE.SphereGeometry(0.035, 12, 10), white, [-0.115, 2.22, 0.286]);
  makeMesh(new THREE.SphereGeometry(0.035, 12, 10), white, [0.115, 2.22, 0.286]);
  makeMesh(new THREE.SphereGeometry(0.017, 10, 8), eye, [-0.115, 2.22, 0.315]);
  makeMesh(new THREE.SphereGeometry(0.017, 10, 8), eye, [0.115, 2.22, 0.315]);
  makeMesh(new THREE.BoxGeometry(0.12, 0.025, 0.018), mouth, [0, 2.045, 0.306]);
  makeMesh(new THREE.CapsuleGeometry(0.105, 0.54, 4, 8), trousers, [-0.13, 0.65, 0]);
  makeMesh(new THREE.CapsuleGeometry(0.105, 0.54, 4, 8), trousers, [0.13, 0.65, 0]);
  makeMesh(new THREE.BoxGeometry(0.25, 0.11, 0.38), dark, [-0.13, 0.12, 0.08]);
  makeMesh(new THREE.BoxGeometry(0.25, 0.11, 0.38), dark, [0.13, 0.12, 0.08]);
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.27, 1.73, 0);
  group.add(leftArm);
  const leftUpper = makeMesh(new THREE.CapsuleGeometry(0.075, 0.42, 4, 8), shirt, [0, -0.25, 0], leftArm);
  leftUpper.rotation.z = -0.25;
  makeMesh(new THREE.SphereGeometry(0.09, 12, 10), skin, [-0.08, -0.53, 0], leftArm);
  const rightArm = new THREE.Group();
  rightArm.position.set(0.27, 1.73, 0);
  group.add(rightArm);
  const rightUpper = makeMesh(new THREE.CapsuleGeometry(0.075, 0.42, 4, 8), shirt, [0, -0.25, 0], rightArm);
  rightUpper.rotation.z = 0.22;
  makeMesh(new THREE.SphereGeometry(0.09, 12, 10), skin, [0.12, -0.53, 0], rightArm);
  group.userData.sbaFallback = true;
  group.userData.leftArm = leftArm;
  group.userData.rightArm = rightArm;
  group.userData.head = group.children.find((child) => child.geometry?.type === 'SphereGeometry');
  return group;
}

function makeClassroom() {
  const group = new THREE.Group();
  const material = (color, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness });
  const addBox = (name, size, position, color) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material(color));
    mesh.name = name;
    mesh.position.set(...position);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  addBox('Classroom floor', [16, 0.18, 16], [0, -0.1, -1], '#b9a58c');
  addBox('Rear classroom wall', [16, 6, 0.2], [0, 3, -7], '#e8edf2');
  addBox('Chalkboard frame', [7.4, 2.35, 0.18], [0, 2.65, -6.82], '#574b3c');
  addBox('Chalkboard', [7.1, 2.05, 0.08], [0, 2.65, -6.69], '#174b45');
  addBox('Window frame', [2.4, 2.5, 0.16], [5.3, 3.1, -6.8], '#ffffff');
  addBox('Window glass', [2.15, 2.25, 0.05], [5.3, 3.1, -6.68], '#b9dce9');
  addBox('Teacher desk top', [3.5, 0.16, 1.3], [0, 1, 1.7], '#936341');
  [-1.55, 1.55].forEach((x) => [-0.45, 0.45].forEach((z) => addBox('Desk leg', [0.12, 1, 0.12], [x, 0.45, 1.7 + z], '#65452f')));
  return group;
}

function dispose(root) {
  root?.traverse?.((node) => {
    node.geometry?.dispose?.();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    materials.filter(Boolean).forEach((material) => material.dispose?.());
  });
}

export const character3DEngineDuration = (project) => projectDuration(project);

export function CharacterEngine3DVideo({ project, audioSrc = null }) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const hostRef = useRef(null);
  const runtimeRef = useRef(null);
  const [ready, setReady] = useState(false);
  const projectRef = useRef(project);
  projectRef.current = project;

  useEffect(() => {
    const handle = delayRender('Loading GLB character animation assets');
    let cancelled = false;
    setReady(false);
    let renderer;
    let runtime;
    const boot = async () => {
      try {
        const loader = new GLTFLoader();
        const sourceCache = new Map();
        const loadSource = async (assetFile) => {
          if (!assetFile) return null;
          if (!sourceCache.has(assetFile)) {
            sourceCache.set(assetFile, loader.loadAsync(staticFile(assetFile)));
          }
          return sourceCache.get(assetFile);
        };
        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#dce6ed');
        const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 500);
        camera.position.set(0, 2.6, 8);
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
        renderer.setPixelRatio(1);
        renderer.setSize(width, height);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.1;
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        renderer.domElement.style.display = 'block';
        if (cancelled) { renderer.dispose(); continueRender(handle); return; }
        hostRef.current?.replaceChildren(renderer.domElement);

        scene.add(new THREE.HemisphereLight(0xffffff, 0x7a8792, 2.0));
        const key = new THREE.DirectionalLight(0xffffff, 2.5);
        key.position.set(-4, 8, 6);
        key.castShadow = true;
        key.shadow.mapSize.set(1024, 1024);
        scene.add(key);
        const fill = new THREE.DirectionalLight(0xffe4c4, 0.7);
        fill.position.set(5, 4, -3);
        scene.add(fill);

        const ground = makeClassroom();
        scene.add(ground);
        const environments = new Map();
        for (const item of project.scenes || []) {
          const assetFile = item.environment?.assetFile;
          if (assetFile && !environments.has(assetFile)) {
            const gltf = await loadSource(assetFile);
            const model = cloneSkeleton(gltf.scene);
            fitGLTFModel(THREE, model, { maxDimension: 14 });
            model.traverse((node) => { if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; } });
            const group = new THREE.Group();
            group.add(model);
            group.visible = false;
            scene.add(group);
            environments.set(assetFile, group);
          }
        }

        const actors = new Map();
        for (const character of project.characters || []) {
          const gltf = await loadSource(character.assetFile);
          const model = gltf ? cloneSkeleton(gltf.scene) : fallbackCharacter();
          if (gltf) fitGLTFModel(THREE, model, { targetHeight: 2.7 });
          model.traverse?.((node) => { if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; } });
          const group = new THREE.Group();
          group.name = character.name || character.id;
          group.add(model);
          scene.add(group);
          const mixer = gltf?.animations?.length ? new THREE.AnimationMixer(model) : null;
          actors.set(character.id, { group, model, mixer, rig: gltf ? createRigController(model, gltf.animations || []) : null });
        }

        const props = new Map();
        for (const prop of project.props || []) {
          const gltf = await loadSource(prop.assetFile);
          if (!gltf) continue;
          const model = cloneSkeleton(gltf.scene);
          fitGLTFModel(THREE, model, { targetHeight: 1.2 });
          model.traverse((node) => { if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; } });
          const group = new THREE.Group();
          group.add(model);
          group.visible = false;
          scene.add(group);
          props.set(prop.id, group);
        }

        runtime = { scene, camera, renderer, actors, props, environments, ground };
        runtimeRef.current = runtime;
        renderer.render(scene, camera);
        if (!cancelled) {
          setReady(true);
          continueRender(handle);
        }
      } catch (error) {
        console.error('[CharacterEngine3DVideo] GLB initialization failed', error);
        continueRender(handle);
        throw error;
      }
    };
    boot();
    return () => {
      cancelled = true;
      const current = runtimeRef.current;
      current?.actors?.forEach((actor) => { actor.mixer?.stopAllAction?.(); dispose(actor.group); });
      current?.props?.forEach(dispose);
      current?.environments?.forEach(dispose);
      dispose(current?.ground);
      current?.renderer?.dispose?.();
      runtimeRef.current = null;
    };
  }, [project, width, height]);

  useLayoutEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !ready) return;
    const seconds = frame / fps;
    const active = sceneAt(projectRef.current, seconds);
    const scene = active.scene;
    if (!scene) return;
    const state = evaluateScene(projectRef.current, scene, Math.min(active.local, Number(scene.duration) || active.local));
    runtime.ground.visible = !scene.environment?.assetFile;
    runtime.environments.forEach((group, key) => { group.visible = key === scene.environment?.assetFile; });

    const activeIds = new Set((state.cast || []).map((member) => member.charId));
    runtime.actors.forEach((actor, id) => { actor.group.visible = activeIds.has(id); });
    (state.cast || []).forEach((member) => {
      const actor = runtime.actors.get(member.charId);
      if (!actor) return;
      actor.group.position.set(Number(member.x) || 0, 0, Number(member.z) || 0);
      actor.group.rotation.y = Number(member.facing) < 0 ? Math.PI : 0;
      if (actor.model.userData?.sbaFallback) {
        const t = active.local;
        actor.group.position.y = Math.sin(t * 2.1) * 0.025;
        actor.model.userData.leftArm.rotation.z = Math.sin(t * 1.3) * 0.035;
        actor.model.userData.rightArm.rotation.z = -0.15 - Math.max(0, Math.sin((t - 4) * Math.PI / 4)) * 0.45;
        actor.model.userData.head.rotation.x = t > 8 && t < 12 ? Math.sin((t - 8) * Math.PI) * 0.08 : 0;
      }
      if (actor.rig) {
        const actionName = selectActiveAction(scene, member.charId, active.local, actor.rig);
        const clip = findActionClip(actor.rig, actionName);
        if (actor.mixer) {
          actor.mixer.stopAllAction();
          if (clip) actor.mixer.clipAction(clip).play();
          const cue = (scene.actions || []).filter((item) => item.charId === member.charId && active.local >= Number(item.at || 0) && active.local <= Number(item.at || 0) + Number(item.dur || 1.5)).sort((a, b) => Number(b.at || 0) - Number(a.at || 0))[0];
          actor.mixer.setTime(Math.max(0, active.local - Number(cue?.at || 0)));
        }
        if (!clip) applyProceduralPose(actor.rig, member.pose || {}, active.local);
        applyMorphExpression(actor.rig, member.pose?.expression || 'neutral', Math.max(member.pose?.mouthOpen || 0, member.face?.mouthOpen || 0), member.face?.blink || 0);
      }
    });

    const visibleProps = new Set();
    (scene.props || []).forEach((item) => {
      const group = runtime.props.get(item.propId);
      if (!group) return;
      visibleProps.add(item.propId);
      group.visible = true;
      group.position.set(Number(item.x) || 0, Number(item.y) || 0, Number(item.z) || 0);
      group.rotation.y = Number(item.rotationY) || 0;
      group.scale.setScalar(Number(item.scale) || 1);
    });
    runtime.props.forEach((group, id) => { if (!visibleProps.has(id)) group.visible = false; });

    const directed = state.camera;
    if (directed?.pos && directed?.target) {
      runtime.camera.position.set(directed.pos.x, directed.pos.y, directed.pos.z);
      runtime.camera.lookAt(directed.target.x, directed.target.y, directed.target.z);
      runtime.camera.fov = Math.max(28, Math.min(72, 50 / (directed.focal || 1)));
      runtime.camera.aspect = width / height;
      runtime.camera.updateProjectionMatrix();
    }
    runtime.renderer.render(runtime.scene, runtime.camera);
  }, [frame, fps, width, height, ready]);

  const active = sceneAt(project, frame / fps);
  const dialogue = active.scene?.dialogue?.[0]?.text || active.scene?.narration || '';
  return (
    <AbsoluteFill style={{ backgroundColor: '#dce6ed' }}>
      <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} />
      {dialogue ? <div style={{ position: 'absolute', left: '7%', right: '7%', bottom: '7%', padding: '1.1em 1.5em', borderRadius: 18, background: 'rgba(8,16,28,.78)', color: 'white', fontSize: Math.max(20, width * 0.018), lineHeight: 1.35, textAlign: 'center', fontWeight: 600 }}>{dialogue}</div> : null}
      {project.brandLine ? <div style={{ position: 'absolute', top: '3%', left: '3%', color: '#ffffff', textShadow: '0 2px 8px #000', fontSize: Math.max(14, width * 0.012), fontWeight: 800 }}>{project.brandLine}</div> : null}
      {audioSrc ? <Audio src={audioSrc} /> : null}
    </AbsoluteFill>
  );
}
