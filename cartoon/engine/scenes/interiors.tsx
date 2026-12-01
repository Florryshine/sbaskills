import React from "react";
import type { ConceptProps } from "./concepts";

export const Bedroom: React.FC<ConceptProps> = ({ W, H, t }) => (
  <g>
    <rect width={W} height={H} fill="#f4dce9"/><rect y={H*.76} width={W} height={H*.24} fill="#b9829d"/>
    <rect x={W*.1} y={H*.12} width={W*.25} height={H*.25} rx={12} fill="#a9d9f5" stroke="#fff" strokeWidth={W*.012}/>
    <path d={"M "+W*.225+" "+H*.12+" V "+H*.37+" M "+W*.1+" "+H*.245+" H "+W*.35} stroke="#fff" strokeWidth={W*.009}/>
    <rect x={W*.48} y={H*.43} width={W*.43} height={H*.29} rx={18} fill="#8d5878"/><rect x={W*.5} y={H*.47} width={W*.39} height={H*.21} rx={14} fill="#f8f1f5"/>
    <rect x={W*.52} y={H*.48} width={W*.13} height={H*.07} rx={12} fill="#b6d8ef"/><path d={"M "+W*.49+" "+H*.59+" Q "+W*.68+" "+H*.55+" "+W*.89+" "+H*.61+" L "+W*.89+" "+H*.69+" L "+W*.49+" "+H*.69+" Z"} fill="#e7a9c5"/>
    <rect x={W*.36} y={H*.55} width={W*.11} height={H*.16} rx={8} fill="#9a6c4b"/><circle cx={W*.415} cy={H*.49} r={H*.025} fill="#ffcf62" opacity={.75+Math.sin(t*2)*.08}/>
  </g>
);

export const Office: React.FC<ConceptProps> = ({ W, H }) => (
  <g>
    <rect width={W} height={H} fill="#dcebf5"/><rect y={H*.7} width={W} height={H*.3} fill="#b88d69"/>
    <rect x={W*.08} y={H*.12} width={W*.24} height={H*.28} rx={10} fill="#91c9e8" stroke="#fff" strokeWidth={W*.012}/>
    <path d={"M "+W*.2+" "+H*.12+" V "+H*.4+" M "+W*.08+" "+H*.26+" H "+W*.32} stroke="#fff" strokeWidth={W*.008}/>
    <rect x={W*.58} y={H*.12} width={W*.3} height={H*.35} rx={8} fill="#8a674f"/>
    {[0,1,2].map(i=><g key={i}><rect x={W*.6} y={H*(.16+i*.1)} width={W*.26} height={H*.012} fill="#d9b58a"/><rect x={W*(.63+(i%2)*.1)} y={H*(.12+i*.1)} width={W*.05} height={H*.04} rx={4} fill={["#e5a85c","#6da6c9","#75a66f"][i]}/></g>)}
    <rect x={W*.18} y={H*.66} width={W*.66} height={H*.045} rx={8} fill="#8b5e3c"/><path d={"M "+W*.25+" "+H*.7+" V "+H*.91+" M "+W*.77+" "+H*.7+" V "+H*.91} stroke="#70472e" strokeWidth={W*.025}/>
    <rect x={W*.42} y={H*.43} width={W*.2} height={H*.17} rx={10} fill="#34495e"/><rect x={W*.435} y={H*.445} width={W*.17} height={H*.13} rx={5} fill="#9cdbef"/><path d={"M "+W*.52+" "+H*.6+" V "+H*.66} stroke="#34495e" strokeWidth={W*.012}/>
  </g>
);

