'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_CHARACTER_CUES, sampleCharacterPose } from '../../../lib/camera-animation/character-animation';
import StoryDirector from './components/story-director';
import AssetStudio from './components/asset-studio';

const DURATION = 20;
const SHOT_SECONDS = 4;
const environments = {
  classroom: { label: 'Classroom', wall: '#e8edf2', floor: '#b9a58c', board: '#174b45', accent: '#f3c84b' },
  laboratory: { label: 'Laboratory', wall: '#dcecf1', floor: '#aebfc5', board: '#24516a', accent: '#42a5a5' },
  studio: { label: 'Creative studio', wall: '#eee8df', floor: '#b9a58c', board: '#31436b', accent: '#e99b54' },
};

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const vec = (x, y, z) => ({ x, y, z });
const sub = (a, b) => vec(a.x - b.x, a.y - b.y, a.z - b.z);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const norm = (a) => { const m = Math.hypot(a.x, a.y, a.z) || 1; return vec(a.x / m, a.y / m, a.z / m); };

function makeCamera(seconds, width, height, orbitStrength = 1) {
  const shot = Math.floor(seconds / SHOT_SECONDS);
  const local = smooth((seconds % SHOT_SECONDS) / SHOT_SECONDS);
  const angles = [-0.18, 0.72, 1.28, -0.82, 0.08];
  const from = angles[shot % angles.length];
  const to = angles[(shot + 1) % angles.length];
  const angle = mix(from, to, local) * orbitStrength;
  const nextShot = (shot + 1) % angles.length;
  const radiusFor = (index) => index % 3 === 1 ? 5.4 : 7.1;
  const heightFor = (index) => index % 3 === 2 ? 3.1 : 2.45;
  const focalFor = (index) => Math.min(width, height) * (index % 3 === 1 ? 1.35 : 1.02);
  const radius = mix(radiusFor(shot), radiusFor(nextShot), local);
  const cameraY = mix(heightFor(shot), heightFor(nextShot), local);
  const camera = vec(Math.sin(angle) * radius, cameraY, Math.cos(angle) * radius);
  const target = vec(0, 1.25, 0);
  const forward = norm(sub(target, camera));
  const right = norm(cross(forward, vec(0, 1, 0)));
  const up = norm(cross(right, forward));
  const focal = mix(focalFor(shot), focalFor(nextShot), local);
  return (p) => {
    const rel = sub(p, camera);
    const depth = dot(rel, forward);
    if (depth <= 0.1) return null;
    return { x: width / 2 + (dot(rel, right) * focal) / depth, y: height * 0.53 - (dot(rel, up) * focal) / depth, scale: focal / depth, depth };
  };
}

