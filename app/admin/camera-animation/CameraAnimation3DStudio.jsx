'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createBrowserClient } from '@/lib/supabase';
import { getLocalAnimationAsset, listLocalAnimationAssets, saveLocalAnimationAsset } from '@/lib/camera-animation/asset-store';
import { normalizeProject, sampleProject, projectDuration } from '@/lib/character-engine/schema';
import { evaluateScene } from '@/lib/character-engine/resolve';
import { ACTIONS as CHARACTER_ACTIONS, EXPRESSIONS as CHARACTER_EXPRESSIONS } from '@/lib/character-engine/schema';
import { createRigController, driveCharacter } from '@/lib/character-engine/rig-animation';
import { fitGLTFModel, inspectGLTFModel, createActorContainer, createPropContainer, applyActorSceneState } from '@/lib/character-engine/three-runtime';

const SAMPLE = sampleProject();
const INITIAL_PROJECT = normalizeProject({
  ...SAMPLE,
  characters: SAMPLE.characters.filter((character) => character.id === 'teacher1'),
  scenes: SAMPLE.scenes.map((scene) => ({
    ...scene,
    cast: scene.cast.filter((member) => member.charId === 'teacher1'),
    actions: scene.actions.filter((action) => action.charId === 'teacher1'),
  })),
});
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

async function uploadCloudAnimationAsset(file, kind) {
  const response = await fetch('/api/admin/character-animation/assets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: file.name, size: file.size, kind }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not prepare the shared 3D asset upload.');
  const supabase = createBrowserClient();
  const { error } = await supabase.storage.from(result.assetBucket).uploadToSignedUrl(
    result.assetPath,
    result.uploadToken,
    file,
    { contentType: 'model/gltf-binary', upsert: false },
  );
  if (error) throw new Error('Could not upload GLB to shared Storage: ' + error.message);
  return { assetPath: result.assetPath, assetBucket: result.assetBucket };
}

function sceneAtTime(project, seconds) {
  let start = 0;
  for (let index = 0; index < project.scenes.length; index += 1) {
    const scene = project.scenes[index];
    const end = start + (Number(scene.duration) || 0);
    if (seconds < end || index === project.scenes.length - 1) return { scene, index, start, local: Math.max(0, seconds - start) };
    start = end;
  }
  return { scene: project.scenes[0], index: 0, start: 0, local: 0 };
}


function disposeObject(root) {
  if (!root) return;
  root.traverse?.((node) => {
    node.geometry?.dispose?.();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    materials.filter(Boolean).forEach((material) => {
      Object.values(material).forEach((value) => {
        if (value && value.isTexture) value.dispose();
      });
      material.dispose?.();
    });
  });
}

