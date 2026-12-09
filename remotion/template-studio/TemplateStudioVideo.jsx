import React from 'react';
import {AbsoluteFill, useCurrentFrame, interpolate} from 'remotion';

const C={
 kurzgesagt:['#0B102B','#F6F5FF','#45D9CB','#F6B84B'],
 'dan-koe':['#111111','#F6F0E8','#D6A45E','#77716A'],
 breakdown:['#F6F7FA','#17233A','#2876C7','#F1B93C'],
 graph:['#101B2C','#F6F8FC','#40C4A3','#F0B84A'],
 'map-route':['#E9E6D9','#283A3A','#D65B45','#668C78'],
 'low-poly':['#1C2D3B','#FFFFFF','#62B8A8','#E6A65C'],
 minecraft:['#6A9CBA','#FFFFFF','#78B84B','#8A6343'],
 'minimalistic-graphics':['#F3F6F5','#26343A','#27766E','#A9CFC7']
};
const title=(topic,color)=> <div style={{fontSize:62,fontWeight:900,lineHeight:1.05,maxWidth:1150,color}}>{String(topic||'YOUR TOPIC').slice(0,70)}</div>;

function Art({id,topic,p,f}) {
 const [bg,fg,a,b]=p;
 if(id==='kurzgesagt') return <AbsoluteFill style={{background:bg,color:fg,overflow:'hidden'}}>
  <svg viewBox="0 0 1920 1080" style={{width:'100%',height:'100%',position:'absolute'}}><circle cx="650" cy="560" r="330" fill="none" stroke="#8276D8" strokeWidth="5"/><circle cx="650" cy="560" r="230" fill="none" stroke="#8276D8" strokeWidth="4"/><circle cx="650" cy="560" r="130" fill={b}/><circle cx="650" cy="560" r="72" fill="#FF6B67"/><circle cx={650+330*Math.cos(f*.025)} cy={560+330*Math.sin(f*.025)} r="34" fill={a}/></svg>
  <div style={{position:'absolute',left:1050,top:330}}>{title(topic,fg)}<p style={{fontSize:34,color:'#B9C2F4'}}>A universe of ideas, explained.</p></div>
 </AbsoluteFill>;
 if(id==='dan-koe') return <AbsoluteFill style={{background:bg,color:fg,justifyContent:'center',alignItems:'center'}}><div style={{fontSize:22,letterSpacing:8,color:a}}>THINK CLEARLY · LIVE DELIBERATELY</div><svg viewBox="0 0 1000 600" style={{width:'80%',height:'65%'}}>{Array.from({length:12},(_,i)=>{const ang=i*Math.PI/6;const x=500+Math.cos(ang)*330;const y=300+Math.sin(ang)*230;return <g key={i}><path d={'M500 300 Q'+(500+Math.cos(ang)*130)+' '+(300+Math.sin(ang)*90)+' '+x+' '+y} stroke={fg} strokeWidth="3" fill="none" strokeDasharray="500" strokeDashoffset={interpolate(f,[0,50],[500,0],{extrapolateRight:'clamp'})}/><circle cx={x} cy={y} r="8" fill={a}/></g>})}</svg><div style={{fontFamily:'Georgia,serif',fontSize:42,textAlign:'center'}}>{topic}</div></AbsoluteFill>;
 if(id==='breakdown') return <AbsoluteFill style={{background:bg,color:fg,padding:80}}><div style={{fontSize:22,letterSpacing:6,color:a}}>BREAK IT DOWN · EXPLODED VIEW</div>{title(topic,fg)}<div style={{display:'grid',gap:12,width:700,margin:'50px auto'}}>{['OUTER SHELL','DISPLAY','FRAME','MAIN BOARD','POWER UNIT','CORE'].map((v,i)=><div key={v} style={{height:52,background:[b,'#CBD5E1','#64748B','#334155',a,'#9AA9B9'][i],borderRadius:8,display:'flex',alignItems:'center',paddingLeft:20,fontWeight:900,transform:'translateX('+interpolate(f,[i*4,i*4+20],[-80,0],{extrapolateRight:'clamp'})+'px)'}}>{'0'+(i+1)+' · '+v}</div>)}</div></AbsoluteFill>;
 if(id==='graph') return <AbsoluteFill style={{background:bg,color:fg,padding:90}}><div style={{fontSize:22,letterSpacing:6,color:a}}>DATA IN MOTION</div>{title(topic,fg)}<svg viewBox="0 0 1600 620" style={{width:'100%',marginTop:35}}>{[130,240,350,460,570].map(y=><line key={y} x1="80" y1={y} x2="1500" y2={y} stroke="white" opacity=".15"/>)}<path d="M100 520 L360 430 L620 455 L900 280 L1180 190 L1480 70" fill="none" stroke={a} strokeWidth="14" strokeLinecap="round" strokeDasharray="1900" strokeDashoffset={interpolate(f,[0,90],[1900,0],{extrapolateRight:'clamp'})}/></svg></AbsoluteFill>;
 if(id==='map-route') return <AbsoluteFill style={{background:bg,color:fg,padding:80}}><div style={{fontSize:22,letterSpacing:6}}>MAP ROUTE · JOURNEY</div>{title(topic,fg)}<svg viewBox="0 0 1600 620" style={{width:'100%',marginTop:30}}><path d="M0 120 Q250 30 450 170 T850 130 T1250 180 T1600 100 M0 500 Q220 390 470 490 T900 450 T1300 510 T1600 430" fill="none" stroke="#A8B5A0" strokeWidth="40" opacity=".5"/><path d="M100 510 Q320 420 520 450 T900 260 T1300 200 T1500 90" fill="none" stroke={a} strokeWidth="12" strokeDasharray="1700" strokeDashoffset={interpolate(f,[0,100],[1700,0],{extrapolateRight:'clamp'})}/>{[[100,510],[520,450],[900,260],[1300,200],[1500,90]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="18" fill={a}/>)}</svg></AbsoluteFill>;
 if(id==='low-poly') return <AbsoluteFill style={{background:bg,color:fg,overflow:'hidden'}}><svg viewBox="0 0 1920 1080" style={{width:'100%',height:'100%'}}><path d="M0 720 L380 450 L700 730 L1050 390 L1430 700 L1920 420 V1080 H0Z" fill="#334B58"/><path d="M0 850 L420 590 L780 900 L1200 540 L1600 820 L1920 650 V1080 H0Z" fill="#243B47"/><polygon points="730,690 960,360 1190,690" fill={a}/><polygon points="960,360 1190,690 960,650" fill={b}/><circle cx={960+Math.sin(f*.035)*210} cy="300" r="70" fill={b}/></svg><div style={{position:'absolute',left:90,bottom:90}}>{title(topic,fg)}<p style={{color:a,letterSpacing:6}}>A LOW-POLY STORY WORLD</p></div></AbsoluteFill>;
 if(id==='minecraft') return <AbsoluteFill style={{background:'#6A9CBA',color:fg,overflow:'hidden'}}><div style={{position:'absolute',top:70,left:80,right:80,fontSize:50,fontWeight:1000,textShadow:'4px 4px #294B3D'}}>{topic}</div><div style={{position:'absolute',bottom:0,height:'30%',width:'100%',background:'#805B3B',borderTop:'50px solid #78B84B'}}/><div style={{position:'absolute',left:'20%',bottom:'28%',display:'flex',gap:5}}>{Array.from({length:8},(_,i)=><div key={i} style={{width:95,height:100,background:i%2?a:'#6BA347',border:'5px solid #426F35',transform:'translateY('+interpolate(f,[i*4,i*4+20],[120,0],{extrapolateRight:'clamp'})+'px)'}}/>)}</div><div style={{position:'absolute',right:'20%',bottom:'28%',width:180,height:250,background:'#B77A4A',border:'8px solid #65452F'}}/></AbsoluteFill>;
 return <AbsoluteFill style={{background:bg,color:fg,justifyContent:'center',padding:100}}><div style={{fontSize:22,letterSpacing:6,color:a}}>A SIMPLE EXPLANATION</div>{title(topic,fg)}<div style={{height:360,display:'flex',alignItems:'end',gap:30,marginTop:50,borderBottom:'3px solid #AAB4B8',padding:'0 60px'}}>{[110,180,250,330,420].map((h,i)=><div key={i} style={{width:150,height:h,border:'3px solid '+a,borderRadius:10,transformOrigin:'bottom',transform:'scaleY('+interpolate(f,[i*6,i*6+30],[0,1],{extrapolateRight:'clamp'})+')'}}/>)}</div></AbsoluteFill>;
}

export const TEMPLATE_IDS=Object.keys(C);
export function TemplateStudioVideo({topic='How the human heart works',template='kurzgesagt'}) {
 const f=useCurrentFrame(); const p=C[template]||C.kurzgesagt;
 return <AbsoluteFill style={{background:p[0],fontFamily:'Arial,sans-serif'}}><Art id={template} topic={topic} p={p} f={f}/><div style={{position:'absolute',right:35,bottom:24,fontSize:18,fontWeight:900,letterSpacing:3,color:p[1],opacity:.7}}>SHINEY BRAIN ACADEMY</div></AbsoluteFill>;
}
