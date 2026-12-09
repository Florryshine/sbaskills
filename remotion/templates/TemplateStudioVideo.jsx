import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';

const THEMES = {
  kurzgesagt: {bg:'#10152E',ink:'#F4F4FF',muted:'#B7C2E8',accent:'#45D9C4',accent2:'#FFB84D',label:'KURZGESAGT-INSPIRED'},
  danKoe: {bg:'#111111',ink:'#F5F0E8',muted:'#A8A29E',accent:'#D9A85F',accent2:'#F5F0E8',label:'DAN KOE-INSPIRED'},
  breakdown: {bg:'#F7F7F4',ink:'#20242B',muted:'#68727A',accent:'#E45B4F',accent2:'#2877B8',label:'BREAKDOWN'},
  graph: {bg:'#F4F7F6',ink:'#26323A',muted:'#68777D',accent:'#236E68',accent2:'#8BC7BB',label:'GRAPH / DATA'},
  mapRoute: {bg:'#E8E4D6',ink:'#26362E',muted:'#637267',accent:'#D45C43',accent2:'#4C8D78',label:'MAP ROUTE'},
  lowPoly: {bg:'#18283A',ink:'#F4F7FA',muted:'#B7C8D5',accent:'#F4B942',accent2:'#4F9D9A',label:'LOW-POLY'},
  minecraft: {bg:'#253D59',ink:'#FFFFFF',muted:'#D4E4D2',accent:'#79B84E',accent2:'#805B3B',label:'MINECRAFT-INSPIRED'},
  minimal: {bg:'#F4F7F6',ink:'#26323A',muted:'#68777D',accent:'#5FA89C',accent2:'#B8D8D2',label:'MINIMALISTIC GRAPHICS'},
};

const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const Word = ({children, ...props}) => <span {...props}>{children}</span>;

export function TemplateStudioVideo({topic='How the human heart works', template='kurzgesagt', points=[]}) {
  const frame=useCurrentFrame();
  const {fps,width,height}=useVideoConfig();
  const t=THEMES[template]||THEMES.kurzgesagt;
  const progress=interpolate(frame,[0,20,Math.max(21, fps*7)],[0,1,1],{extrapolateRight:'clamp'});
  const enter=interpolate(frame,[0,18],[0,1],{extrapolateRight:'clamp'});
  const drift=Math.sin(frame/34)*14;
  const heading=String(topic||'A new idea').trim().slice(0,90);
  const steps=(Array.isArray(points)&&points.length?points:['Understand the idea','See how the parts connect','Remember the key lesson']).slice(0,3);
  const dark=['kurzgesagt','danKoe','lowPoly','minecraft'].includes(template);
  const font=template==='danKoe'?'Georgia, serif':'Arial, sans-serif';
  return <AbsoluteFill style={{background:t.bg,color:t.ink,fontFamily:font,overflow:'hidden'}}>
    <AbsoluteFill style={{padding:'6.5%',justifyContent:'space-between'}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',fontFamily:'Arial, sans-serif',fontSize:Math.round(width*.018),fontWeight:800,letterSpacing:4,color:t.muted}}>
        <span>SHINEY BRAIN ACADEMY</span><span>{t.label}</span>
      </div>
      <div style={{position:'relative',flex:1,display:'flex',flexDirection:'column',justifyContent:'center',gap:height*.035,opacity:enter,transform:`translateY(${(1-enter)*45}px)`}}>
        <div style={{fontSize:Math.round(width*(template==='danKoe'?.064:.052)),fontWeight:900,lineHeight:1.05,maxWidth:'90%',letterSpacing:template==='danKoe'?-2:0}}>{heading}</div>
        <div style={{width:interpolate(frame,[12,40],[0,width*.22],{extrapolateRight:'clamp'}),height:Math.max(5,width*.006),background:t.accent,borderRadius:20}}/>
        <div style={{fontFamily:'Arial, sans-serif',fontSize:Math.round(width*.021),color:t.muted,maxWidth:'75%'}}>A visual explanation, one clear idea at a time.</div>
        <div style={{display:'flex',gap:width*.025,alignItems:'center',marginTop:height*.04}}>
          {steps.map((step,i)=>{
            const reveal=interpolate(frame,[25+i*24,43+i*24],[0,1],{extrapolateRight:'clamp'});
            const y=interpolate(frame,[25+i*24,43+i*24],[35,0],{extrapolateRight:'clamp'});
            return <div key={i} style={{flex:1,minHeight:height*.22,padding:width*.025,borderRadius:template==='danKoe'?0:width*.015,background:template==='kurzgesagt'?'#20284B':template==='danKoe'?'transparent':dark?'#FFFFFF12':'#FFFFFF',border:template==='danKoe'?'none':`2px solid ${t.accent2}55`,borderTop:template==='danKoe'?`3px solid ${t.accent}`:undefined,opacity:reveal,transform:`translateY(${y}px)`,display:'flex',flexDirection:'column',justifyContent:'space-between'}}>
              <span style={{fontFamily:'Arial, sans-serif',fontSize:Math.round(width*.03),fontWeight:900,color:t.accent}}>0{i+1}</span>
              <span style={{fontFamily:'Arial, sans-serif',fontSize:Math.round(width*.019),fontWeight:700,lineHeight:1.25}}>{step}</span>
            </div>
          })}
        </div>
        <div style={{position:'absolute',right:0,bottom:-height*.02,width:width*.22,height:width*.22,borderRadius:template==='breakdown'?width*.02:'50%',border:`3px solid ${t.accent}55`,transform:`translateY(${drift}px) rotate(${frame*.35}deg)`,opacity:.55}}/>
      </div>
      <div style={{height:5,background:dark?'#FFFFFF22':'#26323A22',borderRadius:9,overflow:'hidden'}}><div style={{height:'100%',width:`${progress*100}%`,background:t.accent}}/></div>
    </AbsoluteFill>
  </AbsoluteFill>;
}

export const TEMPLATE_STUDIO_PRESETS = Object.keys(THEMES);
