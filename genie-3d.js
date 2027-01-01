/* CAM ERA — rigged humanoid robot renderer.
   Uses the licensed 163-joint male/female GLB foundations.
   Human meshes are rendered as engineered metallic body shells and layered armour;
   each character receives a distinct finish and animated rig. */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

(() => {
"use strict";
const ROOT = new URL("./", import.meta.url);
const MODELS = {
  male: new URL("male-base-mesh-base_male.glb", ROOT).href,
  female: new URL("female-base-mesh-base_female.glb", ROOT).href
};
const profiles = {
 churchill:{gender:"male",metal:0x8fa9bd,light:0x45d8f4,dark:0x10283b,glow:0x4be9ff,accent:0x9befff,helmet:0},
 marin:{gender:"male",metal:0x789d91,light:0x48d7a5,dark:0x102d2b,glow:0x62ffd0,accent:0xb0ffe4,helmet:1},
 ash:{gender:"male",metal:0x9b8876,light:0xe49a4e,dark:0x30231d,glow:0xffb45f,accent:0xffd19a,helmet:2},
 jennifer:{gender:"female",metal:0xbca9c5,light:0xe18acb,dark:0x30243a,glow:0xffa9e9,accent:0xffd8f3,helmet:3},
 echo:{gender:"female",metal:0x9da9c5,light:0x879fff,dark:0x1d2742,glow:0xa9baff,accent:0xd5dcff,helmet:4},
 shimmer:{gender:"female",metal:0xc5b58d,light:0xe4c96c,dark:0x342b1b,glow:0xffe69a,accent:0xfff2c5,helmet:5},
 alloy:{gender:"female",metal:0x9bb4c4,light:0x62c8f5,dark:0x172b3d,glow:0x8ce7ff,accent:0xcaf5ff,helmet:6}
};
const live = new WeakMap();
const loader = new GLTFLoader();
const v = (x,y,z)=>new THREE.Vector3(x,y,z);
function material(color, metalness=.88, roughness=.24, emissive=0x000000, intensity=0) {
 return new THREE.MeshStandardMaterial({color,metalness,roughness,emissive,emissiveIntensity:intensity});
}
function plate(parent,name,geometry,mat,pos,scale,rot) {
 const m=new THREE.Mesh(geometry,mat);m.name=name;m.position.set(...pos);m.scale.set(...scale);
 if(rot)m.rotation.set(...rot);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;
}
function sphere(parent,name,mat,pos,scale) {
 return plate(parent,name,new THREE.SphereGeometry(1,32,24),mat,pos,scale);
}
function capsule(parent,name,mat,pos,scale) {
 return plate(parent,name,new THREE.CapsuleGeometry(.5,1,6,12),mat,pos,scale);
}
function shield(parent,name,mat,pos,width,height,depth=.035){const q=new THREE.Shape();q.moveTo(-width*.5,-height*.34);q.lineTo(-width*.39,height*.36);q.lineTo(-width*.18,height*.5);q.lineTo(width*.18,height*.5);q.lineTo(width*.39,height*.36);q.lineTo(width*.5,-height*.34);q.lineTo(width*.24,-height*.5);q.lineTo(-width*.24,-height*.5);q.closePath();const g=new THREE.ExtrudeGeometry(q,{depth,steps:1,bevelEnabled:true,bevelSegments:3,bevelSize:Math.min(width,height)*.045,bevelThickness:.012});const m=new THREE.Mesh(g,mat);m.name=name;m.position.set(...pos);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;}
function ring(parent,name,mat,pos,radius,tube){const m=new THREE.Mesh(new THREE.TorusGeometry(radius,tube,10,36),mat);m.name=name;m.position.set(...pos);parent.add(m);return m;}
function findBone(bones,...names){for(const n of names)if(bones[n])return bones[n];return null;}
function addArmour(model,bones,id,p) {
 const metal=material(p.metal,.92,.22),edge=material(p.light,.86,.2,p.glow,.18),
       dark=material(p.dark,.72,.32),glow=material(p.glow,.42,.16,p.glow,1.15);
 const glass=new THREE.MeshPhysicalMaterial({color:0x061522,metalness:.45,roughness:.1,clearcoat:1,clearcoatRoughness:.08});
 const limb=p.gender==="female"?.88:1;
 // The underlying rigged body is given a continuous metallic robotic finish, never a bare skin material.
 model.traverse(o=>{
  if(!o.isSkinnedMesh)return;
  o.material=material(p.metal,.84,.3,p.dark,.045);
  o.material.side=THREE.DoubleSide;
  o.castShadow=true;o.receiveShadow=true;
 });
 const torso=new THREE.Group();torso.name="precision-torso-armour";torso.scale.y=p.gender==="female"?.892:1;model.add(torso);
 shield(torso,"upper-chest-breastplate",metal,[0,1.205,.255],.59,.37,.055);
 shield(torso,"left-pectoral-shell",edge,[-.155,1.205,.315],.255,.255,.035);
 shield(torso,"right-pectoral-shell",edge,[.155,1.205,.315],.255,.255,.035);
 shield(torso,"sternum-keel",dark,[0,1.105,.36],.115,.34,.045);
 shield(torso,"clavicle-bridge",metal,[0,1.39,.22],.61,.105,.045);
 ring(torso,"reactor-outer-ring",edge,[0,1.17,.405],.105,.014);
 const reactor=new THREE.Mesh(new THREE.CylinderGeometry(.082,.082,.028,40),glow);reactor.name="reactor-core";reactor.rotation.x=Math.PI/2;reactor.position.set(0,1.17,.405);torso.add(reactor);
 for(const side of [-1,1]){shield(torso,"rib-side-guard",dark,[side*.255,1.02,.19],.105,.28,.035).rotation.z=side*.12;shield(torso,"waist-flank-plate",edge,[side*.18,.86,.19],.13,.16,.035).rotation.z=side*-.18;}
 for(const s of [-1,1]){
  const shoulder=findBone(bones,s<0?"shoulder01.L":"shoulder01.R");
  if(shoulder){
   sphere(shoulder,"shoulder-shell",metal,[0,0,0],[.135,.115,.13]);
   sphere(shoulder,"shoulder-inlay",edge,[0,.018,.104],[.072,.065,.025]);
   sphere(shoulder,"shoulder-bearing",dark,[0,-.08,0],[.075,.075,.075]);
   shield(shoulder,"shoulder-cap",edge,[0,.015,.095],.19,.18,.035);
  }
  const upper=findBone(bones,s<0?"upperarm01.L":"upperarm01.R");
  if(upper){capsule(upper,"upper-arm-gauntlet",metal,[0,.065*limb,0],[.095,.205*limb,.10]);shield(upper,"upper-arm-outer-panel",edge,[0,.065*limb,.09],.115,.19*limb,.025);}
  const upper2=findBone(bones,s<0?"upperarm02.L":"upperarm02.R");if(upper2)capsule(upper2,"upper-arm-inner-shell",dark,[0,.035,0],[.073,.15,.078]);
  const fore=findBone(bones,s<0?"lowerarm01.L":"lowerarm01.R");
  if(fore){capsule(fore,"forearm-gauntlet",metal,[0,.055,0],[.082,.19,.088]);shield(fore,"forearm-outer-plate",edge,[0,.055,.074],.105,.20,.025);sphere(fore,"forearm-light",glow,[0,.07,.092],[.018,.075,.012]);}
  const fore2=findBone(bones,s<0?"lowerarm02.L":"lowerarm02.R");if(fore2)capsule(fore2,"elbow-flexure-guard",dark,[0,.025,0],[.07,.105,.075]);
  const wrist=findBone(bones,s<0?"wrist.L":"wrist.R");
  if(wrist){
   sphere(wrist,"wrist-bearing",dark,[0,0,0],[.058,.052,.058]);
   sphere(wrist,"wrist-cuff",edge,[0,.012,0],[.066,.035,.066]);
   shield(wrist,"dorsal-hand-armour",metal,[0,-.045,.026],.115,.125,.018);
   shield(wrist,"knuckle-bridge",edge,[0,-.105,.035],.105,.035,.018);
  }
  // Each hand receives articulated metallic finger caps and knuckle rings.
  for(let finger=1;finger<=5;finger++){
   for(let segment=1;segment<=3;segment++){
    const bone=findBone(bones,`finger${finger}-${segment}.${s<0?"L":"R"}`);
    if(!bone)continue;
    const length=segment===1?.055:.043;
    capsule(bone,"finger-armour-"+finger+"-"+segment,metal,[0,-length*.2,0],[.013,length*.82,.014]);
    sphere(bone,"finger-joint-ring-"+finger+"-"+segment,edge,[0,-length*.68,.006],[.014,.009,.014]);
   }
  }
  const thigh=findBone(bones,s<0?"upperleg01.L":"upperleg01.R");
  if(thigh){
   capsule(thigh,"thigh-armour",metal,[0,.035*limb,0],[.125,.205*limb,.125]);
   shield(thigh,"thigh-front-cuirass",edge,[0,.035*limb,.108],.17,.20*limb,.028);
   sphere(thigh,"thigh-inset",glow,[0,.04,.13],[.018,.085*limb,.012]);
  }
  const shin=findBone(bones,s<0?"lowerleg01.L":"lowerleg01.R");
  if(shin){
   capsule(shin,"shin-armour",metal,[0,.035*limb,0],[.10,.195*limb,.105]);
   shield(shin,"knee-hinge-cover",edge,[0,.045*limb,.105],.15,.13,.035);
   shield(shin,"shin-front-plate",metal,[0,-.055*limb,.095],.13,.18*limb,.028);
  }
  const foot=findBone(bones,s<0?"foot.L":"foot.R");
  if(foot){
   sphere(foot,"ankle-bearing",dark,[0,0,0],[.075,.065,.08]);
   shield(foot,"boot-upper-shell",metal,[0,-.005,.035],.19,.12,.07);
   sphere(foot,"toe-shell",metal,[0,-.035,.065],[.095,.045,.15]);
   shield(foot,"boot-toe-guard",edge,[0,-.03,.15],.16,.065,.025);
   for(let vent=0;vent<3;vent++)shield(foot,"boot-vent-"+vent,dark,[(vent-1)*.045,-.008,.09],.018,.07,.012);
   for(let toe=1;toe<=5;toe++)for(let segment=1;segment<=3;segment++){
    const toeBone=findBone(bones,`toe${toe}-${segment}.${s<0?"L":"R"}`);
    if(toeBone)capsule(toeBone,"toe-joint-armour-"+toe+"-"+segment,metal,[0,-.012,0],[.018,.032,.019]);
   }
  }
 }
 // Waist, pelvis and segmented spine armour.
 shield(torso,"pelvic-cuirass",metal,[0,.785,.045],.49,.23,.06);
 for(let i=0;i<4;i++){const y=.91+i*.065;shield(torso,"abdominal-flex-plate-"+i,i%2?edge:metal,[0,y,.245],.255-i*.012,.062,.035);}
 shield(torso,"lower-abdominal-keel",dark,[0,.78,.105],.16,.12,.035);
 const spine=findBone(bones,"spine03","spine02");
 if(spine){shield(spine,"rear-spinal-shield",metal,[0,.02,-.115],.28,.36,.055);sphere(spine,"back-reactor",glow,[0,.04,-.17],[.075,.11,.025]);for(let i=0;i<3;i++)capsule(spine,"spine-vent-"+i,dark,[0,-.08+i*.075,-.174],[.12,.018,.012]);}
 const neck=findBone(bones,"neck03","neck02");if(neck){sphere(neck,"neck-core",dark,[0,.015,0],[.075,.10,.075]);for(const side of [-1,1])sphere(neck,"neck-actuator",edge,[side*.065,.015,0],[.025,.075,.03]);}
 // Robotic head enclosure: crown, cheek guards, optical eyes and jaw actuator.
 const head=findBone(bones,"head");
 if(head){
  sphere(head,"cranial-shell",metal,[0,.035,0],[.155,.18,.145]);
  shield(head,"face-visor",glass,[0,-.008,.119],.235,.112,.035);
  shield(head,"brow-rail",edge,[0,.075,.145],.25,.042,.025);
  shield(head,"chin-guard",metal,[0,-.115,.105],.17,.075,.04);
  for(const side of [-1,1]){shield(head,"cheek-guard",metal,[side*.105,-.055,.065],.07,.14,.035).rotation.z=side*.16;sphere(head,"temple-pivot",dark,[side*.145,.015,0],[.045,.065,.065]);ring(head,"temple-bearing-ring",edge,[side*.16,.015,0],.033,.009);}
  const jaw=findBone(bones,"jaw");
  if(jaw){
   sphere(jaw,"jaw-actuator",dark,[0,0,-.015],[.075,.028,.035]);
   sphere(jaw,"jaw-front-plate",edge,[0,-.045,.018],[.068,.018,.02]);
  }
  for(const side of ["L","R"]){
   const eye=findBone(bones,"eye."+side);
   if(eye)sphere(eye,"eye-gimbal",edge,[0,0,0],[.028,.028,.028]);
  }
  for(const s of [-1,1]){
   sphere(head,"optic-socket",dark,[s*.058,.012,.16],[.047,.036,.022]);
   sphere(head,"optic-lens",glow,[s*.058,.012,.18],[.026,.023,.014]);
  }
  if(id==="churchill")shield(head,"command-crest",edge,[0,.19,-.055],.10,.16,.045);
  if(id==="marin")for(const side of [-1,1])shield(head,"aero-fin",edge,[side*.105,.13,-.035],.055,.17,.035).rotation.z=side*-.24;
  if(id==="ash")shield(head,"blade-crest",edge,[0,.205,-.02],.07,.21,.045);
  if(id==="jennifer")for(const side of [-1,1])shield(head,"swept-crown",edge,[side*.105,.13,-.025],.05,.18,.035).rotation.z=side*-.38;
  if(id==="echo")for(const side of [-1,1]){sphere(head,"sensor-pod",dark,[side*.16,.065,-.015],[.045,.065,.055]);sphere(head,"sensor-light",glow,[side*.18,.065,.015],[.018,.025,.018]);}
  if(id==="shimmer")for(const side of [-1,1])plate(head,"crown-arc",new THREE.TorusGeometry(.10,.018,8,28,Math.PI*.72),edge,[side*.045,.13,-.02],[1,1,1],[0,0,side*-.4]);
  if(id==="alloy"){shield(head,"crown-crest",edge,[0,.17,-.025],.20,.09,.045);for(const side of [-1,1])sphere(head,"temple-sensor",glow,[side*.16,.09,-.015],[.025,.035,.025]);}
 }
 // Distinct identity crest and chest insignia.
 if(id==="churchill") shield(torso,"identity-insignia",glow,[0,1.22,.405],.085,.09,.025);
 if(id==="marin") ring(torso,"identity-insignia",edge,[0,1.22,.405],.045,.012);
 if(id==="ash") plate(torso,"identity-insignia",new THREE.OctahedronGeometry(.06,0),edge,[0,1.22,.405],[1,1,1]);
 if(id==="jennifer"||id==="shimmer") sphere(torso,"identity-insignia",glow,[0,1.22,.405],[.045,.065,.02]);
 if(id==="echo"||id==="alloy") plate(torso,"identity-insignia",new THREE.OctahedronGeometry(.055,1),glow,[0,1.22,.405],[1,1,1]);
 return {metal,edge,dark,glow};
}
function makeScene(host,id,headOnly) {
 const p=profiles[id]||profiles.churchill;
 const scene=new THREE.Scene();
 const camera=new THREE.PerspectiveCamera(headOnly?29:34,1,.05,60);
 camera.position.set(0,headOnly?1.48:.88,headOnly?2.55:4.05);
 camera.lookAt(0,headOnly?1.46:.82,0);
 scene.add(new THREE.HemisphereLight(0xcceaff,0x172333,2.1));
 const key=new THREE.DirectionalLight(0xffffff,3.1);key.position.set(-3,5,5);scene.add(key);
 const rim=new THREE.DirectionalLight(p.light,2.4);rim.position.set(4,3,-4);scene.add(rim);
 const fill=new THREE.PointLight(p.glow,.65,5);fill.position.set(0,1.5,2);scene.add(fill);
 const renderer=new THREE.WebGLRenderer({canvas:host.querySelector("canvas.genie-3d-canvas")||undefined,alpha:true,antialias:true,powerPreference:"low-power"});
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
 renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.toneMapping=THREE.ACESFilmicToneMapping;
 const floor=new THREE.Mesh(new THREE.CircleGeometry(headOnly?.65:1.15,48),new THREE.MeshBasicMaterial({color:p.light,transparent:true,opacity:.09,side:THREE.DoubleSide}));
 floor.rotation.x=-Math.PI/2;floor.position.y=.005;scene.add(floor);
 return {scene,camera,renderer,p,floor};
}
async function mount(host) {
 if(live.has(host))return;
 const id=host.dataset.agent||"churchill",headOnly=host.dataset.mode==="head",p=profiles[id]||profiles.churchill;
 const canvas=document.createElement("canvas");canvas.className="genie-3d-canvas";canvas.setAttribute("aria-hidden","true");host.appendChild(canvas);
 let renderer;
 try {renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:"low-power"});}
 catch(e){console.error("Genie WebGL unavailable",e);host.classList.add("genie-3d-failed");return;}
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(headOnly?28:34,1,.05,60);
 camera.position.set(0,headOnly?1.47:.86,headOnly?2.55:4.0);camera.lookAt(0,headOnly?1.45:.82,0);
 scene.add(new THREE.HemisphereLight(0xcceaff,0x172333,2.0));
 const key=new THREE.DirectionalLight(0xffffff,3.0);key.position.set(-3,5,5);scene.add(key);
 const rim=new THREE.DirectionalLight(p.light,2.3);rim.position.set(4,3,-4);scene.add(rim);
 const fill=new THREE.PointLight(p.glow,.65,5);fill.position.set(0,1.5,2);scene.add(fill);
 const floor=new THREE.Mesh(new THREE.CircleGeometry(headOnly?.62:1.12,48),new THREE.MeshBasicMaterial({color:p.light,transparent:true,opacity:.09,side:THREE.DoubleSide}));
 floor.rotation.x=-Math.PI/2;floor.position.y=.005;scene.add(floor);
 const state={scene,camera,renderer,id,headOnly,action:"idle",actionUntil:0,pose:"neutral",poseStarted:0,poseFromLeft:false,poseFromRight:false,visible:true,raf:0,clock:new THREE.Clock(),bones:{},rest:{},root:null,ro:null,io:null};
 live.set(host,state);
 try {
  const gltf=await loader.loadAsync(MODELS[p.gender]);
  if(!host.isConnected){renderer.dispose();live.delete(host);return;}
  const model=gltf.scene;state.root=model;scene.add(model);
  model.traverse(o=>{
   if(o.isBone)state.bones[o.name]=o;
   if(o.isSkinnedMesh){o.frustumCulled=false;o.castShadow=true;o.receiveShadow=true;}
  });
  Object.keys(state.bones).forEach(n=>state.rest[n]=state.bones[n].rotation.clone());
  addArmour(model,state.bones,id,p);
  model.updateMatrixWorld(true);
  // Keep the full articulated rig intact in the head avatar, but frame only the head.
  if(headOnly){
   const head=state.bones.head;
   if(head){const h=new THREE.Group();scene.add(h);h.position.set(0,1.45,0);head.add(h);}
   model.visible=true;
   model.traverse(o=>{if(o.isBone||o.isSkinnedMesh)return;});
   // The model is clipped by the close camera; its head and neck remain in view.
  }
  host.classList.add("genie-webgl-ready","genie-rig-loaded");
 } catch(e) {
  console.error("Could not load rigged Genie model",id,e);host.classList.add("genie-3d-failed");
 }
 const resize=()=>{const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();};
 state.ro=new ResizeObserver(resize);state.ro.observe(host);resize();
 state.io=new IntersectionObserver(entries=>{state.visible=entries[0]?.isIntersecting??true;});state.io.observe(host);
 function animate(){
  if(!host.isConnected){state.ro.disconnect();state.io.disconnect();scene.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material){if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material.dispose();}});renderer.dispose();live.delete(host);return;}
  state.raf=requestAnimationFrame(animate);
  if(document.hidden||!state.visible||!state.root)return;
  const t=state.clock.getElapsedTime(),active=performance.now()<state.actionUntil?state.action:"idle";
  const speaking=document.body.classList.contains("genie-speaking"),thinking=document.body.classList.contains("genie-thinking"),listening=document.body.classList.contains("genie-listening");
  const walk=active==="walk"||active==="approach",wave=active==="wave",turn=active==="turn",nod=active==="nod",shake=active==="shake",celebrate=active==="celebrate";
  const leftRaised=state.pose==="left-up"||state.pose==="both-up",rightRaised=state.pose==="right-up"||state.pose==="both-up";
  const poseBlend=THREE.MathUtils.smoothstep(Math.min(1,(performance.now()-state.poseStarted)/420),0,1);
  const leftArmAngle=THREE.MathUtils.lerp(state.poseFromLeft?-1.28:0,leftRaised?-1.28:0,poseBlend),rightArmAngle=THREE.MathUtils.lerp(state.poseFromRight?1.28:0,rightRaised?1.28:0,poseBlend);
  const b=state.bones,r=state.rest;
  const set=(name,x=0,y=0,z=0)=>{const bone=b[name],base=r[name];if(!bone||!base)return;bone.rotation.set(base.x+x,base.y+y,base.z+z);};
  set("head",Math.sin(t*.6)*.025+(thinking?-.08:0)+(nod?Math.sin(t*8)*.13:0),Math.sin(t*.8)*.07+(listening?.06:0)+(turn?Math.sin(t*3.5)*.24:0),shake?Math.sin(t*11)*.12:Math.sin(t*.5)*.018);
  set("eye.L",0,Math.sin(t*.7)*.06,0);set("eye.R",0,Math.sin(t*.7)*.06,0);
  set("jaw",speaking?.18+.18*(.5+.5*Math.sin(t*13)):0,0,0);
  set("spine03",Math.sin(t*.7)*.018,0,Math.sin(t*.8)*.014);
  set("spine02",Math.sin(t*.65)*.009,0,0);
  set("neck03",Math.sin(t*.9)*.018,0,0);
  set("upperarm01.L",wave?-.88:celebrate?-1.1:(speaking?-.14:0)+(walk?Math.sin(t*6)*.30:Math.sin(t*.8)*.025),0,leftArmAngle);
  set("upperarm01.R",celebrate?1.1:(speaking?-.18:0)+(walk?Math.sin(t*6+Math.PI)*.30:Math.sin(t*.8+1)*.025),0,rightArmAngle);
  set("lowerarm01.L",wave?-.68:leftRaised?-.22:walk?.12:speaking?-.24:.035,0,0);
  set("lowerarm01.R",rightRaised?-.22:walk?.12:speaking?-.28:.025,0,0);
  set("wrist.L",wave?Math.sin(t*8)*.22:0,0,0);
  set("wrist.R",celebrate?Math.sin(t*5)*.08:0,0,0);
  for(let finger=1;finger<=5;finger++)for(let segment=1;segment<=3;segment++){
   const curl=wave?.10+.10*Math.sin(t*8):celebrate?.08:speaking?.035:0;
   set(`finger${finger}-${segment}.L`,curl,0,0);
   set(`finger${finger}-${segment}.R`,curl*.75,0,0);
  }
  set("upperleg01.L",walk?Math.sin(t*6)*.34:Math.sin(t*.8)*.008,0,0);
  set("upperleg01.R",walk?Math.sin(t*6+Math.PI)*.34:Math.sin(t*.8+1)*.008,0,0);
  set("lowerleg01.L",walk?Math.max(0,Math.sin(t*6+1)*.52):0,0,0);
  set("lowerleg01.R",walk?Math.max(0,Math.sin(t*6+Math.PI+1)*.52):0,0,0);
  set("foot.L",walk?-Math.max(0,Math.sin(t*6+1))*.18:0,0,0);
  set("foot.R",walk?-Math.max(0,Math.sin(t*6+Math.PI+1))*.18:0,0,0);
  state.root.position.y=walk?Math.abs(Math.sin(t*6))*.035:Math.sin(t*1.1)*.008;
  state.root.rotation.y=Math.sin(t*.32)*.025+(turn?Math.sin(t*3.5)*.32:0);
  renderer.render(scene,camera);
 }
 state.raf=requestAnimationFrame(animate);
}
function scan(root=document){root.querySelectorAll?.(".genie-3d-host").forEach(mount);}
const observer=new MutationObserver(records=>records.forEach(rec=>rec.addedNodes.forEach(n=>{if(n.nodeType===1){if(n.matches?.(".genie-3d-host"))mount(n);scan(n);}})));
function start(){scan();observer.observe(document.body,{childList:true,subtree:true});}
function playAction(id,action,duration=1800){
 const allowed=["idle","walk","approach","wave","turn","shake","nod","celebrate","raise-left","raise-right","raise-both","lower-hands"];if(!allowed.includes(action))return 0;
 let count=0;document.querySelectorAll(".genie-3d-host").forEach(host=>{const s=live.get(host);if(!s|| (id&&s.id!==id)||s.headOnly)return;
  if(["raise-left","raise-right","raise-both","lower-hands"].includes(action)){s.poseFromLeft=s.pose==="left-up"||s.pose==="both-up";s.poseFromRight=s.pose==="right-up"||s.pose==="both-up";
   s.pose=action==="raise-left"?"left-up":action==="raise-right"?"right-up":action==="raise-both"?"both-up":"neutral";s.poseStarted=performance.now();}
  else if(action==="idle"){s.action="idle";s.actionUntil=0;}else{s.action=action;s.actionUntil=performance.now()+Math.max(250,Math.min(duration,10000));}
  count++;
 });return count;
}
function command(text,id=null){
 const q=String(text||"").toLowerCase().replace(/[^a-z\s'-]/g," ").replace(/\s+/g," ").trim();let action=null;
 if(/\b(raise|lift|put|hold|move)\b.*\b(left|your left)\b.*\b(hand|arm)\b|\bleft\b.*\b(hand|arm)\b.*\b(up|raise|lift)\b/.test(q))action="raise-left";
 else if(/\b(raise|lift|put|hold|move)\b.*\b(right|your right)\b.*\b(hand|arm)\b|\bright\b.*\b(hand|arm)\b.*\b(up|raise|lift)\b/.test(q))action="raise-right";
 else if(/\b(raise|lift)\b.*\b(both|two)\b|\bboth\b.*\b(hands|arms)\b.*\b(up|raise)\b|\braise\b.*\b(your )?hands\b/.test(q))action="raise-both";
 else if(/\b(lower|drop|put down)\b.*\b(hands|arms|hand|arm)\b|\bbring\b.*\bdown\b/.test(q))action="lower-hands";
 else if(/\b(stop|stand still|stay still)\b/.test(q))action="idle";
 else if(/\b(walk|take a walk|start walking)\b/.test(q))action="walk";
 else if(/\b(wave|say hello|greet)\b/.test(q))action="wave";
 else if(/\b(turn around|turn)\b/.test(q))action="turn";
 else if(/\b(nod|yes)\b/.test(q))action="nod";
 else if(/\b(shake your head|shake head)\b/.test(q))action="shake";
 else if(/\b(celebrate|cheer)\b/.test(q))action="celebrate";
 if(!action)return {ok:false,reason:"I could not match that movement yet."};
 return {ok:playAction(id,action,action==="walk"?6500:2200)>0,action};
}
function stopActions(id){document.querySelectorAll(".genie-3d-host").forEach(host=>{const s=live.get(host);if(s&&(!id||s.id===id)){s.action="idle";s.actionUntil=0;s.poseFromLeft=s.pose==="left-up"||s.pose==="both-up";s.poseFromRight=s.pose==="right-up"||s.pose==="both-up";s.pose="neutral";s.poseStarted=performance.now();}});}
window.addEventListener("genie:action",e=>{const d=e.detail||{};playAction(d.agentId||null,d.action||"idle",d.duration||1800);});
window.addEventListener("genie:command",e=>{const d=e.detail||{};command(d.text||d.transcript||"",d.agentId||null);});
window.Genie3D={mount,scan,playAction,command,stopActions};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();