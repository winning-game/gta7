'use strict';
/* ============================================================
   GRAND CITY AUTO VII — unofficial GTA-style fan game
   Single-file 3D open world: walk, drive, steal cars, police,
   wanted stars, cash pickups, checkpoint missions, minimap.
   ============================================================ */

// ---------- helpers ----------
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const rand=(a,b)=>a+Math.random()*(b-a);
const randi=(a,b)=>Math.floor(rand(a,b+1));
const pick=arr=>arr[Math.floor(Math.random()*arr.length)];
const dist2d=(ax,az,bx,bz)=>Math.hypot(ax-bx,az-bz);
function angleLerp(a,b,t){let d=(b-a)%(Math.PI*2);if(d>Math.PI)d-=Math.PI*2;if(d<-Math.PI)d+=Math.PI*2;return a+d*t;}
function angleDiff(a,b){let d=(b-a)%(Math.PI*2);if(d>Math.PI)d-=Math.PI*2;if(d<-Math.PI)d+=Math.PI*2;return d;}

// ---------- audio (tiny synth, no files needed) ----------
let AC=null, engineOsc=null, engineGain=null, sirenOsc=null, sirenGain=null;
function initAudio(){
  if(AC) return;
  try{
    AC=new (window.AudioContext||window.webkitAudioContext)();
    engineOsc=AC.createOscillator(); engineOsc.type='sawtooth'; engineOsc.frequency.value=60;
    engineGain=AC.createGain(); engineGain.gain.value=0;
    const f=AC.createBiquadFilter(); f.type='lowpass'; f.frequency.value=400;
    engineOsc.connect(f); f.connect(engineGain); engineGain.connect(AC.destination); engineOsc.start();
    sirenOsc=AC.createOscillator(); sirenOsc.type='triangle'; sirenOsc.frequency.value=700;
    sirenGain=AC.createGain(); sirenGain.gain.value=0;
    sirenOsc.connect(sirenGain); sirenGain.connect(AC.destination); sirenOsc.start();
  }catch(e){ AC=null; }
}
function beep(freq,dur,type,vol){
  if(!AC)return;
  const o=AC.createOscillator(),g=AC.createGain();
  o.type=type||'square'; o.frequency.value=freq;
  g.gain.setValueAtTime(vol||0.12,AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001,AC.currentTime+dur);
  o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime+dur);
}
function crashSound(){ beep(90,0.35,'sawtooth',0.25); beep(55,0.5,'square',0.2); }

// ---------- renderer / scene ----------
const canvas=document.getElementById('game');
const renderer=new THREE.WebGLRenderer({canvas,antialias:true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=THREE.PCFSoftShadowMap;

const scene=new THREE.Scene();
scene.background=new THREE.Color(0x87b5d9);
scene.fog=new THREE.Fog(0x87b5d9,90,320);

const camera=new THREE.PerspectiveCamera(62,innerWidth/innerHeight,0.1,800);

const hemi=new THREE.HemisphereLight(0xcfe8ff,0x3a4a3a,0.75); scene.add(hemi);
const sun=new THREE.DirectionalLight(0xfff2d0,1.05);
sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);
sun.shadow.camera.left=-90; sun.shadow.camera.right=90;
sun.shadow.camera.top=90; sun.shadow.camera.bottom=-90;
sun.shadow.camera.far=400;
scene.add(sun); scene.add(sun.target);

// ---------- city layout ----------
const WORLD=215;                 // playable half-size
const BLOCK=48, ROAD=18, STEP=BLOCK+ROAD;
const BLOCK_CENTERS=[-132,-66,0,66,132];
const ROADS=[-180,-99,-33,33,99,180];   // road centre lines (x and z)
const colliders=[];              // building AABBs {minX,maxX,minZ,maxZ}

function canvasTexture(draw,w,h){
  const c=document.createElement('canvas'); c.width=w; c.height=h;
  draw(c.getContext('2d'),w,h);
  const t=new THREE.CanvasTexture(c); return t;
}

// ground = asphalt
const groundTex=canvasTexture((g,w,h)=>{
  g.fillStyle='#33363b'; g.fillRect(0,0,w,h);
  g.fillStyle='rgba(255,255,255,0.05)';
  for(let i=0;i<300;i++) g.fillRect(Math.random()*w,Math.random()*h,2,2);
},256,256);
groundTex.wrapS=groundTex.wrapT=THREE.RepeatWrapping; groundTex.repeat.set(28,28);
const ground=new THREE.Mesh(new THREE.PlaneGeometry(460,460),new THREE.MeshLambertMaterial({map:groundTex}));
ground.rotation.x=-Math.PI/2; ground.receiveShadow=true; scene.add(ground);

// sidewalk blocks
const sideMat=new THREE.MeshLambertMaterial({color:0x9aa0a6});
for(const bx of BLOCK_CENTERS) for(const bz of BLOCK_CENTERS){
  const b=new THREE.Mesh(new THREE.BoxGeometry(BLOCK,0.5,BLOCK),sideMat);
  b.position.set(bx,0.25,bz); b.receiveShadow=true; scene.add(b);
}

// road centre dashes
const dashMat=new THREE.MeshBasicMaterial({color:0xf5d76e});
for(const r of ROADS){
  for(let i=-200;i<200;i+=8){
    const d1=new THREE.Mesh(new THREE.PlaneGeometry(3,0.35),dashMat);
    d1.rotation.x=-Math.PI/2; d1.position.set(i,0.02,r); scene.add(d1);
    const d2=new THREE.Mesh(new THREE.PlaneGeometry(0.35,3),dashMat);
    d2.rotation.x=-Math.PI/2; d2.position.set(r,0.02,i); scene.add(d2);
  }
}

// building window textures
function buildingTexture(base,win){
  return canvasTexture((g,w,h)=>{
    g.fillStyle=base; g.fillRect(0,0,w,h);
    g.fillStyle=win;
    for(let y=8;y<h-10;y+=16) for(let x=8;x<w-10;x+=14){
      if(Math.random()>0.25) g.fillRect(x,y,9,10);
    }
  },128,256);
}
const bTexs=[
  buildingTexture('#8d6e63','#ffe9a8'), buildingTexture('#78909c','#fff3c4'),
  buildingTexture('#a1887f','#e8f4ff'), buildingTexture('#90a4ae','#ffd9a0'),
  buildingTexture('#b0bec5','#fff8e1'), buildingTexture('#7e8c8d','#ffe9a8')
];
const bMats=bTexs.map(t=>new THREE.MeshLambertMaterial({map:t}));

// buildings (2x2 per block)
for(const bx of BLOCK_CENTERS) for(const bz of BLOCK_CENTERS){
  for(const ox of [-12,12]) for(const oz of [-12,12]){
    if(Math.random()<0.12) continue; // empty lot
    const w=rand(15,19), d=rand(15,19), h=rand(14,52);
    const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),pick(bMats));
    m.position.set(bx+ox,h/2+0.5,bz+oz);
    m.castShadow=true; m.receiveShadow=true; scene.add(m);
    colliders.push({minX:bx+ox-w/2,maxX:bx+ox+w/2,minZ:bz+oz-d/2,maxZ:bz+oz+d/2});
    // rooftop box
    if(Math.random()<0.5){
      const rb=new THREE.Mesh(new THREE.BoxGeometry(w*0.4,2.5,d*0.4),new THREE.MeshLambertMaterial({color:0x555555}));
      rb.position.set(bx+ox,h+1.7,bz+oz); scene.add(rb);
    }
  }
}

