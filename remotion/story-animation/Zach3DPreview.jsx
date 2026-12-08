'use client';

import React, {useEffect, useRef} from 'react';
import {useCurrentFrame, useVideoConfig} from 'remotion';
import * as THREE from 'three';
import {makeHuman} from './zach3d/human.js';
import {ikArm, V} from './zach3d/anim.js';

function labelTexture(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0,0,512,128);
  ctx.font = '900 64px Arial';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8fafc'; ctx.shadowColor = '#38bdf8'; ctx.shadowBlur = 18;
  ctx.fillText(text,256,64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function Zach3DPreview() {
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({canvas, antialias:true, alpha:false, powerPreference:'low-power'});
    } catch (error) {
      canvas.dataset.error = 'WebGL is unavailable in this browser.';
      return;
    }
    renderer.setPixelRatio(1);
    renderer.setSize(720,1280,false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#9bbbd5');
    scene.fog = new THREE.Fog('#9bbbd5',10,24);
    const camera = new THREE.PerspectiveCamera(34,720/1280,0.05,100);
    camera.position.set(4.2,2.5,7.4);
    camera.lookAt(0,1.2,0);

    scene.add(new THREE.HemisphereLight(0xd9edff,0x435064,2.0));
    const key = new THREE.DirectionalLight(0xffe6c4,3.4);
    key.position.set(-4,8,5); key.castShadow=true; key.shadow.mapSize.set(1024,1024); scene.add(key);
    const rim = new THREE.DirectionalLight(0x73c8ff,2.2); rim.position.set(4,4,-5); scene.add(rim);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40,40),new THREE.MeshStandardMaterial({color:'#526b80',roughness:.86}));
    floor.rotation.x=-Math.PI/2; floor.position.y=-.03; floor.receiveShadow=true; scene.add(floor);
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(2.5,2.8,.22,96),new THREE.MeshStandardMaterial({color:'#23364c',metalness:.45,roughness:.35}));
    stage.position.set(0,.08,0); stage.castShadow=true; stage.receiveShadow=true; scene.add(stage);
    const rimRing = new THREE.Mesh(new THREE.TorusGeometry(2.55,.025,10,96),new THREE.MeshStandardMaterial({color:'#f6c945',metalness:.7,roughness:.24,emissive:'#6b4c09'}));
    rimRing.rotation.x=Math.PI/2; rimRing.position.y=.2; scene.add(rimRing);

    const human = makeHuman('vest');
    human.root.position.set(-.78,.2,.18);
    human.root.scale.setScalar(1.3);
    scene.add(human.root);

    const planetGroup = new THREE.Group();
    planetGroup.position.set(1.05,1.72,-.05);
    scene.add(planetGroup);
    const saturn = new THREE.Mesh(new THREE.SphereGeometry(.48,64,48),new THREE.MeshPhysicalMaterial({color:'#dcae72',roughness:.62,metalness:.05}));
    saturn.castShadow=true; saturn.receiveShadow=true; planetGroup.add(saturn);
    const ring = new THREE.Mesh(new THREE.RingGeometry(.62,.98,96),new THREE.MeshStandardMaterial({color:'#e8d3a7',side:THREE.DoubleSide,metalness:.15,roughness:.7,transparent:true,opacity:.9}));
    ring.rotation.x=-.32; ring.rotation.y=.15; planetGroup.add(ring);
    const orbit = new THREE.Mesh(new THREE.TorusGeometry(1.35,.009,8,128),new THREE.MeshBasicMaterial({color:'#c7e8fa',transparent:true,opacity:.65}));
    orbit.rotation.x=Math.PI/2.7; orbit.position.copy(planetGroup.position); scene.add(orbit);
    const moons = [];
    for(let i=0;i<3;i++){
      const moon=new THREE.Mesh(new THREE.SphereGeometry(.075+i*.018,24,16),new THREE.MeshStandardMaterial({color:['#8fd4ef','#f1c77c','#b6a6ed'][i],roughness:.5}));
      scene.add(moon); moons.push(moon);
    }
    const title = new THREE.Mesh(new THREE.PlaneGeometry(1.5,.36),new THREE.MeshBasicMaterial({map:labelTexture('SATURN'),transparent:true,depthWrite:false}));
    title.position.set(1.08,2.55,.05); scene.add(title);

    stageRef.current={renderer,scene,camera,human,planetGroup,moons,orbit,title};
    return ()=>{
      stageRef.current=null;
      scene.traverse(obj=>{if(obj.geometry)obj.geometry.dispose();if(obj.material){const ms=Array.isArray(obj.material)?obj.material:[obj.material];ms.forEach(m=>{if(m.map)m.map.dispose();m.dispose();});}});
      renderer.dispose();
    };
  },[]);

  useEffect(()=>{
    const s=stageRef.current;
    if(!s)return;
    const t=frame/fps;
    const {renderer,scene,camera,human,planetGroup,moons,orbit,title}=s;
    human.root.position.y=.2+Math.sin(t*2.1)*.025;
    human.root.rotation.y=-.12+Math.sin(t*.55)*.06;
    human.setPose({
      chest:[Math.sin(t*1.8)*.035,0,-.04],
      neck:[0,Math.sin(t*.8)*.08,0],
      head:[Math.sin(t*1.5)*.035,Math.sin(t*.7)*.06,Math.sin(t*1.2)*.025],
      lSh:[-.18,0,.32+Math.sin(t*2.5)*.12], lEl:[-.55,0,.12],
      rSh:[-.18,0,-.18], rEl:[-.32,0,-.08],
      lHip:[0,0,.025],rHip:[0,0,-.025]
    });
    human.setMouth(.18+.2*(.5+.5*Math.sin(t*7)));
    const target=V(1.05,1.85,-.05);
    ikArm(human,'l',target,V(-.3,1.8,1.1),V(0,0,1));
    planetGroup.rotation.y=t*.24;
    moons.forEach((moon,i)=>{
      const a=t*(.6+i*.16)+i*Math.PI*2/3;
      const r=.78+i*.2;
      moon.position.set(1.05+Math.cos(a)*r,1.72+Math.sin(a*1.7)*.08,-.05+Math.sin(a)*r*.58);
    });
    orbit.rotation.z=t*.12;
    title.lookAt(camera.position);
    camera.position.set(4.2+Math.sin(t*.28)*.18,2.5+Math.sin(t*.42)*.08,7.4);
    camera.lookAt(.05,1.22,0);
    renderer.render(scene,camera);
  },[frame,fps]);

  return <div style={{width:'100%',aspectRatio:'9/16',background:'#0b1220',position:'relative'}}>
    <canvas ref={canvasRef} style={{width:'100%',height:'100%',display:'block'}} aria-label="Zach-style 3D character animation preview"/>
    <div style={{position:'absolute',left:12,right:12,bottom:14,textAlign:'center',font:'800 clamp(12px,2vw,20px) Arial',letterSpacing:2,color:'white',textShadow:'0 2px 12px #000',pointerEvents:'none'}}>THE SOLAR SYSTEM · 3D EXPLAINER</div>
  </div>;
}

export default Zach3DPreview;