export const Hospital: React.FC<ConceptProps> = ({ W, H }) => (
  <g>
    <rect width={W} height={H} fill="#e5f5f4"/><rect y={H*.72} width={W} height={H*.28} fill="#b8d5d0"/>
    <rect x={W*.08} y={H*.12} width={W*.84} height={H*.1} rx={12} fill="#fff" stroke="#b6d9d5" strokeWidth={5}/>
    <rect x={W*.45} y={H*.135} width={W*.1} height={H*.07} rx={5} fill="#e84b55"/><path d={"M "+W*.5+" "+H*.145+" V "+H*.195+" M "+W*.475+" "+H*.17+" H "+W*.525} stroke="#fff" strokeWidth={W*.018}/>
    <rect x={W*.12} y={H*.34} width={W*.72} height={H*.25} rx={20} fill="#fff" stroke="#8eb9bd" strokeWidth={7}/><rect x={W*.15} y={H*.38} width={W*.18} height={H*.13} rx={14} fill="#b6dff1"/><path d={"M "+W*.35+" "+H*.4+" H "+W*.8+" V "+H*.55+" H "+W*.35+" Z"} fill="#d5edf4"/>
    <rect x={W*.15} y={H*.59} width={W*.66} height={H*.035} rx={8} fill="#9db8bb"/><path d={"M "+W*.2+" "+H*.62+" V "+H*.9+" M "+W*.76+" "+H*.62+" V "+H*.9} stroke="#8a9fa1" strokeWidth={W*.025}/>
    <rect x={W*.72} y={H*.24} width={W*.16} height={H*.15} rx={10} fill="#fff" stroke="#86b8bb" strokeWidth={5}/><path d={"M "+W*.74+" "+H*.34+" L "+W*.78+" "+H*.34+" L "+W*.8+" "+H*.29+" L "+W*.83+" "+H*.37+" L "+W*.86+" "+H*.32} fill="none" stroke="#43a9a1" strokeWidth={5}/>
  </g>
);

export const LivingRoom: React.FC<ConceptProps> = ({ W, H, t }) => (
  <g>
    <rect width={W} height={H} fill="#f4e6cf"/><rect y={H*.73} width={W} height={H*.27} fill="#bd956c"/>
    <rect x={W*.08} y={H*.14} width={W*.24} height={H*.24} rx={10} fill="#9bd4f2" stroke="#fff" strokeWidth={W*.012}/>
    <path d={"M "+W*.2+" "+H*.14+" V "+H*.38+" M "+W*.08+" "+H*.26+" H "+W*.32} stroke="#fff" strokeWidth={W*.008}/>
    <rect x={W*.58} y={H*.16} width={W*.3} height={H*.22} rx={8} fill="#a66f4d"/><rect x={W*.61} y={H*.19} width={W*.24} height={H*.16} rx={5} fill="#d5a77a"/>
    <rect x={W*.16} y={H*.52} width={W*.68} height={H*.17} rx={22} fill="#4d8ca6"/><rect x={W*.12} y={H*.59} width={W*.76} height={H*.15} rx={18} fill="#39758e"/>
    <rect x={W*.22} y={H*.54} width={W*.18} height={H*.1} rx={12} fill="#e5bd87"/><rect x={W*.6} y={H*.54} width={W*.18} height={H*.1} rx={12} fill="#e5bd87"/>
    <rect x={W*.35} y={H*.78} width={W*.3} height={H*.08} rx={14} fill="#8d6043"/><circle cx={W*.89} cy={H*.5} r={H*.045} fill="#f3c85b" opacity={.8+Math.sin(t*2)*.1}/>
  </g>
);

export const Restaurant: React.FC<ConceptProps> = ({ W, H, t }) => (
  <g>
    <rect width={W} height={H} fill="#f9e7cc"/><rect y={H*.72} width={W} height={H*.28} fill="#a96e50"/>
    <rect x={W*.08} y={H*.12} width={W*.84} height={H*.13} rx={10} fill="#b9413e"/><path d={"M "+W*.1+" "+H*.25+" Q "+W*.5+" "+H*.31+" "+W*.9+" "+H*.25} stroke="#f6d7a4" strokeWidth={W*.025} fill="none"/>
    <rect x={W*.13} y={H*.36} width={W*.24} height={H*.22} rx={10} fill="#a6d8ef" stroke="#fff" strokeWidth={W*.012}/>
    <rect x={W*.58} y={H*.4} width={W*.3} height={H*.045} rx={8} fill="#8b5737"/><path d={"M "+W*.61+" "+H*.44+" L "+W*.59+" "+H*.67+" M "+W*.85+" "+H*.44+" L "+W*.87+" "+H*.67} stroke="#70472e" strokeWidth={W*.02}/>
    <ellipse cx={W*.73} cy={H*.38} rx={W*.07} ry={H*.025} fill="#fff"/><ellipse cx={W*.73} cy={H*.38} rx={W*.045} ry={H*.014} fill="#e9b65c"/>
    <rect x={W*.17} y={H*.68} width={W*.27} height={H*.035} rx={8} fill="#805136"/><path d={"M "+W*.2+" "+H*.71+" V "+H*.91+" M "+W*.41+" "+H*.71+" V "+H*.91} stroke="#70472e" strokeWidth={W*.018}/>
    <circle cx={W*.31} cy={H*.65} r={H*.035} fill="#f5d77e" opacity={.8+Math.sin(t*3)*.1}/>
  </g>
);