// trees + street lights along sidewalks
const trunkMat=new THREE.MeshLambertMaterial({color:0x6d4c2f});
const leafMat=new THREE.MeshLambertMaterial({color:0x2e7d32});
const poleMat=new THREE.MeshLambertMaterial({color:0x37474f});
const lampMat=new THREE.MeshBasicMaterial({color:0xfff59d});
for(let i=0;i<70;i++){
  const onX=Math.random()<0.5;
  const r=pick(ROADS), along=rand(-200,200);
  const x=onX? r+10.5 : along, z=onX? along : r+10.5;
  if(Math.random()<0.55){
    const t=new THREE.Group();
    const trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.22,0.3,2.2,6),trunkMat); trunk.position.y=1.1; trunk.castShadow=true; t.add(trunk);
    const leaf=new THREE.Mesh(new THREE.ConeGeometry(1.7,3.6,7),leafMat); leaf.position.y=3.8; leaf.castShadow=true; t.add(leaf);
    t.position.set(x,0,z); scene.add(t);
  }else{
    const p=new THREE.Group();
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,5.4,5),poleMat); pole.position.y=2.7; p.add(pole);
    const lamp=new THREE.Mesh(new THREE.SphereGeometry(0.32,8,8),lampMat); lamp.position.y=5.5; p.add(lamp);
    p.position.set(x,0,z); scene.add(p);
  }
}

// clouds
const cloudMat=new THREE.MeshLambertMaterial({color:0xffffff,transparent:true,opacity:0.85});
const clouds=[];
for(let i=0;i<14;i++){
  const c=new THREE.Group();
  for(let j=0;j<3;j++){
    const s=new THREE.Mesh(new THREE.SphereGeometry(rand(4,8),7,6),cloudMat);
    s.position.set(j*rand(4,6)-6,rand(-1,1),rand(-2,2)); s.scale.y=0.45; c.add(s);
  }
  c.position.set(rand(-220,220),rand(55,85),rand(-220,220));
  scene.add(c); clouds.push(c);
}

// ---------- collision helpers ----------
function collideCircle(pos,radius){
  for(const c of colliders){
    const nx=clamp(pos.x,c.minX,c.maxX), nz=clamp(pos.z,c.minZ,c.maxZ);
    const dx=pos.x-nx, dz=pos.z-nz, d2=dx*dx+dz*dz;
    if(d2<radius*radius){
      if(d2>0.0001){
        const d=Math.sqrt(d2); pos.x=nx+dx/d*radius; pos.z=nz+dz/d*radius;
      }else{
        // inside: push out along smallest penetration
        const l=pos.x-c.minX, rr=c.maxX-pos.x, t=pos.z-c.minZ, bb=c.maxZ-pos.z;
        const m=Math.min(l,rr,t,bb);
        if(m===l)pos.x=c.minX-radius; else if(m===rr)pos.x=c.maxX+radius;
        else if(m===t)pos.z=c.minZ-radius; else pos.z=c.maxZ+radius;
      }
      return true;
    }
  }
  return false;
}

// ---------- cars ----------
const CAR_COLORS=[0xe74c3c,0x3498db,0xf1c40f,0x2ecc71,0x9b59b6,0xe67e22,0x1abc9c,0xecf0f1,0x34495e,0xff6b81];
function makeCarMesh(color,isPolice){
  const g=new THREE.Group();
  const bodyMat=new THREE.MeshLambertMaterial({color:isPolice?0xf5f6fa:color});
  const body=new THREE.Mesh(new THREE.BoxGeometry(2,0.62,4.3),bodyMat);
  body.position.y=0.62; body.castShadow=true; g.add(body);
  const cabin=new THREE.Mesh(new THREE.BoxGeometry(1.75,0.55,2.1),new THREE.MeshLambertMaterial({color:0x1a2530}));
  cabin.position.set(0,1.18,-0.15); cabin.castShadow=true; g.add(cabin);
  const wheelGeo=new THREE.CylinderGeometry(0.36,0.36,0.28,10);
  const wheelMat=new THREE.MeshLambertMaterial({color:0x111111});
  const wheels=[];
  for(const [wx,wz] of [[-0.95,1.45],[0.95,1.45],[-0.95,-1.45],[0.95,-1.45]]){
    const wh=new THREE.Mesh(wheelGeo,wheelMat);
    wh.rotation.z=Math.PI/2; wh.position.set(wx,0.36,wz); g.add(wh); wheels.push(wh);
  }
  const lightMat=new THREE.MeshBasicMaterial({color:0xfff9c4});
  for(const sx of [-0.6,0.6]){
    const hl=new THREE.Mesh(new THREE.BoxGeometry(0.42,0.16,0.06),lightMat);
    hl.position.set(sx,0.66,2.16); g.add(hl);
  }
  let barR=null,barB=null;
  if(isPolice){
    const stripe=new THREE.Mesh(new THREE.BoxGeometry(2.02,0.2,4.32),new THREE.MeshLambertMaterial({color:0x1a237e}));
    stripe.position.y=0.62; g.add(stripe);
    barR=new THREE.Mesh(new THREE.BoxGeometry(0.7,0.22,0.4),new THREE.MeshBasicMaterial({color:0xff0000}));
    barR.position.set(-0.38,1.55,-0.15); g.add(barR);
    barB=new THREE.Mesh(new THREE.BoxGeometry(0.7,0.22,0.4),new THREE.MeshBasicMaterial({color:0x2979ff}));
    barB.position.set(0.38,1.55,-0.15); g.add(barB);
  }
  return {group:g,wheels,barR,barB};
}

