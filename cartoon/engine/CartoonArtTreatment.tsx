/**
 * Lightweight Code-Cartoon-inspired surface treatments for Cartoon Studio.
 * All treatments are deterministic SVG overlays over SBA's existing scene
 * art. They do not replace the character rig, concept backgrounds or renderer.
 */
import React from "react";
import type { CartoonArtStyle } from "./artStyles";

export function CartoonArtTreatment({ artStyle = "clean", W, H, seed = "scene" }: {
  artStyle?: CartoonArtStyle; W: number; H: number; seed?: string;
}) {
  if (artStyle === "clean") return null;
  const id = String(seed).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 28) || "scene";
  const line = Math.max(1.2, Math.min(W, H) * 0.0015);
  const dots = Array.from({ length: 90 }, (_, i) => {
    const x = ((i * 73 + id.length * 31) % 997) / 997 * W;
    const y = ((i * 137 + id.length * 19) % 991) / 991 * H;
    const r = 0.7 + (i % 4) * 0.55;
    return <circle key={i} cx={x} cy={y} r={r} fill="#1d2633" opacity={0.035 + (i % 3) * 0.012}/>;
  });
  switch (artStyle) {
    case "notebook":
      return <g pointerEvents="none" opacity={0.34}>
        {Array.from({length:Math.ceil(H/48)+1},(_,i)=><line key={i} x1={0} y1={i*48} x2={W} y2={i*48} stroke="#4b91cf" strokeWidth={line}/>)}
        <line x1={W*0.105} y1={0} x2={W*0.105} y2={H} stroke="#e36d73" strokeWidth={line*1.5}/>
      </g>;
    case "blueprint":
      return <g pointerEvents="none">
        <rect width={W} height={H} fill="#0b3154" opacity={0.12}/>
        <defs><pattern id={`blueprint-${id}`} width="42" height="42" patternUnits="userSpaceOnUse"><path d="M 42 0 L 0 0 0 42" fill="none" stroke="#39a9dc" strokeWidth="1" opacity="0.32"/></pattern></defs>
        <rect width={W} height={H} fill={`url(#blueprint-${id})`}/>
        <path d={`M ${W*.04} ${H*.08} h ${W*.08} M ${W*.04} ${H*.08} v ${H*.08} M ${W*.96} ${H*.92} h -${W*.08} M ${W*.96} ${H*.92} v -${H*.08}`} stroke="#6bd2f0" strokeWidth={line*2} fill="none" opacity=".55"/>
      </g>;
    case "kraft":
      return <g pointerEvents="none"><rect width={W} height={H} fill="#b9854c" opacity=".10"/>{dots}<rect x={W*.018} y={H*.018} width={W*.964} height={H*.964} fill="none" stroke="#80552f" strokeWidth={line*2} opacity=".18"/></g>;
    case "chalk":
      return <g pointerEvents="none" opacity=".2">{Array.from({length:110},(_,i)=>{const x=((i*97+id.length*23)%997)/997*W,y=((i*173+id.length*7)%991)/991*H;return <path key={i} d={`M ${x} ${y} l ${(i%7)+2} ${(i%5)-2}`} stroke="#fff" strokeWidth={line*1.4} strokeLinecap="round"/>;})}</g>;
    case "graphite":
      return <g pointerEvents="none" opacity=".16">{Array.from({length:Math.ceil(W/24)},(_,i)=><path key={i} d={`M ${i*24} 0 l ${H*.22} ${H*.22} M ${i*24} ${H} l ${H*.22} -${H*.22}`} stroke="#30343b" strokeWidth={line}/>)}</g>;
    case "ink":
      return <g pointerEvents="none" opacity=".14">{Array.from({length:34},(_,i)=>{const x=((i*151+id.length*11)%997)/997*W,y=((i*83+id.length*17)%991)/991*H;return <g key={i}><circle cx={x} cy={y} r={2+(i%5)*2} fill="#151515"/><circle cx={x+7} cy={y-4} r={1.2+(i%3)} fill="#151515"/></g>;})}</g>;
    case "crayon":
      return <g pointerEvents="none" opacity=".12">{Array.from({length:28},(_,i)=>{const y=H*(i/28);return <path key={i} d={`M 0 ${y} q ${W*.18} -6 ${W*.36} 1 t ${W*.64} 0`} stroke={i%2?"#e46b44":"#2b78bb"} strokeWidth={line*2.2} fill="none" strokeLinecap="round"/>;})}</g>;
    case "halftone":
      return <g pointerEvents="none"><defs><pattern id={`halftone-${id}`} width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.7" fill="#20242b" opacity=".24"/></pattern><radialGradient id={`half-fade-${id}`}><stop offset="0" stopColor="white" stopOpacity="0"/><stop offset="1" stopColor="white" stopOpacity=".75"/></radialGradient><mask id={`half-mask-${id}`}><rect width={W} height={H} fill={`url(#half-fade-${id})`}/></mask></defs><rect width={W} height={H} fill={`url(#halftone-${id})`} mask={`url(#half-mask-${id})`}/></g>;
    case "collage":
      return <g pointerEvents="none" opacity=".22"><path d={`M 0 0 H ${W*.24} L ${W*.19} ${H*.035} H 0 Z`} fill="#f0c65b"/><path d={`M ${W} ${H} H ${W*.76} L ${W*.81} ${H*.965} H ${W} Z`} fill="#58a6a1"/><path d={`M 0 ${H*.88} l ${W*.08} -${H*.02} l ${W*.025} ${H*.12} H 0 Z`} fill="#e47b60"/></g>;
    default:
      return null;
  }
}

export default CartoonArtTreatment;
