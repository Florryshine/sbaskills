import React from "react";
import { AbsoluteFill, Audio, interpolate, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

// Scene narration may be a remote URL (uploaded assets) or a `static:` path
// resolved through the bundle's public dir (worker renders and previews).
const resolveAudioSrc = (src) => (
  typeof src === "string" && src.startsWith("static:")
    ? staticFile(src.slice("static:".length))
    : src
);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b-a)*t;

function Character({action, color, mood, localFrame, duration}) {
  const {fps} = useVideoConfig();
  const t = localFrame / fps;
  const bob = action === "bounce" ? Math.abs(Math.sin(t * 5)) * 22 : action === "walk" ? Math.sin(t * 8) * 9 : Math.sin(t * 2.2) * 3;
  const grow = action === "grow" ? interpolate(localFrame, [0, duration * fps], [0.58, 1.22], {extrapolateRight:"clamp"}) : 1;
  const wave = action === "wave" ? Math.sin(t * 7) * 0.65 : 0;
  const lean = action === "look" ? -0.18 : action === "point" ? 0.16 : 0;
  const face = mood === "happy" || mood === "hope" ? "M-10 4 Q0 15 10 4" : mood === "serious" ? "M-9 8 L9 8" : "M-8 7 Q0 1 8 7";
  return <g transform={`translate(0 ${-bob}) scale(${grow}) rotate(${lean*57})`}>
    <ellipse cx="0" cy="106" rx="49" ry="10" fill="#020617" opacity=".35"/>
    <path d="M-4 22 Q-9 49 -5 75 L5 75 Q9 48 4 22Z" fill={color} stroke="#172033" strokeWidth="5" strokeLinejoin="round"/>
    <path d="M-4 75 L-23 105 M5 75 L24 105" fill="none" stroke={color} strokeWidth="9" strokeLinecap="round"/>
    <path d={`M-4 34 L-34 57 M4 34 L${action==="wave"?28:34} ${action==="wave"?8:57}`} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round"/>
    {action==="wave" && <path d="M28 8 Q45 -5 42 -22" fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"/>}
    {action==="point" && <path d="M34 57 L57 34" fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"/>}
    <circle cx="0" cy="0" r="27" fill={color} stroke="#172033" strokeWidth="5"/>
    <ellipse cx="-9" cy="-2" rx="3.5" ry="5" fill="#172033"/><ellipse cx="9" cy="-2" rx="3.5" ry="5" fill="#172033"/>
    <path d={face} fill="none" stroke="#172033" strokeWidth="3" strokeLinecap="round"/>
    {mood==="wonder" && <path d="M-12 -15 Q-8 -22 -3 -16 M4 -16 Q9 -22 13 -15" fill="none" stroke="#172033" strokeWidth="2.5"/>}
  </g>;
}

function Environment({visual, frame, fps, theme}) {
  const t = frame / fps;
  const drift = (t * 13) % 140;
  return <svg viewBox="0 0 1080 1920" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop stopColor={visual==="sunrise"?"#172554":visual==="soil"||visual==="roots"?"#101827":"#102b45"}/><stop offset="1" stopColor={visual==="soil"||visual==="roots"?"#553b32":"#24718b"}/></linearGradient>
      <radialGradient id="glow"><stop stopColor={theme.accent} stopOpacity=".7"/><stop offset="1" stopColor={theme.accent} stopOpacity="0"/></radialGradient>
    </defs>
    <rect width="1080" height="1920" fill="url(#sky)"/>
    {visual==="sunrise" && <><circle cx="540" cy="680" r="300" fill="url(#glow)"/><circle cx="540" cy="680" r="105" fill={theme.accent}/></>}
    {visual==="soil"||visual==="roots"||visual==="sprout" ? <><path d="M0 980 Q220 900 420 980 T1080 960 V1920 H0Z" fill="#4b342d"/><path d="M0 1110 Q260 1030 500 1120 T1080 1090" stroke="#76503b" strokeWidth="18" fill="none" opacity=".8"/><path d="M0 1400 Q240 1320 500 1400 T1080 1380" stroke="#76503b" strokeWidth="12" fill="none" opacity=".5"/></> : <><path d="M0 1450 Q270 1380 540 1450 T1080 1430 V1920 H0Z" fill="#164e3d"/><path d="M0 1490 Q270 1420 540 1490 T1080 1470" stroke="#4ade80" strokeWidth="10" fill="none" opacity=".5"/></>}
    {visual==="roots" && <g stroke="#c58b58" strokeWidth="13" fill="none" strokeLinecap="round"><path d="M540 930 Q510 1150 430 1300 Q390 1400 330 1480 M540 960 Q570 1170 650 1320 Q700 1400 750 1490 M520 1100 Q460 1190 470 1300"/></g>}
    {visual==="rain" && Array.from({length:42},(_,i)=><path key={i} d={`M${(i*97+drift)%1080} ${(i*137+frame*11)%1920} l-20 56`} stroke="#a5d8ff" strokeWidth="5" opacity=".55" strokeLinecap="round"/>)}
    {visual==="city" && Array.from({length:9},(_,i)=><rect key={i} x={i*130-10} y={1100+(i%3)*95} width="100" height={430-(i%3)*95} rx="8" fill="#1e293b"/> )}
    {visual==="classroom" && <><rect x="90" y="420" width="900" height="720" rx="30" fill="#e2e8f0"/><rect x="170" y="500" width="740" height="500" rx="14" fill="#14532d"/><path d="M240 650 H800 M240 760 H650" stroke="#f8fafc" strokeWidth="16" strokeLinecap="round" opacity=".65"/></>}
    {visual==="abstract" && Array.from({length:12},(_,i)=><circle key={i} cx={540+Math.cos(i*Math.PI/6+t*.2)* (260+i%3*80)} cy={900+Math.sin(i*Math.PI/6+t*.2)*(260+i%3*80)} r={18+i%4*8} fill={i%2?theme.accent:theme.secondary} opacity=".5"/>)}
    {visual==="sprout" && <g transform="translate(540 1060)" stroke="#86efac" strokeWidth="24" fill="none" strokeLinecap="round"><path d="M0 0 Q-8 -180 0 -340"/><path d="M0 -210 Q-180 -360 -240 -220 Q-130 -110 0 -210" fill="#4ade80"/><path d="M0 -290 Q170 -450 250 -310 Q150 -190 0 -290" fill="#22c55e"/></g>}
    {(visual==="soil"||visual==="roots") && Array.from({length:20},(_,i)=><circle key={i} cx={(i*173)%1080} cy={1050+(i*89)%760} r={4+(i%4)*2} fill="#c58b58" opacity=".45"/>)}
  </svg>;
}

function Scene({scene, project, durationFrames, sceneIndex}) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const enter = spring({frame, fps, config:{damping:18, stiffness:90}});
  const fade = interpolate(frame,[0,10,durationFrames-10,durationFrames],[0,1,1,0],{extrapolateLeft:"clamp",extrapolateRight:"clamp"});
  const camera = 1 + Math.sin(frame/fps*.7)*.025;
  const theme = project.theme;
  const char = project.characters[0] || {color:theme.accent};
  return <AbsoluteFill style={{backgroundColor:theme.background, opacity:fade}}>
    <Environment visual={scene.visual} frame={frame} fps={fps} theme={theme}/>
    <AbsoluteFill style={{transform:`scale(${camera}) translateY(${(1-enter)*100}px)`}}>
      <div style={{position:"absolute",top:"9%",left:"8%",right:"8%",textAlign:"center",color:theme.text,fontFamily:"Arial,sans-serif"}}>
        <div style={{fontSize:22,fontWeight:800,letterSpacing:8,opacity:.72}}>SHINEY BRAIN ACADEMY</div>
        <div style={{marginTop:24,fontSize:27,fontWeight:700,color:theme.accent,textTransform:"uppercase",letterSpacing:4}}>{scene.location}</div>
      </div>
      <svg viewBox="0 0 1080 1920" className="absolute inset-0 h-full w-full">
        <g transform={`translate(540 ${scene.visual==="soil"||scene.visual==="roots"?1060:scene.visual==="classroom"?1230:1250})`}>
          <Character action={scene.action} color={char.color} mood={scene.mood} localFrame={frame} duration={durationFrames/fps}/>
        </g>
      </svg>
      <div style={{position:"absolute",left:"7%",right:"7%",bottom:"12%",textAlign:"center",color:theme.text}}>
        <div style={{fontSize:clamp(38+scene.caption.length*.45,40,66),fontWeight:950,lineHeight:1.08,letterSpacing:1,textShadow:"0 5px 25px #000",textTransform:"uppercase"}}>{scene.caption}</div>
        <div style={{height:7,width:"68%",margin:"28px auto 0",background:"rgba(255,255,255,.22)",borderRadius:20,overflow:"hidden"}}><div style={{height:"100%",width:`${clamp(frame/durationFrames*100,0,100)}%`,background:theme.accent}}/></div>
      </div>
      <div style={{position:"absolute",right:"7%",top:"5%",fontSize:22,fontWeight:800,color:theme.text,opacity:.7}}>{String(sceneIndex+1).padStart(2,"0")}</div>
    </AbsoluteFill>
  </AbsoluteFill>;
}

export function StoryAnimationVideo({project}) {
  const {fps} = useVideoConfig();
  const scenes = project?.scenes || [];
  let cursor = 0;
  return <AbsoluteFill style={{backgroundColor:project?.theme?.background || "#101827"}}>
    {scenes.map((scene,index)=>{
      const duration = Math.max(1,Number(scene.duration)||4);
      const frames = Math.round(duration*fps);
      const from = cursor; cursor += frames;
      return <Sequence key={scene.id || index} from={from} durationInFrames={frames}>
        <Scene scene={scene} project={project} durationFrames={frames} sceneIndex={index}/>
        {scene.audio && <Audio src={resolveAudioSrc(scene.audio)}/>}
      </Sequence>;
    })}
  </AbsoluteFill>;
}