function drawScene(canvas, seconds, environment, orbitStrength, cues = DEFAULT_CHARACTER_CUES) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width, h = canvas.height;
  const theme = environments[environment] || environments.classroom;
  const project = makeCamera(seconds, w, h, orbitStrength);
  ctx.clearRect(0, 0, w, h);

  const gradient = ctx.createLinearGradient(0, 0, 0, h);
  gradient.addColorStop(0, theme.wall);
  gradient.addColorStop(1, '#f7f8fa');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, w, h);

  const polygon = (points, fill, stroke = null, lineWidth = 2) => {
    const pts = points.map(project);
    if (pts.some((p) => !p)) return;
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    pts.slice(1).forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
  };
  const line3 = (a, b, color, width = 3) => {
    const p = project(a), q = project(b); if (!p || !q) return;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y);
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, width * (p.scale + q.scale) / 2); ctx.lineCap = 'round'; ctx.stroke();
  };
  const sphere = (p, rx, ry, color, stroke = null) => {
    const q = project(p); if (!q) return;
    const sx = Math.max(2, rx * q.scale), sy = Math.max(2, ry * q.scale);
    ctx.beginPath(); ctx.ellipse(q.x, q.y, sx, sy, 0, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
  };

  // Room: floor, rear wall, board and architectural details.
  polygon([vec(-7,0,-5),vec(7,0,-5),vec(7,0,5),vec(-7,0,5)], theme.floor);
  polygon([vec(-7,0,-5),vec(7,0,-5),vec(7,5,-5),vec(-7,5,-5)], theme.wall);
  for (let x = -6; x <= 6; x += 1) line3(vec(x,0,-5),vec(x,0,5),'rgba(70,80,90,.14)',1);
  for (let z = -4; z <= 5; z += 1) line3(vec(-7,0,z),vec(7,0,z),'rgba(70,80,90,.14)',1);
  polygon([vec(-3.6,1.45,-4.88),vec(3.6,1.45,-4.88),vec(3.6,3.45,-4.88),vec(-3.6,3.45,-4.88)], theme.board, '#34434c', 5);
  polygon([vec(-3.35,1.68,-4.82),vec(3.35,1.68,-4.82),vec(3.35,3.2,-4.82),vec(-3.35,3.2,-4.82)], theme.board);
  // Chalk-style lesson marks stay attached to the board plane.
  line3(vec(-2.7,2.75,-4.78),vec(-0.8,2.75,-4.78),'#f5f3e8',3);
  line3(vec(-2.7,2.35,-4.78),vec(1.7,2.35,-4.78),'#dce9e4',2);
  line3(vec(1.25,2.8,-4.78),vec(2.55,2.2,-4.78),theme.accent,3);
  line3(vec(2.55,2.2,-4.78),vec(2.55,2.8,-4.78),theme.accent,3);
  // Side window and a simple plant.
  polygon([vec(4.2,1.5,-4.9),vec(6.2,1.5,-4.9),vec(6.2,3.7,-4.9),vec(4.2,3.7,-4.9)], '#c8e3ed', '#ffffff', 5);
  line3(vec(5.2,1.5,-4.86),vec(5.2,3.7,-4.86),'#ffffff',3);
  line3(vec(4.2,2.6,-4.86),vec(6.2,2.6,-4.86),'#ffffff',3);
  line3(vec(-5.2,0.15,-2.4),vec(-5.2,1.35,-2.4),'#547b4b',7);
  sphere(vec(-5.2,1.45,-2.4),.48,.38,'#5c9561');
  sphere(vec(-5.55,1.1,-2.35),.34,.25,'#6da86a');
  sphere(vec(-4.88,1.12,-2.35),.34,.25,'#6da86a');

  // Teacher's desk.
  polygon([vec(-2.1,.92,1.1),vec(2.1,.92,1.1),vec(2.1,.92,2.1),vec(-2.1,.92,2.1)], '#9a6845');
  [vec(-1.85,0,1.25),vec(1.85,0,1.25),vec(-1.85,0,1.95),vec(1.85,0,1.95)].forEach((p) => line3(p,vec(p.x,.92,p.z),'#64452f',7));

  // Reusable stylised 3D teacher assembled from projected ellipsoids and articulated limbs.
  const poseDuration = Math.max(DURATION, ...cues.map((cue) => Number(cue?.end) || 0));
  const pose = sampleCharacterPose(seconds, cues, { duration: poseDuration });
  const idle = pose.breath;
  const gesture = pose.armRight * .48;
  const leftGesture = pose.armLeft * .48;
  const nod = pose.headPitch;
  const headX = pose.headYaw * .22;
  const bodyX = pose.bodySway;
  const hipY = 1.02 + idle;
  const shoulderY = 1.95 + idle;
  const skin = '#8c563d', shirt = '#f4f6f8', trousers = '#263a57';
  // legs
  line3(vec(-.22,hipY,0),vec(-.28,.12,.03),trousers,13);
  line3(vec(.22,hipY,0),vec(.28,.12,.03),trousers,13);
  sphere(vec(-.28,.09,.13),.2,.09,'#272c35');
  sphere(vec(.28,.09,.13),.2,.09,'#272c35');
  // torso, shoulders and neck
  sphere(vec(bodyX,1.53+idle,0),.39,.58,shirt,'#d5dce2');
  sphere(vec(0,2.12+idle,0),.16,.19,skin);
  // arms with a gentle teaching gesture on the right
  line3(vec(-.34+bodyX,1.92+idle,0),vec(-.57+bodyX,1.35+leftGesture+idle,0),shirt,15);
  line3(vec(-.57+bodyX,1.35+leftGesture+idle,0),vec(-.5+bodyX,1.13+leftGesture+idle,0),skin,10);
  line3(vec(.34+bodyX,1.92+idle,0),vec(.57+bodyX,1.48+gesture+idle,0),shirt,15);
  line3(vec(.57+bodyX,1.48+gesture+idle,0),vec(.78+bodyX,1.72+gesture+idle,0),skin,10);
  sphere(vec(.8+bodyX,1.74+gesture+idle,0),.09,.09,skin);
  // head and face
  sphere(vec(headX+bodyX,2.48+idle+nod,0),.34,.43,skin);
  sphere(vec(headX+bodyX,2.76+idle+nod,0),.36,.2,'#171c24');
  const eyeHeight = Math.max(.006,.045 * (1 - pose.blink));
  sphere(vec(headX-.12+bodyX+pose.lookX*.08,2.52+idle+nod,.285),.035,eyeHeight,'#ffffff');
  sphere(vec(headX+.12+bodyX+pose.lookX*.08,2.52+idle+nod,.285),.035,eyeHeight,'#ffffff');
  sphere(vec(headX-.12+bodyX+pose.lookX*.08,2.52+idle+nod,.315),.017,Math.max(.003,.025*(1-pose.blink)),'#20242b');
  sphere(vec(headX+.12+bodyX+pose.lookX*.08,2.52+idle+nod,.315),.017,Math.max(.003,.025*(1-pose.blink)),'#20242b');
  line3(vec(headX-.08+bodyX,2.34+idle+nod,.31),vec(headX+.08+bodyX,2.34+idle+nod,.31),'#5b2928',2+Math.max(0,pose.smile)*2);

  // Small lower-third title card.
  ctx.fillStyle = 'rgba(13,28,48,.78)';
  ctx.beginPath(); ctx.roundRect(26, h - 76, 310, 48, 12); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 19px system-ui'; ctx.fillText('SHINEY BRAIN ACADEMY', 43, h - 45);
  ctx.fillStyle = theme.accent; ctx.fillRect(26, h - 80, 5, 56);
  ctx.fillStyle = 'rgba(20,30,45,.62)'; ctx.font = '13px system-ui';
  const shotNames = ['Wide establishing shot','Three-quarter orbit','High-angle classroom view','Side profile shot','Return to hero angle'];
  ctx.fillText(shotNames[Math.floor(seconds / SHOT_SECONDS) % shotNames.length], w - 260, h - 28);
}