class Car{
  constructor(x,z,color,isPolice,ai){
    const m=makeCarMesh(color,isPolice);
    this.mesh=m.group; this.wheels=m.wheels; this.barR=m.barR; this.barB=m.barB;
    this.pos=new THREE.Vector3(x,0,z);
    this.angle=rand(0,Math.PI*2); this.speed=0;
    this.isPolice=!!isPolice; this.ai=ai||'parked'; // parked | traffic | police | player
    this.health=100; this.stolen=false; this.steerVis=0;
    this.dirIdx=randi(0,3); this.cruise=rand(9,14);
    this.mesh.position.copy(this.pos); this.mesh.rotation.y=this.angle;
    scene.add(this.mesh);
  }
  get forward(){ return new THREE.Vector3(Math.sin(this.angle),0,Math.cos(this.angle)); }
  updateWheels(){ for(const w of this.wheels) w.rotation.x+=this.speed*0.06; }
  dispose(){ scene.remove(this.mesh); }
}

// traffic lane logic: dirs 0:+X 1:-X 2:+Z 3:-Z ; lane offset 4 (right-hand)
const DIRV=[[1,0],[-1,0],[0,1],[0,-1]];
function snapToLane(car){
  const [dx,dz]=DIRV[car.dirIdx];
  if(dx!==0){ // moving along X, z is a road line
    let best=ROADS[0],bd=1e9;
    for(const r of ROADS){const d=Math.abs(car.pos.z-r); if(d<bd){bd=d;best=r;}}
    car.pos.z=best+(dx>0?4:-4);
  }else{
    let best=ROADS[0],bd=1e9;
    for(const r of ROADS){const d=Math.abs(car.pos.x-r); if(d<bd){bd=d;best=r;}}
    car.pos.x=best+(dz>0?4:-4);
  }
}
function trafficUpdate(car,dt){
  const [dx,dz]=DIRV[car.dirIdx];
  const prevX=car.pos.x, prevZ=car.pos.z;
  car.pos.x+=dx*car.cruise*dt; car.pos.z+=dz*car.cruise*dt;
  // crossed an intersection?
  let crossed=false;
  if(dx!==0){ for(const r of ROADS) if((prevX-r)*(car.pos.x-r)<=0 && Math.abs(prevX-r)>0.001) crossed=true; }
  else { for(const r of ROADS) if((prevZ-r)*(car.pos.z-r)<=0 && Math.abs(prevZ-r)>0.001) crossed=true; }
  if(crossed && Math.random()<0.55){
    const opts=[0,1,2,3].filter(d=>d!==car.dirIdx && d!==(car.dirIdx+ (car.dirIdx%2===0?1:-1))%4);
    // simpler: any except U-turn
    const uturn=(car.dirIdx+2)%4;
    const choices=[0,1,2,3].filter(d=>d!==uturn);
    car.dirIdx=pick(choices);
    snapToLane(car);
  }
  if(Math.abs(car.pos.x)>195||Math.abs(car.pos.z)>195){
    car.dirIdx=(car.dirIdx+2)%4; snapToLane(car);
    car.pos.x=clamp(car.pos.x,-190,190); car.pos.z=clamp(car.pos.z,-190,190);
  }
  const target=Math.atan2(DIRV[car.dirIdx][0],DIRV[car.dirIdx][1]);
  car.angle=angleLerp(car.angle,target,Math.min(1,dt*6));
  car.speed=car.cruise;
  car.mesh.position.copy(car.pos); car.mesh.rotation.y=car.angle;
  car.updateWheels();
}

// spawn traffic + parked cars
const cars=[];
function spawnTraffic(){
  for(let i=0;i<14;i++){
    const c=new Car(0,0,pick(CAR_COLORS),false,'traffic');
    c.dirIdx=randi(0,3);
    const [dx,dz]=DIRV[c.dirIdx];
    const r=pick(ROADS);
    if(dx!==0){ c.pos.z=r+(dx>0?4:-4); c.pos.x=rand(-180,180); }
    else { c.pos.x=r+(dz>0?4:-4); c.pos.z=rand(-180,180); }
    c.angle=Math.atan2(dx,dz);
    cars.push(c);
  }
  for(let i=0;i<12;i++){
    const r=pick(ROADS), along=rand(-170,170), side=Math.random()<0.5?-6.5:6.5;
    const alongX=Math.random()<0.5;
    const c=new Car(alongX?along:r+side, alongX?r+side:along, pick(CAR_COLORS),false,'parked');
    c.angle=alongX?Math.PI/2:0; c.speed=0;
    cars.push(c);
  }
}
spawnTraffic();
// guaranteed starter car right next to the player spawn (33,33)
{
  const starter=new Car(35.5,35,0xe74c3c,false,'parked');
  starter.angle=Math.PI/2; starter.speed=0;
  cars.push(starter);
  const starter2=new Car(30.5,35,0x3498db,false,'parked');
  starter2.angle=Math.PI/2; starter2.speed=0;
  cars.push(starter2);
}

// ---------- player character ----------
function makePerson(shirt,pants,skin){
  const g=new THREE.Group();
  const torso=new THREE.Mesh(new THREE.BoxGeometry(0.62,0.72,0.34),new THREE.MeshLambertMaterial({color:shirt}));
  torso.position.y=1.05; torso.castShadow=true; g.add(torso);
  const head=new THREE.Mesh(new THREE.SphereGeometry(0.24,10,8),new THREE.MeshLambertMaterial({color:skin}));
  head.position.y=1.68; head.castShadow=true; g.add(head);
  const legL=new THREE.Mesh(new THREE.BoxGeometry(0.22,0.72,0.24),new THREE.MeshLambertMaterial({color:pants}));
  legL.position.set(-0.16,0.36,0); g.add(legL);
  const legR=legL.clone(); legR.position.x=0.16; g.add(legR);
  const armL=new THREE.Mesh(new THREE.BoxGeometry(0.16,0.6,0.18),new THREE.MeshLambertMaterial({color:shirt}));
  armL.position.set(-0.42,1.08,0); g.add(armL);
  const armR=armL.clone(); armR.position.x=0.42; g.add(armR);
  return {group:g,legL,legR,armL,armR};
}
const playerP=makePerson(0x2980b9,0x2c3e50,0xf1c27d);
scene.add(playerP.group);
const player={
  pos:new THREE.Vector3(33,0,33), angle:0, speed:0,
  health:100, money:0, inCar:null, walkPhase:0, dead:false
};

