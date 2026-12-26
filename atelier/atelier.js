'use strict';
const COLLECTION='https://verwondering-atelier.geevanlierop.workers.dev';
// A separate read-only texture relay may be enabled after deployment approval.
// It must serve only currently published images and must allow this site's origin.
const TEXTURE_RELAY='';
const $=id=>document.getElementById(id);
const fmt=new Intl.DateTimeFormat('nl-NL',{dateStyle:'long',timeZone:'Europe/Amsterdam'});
const SIZE=5;
let works=[], page=0, scene, rig, camera, gallery, signage, ready=false, busy=false, signature='', revision=0;
const slots=[
 {pos:[0,1.85,-3.65],rot:0,view:[0,0,-.8],yaw:0,w:2.7},
 {pos:[-4.25,1.85,-2],rot:90,view:[-1.6,0,-2],yaw:90,w:2.25},
 {pos:[4.25,1.85,-2],rot:-90,view:[1.6,0,-2],yaw:-90,w:2.25},
 {pos:[-4.25,1.85,1.6],rot:90,view:[-1.6,0,1.6],yaw:90,w:2.25},
 {pos:[4.25,1.85,1.6],rot:-90,view:[1.6,0,1.6],yaw:-90,w:2.25}
];
function validated(v){
 if(v?.version!=='0.28'||!Number.isFinite(Date.parse(v.serverTime))||!Array.isArray(v.rounds)||v.rounds.length!==75||!Array.isArray(v.paintings)||v.paintings.length>75)throw Error('Ongeldige collectie');
 const ts=Date.parse(v.serverTime),seen=new Set();
 const map=v.rounds.map((r,i)=>{
  if(r.number!==i+1||typeof r.title!=='string'||!r.title.trim()||r.title.length>200||!Number.isFinite(Date.parse(r.reveals_at)))throw Error('Ongeldige kalender');
  return r;
 });
 return v.paintings.map(p=>{
  const r=map[p.number-1],pub=Date.parse(p.publishedAt);
  if(!Number.isInteger(p.number)||!r||seen.has(p.number)||p.image!=='/collectie/beeld/'+p.number||!Number.isFinite(pub)||pub>ts||pub<Date.parse(r.reveals_at))throw Error('Ongeldige publicatie');
  seen.add(p.number);return {number:p.number,title:r.title,date:r.reveals_at,image:COLLECTION+p.image,publishedAt:p.publishedAt};
 }).sort((a,b)=>a.number-b.number);
}
function texture(w){return TEXTURE_RELAY?TEXTURE_RELAY+'/beeld/'+w.number:w.number===1&&w.publishedAt==='2026-12-26T18:56:10.617Z'?'doek-01.jpg':null}
function el(tag,attrs={},parent){const e=document.createElement(tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,Array.isArray(v)?v.join(' '):v);if(parent)parent.append(e);return e}
function box(parent,p,s,c,rot=[0,0,0]){return el('a-box',{position:p,width:s[0],height:s[1],depth:s[2],rotation:rot,material:'color:'+c+';roughness:0.88;metalness:0'},parent)}
function plane(parent,p,w,h,c,rot=[0,0,0]){return el('a-plane',{position:p,width:w,height:h,rotation:rot,material:'color:'+c+';roughness:0.9'},parent)}
function label(parent,p,w,h,lines,{bg='#e6d3ab',fg='#312519',size=50,rot=[0,0,0]}={}){
 const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=Math.round(1024*h/w);const ctx=canvas.getContext('2d');
 ctx.fillStyle=bg;ctx.fillRect(0,0,canvas.width,canvas.height);ctx.strokeStyle='#ab8950';ctx.lineWidth=7;ctx.strokeRect(12,12,1000,canvas.height-24);
 ctx.fillStyle=fg;ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=size+'px Georgia';
 const wrapped=[];for(const line of lines){let text='';for(const word of line.split(' ')){if(ctx.measureText(text+' '+word).width>900&&text){wrapped.push(text);text=word}else text=(text+' '+word).trim()}wrapped.push(text)}
 wrapped.forEach((s,i)=>ctx.fillText(s,512,canvas.height/2+(i-(wrapped.length-1)/2)*size*1.16,920));
 const e=el('a-plane',{position:p,width:w,height:h,rotation:rot,material:'shader:flat;color:#fff'},parent);
 const t=new AFRAME.THREE.CanvasTexture(canvas);t.colorSpace=AFRAME.THREE.SRGBColorSpace;
 const apply=()=>{const mesh=e.getObject3D('mesh');if(mesh){mesh.material.map=t;mesh.material.needsUpdate=true;}};
 e.addEventListener('object3dset',apply);e.addEventListener('loaded',apply,{once:true});apply();e._atelierTexture=t;return e;
}
function release(parent){for(const e of parent.querySelectorAll('*')){e._atelierTexture?.dispose();}parent.replaceChildren()}
function action(e,fn){e.classList.add('target');e.addEventListener('click',fn);return e}
function teleport(pos,yaw){
 if(!ready)return;
 rig.object3D.position.set(...pos);
 if(!scene.is('vr-mode')){
  const controls=camera.components['look-controls'];if(controls){controls.yawObject.rotation.y=yaw*Math.PI/180;controls.pitchObject.rotation.x=0}
  camera.object3D.rotation.set(0,yaw*Math.PI/180,0);
 }else{
  // Preserve natural head tracking; rotate the rig only when selecting a view.
  rig.object3D.rotation.y=yaw*Math.PI/180-camera.object3D.rotation.y;
 }
}
function home(){teleport([0,0,2.6],0)}
function spot(parent,pos,yaw){
 const base=el('a-cylinder',{position:[pos[0],.025,pos[2]],radius:.28,height:.045,material:'shader:flat;color:#c4a35a'},parent);
 action(base,()=>teleport(pos,yaw));
 el('a-torus',{position:[pos[0],.055,pos[2]],rotation:[-90,0,0],radius:.29,'radius-tubular':.02,material:'shader:flat;color:#f6dfa4'},parent);
}
function lamp(parent,x,z){
 const p=el('a-entity',{position:[x,2.9,z]},parent);
 box(p,[0,.15,0],[.22,.08,.22],'#42301e');box(p,[0,-.2,0],[.23,.37,.23],'#7a4b29');box(p,[0,-.2,.013],[.17,.29,.23],'#ffcf80');
 for(const a of [-.12,.12])for(const b of [-.12,.12])box(p,[a,-.2,b],[.022,.42,.022],'#3e2d1f');
 box(p,[0,-.44,0],[.28,.05,.28],'#3e2d1f');
 el('a-light',{type:'point',color:'#ffd59b',intensity:1.3,distance:5,decay:1.6,position:[0,-.25,0]},p);
}
function buildRoom(root){
 box(root,[0,-.08,0],[9,.16,9],'#634329');
 for(let i=0;i<18;i++)box(root,[-4.25+i*.5,.007,0],[.48,.014,9],['#8a603a','#795031','#946d45','#705035'][i%4]);
 box(root,[0,3.8,0],[9,.2,9],'#b09a75');
 for(const z of [-4.5,4.5]){box(root,[0,1.9,z],[9,3.8,.18],'#92795a');box(root,[0,.48,z+(z<0?.12:-.12)],[9,.94,.13],'#344438')}
 for(const x of [-4.5,4.5]){box(root,[x,1.9,0],[.18,3.8,9],'#a28a66');box(root,[x+(x<0?.12:-.12),.48,0],[.13,.94,9],'#344438')}
 for(const z of [-4.32,4.32])for(let x=-4;x<=4;x+=2)box(root,[x,1.9,z],[.14,3.8,.2],'#4b3221');
 for(const x of [-4.32,4.32])for(let z=-4;z<=4;z+=2)box(root,[x,1.9,z],[.2,3.8,.14],'#4b3221');
 for(let z=-4;z<=4;z+=2)box(root,[0,3.58,z],[9,.24,.23],'#4a3121');
 for(const x of [-4.3,4.3])box(root,[x,1.04,0],[.16,.11,9],'#ba965d');
 for(const z of [-4.3,4.3])box(root,[0,1.04,z],[9,.11,.16],'#ba965d');
 // Woven runner and a workbench with books, brush pot and pigment jars.
 box(root,[0,.03,.45],[1.8,.025,4.6],'#713a36');
 for(const x of [-.83,.83])box(root,[x,.047,.45],[.055,.012,4.5],'#c49b58');
 for(const z of [-1.77,2.67])box(root,[0,.047,z],[1.71,.012,.07],'#c49b58');
 const desk=el('a-entity',{position:[-2.85,0,3.58]},root);box(desk,[0,.85,0],[1.8,.13,.65],'#68472d');
 for(const x of [-.72,.72])for(const z of [-.23,.23])box(desk,[x,.4,z],[.12,.8,.12],'#4c3522');
 ['#685041','#47614d','#9f6b3d'].forEach((c,i)=>box(desk,[-.5,.96+i*.07,.04],[.52,.07,.29],c,[0,5*i,0]));
 el('a-cylinder',{position:[.48,1.02,0],radius:.12,height:.24,color:'#996c48'},desk);
 for(let i=0;i<5;i++)box(desk,[.37+i*.045,1.25,0],[.022,.42,.022],'#c8a06c',[0,0,(i-2)*9]);
 // Brass-framed glass window and night forest silhouette on rear wall.
 const window=el('a-entity',{position:[2.3,2.15,4.35],rotation:[0,180,0]},root);
 box(window,[0,0,0],[1.55,1.9,.13],'#4b3021');plane(window,[0,0,.08],1.36,1.7,'#57787c');
 for(let i=0;i<8;i++){const x=-.6+i*.17;el('a-cone',{position:[x,-.45+(i%3)*.14,.085],radiusBottom:.24,radiusTop:0,height:.8+(i%3)*.22,material:'shader:flat;color:#213e33'},window)}
 for(const x of [-.69,0,.69])box(window,[x,0,.15],[.06,1.8,.07],'#9c7850');
 for(const y of [-.88,0,.88])box(window,[0,y,.15],[1.44,.06,.07],'#9c7850');
 // Entry plaque and lanterns.
 label(root,[0,2.64,4.32],2.65,.58,['Het Atelier van Verwondering'],{rot:[0,180,0],size:61});
 for(const x of [-2.7,2.7])for(const z of [-2.5,2.5])lamp(root,x,z);
 el('a-light',{type:'ambient',color:'#fff1d8',intensity:.8},root);
 el('a-light',{type:'directional',color:'#fff1db',intensity:1.8,position:[1,3,2]},root);
}
function painting(w,slot,parent,i,rev){
 const frame=el('a-entity',{position:slot.pos,rotation:[0,slot.rot,0]},parent);
 const maxW=slot.w,maxH=1.64;
 // Near-square or panoramic works retain their natural proportions.
 const back=box(frame,[0,0,0],[maxW+.19,maxH+.2,.12],'#573a24');
 box(frame,[0,0,.075],[maxW+.11,maxH+.11,.07],'#bf9854');
 let surface=plane(frame,[0,0,.12],maxW,maxH,'#29271d');
 surface.setAttribute('material','shader:flat;color:#29271d');
 action(surface,()=>teleport(slot.view,slot.yaw));
 const src=texture(w); const info=label(frame,[0,-maxH/2-.23,.16],maxW,.34,['Doek '+String(w.number).padStart(2,'0')+' · '+w.title],{size:54});
 if(src){
  const image=new Image();image.crossOrigin='anonymous';image.referrerPolicy='no-referrer';
  image.onload=()=>{
   if(rev!==revision||!surface.isConnected)return;
   const aspect=image.naturalWidth/image.naturalHeight,iw=Math.min(maxW,maxH*aspect),ih=iw/aspect;
   surface.setAttribute('width',iw);surface.setAttribute('height',ih);
   const tex=new AFRAME.THREE.Texture(image);tex.colorSpace=AFRAME.THREE.SRGBColorSpace;tex.needsUpdate=true;
   const apply=()=>{const mesh=surface.getObject3D('mesh');if(mesh&&surface.isConnected&&rev===revision){mesh.material.map=tex;mesh.material.color.set('#ffffff');mesh.material.needsUpdate=true;surface._atelierTexture=tex;}};surface.addEventListener('object3dset',apply);surface.addEventListener('loaded',apply,{once:true});apply();
  };image.onerror=()=>{if(rev===revision&&frame.isConnected)label(frame,[0,0,.15],maxW-.15,.6,['Beeld tijdelijk niet beschikbaar'],{size:49})};image.src=src;
 }else label(frame,[0,0,.15],maxW-.15,.6,['Bekijk dit doek in de webgalerij'],{size:48});
 if(i===0){ // the front display is a timber easel
  for(const x of [-1.03,1.03])box(frame,[x,-1.16,-.02],[.13,1.37,.15],'#68482b',[0,0,x<0?-10:10]);
  box(frame,[0,-.9,.04],[maxW+.35,.1,.25],'#68482b');
  box(frame,[0,1.1,-.005],[.11,.58,.13],'#68482b');
 }
 spot(parent,slot.view,slot.yaw);
}
function pageCount(){return Math.max(1,Math.ceil(works.length/SIZE))}
function setPage(n){page=Math.max(0,Math.min(pageCount()-1,n));render3D();renderControls();home()}
function renderControls(){
 $('page').textContent='Zaal '+(page+1)+' / '+pageCount();$('prev').disabled=!ready||page===0;$('next').disabled=!ready||page===pageCount()-1;$('home').disabled=!ready;
}
function render3D(){
 if(!ready)return;revision++;release(gallery);release(signage);
 const subset=works.slice(page*SIZE,page*SIZE+SIZE);subset.forEach((w,i)=>painting(w,slots[i],gallery,i,revision));
 if(!subset.length)label(gallery,[0,1.85,-3.65],2.8,.8,['Hier verschijnen de onthulde doeken'],{size:60});
 label(signage,[0,3.03,-4.32],3.1,.42,['Zaal '+(page+1)+' van '+pageCount()],{size:65});
 const y=1.25,z=-4.25;
 if(page>0)action(label(signage,[-3.4,y,z],1.2,.42,['Vorige zaal'],{size:64}),()=>setPage(page-1));
 if(page<pageCount()-1)action(label(signage,[3.4,y,z],1.2,.42,['Volgende zaal'],{size:64}),()=>setPage(page+1));
 spot(signage,[0,0,2.6],0);
}
function renderList(){
 const grid=$('gallery');grid.replaceChildren();
 for(const [i,w] of works.entries()){
  const a=el('article',{},grid),img=el('img',{src:w.image,alt:w.title,loading:'lazy',referrerpolicy:'no-referrer'},a);
  el('small',{},a).textContent='Doek '+String(w.number).padStart(2,'0')+' · '+fmt.format(new Date(w.date));
  el('h3',{},a).textContent=w.title;
  const open=el('a',{href:w.image,target:'_blank',rel:'noopener noreferrer'},a);open.textContent='Bekijk op groot formaat';
  const b=el('button',{type:'button'},a);b.textContent='Ga naar dit doek';b.disabled=!ready;b.addEventListener('click',()=>{setPage(Math.floor(i/SIZE));const s=slots[i%SIZE];teleport(s.view,s.yaw);$('viewport').scrollIntoView({block:'center',behavior:'instant'})});
 }
}
async function refresh(){
 if(busy||document.hidden)return;busy=true;const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),10000);
 try{
  const res=await fetch(COLLECTION+'/collectie/status',{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:ctrl.signal});if(!res.ok)throw Error('Niet beschikbaar');
  const next=validated(await res.json()),sig=JSON.stringify(next);
  if(sig!==signature){works=next;signature=sig;page=Math.min(page,pageCount()-1);renderList();render3D();renderControls()}
  $('status').textContent=works.length+' van 75 schilderijen onthuld. '+(works.some(w=>!texture(w))?'Nieuwe doeken zijn in de webgalerij zichtbaar; 3D-koppeling wacht op activering.':'Nieuwe publicaties worden automatisch gecontroleerd.');
 }catch{
  // Fail closed rather than show possibly withdrawn works.
  works=[];signature='';page=0;renderList();render3D();renderControls();$('status').textContent='De openbare collectie is tijdelijk niet bereikbaar. Probeer het straks opnieuw.';
 }finally{clearTimeout(timeout);busy=false}
}
function startScene(){
 if(!window.AFRAME){$('loading').textContent='3D is niet beschikbaar. Bekijk de afbeeldingen hieronder.';$('support').textContent='De 3D-bibliotheek kon niet worden geladen.';return}
 scene=el('a-scene',{embedded:'',renderer:'antialias:true;colorManagement:true;precision:mediump;sortObjects:true',background:'color:#211d15','vr-mode-ui':'enabled:false','xr-mode-ui':'enabled:false',webxr:'referenceSpaceType:local-floor'},$('scene-mount'));
 const root=el('a-entity',{},scene);buildRoom(root);gallery=el('a-entity',{},root);signage=el('a-entity',{},root);
 rig=el('a-entity',{id:'rig',position:[0,0,2.6]},scene);
 camera=el('a-entity',{camera:'active:true',position:[0,1.6,0],'look-controls':'touchEnabled:true;mouseEnabled:true','wasd-controls':'enabled:false',cursor:'rayOrigin:mouse;fuse:false',raycaster:'objects:.target;far:15'},rig);
 for(const hand of ['left','right'])el('a-entity',{'laser-controls':'hand:'+hand,raycaster:'objects:.target;far:12;showLine:true',line:'color:#e4c577;opacity:0.8'},rig);
 scene.addEventListener('loaded',()=>{
  ready=true;$('loading').hidden=true;$('enter').disabled=false;$('support').textContent='Kijk rond met je muis of vinger.';render3D();renderList();renderControls();
  if(navigator.xr&&window.isSecureContext)navigator.xr.isSessionSupported('immersive-vr').then(ok=>{ $('vr').hidden=!ok;if(ok)$('support').textContent='Je headset ondersteunt VR. Zet je bril op en kies Start VR.' }).catch(()=>{});
 },{once:true});
 scene.addEventListener('enter-vr',()=>{rig.object3D.rotation.y=0;home()});
 scene.addEventListener('exit-vr',()=>{rig.object3D.rotation.y=0;home()});
}
$('enter').onclick=()=>{$('viewport').scrollIntoView({block:'center'});home()};
$('vr').onclick=async()=>{try{await scene.enterVR()}catch{$('support').textContent='VR starten lukte niet. Open via de Quest-browser, geef VR-toestemming en probeer opnieuw.'}};
$('home').onclick=home;$('prev').onclick=()=>setPage(page-1);$('next').onclick=()=>setPage(page+1);
startScene();refresh();setInterval(refresh,60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});window.addEventListener('online',refresh);