function makeFallbackTeacher(THREE) {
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
  const leftHand = makeMesh(new THREE.SphereGeometry(0.09, 12, 10), skin, [-0.08, -0.53, 0], leftArm);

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

function makeClassroom(THREE) {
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

export default function CameraAnimation3DStudio() {
  const hostRef = useRef(null);
  const runtimeRef = useRef(null);
  const rafRef = useRef(null);
  const playbackRef = useRef({ playing: false, recording: false, start: 0, elapsed: 0 });
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const objectUrlsRef = useRef([]);
  const orbitStrengthRef = useRef(1);
  const inspectRef = useRef(false);
  const [project, setProject] = useState(INITIAL_PROJECT);
  const [selectedCharacterId, setSelectedCharacterId] = useState('teacher1');
  const [newAction, setNewAction] = useState('wave');
  const [newActionAt, setNewActionAt] = useState('0.5');
  const [newActionDuration, setNewActionDuration] = useState('1.5');
  const [newExpression, setNewExpression] = useState('happy');
  const [status, setStatus] = useState('Preparing local 3D renderer…');
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [inspect, setInspect] = useState(false);
  const [orbitStrength, setOrbitStrength] = useState(1);
  const [characterName, setCharacterName] = useState('Built-in SBA teacher');
  const [environmentName, setEnvironmentName] = useState('Built-in classroom');
  const [characterReady, setCharacterReady] = useState(false);
  const [characterAssets, setCharacterAssets] = useState([]);
  const [environmentAssets, setEnvironmentAssets] = useState([]);
  const [propAssets, setPropAssets] = useState([]);
  const [loadedCharacters, setLoadedCharacters] = useState([]);
  const [loadedProps, setLoadedProps] = useState([]);
  const [modelDetails, setModelDetails] = useState(null);
  const [queueing, setQueueing] = useState(false);

  useEffect(() => { if (runtimeRef.current) runtimeRef.current.project = project; }, [project]);

  const refreshAssetLists = useCallback(async () => {
    try {
      const [characters, environments, props] = await Promise.all([
        listLocalAnimationAssets('character'),
        listLocalAnimationAssets('environment'),
        listLocalAnimationAssets('prop'),
      ]);
      setCharacterAssets(characters);
      setEnvironmentAssets(environments);
      setPropAssets(props);
    } catch (error) {
      console.warn('SBA local asset library is unavailable:', error);
    }
  }, []);

  useEffect(() => { refreshAssetLists(); }, [refreshAssetLists]);

  const rememberUrl = (file) => {
    const url = URL.createObjectURL(file);
    objectUrlsRef.current.push(url);
    return url;
  };

  useEffect(() => {
    let disposed = false;
    let resizeObserver;
    let THREE;
    let controls;
    let mixer = null;
    let clock;
    let characterRoot = null;
    let environmentRoot = null;

    const boot = async () => {
      try {
        const threeModule = await import('three');
        const [{ GLTFLoader }, { OrbitControls }] = await Promise.all([
          import('three/addons/loaders/GLTFLoader.js'),
          import('three/addons/controls/OrbitControls.js'),
        ]);
        if (disposed || !hostRef.current) return;
        THREE = threeModule;
        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#dce6ed');
        const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 250);
        camera.position.set(0, 2.45, 7.1);
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
        renderer.setSize(hostRef.current.clientWidth || 960, hostRef.current.clientHeight || 540);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;
        renderer.domElement.className = 'block h-full w-full';
        renderer.domElement.setAttribute('aria-label', 'Interactive 3D character and environment preview');
        hostRef.current.replaceChildren(renderer.domElement);

        scene.add(new THREE.HemisphereLight(0xffffff, 0x7a8792, 2.1));
        const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
        keyLight.position.set(-4, 8, 6);
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(2048, 2048);
        keyLight.shadow.camera.left = -10;
        keyLight.shadow.camera.right = 10;
        keyLight.shadow.camera.top = 10;
        keyLight.shadow.camera.bottom = -10;
        scene.add(keyLight);
        const fillLight = new THREE.DirectionalLight(0xffe4c4, 0.8);
        fillLight.position.set(5, 4, -3);
        scene.add(fillLight);

        environmentRoot = makeClassroom(THREE);
        scene.add(environmentRoot);
        const charactersRoot = new THREE.Group();
        charactersRoot.name = 'SBA Characters';
        scene.add(charactersRoot);
        const propsRoot = new THREE.Group();
        propsRoot.name = 'SBA Props';
        scene.add(propsRoot);
        characterRoot = makeFallbackTeacher(THREE);
        characterRoot.name = 'Built-in SBA teacher';
        charactersRoot.add(characterRoot);
        controls = new OrbitControls(camera, renderer.domElement);
        controls.target.set(0, 1.2, 0);
        controls.enableDamping = true;
        controls.dampingFactor = 0.06;
        controls.enabled = false;
        clock = new THREE.Clock();

        const actorMap = new Map([['teacher1', { id: 'teacher1', name: 'Built-in SBA teacher', group: characterRoot, mixer: null, rigController: null, blinkTargets: [], builtIn: true }]]);
        const runtime = { THREE, scene, camera, renderer, controls, loader: new GLTFLoader(), characterRoot, environmentRoot, charactersRoot, propsRoot, actorMap, propMap: new Map(), mixers: [], project: INITIAL_PROJECT, backgroundTexture: null };
        runtimeRef.current = runtime;
        setCharacterReady(true);
        setStatus('3D scene ready. Upload a GLB character or environment, or use the built-in teacher and classroom.');

        const resize = () => {
          if (!hostRef.current || !runtimeRef.current) return;
          const width = Math.max(320, hostRef.current.clientWidth);
          const height = Math.max(180, hostRef.current.clientHeight);
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
          renderer.setSize(width, height);
        };
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(hostRef.current);

        const render = () => {
          if (disposed) return;
          const now = performance.now();
          const playback = playbackRef.current;
          if (playback.playing) {
            const totalDuration = projectDuration(runtime.project);
            const next = Math.min(totalDuration, (now - playback.start) / 1000);
            playback.elapsed = next;
            const delta = Math.min(clock.getDelta(), 0.05);
            const blinkPhase = next % 3.7;
            const blink = blinkPhase < 0.16 ? Math.sin((blinkPhase / 0.16) * Math.PI) : 0;
            runtime.actorMap.forEach((entry) => entry.blinkTargets?.forEach(({ mesh, index }) => { mesh.morphTargetInfluences[index] = blink; }));
            if (runtime.characterRoot?.userData?.sbaFallback) {
              const t = next;
              runtime.characterRoot.position.y = Math.sin(t * 2.1) * 0.025;
              runtime.characterRoot.userData.leftArm.rotation.z = Math.sin(t * 1.3) * 0.035;
              runtime.characterRoot.userData.rightArm.rotation.z = -0.15 - Math.max(0, Math.sin((t - 4) * Math.PI / 4)) * 0.45;
              runtime.characterRoot.userData.head.rotation.x = t > 8 && t < 12 ? Math.sin((t - 8) * Math.PI) * 0.08 : 0;
            }
            const active = sceneAtTime(runtime.project, next);
            const activeScene = active.scene;
            const sceneState = evaluateScene(runtime.project, activeScene, active.local);
            sceneState.cast.forEach((member) => {
              const actor = runtime.actorMap.get(member.charId);
              if (actor) {
                applyActorSceneState(actor.group, member);
                if (actor.rigController) driveCharacter(actor.rigController, activeScene, member, active.local, delta, actor.mixer);
              }
            });
            (activeScene.props || []).forEach((sceneProp) => {
              const prop = runtime.propMap.get(sceneProp.propId);
              if (!prop) return;
              prop.group.position.set(Number(sceneProp.x) || 0, Number(sceneProp.y) || 0, Number(sceneProp.z) || 0);
              prop.group.rotation.y = Number(sceneProp.rotationY) || 0;
              prop.group.scale.setScalar(Number(sceneProp.scale) || 1);
            });
            if (!inspectRef.current) {
              const directed = sceneState.camera;
              const strength = orbitStrengthRef.current;
              camera.position.set(
                directed.target.x + (directed.pos.x - directed.target.x) * strength,
                directed.target.y + (directed.pos.y - directed.target.y) * strength,
                directed.target.z + (directed.pos.z - directed.target.z) * strength,
              );
              camera.fov = clamp(50 / (directed.focal || 1), 28, 72);
              camera.updateProjectionMatrix();
              camera.lookAt(directed.target.x, directed.target.y, directed.target.z);
            }
            if (now - (playback.lastUi || 0) > 90) {
              playback.lastUi = now;
              setElapsed(next);
            }
            if (next >= totalDuration) {
              playback.playing = false;
              setPlaying(false);
              setElapsed(totalDuration);
              if (playback.recording && recorderRef.current?.state === 'recording') recorderRef.current.stop();
              else setStatus('Canonical SBA scene timeline preview complete.');
            }
          } else {
            const delta = Math.min(clock.getDelta(), 0.05);
            runtime.mixers.forEach((entry) => entry.mixer.update(delta));
          }
          runtime.controls.enabled = inspectRef.current && !playback.playing;
          if (runtime.controls.enabled) runtime.controls.update();
          renderer.render(scene, camera);
          rafRef.current = requestAnimationFrame(render);
        };
        rafRef.current = requestAnimationFrame(render);
      } catch (error) {
        console.error('SBA 3D renderer failed to initialize:', error);
        setStatus('Could not initialize the local 3D renderer. Check WebGL support and refresh the page.');
      }
    };

    boot();
    return () => {
      disposed = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      resizeObserver?.disconnect();
      const runtime = runtimeRef.current;
      runtime?.controls?.dispose?.();
      disposeObject(runtime?.scene);
      runtime?.renderer?.dispose?.();
      objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrlsRef.current = [];
      runtimeRef.current = null;
    };
  }, []);

  const loadCharacter = useCallback(async (file, persist = true, existingAssetId = null) => {
    const runtime = runtimeRef.current;
    if (!runtime || !file) return;
    if (!file.name.toLowerCase().endsWith('.glb')) {
      setStatus('For reliable offline loading, use a self-contained .glb character file.');
      return;
    }
    setStatus('Loading 3D character locally…');
    try {
      const url = rememberUrl(file);
      const gltf = await runtime.loader.loadAsync(url);
      const model = gltf.scene;
      const actorId = 'actor-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36));
      const fit = fitGLTFModel(runtime.THREE, model, { targetHeight: 2.7 });
      const rig = inspectGLTFModel(model, gltf.animations);
      const cloudAsset = await uploadCloudAnimationAsset(file, 'character');
      const blinkTargets = [];
      model.traverse((node) => {
        if (!node.isMesh) return;
        node.castShadow = true;
        node.receiveShadow = true;
        if (node.morphTargetDictionary && node.morphTargetInfluences) {
          Object.entries(node.morphTargetDictionary).forEach(([name, index]) => {
            if (/blink|eye.?close/i.test(name)) blinkTargets.push({ mesh: node, index });
          });
        }
      });
      const actorX = runtime.actorMap.size === 1 ? -2.4 : (runtime.actorMap.size - 1) * 1.8;
      const actorGroup = createActorContainer(runtime.THREE, model, { id: actorId, name: file.name, x: actorX });
      runtime.charactersRoot.add(actorGroup);
      const mixer = gltf.animations?.length ? new runtime.THREE.AnimationMixer(model) : null;
      if (mixer) runtime.mixers.push({ id: actorId, mixer });
      let assetId = existingAssetId;
      let savedNote = '';
      if (persist) {
        try {
          assetId = await saveLocalAnimationAsset({ kind: 'character', name: file.name, blob: file });
          await refreshAssetLists();
          savedNote = ' Saved in this browser’s SBA character library.';
        } catch (storageError) {
          console.warn('Could not save character to local library:', storageError);
        }
      }
      const rigController = createRigController(model, gltf.animations || []);
      runtime.actorMap.set(actorId, { id: actorId, name: file.name, group: actorGroup, mixer, rigController, blinkTargets, rig, fit, builtIn: false, assetId });
      runtime.project = normalizeProject({
        ...runtime.project,
        characters: [...runtime.project.characters, { id: actorId, name: file.name, assetId, assetKind: 'character', assetPath: cloudAsset.assetPath, assetBucket: cloudAsset.assetBucket }],
        scenes: runtime.project.scenes.map((scene, index) => index === 0 ? {
          ...scene,
          cast: [...scene.cast, { charId: actorId, x: actorX, z: 0, facing: 1 }],
        } : scene),
      });
      setProject(runtime.project);
      setSelectedCharacterId(actorId);
      setLoadedCharacters([...runtime.actorMap.values()].filter((entry) => !entry.builtIn).map(({ id, name, rig: modelRig }) => ({ id, name, rig: modelRig })));
      setModelDetails({ name: file.name, rig, fit });
      setCharacterName((runtime.actorMap.size - 1) + ' imported character(s) + SBA teacher');
      setCharacterReady(true);
      setStatus(file.name + ' added as a separate 3D character. ' + rig.bones.length + ' bones, ' + rig.animationClips.length + ' animation clips, ' + rig.morphTargets.length + ' morph targets.' + savedNote);
    } catch (error) {
      console.error('Character GLB load failed:', error);
      setStatus('Character could not be loaded. Check that the GLB is valid and contains its resources.');
    }
  }, [refreshAssetLists]);

  const loadEnvironment = useCallback(async (file, persist = true, existingAssetId = null) => {
    const runtime = runtimeRef.current;
    if (!runtime || !file) return;
    if (!file.name.toLowerCase().endsWith('.glb')) {
      setStatus('For reliable offline loading, use a self-contained .glb environment file.');
      return;
    }
    setStatus('Loading 3D environment locally…');
    try {
      const url = rememberUrl(file);
      const gltf = await runtime.loader.loadAsync(url);
      const model = gltf.scene;
      const fit = fitGLTFModel(runtime.THREE, model, { maxDimension: 14 });
      const cloudAsset = await uploadCloudAnimationAsset(file, 'environment');
      runtime.environmentFit = fit;
      model.traverse((node) => {
        if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; }
      });
      if (runtime.environmentRoot) {
        runtime.scene.remove(runtime.environmentRoot);
        disposeObject(runtime.environmentRoot);
      }
      runtime.environmentRoot = model;
      runtime.scene.add(model);
      runtime.project = normalizeProject({ ...runtime.project, scenes: runtime.project.scenes.map((scene, index) => index === 0 ? { ...scene, environment: { ...scene.environment, assetName: file.name, assetId: existingAssetId || cloudAsset.assetPath, assetPath: cloudAsset.assetPath, assetBucket: cloudAsset.assetBucket } } : scene) });
      setProject(runtime.project);
      setEnvironmentName(file.name);
      let savedNote = '';
      if (persist) {
        try {
          const assetId = await saveLocalAnimationAsset({ kind: 'environment', name: file.name, blob: file });
          runtime.project = normalizeProject({ ...runtime.project, scenes: runtime.project.scenes.map((scene, index) => index === 0 ? { ...scene, environment: { ...scene.environment, assetId } } : scene) });
          setProject(runtime.project);
          await refreshAssetLists();
          savedNote = ' Saved in this browser’s SBA environment library.';
        } catch (storageError) {
          console.warn('Could not save environment to local library:', storageError);
        }
      }
      setStatus('3D environment loaded. Adjust the model origin/scale in your source file if the framing is not ideal.' + savedNote);
    } catch (error) {
      console.error('Environment GLB load failed:', error);
      setStatus('Environment could not be loaded. Check that the GLB is valid and contains its resources.');
    }
  }, [refreshAssetLists]);

  const loadProp = useCallback(async (file, persist = true, existingAssetId = null) => {
    const runtime = runtimeRef.current;
    if (!runtime || !file) return;
    if (!file.name.toLowerCase().endsWith('.glb')) {
      setStatus('Props must be self-contained .glb files.');
      return;
    }
    setStatus('Loading 3D prop locally…');
    try {
      const url = rememberUrl(file);
      const gltf = await runtime.loader.loadAsync(url);
      const model = gltf.scene;
      const fit = fitGLTFModel(runtime.THREE, model, { targetHeight: 1.2 });
      const cloudAsset = await uploadCloudAnimationAsset(file, 'prop');
      model.traverse((node) => {
        if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; }
      });
      const propId = 'prop-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36));
      const x = (runtime.propMap.size % 3) * 1.4 - 1.4;
      const z = 1.5 + Math.floor(runtime.propMap.size / 3) * 1.2;
      const propGroup = createPropContainer(runtime.THREE, model, { id: propId, name: file.name, x, y: 0, z });
      runtime.propsRoot.add(propGroup);
      let assetId = existingAssetId;
      let savedNote = '';
      if (persist) {
        try {
          assetId = await saveLocalAnimationAsset({ kind: 'prop', name: file.name, blob: file });
          await refreshAssetLists();
          savedNote = ' Saved in this browser’s prop library.';
        } catch (storageError) {
          console.warn('Could not save prop to local library:', storageError);
        }
      }
      runtime.propMap.set(propId, { id: propId, name: file.name, group: propGroup, assetId, fit });
      runtime.project = normalizeProject({
        ...runtime.project,
        props: [...runtime.project.props, { id: propId, name: file.name, assetId, assetKind: 'prop', assetPath: cloudAsset.assetPath, assetBucket: cloudAsset.assetBucket }],
        scenes: runtime.project.scenes.map((scene, index) => index === 0 ? {
          ...scene,
          props: [...scene.props, { propId, x, y: 0, z, rotationY: 0, scale: 1 }],
        } : scene),
      });
      setProject(runtime.project);
      setLoadedProps([...runtime.propMap.values()].map(({ id, name }) => ({ id, name })));
      setStatus(file.name + ' added to the scene as a reusable 3D prop.' + savedNote);
    } catch (error) {
      console.error('Prop GLB load failed:', error);
      setStatus('Prop could not be loaded. Check that the GLB is valid and self-contained.');
    }
  }, [refreshAssetLists]);

  const useSavedAsset = async (id, kind) => {
    try {
      const saved = await getLocalAnimationAsset(id);
      if (!saved) { setStatus('That saved asset is no longer available in this browser.'); return; }
      const file = new File([saved.blob], saved.name, { type: saved.mimeType || 'model/gltf-binary' });
      if (kind === 'character') await loadCharacter(file, false, id);
      else if (kind === 'prop') await loadProp(file, false, id);
      else await loadEnvironment(file, false, id);
    } catch (error) {
      setStatus('Could not reopen this saved asset. Browser storage may have been cleared.');
    }
  };

  const addActionCue = () => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const at = Number(newActionAt);
    const dur = Number(newActionDuration);
    if (!Number.isFinite(at) || !Number.isFinite(dur) || at < 0 || dur <= 0 || at + dur > runtime.project.scenes[0].duration) {
      setStatus('Action cue must fit inside the scene duration.');
      return;
    }
    const cue = { id: 'cue-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36)), charId: selectedCharacterId, do: newAction, at, dur, ease: 'easeInOut' };
    if (newAction === 'expression') cue.expression = newExpression;
    runtime.project = normalizeProject({ ...runtime.project, scenes: runtime.project.scenes.map((scene, index) => index === 0 ? { ...scene, actions: [...scene.actions, cue].sort((a, b) => a.at - b.at) } : scene) });
    setProject(runtime.project);
    setStatus('Added ' + newAction + ' cue to the character timeline.');
  };

  const removeActionCue = (cueId) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.project = normalizeProject({ ...runtime.project, scenes: runtime.project.scenes.map((scene, index) => index === 0 ? { ...scene, actions: scene.actions.filter((cue) => cue.id !== cueId) } : scene) });
    setProject(runtime.project);
  };

  const removeCharacter = (id) => {
    const runtime = runtimeRef.current;
    const actor = runtime?.actorMap.get(id);
    if (!runtime || !actor || actor.builtIn) return;
    actor.mixer?.stopAllAction?.();
    runtime.mixers = runtime.mixers.filter((entry) => entry.id !== id);
    runtime.charactersRoot.remove(actor.group);
    disposeObject(actor.group);
    runtime.actorMap.delete(id);
    if (selectedCharacterId === id) setSelectedCharacterId('teacher1');
    runtime.project = normalizeProject({
      ...runtime.project,
      characters: runtime.project.characters.filter((character) => character.id !== id),
      scenes: runtime.project.scenes.map((scene) => ({
        ...scene,
        cast: scene.cast.filter((member) => member.charId !== id),
        actions: scene.actions.filter((action) => action.charId !== id),
      })),
    });
    setProject(runtime.project);
    setLoadedCharacters([...runtime.actorMap.values()].filter((entry) => !entry.builtIn).map(({ id: actorId, name, rig }) => ({ id: actorId, name, rig })));
    setCharacterName((runtime.actorMap.size - 1) + ' imported character(s) + SBA teacher');
    setStatus('Character removed from this scene. Its saved library asset remains available for reuse.');
  };

  const removeProp = (id) => {
    const runtime = runtimeRef.current;
    const prop = runtime?.propMap.get(id);
    if (!runtime || !prop) return;
    runtime.propsRoot.remove(prop.group);
    disposeObject(prop.group);
    runtime.propMap.delete(id);
    runtime.project = normalizeProject({
      ...runtime.project,
      props: runtime.project.props.filter((item) => item.id !== id),
      scenes: runtime.project.scenes.map((scene) => ({ ...scene, props: scene.props.filter((item) => item.propId !== id) })),
    });
    setProject(runtime.project);
    setLoadedProps([...runtime.propMap.values()].map(({ id: propId, name }) => ({ id: propId, name })));
    setStatus('Prop removed from this scene. Its saved library asset remains available for reuse.');
  };

  const loadBackground = useCallback((file) => {
    const runtime = runtimeRef.current;
    if (!runtime || !file) return;
    const url = rememberUrl(file);
    new runtime.THREE.TextureLoader().load(url, (texture) => {
      texture.colorSpace = runtime.THREE.SRGBColorSpace;
      if (runtime.backgroundTexture) runtime.backgroundTexture.dispose();
      runtime.backgroundTexture = texture;
      runtime.scene.background = texture;
      setEnvironmentName(file.name + ' (image background)');
      setStatus('Image background loaded locally. The 3D character and camera remain fully interactive.');
    }, undefined, () => setStatus('Could not read this image background.'));
  }, []);

  const queueMP4 = async () => {
    const renderProject = runtimeRef.current?.project || project;
    if (!renderProject?.scenes?.length) { setStatus('Create a scene before queueing an MP4 render.'); return; }
    setQueueing(true);
    setStatus('Uploading the project references and queueing the production MP4 render…');
    try {
      const response = await fetch('/api/admin/character-animation', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: renderProject.title || 'Camera-directed 3D animation', project: renderProject }),
      });
      const result = await response.json();
      if (!response.ok || !result.id) throw new Error(result.error || 'The render could not be queued.');
      setStatus('Production MP4 queued: ' + result.id + '. The worker will stage the GLB assets and render the same project timeline.');
    } catch (error) {
      setStatus(error.message || 'Could not queue the production MP4.');
    } finally { setQueueing(false); }
  };

  const play = () => {
    const playback = playbackRef.current;
    playback.elapsed = 0;
    playback.start = performance.now();
    playback.playing = true;
    playback.recording = false;
    playback.lastUi = 0;
    inspectRef.current = false;
    setInspect(false);
    setElapsed(0);
    setPlaying(true);
    setStatus('Canonical project scene, character placements and camera directives are playing…');
  };

  const record = () => {
    const runtime = runtimeRef.current;
    if (!runtime?.renderer?.domElement?.captureStream || typeof MediaRecorder === 'undefined') {
      setStatus('This browser does not support local WebM recording. Try the latest Chrome.');
      return;
    }
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mime) { setStatus('No supported browser video format was found.'); return; }
    const stream = runtime.renderer.domElement.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8000000 });
    chunksRef.current = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mime });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'sba-camera-directed-3d.webm';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      stream.getTracks().forEach((track) => track.stop());
      playbackRef.current.recording = false;
      setRecording(false);
      setPlaying(false);
      setStatus('Your 3D camera-directed video has been downloaded as WebM.');
    };
    recorderRef.current = recorder;
    recorder.start(250);
    playbackRef.current.elapsed = 0;
    playbackRef.current.start = performance.now();
    playbackRef.current.playing = true;
    playbackRef.current.recording = true;
    playbackRef.current.lastUi = 0;
    inspectRef.current = false;
    setInspect(false);
    setElapsed(0);
    setPlaying(true);
    setRecording(true);
    setStatus('Recording locally at 30 FPS. Keep this browser tab open until export finishes.');
  };

  const reset = () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    playbackRef.current.playing = false;
    playbackRef.current.recording = false;
    playbackRef.current.elapsed = 0;
    setPlaying(false);
    setRecording(false);
    setElapsed(0);
    setStatus('Preview reset.');
  };

  const toggleInspect = () => {
    inspectRef.current = !inspectRef.current;
    setInspect(inspectRef.current);
    setStatus(inspectRef.current ? 'Inspection mode: drag to orbit around the 3D character. Press again to return to the directed camera.' : 'Directed camera mode restored.');
  };

  const updateOrbit = (value) => {
    orbitStrengthRef.current = value;
    setOrbitStrength(value);
  };

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-[.25em] text-blue-600">SBA ANIMATION LAB · 3D FOUNDATION</p>
          <h1 className="mt-2 text-3xl font-black text-slate-900 sm:text-4xl">Camera-Directed 3D Animation</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-600">Load reusable 3D characters and environments, direct the camera by time, preview locally, and queue a production MP4 render. No paid video-generation API.</p>
        </div>
        <span className="w-fit rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">THREE.JS · LOCAL RENDER</span>
      </header>

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-slate-950 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3 text-white">
          <div className="text-sm font-bold">Interactive 3D scene <span className="ml-2 font-normal text-slate-400">16:9 · 30 FPS capture</span></div>
          <div className="font-mono text-sm text-slate-300">{elapsed.toFixed(1)}s / {projectDuration(project).toFixed(1)}s</div>
        </div>
        <div className="h-[300px] bg-black sm:h-[480px] lg:h-[560px]">
          <div ref={hostRef} className="h-full w-full" />
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-white/10 p-4">
          <button onClick={play} disabled={playing || recording || !characterReady} className="rounded-xl bg-yellow-400 px-5 py-3 text-sm font-black text-slate-950 hover:bg-yellow-300 disabled:opacity-50">▶ Play project timeline</button>
          <button onClick={record} disabled={playing || recording || !characterReady} className="rounded-xl bg-emerald-500 px-5 py-3 text-sm font-black text-white hover:bg-emerald-400 disabled:opacity-50">⬇ Record WebM</button>
          <button onClick={queueMP4} disabled={queueing || playing || !characterReady} className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-black text-white hover:bg-blue-500 disabled:opacity-50">{queueing ? "Queueing…" : "Render production MP4"}</button>
          <button onClick={toggleInspect} disabled={playing || recording} className="rounded-xl border border-white/20 px-4 py-3 text-sm font-bold text-white hover:bg-white/10 disabled:opacity-50">{inspect ? 'Return to directed camera' : 'Inspect 360°'}</button>
          <button onClick={reset} className="rounded-xl border border-white/20 px-4 py-3 text-sm font-bold text-white hover:bg-white/10">Reset</button>
          <span className="min-w-[220px] flex-1 text-xs text-slate-400">{status}</span>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-black text-slate-900">Reusable character</h2>
          <p className="mt-1 text-xs text-slate-500">Current: {characterName}</p>
          <label className="mt-4 flex cursor-pointer items-center justify-center rounded-xl border-2 border-dashed border-blue-200 bg-blue-50 p-5 text-center text-sm font-bold text-blue-900 hover:bg-blue-100">
            <span>＋ Load a 3D character (.glb)<input type="file" accept=".glb,model/gltf-binary" className="sr-only" onChange={(event) => loadCharacter(event.target.files?.[0])} /></span>
          </label>
          {characterAssets.length > 0 && <select aria-label="Saved characters" defaultValue="" onChange={(event) => event.target.value && useSavedAsset(event.target.value, 'character')} className="mt-3 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"><option value="">Open a saved character from this browser…</option>{characterAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select>}
          {loadedCharacters.length > 0 && <div className="mt-3 space-y-2">{loadedCharacters.map((actor) => <div key={actor.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs"><span className="min-w-0 truncate font-semibold text-slate-700">{actor.name} <span className="font-normal text-slate-400">· {actor.rig.bones.length} bones · {actor.rig.animationClips.length} clips</span></span><button onClick={() => removeCharacter(actor.id)} className="shrink-0 font-bold text-rose-600">Remove</button></div>)}</div>}
          {modelDetails && <p className="mt-2 text-[11px] text-slate-500">Last model: {modelDetails.fit.height.toFixed(2)} scene units high · {modelDetails.rig.meshes.length} meshes · {modelDetails.rig.morphTargets.length} morph targets</p>}
          <p className="mt-2 text-xs leading-5 text-slate-500">Each imported GLB is added as a separate character; it no longer replaces the previous character. The browser library stores reusable source files locally. Embedded clips are played independently.</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-black text-slate-900">Environment library</h2>
          <p className="mt-1 text-xs text-slate-500">Current: {environmentName}</p>
          <label className="mt-4 flex cursor-pointer items-center justify-center rounded-xl border-2 border-dashed border-emerald-200 bg-emerald-50 p-5 text-center text-sm font-bold text-emerald-900 hover:bg-emerald-100">
            <span>＋ Load a 3D environment (.glb)<input type="file" accept=".glb,model/gltf-binary" className="sr-only" onChange={(event) => loadEnvironment(event.target.files?.[0])} /></span>
          </label>
          <label className="mt-3 flex cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-sm font-bold text-slate-700 hover:bg-slate-100">
            <span>＋ Or use a background image<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => loadBackground(event.target.files?.[0])} /></span>
          </label>
          {environmentAssets.length > 0 && <select aria-label="Saved environments" defaultValue="" onChange={(event) => event.target.value && useSavedAsset(event.target.value, 'environment')} className="mt-3 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"><option value="">Open a saved environment from this browser…</option>{environmentAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select>}
          <p className="mt-2 text-xs leading-5 text-slate-500">Use GLB for real 3D sets. A JPG, PNG or WebP can be used as a simple backdrop. GLB files are saved locally in this browser for reuse, not uploaded to a third party.</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-black text-slate-900">Reusable 3D props</h2>
          <p className="mt-1 text-xs text-slate-500">Import objects that characters can interact with in later directing phases.</p>
          <label className="mt-4 flex cursor-pointer items-center justify-center rounded-xl border-2 border-dashed border-amber-200 bg-amber-50 p-5 text-center text-sm font-bold text-amber-900 hover:bg-amber-100"><span>＋ Load a 3D prop (.glb)<input type="file" accept=".glb,model/gltf-binary" className="sr-only" onChange={(event) => loadProp(event.target.files?.[0])} /></span></label>
          {propAssets.length > 0 && <select aria-label="Saved props" defaultValue="" onChange={(event) => event.target.value && useSavedAsset(event.target.value, 'prop')} className="mt-3 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"><option value="">Open a saved prop from this browser…</option>{propAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select>}
          {loadedProps.length > 0 && <div className="mt-3 space-y-2">{loadedProps.map((prop) => <div key={prop.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"><span className="truncate font-semibold text-slate-700">{prop.name}</span><button onClick={() => removeProp(prop.id)} className="font-bold text-rose-600">Remove</button></div>)}</div>}
          <p className="mt-2 text-xs leading-5 text-slate-500">Props are separate scene objects with their own transform records. Their source GLB files remain reusable locally and in shared Storage.</p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-black text-slate-900">Character action timeline</h2><p className="mt-1 text-xs text-slate-500">Add timed gestures and facial-expression cues to each character.</p></div><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-800">{project.scenes[0]?.actions.length || 0} cues</span></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-xs font-bold text-slate-600">Character<select value={selectedCharacterId} onChange={(event) => setSelectedCharacterId(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm">{project.characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}</select></label>
          <label className="text-xs font-bold text-slate-600">Action<select value={newAction} onChange={(event) => setNewAction(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm">{CHARACTER_ACTIONS.filter((action) => action !== 'idle').map((action) => <option key={action} value={action}>{action}</option>)}</select></label>
          {newAction === 'expression' && <label className="text-xs font-bold text-slate-600">Expression<select value={newExpression} onChange={(event) => setNewExpression(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm">{CHARACTER_EXPRESSIONS.map((expression) => <option key={expression} value={expression}>{expression}</option>)}</select></label>}
          <label className="text-xs font-bold text-slate-600">Start (seconds)<input type="number" min="0" max={projectDuration(project)} step="0.1" value={newActionAt} onChange={(event) => setNewActionAt(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm" /></label>
          <label className="text-xs font-bold text-slate-600">Duration (seconds)<input type="number" min="0.2" max={projectDuration(project)} step="0.1" value={newActionDuration} onChange={(event) => setNewActionDuration(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm" /></label>
          <button onClick={addActionCue} className="self-end rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-black text-white hover:bg-blue-600">＋ Add cue</button>
        </div>
        <div className="mt-4 space-y-2">{project.scenes[0]?.actions.length ? project.scenes[0].actions.map((cue) => <div key={cue.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"><span className="font-bold text-slate-800">{project.characters.find((character) => character.id === cue.charId)?.name || cue.charId} · {cue.do}{cue.expression ? ' (' + cue.expression + ')' : ''}</span><span className="font-mono text-slate-500">{Number(cue.at).toFixed(1)}s → {(Number(cue.at) + Number(cue.dur)).toFixed(1)}s</span><button onClick={() => removeActionCue(cue.id)} className="font-bold text-rose-600">Remove</button></div>) : <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No action cues yet. Add a wave, walk, point, expression or other gesture.</p>}</div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-black text-slate-900">Camera director</h2>
          <label className="mt-4 flex items-center justify-between text-sm font-bold text-slate-700"><span>Orbit strength</span><span>{orbitStrength.toFixed(1)}×</span></label>
          <input aria-label="Camera orbit strength" type="range" min="0.5" max="1.6" step="0.1" value={orbitStrength} onChange={(event) => updateOrbit(Number(event.target.value))} className="mt-3 w-full accent-blue-700" />
          <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {INITIAL_PROJECT.scenes[0].camera.map((shot, index) => <div key={shot.id || index} className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-center"><div className="text-xs font-black text-blue-700">{shot.at}s</div><div className="mt-1 text-[11px] font-semibold leading-4 text-slate-700">{shot.shot} shot</div></div>)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-black text-slate-900">Rendering and privacy</h2>
          <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-600">
            <li>• Three.js and GLTFLoader run locally in the SBASkills page.</li>
            <li>• Imported GLB files remain in the local library and are uploaded to the shared SBA lesson-videos Storage bucket for queued production renders.</li>
            <li>• Camera movement and character placement are evaluated from the shared canonical SBA project schema.</li>
            <li>• Multiple GLB characters and props can coexist in one scene; imported character clips use independent animation mixers.</li>
            <li>• WebM capture remains a local preview/export fallback; production MP4 renders run through the Remotion worker.</li>
            <li>• Common humanoid GLB bone names are mapped automatically; unsupported rigs can use embedded clips or remain in a neutral pose.</li>
            <li>• Timed procedural gestures and morph-target facial expressions are available in the project timeline.</li>
          </ul>
        </div>
      </section>
    </main>
  );
}