// ---------- pedestrians ----------
const peds=[];
const PED_SHIRTS=[0xe74c3c,0x3498db,0xf39c12,0x9b59b6,0x1abc9c,0xecf0f1,0xff6b81,0x2ecc71];
function spawnPed(){
  const p=makePerson(pick(PED_SHIRTS),pick([0x2c3e50,0x34495e,0x7f8c8d,0x5d4037]),pick([0xf1c27d,0xe0ac69,0x8d5524,0xffdbac]));
  scene.add(p.group);
  const ped={mesh:p, pos:new THREE.Vector3(), angle:0, speed:rand(1.1,1.9), phase:rand(0,6), dead:0, flee:0, dirIdx:randi(0,3)};
  // place on sidewalk (offset 10 from road centre)
  const r=pick(ROADS), along=rand(-180,180), alongX=Math.random()<0.5;
  ped.pos.set(alongX?along:r+10, 0, alongX?r+10:along);
  ped.dirIdx=alongX?(Math.random()<0.5?0:1):(Math.random()<0.5?2:3);
  peds.push(ped);
}
for(let i=0;i<26;i++) spawnPed();

function pedUpdate(ped,dt){
  if(ped.dead>0){
    ped.dead-=dt;
    ped.mesh.group.rotation.x=lerp(ped.mesh.group.rotation.x,-Math.PI/2,dt*6);
    if(ped.dead<=0){
      ped.mesh.group.rotation.x=0;
      const r=pick(ROADS), along=rand(-180,180), alongX=Math.random()<0.5;
      ped.pos.set(alongX?along:r+10,0,alongX?r+10:along);
    }
    ped.mesh.group.position.copy(ped.pos);
    return;
  }
  // flee from fast nearby car
  let fleeX=0,fleeZ=0, danger=false;
  const threat = player.inCar ? player.inCar : null;
  if(threat && Math.abs(threat.speed)>4){
    const d=dist2d(ped.pos.x,ped.pos.z,threat.pos.x,threat.pos.z);
    if(d<8){ danger=true; fleeX=ped.pos.x-threat.pos.x; fleeZ=ped.pos.z-threat.pos.z; }
  }
  if(danger){
    const l=Math.hypot(fleeX,fleeZ)||1;
    ped.pos.x+=fleeX/l*5*dt; ped.pos.z+=fleeZ/l*5*dt;
    ped.angle=Math.atan2(fleeX,fleeZ);
    ped.phase+=dt*14;
  }else{
    const [dx,dz]=DIRV[ped.dirIdx];
    ped.pos.x+=dx*ped.speed*dt; ped.pos.z+=dz*ped.speed*dt;
    if(Math.abs(ped.pos.x)>195||Math.abs(ped.pos.z)>195) ped.dirIdx=(ped.dirIdx+2)%4;
    if(Math.random()<dt*0.25) ped.dirIdx=pick([0,1,2,3]);
    ped.angle=Math.atan2(dx,dz);
    ped.phase+=dt*7;
  }
  collideCircle(ped.pos,0.5);
  ped.mesh.group.position.copy(ped.pos);
  ped.mesh.group.rotation.y=ped.angle;
  const s=Math.sin(ped.phase)*0.55;
  ped.mesh.legL.rotation.x=s; ped.mesh.legR.rotation.x=-s;
  ped.mesh.armL.rotation.x=-s*0.7; ped.mesh.armR.rotation.x=s*0.7;
}

// ---------- pickups ----------
const pickups=[];
function makePickupMesh(){
  const g=new THREE.Group();
  const bag=new THREE.Mesh(new THREE.BoxGeometry(0.9,0.7,0.9),new THREE.MeshLambertMaterial({color:0x27ae60}));
  bag.position.y=0.6; bag.castShadow=true; g.add(bag);
  const band=new THREE.Mesh(new THREE.BoxGeometry(0.94,0.18,0.94),new THREE.MeshBasicMaterial({color:0xf9ca24}));
  band.position.y=0.6; g.add(band);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(1.1,0.07,8,24),new THREE.MeshBasicMaterial({color:0x2ed573}));
  ring.rotation.x=Math.PI/2; ring.position.y=0.15; g.add(ring);
  return g;
}
function randomRoadPoint(){
  const r=pick(ROADS), along=rand(-180,180), alongX=Math.random()<0.5;
  return new THREE.Vector3(alongX?along:r+rand(-5,5),0,alongX?r+rand(-5,5):along);
}
for(let i=0;i<8;i++){
  const m=makePickupMesh(); const p=randomRoadPoint(); m.position.copy(p);
  scene.add(m); pickups.push({mesh:m,pos:p,spin:rand(0,6)});
}

// ---------- toast (defined early: newCheckpoint() uses it) ----------
const toastEl=document.getElementById('toast');
let toastTimer=null;
function showToast(msg,color){
  if(!toastEl) return;
  toastEl.textContent=msg;
  toastEl.style.color=color||'#2ed573';
  toastEl.style.opacity='1';
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>toastEl.style.opacity='0',2400);
}

// ---------- checkpoint mission ----------
const checkpoint={mesh:null,pos:new THREE.Vector3(),time:0,active:false};
{
  const cyl=new THREE.Mesh(new THREE.CylinderGeometry(3.2,3.2,14,20,1,true),
    new THREE.MeshBasicMaterial({color:0xf9ca24,transparent:true,opacity:0.28,side:THREE.DoubleSide,depthWrite:false}));
  cyl.position.y=7; checkpoint.mesh=cyl; scene.add(cyl);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(3.2,0.18,8,28),new THREE.MeshBasicMaterial({color:0xf9ca24}));
  ring.rotation.x=Math.PI/2; ring.position.y=-6.8; checkpoint.mesh.add(ring);
}
function newCheckpoint(){
  checkpoint.pos.copy(randomRoadPoint());
  checkpoint.mesh.position.copy(checkpoint.pos);
  checkpoint.time=60; checkpoint.active=true;
  showToast('🎯 NEW CHECKPOINT — reach the yellow beacon!');
  beep(880,0.18,'square',0.12);
}
newCheckpoint();

