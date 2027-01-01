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
function findBone(bones,...names){for(const n of names)if(bones[n])return bones[n];return null;}
function addArmour(model,bones,id,p) {
 const metal=material(p.metal,.92,.22),edge=material(p.light,.86,.2,p.glow,.18),
       dark=material(p.dark,.72,.32),glow=material(p.glow,.42,.16,p.glow,1.15);
 const glass=new THREE.MeshPhysicalMaterial({color:0x061522,metalness:.45,roughness:.1,clearcoat:1,clearcoatRoughness:.08});
 // The underlying rigged body is given a continuous metallic robotic finish, never a bare skin material.
 model.traverse(o=>{
  if(!o.isSkinnedMesh)return;
  o.material=material(p.metal,.84,.3,p.dark,.045);
  o.material.side=THREE.DoubleSide;
  o.castShadow=true;o.receiveShadow=true;
 });
 // Layered chest reactor and overlapping breastplate.
 sphere(model,"reactor-underlay",dark,[0,1.055,.295],[.205,.235,.055]);
 sphere(model,"reactor-core",glow,[0,1.06,.351],[.105,.13,.025]);
 const chest=sphere(model,"armoured-sternum",metal,[0,1.18,.27],[.355,.31,.105]);
 chest.rotation.x=-.12;
 const clavicle=sphere(model,"clavicle-guard",edge,[0,1.365,.22],[.36,.095,.09]);
 clavicle.rotation.z=Math.PI;
 for(const s of [-1,1]){
  const shoulder=findBone(bones,s<0?"shoulder01.L":"shoulder01.R");
  if(shoulder){
   sphere(shoulder,"shoulder-shell",metal,[0,0,0],[.135,.115,.13]);
   sphere(shoulder,"shoulder-inlay",edge,[0,.018,.104],[.072,.065,.025]);
   sphere(shoulder,"shoulder-bearing",dark,[0,-.08,0],[.075,.075,.075]);
  }
  const upper=findBone(bones,s<0?"upperarm01.L":"upperarm01.R");
  if(upper){capsule(upper,"upper-arm-gauntlet",metal,[0,.065,0],[.115,.23,.12]);}
  const fore=findBone(bones,s<0?"lowerarm01.L":"lowerarm01.R");
  if(fore){
   capsule(fore,"forearm-gauntlet",metal,[0,.065,0],[.105,.235,.115]);
   sphere(fore,"forearm-light",edge,[0,.07,.09],[.055,.13,.025]);
  }
  const wrist=findBone(bones,s<0?"wrist.L":"wrist.R");
  if(wrist){
   sphere(wrist,"wrist-ring",edge,[0,0,0],[.075,.065,.075]);
   sphere(wrist,"hand-back-plate",metal,[0,-.035,.035],[.085,.105,.035]);
   sphere(wrist,"knuckle-guard",edge,[0,-.105,.045],[.075,.035,.025]);
  }
  // Each hand receives articulated metallic finger caps and knuckle rings.
  for(let finger=1;finger<=5;finger++){
   for(let segment=1;segment<=3;segment++){
    const bone=findBone(bones,`finger${finger}-${segment}.${s<0?"L":"R"}`);
    if(!bone)continue;
    const length=segment===1?.055:.043;
    capsule(bone,"finger-armour-"+finger+"-"+segment,metal,[0,-length*.25,0],[.021,length,.022]);
    sphere(bone,"finger-joint-ring-"+finger+"-"+segment,edge,[0,-length*.72,.008],[.022,.013,.023]);
   }
  }
  const thigh=findBone(bones,s<0?"upperleg01.L":"upperleg01.R");
  if(thigh){
   capsule(thigh,"thigh-armour",metal,[0,.035,0],[.145,.24,.14]);
   sphere(thigh,"thigh-inset",edge,[0,.04,.112],[.065,.14,.025]);
  }
  const shin=findBone(bones,s<0?"lowerleg01.L":"lowerleg01.R");
  if(shin){
   capsule(shin,"shin-armour",metal,[0,.035,0],[.115,.23,.12]);
   sphere(shin,"knee-cap",edge,[0,.02,.105],[.105,.105,.045]);
  }
  const foot=findBone(bones,s<0?"foot.L":"foot.R");
  if(foot){
   sphere(foot,"ankle-bearing",dark,[0,0,0],[.085,.075,.09]);
   sphere(foot,"toe-shell",metal,[0,-.025,.045],[.105,.055,.17]);
   sphere(foot,"toe-light",edge,[0,-.005,.17],[.055,.018,.018]);
   for(let toe=1;toe<=5;toe++)for(let segment=1;segment<=3;segment++){
    const toeBone=findBone(bones,`toe${toe}-${segment}.${s<0?"L":"R"}`);
    if(toeBone)capsule(toeBone,"toe-joint-armour-"+toe+"-"+segment,metal,[0,-.012,0],[.018,.032,.019]);
   }
  }
 }
 // Waist, pelvis and segmented spine armour.
 sphere(model,"pelvis-shell",metal,[0,.79,.015],[.255,.15,.205]);
 for(let i=0;i<3;i++){
  const y=.88+i*.075;
  sphere(model,"abdominal-segment-"+i, i===1?edge:metal,[0,y,.205],[.19-i*.012,.048,.045]);
 }
 const spine=findBone(bones,"spine03","spine02");
 if(spine)sphere(spine,"rear-spinal-shield",metal,[0,.015,-.11],[.20,.25,.07]);
 // Robotic head enclosure: crown, cheek guards, optical eyes and jaw actuator.
 const head=findBone(bones,"head");
 if(head){
  sphere(head,"cranial-shell",metal,[0,.035,0],[.145,.17,.14]);
  sphere(head,"face-visor",glass,[0,-.012,.112],[.126,.095,.045]);
  sphere(head,"brow-rail",edge,[0,.065,.143],[.13,.025,.035]);
  sphere(head,"chin-guard",metal,[0,-.115,.09],[.095,.055,.055]);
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
   sphere(head,"optic-socket",dark,[s*.055,.012,.151],[.044,.034,.018]);
   sphere(head,"optic-lens",glow,[s*.055,.012,.168],[.027,.021,.012]);
   sphere(head,"temple-bearing",edge,[s*.145,.015,0],[.035,.055,.055]);
  }
  if(p.helmet===1||p.helmet===2){
   capsule(head,"crown-fin",edge,[0,.19,-.015],[.045,.13,.055]);
  } else if(p.helmet===3||p.helmet===5){
   for(const s of [-1,1]) capsule(head,"crown-sweep",edge,[s*.105,.12,-.015],[.035,.14,.045],[0,0,s*-.42]);
  } else if(p.helmet===4||p.helmet===6){
   for(const s of [-1,1]) sphere(head,"side-crown",edge,[s*.13,.09,-.015],[.035,.105,.055]);
  }
 }
 // Distinct identity crest and chest insignia.
 if(id==="churchill") sphere(model,"identity-emblem",glow,[0,1.20,.39],[.045,.045,.018]);
 if(id==="marin") sphere(model,"identity-emblem",edge,[0,1.20,.39],[.07,.035,.02]);
 if(id==="ash") plate(model,"identity-emblem",new THREE.OctahedronGeometry(.06,0),edge,[0,1.20,.39],[1,1,1]);
 if(id==="jennifer"||id==="shimmer") sphere(model,"identity-emblem",glow,[0,1.20,.39],[.055,.055,.02]);
 if(id==="echo"||id==="alloy") plate(model,"identity-emblem",new THREE.OctahedronGeometry(.055,1),glow,[0,1.20,.39],[1,1,1]);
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
 const state={scene,camera,renderer,id,headOnly,action:"idle",actionUntil:0,visible:true,raf:0,clock:new THREE.Clock(),bones:{},rest:{},root:null,ro:null,io:null};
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
  const b=state.bones,r=state.rest;
  const set=(name,x=0,y=0,z=0)=>{const bone=b[name],base=r[name];if(!bone||!base)return;bone.rotation.set(base.x+x,base.y+y,base.z+z);};
  set("head",Math.sin(t*.6)*.025+(thinking?-.08:0)+(nod?Math.sin(t*8)*.13:0),Math.sin(t*.8)*.07+(listening?.06:0)+(turn?Math.sin(t*3.5)*.24:0),shake?Math.sin(t*11)*.12:Math.sin(t*.5)*.018);
  set("eye.L",0,Math.sin(t*.7)*.06,0);set("eye.R",0,Math.sin(t*.7)*.06,0);
  set("jaw",speaking?.18+.18*(.5+.5*Math.sin(t*13)):0,0,0);
  set("spine03",Math.sin(t*.7)*.015,0,Math.sin(t*.8)*.012);
  set("upperarm01.L",wave?-.85:celebrate?-1.1:(speaking?-.12:0)+(walk?Math.sin(t*6)*.32:Math.sin(t*.8)*.025),0,0);
  set("upperarm01.R",celebrate?1.1:(speaking?-.16:0)+(walk?Math.sin(t*6+Math.PI)*.32:Math.sin(t*.8+1)*.025),0,0);
  set("lowerarm01.L",wave?-.65:speaking?-.24:0,0,0);
  set("lowerarm01.R",speaking?-.3:0,0,0);
  for(let finger=1;finger<=5;finger++)for(let segment=1;segment<=3;segment++){
   const curl=wave?.12:celebrate?.08:speaking?.035:0;
   set(`finger${finger}-${segment}.L`,curl,0,0);
   set(`finger${finger}-${segment}.R`,curl,0,0);
  }
  set("upperleg01.L",walk?Math.sin(t*6)*.34:Math.sin(t*.8)*.008,0,0);
  set("upperleg01.R",walk?Math.sin(t*6+Math.PI)*.34:Math.sin(t*.8+1)*.008,0,0);
  set("lowerleg01.L",walk?Math.max(0,Math.sin(t*6+1)*.52):0,0,0);
  set("lowerleg01.R",walk?Math.max(0,Math.sin(t*6+Math.PI+1)*.52):0,0,0);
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
 const allowed=["idle","walk","approach","wave","turn","shake","nod","celebrate"];if(!allowed.includes(action))return 0;
 let count=0;document.querySelectorAll(".genie-3d-host").forEach(host=>{const s=live.get(host);if(s&&(!id||s.id===id)&&!s.headOnly){s.action=action;s.actionUntil=performance.now()+Math.max(250,Math.min(duration,10000));count++;}});return count;
}
function stopActions(id){document.querySelectorAll(".genie-3d-host").forEach(host=>{const s=live.get(host);if(s&&(!id||s.id===id)){s.action="idle";s.actionUntil=0;}});}
window.addEventListener("genie:action",e=>{const d=e.detail||{};playAction(d.agentId||null,d.action||"idle",d.duration||1800);});
window.Genie3D={mount,scan,playAction,stopActions};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();