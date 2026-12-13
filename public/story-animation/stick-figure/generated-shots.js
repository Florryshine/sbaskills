// Generated scene-plan adapter for the SBA Stick Figure Canvas renderer.
// It is data-driven: scene plans contain no executable code.
(() => {
  const plan = window.SBA_SCENE_PLAN;
  if (!plan || !Array.isArray(plan.scenes) || !plan.scenes.length) return;
  const poseFor = (pose, t) => {
    const wave = Math.sin(t * 8);
    const idle = { arms:{L:[.35,-.15],R:[.35,-.15]}, legs:{L:[.12,-.05],R:[.12,-.05]} };
    if (pose === 'walk' || pose === 'run') {
      const speed = pose === 'run' ? 16 : 9, amp = pose === 'run' ? .9 : .58, p = Math.sin(t * speed);
      return { lean:pose==='run'?.18:.05, arms:{L:[.3-p*amp,-.25],R:[.3+p*amp,-.25]}, legs:{L:[.18+p*amp,-Math.max(0,Math.sin(t*speed+1))*.7],R:[.18-p*amp,-Math.max(0,-Math.sin(t*speed+1))*.7]} };
    }
    if (pose === 'jump') return { bob:-Math.abs(Math.sin(t*5))*.08, squash:1, arms:{L:[2.5,-.25],R:[2.5,-.25]}, legs:{L:[.9,-.8],R:[.9,-.8]} };
    if (pose === 'point') return { arms:{L:[.35,-.15],R:[2.45,.25]}, legs:idle.legs };
    if (pose === 'think') return { headTilt:-.12, arms:{L:[.35,-.15],R:[1.65,-1.35]}, legs:idle.legs };
    if (pose === 'hands-up' || pose === 'celebrate') return { arms:{L:[2.7,.15],R:[2.7,.15]}, legs:pose==='celebrate'?{L:[-.2,-.1],R:[.45,-.8]}:idle.legs, bob:pose==='celebrate'?Math.sin(t*7)*.025:0 };
    if (pose === 'sit') return { arms:idle.arms, legs:{L:[1.25,-.8],R:[1.25,-.8]}, squash:.92 };
    if (pose === 'fall') return { lean:.9, headTilt:.3, arms:{L:[2.5,.2],R:[2.5,.2]}, legs:{L:[1.4,-.7],R:[1.1,-.5]} };
    if (pose === 'hold') return { arms:{L:[.35,-.15],R:[1.1,-1.4]}, legs:idle.legs };
    return { ...idle, bob:Math.sin(t*2.5)*.008 };
  };
  const faceFor = expression => ({
    neutral:{eyes:'normal',mouth:'smile'}, happy:{eyes:'happy',mouth:'grin'}, curious:{eyes:'wide',mouth:'o'},
    surprised:{eyes:'wide',mouth:'o',browAng:-.35}, worried:{eyes:'normal',mouth:'frown',browAng:.35},
    angry:{eyes:'angry',mouth:'frown',browAng:-.4}, sad:{eyes:'sad',mouth:'frown'},
    focused:{eyes:'focused',mouth:'flat'}, laughing:{eyes:'happy',mouth:'grin'}
  }[expression] || {eyes:'normal',mouth:'smile'});
  function background(ctx, kind, t) {
    const g = (top,bottom) => { const grad=ctx.createLinearGradient(0,0,0,H);grad.addColorStop(0,top);grad.addColorStop(1,bottom);ctx.fillStyle=grad;ctx.fillRect(-1200,-1200,3500,4000); };
    if (kind==='deck') {
      drawSky(ctx,'#4aaeea','#fbe9c4',-300,950); drawSun(ctx,850,300,90,t,1.1);
      for(let i=0;i<4;i++) drawCloud(ctx,150+i*330,250+(i%2)*120,80+(i%2)*30,i+11);
      drawPillars(ctx,930,'A'); drawSea(ctx,930,t); drawDeckFloor(ctx,1100,540);
    } else if (kind==='classroom') {
      g('#8dc9ed','#f5e7bd'); ctx.fillStyle='#d7b47a';ctx.fillRect(-500,1480,2100,900);
      ctx.fillStyle='#276c54';ctx.fillRect(180,390,720,460);ctx.strokeStyle='#7b4d2c';ctx.lineWidth=28;ctx.strokeRect(180,390,720,460);
      text(ctx,'LEARN • EXPLORE • GROW',540,610,42,'#fff','#164b3b',5,'Poppins',700);
      ctx.fillStyle='#a56b3e';ctx.fillRect(80,1260,920,55);ctx.fillRect(150,1315,40,200);ctx.fillRect(880,1315,40,200);
    } else if (kind==='laboratory') {
      g('#243b63','#9ed5d5');ctx.fillStyle='#35465a';ctx.fillRect(-500,1450,2200,900);
      ctx.fillStyle='#d7e1e8';ctx.fillRect(90,1120,900,50);ctx.fillRect(130,1170,45,250);ctx.fillRect(900,1170,45,250);
      ctx.fillStyle='rgba(90,220,180,.7)';ctx.beginPath();ctx.moveTo(430,980);ctx.lineTo(470,980);ctx.lineTo(520,1100);ctx.lineTo(380,1100);ctx.closePath();ctx.fill();
      ctx.strokeStyle='#fff';ctx.lineWidth=10;ctx.stroke();
    } else if (kind==='city') {
      g('#69b8ed','#f4d29b');ctx.fillStyle='#536b80';
      for(let i=0;i<9;i++){const x=i*145-80,h=350+(i*97%500);ctx.fillRect(x,1450-h,115,h);ctx.fillStyle='#ffe8a6';for(let y=1500-h;y<1390;y+=75)for(let xx=x+20;xx<x+100;xx+=45)ctx.fillRect(xx,y,18,28);ctx.fillStyle='#536b80';}
      ctx.fillStyle='#3f7e53';ctx.fillRect(-500,1450,2200,900);
    } else if (kind==='space') {
      g('#090d2c','#20114b');for(let i=0;i<75;i++){const x=(i*137)%1080,y=(i*263)%1500;circle(ctx,x,y,2+(i%3));ctx.fillStyle='#fff';ctx.fill();}
      const p=ctx.createRadialGradient(850,450,25,850,450,250);p.addColorStop(0,'#f9d78a');p.addColorStop(1,'#7b4bd1');ctx.fillStyle=p;circle(ctx,850,450,250);ctx.fill();
      ctx.fillStyle='#26204c';ctx.fillRect(-500,1650,2200,500);
    } else if (kind==='nature') {
      g('#65b9ed','#f6e5ae');ctx.fillStyle='#5da35b';ctx.beginPath();ctx.moveTo(-300,1450);ctx.quadraticCurveTo(350,1000,750,1430);ctx.quadraticCurveTo(1000,1250,1400,1450);ctx.fill();
      ctx.fillStyle='#347b43';ctx.fillRect(-400,1500,2100,700);drawSun(ctx,850,270,95,t,.8);
      for(let i=0;i<5;i++){const x=90+i*230;ctx.fillStyle='#754b32';ctx.fillRect(x,1050,35,520);circle(ctx,x+18,980,105);ctx.fillStyle='#398c50';ctx.fill();}
    } else if (kind==='underground') {
      g('#3a211f','#9c5d37');ctx.fillStyle='#5d3427';ctx.fillRect(-500,600,2200,1700);for(let i=0;i<8;i++){ctx.strokeStyle='rgba(240,190,130,.25)';ctx.lineWidth=8;ctx.beginPath();ctx.moveTo(-300,760+i*140);ctx.bezierCurveTo(200,700+i*140,700,850+i*140,1400,740+i*140);ctx.stroke();}
    } else if (kind==='night') {
      g('#10152f','#35385c');for(let i=0;i<45;i++){circle(ctx,(i*173)%1080,(i*97)%900,2+(i%3));ctx.fillStyle='#fff';ctx.fill();}
      circle(ctx,850,280,95);ctx.fillStyle='#f6edc9';ctx.fill();ctx.fillStyle='#252b4a';ctx.fillRect(-500,1500,2200,700);
    } else {
      g('#1a2742','#315f83');for(let i=0;i<7;i++){circle(ctx,140+i*140,750+(i%2)*150,90+(i%3)*25);ctx.fillStyle=['#eabf45','#58a9cf','#dd785d'][i%3];ctx.fill();}
      ctx.fillStyle='#24354b';ctx.fillRect(-500,1580,2200,700);
    }
  }
  function drawProp(ctx,p,t) {
    ctx.save();ctx.translate(p.x,p.y);ctx.scale(p.scale,p.scale);
    if(p.type==='barrel') drawBarrel(ctx,0,0,1);
    else if(p.type==='crate'||p.type==='box') drawCrate(ctx,0,0,190,160,0,p.label||'');
    else if(p.type==='ship') drawShip(ctx,0,0,.65,t,{});
    else if(p.type==='sun') drawSun(ctx,0,0,90,t,1);
    else if(p.type==='cloud') drawCloud(ctx,0,0,100,5);
    else if(p.type==='book'){rrect(ctx,-95,-65,190,130,12);fillStroke(ctx,'#d84b42',8);line(ctx,0,-58,0,58,5,'#f8e8d0');}
    else if(p.type==='ball'){circle(ctx,0,0,65);fillStroke(ctx,'#f1bf3d',8);line(ctx,-48,-30,48,30,6,'#fff');}
    else if(p.type==='table'){ctx.fillStyle='#8a5a36';ctx.fillRect(-150,-25,300,40);ctx.fillRect(-125,15,25,150);ctx.fillRect(100,15,25,150);}
    else if(p.type==='microscope'){ctx.strokeStyle='#dce8f2';ctx.lineWidth=28;ctx.beginPath();ctx.moveTo(-25,80);ctx.lineTo(-25,-80);ctx.lineTo(70,-130);ctx.stroke();circle(ctx,60,-120,22);ctx.fillStyle='#dce8f2';ctx.fill();ctx.fillRect(-95,85,190,22);}
    else if(p.type==='flask'){ctx.strokeStyle='#fff';ctx.lineWidth=12;ctx.beginPath();ctx.moveTo(-25,-110);ctx.lineTo(-25,-35);ctx.lineTo(-85,80);ctx.quadraticCurveTo(0,125,85,80);ctx.lineTo(25,-35);ctx.lineTo(25,-110);ctx.stroke();ctx.fillStyle='#53d3b1';ctx.fillRect(-62,35,124,48);}
    else if(p.type==='blackboard'){ctx.fillStyle='#25634d';ctx.fillRect(-180,-105,360,210);ctx.strokeStyle='#9c7447';ctx.lineWidth=18;ctx.strokeRect(-180,-105,360,210);text(ctx,p.label||'IDEA',0,0,38,'#fff','#173d31',4);}
    else if(p.type==='phone'){rrect(ctx,-55,-100,110,200,18);fillStroke(ctx,'#202938',8);ctx.fillStyle='#7bd1ef';ctx.fillRect(-42,-78,84,150);}
    else if(p.type==='lamp'){line(ctx,0,0,0,-145,15,'#d6dce4');circle(ctx,0,-145,42);fillStroke(ctx,'#ffd46b',6);}
    else if(p.type==='plant'){ctx.fillStyle='#815638';ctx.fillRect(-40,30,80,70);line(ctx,0,30,0,-150,15,'#398a4d');for(let i=0;i<5;i++){ctx.save();ctx.rotate(i*1.25);ellipse(ctx,0,-105,22,58);ctx.fillStyle='#53a75e';ctx.fill();ctx.restore();}}
    else if(p.type==='sign'){rrect(ctx,-150,-80,300,160,18);fillStroke(ctx,'#f1c84c',8);text(ctx,p.label||'NOTICE',0,0,32,'#242b36','#fff',2);}
    ctx.restore();
  }
  const shots = plan.scenes.map(scene => ({
    start:scene.start,end:scene.end,tr:scene.transition==='whip'?'whip':scene.transition==='fade'?'cut':scene.transition==='impact'?'whip':'cut',
    draw(ctx,lt,t) {
      const progress=Math.max(0,Math.min(1,lt/Math.max(.01,scene.end-scene.start)));
      const cam={x:scene.camera.x+scene.camera.drift*progress,y:scene.camera.y,z:scene.camera.zoom+(scene.camera.zoom>1?-.04:.04)*progress,r:Math.sin(lt*.5)*.002};
      applyCam(ctx,cam,1);background(ctx,scene.environment,t);
      for(const p of scene.props)drawProp(ctx,p,t);
      for(const [characterIndex,ch] of scene.characters.entries()){
        const base=plan.characters.find(c=>c.id===ch.characterId);if(!base)continue;
        const motion=poseFor(ch.pose,lt);
        const face=faceFor(ch.expression);
        if(characterIndex===0&&Math.sin(t*16)>.25)face.mouth='o';
        drawStick(ctx,{x:ch.x,y:ch.y,s:ch.scale,flip:ch.facing,cols:[base.color,'#f6f1e8'],hat:base.hat,hatCol:base.color,shadow:true,...motion,face});
      }
      if(scene.effects.includes('sparkle')){sparkle(ctx,850,980,65,Math.sin(t*4)*.5+.5);}
      if(scene.effects.includes('impact')){burst(ctx,540,1050,100,12,'#ffd23a',7);}
      if(scene.effects.includes('dust')){puff(ctx,540,1540,100,t,'#eadcc6',8,.5);}
      if(scene.effects.includes('glow')){ctx.save();ctx.globalCompositeOperation='screen';const glow=ctx.createRadialGradient(540,800,20,540,800,500);glow.addColorStop(0,'rgba(255,225,120,.3)');glow.addColorStop(1,'rgba(255,225,120,0)');ctx.fillStyle=glow;ctx.fillRect(0,0,W,H);ctx.restore();}
    }
  }));
  SHOTS.splice(0,SHOTS.length,...shots);
})();