// ---------- police ----------
const police=[];
function spawnPolice(){
  const want=game.wanted;
  while(police.length<want){
    const c=new Car(player.pos.x+rand(-40,40),player.pos.z+rand(-40,40),0xffffff,true,'police');
    c.pos.x=clamp(c.pos.x,-190,190); c.pos.z=clamp(c.pos.z,-190,190);
    cars.push(c); police.push(c);
  }
  while(police.length>want){
    const c=police.pop(); c.dispose();
    cars.splice(cars.indexOf(c),1);
  }
}
function policeUpdate(c,dt,t){
  const targetPos = player.inCar ? player.inCar.pos : player.pos;
  const dx=targetPos.x-c.pos.x, dz=targetPos.z-c.pos.z;
  const d=Math.hypot(dx,dz);
  const desired=Math.atan2(dx,dz);
  const diff=angleDiff(c.angle,desired);
  c.angle+=clamp(diff,-2.2*dt,2.2*dt);
  const maxSp = d>25?26: d>10?20:15;
  c.speed=lerp(c.speed,maxSp,dt*1.6);
  c.pos.x+=Math.sin(c.angle)*c.speed*dt;
  c.pos.z+=Math.cos(c.angle)*c.speed*dt;
  collideCircle(c.pos,1.7);
  c.pos.x=clamp(c.pos.x,-205,205); c.pos.z=clamp(c.pos.z,-205,205);
  // ram damage
  if(d<3.4 && player.inCar){
    damagePlayer(6*dt,true);
    if(Math.random()<dt*2) crashSound();
  }
  // flashing lights
  const ph=Math.floor(t*6)%2===0;
  if(c.barR) c.barR.material.color.setHex(ph?0xff0000:0x550000);
  if(c.barB) c.barB.material.color.setHex(ph?0x003366:0x2979ff);
  c.mesh.position.copy(c.pos); c.mesh.rotation.y=c.angle;
  c.updateWheels();
}

// ---------- game state ----------
const game={wanted:0,heat:0,crimeCooldown:0,paused:false,started:false,over:false,time:0,earned:0};
function addWanted(n){
  game.wanted=clamp(game.wanted+n,0,5);
  game.heat=0; game.crimeCooldown=10;
  spawnPolice(); updateStars();
}
function updateStars(){
  const el=document.getElementById('stars');
  let s='';
  for(let i=0;i<5;i++) s+= i<game.wanted? '<span class="on">★</span>' : '☆';
  el.innerHTML=s;
}
updateStars();

