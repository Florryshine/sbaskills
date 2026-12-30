// Generated scene-plan adapter for the SBA Stick Figure Canvas renderer.
// It is data-driven: scene plans contain no executable code.
(() => {
  const plan = window.SBA_SCENE_PLAN;
  if (!plan || !Array.isArray(plan.scenes) || !plan.scenes.length) return;

  // ---- pose library: every entry is a function of local time returning
  // joint angles, lean/bob/squash and optional head tilt -------------------
  const poseFor = (pose, t) => {
    const idle = { arms:{L:[.35,-.15],R:[.35,-.15]}, legs:{L:[.12,-.05],R:[.12,-.05]} };
    const breathe = { ...idle, bob:Math.sin(t*2.5)*.008, headTilt:Math.sin(t*1.3)*.02 };
    if (pose === 'walk' || pose === 'run') {
      const speed = pose === 'run' ? 16 : 9, amp = pose === 'run' ? .9 : .58, p = Math.sin(t * speed);
      return { lean:pose==='run'?.18:.05, arms:{L:[.3-p*amp,-.25],R:[.3+p*amp,-.25]}, legs:{L:[.18+p*amp,-Math.max(0,Math.sin(t*speed+1))*.7],R:[.18-p*amp,-Math.max(0,-Math.sin(t*speed+1))*.7]}, bob:pose==='walk'?Math.abs(Math.sin(t*speed))*.012:Math.abs(Math.sin(t*speed))*.03 };
    }
    if (pose === 'jump') return { bob:-Math.abs(Math.sin(t*5))*.08, squash:1, arms:{L:[2.5,-.25],R:[2.5,-.25]}, legs:{L:[.9,-.8],R:[.9,-.8]} };
    if (pose === 'point') { const jab = Math.sin(t*3)*.08; return { lean:.04, arms:{L:[.35,-.15],R:[2.45+jab,.25]}, legs:idle.legs }; }
    if (pose === 'think') return { headTilt:-.14, arms:{L:[.35,-.15],R:[1.65,-1.35]}, legs:idle.legs };
    if (pose === 'hands-up' || pose === 'celebrate') return { arms:{L:[2.7,.15+Math.sin(t*8)*.1],R:[2.7,.15-Math.sin(t*8)*.1]}, legs:pose==='celebrate'?{L:[-.2,-.1],R:[.45,-.8]}:idle.legs, bob:pose==='celebrate'?Math.abs(Math.sin(t*7))*.03:0 };
    if (pose === 'sit') return { arms:idle.arms, legs:{L:[1.25,-.8],R:[1.25,-.8]}, squash:.92 };
    if (pose === 'fall') return { lean:.9, headTilt:.3, arms:{L:[2.5,.2],R:[2.5,.2]}, legs:{L:[1.4,-.7],R:[1.1,-.5]} };
    if (pose === 'hold') return { arms:{L:[.35,-.15],R:[1.1,-1.4]}, legs:idle.legs };
    if (pose === 'talk') { const emph = Math.sin(t*6)*.18; return { arms:{L:[.6-emph*.5,-.3],R:[1.15+emph,-.35-emph*.2]}, legs:idle.legs, headTilt:Math.sin(t*2.2)*.04, bob:Math.sin(t*3)*.006 }; }
    if (pose === 'dance') { const sway = Math.sin(t*5.4); return { lean:sway*.14, headTilt:sway*.18, arms:{L:[2.2+sway*.5,.4],R:[2.2-sway*.5,-.4]}, legs:{L:[.15+Math.max(0,sway)*.5,-.2],R:[.15+Math.max(0,-sway)*.5,-.2]}, bob:Math.abs(Math.sin(t*5.4))*.035 }; }
    if (pose === 'wave') return { arms:{L:[.35,-.15],R:[2.75,.3+Math.sin(t*9)*.22]}, legs:idle.legs, headTilt:-.06 };
    if (pose === 'shrug') { const lift = .45+Math.sin(t*3)*.08; return { headTilt:-.1, arms:{L:[.9,.75*lift],R:[.9,-.75*lift]}, legs:idle.legs }; }
    if (pose === 'cheer') { const hop = Math.abs(Math.sin(t*7)); return { bob:-hop*.06, arms:{L:[2.85,.1],R:[2.85,-.1]}, legs:{L:[.35,-.45],R:[.35,-.45]} }; }
    if (pose === 'throw') { const wind = Math.min(1,Math.max(0,(Math.sin(t*4)+1)/2)); return { lean:.22*wind, arms:{L:[.5,-.2],R:[2.6-1.1*wind,.35-.5*wind]}, legs:{L:[.4,-.25],R:[.05,-.05]} }; }
    if (pose === 'push') { const strain = Math.sin(t*7)*.06; return { lean:.32+strain, arms:{L:[1.5,-.55],R:[1.5,-.55]}, legs:{L:[.55,-.35],R:[.3,-.2]} }; }
    if (pose === 'carry') return { lean:.1, arms:{L:[1.05,-1.15],R:[1.05,-1.15]}, legs:{L:[.28,-.12],R:[.28,-.12]} };
    if (pose === 'read') return { lean:.15, headTilt:-.3, arms:{L:{ik:[-.2,-.33],bend:1},R:{ik:[.2,-.33],bend:1}}, legs:idle.legs };
    if (pose === 'write') { const circle = Math.sin(t*7)*.09; return { headTilt:.2, arms:{L:[1.2,-.7],R:[1.35+circle,-.75]}, legs:idle.legs }; }
    if (pose === 'phone') return { headTilt:-.05, arms:{L:[.35,-.15],R:[2.2,-1.15]}, legs:idle.legs };
    if (pose === 'listen') return { headTilt:-.12, arms:{L:[.5,-.1],R:[.5,-.1]}, legs:idle.legs, lean:.04 };
    if (pose === 'sleep') { const snore = Math.sin(t*1.8)*.03; return { headTilt:.4, lean:.25, arms:{L:[.15,-.1],R:[.15,-.1]}, legs:idle.legs, bob:-.02+snore, squash:.94 }; }
    if (pose === 'dodge') { const dart = Math.sin(t*9)*.2; return { lean:-.3+dart, arms:{L:[1.9,.3],R:[1.9,-.3]}, legs:{L:[.45,-.3],R:[-.15,-.05]} }; }
    return breathe;
  };

  const faceFor = expression => ({
    neutral:{eyes:'normal',mouth:'smile'}, happy:{eyes:'happy',mouth:'grin'}, curious:{eyes:'wide',mouth:'o'},
    surprised:{eyes:'wide',mouth:'o',browAng:-.35}, worried:{eyes:'normal',mouth:'frown',browAng:.35},
    angry:{eyes:'normal',mouth:'frown',browAng:-.45}, sad:{eyes:'sad',mouth:'frown',browAng:.4},
    focused:{eyes:'squint',mouth:'flat'}, laughing:{eyes:'happy',mouth:'grin'},
    excited:{eyes:'wide',mouth:'grin',browAng:-.3}, confused:{eyes:'normal',mouth:'smirk',browAng:.3,browOne:true},
    proud:{eyes:'smug',mouth:'smile',browAng:-.2}, shocked:{eyes:'spiral',mouth:'o',browAng:-.4},
    smug:{eyes:'smug',mouth:'smirk'}, tired:{eyes:'half',mouth:'flat',browAng:.35}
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
      for(let i=0;i<3;i++){ctx.strokeStyle='rgba(190,230,255,.5)';ctx.lineWidth=6;ctx.beginPath();ctx.moveTo(60+i*310,500);ctx.lineTo(150+i*310,720);ctx.stroke();}
    } else if (kind==='hospital') {
      g('#dfeef4','#f7f4ee');ctx.fillStyle='#cfd8de';ctx.fillRect(-500,1480,2100,900);
      ctx.fillStyle='#fff';ctx.fillRect(180,430,700,420);ctx.strokeStyle='#9db4c0';ctx.lineWidth=20;ctx.strokeRect(180,430,700,420);
      ctx.fillStyle='#d84b42';ctx.fillRect(320,600,80,80);ctx.fillRect(420,560,40,160);
      for(let i=0;i<3;i++){ctx.fillStyle='#e8b4c4';ctx.fillRect(60+i*340,1300,250,140);ctx.fillStyle='#f7f7f7';ctx.fillRect(40+i*340,1160,280,140);}
      for(let i=0;i<4;i++){ctx.fillStyle='#8fb8d8';ctx.fillRect(-420+i*520,520,260,200);}
    } else if (kind==='office') {
      g('#c9d8e8','#e8e4da');ctx.fillStyle='#b8bec8';ctx.fillRect(-500,1480,2100,900);
      for(let i=0;i<3;i++){ctx.fillStyle='#8a97a8';ctx.fillRect(80+i*330,1130,260,180);ctx.fillStyle='#9adef0';ctx.fillRect(110+i*330,1160,200,110);}
      ctx.fillStyle='#5b7c9e';ctx.fillRect(-420,520,900,300);ctx.fillStyle='#fff';ctx.fillRect(-380,560,240,220);
      for(let i=0;i<4;i++){ctx.fillStyle='#4e9e63';circle(ctx,760,1400+i*-40,26);ctx.fill();}
    } else if (kind==='home') {
      g('#f2d9a8','#e8c9a0');ctx.fillStyle='#a8825c';ctx.fillRect(-500,1500,2100,900);
      ctx.fillStyle='#8a5a35';ctx.fillRect(120,1180,560,240);ctx.fillStyle='#e9edf2';ctx.fillRect(140,1200,520,90);ctx.fillStyle='#7ca7c4';ctx.fillRect(140,1300,520,80);
      ctx.fillStyle='#d8c8a8';ctx.fillRect(700,1230,220,220);
      ctx.fillStyle='#f3d35c';circle(ctx,880,560,70);ctx.fill();
      for(let i=0;i<3;i++){rrect(ctx,80+i*60,430,52,90,10);ctx.fillStyle='#d8b47a';ctx.fill();}
      ctx.fillStyle='#7a4f2e';ctx.fillRect(-420,900,320,600);ctx.fillStyle='#4a90c4';ctx.beginPath();ctx.arc(-260,900,160,Math.PI,0);ctx.fill();
    } else if (kind==='city' || kind==='street') {
      g('#69b8ed','#f4d29b');ctx.fillStyle='#536b80';
      for(let i=0;i<9;i++){const x=i*145-80,h=350+(i*97%500);ctx.fillRect(x,1450-h,115,h);ctx.fillStyle='#ffe8a6';for(let y=1500-h;y<1390;y+=75)for(let xx=x+20;xx<x+100;xx+=45)ctx.fillRect(xx,y,18,28);ctx.fillStyle='#536b80';}
      ctx.fillStyle='#3f7e53';ctx.fillRect(-500,1450,2200,900);
      ctx.fillStyle='#3a4048';ctx.fillRect(-300,1462,1800,60);ctx.fillStyle='#f3d35c';for(let i=0;i<9;i++)ctx.fillRect(-260+i*200,1484,80,12);
    } else if (kind==='farm') {
      g('#9ed0f0','#d8e8b0');ctx.fillStyle='#a8503c';ctx.fillRect(620,780,600,420);ctx.fillStyle='#7c3c2e';ctx.beginPath();ctx.moveTo(580,800);ctx.lineTo(920,560);ctx.lineTo(1260,800);ctx.closePath();ctx.fill();
      ctx.fillStyle='#6f8a4e';ctx.fillRect(-500,1480,2200,900);
      for(let i=0;i<8;i++){const x=120+i*140;ctx.strokeStyle='#8fae53';ctx.lineWidth=10;ctx.beginPath();ctx.moveTo(x,1480);ctx.lineTo(x,1330-(i%3)*40);ctx.stroke();ctx.fillStyle='#d8b64a';ellipse(ctx,x,1310-(i%3)*40,20,42);ctx.fill();}
      ctx.fillStyle='#e8d5a8';ctx.beginPath();ctx.arc(880,400,80,0,7);ctx.fill();
    } else if (kind==='gym') {
      g('#e8e8e8','#cfd4da');ctx.fillStyle='#b56a4a';ctx.fillRect(-500,1480,2200,900);
      ctx.strokeStyle='#dce8f2';ctx.lineWidth=22;ctx.beginPath();ctx.moveTo(180,1180);ctx.lineTo(500,1180);ctx.lineTo(500,1480);ctx.stroke();
      ctx.fillStyle='#3e6e8f';ctx.fillRect(600,1230,420,60);ctx.fillStyle='#53a06a';ctx.fillRect(608,1300,404,50);
      for(let i=0;i<3;i++){ctx.fillStyle='#20252c';circle(ctx,700+i*90,1290,36);ctx.fill();ctx.fillStyle='#8794a1';ctx.fillRect(620+i*90,1330,250,18);}
      ctx.fillStyle='#f3d35c';ctx.fillRect(60,620,60,860);
    } else if (kind==='library') {
      g('#e4d8c4','#d8c8b0');ctx.fillStyle='#8a6a4a';ctx.fillRect(-500,1500,2200,900);
      for(let s=0;s<4;s++){ctx.fillStyle='#7a4f2e';ctx.fillRect(80+s*280,900,220,620);ctx.fillStyle='#5c3d22';ctx.fillRect(90+s*280,950,200,560);
        for(let b=0;b<4;b++){ctx.fillStyle=['#b04343','#3e6e8f','#53a06a','#b08a3e'][b];for(let k=0;k<6;k++)ctx.fillRect(100+k*32+(s*13%3)*8,1000+b*130,26,90);}}
      ctx.fillStyle='#f6e6c8';ctx.fillRect(640,1250,240,160);ctx.fillStyle='#8a5a35';ctx.fillRect(660,1410,30,60);ctx.fillRect(830,1410,30,60);
    } else if (kind==='restaurant') {
      g('#f2d8c0','#e8c8a8');ctx.fillStyle='#9a7a58';ctx.fillRect(-500,1500,2200,900);
      for(let i=0;i<3;i++){ctx.fillStyle='#f3eee4';ellipse(ctx,240+i*300,1330,110,26);ctx.fill();ctx.fillStyle='#8a5a35';ctx.fillRect(230+i*300,1350,20,140);
        for(const side of [-1,1]){ctx.fillStyle='#8a5a35';ctx.fillRect(240+i*300+side*180,1280,50,14);ctx.fillRect(240+i*300+side*180,1120,50,170);}}
      ctx.fillStyle='#6e4a32';ctx.fillRect(240,1150,600,180);
      for(const x of [420,540,660]){const glow=ctx.createRadialGradient(x,900,10,x,900,120);glow.addColorStop(0,'rgba(255,200,120,.75)');glow.addColorStop(1,'rgba(255,200,120,0)');ctx.fillStyle=glow;circle(ctx,x,900,120);ctx.fill();}
    } else if (kind==='museum') {
      g('#efe8dc','#e0d5c2');ctx.fillStyle='#cfc4b2';ctx.fillRect(-500,1500,2200,900);
      for(let i=0;i<4;i++){ctx.fillStyle='#e4dcc8';ctx.fillRect(80+i*260,600,180,900);ctx.fillStyle='#d8cfb8';ctx.fillRect(90+i*260,560,160,44);}
      ctx.fillStyle='#b8a488';ellipse(ctx,540,1400,220,40);ctx.fill();ctx.fillStyle='#a8543c';ctx.beginPath();ctx.moveTo(470,1400);ctx.quadraticCurveTo(540,1180,610,1400);ctx.closePath();ctx.fill();
      ctx.fillStyle='#54a0c8';circle(ctx,840,1330,44);ctx.fill();
    } else if (kind==='space') {
      g('#090d2c','#20114b');for(let i=0;i<75;i++){const x=(i*137)%1080,y=(i*263)%1500;circle(ctx,x,y,2+(i%3));ctx.fillStyle='#fff';ctx.fill();}
      const p=ctx.createRadialGradient(850,450,25,850,450,250);p.addColorStop(0,'#f9d78a');p.addColorStop(1,'#7b4bd1');ctx.fillStyle=p;circle(ctx,850,450,250);ctx.fill();
      ctx.fillStyle='#26204c';ctx.fillRect(-500,1650,2200,500);
    } else if (kind==='nature' || kind==='park') {
      g('#65b9ed','#f6e5ae');ctx.fillStyle='#5da35b';ctx.beginPath();ctx.moveTo(-300,1450);ctx.quadraticCurveTo(350,1000,750,1430);ctx.quadraticCurveTo(1000,1250,1400,1450);ctx.fill();
      ctx.fillStyle='#347b43';ctx.fillRect(-400,1500,2100,700);drawSun(ctx,850,270,95,t,.8);
      for(let i=0;i<5;i++){const x=90+i*230;ctx.fillStyle='#754b32';ctx.fillRect(x,1050,35,520);circle(ctx,x+18,980,105);ctx.fillStyle='#398c50';ctx.fill();}
      if(kind==='park'){ctx.fillStyle='#d8cba8';ctx.fillRect(-100,1560,1300,90);}
    } else if (kind==='beach') {
      g('#9fd0f0','#e8d5a8');
      ctx.fillStyle='#3e8ec9';ctx.fillRect(-500,1100,2200,500);
      ctx.fillStyle='#eaf6fc';for(let i=0;i<3;i++)ctx.fillRect(-400,1080+i*18,2100,10);
      drawSun(ctx,850,260,100,t,1);
      for(let i=0;i<2;i++){const x=180+i*640;ctx.fillStyle='#9a7147';ctx.fillRect(x,900,26,300);
        for(let f=0;f<5;f++){ctx.save();ctx.translate(x+13,940);ctx.rotate(-1.1+f*.55);ctx.fillStyle='#4a9e5c';ellipse(ctx,0,-120,26,110);ctx.fill();ctx.restore();}}
      ctx.fillStyle='#e8d5a8';ctx.fillRect(-500,1200,2200,800);
    } else if (kind==='underground') {
      g('#3a211f','#9c5d37');ctx.fillStyle='#5d3427';ctx.fillRect(-500,600,2200,1700);for(let i=0;i<8;i++){ctx.strokeStyle='rgba(240,190,130,.25)';ctx.lineWidth=8;ctx.beginPath();ctx.moveTo(-300,760+i*140);ctx.bezierCurveTo(200,700+i*140,700,850+i*140,1400,740+i*140);ctx.stroke();}
    } else if (kind==='night') {
      g('#10152f','#35385c');for(let i=0;i<45;i++){circle(ctx,(i*173)%1080,(i*97)%900,2+(i%3));ctx.fillStyle='#fff';ctx.fill();}
      circle(ctx,850,280,95);ctx.fillStyle='#f6edc9';ctx.fill();ctx.fillStyle='#252b4a';ctx.fillRect(-500,1500,2200,700);
      for(let i=0;i<6;i++){ctx.fillStyle='#ffe9a8';ctx.fillRect(100+i*170,1150+(i%2)*90,60,80);}
    } else if (kind==='stage') {
      g('#1a2230','#253048');ctx.fillStyle='#3a3040';ctx.fillRect(-500,1520,2200,800);
      for(let i=0;i<3;i++){const glow=ctx.createRadialGradient(240+i*300,880,20,240+i*300,880,200);const hue=['rgba(90,110,216,.5)','rgba(216,74,110,.45)','rgba(62,200,160,.45)'][i];glow.addColorStop(0,hue);glow.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=glow;circle(ctx,240+i*300,880,200);ctx.fill();}
      ctx.fillStyle='#20293a';for(let i=0;i<5;i++)ctx.fillRect(60+i*200,1180,90,360);
    } else if (kind==='underwater') {
      g('#0d5878','#1a7a98');for(let i=0;i<20;i++){circle(ctx,(i*211)%1080,(i*137)%1400,3+(i%4)*2);ctx.fillStyle='rgba(154,222,240,.5)';ctx.fill();}
      ctx.fillStyle='#3e8e6a';ctx.fillRect(-500,1500,2200,800);
      for(let i=0;i<6;i++){ctx.strokeStyle='rgba(62,142,106,.9)';ctx.lineWidth=14;ctx.beginPath();ctx.moveTo(120+i*180,1500);ctx.quadraticCurveTo(140+i*180+Math.sin(t*2+i)*24,1300,120+i*180,1120);ctx.stroke();}
      for(let i=0;i<4;i++){circle(ctx,200+i*260,700+(i%2)*180,40+(i%3)*12);ctx.fillStyle=['rgba(216,106,138,.85)','rgba(216,160,74,.85)','rgba(138,106,216,.85)'][i%3];ctx.fill();}
      const shaft=ctx.createLinearGradient(200,0,420,900);shaft.addColorStop(0,'rgba(154,222,240,.28)');shaft.addColorStop(1,'rgba(154,222,240,0)');ctx.fillStyle=shaft;ctx.beginPath();ctx.moveTo(160,-100);ctx.lineTo(460,-100);ctx.lineTo(700,900);ctx.lineTo(100,900);ctx.closePath();ctx.fill();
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
    else if(p.type==='chair'){ctx.fillStyle='#9a6b42';ctx.fillRect(-60,-20,120,16);ctx.fillRect(-54,-4,14,110);ctx.fillRect(40,-4,14,110);ctx.fillRect(-60,-150,16,140);}
    else if(p.type==='bed'){ctx.fillStyle='#8a5a35';ctx.fillRect(-180,-30,360,50);ctx.fillStyle='#e9edf2';ctx.fillRect(-170,-40,340,30);ctx.fillStyle='#7ca7c4';ctx.fillRect(-160,-80,110,50);ctx.fillStyle='#8a5a35';ctx.fillRect(-180,-220,20,220);ctx.fillRect(160,-220,20,220);}
    else if(p.type==='microscope'){ctx.strokeStyle='#dce8f2';ctx.lineWidth=28;ctx.beginPath();ctx.moveTo(-25,80);ctx.lineTo(-25,-80);ctx.lineTo(70,-130);ctx.stroke();circle(ctx,60,-120,22);ctx.fillStyle='#dce8f2';ctx.fill();ctx.fillRect(-95,85,190,22);}
    else if(p.type==='flask'){ctx.strokeStyle='#fff';ctx.lineWidth=12;ctx.beginPath();ctx.moveTo(-25,-110);ctx.lineTo(-25,-35);ctx.lineTo(-85,80);ctx.quadraticCurveTo(0,125,85,80);ctx.lineTo(25,-35);ctx.lineTo(25,-110);ctx.stroke();ctx.fillStyle='#53d3b1';ctx.fillRect(-62,35,124,48);}
    else if(p.type==='blackboard'){ctx.fillStyle='#25634d';ctx.fillRect(-180,-105,360,210);ctx.strokeStyle='#9c7447';ctx.lineWidth=18;ctx.strokeRect(-180,-105,360,210);text(ctx,p.label||'IDEA',0,0,38,'#fff','#173d31',4);}
    else if(p.type==='phone'){rrect(ctx,-55,-100,110,200,18);fillStroke(ctx,'#202938',8);ctx.fillStyle='#7bd1ef';ctx.fillRect(-42,-78,84,150);}
    else if(p.type==='laptop'){ctx.fillStyle='#2c333e';ctx.fillRect(-140,-14,280,20);ctx.save();ctx.translate(0,-14);ctx.rotate(-.32);ctx.fillStyle='#38414e';ctx.fillRect(-135,-170,270,170);ctx.fillStyle='#8fd8ea';ctx.fillRect(-122,-158,244,146);ctx.restore();}
    else if(p.type==='lamp'){line(ctx,0,0,0,-145,15,'#d6dce4');circle(ctx,0,-145,42);fillStroke(ctx,'#ffd46b',6);}
    else if(p.type==='plant'){ctx.fillStyle='#815638';ctx.fillRect(-40,30,80,70);line(ctx,0,30,0,-150,15,'#398a4d');for(let i=0;i<5;i++){ctx.save();ctx.rotate(i*1.25);ellipse(ctx,0,-105,22,58);ctx.fillStyle='#53a75e';ctx.fill();ctx.restore();}}
    else if(p.type==='sign'){rrect(ctx,-150,-80,300,160,18);fillStroke(ctx,'#f1c84c',8);text(ctx,p.label||'NOTICE',0,0,32,'#242b36','#fff',2);}
    else if(p.type==='clock'){circle(ctx,0,-90,80);fillStroke(ctx,'#f6f3ec',10);ctx.strokeStyle='#2c333e';ctx.lineWidth=9;ctx.beginPath();ctx.moveTo(0,-90);ctx.lineTo(0,-150);ctx.moveTo(0,-90);ctx.lineTo(42,-70);ctx.stroke();ctx.fillStyle='#d85454';circle(ctx,0,-90,10);ctx.fill();}
    else if(p.type==='calendar'){ctx.fillStyle='#f6f3ec';ctx.fillRect(-110,-140,220,190);ctx.fillStyle='#3e6e8f';ctx.fillRect(-110,-140,220,48);for(let r=0;r<3;r++)for(let c=0;c<5;c++){ctx.fillStyle=(r*5+c)%7===3?'#d8b64a':'#dcd8ce';ctx.fillRect(-96+c*42,-76+r*36,34,26);}ctx.strokeStyle='#9aa8b8';ctx.lineWidth=8;ctx.strokeRect(-110,-140,220,190);}
    else if(p.type==='brain'){ctx.fillStyle='#d88a9a';for(let i=0;i<8;i++){circle(ctx,-40+(i%4)*26,-60-(i%3)*24,26);ctx.fill();}ellipse(ctx,0,-58,58,50);ctx.fillStyle='#c47a8a';ctx.fill();ctx.strokeStyle='#b86878';ctx.lineWidth=5;for(let f=0;f<3;f++){ctx.beginPath();ctx.arc(0,-58,20+f*16,f*.8,f*.8+2.4);ctx.stroke();}}
    else if(p.type==='heart'){ctx.fillStyle='#c4404c';ellipse(ctx,-18,-56,30,36);ctx.fill();ellipse(ctx,18,-56,30,36);ctx.fill();ctx.beginPath();ctx.moveTo(-44,-40);ctx.quadraticCurveTo(0,-16,44,-40);ctx.lineTo(0,64);ctx.closePath();ctx.fillStyle='#b03a48';ctx.fill();ctx.strokeStyle='#e88a8a';ctx.lineWidth=10;ctx.beginPath();ctx.moveTo(-6,-96);ctx.quadraticCurveTo(10,-76,-2,-58);ctx.stroke();}
    else if(p.type==='trophy'){ctx.fillStyle='#f1bf3d';ctx.beginPath();ctx.moveTo(-70,-120);ctx.lineTo(70,-120);ctx.lineTo(48,-6);ctx.quadraticCurveTo(0,26,-48,-6);ctx.closePath();ctx.fill();ctx.strokeStyle='#f1bf3d';ctx.lineWidth=14;ctx.beginPath();ctx.arc(-78,-92,28,-.5,2.2);ctx.stroke();ctx.beginPath();ctx.arc(78,-92,28,1,3.6);ctx.stroke();ctx.fillStyle='#8a5a35';ctx.fillRect(-12,-6,24,60);ctx.fillRect(-52,54,104,22);}
    else if(p.type==='flag'){line(ctx,-90,120,-90,-160,14,'#8a97a8');ctx.fillStyle=p.label?'#'+(p.label.length%8?'3e6e8f':'d85454'):'#d85454';ctx.beginPath();ctx.moveTo(-90,-160);ctx.lineTo(110,-130);ctx.lineTo(-90,-90);ctx.closePath();ctx.fill();}
    ctx.restore();
  }

  const shots = plan.scenes.map(scene => ({
    start:scene.start,end:scene.end,tr:scene.transition==='whip'||scene.transition==='impact'?'whip':scene.transition==='fade'?'fade':'cut',
    draw(ctx,lt,t) {
      const progress=Math.max(0,Math.min(1,lt/Math.max(.01,scene.end-scene.start)));
      const cam={x:scene.camera.x+scene.camera.drift*progress,y:scene.camera.y,z:scene.camera.zoom+(scene.camera.zoom>1?-.04:.04)*progress,r:Math.sin(lt*.5)*.002};
      applyCam(ctx,cam,1);background(ctx,scene.environment,t);
      for(const p of scene.props)drawProp(ctx,p,t);
      for(const [characterIndex,ch] of scene.characters.entries()){
        const base=plan.characters.find(c=>c.id===ch.characterId);if(!base)continue;
        const motion=poseFor(ch.pose,lt);
        const face=faceFor(ch.expression);
        if(motion.faceLook) face.look = motion.faceLook;
        // speaking characters flap their mouths in time; others hold their pose
        if(ch.speaking!==false && (ch.speaking===true || (characterIndex===0 && scene.characters.length===1))){
          if(Math.sin(t*16)>.25) face.mouth = 'o';
        }
        drawStick(ctx,{x:ch.x,y:ch.y,s:ch.scale,flip:ch.facing,cols:[base.color,'#f6f1e8'],hat:base.hat,hatCol:base.color,shadow:true,...motion,face});
      }
      if(scene.effects.includes('sparkle')){sparkle(ctx,850,980,65,Math.sin(t*4)*.5+.5);}
      if(scene.effects.includes('impact')){burst(ctx,540,1050,100,12,'#ffd23a',7);}
      if(scene.effects.includes('dust')){puff(ctx,540,1540,100,t,'#eadcc6',8,.5);}
      if(scene.effects.includes('glow')){ctx.save();ctx.globalCompositeOperation='screen';const glow=ctx.createRadialGradient(540,800,20,540,800,500);glow.addColorStop(0,'rgba(255,225,120,.3)');glow.addColorStop(1,'rgba(255,225,120,0)');ctx.fillStyle=glow;ctx.fillRect(0,0,W,H);ctx.restore();}
      // fade transition: dip to black across the final 0.4s of the scene
      if(scene.transition==='fade'){
        const fadeStart=Math.max(0,scene.end-.4), fadeAlpha=lt>=(fadeStart-scene.start)?Math.min(1,(lt-(fadeStart-scene.start))/.35):0;
        if(fadeAlpha>0){ctx.save();ctx.globalAlpha=fadeAlpha;ctx.fillStyle='#000';ctx.fillRect(0,0,W,H);ctx.restore();}
      }
    }
  }));
  SHOTS.splice(0,SHOTS.length,...shots);
})();
