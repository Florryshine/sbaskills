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
  const root = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: '#986044', roughness: 0.8 });
  const shirt = new THREE.MeshStandardMaterial({ color: '#f1f4f7', roughness: 0.8 });
  const trousers = new THREE.MeshStandardMaterial({ color: '#263b58', roughness: 0.8 });
  const add = (geometry, material, y, x = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  };
  add(new THREE.CapsuleGeometry(0.28, 0.58, 5, 12), shirt, 1.35);
  add(new THREE.SphereGeometry(0.3, 24, 16), skin, 2.05);
  add(new THREE.CapsuleGeometry(0.1, 0.6, 4, 8), trousers, 0.55, -0.13);
  add(new THREE.CapsuleGeometry(0.1, 0.6, 4, 8), trousers, 0.55, 0.13);
  return root;
}

function makeClassroom() {
  const group = new THREE.Group();
  const add = (size, position, color) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
    mesh.position.set(...position);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    group.add(mesh);
  };
  add([18, 0.18, 18], [0, -0.12, 0], '#b9a58c');
  add([18, 6, 0.2], [0, 3, -7], '#e8edf2');
  add([7.2, 2.1, 0.12], [0, 2.7, -6.85], '#174b45');
  add([3.5, 0.16, 1.3], [0, 1, 1.8], '#936341');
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
      runtime.camera.fov = Math.max(25, Math.min(75, 50 / (directed.focal || 1)));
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
