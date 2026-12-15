import React, {useLayoutEffect, useRef} from 'react';
import {AbsoluteFill, Audio, Sequence, useCurrentFrame, useVideoConfig} from 'remotion';
import * as THREE from 'three';
import {makeHuman} from './zach3d/human.js';

// One distinct 3D prop per scene theme: [geometry, count, layout]
const PROPS = {
  soil: [() => new THREE.DodecahedronGeometry(.28), 9, 'pile'], roots: [() => new THREE.TorusKnotGeometry(.45, .08, 90, 8), 1],
  rain: [() => new THREE.CapsuleGeometry(.04, .2), 30, 'fall'], sprout: [() => new THREE.ConeGeometry(.22, .8, 24), 5, 'row'],
  sunrise: [() => new THREE.SphereGeometry(.55, 48, 32), 1], classroom: [() => new THREE.BoxGeometry(.7, .14, .5), 5, 'stack'],
  city: [() => new THREE.BoxGeometry(.3, 1, .3), 6, 'row'], abstract: [() => new THREE.IcosahedronGeometry(.18), 8, 'orbit'],
};

export function Zach3DVideo({project}) {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const canvas = useRef(null), stage = useRef(null);
  let start = 0, index = 0;
  const frames = project.scenes.map((s) => Math.round(s.duration * fps));
  while (index < frames.length - 1 && frame >= start + frames[index]) start += frames[index++];
  const scene = project.scenes[index], t = (frame - start) / fps;

  useLayoutEffect(() => {
    if (!stage.current) {
      const renderer = new THREE.WebGLRenderer({canvas: canvas.current, antialias: true, preserveDrawingBuffer: true});
      renderer.setSize(width, height, false);
      const world = new THREE.Scene();
      const light = new THREE.DirectionalLight('#ffffff', 2.5); light.position.set(3, 6, 5);
      const floor = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3, .2, 72), new THREE.MeshStandardMaterial({color: project.theme.secondary}));
      floor.position.y = -.1;
      const human = makeHuman('vest'); human.root.position.x = -.8;
      const props = new THREE.Group();
      world.add(new THREE.HemisphereLight('#dbeafe', '#334155', 2), light, floor, human.root, props);
      stage.current = {renderer, world, human, props, camera: new THREE.PerspectiveCamera(38, width / height, .1, 60), visual: null};
    }
    const s = stage.current;
    s.world.background = new THREE.Color(project.theme.background);
    const [geometry, count, layout] = PROPS[scene.visual] || PROPS.abstract;
    if (s.visual !== scene.visual) {
      s.props.children.forEach((m) => { m.geometry.dispose(); m.material.dispose(); });
      s.props.clear();
      for (let i = 0; i < count; i++) s.props.add(new THREE.Mesh(geometry(), new THREE.MeshStandardMaterial({color: project.theme.accent, roughness: .35, metalness: .3})));
      s.visual = scene.visual;
    }
    s.props.children.forEach((m, i) => {
      const a = i / count * Math.PI * 2 + t * .7;
      const pos = layout === 'fall' ? [.3 + (i % 6) * .25, 3 - ((t * 2 + i * .37) % 3), (i % 5) * .2 - .4]
        : layout === 'row' ? [.3 + i * .35, .4 + (i % 3) * .15, 0] : layout === 'stack' ? [1, .2 + i * .17, 0]
        : layout === 'pile' ? [.6 + (i % 3) * .4, .2 + Math.floor(i / 3) * .3, 0]
        : layout === 'orbit' ? [1 + Math.cos(a) * .8, 1.4 + Math.sin(a) * .8, 0] : [1, 1.4 + Math.sin(t) * .1, 0];
      m.position.set(...pos); m.rotation.y = t * .6 + i;
    });
    const {j, root, setMouth} = s.human, wave = Math.sin(t * 7), a = scene.action;
    j.lSh.rotation.set(0, 0, .12); j.rSh.rotation.set(0, 0, -.12); j.head.rotation.set(0, 0, 0);
    if (a === 'wave') j.rSh.rotation.z = -2.5 + wave * .3;
    if (a === 'point') j.rSh.rotation.z = -1.5;
    if (a === 'grow') { j.lSh.rotation.z = 2.4; j.rSh.rotation.z = -2.4; }
    if (a === 'walk') { j.lSh.rotation.x = wave * .6; j.rSh.rotation.x = -wave * .6; }
    j.lHip.rotation.x = a === 'walk' ? -wave * .45 : 0; j.rHip.rotation.x = a === 'walk' ? wave * .45 : 0;
    j.head.rotation.y = a === 'look' ? .7 : Math.sin(t) * .12;
    root.position.y = a === 'bounce' ? Math.abs(Math.sin(t * 5)) * .25 : 0;
    setMouth?.(scene.audio ? Math.abs(Math.sin(t * 11)) * .6 : 0);
    // Shot direction changes each scene: push-in, orbit, low angle.
    const shot = index % 3, far = (width < height ? 9.4 : 6) - (shot === 0 ? Math.min(t * .18, 1.4) : 0);
    const angle = shot === 1 ? -.5 + t * .07 : shot === 2 ? .35 : 0;
    s.camera.position.set(Math.sin(angle) * far, shot === 2 ? .8 : 2.1, Math.cos(angle) * far);
    s.camera.lookAt(0, 1.15, 0);
    s.renderer.render(s.world, s.camera);
  });

  let from = 0;
  return <AbsoluteFill style={{fontFamily: 'Arial', color: project.theme.text, textAlign: 'center'}}>
    <canvas ref={canvas} width={width} height={height} style={{width: '100%', height: '100%'}}/>
    <div style={{position: 'absolute', bottom: '8%', left: 50, right: 50, fontSize: 56, fontWeight: 900, textShadow: '0 4px 18px #000'}}>{scene.caption}</div>
    {project.scenes.map((s, i) => { const at = from; from += frames[i]; return s.audio && <Sequence key={s.id} from={at} durationInFrames={frames[i]}><Audio src={s.audio}/></Sequence>; })}
  </AbsoluteFill>;
}