export default function CameraAnimationStudioPage() {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);
  const startRef = useRef(0);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const [environment, setEnvironment] = useState('classroom');
  const [orbitStrength, setOrbitStrength] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [cuesText, setCuesText] = useState(JSON.stringify(DEFAULT_CHARACTER_CUES, null, 2));
  const [narrationUrl, setNarrationUrl] = useState('');
  const [narrationName, setNarrationName] = useState('');
  const [narrationDuration, setNarrationDuration] = useState(0);
  const [storyDuration, setStoryDuration] = useState(DURATION);
  const audioRef = useRef(null);
  const [message, setMessage] = useState('Ready to preview. Camera direction changes every 4 seconds.');

  const paint = useCallback((seconds) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(640, Math.floor(rect.width * Math.min(window.devicePixelRatio || 1, 1.5)));
    const height = Math.round(width * 9 / 16);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    let cues = DEFAULT_CHARACTER_CUES;
    try { const parsed = JSON.parse(cuesText); if (Array.isArray(parsed)) cues = parsed; }
    catch (_) { /* Keep built-in cues while the editor contains incomplete JSON. */ }
    drawScene(canvas, seconds, environment, orbitStrength, cues);
  }, [environment, orbitStrength, cuesText]);

  useEffect(() => { paint(elapsed); }, [paint, elapsed]);

  useEffect(() => {
    if (!playing) return;
    startRef.current = performance.now() - elapsed * 1000;
    const tick = (now) => {
      const audio = audioRef.current;
      const duration = narrationUrl && audio && Number.isFinite(audio.duration) ? audio.duration : storyDuration;
      const next = Math.min(duration, narrationUrl && audio ? audio.currentTime : (now - startRef.current) / 1000);
      paint(next); setElapsed(next);
      if (next >= duration || (narrationUrl && audio?.ended)) {
        setPlaying(false); setMessage('Preview complete. Character actions followed the narration timeline.'); return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [playing, paint, narrationUrl, storyDuration]);

  useEffect(() => {
    const onResize = () => paint(elapsed);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [paint, elapsed]);

  useEffect(() => () => { if (narrationUrl) URL.revokeObjectURL(narrationUrl); }, [narrationUrl]);

  const startPreview = async () => {
    setElapsed(0);
    if (audioRef.current && narrationUrl) {
      audioRef.current.currentTime = 0;
      try { await audioRef.current.play(); } catch (_) { setMessage('Tap preview again to allow narration playback.'); }
    }
    setMessage(narrationUrl ? 'Narration is the master clock for character actions.' : 'Camera and character timelines are running.');
    setPlaying(true);
  };

  const recordVideo = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.captureStream || typeof MediaRecorder === 'undefined') {
      setMessage('This browser does not support canvas recording. Try the latest Chrome.'); return;
    }
    const mime = ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mime) { setMessage('No supported browser video format was found.'); return; }
    setElapsed(0); paint(0);
    const stream = canvas.captureStream(30);
    const audioStream = narrationUrl ? audioRef.current?.captureStream?.() : null;
    if (narrationUrl && !audioStream?.getAudioTracks?.().length) {
      stream.getTracks().forEach((track) => track.stop());
      setMessage('This browser cannot capture the narration audio track. Use a current Chrome-based browser to export video with sound.');
      return;
    }
    if (audioStream?.getAudioTracks?.().length) stream.addTrack(audioStream.getAudioTracks()[0]);
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5000000 });
    recorderRef.current = recorder; chunksRef.current = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = 'sba-camera-directed-animation.webm'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      stream.getTracks().forEach((track) => track.stop());
      setRecording(false); setPlaying(false); setMessage(narrationUrl ? 'Your animation and narration have been downloaded as WebM.' : 'Your animation has been downloaded as WebM.');
    };
    recorder.start(250); setRecording(true); setPlaying(false);
    setMessage(narrationUrl ? 'Recording video with narration audio… keep this tab open.' : 'Recording animation… keep this tab open.');
    startRef.current = performance.now();
    if (narrationUrl && audioRef.current) { audioRef.current.currentTime = 0; await audioRef.current.play(); }
    const tick = (now) => {
      const audio = audioRef.current;
      const duration = narrationUrl && audio && Number.isFinite(audio.duration) ? audio.duration : storyDuration;
      const next = Math.min(duration, narrationUrl && audio ? audio.currentTime : (now - startRef.current) / 1000);
      paint(next); setElapsed(next);
      if (next >= duration || (narrationUrl && audio?.ended)) { recorder.stop(); return; }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const reset = () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; }
    setPlaying(false); setElapsed(0); setMessage('Preview reset. Ready when you are.');
  };

  const activeDuration = narrationUrl && narrationDuration > 0 ? narrationDuration : storyDuration;

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-[.25em] text-blue-600">SBA ANIMATION LAB · PROTOTYPE 01</p>
          <h1 className="mt-2 text-3xl font-black text-slate-900 sm:text-4xl">Camera-Directed Animation</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">A reusable 3D-style teacher, a classroom and a camera that tells the story. No AI video generation, paid API or external rendering service.</p>
        </div>
        <span className="w-fit rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">LOCAL BROWSER RENDER</span>
      </header>

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-slate-950 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3 text-white">
          <div className="text-sm font-bold">Live scene preview <span className="ml-2 font-normal text-slate-400">16:9 · 30 FPS capture</span></div>
          <div className="font-mono text-sm text-slate-300">{Math.floor(elapsed / 60).toString().padStart(2,'0')}:{Math.floor(elapsed % 60).toString().padStart(2,'0')} / {Math.floor(activeDuration / 60).toString().padStart(2, '0')}:{Math.floor(activeDuration % 60).toString().padStart(2, '0')}</div>
        </div>
        <div className="bg-black p-2 sm:p-4">
          <canvas ref={canvasRef} className="mx-auto block aspect-video w-full max-w-5xl rounded-xl bg-slate-200" aria-label="Animated 3D-style classroom preview" />
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-white/10 p-4">
          <button onClick={startPreview} disabled={recording} className="rounded-xl bg-yellow-400 px-5 py-3 text-sm font-black text-slate-950 hover:bg-yellow-300 disabled:opacity-50">▶ Preview story</button>
          <button onClick={recordVideo} disabled={recording} className="rounded-xl bg-emerald-500 px-5 py-3 text-sm font-black text-white hover:bg-emerald-400 disabled:opacity-50">⬇ Record & download</button>
          <button onClick={reset} className="rounded-xl border border-white/20 px-4 py-3 text-sm font-bold text-white hover:bg-white/10">Reset</button>
          <span className="text-xs text-slate-400">{message}</span>
        </div>
      </section>

      <audio ref={audioRef} src={narrationUrl || undefined} preload="metadata" className="hidden" onLoadedMetadata={(event) => setNarrationDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)} />
      <StoryDirector narrationDuration={narrationDuration} onPlanGenerated={(plan) => {
        setCuesText(JSON.stringify(plan.characterCues, null, 2));
        setStoryDuration(Number(plan.durationSeconds) || DURATION);
        setElapsed(0);
        setMessage('Storyboard applied. Character cues now follow the generated scene timing. Review the scene plan before rendering.');
      }} />

      <AssetStudio />

      <section className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-black text-slate-900">Scene controls</h2>
          <label className="mt-4 block text-sm font-bold text-slate-700">Environment</label>
          <select value={environment} onChange={(e) => setEnvironment(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm">
            {Object.entries(environments).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
          </select>
          <label className="mt-5 flex items-center justify-between text-sm font-bold text-slate-700"><span>Camera orbit strength</span><span>{orbitStrength.toFixed(1)}×</span></label>
          <input aria-label="Camera orbit strength" type="range" min="0.5" max="1.6" step="0.1" value={orbitStrength} onChange={(e) => setOrbitStrength(Number(e.target.value))} className="mt-3 w-full accent-blue-700" />
          <p className="mt-3 text-xs leading-5 text-slate-500">The camera smoothly changes its position and angle at each shot boundary. Character idle movement and a teaching gesture run independently.</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-black text-slate-900">Camera shot rhythm · 4-second transitions</h2>
          <div className="mt-4 grid grid-cols-5 gap-2">
            {['Wide','3/4 orbit','High angle','Side view','Hero'].map((shot, i) => <div key={shot} className={`rounded-xl border p-3 text-center ${Math.floor(elapsed / 4) === i ? 'border-blue-600 bg-blue-50' : 'border-slate-200 bg-slate-50'}`}><div className="text-xs font-black text-blue-700">0{i * 4}–{(i + 1) * 4}s</div><div className="mt-1 text-xs font-semibold text-slate-700">{shot}</div></div>)}
          </div>
          <div className="mt-5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${Math.min(100, elapsed / Math.max(1, activeDuration) * 100)}%` }} /></div>
          <p className="mt-3 text-xs leading-5 text-slate-500">Camera keyframes are interpolated continuously. The teacher is a reusable procedural character; no generated character asset is required for this first test.</p>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-black text-slate-900">Narration track</h2>
          <p className="mt-1 text-sm text-slate-600">Upload the finished narration. Its playback time becomes the master clock, so character gestures and expressions follow the spoken story rather than a separate timer.</p>
          <input type="file" accept="audio/*" className="mt-4 block w-full text-sm" onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            if (narrationUrl) URL.revokeObjectURL(narrationUrl);
            setNarrationUrl(URL.createObjectURL(file));
            setNarrationName(file.name);
            setElapsed(0);
            setNarrationDuration(0);
            setMessage('Narration loaded. Its duration will be read before generating the storyboard.');
          }} />
          {narrationName ? <p className="mt-2 text-xs font-semibold text-emerald-700">Loaded: {narrationName}</p> : <p className="mt-2 text-xs text-slate-500">No narration loaded. The built-in 20-second demo clock will be used.</p>}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-black text-slate-900">Character action cues</h2>
          <p className="mt-1 text-sm text-slate-600">Cues are timestamped against the narration. Phase 4 will generate this same structure; rendering itself does not call AI.</p>
          <textarea value={cuesText} onChange={(event) => setCuesText(event.target.value)} spellCheck={false} className="mt-3 min-h-48 w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-emerald-100" aria-label="Character cue JSON" />
          <p className="mt-2 text-xs text-slate-500">Actions: idle, explain, point, emphasize, nod, look-left, look-right, turn-left, turn-right, wave, surprised. Invalid JSON temporarily falls back to built-in cues.</p>
        </div>
      </section>

      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
        <strong>Phase 3 boundary:</strong> this milestone adds narration-timed procedural character actions and a reusable pose runtime. The preview character remains canvas-based; a renderer-neutral rig adapter is included for future GLB skeleton binding. No paid service or AI call is needed to animate or render.
      </div>
    </main>
  );
}
