/* CAM ERA — procedural 3D humanoid Genie prototype.
   Each character is built from independent Three.js meshes and pivot joints.
   No sprite sheets or character photographs are used. */
(function(){
"use strict";
const THREE=window.THREE;
if(!THREE){console.error("Three.js did not load; 3D Genies are unavailable.");return;}
const palette={
 churchill:{metal:0x9db5c8,trim:0x4db9d8,dark:0x172b3d,eye:0x62e4ff,skin:0x9bb4c4},
 jennifer:{metal:0xd4c2d7,trim:0xe58acb,dark:0x33253d,eye:0xffa9e7,skin:0xcab4ce},
 marin:{metal:0x91b7a9,trim:0x5bd0a5,dark:0x183a34,eye:0x83ffd1,skin:0x91b9a8},
 echo:{metal:0xc0c7d6,trim:0x9aabff,dark:0x252c49,eye:0xb2c2ff,skin:0xbac5d6},
 ash:{metal:0xb4a18d,trim:0xe5a45f,dark:0x38291f,eye:0xffc078,skin:0xb6a28d},
 shimmer:{metal:0xd5c5a2,trim:0xe9cf77,dark:0x39311e,eye:0xffe9a0,skin:0xd5c8a6},
 alloy:{metal:0xb8c6d2,trim:0x70c8ff,dark:0x1e3041,eye:0x9be5ff,skin:0xb9c8d4}
};
const instances=new WeakMap();
const V=(x,y,z)=>new THREE.Vector3(x,y,z);
function mat(color,metalness=.72,roughness=.3){return new THREE.MeshStandardMaterial({color,metalness,roughness});}
function sphere(parent,name,pos,scale,material,seg=24){
 const m=new THREE.Mesh(new THREE.SphereGeometry(1,seg,Math.max(12,seg>>1)),material);
 m.name=name;m.position.copy(pos);m.scale.set(...scale);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;
}
function hardPlate(parent,name,points,depth,material,z=.0){
 const shape=new THREE.Shape();shape.moveTo(points[0][0],points[0][1]);
 for(let i=1;i<points.length;i++)shape.lineTo(points[i][0],points[i][1]);
 shape.closePath();
 const geometry=new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:true,bevelSegments:2,steps:1,bevelSize:.025,bevelThickness:.018});
 const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.position.z=z;mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
}
function ring(parent,name,pos,r,tube,material,rotation){
 const mesh=new THREE.Mesh(new THREE.TorusGeometry(r,tube,10,32),material);
 mesh.name=name;mesh.position.copy(pos);if(rotation)mesh.rotation.set(...rotation);mesh.castShadow=true;parent.add(mesh);return mesh;
}
function capsule(parent,name,a,b,r1,r2,material){
 const start=V(...a),end=V(...b),d=end.clone().sub(start),mesh=new THREE.Mesh(new THREE.CylinderGeometry(r2,r1,d.length(),18,1),material);
 mesh.name=name;mesh.position.copy(start.add(end).multiplyScalar(.5));mesh.quaternion.setFromUnitVectors(V(0,1,0),d.normalize());mesh.castShadow=true;parent.add(mesh);
 sphere(parent,name+"-joint-a",V(...a),[r1,r1,r1],material,18);sphere(parent,name+"-joint-b",V(...b),[r2,r2,r2],material,18);return mesh;
}
function makeRobot(id,headOnly){
 const p=palette[id]||palette.churchill,scene=new THREE.Scene();scene.background=null;
 const camera=new THREE.PerspectiveCamera(34,1,.1,100);camera.position.set(0,headOnly?.15:2.6,headOnly?3.2:8.7);camera.lookAt(0,headOnly?.1:1.65,0);
 scene.add(new THREE.HemisphereLight(0xc9e9ff,0x14243a,2.0));
 const key=new THREE.DirectionalLight(0xffffff,3.1);key.position.set(-4,7,7);scene.add(key);
 const rim=new THREE.DirectionalLight(p.trim,2.2);rim.position.set(4,4,-4);scene.add(rim);
 const group=new THREE.Group();scene.add(group);
 const metal=mat(p.metal,.82,.25),trim=mat(p.trim,.78,.22),dark=mat(p.dark,.68,.34),eye= new THREE.MeshStandardMaterial({color:p.eye,emissive:p.eye,emissiveIntensity:1.8,metalness:.25,roughness:.18}),black=mat(0x07111d,.35,.18),rubber=mat(0x273b4e,.25,.55);
 const joints={};
 // Each identity has its own adult facial silhouette and proportions.
 const female=["jennifer","echo","shimmer","alloy"].includes(id);
 const profiles={
  churchill:{skull:[.58,.68,.49],face:[.48,.49,.18],jaw:[.43,.24,.24],brow:.13,crest:0},
  jennifer:{skull:[.52,.72,.47],face:[.44,.51,.17],jaw:[.35,.20,.20],brow:.075,crest:.18},
  marin:{skull:[.57,.65,.48],face:[.47,.47,.18],jaw:[.42,.25,.23],brow:.15,crest:.08},
  echo:{skull:[.54,.70,.46],face:[.45,.50,.17],jaw:[.34,.19,.19],brow:.06,crest:.24},
  ash:{skull:[.60,.64,.51],face:[.49,.46,.19],jaw:[.45,.27,.25],brow:.18,crest:.12},
  shimmer:{skull:[.53,.72,.47],face:[.44,.52,.17],jaw:[.35,.19,.19],brow:.07,crest:.30},
  alloy:{skull:[.55,.68,.49],face:[.45,.49,.18],jaw:[.36,.21,.21],brow:.09,crest:.20}
 };
 const profile=profiles[id]||profiles.churchill;
 const head=new THREE.Group();head.position.set(0,headOnly?0:2.48,0);group.add(head);joints.head=head;
 // Adult-scale engineered skulls: different cranial geometry, jawlines and brows per identity.
 sphere(head,"cranium",V(0,.18,0),profile.skull,metal,36);
 sphere(head,"face-shell",V(0,-.02,.355),profile.face,dark,36);
 // Hard-surface facial architecture: faceted brow visor, cheek guards and a separate chin shield.
 hardPlate(head,"upper-face-visor",[[-.43,.20],[-.34,.34],[-.12,.39],[0,.34],[.12,.39],[.34,.34],[.43,.20],[.31,.13],[0,.17],[-.31,.13]],.075,metal,.47);
 hardPlate(head,"left-cheek-blade",[[-.43,-.02],[-.31,.08],[-.25,-.19],[-.34,-.34],[-.46,-.22]],.065,trim,.48);
 hardPlate(head,"right-cheek-blade",[[.43,-.02],[.31,.08],[.25,-.19],[.34,-.34],[.46,-.22]],.065,trim,.48);
 hardPlate(head,"chin-shield",[[-.29,-.34],[-.20,-.48],[0,-.54],[.20,-.48],[.29,-.34],[0,-.30]],.07,metal,.46);
 ring(head,"temple-port-left",V(-.51,.08,.18),.075,.018,trim,[0,0,0]);
 ring(head,"temple-port-right",V(.51,.08,.18),.075,.018,trim,[0,0,0]);
 sphere(head,"forehead-plate",V(0,.36,.39),[profile.face[0]*.91,.22,.085],trim,28);
 sphere(head,"jaw",V(0,-.36,.22),profile.jaw,metal,28);
 // Individual crown/temple architecture gives every robot a recognisable outline.
 if(profile.crest>.05){
  sphere(head,"crown-crest",V(0,.72,0),[.20+profile.crest*.42,profile.crest,.20],trim,24);
  for(const side of [-1,1]){
   capsule(head,"temple-fin",[side*.40,.28,-.02],[side*(.48+profile.crest*.22),.62,-.08],.075,.025,trim);
  }
 }
 // Layered cheek armour and luminous brow rails make the face read as engineered metal.
 for(const side of [-1,1]){
  sphere(head,"cheek-armor",V(side*.34,-.17,.43),[.13,.20,.12],metal,20);
  capsule(head,"brow-rail",[side*.08,.25,.49],[side*.31,.25+profile.brow,.48],.035,.025,trim);
 }
 capsule(head,"neck-collar",[0,-.58,0],[0,-.86,0],.23,.2,trim);
 // Eye sockets, eyeballs and independently movable pupils.
 const eyes=[];
 const jaw=jawHinge;
 for(const side of [-1,1]){
  const socket=sphere(head,"eye-socket",V(side*.205,.09,.49),[.155,.13,.075],black,24);
  const eyeball=sphere(head,"eyeball",V(side*.205,.09,.545),[.105,.087,.055],eye,24);
  const pupil=sphere(head,"pupil",V(side*.205,.09,.59),[.039,.055,.022],black,16);
  sphere(head,"eye-glint",V(side*.185,.12,.612),[.018,.018,.009],mat(0xffffff,.1,.08),12);
  eyes.push({socket,eyeball,pupil,side});
 }
 capsule(head,"nose-bridge",[0,.03,.47],[0,-.16,.58],.075,.055,metal);
 const mouthPanel=sphere(head,"mouth-panel",V(0,-.27,.435),[.205,.075,.045],black,24);
 const mouth=sphere(head,"mouth-light",V(0,-.27,.482),[.135,.018,.018],trim,20);
 const jawHinge=new THREE.Group();jawHinge.position.set(0,-.31,.43);head.add(jawHinge);
 const lowerLip=sphere(jawHinge,"articulated-mouth",V(0,-.065,.015),[.19,.075,.065],metal,24);
 hardPlate(jawHinge,"lower-jaw-armor",[[-.20,.00],[-.15,-.12],[0,-.16],[.15,-.12],[.20,.00],[0,.035]],.045,trim,.045);
 const mouthCavity=sphere(head,"mouth-cavity",V(0,-.275,.49),[.145,.035,.018],black,20);
 const teeth=sphere(head,"upper-teeth",V(0,-.282,.512),[.09,.012,.008],mat(0xdce9f0,.25,.22),16);
 const ears=[];
 for(const side of [-1,1]){sphere(head,"ear",V(side*.54,.08,0),[.12,.22,.18],metal,20);sphere(head,"ear-light",V(side*.62,.08,.03),[.035,.11,.08],trim,16);}
 if(!headOnly){
  // Adult body silhouettes: broad male frames; more tapered, contoured female frames.
  const torso=new THREE.Group();torso.position.set(0,1.47,0);group.add(torso);joints.torso=torso;
  const shoulderWidth=female?.55:(id==="ash"?.72:.67);
  const waistWidth=female?.34:.42;
  sphere(torso,"chest",V(0,.12,0),[shoulderWidth,.67,.36],metal,36);
  sphere(torso,"upper-chest-armor",V(0,.48,.10),[shoulderWidth*.82,.23,.30],trim,28);
  // Layered clavicle plates, fasteners and exposed illuminated actuator rails.
  hardPlate(torso,"collarbone-armor",[[-.55,.53],[-.40,.68],[0,.58],[.40,.68],[.55,.53],[.31,.38],[0,.43],[-.31,.38]],.10,metal,.29);
  for(const side of [-1,1]){
   ring(torso,"chest-fastener",V(side*.40,.48,.37),.035,.012,trim,[0,0,0]);
   capsule(torso,"sternum-rail",[side*.12,.40,.36],[side*.12,-.15,.39],.018,.018,trim);
  }
  sphere(torso,"waist-shell",V(0,-.47,.015),[waistWidth,.30,.29],metal,28);
   sphere(torso,"chest-core",V(0,.16,.335),[female?.23:.28,.30,.07],dark,28);
  sphere(torso,"core-light",V(0,.16,.398),[.12,.14,.025],eye,24);
  for(let n=0;n<3;n++){
   const y=.40-n*.16;
   capsule(torso,"chest-circuit-"+n,[-.17,y,.355],[.17,y,.355],.012,.012,trim);
  }
  sphere(torso,"abdomen",V(0,-.54,0),[.4,.32,.3],dark,24);
  capsule(torso,"spine",[0,.55,-.04],[0,-.62,-.04],.12,.12,trim);
  const arms=[];
  for(const side of [-1,1]){
   const shoulder=new THREE.Group();shoulder.position.set(side*(shoulderWidth*.98),.48,0);torso.add(shoulder);
   sphere(shoulder,"shoulder-cap",V(0,0,0),[female?.21:.27,.25,.27],trim,26);
   sphere(shoulder,"shoulder-inset",V(0,-.03,.20),[.13,.15,.035],dark,18);
   ring(shoulder,"shoulder-actuator",V(0,0,.205),.145,.025,trim,[0,0,0]);
   hardPlate(shoulder,"shoulder-armor",[[-.20,.10],[-.14,.23],[.12,.22],[.22,.08],[.12,-.10],[-.12,-.12]],.055,metal,.17);
   capsule(shoulder,"upper-arm",[0,-.08,0],[side*.04,-.58,0],.16,.125,metal);
   const elbow=new THREE.Group();elbow.position.set(side*.04,-.58,0);shoulder.add(elbow);
   sphere(elbow,"elbow",V(0,0,0),[.14,.14,.14],trim,18);
   capsule(elbow,"forearm",[0,-.04,0],[side*.025,-.5,.02],.125,.085,metal);
   const wrist=new THREE.Group();wrist.position.set(side*.025,-.5,.02);elbow.add(wrist);
   sphere(wrist,"wrist",V(0,0,0),[.095,.09,.1],trim,16);
   const palm=sphere(wrist,"palm",V(0,-.13,.025),[.12,.16,.075],metal,18);
   const fingers=[];
   for(let f=0;f<4;f++){
    const x=(f-1.5)*.052, finger=new THREE.Group();finger.position.set(x,-.21,.055);wrist.add(finger);
    capsule(finger,"finger-base",[0,0,0],[0,-.105,.012],.026,.022,metal);
    const tip=new THREE.Group();tip.position.set(0,-.105,.012);finger.add(tip);
    capsule(tip,"finger-tip",[0,0,0],[0,-.085,.012],.022,.014,metal);
    fingers.push({base:finger,tip,index:f});
   }
   const thumb=new THREE.Group();thumb.position.set(side*.09,-.1,.05);wrist.add(thumb);
   capsule(thumb,"thumb-base",[0,0,0],[side*.075,-.09,.045],.04,.03,metal);
   const thumbTip=new THREE.Group();thumbTip.position.set(side*.075,-.09,.045);thumb.add(thumbTip);
   capsule(thumbTip,"thumb-tip",[0,0,0],[side*.04,-.07,.025],.03,.018,metal);
   arms.push({shoulder,elbow,wrist,side,fingers,thumb,thumbTip});
  }
  joints.arms=arms;
  // Pelvis and two independent legs with knees, ankles and feet.
  const pelvis=new THREE.Group();pelvis.position.set(0,.83,0);group.add(pelvis);joints.pelvis=pelvis;
  sphere(pelvis,"pelvis-shell",V(0,0,0),[.43,.28,.3],metal,24);
  const legs=[];
  for(const side of [-1,1]){
   const hip=new THREE.Group();hip.position.set(side*.25,-.12,0);pelvis.add(hip);
   capsule(hip,"thigh",[0,0,0],[0,-.64,0],.19,.145,metal);
   const knee=new THREE.Group();knee.position.set(0,-.64,0);hip.add(knee);
   sphere(knee,"knee-cap",V(0,0,.05),[.16,.17,.16],trim,20);
   capsule(knee,"shin",[0,-.08,0],[0,-.65,0],.13,.09,metal);
   const ankle=new THREE.Group();ankle.position.set(0,-.65,0);knee.add(ankle);
   sphere(ankle,"ankle",V(0,0,0),[.11,.12,.12],trim,16);
   sphere(ankle,"foot",V(0,-.09,.18),[.16,.12,.31],dark,20);
   legs.push({hip,knee,ankle,side});
  }
  joints.legs=legs;
  // Rear spine fins and shoulder detailing.
  for(let n=0;n<3;n++)capsule(group,"back-fin-"+n,[-.12+n*.12,1.25,-.31],[-.12+n*.12,1.75,-.34],.035,.025,trim);
 }
 const floor=new THREE.Mesh(new THREE.CircleGeometry(headOnly?1.1:1.7,48),new THREE.MeshBasicMaterial({color:p.trim,transparent:true,opacity:.075,side:THREE.DoubleSide}));floor.rotation.x=-Math.PI/2;floor.position.y=headOnly?-.9:0;scene.add(floor);
 return {scene,camera,group,head,joints,eyes,mouth,jaw,id,headOnly,clock:new THREE.Clock(),renderer:null,canvas:null,blink:0,nextBlink:1.8,gesture:0,action:"idle",actionUntil:0,visible:true,raf:0};
}
function mount(host){
 if(instances.has(host))return;
 const id=host.dataset.agent||"churchill",headOnly=host.dataset.mode==="head";
 const canvas=document.createElement("canvas");canvas.className="genie-3d-canvas";canvas.setAttribute("aria-hidden","true");host.appendChild(canvas);
 let renderer;try{renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:"low-power"});}catch(error){console.error("Genie 3D renderer unavailable; showing visible robot fallback.",error);return;}
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.35));renderer.outputColorSpace=THREE.SRGBColorSpace;
 const robot=makeRobot(id,headOnly);robot.renderer=renderer;robot.canvas=canvas;instances.set(host,robot);
 const resize=()=>{const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight);renderer.setSize(w,h,false);robot.camera.aspect=w/h;robot.camera.updateProjectionMatrix();};
 const ro=new ResizeObserver(resize);ro.observe(host);resize();
 const io=new IntersectionObserver(entries=>{robot.visible=entries[0]?.isIntersecting??true;});io.observe(host);
 function frame(){
  if(!host.isConnected){ro.disconnect();io.disconnect();robot.scene.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material){if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material.dispose();}});renderer.dispose();instances.delete(host);return;}
  robot.raf=requestAnimationFrame(frame);
  if(document.hidden||!robot.visible)return;
  const t=robot.clock.getElapsedTime(),speaking=document.body.classList.contains("genie-speaking"),thinking=document.body.classList.contains("genie-thinking"),listening=document.body.classList.contains("genie-listening");
  const active=performance.now()<robot.actionUntil?robot.action:"idle",a=robot.joints;
  const walk=active==="walk"||active==="approach",wave=active==="wave",turn=active==="turn",shake=active==="shake",nod=active==="nod",celebrate=active==="celebrate";
  robot.group.position.y=robot.headOnly?0:Math.sin(t*1.25)*.018+(walk?Math.abs(Math.sin(t*7))*.075:0);
  robot.group.rotation.y=Math.sin(t*.42)*.055+(turn?Math.sin(t*4)*.42:0);
  robot.head.rotation.y=Math.sin(t*.8)*.09+(listening?.07:0)+(turn?Math.sin(t*4)*.18:0);
  robot.head.rotation.x=Math.sin(t*.63)*.025+(thinking?-.1:0)+(nod?Math.sin(t*8)*.16:0);
  robot.head.rotation.z=Math.sin(t*.55)*.018+(shake?Math.sin(t*12)*.14:0);
  robot.eyes.forEach((e,i)=>{e.pupil.position.x=e.side*.205+Math.sin(t*.7)*.018+(turn?Math.sin(t*4)*.025:0);e.pupil.position.y=.09+Math.sin(t*.9+i)*.012;});
  if(speaking){
   const syllable=.5+.5*Math.sin(t*13)+.22*Math.sin(t*21);
   robot.mouth.scale.y=.018+.055*syllable;
   robot.jaw.rotation.x=.10+.34*syllable;
   robot.jaw.position.y=-.31-.025*syllable;
   robot.mouth.position.y=-.27-.012*syllable;
  }else{robot.mouth.scale.y=.018;robot.mouth.position.y=-.27;
   robot.jaw.rotation.x=0;robot.jaw.position.y=-.31;}
  if(!robot.headOnly){
   a.torso.rotation.z=Math.sin(t*.8)*.018+(walk?Math.sin(t*7)*.035:0);
   a.torso.rotation.x=speaking?Math.sin(t*2.4)*.035:0;
   a.arms.forEach((arm,i)=>{
    const s=arm.side,opposite=i===0;
    arm.shoulder.rotation.z=s*(.04+Math.sin(t*.9+i)*.035);
    arm.shoulder.rotation.x=wave&&opposite?-1.55+Math.sin(t*8)*.16:(speaking?-.16+Math.sin(t*3+i)*.12:Math.sin(t*.7+i)*.025);
    if(walk)arm.shoulder.rotation.x+=Math.sin(t*7+(i*Math.PI))*-.38;
    if(celebrate)arm.shoulder.rotation.x=-1.15+Math.sin(t*6+i)*.18;
    arm.elbow.rotation.z=wave&&opposite?-.7:(speaking?-.35+Math.sin(t*2.8+i)*.16:-.12);
    arm.wrist.rotation.x=(speaking||wave)?Math.sin(t*4+i)*.17:0;
    arm.fingers.forEach((f,n)=>{f.base.rotation.x=(speaking||wave||celebrate)?Math.sin(t*5+n+i)*.12:0;f.tip.rotation.x=(wave||celebrate)?-.12:0;});
    arm.thumb.rotation.z=wave?-.18:0;
   });
   a.legs.forEach((leg,i)=>{
    const phase=t*7+(i*Math.PI),stride=walk?Math.sin(phase)*.48:Math.sin(t*.8+i)*.012;
    leg.hip.rotation.x=stride;
    leg.knee.rotation.x=walk?Math.max(0,Math.sin(phase+1)*.75):0;
    leg.ankle.rotation.x=walk?-stride*.35:0;
   });
   if(speaking&&!wave&&!celebrate){a.arms[0].shoulder.rotation.x=-.35+Math.sin(t*3)*.2;a.arms[1].shoulder.rotation.x=-.25+Math.sin(t*3+1)*.2;}
  }
  if(t>robot.nextBlink){robot.blink=.16;robot.nextBlink=t+3.2+Math.random()*3.8;}
  if(robot.blink>0){robot.blink=Math.max(0,robot.blink-.025);robot.eyes.forEach(e=>e.eyeball.scale.y=.087*(1-robot.blink/.16*.92));}else robot.eyes.forEach(e=>e.eyeball.scale.y=.087);
  renderer.render(robot.scene,robot.camera);host.classList.add("genie-webgl-ready");
 }
 robot.raf=requestAnimationFrame(frame);
}
function scan(root){(root||document).querySelectorAll(".genie-3d-host").forEach(mount);}
const observer=new MutationObserver(records=>records.forEach(r=>r.addedNodes.forEach(n=>{if(n.nodeType===1){if(n.matches?.(".genie-3d-host"))mount(n);scan(n);}})));
function start(){scan(document);observer.observe(document.body,{childList:true,subtree:true});}
function playAction(id,action,duration=1800){
 const allowed=["idle","walk","approach","wave","turn","shake","nod","celebrate"];
 if(!allowed.includes(action))return 0;
 let count=0;
 document.querySelectorAll(".genie-3d-host").forEach(host=>{
  const robot=instances.get(host);
  if(robot&&(!id||robot.id===id)&&!robot.headOnly){robot.action=action;robot.actionUntil=performance.now()+Math.max(250,Math.min(duration,10000));count++;}
 });
 return count;
}
function stopActions(id){
 document.querySelectorAll(".genie-3d-host").forEach(host=>{
  const robot=instances.get(host);
  if(robot&&(!id||robot.id===id)){robot.action="idle";robot.actionUntil=0;}
 });
}
window.addEventListener("genie:action",event=>{
 const detail=event.detail||{};
 playAction(detail.agentId||null,detail.action||"idle",detail.duration||1800);
});
window.Genie3D={mount,scan,playAction,stopActions};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();