// ---------- input ----------
const keys={};
let camYaw=Math.PI*0.75, camPitch=0.42, camDist=10, dragging=false, lastMX=0,lastMY=0;
addEventListener('keydown',e=>{
  keys[e.code]=true;
  if(e.code==='KeyE'||e.code==='KeyF') toggleCar();
  if(e.code==='KeyP'||e.code==='Escape') togglePause();
  if(['Space','ArrowUp','ArrowDown'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup',e=>keys[e.code]=false);
canvas.addEventListener('pointerdown',e=>{dragging=true;lastMX=e.clientX;lastMY=e.clientY;});
addEventListener('pointerup',()=>dragging=false);
addEventListener('pointermove',e=>{
  if(!dragging)return;
  camYaw-=(e.clientX-lastMX)*0.005;
  camPitch=clamp(camPitch+(e.clientY-lastMY)*0.004,0.08,1.25);
  lastMX=e.clientX; lastMY=e.clientY;
});
addEventListener('wheel',e=>{ camDist=clamp(camDist+e.deltaY*0.02,5,22); },{passive:true});

// touch joystick + buttons
const joyVec={x:0,y:0};
const joyEl=document.getElementById('joy'), knob=document.getElementById('joyKnob');
let joyId=null;
function joyMove(e){
  const r=joyEl.getBoundingClientRect();
  let dx=e.clientX-(r.left+r.width/2), dy=e.clientY-(r.top+r.height/2);
  const l=Math.hypot(dx,dy), max=r.width/2-10;
  if(l>max){dx*=max/l;dy*=max/l;}
  knob.style.transform=`translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  joyVec.x=dx/max; joyVec.y=dy/max;
}
joyEl.addEventListener('pointerdown',e=>{joyId=e.pointerId;joyEl.setPointerCapture(joyId);joyMove(e);});
joyEl.addEventListener('pointermove',e=>{if(e.pointerId===joyId)joyMove(e);});
const joyEnd=e=>{if(e.pointerId===joyId){joyId=null;joyVec.x=joyVec.y=0;knob.style.transform='translate(-50%,-50%)';}};
joyEl.addEventListener('pointerup',joyEnd); joyEl.addEventListener('pointercancel',joyEnd);
function bindBtn(id,down,up){
  const el=document.getElementById(id);
  el.addEventListener('pointerdown',e=>{e.preventDefault();down();});
  el.addEventListener('pointerup',()=>up&&up());
  el.addEventListener('pointerleave',()=>up&&up());
}
let touchGas=false,touchBrake=false;
bindBtn('btnGas',()=>touchGas=true,()=>touchGas=false);
bindBtn('btnBrake',()=>touchBrake=true,()=>touchBrake=false);
bindBtn('btnEnter',()=>toggleCar());
bindBtn('btnCam',()=>{camYaw+=Math.PI/2;});

function inputVec(){
  let x=0,z=0;
  if(keys['KeyW']||keys['ArrowUp'])z+=1;
  if(keys['KeyS']||keys['ArrowDown'])z-=1;
  if(keys['KeyA']||keys['ArrowLeft'])x-=1;
  if(keys['KeyD']||keys['ArrowRight'])x+=1;
  x+=joyVec.x; z-=joyVec.y;
  const l=Math.hypot(x,z); if(l>1){x/=l;z/=l;}
  return {x,z};
}

// ---------- enter / exit car ----------
function nearestCar(){
  let best=null,bd=4.2;
  for(const c of cars){
    if(c===player.inCar)continue;
    const d=dist2d(player.pos.x,player.pos.z,c.pos.x,c.pos.z);
    if(d<bd){bd=d;best=c;}
  }
  return best;
}
function toggleCar(){
  if(!game.started||game.paused||game.over)return;
  if(player.inCar){
    const c=player.inCar;
    const fx=Math.sin(c.angle), fz=Math.cos(c.angle);
    player.pos.set(c.pos.x+fz*2.2,0,c.pos.z-fx*2.2);
    player.inCar=null; c.ai = c.isPolice?'police':'parked'; c.speed=0;
    if(c.isPolice){ c.ai='police'; }
    playerP.group.visible=true;
    document.getElementById('speedo').style.display='none';
    showToast('🚶 On foot');
  }else{
    const c=nearestCar();
    if(!c)return;
    player.inCar=c; c.ai='player';
    if(!c.stolen){
      c.stolen=true;
      if(c.isPolice){ addWanted(2); showToast('🚓 You stole a POLICE CAR! +2★','#ff6b81'); }
      else { addWanted(1); showToast('🚗 Car stolen! +1★','#ff6b81'); }
      beep(220,0.25,'sawtooth',0.15);
    }
    playerP.group.visible=false;
    document.getElementById('speedo').style.display='block';
    showToast('🚗 Driving — WASD to drive, E to exit');
  }
}

// ---------- damage ----------
function damagePlayer(n,fromPolice){
  if(game.over)return;
  player.health-=n;
  if(player.health<=0){ player.health=0; gameOver(); }
}
function damageCar(c,n){
  c.health-=n;
  if(c.health<=0 && c===player.inCar){
    showToast('💥 Car wrecked! Get out (E)','#ff6b81');
    c.health=25; damagePlayer(15);
  }
}

// ---------- online registration and shared high scores ----------
let registration = null;
try { registration = JSON.parse(localStorage.getItem('grandCityPlayer') || 'null'); } catch (_) {}
const registrationStatus = document.getElementById('registrationStatus');
const registerForm = document.getElementById('registerForm');
const playButton = document.getElementById('playBtn');
function applyRegistration(){
  if(registration && typeof registration.token === 'string' && typeof registration.name === 'string'){
    registrationStatus.textContent = 'Ready to play as ' + registration.name + ' (saved in this browser).';
    registerForm.style.display='none'; playButton.disabled=false;
  } else { registration=null; playButton.disabled=true; registerForm.style.display='block'; }
}
async function refreshLeaderboard(){
  const status=document.getElementById('leaderboardStatus'), list=document.getElementById('leaderboardList');
  try {
    const response=await fetch('/api/leaderboard', {cache:'no-store'});
    if(!response.ok) throw new Error('unavailable');
    const data=await response.json(); list.replaceChildren();
    status.textContent=data.players.length ? 'Best cash earned in a single game' : 'No players yet. Be the first to register!';
    data.players.forEach((p,i)=>{
      const li=document.createElement('li'), name=document.createElement('span'), score=document.createElement('strong');
      name.textContent=(i+1)+'. '+p.name; score.textContent='$'+Number(p.score).toLocaleString(); li.append(name,score); list.append(li);
    });
  }catch(e){status.textContent='Leaderboard unavailable. Open the game through its online server.';}
}
registerForm.addEventListener('submit',async e=>{
  e.preventDefault(); const button=document.getElementById('registerBtn'); button.disabled=true; registrationStatus.textContent='Registering...';
  try {
    const response=await fetch('/api/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:document.getElementById('playerName').value})});
    const data=await response.json(); if(!response.ok) throw new Error(data.error||'Registration failed.');
    registration=data;
    try{localStorage.setItem('grandCityPlayer',JSON.stringify(data));}catch(_){}
    applyRegistration(); refreshLeaderboard();
  }catch(err){ registrationStatus.textContent=err.message==='Failed to fetch'?'Server unavailable. Open the online game preview.':err.message; }
  finally{button.disabled=false;}
});
async function saveScore(){
  if(!registration || !game.started) return;
  try{
    const r=await fetch('/api/score',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:registration.token,score:player.money})});
    if(!r.ok) throw new Error('Score not saved');
  }catch(e){ console.warn('Score could not be saved to the leaderboard.'); }
}
applyRegistration(); refreshLeaderboard();

// ---------- UI wiring ----------
document.getElementById('playBtn').addEventListener('click',()=>{
  initAudio();
  document.getElementById('startScreen').style.display='none';
  document.getElementById('hud').style.display='block';
  game.started=true;
  showToast('🎮 Welcome to Grand City Auto VII!');
});
function togglePause(){
  if(!game.started||game.over)return;
  game.paused=!game.paused;
  document.getElementById('pauseScreen').style.display=game.paused?'flex':'none';
}
document.getElementById('resumeBtn').addEventListener('click',togglePause);
document.getElementById('restartBtn2').addEventListener('click',()=>location.reload());
document.getElementById('restartBtn').addEventListener('click',()=>location.reload());
function gameOver(){
  game.over=true;
  saveScore();
  document.getElementById('finalStats').innerHTML=
    `💰 Money earned: <b style="color:#2ed573">$${player.money}</b><br>⭐ Max wanted level reached<br>🎯 Checkpoints completed: ${game.checkpoints||0}`;
  document.getElementById('gameOverScreen').style.display='flex';
  document.getElementById('hud').style.display='none';
  if(engineGain)engineGain.gain.value=0;
  if(sirenGain)sirenGain.gain.value=0;
  beep(160,0.6,'sawtooth',0.2);
}
game.checkpoints=0;

// ---------- minimap ----------
const mm=document.getElementById('minimap').getContext('2d');
function drawMinimap(){
  const S=300, half=WORLD+10;
  const toMap=(x,z)=>[(x+half)/(half*2)*S,(z+half)/(half*2)*S];
  mm.fillStyle='#1c2b1c'; mm.fillRect(0,0,S,S);
  // roads
  mm.strokeStyle='#4a4f57'; mm.lineWidth=7;
  for(const r of ROADS){
    let[a,b]=toMap(r,-half),[c,d]=toMap(r,half);
    mm.beginPath();mm.moveTo(a,b);mm.lineTo(c,d);mm.stroke();
    [a,b]=toMap(-half,r);[c,d]=toMap(half,r);
    mm.beginPath();mm.moveTo(a,b);mm.lineTo(c,d);mm.stroke();
  }
  // buildings
  mm.fillStyle='#6b7280';
  for(const c of colliders){
    const [x1,y1]=toMap(c.minX,c.minZ),[x2,y2]=toMap(c.maxX,c.maxZ);
    mm.fillRect(x1,y1,x2-x1,y2-y1);
  }
  // pickups
  mm.fillStyle='#2ed573';
  for(const p of pickups){const[x,y]=toMap(p.pos.x,p.pos.z);mm.beginPath();mm.arc(x,y,3.4,0,7);mm.fill();}
  // checkpoint
  if(checkpoint.active){const[x,y]=toMap(checkpoint.pos.x,checkpoint.pos.z);
    mm.fillStyle='#f9ca24';mm.beginPath();mm.arc(x,y,5,0,7);mm.fill();}
  // traffic
  mm.fillStyle='#f5f6fa';
  for(const c of cars){ if(c.ai==='traffic'||c.ai==='parked'){const[x,y]=toMap(c.pos.x,c.pos.z);mm.fillRect(x-1.6,y-1.6,3.2,3.2);} }
  // police
  for(const c of police){const[x,y]=toMap(c.pos.x,c.pos.z);
    mm.fillStyle=Math.floor(game.time*4)%2?'#ff4757':'#3742fa';
    mm.beginPath();mm.arc(x,y,4,0,7);mm.fill();}
  // player arrow
  const pp=player.inCar?player.inCar.pos:player.pos;
  const pa=player.inCar?player.inCar.angle:player.angle;
  const [px,py]=toMap(pp.x,pp.z);
  mm.save(); mm.translate(px,py); mm.rotate(Math.atan2(Math.sin(pa),-Math.cos(pa))+Math.PI);
  mm.fillStyle='#ffffff'; mm.beginPath(); mm.moveTo(0,-7); mm.lineTo(4.5,5); mm.lineTo(-4.5,5); mm.closePath(); mm.fill();
  mm.restore();
}

// ---------- HUD update ----------
const hpFill=document.getElementById('hpFill'), carFill=document.getElementById('carFill'),
      moneyEl=document.getElementById('money'), speedVal=document.getElementById('speedVal'),
      objEl=document.getElementById('objective'), promptEl=document.getElementById('prompt');
function updateHUD(){
  hpFill.style.width=clamp(player.health,0,100)+'%';
  carFill.style.width=clamp(player.inCar?player.inCar.health:100,0,100)+'%';
  moneyEl.textContent='$'+player.money;
  if(player.inCar) speedVal.textContent=Math.round(Math.abs(player.inCar.speed)*3.6);
  if(checkpoint.active){
    const pp=player.inCar?player.inCar.pos:player.pos;
    const d=Math.round(dist2d(pp.x,pp.z,checkpoint.pos.x,checkpoint.pos.z));
    objEl.innerHTML=`🎯 Reach the checkpoint — <b>${d}m</b> &nbsp;•&nbsp; ⏱ <b>${Math.ceil(checkpoint.time)}s</b> &nbsp;•&nbsp; Reward <b>$500</b>`;
  }
  const near=nearestCar();
  if(!player.inCar && near){ promptEl.style.display='block'; promptEl.textContent='Press E to enter car 🚗'; }
  else if(player.inCar){ promptEl.style.display='block'; promptEl.textContent='Press E to exit car'; }
  else promptEl.style.display='none';
}

// ---------- main update ----------
const clock=new THREE.Clock();
let sirenPhase=0;

function update(dt){
  game.time+=dt;
  const iv=inputVec();
  const sprint=(keys['ShiftLeft']||keys['ShiftRight'])?1.7:1;

  // ----- player on foot -----
  if(!player.inCar){
    const moving=Math.hypot(iv.x,iv.z)>0.1;
    if(moving){
      // camera-relative movement
      const sin=Math.sin(camYaw), cos=Math.cos(camYaw);
      const wx=(iv.x*cos - iv.z*sin), wz=(-iv.x*sin - iv.z*cos);
      // forward on screen = away from camera
      const fx=-Math.sin(camYaw), fz=-Math.cos(camYaw);
      const rx=Math.cos(camYaw), rz=-Math.sin(camYaw);
      const mx=rx*iv.x + fx*iv.z, mz=rz*iv.x + fz*iv.z;
      const sp=6.2*sprint;
      player.pos.x+=mx*sp*dt; player.pos.z+=mz*sp*dt;
      player.angle=Math.atan2(mx,mz);
      player.walkPhase+=dt*(sprint>1?13:9);
    }
    collideCircle(player.pos,0.55);
    player.pos.x=clamp(player.pos.x,-205,205); player.pos.z=clamp(player.pos.z,-205,205);
    playerP.group.position.copy(player.pos);
    playerP.group.rotation.y=player.angle;
    const s=moving?Math.sin(player.walkPhase)*0.6:0;
    playerP.legL.rotation.x=s; playerP.legR.rotation.x=-s;
    playerP.armL.rotation.x=-s*0.8; playerP.armR.rotation.x=s*0.8;
    playerP.group.position.y=moving?Math.abs(Math.sin(player.walkPhase))*0.06:0;
    // slow health regen
    player.health=Math.min(100,player.health+dt*1.2);
  }
  // ----- driving -----
  else{
    const c=player.inCar;
    const gas = iv.z>0.1 || touchGas;
    const brake = iv.z<-0.1 || touchBrake;
    const steerIn = iv.x;
    const maxSp=(keys['ShiftLeft']||keys['ShiftRight'])?34:26;
    if(gas) c.speed+=16*dt;
    else if(brake) c.speed-= (c.speed>0.5?30:10)*dt;
    else c.speed-=c.speed*1.4*dt; // drag
    c.speed=clamp(c.speed,-11,maxSp);
    if(Math.abs(c.speed)>0.1){
      const steer=clamp(steerIn,-1,1)*1.9*dt*Math.sign(c.speed)*clamp(Math.abs(c.speed)/6,0,1);
      c.angle+=steer;
    }
    if(keys['Space']) c.speed-=c.speed*3*dt; // handbrake
    const prevX=c.pos.x, prevZ=c.pos.z;
    c.pos.x+=Math.sin(c.angle)*c.speed*dt;
    c.pos.z+=Math.cos(c.angle)*c.speed*dt;
    const hit=collideCircle(c.pos,1.7);
    if(hit && Math.abs(c.speed)>6){
      crashSound(); damageCar(c,Math.abs(c.speed)*0.55); damagePlayer(Math.abs(c.speed)*0.18);
      c.speed*=-0.25;
    }
    c.pos.x=clamp(c.pos.x,-205,205); c.pos.z=clamp(c.pos.z,-205,205);
    player.pos.copy(c.pos); player.angle=c.angle;
    c.mesh.position.copy(c.pos); c.mesh.rotation.y=c.angle;
    c.updateWheels();
    // run over pedestrians
    for(const ped of peds){
      if(ped.dead>0)continue;
      if(dist2d(ped.pos.x,ped.pos.z,c.pos.x,c.pos.z)<1.9 && Math.abs(c.speed)>3){
        ped.dead=9; addWanted(1);
        showToast('⚠️ You hit a pedestrian! +1★','#ff6b81');
        crashSound(); c.speed*=0.75;
      }
    }
    // hit traffic / parked cars
    for(const o of cars){
      if(o===c||o.ai==='player')continue;
      const d=dist2d(o.pos.x,o.pos.z,c.pos.x,c.pos.z);
      if(d<3.2 && Math.abs(c.speed)>4){
        crashSound(); damageCar(c,Math.abs(c.speed)*0.4); damageCar(o,Math.abs(c.speed)*0.5);
        const push=0.5;
        o.pos.x+=(o.pos.x-c.pos.x)/d*push; o.pos.z+=(o.pos.z-c.pos.z)/d*push;
        if(o.isPolice) addWanted(1);
        c.speed*=0.55;
      }
    }
    // engine sound
    if(engineGain){
      engineGain.gain.value=0.03+Math.abs(c.speed)/maxSp*0.05;
      engineOsc.frequency.value=55+Math.abs(c.speed)*3.2;
    }
  }

  // ----- traffic -----
  for(const c of cars){
    if(c.ai==='traffic') trafficUpdate(c,dt);
    else if(c.ai==='parked'){ c.mesh.position.copy(c.pos); c.mesh.rotation.y=c.angle; }
    else if(c.ai==='police') policeUpdate(c,dt,game.time);
  }

  // ----- pedestrians -----
  for(const p of peds) pedUpdate(p,dt);

  // ----- pickups -----
  const pp=player.inCar?player.inCar.pos:player.pos;
  for(const p of pickups){
    p.spin+=dt*2.4;
    p.mesh.rotation.y=p.spin;
    p.mesh.position.y=Math.sin(p.spin*1.4)*0.15;
    if(dist2d(pp.x,pp.z,p.pos.x,p.pos.z)<(player.inCar?3:1.8)){
      player.money+=250; game.earned+=250; saveScore();
      showToast('💰 +$250 cash!');
      beep(1320,0.12,'square',0.12); setTimeout(()=>beep(1760,0.15,'square',0.1),90);
      p.pos.copy(randomRoadPoint()); p.mesh.position.copy(p.pos);
    }
  }

  // ----- checkpoint -----
  if(checkpoint.active){
    checkpoint.time-=dt;
    checkpoint.mesh.rotation.y+=dt*1.2;
    checkpoint.mesh.position.y=7+Math.sin(game.time*2)*0.4;
    if(dist2d(pp.x,pp.z,checkpoint.pos.x,checkpoint.pos.z)<4){
      player.money+=500; game.earned+=500; game.checkpoints=(game.checkpoints||0)+1; saveScore();
      showToast('✅ Checkpoint complete! +$500');
      beep(880,0.12,'square',0.12); setTimeout(()=>beep(1174,0.12,'square',0.12),110); setTimeout(()=>beep(1568,0.2,'square',0.12),220);
      newCheckpoint();
    }else if(checkpoint.time<=0){
      showToast('⏰ Checkpoint failed — new one assigned','#ff6b81');
      newCheckpoint();
    }
  }

  // ----- wanted decay -----
  if(game.crimeCooldown>0) game.crimeCooldown-=dt;
  else if(game.wanted>0){
    game.heat+=dt;
    let nearestPolice=999;
    for(const c of police) nearestPolice=Math.min(nearestPolice,dist2d(c.pos.x,c.pos.z,pp.x,pp.z));
    if(game.heat>7 && nearestPolice>35){
      game.wanted--; game.heat=0; updateStars(); spawnPolice();
      if(game.wanted===0) showToast('😎 You lost the cops!');
      else showToast('⭐ Wanted level down: '+game.wanted+'★');
    }
  }

  // ----- siren sound -----
  if(sirenGain){
    let near=999;
    for(const c of police) near=Math.min(near,dist2d(c.pos.x,c.pos.z,pp.x,pp.z));
    if(near<60){
      sirenPhase+=dt*7;
      sirenOsc.frequency.value=650+Math.sin(sirenPhase)*180;
      sirenGain.gain.value=clamp(0.05*(1-near/60),0,0.05);
    }else sirenGain.gain.value=0;
  }
  if(!player.inCar && engineGain) engineGain.gain.value=0;

  // ----- clouds -----
  for(const c of clouds){ c.position.x+=dt*1.2; if(c.position.x>240)c.position.x=-240; }

  // ----- camera -----
  const focus=player.inCar?player.inCar.pos:player.pos;
  const dist=player.inCar?camDist+3:camDist;
  const cx=focus.x+Math.sin(camYaw)*Math.cos(camPitch)*dist;
  const cz=focus.z+Math.cos(camYaw)*Math.cos(camPitch)*dist;
  const cy=2.2+Math.sin(camPitch)*dist;
  camera.position.lerp(new THREE.Vector3(cx,cy,cz),Math.min(1,dt*7));
  camera.lookAt(focus.x,player.inCar?1.2:1.6,focus.z);
  // sun follows for crisp shadows
  sun.position.set(focus.x+60,90,focus.z+35);
  sun.target.position.set(focus.x,0,focus.z);

  updateHUD();
  drawMinimap();
}

// ---------- loop ----------
function loop(){
  requestAnimationFrame(loop);
  const dt=Math.min(clock.getDelta(),0.05);
  if(game.started && !game.paused && !game.over) update(dt);
  else{
    // idle camera orbit on menus
    game.time+=dt;
    const t=game.time*0.08;
    camera.position.set(Math.sin(t)*55,26,Math.cos(t)*55);
    camera.lookAt(0,4,0);
    for(const c of clouds){ c.position.x+=dt*1.2; if(c.position.x>240)c.position.x=-240; }
    for(const c of cars) if(c.ai==='traffic') trafficUpdate(c,dt);
    for(const p of peds) pedUpdate(p,dt);
    for(const pk of pickups){ pk.spin+=dt*2.4; pk.mesh.rotation.y=pk.spin; }
  }
  renderer.render(scene,camera);
}
loop();

addEventListener('resize',()=>{
  camera.aspect=innerWidth/innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth,innerHeight);
});
