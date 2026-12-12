// Versie 0.38 – kandidaat: rondegebonden ontvangst, beheer en opschoning voor alle 75 doeken.
function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer"
    }
  });
}

async function authorized(request, token) {
  if (typeof token !== "string" || token.length < 32) return false;
  const header = request.headers.get("Authorization");
  if (!header || !header.startsWith("Bearer ") || header.length > 1024) return false;
  const encoder = new TextEncoder();
  const a = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(header.slice(7))));
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

// Gereserveerde proeflocatie. Geen echte inzendingen of externe bestanden.
const PROEF_KEY = "proef/worker-v02.json";
const PROEF_DATA = JSON.stringify({
  id: "PROEF-001",
  round: 1,
  synthetic: true,
  story: "Fictieve test: een klein huisje met warme lichtjes in het bos."
});

const FOTO_KEY = "proef/worker-v04.json";
const FOTO_DATA = JSON.stringify({...JSON.parse(PROEF_DATA), photo: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAABu0lEQVR42u2ZsUoDQRCGL8P1+gh2gp34DkKw0lewETuxV9RafAJfQasQEHyEYBcQm9RW+gYWATlMNt7uzO7t3n3T5m5m95t/ZnYvo8+P1wpzm4AAQAACEIAABCAAAcjfjq7uAYSCdPLpvYiGpaCAdFJicQA1U1FKlYX1hOwU9HRxXbyCVpNgJaIlnRiMgiUveWonHx1JtpWVCSPR15e+ylwsrBhpekKdeUtePnDycDPEEmsvEI2UlJIXk2ABVea7565akmSuHeVb+oxKKXS60pFYZaPlM/odJmYkpWgnwI9JRqU4Ool1NGr537zXhJrcXibbjOuIpFlwUgXFTnVs/2Iun+bzaQohahQpN7cbYgVnNOld7E93eJs+2vrfH59mMebDrukdfoe1XTAf7TO+zRdh/5yDlJXSPF+4etDheNf1+sv03bcHGS4YBQ2vxPSTYdWDJI6HggqWz1o/kjgeCurdmD+7O1/7w2y+sIpxsLdTVdXx1pftmH/+3o6x2uaanXcx23iz+eI3ni8FSswmAfF81psFhtU92EPUdDLFAFRKiTWnMgqixACEAQhAAAIQgAAEIAABCANQuP0AYmap48Ck394AAAAASUVORK5CYII="});
async function proef(method, bucket, key = PROEF_KEY, data = PROEF_DATA) {
  try {
    if (method === "POST") {
      const object = await bucket.put(key, data, {
        onlyIf: new Headers({ "If-None-Match": "*" }),
        httpMetadata: { contentType: "application/json" }
      });
      if (!object) return json({ error: "Proefobject bestaat al; lees of wis het eerst" }, 409);
      return json({ stored: true, id: "PROEF-001", synthetic: true }, 201);
    }
    if (method === "GET" || method === "DELETE") {
      const object = await bucket.get(key);
      if (!object) return json({ error: "Geen proefobject gevonden" }, 404);
      if (object.size !== new TextEncoder().encode(data).length ||
          await object.text() !== data) {
        return json({ error: "Onverwachte inhoud; geen gegevens getoond of gewist" }, 409);
      }
      if (method === "GET") return json({ found: true, submission: JSON.parse(data) });
      await bucket.delete(key);
      const remaining = await bucket.head(key);
      if (remaining) return json({ error: "Verwijdering niet bevestigd" }, 503);
      return json({ deleted: true, remaining: 0 });
    }
    return json({ error: "Methode niet toegestaan" }, 405);
  } catch {
    return json({ error: "Opslagbewerking niet beschikbaar" }, 503);
  }
}

// Afgeschermde browserproef: Cloudflare Access + expliciete beheerder en audience.
async function browserAuthorized(ctx, env) {
  if (!ctx?.access || !env.ACCESS_AUD || !env.ADMIN_EMAIL ||
      ctx.access.aud !== env.ACCESS_AUD) return false;
  try {
    const identity = await ctx.access.getIdentity();
    return typeof identity?.email === "string" &&
      identity.email.toLowerCase() === env.ADMIN_EMAIL.trim().toLowerCase();
  } catch { return false; }
}

// Alleen vaste, synthetische testobjecten; nooit vrije invoer of echte foto's.
const TEST_ITEMS = [
  {...JSON.parse(FOTO_DATA), title:"Het eerste bezoek"},
  {id:"PROEF-002",round:1,synthetic:true,title:"Een sprookjesachtig huisje",story:"Fictieve test: een kronkelend pad naar een huisje met een rood dak."},
  {id:"PROEF-003",round:1,synthetic:true,title:"Een dag met opa en oma",story:"Fictieve test: samen luisteren naar een verhaal over een betoverde tuin."}
];
const testKey = item => "proef/v05/" + item.id + ".json";
const testData = (item,selected) => JSON.stringify({...item,selected});
async function readTest(bucket,item) {
  const obj=await bucket.get(testKey(item));
  if(!obj)return null;
  const a=testData(item,false), b=testData(item,true);
  const enc=new TextEncoder();
  if(obj.size!==enc.encode(a).length&&obj.size!==enc.encode(b).length)throw Error("unexpected");
  const raw=await obj.text();
  if(raw!==a&&raw!==b)throw Error("unexpected");
  return {record:JSON.parse(raw),etag:obj.etag};
}
// Geen verhalen of foto's in het afsluitbewijs.
const CLOSED_KEY="proef/status/ronde-01-v06.json";
const CLOSED_DATA=JSON.stringify({round:1,synthetic:true,closed:true});
async function roundClosed(bucket){
  const obj=await bucket.get(CLOSED_KEY);
  if(!obj)return false;
  if(obj.size!==new TextEncoder().encode(CLOSED_DATA).length||await obj.text()!==CLOSED_DATA)throw Error("unexpected marker");
  return true;
}
async function checkRoundKeys(bucket){
  const page=await bucket.list({prefix:"proef/v05/",limit:100});
  if(page.truncated||page.objects.some(o=>!TEST_ITEMS.some(i=>testKey(i)===o.key)))throw Error("unexpected round object");
  return page.objects.length;
}
async function closeRound(bucket){
  await checkRoundKeys(bucket);
  // Eerst alle aanwezige objecten valideren; nooit onbekende inhoud wissen.
  for(const item of TEST_ITEMS)await readTest(bucket,item);
  if(!(await roundClosed(bucket))){
    await bucket.put(CLOSED_KEY,CLOSED_DATA,{onlyIf:new Headers({"If-None-Match":"*"}),httpMetadata:{contentType:"application/json"}});
  }
  if(!(await roundClosed(bucket)))throw Error("close not confirmed");
  for(const item of TEST_ITEMS){
    if(await readTest(bucket,item))await bucket.delete(testKey(item));
  }
  for(const item of TEST_ITEMS){if(await bucket.head(testKey(item)))throw Error("object remains");}
  if(await checkRoundKeys(bucket)!==0)throw Error("round not empty");
  return json({closed:true,remaining:0});
}
async function testApi(bucket,path,method) {
  try {
    if(path==="/beheer/api/herinneringen/afsluiten"&&method==="POST")return await closeRound(bucket);
    const closed=await roundClosed(bucket);
    if(path==="/beheer/api/herinneringen"&&method==="GET"){
      await checkRoundKeys(bucket);
      const items=[];
      for(const item of TEST_ITEMS){const found=await readTest(bucket,item);if(found)items.push(found.record);}
      const page=await bucket.list({limit:1});
      return json({items,closed,storageEmpty:page.objects.length===0&&!page.truncated});
    }
    if(closed)return json({error:"Proefronde is afgesloten"},409);
    const match=/^\/beheer\/api\/herinneringen\/(PROEF-00[123])(?:\/(selecteer|deselecteer))?$/.exec(path);
    if(!match)return json({error:"Niet gevonden"},404);
    const item=TEST_ITEMS.find(x=>x.id===match[1]), key=testKey(item), action=match[2];
    if(!action&&method==="POST"){
      const created=await bucket.put(key,testData(item,false),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
      // Een tijdens afsluiten begonnen proefschrijfverzoek mag niets achterlaten.
      if(created&&await roundClosed(bucket)){
        if(await readTest(bucket,item))await bucket.delete(key);
        if(await bucket.head(key))throw Error("object remains");
        return json({error:"Proefronde is afgesloten"},409);
      }
      return created?json({stored:true},201):json({error:"Bestaat al"},409);
    }
    if((action&&method==="POST")||(!action&&method==="DELETE")){
      const current=await readTest(bucket,item);
      if(!current)return json({error:"Niet gevonden"},404);
      if(action){
        const changed=await bucket.put(key,testData(item,action==="selecteer"),{onlyIf:{etagMatches:current.etag},httpMetadata:{contentType:"application/json"}});
        return changed?json({updated:true}):json({error:"Gelijktijdige wijziging; vernieuw"},409);
      }
      await bucket.delete(key);
      if(await bucket.head(key))return json({error:"Verwijdering niet bevestigd"},503);
      return json({deleted:true});
    }
    return json({error:"Methode niet toegestaan"},405);
  } catch {return json({error:"Opslagbewerking niet beschikbaar of onverwachte inhoud"},503);}
}

// Afzonderlijke inzendproef, buiten de afgesloten ronde 1.
const FORM_KEY="proef/v07/formulier.json";
const FORM_RECORD={...JSON.parse(FOTO_DATA),id:"FORM-PROEF-001",round:0,title:"Een herinnering uit het proefformulier"};
const FORM_DATA=JSON.stringify(FORM_RECORD);
async function formProef(request,bucket,method){
  if(method==="GET"||method==="DELETE")return proef(method,bucket,FORM_KEY,FORM_DATA);
  if(method!=="POST")return json({error:"Methode niet toegestaan"},405);
  const type=request.headers.get("Content-Type")||"";
  if(!type.toLowerCase().startsWith("multipart/form-data;"))return json({error:"Ongeldig formulier"},415);
  const reader=request.body?.getReader();
  if(!reader)return json({error:"Leeg formulier"},400);
  const chunks=[];let total=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      total+=value.byteLength;
      if(total>8192){await reader.cancel();return json({error:"Proefformulier te groot"},413);}
      chunks.push(value);
    }
    const form=await new Response(new Blob(chunks),{headers:{"Content-Type":type}}).formData();
    if([...form.keys()].sort().join(",")!=="photo,privacy,rights,story"||form.get("story")!==FORM_RECORD.story||form.get("rights")!=="yes"||form.get("privacy")!=="yes")
      return json({error:"Alleen vaste fictieve proefgegevens toegestaan"},400);
    const photo=form.get("photo"), expected=atob(FORM_RECORD.photo.split(",")[1]);
    if(typeof photo==="string"||!photo||photo.type!=="image/png"||photo.size!==expected.length)
      return json({error:"Alleen vaste PNG-testafbeelding toegestaan"},400);
    const bytes=new Uint8Array(await photo.arrayBuffer());
    for(let i=0;i<bytes.length;i++)if(bytes[i]!==expected.charCodeAt(i))return json({error:"Afwijkende testafbeelding"},400);
    const stored=await bucket.put(FORM_KEY,JSON.stringify({...FORM_RECORD,story:form.get("story")}),{onlyIf:new Headers({"If-None-Match":"*"}),httpMetadata:{contentType:"application/json"}});
    if(!stored)return json({error:"Proefinzending bestaat al; wis deze eerst"},409);
    return json({stored:true,id:FORM_RECORD.id},201);
  }catch{return json({error:"Proefformulier of opslag niet beschikbaar"},503);}
}
function inzendProefPagina(){
  const nonce=crypto.randomUUID().replaceAll("-","");
  const html=`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Afgeschermd inzendproefformulier</title><style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;background:#f8f1e4;color:#293b32;font:16px/1.6 system-ui,sans-serif}header,footer{background:#203128;color:#e4cda0;padding:1.2rem 5%}header{font:1.4rem Georgia,serif}main{max-width:760px;margin:auto;padding:2rem 1rem}h1,h2{font-family:Georgia,serif;font-weight:normal}.panel{background:#fffaf0;border:1px solid #cbb994;border-top:3px solid #a68b54;border-radius:5px;padding:1.2rem;margin-bottom:1rem}.notice{background:#eee3cf;padding:1rem;border-left:3px solid #a48a55}textarea{width:100%;font:inherit;padding:.7rem;min-height:90px}label{display:block;margin:.7rem 0}button{font:inherit;background:#25382e;color:#f5e6ca;border:1px solid #a68b54;border-radius:4px;padding:.65rem 1rem;cursor:pointer;margin:.3rem 0}button:disabled{opacity:.5;cursor:default}img{max-width:100%;height:auto}a{color:inherit}[hidden]{display:none!important}</style></head><body><header>75 jaar verwondering</header><main><h1>Deel jouw herinnering – beveiligde inzendproef</h1><p class="notice">Alleen de vaste fictieve tekst en getekende afbeelding kunnen worden verzonden. Geen echte persoonsgegevens. De openbare inzendfunctie blijft gesloten. Deze test staat los van de afgesloten ronde 1.</p><section class="panel"><h2>Proefformulier</h2><form id="form"><label for="story">Jouw fictieve herinnering</label><textarea id="story" readonly>${FORM_RECORD.story}</textarea><p>Vaste PNG-testafbeelding (wordt als bestand verstuurd)</p><img id="preview" alt="Getekend huisje" width="288" height="192"><label><input id="rights" type="checkbox" required> Ik bevestig de fictieve voorbeeldverklaring over gebruik.</label><label><input id="privacy" type="checkbox" required> Ik begrijp dat dit uitsluitend een technische proef is.</label><button id="send" type="submit" disabled>Verstuur proefinzending</button></form></section><section class="panel"><h2>Ontvangen in de opslag</h2><p id="status">Wordt gecontroleerd…</p><div id="stored" hidden><p id="received"></p><img id="receivedPhoto" alt="Teruggelezen testafbeelding" width="288" height="192"></div><button id="refresh" type="button">Vernieuwen</button> <button id="remove" type="button" disabled>Wis ontvangen proefinzending</button><p id="msg" role="status"></p></section><a href="/beheer">Terug naar het beheerdersatelier</a></main><footer>Herinneringen verdwijnen. De magie blijft.</footer><script nonce="${nonce}">
const $=id=>document.getElementById(id);
const fixture=${JSON.stringify(FORM_RECORD.photo)};
let busy=false,known=false,exists=false;
$('preview').src=fixture;
function controls(){$('send').disabled=busy||!known||exists;$('remove').disabled=busy||!known||!exists;$('refresh').disabled=busy;}
async function call(method,body){const r=await fetch('/beheer/api/inzendproef',{method,body,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Accept':'application/json','X-Atelier-Request':'1'}});return {status:r.status,data:await r.json()};}
function clearReceived(){$('stored').hidden=true;$('received').textContent='';$('receivedPhoto').removeAttribute('src');}
async function refresh(){known=false;clearReceived();controls();const r=await call('GET');if(r.status===404&&r.data.error==='Geen proefobject gevonden'){exists=false;$('status').textContent='Geen ontvangen proefinzending.';}else if(r.status===200&&r.data.found===true&&r.data.submission?.id==='FORM-PROEF-001'&&r.data.submission.photo===fixture){exists=true;$('status').textContent='Eén proefinzending ontvangen en teruggelezen.';$('received').textContent=r.data.submission.story;$('receivedPhoto').src=r.data.submission.photo;$('stored').hidden=false;}else{throw Error('Opslag niet bevestigd.');}known=true;controls();}
async function run(action){if(busy)return;busy=true;controls();$('msg').textContent='';try{await action();}catch(e){known=false;clearReceived();$('status').textContent='Niet bevestigd';$('msg').textContent=e.message||'Verzoek mislukt.';}finally{busy=false;controls();}}
$('form').addEventListener('submit',event=>{event.preventDefault();if(!known||exists||busy||!$('rights').checked||!$('privacy').checked)return;run(async()=>{const f=new FormData();f.append('story',$('story').value);f.append('rights','yes');f.append('privacy','yes');const bytes=Uint8Array.from(atob(fixture.split(',')[1]),c=>c.charCodeAt(0));f.append('photo',new Blob([bytes],{type:'image/png'}),'proef.png');const r=await call('POST',f);if(r.status!==201||r.data.stored!==true)throw Error('Verzending niet bevestigd. Vernieuw eerst.');await refresh();if(!exists)throw Error('Ontvangst niet bevestigd.');$('rights').checked=false;$('privacy').checked=false;$('msg').textContent='Formulier met PNG-bestand verzonden, opgeslagen en teruggelezen.';});});
$('refresh').onclick=()=>run(refresh);
$('remove').onclick=()=>{if(confirm('Ontvangen fictieve proefinzending wissen?'))run(async()=>{const r=await call('DELETE');if(r.status!==200||!r.data.deleted)throw Error('Wissen niet bevestigd.');await refresh();if(exists)throw Error('Object nog aanwezig.');$('msg').textContent='Proefinzending gewist en afwezigheid gecontroleerd.';});};
window.addEventListener('pagehide',clearReceived);window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});run(refresh);
</script></body></html>`;
  return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}

function beheerPagina() {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Beheerdersatelier – afgeschermde proef</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#f8f1e4;color:#293b32;font:16px/1.6 system-ui,sans-serif}header,footer{background:#203128;color:#e4cda0;padding:1.2rem 5%}header{font:1.4rem Georgia,serif}.hero{background:#25382e;color:#f5e6ca;padding:2rem 5%;border-bottom:4px solid #ac8b52}.inner,main{max-width:900px;margin:auto}main{padding:1.5rem 5% 3rem}h1,h2,h3{font-family:Georgia,serif;font-weight:normal;line-height:1.2}h1{font-size:clamp(2rem,5vw,3.8rem);margin:.3rem 0}h2{font-size:1.8rem}.eyebrow{font-size:.75rem;letter-spacing:.13em;text-transform:uppercase;font-weight:700}.notice{background:#eee3cf;border-left:3px solid #a48a55;padding:1rem;margin-bottom:1.2rem}.panel{background:#fffaf0;border:1px solid #cbb994;border-top:3px solid #a68b54;border-radius:5px;padding:1.2rem;margin-bottom:1rem}.row{display:flex;gap:.65rem;flex-wrap:wrap}button{font:inherit;border:1px solid #a68b54;border-radius:4px;padding:.65rem 1rem;background:#25382e;color:#f5e6ca;cursor:pointer}button:disabled{opacity:.5;cursor:default}button.remove{background:#fffaf0;color:#873f32;border-color:#b68b7c}button:focus-visible{outline:3px solid #bf8c39;outline-offset:3px}#entry{white-space:pre-wrap;overflow-wrap:anywhere}#msg{min-height:1.5em}.muted{color:#665d50;font-size:.88rem}[hidden]{display:none!important}
</style></head><body><header>75 jaar verwondering</header><div class="hero"><div class="inner"><div class="eyebrow">Het atelier achter de schermen</div><h1>Beheerdersatelier</h1><p>Afgeschermde proef met de echte Europese opslagruimte.</p></div></div>
<main><div class="notice"><strong>Proefstand – geen echte inzendingen.</strong> De openbare inzendfunctie blijft gesloten. Alleen drie vaste fictieve herinneringen kunnen worden opgeslagen, geselecteerd en gewist. Eén bevat een getekende PNG-testafbeelding. De proefronde kan handmatig worden afgesloten; alle drie vaste inzendingen worden dan gewist.</div>
<section class="panel"><div class="eyebrow">Doek 01 · 22–26 december 2026</div><h2>Waar het allemaal begon</h2><p>Rondestatus: <strong id="round">Nog niet gecontroleerd</strong></p><p>Opslagstatus: <strong id="storage">Nog niet gecontroleerd</strong></p><p>Fictieve herinneringen: <strong id="count">–</strong> · Geselecteerd: <strong id="selected">–</strong></p><div class="row"><button id="refresh" type="button">Vernieuwen</button><button id="create" type="button" disabled>Maak drie proefinzendingen</button><button id="close" class="remove" type="button" disabled>Sluit proefronde en wis inzendingen</button></div><p id="msg" role="status" aria-live="polite"></p></section><div id="cards"></div><section class="panel"><h2>Inzendformulier testen</h2><p>Verstuur de vaste fictieve tekst en PNG via een beveiligd formulier, los van de afgesloten schilderronde.</p><a href="/beheer/inzendproef">Open beveiligd proefformulier</a><p><a href="/beheer/kunstwerkproef">Open afzonderlijke kunstwerkproef</a><p><a href="/beheer/publicatieproef">Open afzonderlijke publicatieproef</a><p><a href="/beheer/kalenderproef">Open kalenderproef</a><p><a href="/beheer/formulierkoppeling">Open formulierkoppeling 0.22</a></p><p><a href="/beheer/koppelproef">Open koppelproef 0.21</a></p><p><a href="/beheer/cyclusproef">Open volledige cyclusproef</a></p></p></p></p></section><p class="muted">Alleen de drie vaste proefobjecten van ronde 1 worden gewist. De afsluitstatus wordt apart bewaard zonder verhalen of afbeeldingen. Geen automatische verwijdering of echte inzendingen in deze versie.</p></main><footer><em>Herinneringen verdwijnen. De magie blijft.</em></footer>
<script nonce="${nonce}">
const $=id=>document.getElementById(id);
const ids=['PROEF-001','PROEF-002','PROEF-003'];
let busy=false,known=false,closed=false,items=[];
function controls(){
 $('refresh').disabled=busy;
 $('create').disabled=busy||!known||closed||items.length===3;
 $('close').disabled=busy||!known||(closed&&items.length===0);
 for(const b of $('cards').querySelectorAll('button'))b.disabled=busy||!known||closed;
}
async function api(path,method='GET'){
 const r=await fetch('/beheer/api/herinneringen'+path,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Accept':'application/json','X-Atelier-Request':'1'}});
 let data;try{data=await r.json()}catch{throw Error('Geen geldig antwoord. Meld opnieuw aan indien nodig.')}
 return {status:r.status,data};
}
function node(tag,text){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;}
function render(){
 $('cards').replaceChildren();
 for(const item of items){
  const card=node('section');card.className='panel';
  const label=node('div',item.id+' · Fictief · '+(item.selected?'Geselecteerd':'Niet geselecteerd'));label.className='eyebrow';
  card.append(label,node('h2',item.title),node('p',item.story));
  if(item.photo){if(typeof item.photo!=='string'||!item.photo.startsWith('data:image/png;base64,')||item.photo.length>10000)throw Error('Ongeldige testafbeelding.');const img=node('img');img.src=item.photo;img.alt='Getekend fictief huisje';img.width=288;img.height=192;card.append(img);}
  const row=node('div');row.className='row';
  const select=node('button',item.selected?'Selectie opheffen':'Selecteren');
  select.onclick=()=>run(async()=>{const r=await api('/'+item.id+'/'+(item.selected?'deselecteer':'selecteer'),'POST');if(r.status!==200||!r.data.updated)throw Error('Selectie niet bevestigd.');await refresh();$('msg').textContent='Selectie opgeslagen en teruggelezen.';});
  const remove=node('button','Verwijderen');remove.className='remove';
  remove.onclick=()=>{if(confirm('Alleen deze fictieve herinnering wissen?'))run(async()=>{const r=await api('/'+item.id,'DELETE');if(r.status!==200||!r.data.deleted)throw Error('Verwijdering niet bevestigd.');await refresh();if(items.some(x=>x.id===item.id))throw Error('Object nog aanwezig.');$('msg').textContent='Proefobject gewist; afwezigheid gecontroleerd.';});};
  row.append(select,remove);card.append(row);$('cards').append(card);
 }
}
async function refresh(){
 known=false;items=[];$('cards').replaceChildren();$('round').textContent='Wordt gecontroleerd…';controls();$('storage').textContent='Wordt gecontroleerd…';$('count').textContent='–';$('selected').textContent='–';
 const r=await api('');if(r.status!==200||typeof r.data.closed!=='boolean'||!Array.isArray(r.data.items)||r.data.items.length>3||r.data.items.some(x=>x.synthetic!==true||!ids.includes(x.id)||typeof x.selected!=='boolean'))throw Error('Opslag niet bevestigd.');
 items=r.data.items;closed=r.data.closed;$('round').textContent=closed?(items.length?'Afgesloten; wissen nog niet voltooid':'Afgesloten'):'Open voor fictieve beheerproeven';$('storage').textContent=closed&&items.length===0?'Geen proefinzendingen meer; afsluitstatus bewaard':r.data.storageEmpty?'Bereikbaar en leeg':'Bereikbaar, bevat objecten';$('count').textContent=String(items.length);$('selected').textContent=String(items.filter(x=>x.selected).length);render();known=true;controls();
}
async function run(action){
 if(busy)return;busy=true;controls();$('msg').textContent='';
 try{await action()}catch(e){known=false;items=[];$('cards').replaceChildren();$('round').textContent='Niet bevestigd';$('storage').textContent='Niet bevestigd';$('count').textContent='–';$('selected').textContent='–';$('msg').textContent=e.message||'Verzoek mislukt.';}finally{busy=false;controls();}
}
$('refresh').onclick=()=>run(async()=>{await refresh();$('msg').textContent='Opslag gecontroleerd.';});
$('create').onclick=()=>run(async()=>{const existing=items.map(x=>x.id);for(const id of ids){if(existing.includes(id))continue;const r=await api('/'+id,'POST');if(r.status!==201||!r.data.stored)throw Error('Aanmaken niet bevestigd. Vernieuw eerst.');}await refresh();$('msg').textContent='Drie proefinzendingen opgeslagen en teruggelezen.';});
$('close').onclick=()=>{if(confirm('Proefronde 1 definitief afsluiten en alle bijbehorende fictieve verhalen en afbeeldingen wissen, ook de geselecteerde?'))run(async()=>{const r=await api('/afsluiten','POST');if(r.status!==200||r.data.closed!==true||r.data.remaining!==0)throw Error('Afsluiting of wissen niet bevestigd. Vernieuw en probeer zo nodig opnieuw.');await refresh();if(!closed||items.length!==0)throw Error('Afsluiting niet bevestigd.');$('msg').textContent='Proefronde afgesloten. Alle proefinzendingen gewist en afwezigheid gecontroleerd.';});};
window.addEventListener('pagehide',()=>{items=[];$('cards').replaceChildren();});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
run(refresh);
</script></body></html>`;
  return new Response(html, { headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control":"no-store",
    "X-Content-Type-Options":"nosniff", "X-Frame-Options":"DENY",
    "Referrer-Policy":"no-referrer",
    "Content-Security-Policy": "default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  }});
}

function websiteOpslagPagina(){
  const nonce=crypto.randomUUID().replaceAll("-","");
  const html=`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Beheerdersatelier – website-opslagproef</title><style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;background:#f8f1e4;color:#293b32;font:16px/1.6 system-ui,sans-serif}header,footer{background:#203128;color:#e4cda0;padding:1.2rem 5%}main{max-width:760px;margin:auto;padding:2rem 1rem}h1,h2{font-family:Georgia,serif;font-weight:normal}.panel{background:#fffaf0;border:1px solid #cbb994;border-top:3px solid #a68b54;border-radius:5px;padding:1.2rem;margin-bottom:1rem}button{font:inherit;background:#25382e;color:#f5e6ca;border:1px solid #a68b54;border-radius:4px;padding:.65rem 1rem;margin:.3rem;cursor:pointer}button:disabled{opacity:.5;cursor:default}img{max-width:100%;height:auto}a{color:inherit}[hidden]{display:none!important}</style></head><body><header>75 jaar verwondering</header><main><h1>Ontvangen websiteproef</h1><p>Alleen de vaste fictieve inzending uit de beveiligde website-opslagproef. Staat los van de afgesloten ronde 1. Na wissen kan de vaste proef opnieuw worden ingezonden. Geen automatische verwijdering in deze versie.</p><section class="panel"><h2>Europese opslagruimte</h2><p id="status" role="status">Wordt gecontroleerd…</p><div id="entry" hidden><h2>Beveiligde herinnering uit de website</h2><p id="story"></p><img id="photo" alt="Fictief getekend huisje" width="288" height="192"></div><button id="refresh" type="button">Vernieuwen</button><button id="remove" type="button" disabled>Wis websiteproef</button><p id="msg" role="status"></p></section><a href="/beheer">Terug naar het beheerdersatelier</a></main><footer>Herinneringen verdwijnen. De magie blijft.</footer><script nonce="${nonce}">
const $=id=>document.getElementById(id);
let busy=false,exists=false,known=false;
function clear(){ $('entry').hidden=true;$('story').textContent='';$('photo').removeAttribute('src');}
function controls(){ $('refresh').disabled=busy;$('remove').disabled=busy||!known||!exists; }
async function call(method){const r=await fetch('/beheer/api/website-opslagproef',{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Atelier-Request':'1','Accept':'application/json'}});return {status:r.status,data:await r.json()};}
async function refresh(){known=false;clear();controls();const r=await call('GET');if(r.status===404&&r.data.error==='Geen proefobject gevonden'){exists=false;$('status').textContent='Geen websiteproef aanwezig.';}else if(r.status===200&&r.data.found===true&&r.data.submission?.id==='WEB-PROEF-001'&&r.data.submission.synthetic===true&&r.data.submission.photo===${JSON.stringify(STORAGE_RECORD.photo)}){exists=true;$('status').textContent='Eén beveiligde fictieve inzending teruggelezen.';$('story').textContent=r.data.submission.story;$('photo').src=r.data.submission.photo;$('entry').hidden=false;}else throw Error('Opslag niet bevestigd.');known=true;controls();}
async function run(fn){if(busy)return;busy=true;controls();$('msg').textContent='';try{await fn();}catch{known=false;clear();$('status').textContent='Niet bevestigd';$('msg').textContent='Verzoek niet bevestigd. Vernieuw eerst.';}finally{busy=false;controls();}}
$('refresh').onclick=()=>run(refresh);
$('remove').onclick=()=>{if(confirm('Alleen deze fictieve websiteproef wissen?'))run(async()=>{const r=await call('DELETE');if(r.status!==200||r.data.deleted!==true)throw Error('Niet gewist');await refresh();if(exists)throw Error('Nog aanwezig');$('msg').textContent='Websiteproef gewist en afwezigheid gecontroleerd.';});};
window.addEventListener('pagehide',clear);window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});run(refresh);
</script></body></html>`;
  return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}

function round14Page(){
  const nonce=crypto.randomUUID().replaceAll("-","");
  const html=`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Schilderronde – beheerproef</title><style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;background:#f8f1e4;color:#293b32;font:16px/1.6 system-ui,sans-serif}header,footer{background:#203128;color:#e4cda0;padding:1.2rem 5%}main{max-width:760px;margin:auto;padding:2rem 1rem}h1,h2{font-family:Georgia,serif;font-weight:normal}.panel,article{background:#fffaf0;border:1px solid #cbb994;border-top:3px solid #a68b54;border-radius:5px;padding:1.2rem;margin-bottom:1rem}button{font:inherit;background:#25382e;color:#f5e6ca;border:1px solid #a68b54;border-radius:4px;padding:.65rem 1rem;margin:.3rem;cursor:pointer}button:disabled{opacity:.5;cursor:default}img{max-width:100%;height:auto}a{color:inherit}</style></head><body><header>75 jaar verwondering</header><main><h1>Schilderatelier – rondeproef</h1><p>Afzonderlijke technische proef met maximaal drie vaste fictieve website-inzendingen. Selecties worden bewaard. Alle drie gebruiken dezelfde getekende PNG. Geen echte inzendingen. Eenmalige automatische afsluit- en verwijderproef: twee minuten na starten sluit de ronde, twee minuten later mag alleen de geplande Cloudflare-taak de drie proefobjecten wissen.</p><section class="panel"><h2>Fictieve schilderronde</h2><p id="phase" role="status"></p><p id="timing"></p><p id="cron"></p><p id="status" role="status">Wordt gecontroleerd…</p><button id="refresh" type="button">Vernieuwen</button><button id="arm" type="button" disabled>Start automatische proef (4 minuten)</button><p id="msg" role="status"></p></section><div id="items"></div><a href="/beheer">Terug naar het beheerdersatelier</a></main><footer>Herinneringen verdwijnen. De magie blijft.</footer><script nonce="${nonce}">
const $=id=>document.getElementById(id);
let busy=false,canStart=false,canEdit=false;
const base='/beheer/api/rondeproef';
const ids=new Set(['RONDE-14-001','RONDE-14-002','RONDE-14-003']);
const photo=${JSON.stringify(FORM_RECORD.photo)};
function el(tag,txt){const x=document.createElement(tag);if(txt!==undefined)x.textContent=txt;return x;}
function controls(){document.querySelectorAll('button').forEach(b=>b.disabled=busy||(b.id==='arm'?!canStart:b.id==='refresh'?false:!canEdit));}
async function call(path,method){const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Atelier-Request':'1','Accept':'application/json'}});const v=await r.json();if(!r.ok)throw Error(['Cron nog niet recent bevestigd','Proef al gestart','Eerst alle drie proefinzendingen ontvangen','Proefronde gesloten'].includes(v.error)?v.error:'Verzoek niet bevestigd');return v;}
async function refresh(){ $('items').replaceChildren();const v=await call(base,'GET');if(!Array.isArray(v.items)||v.items.length>3||v.acceptingSubmissions!==false||new Set(v.items.map(x=>x.id)).size!==v.items.length||v.items.some(x=>!ids.has(x.id)||x.synthetic!==true||x.photo!==photo||typeof x.selected!=='boolean'||typeof x.story!=='string'||typeof x.title!=='string'))throw Error('Onverwachte inhoud');const fmt=t=>new Date(t).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam'});canStart=v.phase==='niet gestart'&&v.items.length===3&&!!v.tick&&Date.now()-v.tick<180000;canEdit=v.phase==='niet gestart'||v.phase==='open';$('phase').textContent='Rondestatus: '+v.phase;$('timing').textContent=v.plan?'Sluit: '+fmt(v.plan.closeAt)+' · Wissen vanaf: '+fmt(v.plan.purgeAt)+(v.verifiedAt?' · Afwezigheid gecontroleerd: '+fmt(v.verifiedAt):''):'';$('cron').textContent=v.tick?'Laatste geplande controle vóór wissen: '+fmt(v.tick):'Nog geen geplande controle ontvangen.';$('status').textContent='Fictieve inzendingen: '+v.items.length+' · Geselecteerd: '+v.items.filter(x=>x.selected).length;for(const x of v.items){const a=el('article');a.append(el('p',x.id+' · FICTIEF'+(x.selected?' · GESELECTEERD':'')),el('h2',x.title),el('p',x.story));const img=el('img');img.src=photo;img.alt='Getekende testafbeelding';img.width=288;img.height=192;a.append(img,el('div'));const select=el('button',x.selected?'Deselecteer':'Selecteer'),remove=el('button','Wis proefinzending');select.onclick=()=>run(async()=>{const v=await call(base+'/'+x.id+'/'+(x.selected?'deselecteer':'selecteer'),'POST');if(v.updated!==true)throw Error();await refresh();$('msg').textContent='Selectie opgeslagen.';});remove.onclick=()=>{if(confirm('Alleen deze fictieve inzending wissen?'))run(async()=>{const v=await call(base+'/'+x.id,'DELETE');if(v.deleted!==true)throw Error();await refresh();$('msg').textContent='Proefinzending gewist; afwezigheid gecontroleerd bij verwijderen.';});};a.append(select,remove);$('items').append(a);}controls();}
async function run(fn){if(busy)return;busy=true;controls();$('msg').textContent='';try{await fn();}catch(e){canStart=false;canEdit=false;$('items').replaceChildren();$('status').textContent='Niet bevestigd';$('msg').textContent=e.message+'. Vernieuw eerst.';}finally{busy=false;controls();}}
$('refresh').onclick=()=>run(refresh);$('arm').onclick=()=>{if(confirm('Start de eenmalige proef? Alle drie fictieve inzendingen worden na vier minuten gewist door de geplande taak.'))run(async()=>{const v=await call(base+'/start','POST');if(v.started!==true)throw Error('Start niet bevestigd');await refresh();$('msg').textContent='Automatische proef gestart.';});};window.addEventListener('pagehide',()=>$('items').replaceChildren());window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});run(refresh);
</script></body></html>`;
  return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}


const ART16_SOURCE="proef/v16/bron.json",ART16_FINAL="proef/v16/eindwerk.json";
const ART16_ITEMS=[{id:"A",title:"Het huisje",story:"Fictief: warme lichtjes in een huisje in het bos."},{id:"B",title:"Het kronkelpad",story:"Fictief: een pad tussen oude bomen."},{id:"C",title:"De avondlucht",story:"Fictief: gouden lichtjes boven een stil dorpsplein."}];
const ART16_CHOICES=["A","B","C","AB","AC","BC","ABC"];
const art16Source=ids=>JSON.stringify({synthetic:true,items:ART16_ITEMS.map(x=>({...x,selected:ids.includes(x.id)}))});
function art16Final(ids){
 const house=ids.includes("A")?'<g><path d="M92 142L150 92L208 142Z" fill="#9d6048"/><path d="M103 142H197V204H103Z" fill="#d0a570"/><path d="M126 156H149V179H126Z" fill="#ffe1a0"/><path d="M162 169H181V204H162Z" fill="#624b38"/></g>':"";
 const path=ids.includes("B")?'<g><path d="M245 128C176 171 324 180 228 240S162 292 211 320H320C258 275 290 248 321 212S280 154 266 128Z" fill="#c6a575"/><path d="M50 90L12 211H88Z M45 62L15 174H75Z M397 52L350 207H444Z M392 29L360 165H427Z" fill="#426451"/></g>':"";
 const sky=ids.includes("C")?'<g fill="#f3d68c"><circle cx="343" cy="48" r="23"/><circle cx="56" cy="37" r="3"/><circle cx="111" cy="65" r="3"/><circle cx="218" cy="31" r="3"/><circle cx="290" cy="79" r="4"/></g>':"";
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320"><rect width="480" height="320" fill="#526c78"/><path d="M0 148Q100 88 220 160T480 135V320H0Z" fill="#72816a"/><path d="M0 223Q160 164 330 230T480 203V320H0Z" fill="#526c56"/>'+sky+path+house+'<rect x="5" y="5" width="470" height="310" rx="3" fill="none" stroke="#ddc59a" stroke-width="3"/></svg>';
 return JSON.stringify({synthetic:true,title:"Een wereld van verwondering - technische proef",svg});
}
async function art16Read(bucket,key,make){
 const obj=await bucket.get(key);if(!obj)return null;
 if(obj.size>8192)throw Error("Onverwachte proefinhoud");
 const raw=await obj.text(),ids=ART16_CHOICES.find(x=>make(x)===raw);
 if(!ids)throw Error("Onverwachte proefinhoud");
 return {ids,raw};
}
async function art16Api(bucket,path,method){
 try{
 const base="/beheer/api/kunstwerkproef",source=await art16Read(bucket,ART16_SOURCE,art16Source),final=await art16Read(bucket,ART16_FINAL,art16Final);
 if(path===base&&method==="GET")return json({source:source?JSON.parse(source.raw).items:null,final:final?JSON.parse(final.raw):null,acceptingSubmissions:false});
 if(method!=="POST")return json({error:"Methode niet toegestaan"},405);
 const match=/^\/beheer\/api\/kunstwerkproef\/maak-bron\/(A|B|C|AB|AC|BC|ABC)$/.exec(path);
 if(match){
 if(source||final)return json({error:"Proef al gestart"},409);
 const saved=await bucket.put(ART16_SOURCE,art16Source(match[1]),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
 if(!saved||(await art16Read(bucket,ART16_SOURCE,art16Source))?.ids!==match[1])return json({error:"Bronopslag niet bevestigd"},409);
 return json({created:true},201);
 }
 if(path===base+"/bewaar"){
 if(!source||final)return json({error:"Eindwerk niet beschikbaar om te maken"},409);
 const saved=await bucket.put(ART16_FINAL,art16Final(source.ids),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
 if(!saved||(await art16Read(bucket,ART16_FINAL,art16Final))?.ids!==source.ids)return json({error:"Eindwerk niet bevestigd"},409);
 return json({saved:true},201);
 }
 if(path===base+"/wis-bron"){
 if(!source||!final||source.ids!==final.ids)return json({error:"Geen passend bevestigd eindwerk"},409);
 await bucket.delete(ART16_SOURCE);
 if(await bucket.head(ART16_SOURCE)||(await art16Read(bucket,ART16_FINAL,art16Final))?.raw!==final.raw)return json({error:"Eindcontrole niet bevestigd"},503);
 return json({deleted:true,finalRetained:true});
 }
 return json({error:"Niet gevonden"},404);
 }catch{return json({error:"Kunstwerkproef niet beschikbaar"},503);}
}
function art16Page(){
 const nonce=crypto.randomUUID().replaceAll("-","");
 const html=`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Kunstwerkproef</title><style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;background:#f8f1e4;color:#293b32;font:16px/1.6 system-ui,sans-serif}header,footer{background:#203128;color:#e4cda0;padding:1.2rem 5%}main{max-width:760px;margin:auto;padding:2rem 1rem}h1,h2{font-family:Georgia,serif;font-weight:normal}.panel{background:#fffaf0;border:1px solid #cbb994;border-top:3px solid #a68b54;border-radius:5px;padding:1.2rem;margin-bottom:1rem}button{font:inherit;background:#25382e;color:#f5e6ca;border:1px solid #a68b54;border-radius:4px;padding:.65rem 1rem;margin:.3rem;cursor:pointer}button:disabled{opacity:.5;cursor:default}img{max-width:100%;height:auto}a{color:inherit}label{display:block;margin:.5rem 0}[hidden]{display:none!important}</style></head><body><header>75 jaar verwondering</header><main><h1>Kunstwerkproef</h1><p>Afzonderlijke technische proef. Alleen drie vaste fictieve teksten, een eenvoudig samengesteld SVG-testbeeld en handmatige verwijdering van de proefbron. Geen AI-generatie, geen echte inzendingen en geen openbare publicatie. De eerdere verwijderproef blijft ongewijzigd.</p><section class="panel"><h2>1. Kies inspiratie</h2><fieldset id="choices"><legend>Vaste fictieve herinneringen</legend><label><input type="checkbox" value="A" checked> Het huisje</label><label><input type="checkbox" value="B" checked> Het kronkelpad</label><label><input type="checkbox" value="C"> De avondlucht</label></fieldset><button id="seed" disabled>Bewaar fictieve bron en selectie</button><div id="source"></div></section><section class="panel"><h2>2. Afzonderlijk eindwerk</h2><button id="save" disabled>Maak en bewaar proefkunstwerk</button><div id="final" hidden><h3 id="title"></h3><img id="image" alt="Samengesteld fictief testkunstwerk" width="480" height="320"></div></section><section class="panel"><h2>3. Verwijderproef</h2><button id="purge" disabled>Wis uitsluitend de fictieve bron</button><button id="refresh">Vernieuwen</button><p id="status" role="status">Wordt gecontroleerd...</p><p id="msg" role="status"></p></section><a href="/beheer">Terug naar het beheerdersatelier</a></main><footer>Herinneringen verdwijnen. De magie blijft.</footer><script nonce="${nonce}">
const $=id=>document.getElementById(id),base='/beheer/api/kunstwerkproef';let busy=false,known=false,hasSource=false,hasFinal=false;
const choice=()=>Array.from($('choices').querySelectorAll('input:checked')).map(x=>x.value).join('');
function controls(){$('choices').disabled=busy||!known||hasSource||hasFinal;$('seed').disabled=busy||!known||hasSource||hasFinal||!choice();$('save').disabled=busy||!known||!hasSource||hasFinal;$('purge').disabled=busy||!known||!hasSource||!hasFinal;$('refresh').disabled=busy;}
async function call(path,method='GET'){const r=await fetch(base+path,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Atelier-Request':'1','Accept':'application/json'}});const v=await r.json();if(!r.ok)throw Error('Verzoek niet bevestigd');return v;}
function clear(){$('source').replaceChildren();$('final').hidden=true;$('image').removeAttribute('src');}
async function refresh(){known=false;clear();const v=await call('');if(v.acceptingSubmissions!==false||(v.source!==null&&!Array.isArray(v.source))||(v.final!==null&&(v.final.synthetic!==true||typeof v.final.svg!=='string'||typeof v.final.title!=='string')))throw Error('Onverwachte status');hasSource=!!v.source;hasFinal=!!v.final;if(hasSource){for(const x of v.source){const p=document.createElement('p');p.textContent=x.title+' - '+x.story+(x.selected?' (geselecteerd)':' (niet geselecteerd)');$('source').append(p);}}if(hasFinal){$('title').textContent=v.final.title;$('image').src='data:image/svg+xml;base64,'+btoa(v.final.svg);$('final').hidden=false;}$('status').textContent='Fictieve bronnen: '+(hasSource?v.source.length:0)+' · Eindwerk: '+(hasFinal?'aanwezig':'niet aanwezig')+(!hasSource&&hasFinal?' · Bron afwezig, eindwerk behouden.':'');known=true;controls();}
async function run(fn){if(busy)return;busy=true;controls();$('msg').textContent='';try{await fn();}catch(e){known=false;clear();$('status').textContent='Niet bevestigd';$('msg').textContent=e.message+'. Vernieuw eerst.';}finally{busy=false;controls();}}
$('choices').onchange=controls;$('refresh').onclick=()=>run(refresh);$('seed').onclick=()=>{const ids=choice();run(async()=>{if((await call('/maak-bron/'+ids,'POST')).created!==true)throw Error('Niet bevestigd');await refresh();});};$('save').onclick=()=>run(async()=>{if((await call('/bewaar','POST')).saved!==true)throw Error('Niet bevestigd');await refresh();});$('purge').onclick=()=>{if(confirm('Wis de drie vaste fictieve bronherinneringen? Het proefkunstwerk blijft bewaard.'))run(async()=>{const v=await call('/wis-bron','POST');if(v.deleted!==true||v.finalRetained!==true)throw Error('Niet bevestigd');await refresh();$('msg').textContent='Bron gewist en afwezigheid gecontroleerd; eindwerk opnieuw teruggelezen.';});};window.addEventListener('pagehide',clear);window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});run(refresh);
</script></body></html>`;
 return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}


const PUB17_KEY="proef/v17/galerij/00.json",PUB17_TITLE="Een wereld van verwondering";
async function pub17Read(bucket){
 const obj=await bucket.get(PUB17_KEY);if(!obj)return null;
 if(obj.size>8192)throw Error("Onverwachte publicatie");
 const v=JSON.parse(await obj.text());
 if(!v||Object.keys(v).sort().join(",")!=="publishedAt,round,svg,synthetic,title"||v.round!==0||v.title!==PUB17_TITLE||v.synthetic!==true||typeof v.publishedAt!=="string"||!Number.isFinite(Date.parse(v.publishedAt))||new Date(v.publishedAt).toISOString()!==v.publishedAt||!ART16_CHOICES.some(x=>JSON.parse(art16Final(x)).svg===v.svg))throw Error("Onverwachte publicatie");
 return v;
}
async function pub17Api(bucket,path,method){
 try{
 const base="/beheer/api/publicatieproef",current=await pub17Read(bucket);
 if(path===base&&method==="GET"){
 const final=await art16Read(bucket,ART16_FINAL,art16Final),sourceAbsent=!(await bucket.head(ART16_SOURCE));
 return json({draft:final&&sourceAbsent?{round:0,title:PUB17_TITLE,synthetic:true,svg:JSON.parse(final.raw).svg}:null,published:current,sourceAbsent,acceptingSubmissions:false});
 }
 if(method!=="POST")return json({error:"Methode niet toegestaan"},405);
 if(path===base+"/publiceer"){
 if(current)return json({error:"Proefwerk al gepubliceerd"},409);
 const final=await art16Read(bucket,ART16_FINAL,art16Final);
 if(!final||await bucket.head(ART16_SOURCE))return json({error:"Eerst eindwerk bewaren en proefbron wissen"},409);
 const value={round:0,title:PUB17_TITLE,publishedAt:new Date().toISOString(),synthetic:true,svg:JSON.parse(final.raw).svg};
 const saved=await bucket.put(PUB17_KEY,JSON.stringify(value),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
 if(!saved||JSON.stringify(await pub17Read(bucket))!==JSON.stringify(value))return json({error:"Publicatie niet bevestigd"},409);
 return json({published:true},201);
 }
 if(path===base+"/intrekken"){
 if(!current)return json({error:"Geen proefpublicatie"},409);
 await bucket.delete(PUB17_KEY);
 if(await bucket.head(PUB17_KEY))return json({error:"Intrekking niet bevestigd"},503);
 return json({withdrawn:true});
 }
 return json({error:"Niet gevonden"},404);
 }catch{return json({error:"Publicatieproef niet beschikbaar"},503);}
}
function pub17Headers(nonce){
 return {"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
}
const PUB17_STYLE="*{box-sizing:border-box}body{margin:0;background:#f8f1e4;color:#293b32;font:16px/1.6 system-ui,sans-serif}header,footer{background:#203128;color:#e4cda0;padding:1.2rem 5%}main{max-width:760px;margin:auto;padding:2rem 1rem}h1,h2{font-family:Georgia,serif;font-weight:normal}.panel{background:#fffaf0;border:1px solid #cbb994;border-top:3px solid #a68b54;border-radius:5px;padding:1.2rem;margin-bottom:1rem}button{font:inherit;background:#25382e;color:#f5e6ca;border:1px solid #a68b54;border-radius:4px;padding:.65rem 1rem;margin:.3rem;cursor:pointer}button:disabled{opacity:.5;cursor:default}img{max-width:100%;height:auto}a{color:inherit}[hidden]{display:none!important}";
function pub17Page(){
 const nonce=crypto.randomUUID().replaceAll("-","");
 const html=`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Publicatieproef – beheerdersatelier</title><style nonce="${nonce}">${PUB17_STYLE}</style></head><body><header>75 jaar verwondering</header><main><h1>Publicatieproef</h1><p>Technische proef met het eerder bewaarde fictieve SVG-kunstwerk. Proefronde 00 telt niet mee bij de 75 echte schilderrondes. Publiceren maakt uitsluitend het gecontroleerde eindbeeld, de vaste titel, het proefrondenummer en de publicatiedatum zichtbaar op een aparte openbare proefpagina. De echte galerij en inzendfunctie blijven ongewijzigd.</p><section class="panel"><h2>1. Beoordeel het eindwerk</h2><p id="status" role="status">Wordt gecontroleerd...</p><div id="preview" hidden><h3 id="title"></h3><img id="image" alt="Fictief proefkunstwerk" width="480" height="320"><p id="date"></p><label><input id="approved" type="checkbox"> Ik heb het proefwerk beoordeeld en geef akkoord voor openbare proefpublicatie.</label></div></section><section class="panel"><h2>2. Publicatie</h2><button id="publish" disabled>Publiceer proefkunstwerk</button><button id="withdraw" disabled>Trek proefpublicatie in</button><button id="refresh">Vernieuwen</button><p id="msg" role="status"></p><p><a href="/galerij-proef" target="_blank" rel="noopener noreferrer">Open openbare proefgalerij</a></p></section><a href="/beheer">Terug naar het beheerdersatelier</a></main><footer>Herinneringen verdwijnen. De magie blijft.</footer><script nonce="${nonce}">
const $=id=>document.getElementById(id),base='/beheer/api/publicatieproef';let busy=false,known=false,draft=false,published=false;
function controls(){$('approved').disabled=busy||!known||!draft||published;$('publish').disabled=busy||!known||!draft||published||!$('approved').checked;$('withdraw').disabled=busy||!known||!published;$('refresh').disabled=busy;}
async function call(path,method='GET'){const r=await fetch(base+path,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Atelier-Request':'1','Accept':'application/json'}});const v=await r.json();if(!r.ok)throw Error('Verzoek niet bevestigd');return v;}
function clear(){$('preview').hidden=true;$('image').removeAttribute('src');$('approved').checked=false;}
async function refresh(){known=false;clear();const v=await call('');if(v.acceptingSubmissions!==false)throw Error('Onverwachte status');draft=!!v.draft;published=!!v.published;const work=v.published||v.draft;if(work){$('title').textContent=work.title+' – proefronde 00';$('image').src='data:image/svg+xml;base64,'+btoa(work.svg);$('date').textContent=published?'Gepubliceerd: '+new Date(work.publishedAt).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam'}):'Publicatiedatum volgt na akkoord.';$('preview').hidden=false;}$('status').textContent='Proefbron: '+(v.sourceAbsent?'afwezig':'aanwezig')+' · Eindwerk: '+(draft?'beschikbaar':'niet beschikbaar')+' · Openbare proefpublicatie: '+(published?'aanwezig':'niet aanwezig');known=true;controls();}
async function run(fn){if(busy)return;busy=true;controls();$('msg').textContent='';try{await fn();}catch(e){known=false;clear();$('status').textContent='Niet bevestigd';$('msg').textContent=e.message+'. Vernieuw eerst.';}finally{busy=false;controls();}}
$('approved').onchange=controls;$('refresh').onclick=()=>run(refresh);$('publish').onclick=()=>{if(!$('approved').checked)return;if(confirm('Maak uitsluitend dit fictieve proefkunstwerk openbaar?'))run(async()=>{if((await call('/publiceer','POST')).published!==true)throw Error('Niet bevestigd');await refresh();$('msg').textContent='Proefpublicatie opgeslagen en teruggelezen.';});};$('withdraw').onclick=()=>{if(confirm('Trek de openbare proefpublicatie in? Het opgeslagen eindwerk blijft behouden.'))run(async()=>{if((await call('/intrekken','POST')).withdrawn!==true)throw Error('Niet bevestigd');await refresh();$('msg').textContent='Proefpublicatie ingetrokken.';});};window.addEventListener('pagehide',clear);window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});run(refresh);
</script></body></html>`;
 return new Response(html,{headers:pub17Headers(nonce)});
}
async function pub17Gallery(bucket){
 try{
 const nonce=crypto.randomUUID().replaceAll("-",""),v=await pub17Read(bucket);
 const image=v?'data:image/svg+xml;base64,'+btoa(v.svg):"";
 const date=v?new Intl.DateTimeFormat("nl-NL",{dateStyle:"long",timeZone:"Europe/Amsterdam"}).format(new Date(v.publishedAt)):"";
 const content=v?`<article class="panel"><p>Proefronde 00 · ${date}</p><h2>${v.title}</h2><img src="${image}" alt="Fictief testkunstwerk" width="480" height="320"></article>`:"<p>Er is nog geen proefkunstwerk gepubliceerd.</p>";
 const html=`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Openbare proefgalerij</title><style nonce="${nonce}">${PUB17_STYLE}</style></head><body><header>75 jaar verwondering</header><main><h1>Openbare proefgalerij</h1><p>Uitsluitend een fictieve technische publicatieproef, buiten de 75 echte kunstwerken. Geen originele inzendingen.</p>${content}<p><a href="https://75jaarverwondering.nl/">Naar 75 jaar verwondering</a></p></main><footer>Herinneringen verdwijnen. De magie blijft.</footer></body></html>`;
 return new Response(html,{headers:pub17Headers(nonce)});
 }catch{return json({error:"Proefgalerij niet beschikbaar"},503);}
}


const CAL18_ROUNDS=[
  {
    "number": 1,
    "title": "Waar het allemaal begon",
    "opens_at": "2026-12-11T00:00:00+01:00",
    "closes_at": "2026-12-26T12:00:00+01:00",
    "reveals_at": "2026-12-26T19:52:00+01:00"
  },
  {
    "number": 2,
    "title": "Aan de hand van opa en oma",
    "opens_at": "2026-12-27T00:00:00+01:00",
    "closes_at": "2026-12-31T12:00:00+01:00",
    "reveals_at": "2026-12-31T19:52:00+01:00"
  },
  {
    "number": 3,
    "title": "Mijn eerste bezoek",
    "opens_at": "2027-01-01T00:00:00+01:00",
    "closes_at": "2027-01-05T12:00:00+01:00",
    "reveals_at": "2027-01-05T19:52:00+01:00"
  },
  {
    "number": 4,
    "title": "Een schoolreisje om nooit te vergeten",
    "opens_at": "2027-01-06T00:00:00+01:00",
    "closes_at": "2027-01-10T12:00:00+01:00",
    "reveals_at": "2027-01-10T19:52:00+01:00"
  },
  {
    "number": 5,
    "title": "De magie van het Sprookjesbos",
    "opens_at": "2027-01-11T00:00:00+01:00",
    "closes_at": "2027-01-15T12:00:00+01:00",
    "reveals_at": "2027-01-15T19:52:00+01:00"
  },
  {
    "number": 6,
    "title": "Verliefd tijdens een dagje uit",
    "opens_at": "2027-01-16T00:00:00+01:00",
    "closes_at": "2027-01-20T12:00:00+01:00",
    "reveals_at": "2027-01-20T19:52:00+01:00"
  },
  {
    "number": 7,
    "title": "Een wereld zonder mobiele telefoons",
    "opens_at": "2027-01-21T00:00:00+01:00",
    "closes_at": "2027-01-25T12:00:00+01:00",
    "reveals_at": "2027-01-25T19:52:00+01:00"
  },
  {
    "number": 8,
    "title": "Verdwenen attracties",
    "opens_at": "2027-01-26T00:00:00+01:00",
    "closes_at": "2027-01-30T12:00:00+01:00",
    "reveals_at": "2027-01-30T19:52:00+01:00"
  },
  {
    "number": 9,
    "title": "Winter vol wonderen",
    "opens_at": "2027-01-31T00:00:00+01:00",
    "closes_at": "2027-02-04T12:00:00+01:00",
    "reveals_at": "2027-02-04T19:52:00+01:00"
  },
  {
    "number": 10,
    "title": "De mensen achter de magie",
    "opens_at": "2027-02-05T00:00:00+01:00",
    "closes_at": "2027-02-09T12:00:00+01:00",
    "reveals_at": "2027-02-09T19:52:00+01:00"
  },
  {
    "number": 11,
    "title": "Door kinderogen",
    "opens_at": "2027-02-10T00:00:00+01:00",
    "closes_at": "2027-02-14T12:00:00+01:00",
    "reveals_at": "2027-02-14T19:52:00+01:00"
  },
  {
    "number": 12,
    "title": "Een dag met het hele gezin",
    "opens_at": "2027-02-15T00:00:00+01:00",
    "closes_at": "2027-02-19T12:00:00+01:00",
    "reveals_at": "2027-02-19T19:52:00+01:00"
  },
  {
    "number": 13,
    "title": "De weg naar het park",
    "opens_at": "2027-02-20T00:00:00+01:00",
    "closes_at": "2027-02-24T12:00:00+01:00",
    "reveals_at": "2027-02-24T19:52:00+01:00"
  },
  {
    "number": 14,
    "title": "Kaartjes en toegangspoorten",
    "opens_at": "2027-02-25T00:00:00+01:00",
    "closes_at": "2027-03-01T12:00:00+01:00",
    "reveals_at": "2027-03-01T19:52:00+01:00"
  },
  {
    "number": 15,
    "title": "De eerste sprookjes",
    "opens_at": "2027-03-02T00:00:00+01:00",
    "closes_at": "2027-03-06T12:00:00+01:00",
    "reveals_at": "2027-03-06T19:52:00+01:00"
  },
  {
    "number": 16,
    "title": "Verhalen bij het water",
    "opens_at": "2027-03-07T00:00:00+01:00",
    "closes_at": "2027-03-11T12:00:00+01:00",
    "reveals_at": "2027-03-11T19:52:00+01:00"
  },
  {
    "number": 17,
    "title": "De mooiste bloemen",
    "opens_at": "2027-03-12T00:00:00+01:00",
    "closes_at": "2027-03-16T12:00:00+01:00",
    "reveals_at": "2027-03-16T19:52:00+01:00"
  },
  {
    "number": 18,
    "title": "Een regenachtige dag",
    "opens_at": "2027-03-17T00:00:00+01:00",
    "closes_at": "2027-03-21T12:00:00+01:00",
    "reveals_at": "2027-03-21T19:52:00+01:00"
  },
  {
    "number": 19,
    "title": "Een onverwachte ontmoeting",
    "opens_at": "2027-03-22T00:00:00+01:00",
    "closes_at": "2027-03-26T12:00:00+01:00",
    "reveals_at": "2027-03-26T19:52:00+01:00"
  },
  {
    "number": 20,
    "title": "Picknicken in het groen",
    "opens_at": "2027-03-27T00:00:00+01:00",
    "closes_at": "2027-03-31T12:00:00+02:00",
    "reveals_at": "2027-03-31T19:52:00+02:00"
  },
  {
    "number": 21,
    "title": "Van spanning naar plezier",
    "opens_at": "2027-04-01T00:00:00+02:00",
    "closes_at": "2027-04-05T12:00:00+02:00",
    "reveals_at": "2027-04-05T19:52:00+02:00"
  },
  {
    "number": 22,
    "title": "Souvenirs met een verhaal",
    "opens_at": "2027-04-06T00:00:00+02:00",
    "closes_at": "2027-04-10T12:00:00+02:00",
    "reveals_at": "2027-04-10T19:52:00+02:00"
  },
  {
    "number": 23,
    "title": "Een dag met vrienden",
    "opens_at": "2027-04-11T00:00:00+02:00",
    "closes_at": "2027-04-15T12:00:00+02:00",
    "reveals_at": "2027-04-15T19:52:00+02:00"
  },
  {
    "number": 24,
    "title": "Muziek die je nooit vergeet",
    "opens_at": "2027-04-16T00:00:00+02:00",
    "closes_at": "2027-04-20T12:00:00+02:00",
    "reveals_at": "2027-04-20T19:52:00+02:00"
  },
  {
    "number": 25,
    "title": "De geur van vroeger",
    "opens_at": "2027-04-21T00:00:00+02:00",
    "closes_at": "2027-04-25T12:00:00+02:00",
    "reveals_at": "2027-04-25T19:52:00+02:00"
  },
  {
    "number": 26,
    "title": "Wachten in de rij",
    "opens_at": "2027-04-26T00:00:00+02:00",
    "closes_at": "2027-04-30T12:00:00+02:00",
    "reveals_at": "2027-04-30T19:52:00+02:00"
  },
  {
    "number": 27,
    "title": "Bijzondere verjaardagen",
    "opens_at": "2027-05-01T00:00:00+02:00",
    "closes_at": "2027-05-05T12:00:00+02:00",
    "reveals_at": "2027-05-05T19:52:00+02:00"
  },
  {
    "number": 28,
    "title": "Van generatie op generatie",
    "opens_at": "2027-05-06T00:00:00+02:00",
    "closes_at": "2027-05-10T12:00:00+02:00",
    "reveals_at": "2027-05-10T19:52:00+02:00"
  },
  {
    "number": 29,
    "title": "Verhalen uit familiealbums",
    "opens_at": "2027-05-11T00:00:00+02:00",
    "closes_at": "2027-05-15T12:00:00+02:00",
    "reveals_at": "2027-05-15T19:52:00+02:00"
  },
  {
    "number": 30,
    "title": "Een dag vol kleine wonderen",
    "opens_at": "2027-05-16T00:00:00+02:00",
    "closes_at": "2027-05-20T12:00:00+02:00",
    "reveals_at": "2027-05-20T19:52:00+02:00"
  },
  {
    "number": 31,
    "title": "Op weg naar het jubileum",
    "opens_at": "2027-05-21T00:00:00+02:00",
    "closes_at": "2027-05-25T12:00:00+02:00",
    "reveals_at": "2027-05-25T19:52:00+02:00"
  },
  {
    "number": 32,
    "title": "75 jaar verwondering",
    "opens_at": "2027-05-26T00:00:00+02:00",
    "closes_at": "2027-05-30T12:00:00+02:00",
    "reveals_at": "2027-05-30T19:52:00+02:00"
  },
  {
    "number": 33,
    "title": "De ochtend in het park",
    "opens_at": "2027-05-31T00:00:00+02:00",
    "closes_at": "2027-06-04T12:00:00+02:00",
    "reveals_at": "2027-06-04T19:52:00+02:00"
  },
  {
    "number": 34,
    "title": "Een sprookjesachtige avond",
    "opens_at": "2027-06-05T00:00:00+02:00",
    "closes_at": "2027-06-09T12:00:00+02:00",
    "reveals_at": "2027-06-09T19:52:00+02:00"
  },
  {
    "number": 35,
    "title": "Zomerse herinneringen",
    "opens_at": "2027-06-10T00:00:00+02:00",
    "closes_at": "2027-06-14T12:00:00+02:00",
    "reveals_at": "2027-06-14T19:52:00+02:00"
  },
  {
    "number": 36,
    "title": "De eerste achtbaanrit",
    "opens_at": "2027-06-15T00:00:00+02:00",
    "closes_at": "2027-06-19T12:00:00+02:00",
    "reveals_at": "2027-06-19T19:52:00+02:00"
  },
  {
    "number": 37,
    "title": "Moed verzamelen",
    "opens_at": "2027-06-20T00:00:00+02:00",
    "closes_at": "2027-06-24T12:00:00+02:00",
    "reveals_at": "2027-06-24T19:52:00+02:00"
  },
  {
    "number": 38,
    "title": "Een wereld in miniatuur",
    "opens_at": "2027-06-25T00:00:00+02:00",
    "closes_at": "2027-06-29T12:00:00+02:00",
    "reveals_at": "2027-06-29T19:52:00+02:00"
  },
  {
    "number": 39,
    "title": "De mooiste details",
    "opens_at": "2027-06-30T00:00:00+02:00",
    "closes_at": "2027-07-04T12:00:00+02:00",
    "reveals_at": "2027-07-04T19:52:00+02:00"
  },
  {
    "number": 40,
    "title": "Een dag vol gelach",
    "opens_at": "2027-07-05T00:00:00+02:00",
    "closes_at": "2027-07-09T12:00:00+02:00",
    "reveals_at": "2027-07-09T19:52:00+02:00"
  },
  {
    "number": 41,
    "title": "Samen op avontuur",
    "opens_at": "2027-07-10T00:00:00+02:00",
    "closes_at": "2027-07-14T12:00:00+02:00",
    "reveals_at": "2027-07-14T19:52:00+02:00"
  },
  {
    "number": 42,
    "title": "De magie van het donker",
    "opens_at": "2027-07-15T00:00:00+02:00",
    "closes_at": "2027-07-19T12:00:00+02:00",
    "reveals_at": "2027-07-19T19:52:00+02:00"
  },
  {
    "number": 43,
    "title": "Een bijzonder cadeau",
    "opens_at": "2027-07-20T00:00:00+02:00",
    "closes_at": "2027-07-24T12:00:00+02:00",
    "reveals_at": "2027-07-24T19:52:00+02:00"
  },
  {
    "number": 44,
    "title": "Een ontmoeting met een sprookje",
    "opens_at": "2027-07-25T00:00:00+02:00",
    "closes_at": "2027-07-29T12:00:00+02:00",
    "reveals_at": "2027-07-29T19:52:00+02:00"
  },
  {
    "number": 45,
    "title": "De rust tussen de bomen",
    "opens_at": "2027-07-30T00:00:00+02:00",
    "closes_at": "2027-08-03T12:00:00+02:00",
    "reveals_at": "2027-08-03T19:52:00+02:00"
  },
  {
    "number": 46,
    "title": "Een dag zonder haast",
    "opens_at": "2027-08-04T00:00:00+02:00",
    "closes_at": "2027-08-08T12:00:00+02:00",
    "reveals_at": "2027-08-08T19:52:00+02:00"
  },
  {
    "number": 47,
    "title": "De kleinste bezoekers",
    "opens_at": "2027-08-09T00:00:00+02:00",
    "closes_at": "2027-08-13T12:00:00+02:00",
    "reveals_at": "2027-08-13T19:52:00+02:00"
  },
  {
    "number": 48,
    "title": "Een nieuw familieverhaal",
    "opens_at": "2027-08-14T00:00:00+02:00",
    "closes_at": "2027-08-18T12:00:00+02:00",
    "reveals_at": "2027-08-18T19:52:00+02:00"
  },
  {
    "number": 49,
    "title": "Van ver gekomen",
    "opens_at": "2027-08-19T00:00:00+02:00",
    "closes_at": "2027-08-23T12:00:00+02:00",
    "reveals_at": "2027-08-23T19:52:00+02:00"
  },
  {
    "number": 50,
    "title": "De beste vrienden",
    "opens_at": "2027-08-24T00:00:00+02:00",
    "closes_at": "2027-08-28T12:00:00+02:00",
    "reveals_at": "2027-08-28T19:52:00+02:00"
  },
  {
    "number": 51,
    "title": "Een herinnering aan iemand",
    "opens_at": "2027-08-29T00:00:00+02:00",
    "closes_at": "2027-09-02T12:00:00+02:00",
    "reveals_at": "2027-09-02T19:52:00+02:00"
  },
  {
    "number": 52,
    "title": "Een verborgen hoekje",
    "opens_at": "2027-09-03T00:00:00+02:00",
    "closes_at": "2027-09-07T12:00:00+02:00",
    "reveals_at": "2027-09-07T19:52:00+02:00"
  },
  {
    "number": 53,
    "title": "Het park door de seizoenen",
    "opens_at": "2027-09-08T00:00:00+02:00",
    "closes_at": "2027-09-12T12:00:00+02:00",
    "reveals_at": "2027-09-12T19:52:00+02:00"
  },
  {
    "number": 54,
    "title": "De mooiste kleuren",
    "opens_at": "2027-09-13T00:00:00+02:00",
    "closes_at": "2027-09-17T12:00:00+02:00",
    "reveals_at": "2027-09-17T19:52:00+02:00"
  },
  {
    "number": 55,
    "title": "De wereld achter de schermen",
    "opens_at": "2027-09-18T00:00:00+02:00",
    "closes_at": "2027-09-22T12:00:00+02:00",
    "reveals_at": "2027-09-22T19:52:00+02:00"
  },
  {
    "number": 56,
    "title": "Een droom die uitkwam",
    "opens_at": "2027-09-23T00:00:00+02:00",
    "closes_at": "2027-09-27T12:00:00+02:00",
    "reveals_at": "2027-09-27T19:52:00+02:00"
  },
  {
    "number": 57,
    "title": "Onder de sterren",
    "opens_at": "2027-09-28T00:00:00+02:00",
    "closes_at": "2027-10-02T12:00:00+02:00",
    "reveals_at": "2027-10-02T19:52:00+02:00"
  },
  {
    "number": 58,
    "title": "Een dag vol verrassingen",
    "opens_at": "2027-10-03T00:00:00+02:00",
    "closes_at": "2027-10-07T12:00:00+02:00",
    "reveals_at": "2027-10-07T19:52:00+02:00"
  },
  {
    "number": 59,
    "title": "De kracht van fantasie",
    "opens_at": "2027-10-08T00:00:00+02:00",
    "closes_at": "2027-10-12T12:00:00+02:00",
    "reveals_at": "2027-10-12T19:52:00+02:00"
  },
  {
    "number": 60,
    "title": "Van vroeger naar vandaag",
    "opens_at": "2027-10-13T00:00:00+02:00",
    "closes_at": "2027-10-17T12:00:00+02:00",
    "reveals_at": "2027-10-17T19:52:00+02:00"
  },
  {
    "number": 61,
    "title": "Een dierbare traditie",
    "opens_at": "2027-10-18T00:00:00+02:00",
    "closes_at": "2027-10-22T12:00:00+02:00",
    "reveals_at": "2027-10-22T19:52:00+02:00"
  },
  {
    "number": 62,
    "title": "Herfst in het park",
    "opens_at": "2027-10-23T00:00:00+02:00",
    "closes_at": "2027-10-27T12:00:00+02:00",
    "reveals_at": "2027-10-27T19:52:00+02:00"
  },
  {
    "number": 63,
    "title": "Een onverwacht geluksmoment",
    "opens_at": "2027-10-28T00:00:00+02:00",
    "closes_at": "2027-11-01T12:00:00+01:00",
    "reveals_at": "2027-11-01T19:52:00+01:00"
  },
  {
    "number": 64,
    "title": "Een verhaal van thuis",
    "opens_at": "2027-11-02T00:00:00+01:00",
    "closes_at": "2027-11-06T12:00:00+01:00",
    "reveals_at": "2027-11-06T19:52:00+01:00"
  },
  {
    "number": 65,
    "title": "Samen herinneringen maken",
    "opens_at": "2027-11-07T00:00:00+01:00",
    "closes_at": "2027-11-11T12:00:00+01:00",
    "reveals_at": "2027-11-11T19:52:00+01:00"
  },
  {
    "number": 66,
    "title": "Een plek om terug te komen",
    "opens_at": "2027-11-12T00:00:00+01:00",
    "closes_at": "2027-11-16T12:00:00+01:00",
    "reveals_at": "2027-11-16T19:52:00+01:00"
  },
  {
    "number": 67,
    "title": "Een winterwandeling",
    "opens_at": "2027-11-17T00:00:00+01:00",
    "closes_at": "2027-11-21T12:00:00+01:00",
    "reveals_at": "2027-11-21T19:52:00+01:00"
  },
  {
    "number": 68,
    "title": "De warmte van samenzijn",
    "opens_at": "2027-11-22T00:00:00+01:00",
    "closes_at": "2027-11-26T12:00:00+01:00",
    "reveals_at": "2027-11-26T19:52:00+01:00"
  },
  {
    "number": 69,
    "title": "Lichtjes in de duisternis",
    "opens_at": "2027-11-27T00:00:00+01:00",
    "closes_at": "2027-12-01T12:00:00+01:00",
    "reveals_at": "2027-12-01T19:52:00+01:00"
  },
  {
    "number": 70,
    "title": "Een wens voor de toekomst",
    "opens_at": "2027-12-02T00:00:00+01:00",
    "closes_at": "2027-12-06T12:00:00+01:00",
    "reveals_at": "2027-12-06T19:52:00+01:00"
  },
  {
    "number": 71,
    "title": "Een laatste bezoek dit jaar",
    "opens_at": "2027-12-07T00:00:00+01:00",
    "closes_at": "2027-12-11T12:00:00+01:00",
    "reveals_at": "2027-12-11T19:52:00+01:00"
  },
  {
    "number": 72,
    "title": "Een feest van herinneringen",
    "opens_at": "2027-12-12T00:00:00+01:00",
    "closes_at": "2027-12-16T12:00:00+01:00",
    "reveals_at": "2027-12-16T19:52:00+01:00"
  },
  {
    "number": 73,
    "title": "Een eerbetoon aan de bezoekers",
    "opens_at": "2027-12-17T00:00:00+01:00",
    "closes_at": "2027-12-21T12:00:00+01:00",
    "reveals_at": "2027-12-21T19:52:00+01:00"
  },
  {
    "number": 74,
    "title": "Wat we willen doorgeven",
    "opens_at": "2027-12-22T00:00:00+01:00",
    "closes_at": "2027-12-26T12:00:00+01:00",
    "reveals_at": "2027-12-26T19:52:00+01:00"
  },
  {
    "number": 75,
    "title": "Het verhaal gaat verder",
    "opens_at": "2027-12-27T00:00:00+01:00",
    "closes_at": "2027-12-31T12:00:00+01:00",
    "reveals_at": "2027-12-31T19:52:00+01:00"
  }
];
function cal18State(now){
 const t=Number(now);
 if(!Number.isFinite(t))throw Error("Ongeldige klok");
 const index=CAL18_ROUNDS.findIndex((r,i)=>t<(i+1<CAL18_ROUNDS.length?Date.parse(CAL18_ROUNDS[i+1].opens_at):Date.parse("2028-01-01T00:00:00+01:00")));
 if(index<0)return {phase:"afgerond",round:null,nextAt:null,acceptingSubmissions:false};
 const round=CAL18_ROUNDS[index],open=Date.parse(round.opens_at),close=Date.parse(round.closes_at),reveal=Date.parse(round.reveals_at);
 const phase=t<open?"gepland":t<close?"gepland-inzendvenster":t<reveal?"gepland-atelier":"gepland-onthuld";
 const nextAt=t<open?round.opens_at:t<close?round.closes_at:t<reveal?round.reveals_at:CAL18_ROUNDS[index+1]?.opens_at||"2028-01-01T00:00:00+01:00";
 return {phase,round,nextAt,acceptingSubmissions:false};
}
function cal18Status(request){
 const origin=request.headers.get("Origin");
 if(origin&&!["https://75jaarverwondering.nl","https://www.75jaarverwondering.nl"].includes(origin))return json({error:"Ongeldige herkomst"},403);
 const now=Date.now(),r=json({version:"0.18",serverTime:new Date(now).toISOString(),...cal18State(now)});
 const headers=new Headers(r.headers);headers.set("Vary","Origin");if(origin)headers.set("Access-Control-Allow-Origin",origin);
 return new Response(r.body,{status:r.status,headers});
}
function cal18Page(){
 const nonce=crypto.randomUUID().replaceAll("-","");
 const data=JSON.stringify(CAL18_ROUNDS).replaceAll("<","\\u003c");
 const html=`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kalenderproef</title><style nonce="${nonce}">${PUB17_STYLE} table{width:100%;border-collapse:collapse;font-size:.88rem}td,th{text-align:left;padding:.5rem;border-bottom:1px solid #cbb994;vertical-align:top}input{font:inherit;max-width:100%}.scroll{overflow:auto}</style></head><body><header>75 jaar verwondering</header><main><h1>Kalenderproef – 75 schilderrondes</h1><p>Alleen lezen. Deze kalender bepaalt uitsluitend geplande fasen; er worden geen echte inzendingen geopend, gewist of gepubliceerd. De bestaande automatische fictieve verwijderproef blijft ongewijzigd.</p><section class="panel"><h2>Actuele serverstatus</h2><p id="actual">Wordt geladen...</p><p id="countdown"></p><button id="refresh">Vernieuwen</button></section><section class="panel"><h2>Simuleer een tijdstip</h2><p>De simulatie verandert geen instellingen of gegevens.</p><label for="round">Ronde</label> <select id="round"></select><p><button id="before">Vóór opening</button><button id="open">Bij opening</button><button id="close">Bij sluiting</button><button id="reveal">Bij onthulling</button></p><p id="sim"></p></section><section class="panel"><h2>Volledige kalender</h2><div class="scroll"><table><thead><tr><th>Ronde</th><th>Thema</th><th>Opening</th><th>Sluiting</th><th>Onthulling</th></tr></thead><tbody id="rows"></tbody></table></div></section><a href="/beheer">Terug naar het beheerdersatelier</a></main><footer>Herinneringen verdwijnen. De magie blijft.</footer><script nonce="${nonce}">
const rounds=${data};
const $=id=>document.getElementById(id);
const fmt=new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'short',timeStyle:'short'});
const date=x=>fmt.format(new Date(x));
const labels={'gepland':'Nog niet gestart','gepland-inzendvenster':'Gepland inzendvenster','gepland-atelier':'Geplande verwerking','gepland-onthuld':'Gepland onthullingsmoment voorbij','afgerond':'Kalender afgelopen'};
let next=null,baseTime=null,baseTick=0;
function tick(){if(next===null||baseTime===null)return;const ms=Math.max(0,next-(baseTime+performance.now()-baseTick)),sec=Math.ceil(ms/1000);$('countdown').textContent='Tot volgend gepland moment: '+Math.floor(sec/86400)+' dagen, '+Math.floor(sec%86400/3600)+' uur, '+Math.floor(sec%3600/60)+' min, '+sec%60+' sec';if(ms===0){next=null;refresh();}}
async function refresh(){next=null;$('countdown').textContent='';try{const r=await fetch('/kalender-status',{cache:'no-store'});if(!r.ok)throw Error();const v=await r.json();if(v.acceptingSubmissions!==false)throw Error();$('actual').textContent=(v.round?'Ronde '+v.round.number+' – '+v.round.title+' · ':'')+labels[v.phase]+' · Echte inzendingen gesloten';baseTime=Date.parse(v.serverTime);baseTick=performance.now();next=v.nextAt?Date.parse(v.nextAt):null;tick();}catch{$('actual').textContent='Serverstatus niet bevestigd';}}
function simulate(event){const r=rounds[Number($('round').value)-1],t=Date.parse(r[event==='before'?'opens_at':event==='open'?'opens_at':event==='close'?'closes_at':'reveals_at'])-(event==='before'?1000:0);const idx=rounds.findIndex((x,i)=>t<Date.parse(rounds[i+1]?.opens_at||'2028-01-01T00:00:00+01:00'));const x=rounds[idx];const phase=!x?'afgerond':t<Date.parse(x.opens_at)?'gepland':t<Date.parse(x.closes_at)?'gepland-inzendvenster':t<Date.parse(x.reveals_at)?'gepland-atelier':'gepland-onthuld';$('sim').textContent=date(t)+' · '+(x?'Ronde '+x.number+' · ':'')+labels[phase]+' · Simulatie; echte inzendingen gesloten';}
for(const r of rounds){const opt=document.createElement('option');opt.value=r.number;opt.textContent=r.number+' – '+r.title;$('round').append(opt);const tr=document.createElement('tr');for(const v of [r.number,r.title,date(r.opens_at),date(r.closes_at),date(r.reveals_at)]){const td=document.createElement('td');td.textContent=v;tr.append(td);}$('rows').append(tr);}
for(const x of ['before','open','close','reveal'])$(x).onclick=()=>simulate(x);$('refresh').onclick=refresh;setInterval(tick,1000);refresh();
</script></body></html>`;
 return new Response(html,{headers:pub17Headers(nonce)});
}


const C19_KEY="proef/v19/cyclus.json",C19_MIN=60000,C19_SPAN=8*C19_MIN;
const C19_IDS=["A","B","C"];
const c19Image=ids=>JSON.parse(art16Final(ids)).svg;
function c19New(start){return {startedAt:start,rounds:[1,2].map(()=>({sources:[],draft:null,approved:false,verifiedAt:null,publication:null}))};}
function c19Times(start,n){const open=start+(n-1)*C19_SPAN;return {open,close:open+3*C19_MIN,reveal:open+7*C19_MIN};}
function c19Phase(state,n,now){const t=c19Times(state.startedAt,n);return now<t.open?"gepland":now<t.close?"open":now<t.reveal?"atelier":state.rounds[n-1].verifiedAt===null?"afhandeling":"afgerond";}
function c19Fixture(id){return {...ROUND14_ITEMS[C19_IDS.indexOf(id)],id};}
function c19Valid(v){
 if(!v||!Number.isSafeInteger(v.startedAt)||v.startedAt<=0||!Array.isArray(v.rounds)||v.rounds.length!==2||Object.keys(v).sort().join(",")!=="rounds,startedAt")return false;
 return v.rounds.every((r,i)=>{
 if(!r||Object.keys(r).sort().join(",")!=="approved,draft,publication,sources,verifiedAt"||!Array.isArray(r.sources)||r.sources.length>3||typeof r.approved!=="boolean")return false;
 const ids=r.sources.map(x=>x?.id);
 if(new Set(ids).size!==ids.length||r.sources.some(x=>!C19_IDS.includes(x?.id)||JSON.stringify(x)!==JSON.stringify(c19Fixture(x.id))))return false;
 if(r.draft!==null&&(!r.draft||Object.keys(r.draft).sort().join(",")!=="svg,title"||r.draft.title!=="Een wereld van verwondering – cyclusproef "+(i+1)||!ART16_CHOICES.some(x=>c19Image(x)===r.draft.svg)))return false;
 if(r.approved&&!r.draft)return false;
 if(r.verifiedAt===null)return r.publication===null;
 if(!Number.isSafeInteger(r.verifiedAt)||r.verifiedAt<c19Times(v.startedAt,i+1).reveal||r.sources.length||r.approved||r.draft!==null)return false;
 return r.publication===null||!!(r.publication&&Object.keys(r.publication).sort().join(",")==="publishedAt,svg,title"&&r.publication.title==="Een wereld van verwondering – cyclusproef "+(i+1)&&r.publication.publishedAt===r.verifiedAt&&ART16_CHOICES.some(x=>c19Image(x)===r.publication.svg));
 });
}
async function c19Read(bucket){
 const obj=await bucket.get(C19_KEY);if(!obj)return null;
 if(obj.size>32000)throw Error("Onverwachte proefstatus");
 const state=JSON.parse(await obj.text());if(!c19Valid(state)||!obj.etag)throw Error("Onverwachte proefstatus");
 return {state,etag:obj.etag};
}
async function c19Save(bucket,state,previous){
 if(!c19Valid(state))throw Error("Ongeldige proefstatus");
 const raw=JSON.stringify(state);
 const saved=await bucket.put(C19_KEY,raw,{onlyIf:previous?{etagMatches:previous.etag}:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
 return !!saved;
}
async function c19Change(bucket,fn){
 for(let attempt=0;attempt<5;attempt++){
 const old=await c19Read(bucket);
 const result=fn(old?.state||null,Date.now());
 if(!result.state)return result;
 if(await c19Save(bucket,result.state,old))return result;
 }
 return {status:409,error:"Gelijktijdige wijziging; probeer opnieuw"};
}
function c19Reject(error,status=409){return {error,status};}
function c19Mutation(state,now,action,n,ids){
 if(action==="start")return state?c19Reject("Proef al gestart"):{state:c19New(now+ C19_MIN),status:201};
 if(!state||![1,2].includes(n))return c19Reject("Proef niet gestart");
 const phase=c19Phase(state,n,now),r=state.rounds[n-1];
 if(action==="submit"){
 if(phase!=="open")return c19Reject("Proefronde gesloten");
 if(!C19_IDS.includes(ids))return c19Reject("Ongeldige proefkeuze",400);
 if(r.sources.some(x=>x.id===ids))return c19Reject("Proefinzending bestaat al");
 r.sources.push(c19Fixture(ids));return {state,status:201};
 }
 if(phase!=="atelier")return c19Reject("Buiten atelierperiode");
 if(action==="draft"){
 if(r.approved||!ART16_CHOICES.includes(ids)||![...ids].every(x=>r.sources.some(y=>y.id===x)))return c19Reject("Geen geldige ontvangen selectie");
 r.draft={title:"Een wereld van verwondering – cyclusproef "+n,svg:c19Image(ids)};return {state,status:201};
 }
 if(action==="approve"){
 if(!r.draft||r.approved)return c19Reject("Geen te beoordelen eindwerk");
 r.approved=true;return {state,status:200};
 }
 return c19Reject("Niet gevonden",404);
}
function c19Finish(state,now){
 if(!state)return {status:200};
 let changed=false;
 for(let n=1;n<=2;n++){
 const r=state.rounds[n-1];
 if(r.verifiedAt!==null||now<c19Times(state.startedAt,n).reveal)continue;
 r.publication=r.approved&&r.draft?{...r.draft,publishedAt:now}:null;
 r.sources=[];r.draft=null;r.approved=false;r.verifiedAt=now;changed=true;
 }
 return changed?{state,status:200}:{status:200};
}
async function c19Cron(bucket){
 const result=await c19Change(bucket,c19Finish);
 if(result.error)throw Error("Cyclusproef niet bevestigd");
 const current=await c19Read(bucket);
 if(current&&current.state.rounds.some(r=>r.verifiedAt!==null&&r.sources.length))throw Error("Bronafwezigheid niet bevestigd");
}
async function c19Submit(bucket,n,id){
 const result=await c19Change(bucket,(state,now)=>c19Mutation(state,now,"submit",n,id));
 return result.error?{error:result.error,status:result.status}:{status:201};
}
async function c19Api(bucket,path,method){
 try{
 const base="/beheer/api/cyclusproef";
 if(path===base&&method==="GET"){
 const old=await c19Read(bucket),now=Date.now();
 return json({serverTime:now,startedAt:old?.state.startedAt||null,rounds:old?old.state.rounds.map((r,i)=>({...r,number:i+1,phase:c19Phase(old.state,i+1,now),times:c19Times(old.state.startedAt,i+1)})):[],acceptingSubmissions:false});
 }
 if(method!=="POST")return json({error:"Methode niet toegestaan"},405);
 const match=/^\/beheer\/api\/cyclusproef\/(draft|approve)\/([12])(?:\/(A|B|C|AB|AC|BC|ABC))?$/.exec(path);
 if(path!==base+"/start"&&!match)return json({error:"Niet gevonden"},404);
 const result=await c19Change(bucket,(state,now)=>c19Mutation(state,now,match?match[1]:"start",match?Number(match[2]):null,match?.[3]));
 return result.error?json({error:result.error},result.status):json({ok:true},result.status);
 }catch{return json({error:"Cyclusproef niet beschikbaar"},503);}
}
function c19Page(){
 const nonce=crypto.randomUUID().replaceAll("-","");
 const html=`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Volledige cyclusproef</title><style nonce="${nonce}">${PUB17_STYLE}</style></head><body><header>75 jaar verwondering</header><main><h1>Volledige cyclusproef</h1><p>Eenmalige proef met twee rondes. Start één minuut na jouw akkoord. Per ronde drie minuten inzenden en vier minuten atelier. Daarna publiceert uitsluitend de geplande taak een goedgekeurd proefbeeld en verwijdert zij alle fictieve bronnen, ook zonder goedkeuring. Een minuut later opent ronde 2. Geen echte inzendingen of AI-generatie.</p><section class="panel"><p id="status">Wordt geladen...</p><button id="start" disabled>Start cyclusproef</button><button id="refresh">Vernieuwen</button><p><a href="https://75jaarverwondering.nl/inzenden-cyclusproef.html" target="_blank" rel="noopener noreferrer">Open beveiligd proefinzendformulier</a></p><p><a href="/galerij-cyclusproef" target="_blank" rel="noopener noreferrer">Open openbare cyclusproefgalerij</a></p><p id="msg" role="status"></p></section><div id="rounds"></div><a href="/beheer">Terug naar het beheerdersatelier</a></main><footer>Herinneringen verdwijnen. De magie blijft.</footer><script nonce="${nonce}">
const $=id=>document.getElementById(id),base='/beheer/api/cyclusproef',chosen={1:new Set(),2:new Set()};let busy=false,started=false;
const fmt=t=>new Date(t).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam'});
function el(tag,txt){const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;return e;}
async function call(path='',method='GET'){const res=await fetch(base+path,{method,headers:{'X-Atelier-Request':'1'},credentials:'same-origin',cache:'no-store',redirect:'error'});const v=await res.json();if(!res.ok)throw Error(v.error||'Niet bevestigd');return v;}
function button(label,fn,disabled=false){const b=el('button',label);b.disabled=disabled;b.onclick=fn;return b;}
function image(svg){const im=el('img');im.alt='Fictief proefkunstwerk';im.src='data:image/svg+xml;base64,'+btoa(svg);return im;}
function render(v){started=!!v.startedAt;$('start').disabled=started||busy;$('status').textContent=started?'Proef gestart. Servertijd: '+fmt(v.serverTime):'Nog niet gestart. Echte inzendingen gesloten.';$('rounds').replaceChildren();for(const r of v.rounds){const n=r.number,p=el('section');p.className='panel';p.append(el('h2','Proefronde '+n+' – '+r.phase),el('p','Open: '+fmt(r.times.open)+' · Sluit: '+fmt(r.times.close)+' · Onthul: '+fmt(r.times.reveal)),el('p','Bronnen: '+r.sources.length+' · Akkoord: '+(r.approved?'ja':'nee')+' · Publicatie: '+(r.publication?'aanwezig':'afwezig')));
if(r.verifiedAt!==null){p.append(el('p','Geplande afhandeling: '+fmt(r.verifiedAt)+' · Bronnen afwezig in opgeslagen status.'));chosen[n].clear();}
for(const x of r.sources){const label=el('label'),check=el('input');check.type='checkbox';check.checked=chosen[n].has(x.id);check.disabled=r.phase!=='atelier'||r.approved;check.onchange=()=>{if(check.checked)chosen[n].add(x.id);else chosen[n].delete(x.id);};label.append(check,document.createTextNode(' '+x.title+' – '+x.story));p.append(label,el('br'));const im=el('img');im.src=x.photo;im.alt='Vaste PNG-proefafbeelding';im.width=120;p.append(im,el('br'));}
if(r.phase==='atelier'){p.append(button('Maak proefkunstwerk',()=>{const ids=[...chosen[n]].sort().join('');if(!ids){$('msg').textContent='Selecteer eerst inspiratie.';return;}run('/draft/'+n+'/'+ids);},r.approved||!r.sources.length));}
if(r.draft){p.append(el('h3',r.draft.title),image(r.draft.svg));if(!r.approved&&r.phase==='atelier')p.append(button('Keur goed voor automatische proefpublicatie',()=>{if(confirm('Dit fictieve kunstwerk wordt op het geplande moment openbaar. Akkoord?'))run('/approve/'+n);}));}
if(r.publication)p.append(el('h3',r.publication.title),image(r.publication.svg));$('rounds').append(p);}}
async function refresh(){if(busy)return;busy=true;try{render(await call());}catch(e){$('status').textContent='Status niet bevestigd';$('start').disabled=true;$('rounds').replaceChildren();}finally{busy=false;$('start').disabled=started||$('status').textContent==='Status niet bevestigd';}}
async function run(path){if(busy)return;busy=true;$('start').disabled=true;try{await call(path,'POST');$('msg').textContent='Handeling bevestigd.';}catch(e){$('msg').textContent=e.message;}finally{busy=false;await refresh();}}
$('start').onclick=()=>{if(confirm('Start de eenmalige cyclusproef?'))run('/start');};$('refresh').onclick=refresh;setInterval(refresh,5000);refresh();
</script></body></html>`;
 return new Response(html,{headers:pub17Headers(nonce)});
}
async function c19Gallery(bucket){
 try{
 const old=await c19Read(bucket),nonce=crypto.randomUUID().replaceAll("-","");
 const content=old?old.state.rounds.map((r,i)=>r.publication?`<article class="panel"><p>Proefronde ${i+1}</p><h2>${r.publication.title}</h2><p>Gepubliceerd: ${new Intl.DateTimeFormat('nl-NL',{dateStyle:'long',timeStyle:'short',timeZone:'Europe/Amsterdam'}).format(new Date(r.publication.publishedAt))}</p><img alt="Fictief proefkunstwerk" src="data:image/svg+xml;base64,${btoa(r.publication.svg)}"></article>`:"").join(""):"";
 return new Response(`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cyclusproefgalerij</title><style nonce="${nonce}">${PUB17_STYLE}</style></head><body><header>75 jaar verwondering</header><main><h1>Openbare cyclusproefgalerij</h1><p>Alleen fictieve proefwerken, buiten de 75 echte schilderijen.</p>${content||'<p>Nog geen proefwerk gepubliceerd.</p>'}</main><footer>Herinneringen verdwijnen. De magie blijft.</footer></body></html>`,{headers:pub17Headers(nonce)});
 }catch{return json({error:"Proefgalerij niet beschikbaar"},503);}
}


const K21_SLOTS=["manual","auto"],K21_TTL=300000,K21_ARM=900000;
const k21Key=s=>"proef/v21/"+s+".json";
const k21Code=()=>crypto.randomUUID().replaceAll("-","");
const k21IsCode=s=>typeof s==="string"&&/^[a-f0-9]{32}$/.test(s);
const k21Hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");
const k21Source=()=>({story:ROUND14_ITEMS[0].story,photo:ROUND14_ITEMS[0].photo});
function k21Valid(v){
 if(!v||!K21_SLOTS.includes(v.slot)||!["armed","stored","cleared","expired"].includes(v.phase)||!Number.isSafeInteger(v.expiresAt))return false;
 const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
 const fields=Object.keys(v).sort().join(",");
 if(v.phase==="armed")return fields==="expiresAt,permitHash,phase,slot"&&hash(v.permitHash);
 if(v.phase==="stored")return fields==="deleteHash,expiresAt,id,phase,slot,source"&&hash(v.deleteHash)&&k21IsCode(v.id)&&JSON.stringify(v.source)===JSON.stringify(k21Source());
 return fields==="expiresAt,phase,reason,slot,verifiedAt"&&Number.isSafeInteger(v.verifiedAt)&&["code","timer","permit-expired"].includes(v.reason);
}
async function k21Read(bucket,slot){
 const obj=await bucket.get(k21Key(slot));if(!obj)return null;
 if(!obj.etag||obj.size>10000)throw Error("Onverwachte proefstatus");
 const v=JSON.parse(await obj.text());if(!k21Valid(v)||v.slot!==slot)throw Error("Onverwachte proefstatus");
 return {v,etag:obj.etag};
}
async function k21Save(bucket,slot,v,old){
 if(!k21Valid(v)||v.slot!==slot)throw Error("Ongeldige proefstatus");
 return !!await bucket.put(k21Key(slot),JSON.stringify(v),{onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
}
const k21Fail=(error,status)=>({error,status});
function k21View(old,now=Date.now()){
 if(!old)return {phase:"niet gestart",source:null};
 const v=old.v;
 return {phase:v.phase,expiresAt:v.expiresAt,verifiedAt:v.verifiedAt||null,reason:v.reason||null,source:v.phase==="stored"&&now<v.expiresAt?v.source:null,id:v.phase==="stored"&&now<v.expiresAt?v.id:null,hasSource:v.phase==="stored"};
}
async function k21Arm(bucket,slot){
 const permit=k21Code(),v={slot,phase:"armed",permitHash:await k21Hash(permit),expiresAt:Date.now()+K21_ARM};
 if(!await k21Save(bucket,slot,v,null))return k21Fail("Proefslot al gebruikt",409);
 return {permit,expiresAt:v.expiresAt};
}
async function k21Store(bucket,slot,permit){
 if(!k21IsCode(permit))return k21Fail("Ongeldige proefcode",403);
 const hash=await k21Hash(permit),old=await k21Read(bucket,slot);
 if(!old||old.v.phase!=="armed"||Date.now()>=old.v.expiresAt||old.v.permitHash!==hash)return k21Fail("Proefslot niet beschikbaar of code ongeldig",403);
 const code=k21Code(),id=k21Code(),deleteHash=await k21Hash(code);
 const v={slot,phase:"stored",id,deleteHash,expiresAt:Date.now()+K21_TTL,source:k21Source()};
 if(Date.now()>=old.v.expiresAt||!await k21Save(bucket,slot,v,old))return k21Fail("Proefslot niet beschikbaar",409);
 const read=await k21Read(bucket,slot);
 if(!read||JSON.stringify(read.v)!==JSON.stringify(v))return k21Fail("Opslag niet bevestigd",503);
 return {version:"0.21",stored:true,acceptingSubmissions:false,id,deleteCode:code,expiresAt:v.expiresAt};
}
async function k21Clear(bucket,slot,code=null){
 const hash=code===null?null:await k21Hash(code);
 for(let i=0;i<4;i++){
  const old=await k21Read(bucket,slot),v=old?.v,now=Date.now();
  if(!v)return hash===null?{noop:true}:k21Fail("Code niet geldig of bron afwezig",403);
  if(hash!==null&&(v.phase!=="stored"||v.deleteHash!==hash||now>=v.expiresAt))return k21Fail("Code niet geldig of bron afwezig",403);
  if(hash===null&&(!["armed","stored"].includes(v.phase)||now<v.expiresAt))return {noop:true};
  const receipt={slot,phase:v.phase==="armed"?"expired":"cleared",expiresAt:v.expiresAt,reason:hash!==null?"code":v.phase==="armed"?"permit-expired":"timer",verifiedAt:now};
  if(!await k21Save(bucket,slot,receipt,old))continue;
  const read=await k21Read(bucket,slot);
  if(!read||JSON.stringify(read.v)!==JSON.stringify(receipt))throw Error("Verwijdering niet bevestigd");
  return {cleared:true,sourceAbsent:true,reason:receipt.reason};
 }
 throw Error("Gelijktijdige wijziging");
}
async function k21Cron(bucket){for(const slot of K21_SLOTS)await k21Clear(bucket,slot);}
async function k21DeleteRequest(request,env,slot){
 const origin=request.headers.get("Origin");
 if(!["https://75jaarverwondering.nl","https://www.75jaarverwondering.nl"].includes(origin))return json({error:"Ongeldige herkomst"},403);
 const reply=(v,s=200)=>{const r=json(v,s),h=new Headers(r.headers);h.set("Access-Control-Allow-Origin",origin);h.set("Vary","Origin");return new Response(r.body,{status:r.status,headers:h});};
 if(request.method!=="POST")return reply({error:"Methode niet toegestaan"},405);
 if((request.headers.get("Content-Type")||"").split(";")[0]!=="text/plain")return reply({error:"Ongeldig verzoek"},415);
 try{
  const reader=request.body?.getReader();if(!reader)return reply({error:"Code ontbreekt"},400);
  const bytes=new Uint8Array(32);let n=0;
  while(true){const {done,value}=await reader.read();if(done)break;if(n+value.byteLength>32){await reader.cancel();return reply({error:"Ongeldige code"},400);}bytes.set(value,n);n+=value.byteLength;}
  const code=new TextDecoder().decode(bytes.subarray(0,n));if(!k21IsCode(code))return reply({error:"Ongeldige code"},400);
  const r=await k21Clear(env.ATELIER_BUCKET,slot,code);return r.error?reply({error:r.error},r.status):reply(r);
 }catch{return reply({error:"Verwijdering niet bevestigd"},503);}
}
async function k21Admin(bucket,path,method){
 try{
  if(path==="/beheer/api/koppelproef"&&method==="GET"){
   const slots={};for(const s of K21_SLOTS)slots[s]=k21View(await k21Read(bucket,s));return json({slots,acceptingSubmissions:false});
  }
  const m=/^\/beheer\/api\/koppelproef\/(manual|auto)\/start$/.exec(path);
  if(m&&method==="POST"){const r=await k21Arm(bucket,m[1]);return r.error?json({error:r.error},r.status):json(r,201);}
  return json({error:"Niet gevonden"},404);
 }catch{return json({error:"Proefstatus niet bevestigd"},503);}
}
function k21Page(){
 const nonce=crypto.randomUUID().replaceAll("-","");
 const html=`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Koppelproef 0.21</title><style nonce="${nonce}">${PUB17_STYLE} code{overflow-wrap:anywhere;user-select:all}</style></head><body><header>75 jaar verwondering</header><main><h1>Koppelproef 0.21</h1><p>Twee eenmalige proefslots. Activeer elk afzonderlijk, kopieer de proefcode en gebruik het formulier. De proefcode vervalt na 15 minuten. Elke opgeslagen fictieve bron vervalt na vijf minuten; de geplande taak vervangt de bron door een minimale status. Geen echte inzendingen.</p><section class="panel"><a href="https://75jaarverwondering.nl/inzenden-koppelproef.html" target="_blank" rel="noopener noreferrer">Open beveiligd proefinzendformulier</a><p><button id="refresh">Vernieuwen</button></p><p id="msg" role="status"></p><p id="permit"></p></section><div id="slots"></div><a href="/beheer">Terug naar het beheerdersatelier</a></main><footer>Herinneringen verdwijnen. De magie blijft.</footer><script nonce="${nonce}">
const $=id=>document.getElementById(id),base='/beheer/api/koppelproef';let busy=false;
const fmt=t=>new Date(t).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam'}),el=(tag,txt)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;return e;};
async function call(path='',method='GET'){const r=await fetch(base+path,{method,headers:{'X-Atelier-Request':'1'},credentials:'same-origin',cache:'no-store',redirect:'error'});const v=await r.json();if(!r.ok)throw Error('Handeling niet bevestigd');return v;}
async function refresh(){const v=await call();$('slots').replaceChildren();for(const s of ['manual','auto']){const d=v.slots[s],p=el('section');p.className='panel';p.append(el('h2',s==='manual'?'Proef A – verwijderen met code':'Proef B – automatisch verwijderen'),el('p','Status: '+d.phase+' · Bronnen in opslagstatus: '+(d.hasSource?1:0)));if(d.expiresAt)p.append(el('p','Vervalt: '+fmt(d.expiresAt)));if(d.verifiedAt)p.append(el('p','Afhandeling: '+fmt(d.verifiedAt)+' · '+d.reason+' · bron afwezig in opgeslagen status.'));if(d.source){p.append(el('p',d.source.story),el('p','Inzendcode: '+d.id));const im=el('img');im.alt='Fictieve testafbeelding';im.src=d.source.photo;p.append(im);}if(d.phase==='niet gestart'){const b=el('button','Activeer proefslot');b.onclick=()=>run(s);p.append(b);}$('slots').append(p);}}
async function run(s){if(busy)return;busy=true;$('msg').textContent='';try{if(s){const r=await call('/'+s+'/start','POST');$('permit').replaceChildren(el('strong','Proefcode (kopieer nu): '),el('code',r.permit));}await refresh();}catch{$('msg').textContent='Niet bevestigd. Vernieuw de status.';}finally{busy=false;}}
$('refresh').onclick=()=>run();run();
</script></body></html>`;
 return new Response(html,{headers:pub17Headers(nonce)});
}

const K22_SLOTS=["both","story","photo"],K22_TTL=300000,K22_ARM=900000;
const k22Key=s=>"proef/v22/"+s+".json";
const k22Code=()=>crypto.randomUUID().replaceAll("-","");
const k22IsCode=s=>typeof s==="string"&&/^[a-f0-9]{32}$/.test(s);
const k22Hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");
const K22_PHOTO=2000000,K22_BODY=K22_PHOTO+32000,K22_RECORD=2800000;
function k22Jpeg(b){
 if(b.length<20||b.length>K22_PHOTO||b[0]!==255||b[1]!==216)return false;
 let i=2,sof=false,scan=false,entropy=false,app=false,scans=0,markers=0;
 while(i<b.length){
  if(entropy){while(i<b.length&&b[i]!==255)i++;if(i>=b.length)return false;}
  if(b[i++]!==255)return false;while(i<b.length&&b[i]===255)i++;if(i>=b.length)return false;
  const m=b[i++];if(entropy&&(m===0||(m>=208&&m<=215)))continue;
  entropy=false;if(++markers>512)return false;
  if(m===217)return sof&&scan&&i===b.length;
  if(![192,194,196,219,221,218,224].includes(m)||i+2>b.length)return false;
  const n=b[i]*256+b[i+1],e=i+n;if(n<2||e>b.length)return false;
  if(m===224){if(app||sof||n!==16||String.fromCharCode(...b.slice(i+2,i+7))!=="JFIF\0"||b[i+14]!==0||b[i+15]!==0)return false;app=true;}
  if(m===192||m===194){if(sof||n<8||b[i+2]!==8)return false;const h=b[i+3]*256+b[i+4],w=b[i+5]*256+b[i+6],c=b[i+7];if(!w||!h||w>1600||h>1600||![1,3].includes(c)||n!==8+3*c)return false;sof=true;}
  if(m===218){if(!sof||n<6||++scans>32)return false;const c=b[i+2];if(c<1||c>3||n!==6+2*c)return false;scan=true;entropy=true;}
  i=e;
 }
 return false;
}
function k22Story(v){return typeof v==="string"&&v.length<=2000&&v===v.trim()&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);}
function k22B64(bytes){let s="";for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);}
function k22SourceValid(v,slot){
 if(!v||Object.keys(v).sort().join(",")!=="photo,story"||!k22Story(v.story)||typeof v.photo!=="string")return false;
 if((slot==="both"&&(!v.story||!v.photo))||(slot==="story"&&(!v.story||v.photo))||(slot==="photo"&&(v.story||!v.photo)))return false;
 if(!v.photo)return true;
 return v.photo.startsWith("data:image/jpeg;base64,")&&v.photo.length<=Math.ceil(K22_PHOTO/3)*4+23;
}
function k22Valid(v){
 if(!v||!K22_SLOTS.includes(v.slot)||!["armed","stored","cleared","expired"].includes(v.phase)||!Number.isSafeInteger(v.expiresAt))return false;
 const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
 const fields=Object.keys(v).sort().join(",");
 if(v.phase==="armed")return fields==="expiresAt,permitHash,phase,slot"&&hash(v.permitHash);
 if(v.phase==="stored")return fields==="deleteHash,expiresAt,id,phase,slot,source"&&hash(v.deleteHash)&&k22IsCode(v.id)&&k22SourceValid(v.source,v.slot);
 return fields==="expiresAt,phase,reason,slot,verifiedAt"&&Number.isSafeInteger(v.verifiedAt)&&["code","timer","permit-expired"].includes(v.reason);
}
async function k22Read(bucket,slot){
 const obj=await bucket.get(k22Key(slot));if(!obj)return null;
 if(!obj.etag||obj.size>K22_RECORD)throw Error("Onverwachte proefstatus");
 const v=JSON.parse(await obj.text());if(!k22Valid(v)||v.slot!==slot)throw Error("Onverwachte proefstatus");
 return {v,etag:obj.etag};
}
async function k22Save(bucket,slot,v,old){
 if(!k22Valid(v)||v.slot!==slot)throw Error("Ongeldige proefstatus");
 return !!await bucket.put(k22Key(slot),JSON.stringify(v),{onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
}
const k22Fail=(error,status)=>({error,status});
function k22View(old,now=Date.now()){
 if(!old)return {phase:"niet gestart",source:null};
 const v=old.v;
 return {phase:v.phase,expiresAt:v.expiresAt,verifiedAt:v.verifiedAt||null,reason:v.reason||null,source:v.phase==="stored"&&now<v.expiresAt?v.source:null,id:v.phase==="stored"&&now<v.expiresAt?v.id:null,hasSource:v.phase==="stored"};
}
async function k22Arm(bucket,slot,replace=false){
 const old=replace?await k22Read(bucket,slot):null;
 if(replace&&(!old||!["armed","expired"].includes(old.v.phase)))return k22Fail("Alleen ongebruikte proefcodes kunnen worden vervangen",409);
 const permit=k22Code(),v={slot,phase:"armed",permitHash:await k22Hash(permit),expiresAt:Date.now()+K22_ARM};
 if(!await k22Save(bucket,slot,v,old))return k22Fail("Proefslot al gebruikt of gewijzigd",409);
 return {permit,expiresAt:v.expiresAt};
}
async function k22Store(bucket,slot,permit,source){
 if(!k22SourceValid(source,slot))return k22Fail("Ongeldige proefbijdrage",400);
 if(!k22IsCode(permit))return k22Fail("Ongeldige proefcode",403);
 const hash=await k22Hash(permit),old=await k22Read(bucket,slot);
 if(!old||old.v.phase!=="armed"||Date.now()>=old.v.expiresAt||old.v.permitHash!==hash)return k22Fail("Proefslot niet beschikbaar of code ongeldig",403);
 const code=k22Code(),id=k22Code(),deleteHash=await k22Hash(code);
 const v={slot,phase:"stored",id,deleteHash,expiresAt:Date.now()+K22_TTL,source};
 if(Date.now()>=old.v.expiresAt||!await k22Save(bucket,slot,v,old))return k22Fail("Proefslot niet beschikbaar",409);
 const read=await k22Read(bucket,slot);
 if(!read||JSON.stringify(read.v)!==JSON.stringify(v))return k22Fail("Opslag niet bevestigd",503);
 return {version:"0.22",stored:true,acceptingSubmissions:false,id,deleteCode:code,expiresAt:v.expiresAt};
}
async function k22Clear(bucket,slot,code=null){
 const hash=code===null?null:await k22Hash(code);
 for(let i=0;i<4;i++){
  const old=await k22Read(bucket,slot),v=old?.v,now=Date.now();
  if(!v)return hash===null?{noop:true}:k22Fail("Code niet geldig of bron afwezig",403);
  if(hash!==null&&(v.phase!=="stored"||v.deleteHash!==hash||now>=v.expiresAt))return k22Fail("Code niet geldig of bron afwezig",403);
  if(hash===null&&(!["armed","stored"].includes(v.phase)||now<v.expiresAt))return {noop:true};
  const receipt={slot,phase:v.phase==="armed"?"expired":"cleared",expiresAt:v.expiresAt,reason:hash!==null?"code":v.phase==="armed"?"permit-expired":"timer",verifiedAt:now};
  if(!await k22Save(bucket,slot,receipt,old))continue;
  const read=await k22Read(bucket,slot);
  if(!read||JSON.stringify(read.v)!==JSON.stringify(receipt))throw Error("Verwijdering niet bevestigd");
  return {cleared:true,sourceAbsent:true,reason:receipt.reason};
 }
 throw Error("Gelijktijdige wijziging");
}
async function k22Cron(bucket){const rs=await Promise.allSettled(K22_SLOTS.map(slot=>k22Clear(bucket,slot)));if(rs.some(r=>r.status==="rejected"))throw Error("Proefopschoning niet bevestigd");}
async function k22DeleteRequest(request,env,slot){
 const origin=request.headers.get("Origin");
 if(!["https://75jaarverwondering.nl","https://www.75jaarverwondering.nl"].includes(origin))return json({error:"Ongeldige herkomst"},403);
 const reply=(v,s=200)=>{const r=json(v,s),h=new Headers(r.headers);h.set("Access-Control-Allow-Origin",origin);h.set("Vary","Origin");return new Response(r.body,{status:r.status,headers:h});};
 if(request.method!=="POST")return reply({error:"Methode niet toegestaan"},405);
 if((request.headers.get("Content-Type")||"").split(";")[0]!=="text/plain")return reply({error:"Ongeldig verzoek"},415);
 try{
  const reader=request.body?.getReader();if(!reader)return reply({error:"Code ontbreekt"},400);
  const bytes=new Uint8Array(32);let n=0;
  while(true){const {done,value}=await reader.read();if(done)break;if(n+value.byteLength>32){await reader.cancel();return reply({error:"Ongeldige code"},400);}bytes.set(value,n);n+=value.byteLength;}
  const code=new TextDecoder().decode(bytes.subarray(0,n));if(!k22IsCode(code))return reply({error:"Ongeldige code"},400);
  const r=await k22Clear(env.ATELIER_BUCKET,slot,code);return r.error?reply({error:r.error},r.status):reply(r);
 }catch{return reply({error:"Verwijdering niet bevestigd"},503);}
}
async function k22Admin(bucket,path,method){
 try{
  if(path==="/beheer/api/formulierkoppeling"&&method==="GET"){
   const slots={};for(const s of K22_SLOTS)slots[s]=k22View(await k22Read(bucket,s));return json({slots,acceptingSubmissions:false});
  }
  const m=/^\/beheer\/api\/formulierkoppeling\/(both|story|photo)\/(start|replace)$/.exec(path);
  if(m&&method==="POST"){const r=await k22Arm(bucket,m[1],m[2]==="replace");return r.error?json({error:r.error},r.status):json(r,201);}
  return json({error:"Niet gevonden"},404);
 }catch{return json({error:"Proefstatus niet bevestigd"},503);}
}
function k22Page(){
 const nonce=crypto.randomUUID().replaceAll("-","");
 const html=`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Koppelproef 0.22.1</title><style nonce="${nonce}">${PUB17_STYLE} code{overflow-wrap:anywhere;user-select:all}</style></head><body><header>75 jaar verwondering</header><main><h1>Koppelproef 0.22.1</h1><p>Drie eenmalige proefslots. Alleen door de beheerder ingevoerde verzonnen teksten en testbeelden zonder echte personen. De proefcode vervalt na 15 minuten. Elke opgeslagen proefbron vervalt na vijf minuten; de geplande taak vervangt de bron door een minimale status. Geen echte inzendingen of publicatie.</p><section class="panel"><a href="https://75jaarverwondering.nl/inzenden-formulierkoppeling.html" target="_blank" rel="noopener noreferrer">Open beveiligd proefinzendformulier</a><p><button id="refresh">Vernieuwen</button></p><p id="msg" role="status"></p><p id="permit" hidden><label for="permit-code">Eenmalige proefcode (afgeschermd)</label><br><input id="permit-code" type="password" readonly autocomplete="off" size="36"><button id="copy-code">Kopieer code</button><button id="show-code">Toon code tijdelijk</button><button id="hide-code">Verberg code</button><span id="copy-status" role="status"></span></p></section><div id="slots"></div><a href="/beheer">Terug naar het beheerdersatelier</a></main><footer>Herinneringen verdwijnen. De magie blijft.</footer><script nonce="${nonce}">
const $=id=>document.getElementById(id),base='/beheer/api/formulierkoppeling';let busy=false;
const fmt=t=>new Date(t).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam'}),el=(tag,txt)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;return e;};
async function call(path='',method='GET'){const r=await fetch(base+path,{method,headers:{'X-Atelier-Request':'1'},credentials:'same-origin',cache:'no-store',redirect:'error'});const v=await r.json();if(!r.ok)throw Error('Handeling niet bevestigd');return v;}
async function refresh(){const v=await call();$('slots').replaceChildren();for(const s of ['both','story','photo']){const d=v.slots[s],p=el('section');p.className='panel';p.append(el('h2',s==='both'?'Proef A – verhaal en foto':s==='story'?'Proef B – alleen verhaal':'Proef C – alleen foto'),el('p','Status: '+d.phase+' · Bronnen in opslagstatus: '+(d.hasSource?1:0)));if(d.expiresAt)p.append(el('p','Vervalt: '+fmt(d.expiresAt)));if(d.verifiedAt)p.append(el('p','Afhandeling: '+fmt(d.verifiedAt)+' · '+d.reason+' · bron afwezig in opgeslagen status.'));if(d.source){if(d.source.story)p.append(el('p',d.source.story));if(d.source.photo){const im=el('img');im.alt='Fictieve testafbeelding';im.src=d.source.photo;p.append(im);}}if(d.phase==='niet gestart'){const b=el('button','Activeer proefslot');b.onclick=()=>run(s);p.append(b);}else if(['armed','expired'].includes(d.phase)){const b=el('button','Vervang ongebruikte proefcode');b.onclick=()=>{if(confirm('Oude proefcode ongeldig maken en nieuwe code uitgeven?'))run(s,true);};p.append(b);}$('slots').append(p);}}
async function run(s,replace=false){if(busy)return;busy=true;$('msg').textContent='';try{if(s){hideCode();const r=await call('/'+s+'/'+(replace?'replace':'start'),'POST');$('permit-code').value=r.permit;$('permit').hidden=false;}await refresh();}catch{$('msg').textContent='Niet bevestigd. Vernieuw de status.';}finally{busy=false;}}
function hideCode(){$('permit-code').type='password';$('permit-code').value='';$('permit').hidden=true;$('copy-status').textContent='';$('show-code').textContent='Toon code tijdelijk';}$('copy-code').onclick=async()=>{const v=$('permit-code').value;if(!/^[a-f0-9]{32}$/.test(v))return;try{await navigator.clipboard.writeText(v);$('copy-status').textContent='Code gekopieerd. Plak direct in het formulier.';}catch{$('copy-status').textContent='Kopiëren niet bevestigd. Toon de code tijdelijk en kopieer deze handmatig.';}};$('show-code').onclick=()=>{const f=$('permit-code');f.type=f.type==='password'?'text':'password';$('show-code').textContent=f.type==='text'?'Scherm code af':'Toon code tijdelijk';if(f.type==='text'){f.focus();f.select();}};$('hide-code').onclick=hideCode;$('refresh').onclick=()=>{hideCode();run();};window.addEventListener('pagehide',hideCode);run();
</script></body></html>`;
 return new Response(html,{headers:pub17Headers(nonce)});
}


async function k22Transport(request,env,slot){
 const origin=request.headers.get("Origin");
 if(!["https://75jaarverwondering.nl","https://www.75jaarverwondering.nl"].includes(origin))return json({error:"Ongeldige herkomst"},403);
 const reply=(value,status=200)=>{const r=json(value,status),h=new Headers(r.headers);h.set("Access-Control-Allow-Origin",origin);h.set("Vary","Origin");return new Response(r.body,{status:r.status,headers:h});};
 if(request.method!=="POST")return reply({error:"Methode niet toegestaan"},405);
 const type=request.headers.get("Content-Type")||"";
 if(!type.toLowerCase().startsWith("multipart/form-data;")||type.length>256)return reply({error:"Ongeldig proefformulier"},415);
 if(Number(request.headers.get("Content-Length")||0)>K22_BODY)return reply({error:"Proefformulier te groot"},413);
 // Controleer of een proefslot actief is voordat de begrensde body wordt gelezen.
 try{
  const old=await k22Read(env.ATELIER_BUCKET,slot);
  if(!old||old.v.phase!=="armed"||Date.now()>=old.v.expiresAt)return reply({error:"Proefslot niet beschikbaar"},403);
  const reader=request.body?.getReader();if(!reader)return reply({error:"Leeg proefformulier"},400);
  const chunks=[];let total=0;
  while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>K22_BODY){await reader.cancel();return reply({error:"Proefformulier te groot"},413);}chunks.push(value);}
  let form;try{form=await new Response(new Blob(chunks),{headers:{"Content-Type":type}}).formData();}catch{return reply({error:"Ongeldig proefformulier"},400);}
  const fields=[...form.keys()].sort().join(","),hasPhoto=fields==="permit,photo,privacy,rights,story,turnstile";
  if(!hasPhoto&&fields!=="permit,privacy,rights,story,turnstile")return reply({error:"Ongeldig proefformulier"},400);
  const permit=form.get("permit"),story=form.get("story"),token=form.get("turnstile");
  if(!k22IsCode(permit)||await k22Hash(permit)!==old.v.permitHash)return reply({error:"Ongeldige proefcode"},403);
  if(!k22Story(story)||form.get("rights")!=="yes"||form.get("privacy")!=="yes")return reply({error:"Ongeldige tekst of verklaringen"},400);
  if((slot==="both"&&(!story||!hasPhoto))||(slot==="story"&&(!story||hasPhoto))||(slot==="photo"&&(story||!hasPhoto)))return reply({error:"Bijdrage past niet bij proefslot"},400);
  if(typeof token!=="string"||!token.trim()||token.length>2048)return reply({error:"Veiligheidscontrole vereist"},403);
  if(typeof env.TURNSTILE_SECRET!=="string"||!env.TURNSTILE_SECRET.trim())return reply({error:"Veiligheidscontrole niet beschikbaar"},503);
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
  try{
   const r=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({secret:env.TURNSTILE_SECRET.trim(),response:token}),redirect:"manual",signal:ctl.signal});
   const v=await r.json().catch(()=>null);
   if(!r.ok||!v)return reply({error:"Veiligheidscontrole niet beschikbaar"},503);
   if(v.success!==true||v.hostname!==new URL(origin).hostname||v.action!=="formulier_proef")return reply({error:"Veiligheidscontrole niet geslaagd"},403);
  }catch{return reply({error:"Veiligheidscontrole niet beschikbaar"},503);}finally{clearTimeout(timer);}
  let image="";
  if(hasPhoto){const f=form.get("photo");if(!f||typeof f==="string"||f.name!=="test.jpg"||f.type!=="image/jpeg"||f.size>K22_PHOTO||f.size===0)return reply({error:"Ongeldige JPEG-testfoto"},400);
   const b=new Uint8Array(await f.arrayBuffer());if(!k22Jpeg(b))return reply({error:"JPEG-structuur, afmetingen of metadata niet toegestaan"},400);
   image="data:image/jpeg;base64,"+k22B64(b);
  }
  const r=await k22Store(env.ATELIER_BUCKET,slot,permit,{story,photo:image});
  return r.error?reply({error:r.error},r.status):reply(r,201);
 }catch{return reply({error:"Proefopslag niet bevestigd"},503);}
}

const K26_FIXTURES=[
 {id:"a",title:"Het eerste bezoek",story:"Aan het einde van een bospaadje zag ik een klein huisje met warme lichtjes.",motifs:["kronkelend bospad","klein huisje","warm vensterlicht"],icon:"🏡"},
 {id:"b",title:"De dansende kaarsen",story:"In de schemering leken de vlammetjes te dansen.",motifs:["dansend kaarslicht","blauwe schemering"],icon:"🕯️"},
 {id:"c",title:"Een avond vol sterren",story:"Boven een stil plein straalden de sterren.",motifs:["sterrenhemel","stil dorpsplein"],icon:"✨"},
 {id:"d",title:"Het geheime poortje",story:"Een oud poortje tussen twee bomen voelde als het begin van een avontuur.",motifs:["oude houten poort","hoge bomen"],icon:"🌳"}
];
const K26_TTL=15*60000,K26_SLOTS=["A","B"];
const k26Key=x=>"proef/v26/"+x+".json",k26Id=x=>typeof x==="string"&&/^[a-f0-9]{32}$/.test(x),k26New=()=>crypto.randomUUID().replaceAll("-","");
const k26Ids=x=>Array.isArray(x)&&x.length>0&&x.length<=4&&x.every((id,i)=>K26_FIXTURES.some(f=>f.id===id)&&(i===0||x[i-1]<id));
function k26Art(x){try{return typeof x==="string"&&x.length<=2666668&&x.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(x)&&k22Jpeg(Uint8Array.from(atob(x),c=>c.charCodeAt(0)));}catch{return false;}}
function k26Valid(s){
 if(!s||Object.keys(s).sort().join(",")!=="approved,art,finishedAt,publication,revealAt,revision,selected,sources,startedAt"||!k26Id(s.revision)||!Number.isSafeInteger(s.startedAt)||s.startedAt<=0||s.revealAt!==s.startedAt+K26_TTL||!Array.isArray(s.sources)||!Array.isArray(s.selected)||typeof s.approved!=="boolean")return false;
 if(s.finishedAt===null)return JSON.stringify(s.sources)===JSON.stringify(K26_FIXTURES)&&(s.selected.length===0||k26Ids(s.selected))&&(s.art===null||(k26Ids(s.selected)&&k26Art(s.art)))&&(!s.approved||s.art!==null)&&s.publication===null;
 return Number.isSafeInteger(s.finishedAt)&&s.finishedAt>=s.revealAt&&!s.sources.length&&!s.selected.length&&s.art===null&&!s.approved&&(s.publication===null||k26Art(s.publication));
}
const k26Err=(error,status=409)=>({error,status});
function k26Mut(s,now,action,arg,rev,newRev){
 if(action==="finish"){if(!s||s.finishedAt!==null||now<s.revealAt)return {unchanged:true};return {state:{...s,revision:newRev,sources:[],selected:[],art:null,approved:false,finishedAt:now,publication:s.approved?s.art:null}};}
 if(action==="start"){if(s)return k26Err("Proefslot al gebruikt");return {state:{revision:newRev,startedAt:now,revealAt:now+K26_TTL,sources:K26_FIXTURES,selected:[],art:null,approved:false,finishedAt:null,publication:null}};}
 if(!s||s.finishedAt!==null||now>=s.revealAt)return k26Err("Atelier gesloten");
 if(s.revision!==rev)return k26Err("Status gewijzigd; vernieuw en beoordeel opnieuw");
 if(action==="select"){if(!k26Ids(arg))return k26Err("Selecteer minstens één fictieve bron",400);return {state:{...s,revision:newRev,selected:arg,art:null,approved:false}};}
 if(action==="image"){if(!s.selected.length||!k26Art(arg))return k26Err("Ongeldig proefbeeld of geen selectie",400);return {state:{...s,revision:newRev,art:arg,approved:false}};}
 if(action==="remove")return {state:{...s,revision:newRev,art:null,approved:false}};
 if(action==="approve"){if(!s.art)return k26Err("Geen schilderij om goed te keuren");return {state:{...s,revision:newRev,approved:true}};}
 if(action==="reject")return {state:{...s,revision:newRev,approved:false}};
 return k26Err("Niet gevonden",404);
}
async function k26Read(b,slot){const o=await b.get(k26Key(slot));if(!o)return null;if(o.size>2800000||!o.etag)throw Error("Ongeldige status");const s=JSON.parse(await o.text());if(!k26Valid(s))throw Error("Ongeldige status");return {s,etag:o.etag};}
async function k26Change(b,slot,action,arg,rev){for(let i=0;i<5;i++){const old=await k26Read(b,slot),r=k26Mut(old?.s||null,Date.now(),action,arg,rev,k26New());if(!r.state)return r;if(!k26Valid(r.state))throw Error("Ongeldige status");const saved=await b.put(k26Key(slot),JSON.stringify(r.state),{onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});if(saved)return {ok:true};}return k26Err("Gelijktijdige wijziging");}
async function k26Cron(b){const results=await Promise.allSettled(K26_SLOTS.map(async s=>{const r=await k26Change(b,s,"finish");if(r.error)throw Error("Afhandeling niet bevestigd");}));if(results.some(r=>r.status==="rejected"))throw Error("Kunstproef niet afgehandeld");}
async function k26Body(req,limit){if(!req.body||Number(req.headers.get("Content-Length")||0)>limit)throw Error("Ongeldige aanvraag");const reader=req.body.getReader(),chunks=[];let total=0;while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();throw Error("Te groot");}chunks.push(value);}const out=new Uint8Array(total);let p=0;for(const c of chunks){out.set(c,p);p+=c.length;}return out;}
async function k26EmptyBody(req){
 const length=req.headers.get("Content-Length");
 if(length!==null&&length!=="0")return false;
 if(req.body===null)return true;
 const reader=req.body.getReader();
 try{while(true){const {done,value}=await reader.read();if(done)return true;if(value&&value.byteLength>0){await reader.cancel();return false;}}}
 catch{return false;}finally{reader.releaseLock();}
}
async function k26Api(req,b,path,method){try{
 const m=/^\/beheer\/api\/kunstintegratie\/([AB])(?:\/(start|select|image|remove|approve|reject))?$/.exec(path);if(!m)return json({error:"Niet gevonden"},404);const [,slot,action]=m;
 if(!action&&method==="GET"){const old=await k26Read(b,slot),s=old?.s||null,now=Date.now();const phase=!s?"niet gestart":s.finishedAt!==null?"afgerond":now>=s.revealAt?"afhandeling":"atelier";return json({state:phase==="afhandeling"?{...s,sources:[],selected:[],art:null,approved:false}:s,phase,serverTime:now,acceptingSubmissions:false});}
 if(!action||method!=="POST")return json({error:"Methode niet toegestaan"},405);const rev=req.headers.get("X-K26-Revision");if(action!=="start"&&!k26Id(rev))return json({error:"Vernieuw de status"},400);
 let arg=null;
 if(action==="select"){if(req.headers.get("Content-Type")!=="application/json")return json({error:"Ongeldig formaat"},415);try{arg=JSON.parse(new TextDecoder().decode(await k26Body(req,256)));}catch{return json({error:"Ongeldige selectie"},400);}}
 else if(action==="image"){if(req.headers.get("Content-Type")!=="image/jpeg")return json({error:"Kies een JPEG"},415);try{const bytes=await k26Body(req,K22_PHOTO);if(!k22Jpeg(bytes))return json({error:"JPEG-structuur, afmetingen of metadata niet toegestaan"},400);arg=k22B64(bytes);}catch{return json({error:"Ongeldig of te groot proefbeeld"},400);}}
 else if(!(await k26EmptyBody(req)))return json({error:"Onverwachte aanvraaginhoud"},400);
 const r=await k26Change(b,slot,action,arg,rev);return r.error?json({error:r.error},r.status):json({ok:true});
 }catch{return json({error:"Kunstproefopslag niet bevestigd"},503);}}

function k26Page(){const nonce=k26New();return new Response("<!doctype html><html lang=\"nl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Kunstintegratie 0.26.1</title><style nonce=\""+nonce+"\">"+PUB17_STYLE+" textarea{width:100%;font:inherit}label{line-height:2}img{display:block;margin:1rem 0}</style></head><body>"+"<header>75 jaar verwondering</header><main><h1>Schildersatelier – integratieproef 0.26.1</h1><p>Afgeschermde serverproef met twee afzonderlijke eenmalige proefslots. Alleen vier vaste fictieve herinneringen en een zelfgemaakt fictief proefschilderij zonder persoonsgegevens. Geen AI-API, echte inzendingen of openbare publicatie. Het kunstwerk wordt op de server opgeslagen. Alleen een goedgekeurd werk blijft na de geplande afhandeling in de afgeschermde proefgalerij bewaard.</p><section class=\"panel\"><label for=\"slot\">Proefslot</label> <select id=\"slot\"><option value=\"A\">A – met goedkeuring</option><option value=\"B\">B – zonder goedkeuring</option></select><p id=\"status\"></p><p id=\"times\"></p><p id=\"count\"></p><button id=\"start\" disabled>Start proefslot (15 minuten)</button><button id=\"refresh\">Vernieuwen</button><p id=\"msg\" role=\"status\"></p></section><section id=\"atelier\" class=\"panel\" hidden><h2>Creatieve selectie</h2><div id=\"sources\"></div><button id=\"select\">Bewaar selectie en bereid schilderij voor</button><p>Een opgeslagen gewijzigde selectie verwijdert het vorige concept en de goedkeuring. Een nog niet opgeslagen keuze wijzigt de serverstatus niet.</p><label for=\"prompt\">Conceptopdracht voor ChatGPT</label><textarea id=\"prompt\" readonly rows=\"8\"></textarea><button id=\"copy\">Kopieer AI-opdracht</button><h2>Proefschilderij inladen</h2><p>JPEG, PNG of WebP, maximaal 10 MB. Lokaal opnieuw gecodeerd naar JPEG van maximaal 1600 pixels, metadata verwijderd. Alleen fictieve kunstwerken.</p><input type=\"file\" id=\"file\" accept=\"image/jpeg,image/png,image/webp\"><img id=\"draft\" alt=\"Opgeslagen proefschilderij\" hidden><p id=\"approval\"></p><button id=\"remove\">Verwerp schilderij</button><button id=\"approve\">Keur schilderij goed</button><button id=\"reject\">Trek goedkeuring in</button></section><section id=\"gallery\" class=\"panel\" hidden><h2>Afgeschermde proefgalerij</h2><p id=\"result\"></p><img id=\"published\" alt=\"Goedgekeurd proefschilderij\" hidden></section><a href=\"/beheer\">Terug naar het beheerdersatelier</a></main><footer>Herinneringen verdwijnen. De magie blijft.</footer>"+"<script nonce=\""+nonce+"\">"+"const K22_PHOTO=2000000;\nfunction k22Jpeg(b){\n if(b.length<20||b.length>K22_PHOTO||b[0]!==255||b[1]!==216)return false;\n let i=2,sof=false,scan=false,entropy=false,app=false,scans=0,markers=0;\n while(i<b.length){\n  if(entropy){while(i<b.length&&b[i]!==255)i++;if(i>=b.length)return false;}\n  if(b[i++]!==255)return false;while(i<b.length&&b[i]===255)i++;if(i>=b.length)return false;\n  const m=b[i++];if(entropy&&(m===0||(m>=208&&m<=215)))continue;\n  entropy=false;if(++markers>512)return false;\n  if(m===217)return sof&&scan&&i===b.length;\n  if(![192,194,196,219,221,218,224].includes(m)||i+2>b.length)return false;\n  const n=b[i]*256+b[i+1],e=i+n;if(n<2||e>b.length)return false;\n  if(m===224){if(app||sof||n!==16||String.fromCharCode(...b.slice(i+2,i+7))!==\"JFIF\\0\"||b[i+14]!==0||b[i+15]!==0)return false;app=true;}\n  if(m===192||m===194){if(sof||n<8||b[i+2]!==8)return false;const h=b[i+3]*256+b[i+4],w=b[i+5]*256+b[i+6],c=b[i+7];if(!w||!h||w>1600||h>1600||![1,3].includes(c)||n!==8+3*c)return false;sof=true;}\n  if(m===218){if(!sof||n<6||++scans>32)return false;const c=b[i+2];if(c<1||c>3||n!==6+2*c)return false;scan=true;entropy=true;}\n  i=e;\n }\n return false;\n}\nfunction stripJpegMetadata(b){\n if(b.length<20||b.length>2000000||b[0]!==255||b[1]!==216)throw Error('De bewerkte JPEG is ongeldig.');\n const parts=[b.subarray(0,2)];let i=2,keep=2,entropy=false,markers=0;\n while(i<b.length){\n  if(entropy){while(i<b.length&&b[i]!==255)i++;if(i>=b.length)break;}\n  const start=i;if(b[i++]!==255)break;while(i<b.length&&b[i]===255)i++;if(i>=b.length)break;\n  const m=b[i++];if(entropy&&(m===0||(m>=208&&m<=215)))continue;\n  entropy=false;if(++markers>512)break;\n  if(m===217){if(i!==b.length)break;parts.push(b.subarray(keep,i));const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let pos=0;for(const p of parts){out.set(p,pos);pos+=p.length;}if(!k22Jpeg(out))throw Error('De bewerkte JPEG voldoet niet aan de veilige bestandsstructuur.');return out;}\n  if(i+2>b.length)break;const n=b[i]*256+b[i+1],e=i+n;if(n<2||e>b.length)break;\n  if((m>=224&&m<=239)||m===254){parts.push(b.subarray(keep,start));keep=e;}\n  else if(![192,194,196,219,221,218].includes(m))break;\n  if(m===218)entropy=true;i=e;\n }\n throw Error('De bewerkte JPEG voldoet niet aan de veilige bestandsstructuur.');\n}\n\nconst $=id=>document.getElementById(id);let slot=\"A\",s=null,phase=\"\",busy=false,known=false,dirty=false;\nconst fmt=t=>new Date(t).toLocaleString(\"nl-NL\",{timeZone:\"Europe/Amsterdam\"});\nfunction image(id,v){const im=$(id);if(v){im.src=\"data:image/jpeg;base64,\"+v;im.hidden=false;}else{im.removeAttribute(\"src\");im.hidden=true;}}\nfunction controls(){const active=known&&phase===\"atelier\",selected=!!s?.selected.length,art=!!s?.art;\n $(\"slot\").disabled=busy;$(\"refresh\").disabled=busy;$(\"start\").disabled=busy||!known||phase!==\"niet gestart\";$(\"select\").disabled=busy||!active;\n $(\"file\").disabled=busy||!active||!selected||dirty;$(\"copy\").disabled=busy||!active||!selected||dirty;$(\"approve\").disabled=busy||!active||!art||dirty||s.approved;$(\"remove\").disabled=busy||!active||!art;$(\"reject\").disabled=busy||!active||!s?.approved;\n for(const c of $(\"sources\").querySelectorAll(\"input\"))c.disabled=busy||!active;}\nasync function call(action=\"\",method=\"GET\",body=null,type=null){const headers={\"X-Atelier-Request\":\"1\",\"Accept\":\"application/json\"};if(s?.revision&&method===\"POST\")headers[\"X-K26-Revision\"]=s.revision;if(type)headers[\"Content-Type\"]=type;const r=await fetch(\"/beheer/api/kunstintegratie/\"+slot+(action?\"/\"+action:\"\"),{method,body,headers,credentials:\"same-origin\",cache:\"no-store\",redirect:\"error\"});const v=await r.json();if(!r.ok)throw Error(v.error||\"Handeling niet bevestigd\");return v;}\nfunction render(v){known=true;s=v.state;phase=v.phase;dirty=false;$(\"status\").textContent=\"Proef \"+slot+\" · \"+phase+\" · Echte inzendingen gesloten.\";$(\"times\").textContent=s?\"Onthulling vanaf \"+fmt(s.revealAt)+(s.finishedAt?\" · Afgehandeld \"+fmt(s.finishedAt):\"\"):\"\";$(\"count\").textContent=\"Bronnen in actieve proefstatus: \"+(s?.sources.length||0)+\" · Geselecteerd: \"+(s?.selected.length||0);\n $(\"sources\").replaceChildren();for(const x of s?.sources||[]){const l=document.createElement(\"label\"),c=document.createElement(\"input\");c.type=\"checkbox\";c.value=x.id;c.checked=s.selected.includes(x.id);c.onchange=()=>{dirty=true;$(\"msg\").textContent=\"Bewaar eerst de gewijzigde selectie.\";controls();};l.append(c,document.createTextNode(\" \"+x.title+\" – \"+x.story+\" (\"+x.motifs.join(\", \")+\")\"));$(\"sources\").append(l,document.createElement(\"br\"));}\n $(\"atelier\").hidden=phase!==\"atelier\";$(\"gallery\").hidden=phase!==\"afgerond\";\n $(\"prompt\").value=s?.selected.length?\"Maak een origineel nostalgisch sprookjesachtig digitaal schilderij, liggend 3:2, met fijn penwerk, aquarel en gouache, warme gouden lichtaccenten, gedempte aardetinten en subtiele papierstructuur. Thema: Waar het allemaal begon. Combineer: \"+s.sources.filter(x=>s.selected.includes(x.id)).flatMap(x=>x.motifs).join(\", \")+\". Geen herkenbare personen, namen, logo’s, tekst, watermerken of bestaande personages.\":\"\";\n image(\"draft\",s?.art);$(\"approval\").textContent=s?.approved?\"Goedgekeurd voor geplande onthulling.\":s?.art?\"Nog niet goedgekeurd.\":\"Nog geen proefschilderij opgeslagen.\";image(\"published\",s?.publication);$(\"result\").textContent=s?.publication?\"Goedgekeurd proefschilderij onthuld. Bronbijdragen, selectie en conceptbeeld uit actieve opslagstatus verwijderd.\":\"Geen schilderij gepubliceerd. Actieve bronbijdragen verwijderd.\";controls();}\nfunction clear(){known=false;s=null;phase=\"\";dirty=false;$(\"status\").textContent=\"Status niet bevestigd\";$(\"times\").textContent=\"\";$(\"count\").textContent=\"\";$(\"sources\").replaceChildren();$(\"prompt\").value=\"\";$(\"atelier\").hidden=true;$(\"gallery\").hidden=true;image(\"draft\",null);image(\"published\",null);controls();}\nasync function refresh(){if(busy)return;busy=true;controls();try{render(await call());}catch(e){clear();$(\"msg\").textContent=e.message;}finally{busy=false;controls();}}\nasync function run(action,body=null,type=null){if(busy)return;busy=true;controls();$(\"msg\").textContent=\"\";try{await call(action,\"POST\",body,type);render(await call());$(\"msg\").textContent=\"Handeling bevestigd.\";}catch(e){clear();$(\"msg\").textContent=e.message+\" · Vernieuw.\";}finally{busy=false;controls();}}\n$(\"slot\").onchange=()=>{slot=$(\"slot\").value;clear();refresh();};$(\"refresh\").onclick=()=>{if(!dirty||confirm(\"Niet opgeslagen selectie verwerpen?\"))refresh();};$(\"start\").onclick=()=>{if(confirm(\"Start de eenmalige proef van 15 minuten?\"))run(\"start\");};\n $(\"select\").onclick=()=>{const ids=[...$(\"sources\").querySelectorAll(\"input:checked\")].map(x=>x.value).sort();if(!ids.length){$(\"msg\").textContent=\"Selecteer minstens één bron.\";return;}if(!s?.approved||confirm(\"Hiermee vervalt de eerdere goedkeuring. Doorgaan?\"))run(\"select\",JSON.stringify(ids),\"application/json\");};\n $(\"copy\").onclick=async()=>{try{await navigator.clipboard.writeText($(\"prompt\").value);$(\"msg\").textContent=\"Opdracht gekopieerd.\";}catch{$(\"prompt\").select();$(\"msg\").textContent=\"Kopieer met Ctrl+C.\";}};\n $(\"file\").onchange=async()=>{const f=$(\"file\").files[0];$(\"file\").value=\"\";if(!f||busy)return;busy=true;controls();let url=null;try{if(![\"image/jpeg\",\"image/png\",\"image/webp\"].includes(f.type)||f.size>10485760||!f.size)throw Error(\"Kies JPEG, PNG of WebP, maximaal 10 MB.\");url=URL.createObjectURL(f);const im=new Image();im.src=url;await im.decode();const w=im.naturalWidth,h=im.naturalHeight;if(!w||!h||w*h>20000000)throw Error(\"Afbeelding te groot.\");const k=Math.min(1,1600/Math.max(w,h)),c=document.createElement(\"canvas\");c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));const ctx=c.getContext(\"2d\");ctx.fillStyle=\"#fff\";ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(im,0,0,c.width,c.height);const blob=await new Promise(r=>c.toBlob(r,\"image/jpeg\",.88));if(!blob)throw Error(\"JPEG niet gemaakt\");const bytes=stripJpegMetadata(new Uint8Array(await blob.arrayBuffer()));busy=false;await run(\"image\",bytes,\"image/jpeg\");}catch(e){$(\"msg\").textContent=e.message;}finally{if(url)URL.revokeObjectURL(url);busy=false;controls();}};\n $(\"remove\").onclick=()=>run(\"remove\");$(\"reject\").onclick=()=>run(\"reject\");$(\"approve\").onclick=()=>{if(confirm(\"Keur dit specifieke proefbeeld goed voor afgeschermde onthulling?\"))run(\"approve\");};\n window.addEventListener(\"pagehide\",clear);window.addEventListener(\"pageshow\",e=>{if(e.persisted)refresh();});clear();refresh();\n"+"</script></body></html>",{headers:{...pub17Headers(nonce),"Content-Security-Policy":pub17Headers(nonce)["Content-Security-Policy"].replace("img-src data:","img-src data: blob:")}});}


const G27_MODES=["actual","before","after","next","missed","end"];
const G27_CATALOG="galerij/v1/catalog.json";
function g27Clock(mode,now){if(mode==="actual")return now;if(mode==="before")return Date.parse(CAL18_ROUNDS[0].reveals_at)-1000;if(mode==="after")return Date.parse(CAL18_ROUNDS[0].reveals_at);if(mode==="next")return Date.parse(CAL18_ROUNDS[1].opens_at);if(mode==="missed")return Date.parse(CAL18_ROUNDS[1].reveals_at);if(mode==="end")return Date.parse("2028-01-01T00:00:00+01:00");throw Error("Ongeldige modus");}
const g27ImageKey=n=>"galerij/v1/doek-"+String(n).padStart(2,"0")+".jpg";
function g27Validate(c){return Array.isArray(c)&&c.length<=75&&c.every((x,i)=>x&&Object.keys(x).sort().join(",")==="number,publishedAt"&&Number.isInteger(x.number)&&x.number>=1&&x.number<=75&&(i===0||c[i-1].number<x.number)&&Number.isSafeInteger(x.publishedAt)&&x.publishedAt>=Date.parse(CAL18_ROUNDS[x.number-1].reveals_at));}
async function g27Read(b){const o=await b.get(G27_CATALOG);if(!o)return [];if(o.size>10000)throw Error("Catalogus te groot");const c=JSON.parse(await o.text());if(!g27Validate(c))throw Error("Ongeldige catalogus");return c;}
function g27View(mode,now,c,hasTest){
 const t=g27Clock(mode,now),sim=mode!=="actual",calendar=cal18State(t);
 const rows=CAL18_ROUNDS.map(r=>{const open=Date.parse(r.opens_at),close=Date.parse(r.closes_at),reveal=Date.parse(r.reveals_at),p=!sim&&c.find(x=>x.number===r.number&&x.publishedAt<=t),test=sim&&hasTest&&r.number===1&&t>=reveal;const visible=!!p||test;return {number:r.number,title:r.title,opens_at:r.opens_at,closes_at:r.closes_at,reveals_at:r.reveals_at,status:visible?"onthuld":t>=reveal?"niet gepubliceerd":t>=close?"atelier":t>=open?"inzendvenster gepland":"gepland",image:visible?"/beheer/galerij27/beeld/"+r.number+"?mode="+mode:null};});
 return {version:"0.27",simulation:sim,mode,serverTime:new Date(now).toISOString(),viewTime:new Date(t).toISOString(),phase:calendar.phase,current:calendar.round?.number||null,nextAt:calendar.nextAt,acceptingSubmissions:false,rounds:rows,published:rows.filter(r=>r.image).length};
}
async function g27Test(b){const r=await k26Read(b,"A");return r?.s?.finishedAt!==null&&r?.s?.publication?r.s.publication:null;}
async function g27Api(req,b,path){
 try{const mode=new URL(req.url).searchParams.get("mode")||"actual";if(!G27_MODES.includes(mode))return json({error:"Ongeldige modus"},400);
 const now=Date.now(),sim=mode!=="actual",c=sim?[]:await g27Read(b),test=sim?await g27Test(b):null,v=g27View(mode,now,c,!!test);
 if(path==="/beheer/api/galerij27")return json(v);
 const m=/^\/beheer\/galerij27\/beeld\/([1-9][0-9]?)$/.exec(path);if(!m)return json({error:"Niet gevonden"},404);const row=v.rounds.find(x=>x.number===Number(m[1]));if(!row?.image)return json({error:"Niet onthuld"},404);
 let bytes;if(sim){bytes=Uint8Array.from(atob(test),x=>x.charCodeAt(0));}else{const o=await b.get(g27ImageKey(row.number));if(!o||o.size>K22_PHOTO)return json({error:"Beeld niet beschikbaar"},404);bytes=new Uint8Array(await o.arrayBuffer());}
 if(!k22Jpeg(bytes))return json({error:"Beeld niet beschikbaar"},503);
 return new Response(bytes,{headers:{"Content-Type":"image/jpeg","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow"}});
 }catch{return json({error:"Galerijstatus niet bevestigd"},503);}
}

function g27Page(){const nonce=k26New();const css="\n:root{--ink:#293b32;--paper:#f8f1e4;--gold:#e4cda0;--muted:#665d50;--line:#cbb994;--green:#25382e}*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.65 system-ui,sans-serif}h1,h2,h3,.brand,.serif{font-family:Georgia,serif;line-height:1.15;font-weight:normal}h1{font-size:clamp(3rem,7.8vw,6.6rem);margin:.2em 0;letter-spacing:-.045em}h2{font-size:clamp(2rem,4vw,3rem);margin:0 0 .6em}h3{font-size:1.4rem;margin:.5em 0}p{margin:.65em 0}a{color:inherit}header{background:#203128;color:var(--gold);padding:1rem max(5%,calc((100% - 1120px)/2));display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap;border-bottom:1px solid #6f6a4f}nav{display:flex;gap:1.15rem;flex-wrap:wrap}nav a{text-decoration:none;font-size:.9rem}.brand{font-size:1.35rem}.hero{background:var(--green);color:var(--gold);padding:clamp(2.5rem,6vw,5.5rem) 5%;border-bottom:5px solid #ac8b52}.hero-inner{max-width:1120px;margin:auto;display:grid;grid-template-columns:1.15fr .85fr;align-items:center;gap:3rem}.hero p{max-width:610px}.eyebrow{font-size:.77rem;letter-spacing:.18em;text-transform:uppercase;font-weight:600}.lead{font-size:1.22rem;color:#f5e6ca}.button,button{display:inline-block;padding:.8rem 1.2rem;background:var(--gold);color:var(--green);border:1px solid transparent;border-radius:4px;text-decoration:none;font-weight:650;font:inherit;cursor:pointer}.button{margin:.8rem .35rem .2rem 0}.button.secondary{background:transparent;border:1px solid var(--gold);color:var(--gold)}main{max-width:1120px;margin:auto;padding:0 5%}section{padding:3.5rem 0;border-bottom:1px solid var(--line);scroll-margin-top:1rem}.panel{border:1px solid var(--line);padding:clamp(1rem,3vw,2rem);background:#fffaf0;border-radius:6px}.atelier{display:grid;grid-template-columns:1fr 1fr;gap:2rem;align-items:center}.number{font:3.6rem/1 Georgia,serif;color:#967444}.countdown{font:clamp(1.2rem,3vw,1.8rem)/1.4 Georgia,serif;color:var(--green);font-variant-numeric:tabular-nums}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:1rem}.frame{border:5px double #9b7950;min-height:180px;background:#ece1cc;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:1rem;gap:.45rem}.frame .num{font:2.1rem Georgia,serif;color:#80623d}.frame strong{font:1.05rem/1.25 Georgia,serif}.frame small{font-size:.77rem;color:#51483b}.frame img{width:100%;aspect-ratio:3/2;object-fit:contain}.frame.published{background:#fffaf0}.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:1.1rem}.steps .panel{padding:1.3rem}.muted{color:var(--muted);font-size:.9rem}.notice{border-left:3px solid #a48a55;padding:1rem;background:#eee3cf}.filter{display:flex;gap:.5rem;flex-wrap:wrap;margin:1.2rem 0}.filter button{background:transparent;border:1px solid #9b7950;font-size:.88rem;padding:.45rem .9rem}.filter button[aria-pressed=true]{background:var(--green);color:#fff3dc;border-color:var(--green)}footer{background:#203128;color:#e4cda0;padding:2.5rem 5%;font-size:.9rem}footer>div{max-width:1120px;margin:auto}button:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid #bf8c39;outline-offset:3px}progress{width:100%;accent-color:#405e49;height:.7rem}figure{margin:0}img{max-width:100%;height:auto}.skip{position:absolute;left:-9999px}.skip:focus{left:1rem;background:white;padding:1rem;z-index:9}.ornament{display:block;width:100%;max-width:440px;margin:auto}.facts{display:flex;gap:1.4rem;flex-wrap:wrap;margin-top:1.5rem}.facts div{border-top:1px solid #a99771;padding-top:.55rem;flex:1;min-width:75px}.facts b{display:block;font:2.1rem Georgia,serif}.facts span{font-size:.8rem}details{border-bottom:1px solid var(--line);padding:.9rem 0}summary{cursor:pointer;font-weight:600}[hidden]{display:none!important}@media(max-width:720px){.hero-inner,.atelier,.steps{grid-template-columns:1fr}.hero-inner{gap:1.5rem}.ornament{max-width:280px}.hero h1{font-size:clamp(3rem,12vw,4.7rem)}main{padding:0 5%}section{padding:2.5rem 0}.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}\n\n/* Visuele identiteit 1.1 */\nbody{background:radial-gradient(ellipse at 30% 0%,#fffaf0 0,transparent 58%),var(--paper)}header{gap:1.2rem}.brand{display:inline-flex;align-items:center;gap:.65rem;text-decoration:none}.mark{width:44px;height:44px;flex-shrink:0}.hero{position:relative;background:radial-gradient(ellipse at 76% 32%,#405345 0%,#25382e 55%,#1d2e25 100%);overflow:hidden}.hero:after{content:'';position:absolute;inset:10px;border:1px solid #c7ad754d;pointer-events:none}.hero-inner{position:relative;z-index:1}.hero .ornament{max-width:480px;filter:drop-shadow(0 13px 15px #101c1688)}.hero h1{font-size:clamp(3rem,7.3vw,6.1rem)}.eyebrow{letter-spacing:.14em}.button{transition:background .15s,transform .15s}.button:hover{transform:translateY(-2px);background:#f3dfb2}.button.secondary:hover{background:#ffffff12}.atelier{border-top:4px solid #a68b54;box-shadow:0 6px 22px #59482b0c}.round-heading{display:flex;align-items:center;gap:1rem}.round-heading .number{font-size:4.7rem}.round-status{border:1px solid #bba471;border-radius:20px;display:inline-block;padding:.25rem .7rem}.countdown{font-size:clamp(1.3rem,3vw,2rem)}.gallery-tools{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.8rem;margin:1.2rem 0}.gallery-tools .filter{margin:0}.gallery-tools input{font:inherit;background:#fffaf0;border:1px solid #9b7950;border-radius:4px;padding:.5rem .7rem;max-width:100%;width:18rem}.frame{position:relative;min-height:204px;box-shadow:inset 0 0 0 3px #f4e7ca,0 3px 8px #614b2910;background:linear-gradient(145deg,#f7edda,#e9dbc0);justify-content:flex-start;padding:1rem .7rem}.frame:before{content:'✧';font-size:.9rem;color:#927143}.frame.current{outline:2px solid #6c805f;outline-offset:3px}.frame .num{font-size:2.2rem}.frame .status{font-size:.67rem;text-transform:uppercase;letter-spacing:.06em;margin-top:auto}.frame .frame-link{border:1px solid #9b7950;border-radius:3px;font-size:.8rem;padding:.3rem .6rem;margin-top:auto;text-decoration:none}.steps .panel{border-top:3px solid #a68b54}.quote{text-align:center;padding:2.8rem 1rem;color:#6c5434;font:italic clamp(1.5rem,4vw,2.4rem)/1.35 Georgia,serif}.quote:before{content:'✧';display:block;font:1rem Georgia,serif;margin-bottom:1rem}.section-rule{max-width:1120px;margin:auto}.notice{border-radius:0 4px 4px 0}input:focus-visible{outline:3px solid #bf8c39;outline-offset:3px}@media(max-width:720px){.hero:after{inset:6px}.hero .ornament{max-width:360px}.round-heading .number{font-size:3.3rem}.gallery-tools input{width:100%}.frame{min-height:190px}.hero-inner{gap:1rem}.mark{width:36px;height:36px}}\n\n/* Versie 1.2 — het geïllustreerde atelier */\n.hero{padding-top:clamp(2rem,4vw,3.8rem);padding-bottom:clamp(2rem,4vw,3.8rem)}.hero-inner{grid-template-columns:1.04fr .96fr;gap:clamp(1rem,3vw,2.5rem)}.hero .ornament{width:100%;max-width:510px;max-height:590px;object-fit:contain;filter:drop-shadow(0 10px 24px #101c1680)}.hero h1{font-size:clamp(2.9rem,6.6vw,5.8rem)}.hero .button{font-weight:700}.hero .lead{font-size:clamp(1.25rem,2vw,1.65rem)}.hero-clock{margin:1.35rem 0 0;padding:.85rem 1rem;border:1px solid #bca37166;border-radius:4px;background:#15291f40;max-width:520px}.hero-clock .eyebrow{margin:0 0 .25rem;color:#ddc18d}.hero-clock time{font:1.25rem/1.35 Georgia,serif;color:#fff0cd;font-variant-numeric:tabular-nums}.hero-clock small{display:block;color:#e3d3b5;font-size:.8rem;margin-top:.25rem}.facts{margin-top:1rem}.frame{border:10px solid #98703e;border-image:linear-gradient(135deg,#d9ba80 0%,#74502c 22%,#b48c50 48%,#e0c48e 72%,#795632 100%) 1;box-shadow:inset 0 0 0 1px #87633b,inset 0 0 0 5px #f4e3bf,0 5px 12px #634d3026;padding:1.15rem .65rem;background:repeating-linear-gradient(45deg,#f3e7d1,#f3e7d1 3px,#f2e6cf 3px,#f2e6cf 4px);min-height:218px}.frame:before{content:'◇';color:#9e7a43;font-size:1.1rem}.frame .status{color:#66553e}.frame.published{background:#fffaf0}.invitation{padding:1.5rem 1.6rem;border:1px solid #c5aa76;outline:1px solid #d5c29f;outline-offset:4px;background:#f1e5cc;margin-bottom:1.6rem;display:grid;grid-template-columns:1fr auto;align-items:center;gap:1rem}.invitation h3{margin:0 0 .45rem;font-size:clamp(1.5rem,3vw,2rem)}.invitation p{margin:0}.invitation .button{background:#293b32;color:#f8e6bf;margin:0;text-align:center}.invitation .button:hover{background:#425646}@media(max-width:720px){.hero-inner{grid-template-columns:1fr}.hero .ornament{max-width:370px;max-height:none}.hero h1{font-size:clamp(2.8rem,11vw,4.6rem)}.invitation{grid-template-columns:1fr}.invitation .button{justify-self:start}.frame{min-height:205px;border-width:7px}.hero-clock{margin-top:1rem}}\n\n/* Versie 1.3: onthullingsmoment */\n.reveal-demo{display:inline-block;background:transparent;color:var(--ink);border:1px solid #a68b54;margin:.7rem 0 0;padding:.6rem 1rem}.reveal-dialog{color:var(--ink);background:#f8f1e4;border:2px solid #a78a56;border-radius:6px;padding:clamp(1rem,3vw,2rem);width:min(720px,94vw);max-height:90vh;overflow:auto;text-align:center;box-shadow:0 12px 60px #10161080}.reveal-dialog::backdrop{background:#15231be0}.reveal-dialog h2{font-size:clamp(1.7rem,4vw,2.7rem)}.reveal-top{display:flex;justify-content:space-between;align-items:center;gap:1rem;text-align:left}.close-reveal{padding:.35rem .7rem;border:1px solid #9b7950;background:transparent}.stage{position:relative;overflow:hidden;aspect-ratio:3/2;border:10px ridge #bb965d;background:#23392e;display:grid;place-items:center;isolation:isolate}.stage-image{width:100%;height:100%;object-fit:contain;position:absolute;inset:0}.stage-placeholder{font:italic clamp(1.2rem,4vw,2rem) Georgia,serif;color:#f1ddaf;max-width:80%;text-align:center}.curtain{position:absolute;inset:0;width:51%;z-index:2;background:repeating-linear-gradient(90deg,#4f1d25 0%,#8d3c42 6%,#6e292f 12%,#411820 19%);box-shadow:inset 0 -7px #b99252;transition:transform 1.4s cubic-bezier(.5,0,.2,1);pointer-events:none}.curtain.left{right:auto}.curtain.right{left:auto}.stage.open .curtain.left{transform:translateX(-104%)}.stage.open .curtain.right{transform:translateX(104%)}.stage:after{content:'';position:absolute;inset:0 0 auto;height:12px;background:#a78048;z-index:3;pointer-events:none}.reveal-actions{display:flex;justify-content:center;gap:.8rem;flex-wrap:wrap;margin:1rem 0}.reveal-actions button{background:#293b32;color:#f6e5c4}.reveal-actions a{align-self:center}.reveal-dialog .muted{margin:.5rem 0}.frame .frame-link{background:transparent;color:var(--ink);font:inherit;font-size:.8rem}.atelier-state{margin-top:1rem;padding:.8rem 1rem;background:#eee3cf;border-left:3px solid #a68b54}.atelier-state p{margin:.25rem 0}@media(prefers-reduced-motion:reduce){.curtain{transition:none}}\n";const markup="<header><span class=\"brand\">75 jaar verwondering</span><a href=\"/beheer\">Terug naar het beheerdersatelier</a></header><main><section><p class=\"eyebrow\">Afgeschermde galerijproef · 0.27</p><h1 style=\"font-size:clamp(2rem,5vw,4rem)\">75 doeken, één verhaal</h1><p>De definitieve kalender, gekoppeld aan een afzonderlijke catalogus voor goedgekeurde eindwerken. De openbare website verandert niet. In simulatie gebruiken we uitsluitend het eerder goedgekeurde proefschilderij; dat telt niet mee in de echte collectie.</p><div class=\"notice\"><label for=\"mode\">Weergave</label> <select id=\"mode\"><option value=\"actual\">Werkelijke serverkalender</option><option value=\"before\">Simulatie – vóór eerste onthulling</option><option value=\"after\">Simulatie – eerste onthulling 19.52</option><option value=\"next\">Simulatie – opening doek 02</option><option value=\"missed\">Simulatie – doek 02 zonder schilderij</option><option value=\"end\">Simulatie – einde project</option></select> <button type=\"button\" id=\"refresh\">Vernieuwen</button><p id=\"state\" role=\"status\">Status wordt opgehaald…</p><p id=\"clock\"></p></div><label for=\"progress\" id=\"progress-label\">Collectie wordt geladen</label><progress id=\"progress\" max=\"75\" value=\"0\"></progress><div class=\"gallery-tools\"><div class=\"filter\"><button type=\"button\" aria-pressed=\"true\" data-filter=\"all\">Alle 75</button><button type=\"button\" aria-pressed=\"false\" data-filter=\"published\">Onthuld</button><button type=\"button\" aria-pressed=\"false\" data-filter=\"next\">Volgende 5</button></div><input id=\"gallery-search\" type=\"search\" aria-label=\"Zoek een schilderij\" placeholder=\"Zoek thema of nummer\"></div><p id=\"empty\" hidden class=\"notice\">Geen schilderijen in deze selectie.</p><div id=\"gallery\" class=\"grid\"></div></section></main><footer><div>75 jaar verwondering · Herinneringen verdwijnen. De magie blijft.</div></footer><dialog id=\"reveal-dialog\" class=\"reveal-dialog\" aria-labelledby=\"reveal-title\"><div class=\"reveal-top\"><p class=\"eyebrow\" id=\"reveal-kicker\">Het onthullingsmoment</p><button class=\"close-reveal\" id=\"reveal-close\" type=\"button\" aria-label=\"Sluiten\">Sluiten ×</button></div><h2 id=\"reveal-title\">Een nieuw doek</h2><div class=\"stage\" id=\"reveal-stage\"><img id=\"reveal-image\" class=\"stage-image\" alt=\"\" hidden><div id=\"reveal-placeholder\" class=\"stage-placeholder\" hidden>Hier verschijnt straks een nieuw schilderij.</div><div class=\"curtain left\" aria-hidden=\"true\"></div><div class=\"curtain right\" aria-hidden=\"true\"></div></div><p id=\"reveal-description\"></p><div class=\"reveal-actions\"><button type=\"button\" id=\"reveal-open\">Open het gordijn</button><a id=\"reveal-full\" hidden target=\"_blank\" rel=\"noopener\">Bekijk op groot formaat</a></div><p class=\"muted\" id=\"reveal-note\"></p></dialog>";const script="\nconst $=id=>document.getElementById(id);let rounds=[],view=null,filter=\"all\",query=\"\",seq=0;\nconst fmt=new Intl.DateTimeFormat(\"nl-NL\",{dateStyle:\"medium\",timeStyle:\"short\",timeZone:\"Europe/Amsterdam\"});\nconst date=s=>new Date(s);const now=()=>date(view?.viewTime||0);\nconst gallery=$(\"gallery\"),revealDialog=$(\"reveal-dialog\"),stage=$(\"reveal-stage\"),revealImage=$(\"reveal-image\"),revealFull=$(\"reveal-full\");\nfunction isPublished(r){return r.status===\"onthuld\"&&typeof r.image===\"string\"&&r.image.startsWith(\"/beheer/galerij27/beeld/\")&&date(r.reveals_at)<=now();}\nfunction showReveal(r){if(!isPublished(r))return;stage.classList.remove(\"open\");revealImage.src=r.image;revealImage.alt=r.title;revealImage.hidden=false;$(\"reveal-placeholder\").hidden=true;revealFull.href=r.image;revealFull.hidden=true;$(\"reveal-kicker\").textContent=\"Doek \"+String(r.number).padStart(2,\"0\")+\" · \"+fmt.format(date(r.reveals_at));$(\"reveal-title\").textContent=r.title;$(\"reveal-description\").textContent=view.simulation?\"Fictieve onthulling – geen openbare publicatie.\":\"\";$(\"reveal-note\").textContent=\"Afgeschermde galerij\";$(\"reveal-open\").textContent=\"Open het gordijn\";revealDialog.showModal();}\nfunction closeImage(){if(revealDialog.open)revealDialog.close();revealImage.removeAttribute(\"src\");revealFull.removeAttribute(\"href\");revealImage.hidden=true;revealFull.hidden=true;}\n$(\"reveal-close\").onclick=closeImage;$(\"reveal-open\").onclick=()=>{const open=stage.classList.toggle(\"open\");$(\"reveal-open\").textContent=open?\"Sluit het gordijn\":\"Open het gordijn\";revealFull.hidden=!open;};\nfunction render(){gallery.replaceChildren();let visible=rounds;if(filter===\"published\")visible=rounds.filter(isPublished);if(filter===\"next\")visible=rounds.filter(r=>date(r.reveals_at)>now()).slice(0,5);if(query)visible=visible.filter(r=>(String(r.number).padStart(2,\"0\")+\" \"+r.title).toLocaleLowerCase(\"nl-NL\").includes(query));$(\"empty\").hidden=visible.length!==0;\n for(const r of visible){const el=document.createElement(\"article\");el.className=\"frame\"+(isPublished(r)?\" published\":\"\")+(view?.current===r.number?\" current\":\"\");const add=(tag,cls,txt)=>{const a=document.createElement(tag);if(cls)a.className=cls;a.textContent=txt;el.append(a);return a;};add(\"span\",\"num\",String(r.number).padStart(2,\"0\"));if(isPublished(r)){const img=document.createElement(\"img\");img.src=r.image;img.alt=r.title;img.loading=\"lazy\";el.append(img);}add(\"strong\",\"\",r.title);add(\"small\",\"\",fmt.format(date(r.reveals_at)));add(\"span\",\"status\",r.status);if(isPublished(r)){const b=add(\"button\",\"frame-link\",\"Onthul het schilderij\");b.type=\"button\";b.onclick=()=>showReveal(r);}gallery.append(el);}\n $(\"progress\").value=rounds.filter(isPublished).length;$(\"progress-label\").textContent=view?(view.simulation?\"SIMULATIE · \":\"\")+rounds.filter(isPublished).length+\" van 75 schilderijen onthuld\":\"Status niet bevestigd\";}\nasync function refresh(){const id=++seq,mode=$(\"mode\").value;closeImage();view=null;rounds=[];render();$(\"state\").textContent=\"Serverstatus wordt opgehaald…\";$(\"clock\").textContent=\"\";try{const r=await fetch(\"/beheer/api/galerij27?mode=\"+encodeURIComponent(mode),{headers:{\"X-Atelier-Request\":\"1\"},cache:\"no-store\",credentials:\"same-origin\",redirect:\"error\"});if(!r.ok)throw Error();const v=await r.json();if(v.version!==\"0.27\"||v.mode!==mode||v.acceptingSubmissions!==false||!Array.isArray(v.rounds)||v.rounds.length!==75)throw Error();if(id!==seq)return;view=v;rounds=v.rounds;$(\"state\").textContent=(v.simulation?\"SIMULATIE · \":\"WERKELIJKE KALENDER · \")+(v.current?\"Doek \"+String(v.current).padStart(2,\"0\")+\" – \"+rounds[v.current-1].title:\"Alle rondes afgelopen\")+\" · \"+v.phase+\" · Echte inzendingen gesloten\";$(\"clock\").textContent=\"Weergavetijd \"+fmt.format(date(v.viewTime))+(v.nextAt?\" · Volgend moment \"+fmt.format(date(v.nextAt)):\"\");render();}catch{if(id===seq){$(\"state\").textContent=\"Serverstatus niet bevestigd. Vernieuw de pagina.\";}}}\n$(\"mode\").onchange=refresh;$(\"refresh\").onclick=refresh;document.querySelectorAll(\"[data-filter]\").forEach(b=>b.onclick=()=>{filter=b.dataset.filter;document.querySelectorAll(\"[data-filter]\").forEach(x=>x.setAttribute(\"aria-pressed\",String(x===b)));render();});$(\"gallery-search\").oninput=e=>{query=e.target.value.trim().toLocaleLowerCase(\"nl-NL\");render();};setInterval(()=>{if($(\"mode\").value===\"actual\"&&!revealDialog.open)refresh();},60000);refresh();\n";return new Response("<!doctype html><html lang=\"nl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Galerijproef 0.27</title><style nonce=\""+nonce+"\">"+css+"</style></head><body>"+markup+"<script nonce=\""+nonce+"\">"+script+"</script></body></html>",{headers:{...pub17Headers(nonce),"Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'","X-Robots-Tag":"noindex, nofollow"}});}


const P29_SLOTS=["A","B"],P29_TTL=5*60000;
const p29Key=slot=>"proef/v29/publicatie-"+slot+".json";
const p29Fail=(error,status=409)=>({error,status});
function p29Valid(s){
 if(!s||Object.keys(s).sort().join(",")!=="approved,draft,finishedAt,published,revealAt,revision,slot,startedAt"||!P29_SLOTS.includes(s.slot)||!k26Id(s.revision)||!Number.isSafeInteger(s.startedAt)||s.startedAt<=0||s.revealAt!==s.startedAt+P29_TTL||typeof s.approved!=="boolean")return false;
 if(s.finishedAt===null)return k26Art(s.draft)&&s.published===null;
 return Number.isSafeInteger(s.finishedAt)&&s.finishedAt>=s.revealAt&&s.draft===null&&s.approved===false&&(s.published===null||k26Art(s.published));
}
function p29Mut(s,slot,now,action,rev,art,newRev){
 if(!P29_SLOTS.includes(slot))return p29Fail("Ongeldig proefslot",400);
 if(action==="finish"){
  if(!s||s.finishedAt!==null||now<s.revealAt)return {unchanged:true};
  return {state:{...s,revision:newRev,draft:null,approved:false,finishedAt:now,published:s.approved?s.draft:null}};
 }
 if(action==="start"){
  if(s)return p29Fail("Proefslot al gebruikt");
  if(!k26Art(art))return p29Fail("Eerder goedgekeurd proefschilderij niet beschikbaar",503);
  return {state:{slot,revision:newRev,startedAt:now,revealAt:now+P29_TTL,approved:false,draft:art,finishedAt:null,published:null}};
 }
 if(!s||s.finishedAt!==null||now>=s.revealAt)return p29Fail("Proefvenster gesloten");
 if(s.revision!==rev)return p29Fail("Status gewijzigd; vernieuw en beoordeel opnieuw");
 if(action==="approve"||action==="revoke")return {state:{...s,revision:newRev,approved:action==="approve"}};
 return p29Fail("Niet gevonden",404);
}
async function p29Read(b,slot){
 if(!P29_SLOTS.includes(slot))throw Error("Ongeldig slot");
 const o=await b.get(p29Key(slot));if(!o)return null;
 if(!o.etag||o.size>2800000)throw Error("Ongeldige proefstatus");
 const s=JSON.parse(await o.text());if(!p29Valid(s)||s.slot!==slot)throw Error("Ongeldige proefstatus");
 return {s,etag:o.etag};
}
async function p29Change(b,slot,action,rev=null,art=null,clock=Date.now){
 for(let attempt=0;attempt<5;attempt++){
  const old=await p29Read(b,slot),r=p29Mut(old?.s||null,slot,clock(),action,rev,art,k26New());
  if(!r.state)return r;
  if(!p29Valid(r.state))throw Error("Ongeldige proefstatus");
  const saved=await b.put(p29Key(slot),JSON.stringify(r.state),{onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
  if(saved)return {ok:true};
 }
 return p29Fail("Gelijktijdige wijziging; vernieuw");
}
async function p29Cron(b,clock=Date.now){
 const results=await Promise.allSettled(P29_SLOTS.map(async slot=>{const r=await p29Change(b,slot,"finish",null,null,clock);if(r.error)throw Error("Afhandeling niet bevestigd");}));
 if(results.some(r=>r.status==="rejected"))throw Error("Publicatieproef niet afgehandeld");
}
function p29Visible(s,now){return !!(s&&s.finishedAt!==null&&s.published&&now>=s.revealAt&&now>=s.finishedAt);}
function p29View(s,slot,now){
 return {slot,revision:s?.revision||null,phase:!s?"niet gestart":s.finishedAt!==null?"afgerond":now>=s.revealAt?"afhandeling":"voorbereiding",revealAt:s?.revealAt||null,finishedAt:s?.finishedAt||null,approved:!!s?.approved,draftStored:!!s?.draft,published:p29Visible(s,now),image:p29Visible(s,now)?"/beheer/publicatie29/beeld/"+slot:null};
}
async function p29Api(req,b,path,method){
 try{
 if(new URL(req.url).search)return json({error:"Geen parameters toegestaan"},400);
 if(path==="/beheer/api/publicatie29"&&method==="GET"){
  const now=Date.now(),a=await Promise.all(P29_SLOTS.map(s=>p29Read(b,s))),catalog=await g27Read(b);
  return json({version:"0.29",serverTime:now,acceptingSubmissions:false,realPublished:g28Catalog(catalog,now).length,slots:a.map((x,i)=>p29View(x?.s,P29_SLOTS[i],now))});
 }
 const m=/^\/beheer\/api\/publicatie29\/([AB])\/(start|approve|revoke)$/.exec(path);
 if(!m||method!=="POST")return json({error:"Niet gevonden of methode niet toegestaan"},404);
 if(!(await k26EmptyBody(req)))return json({error:"Onverwachte aanvraaginhoud"},400);
 const [,slot,action]=m,rev=req.headers.get("X-K29-Revision");
 if(action!=="start"&&!k26Id(rev))return json({error:"Vernieuw de status"},400);
 const art=action==="start"?await g27Test(b):null;
 const result=await p29Change(b,slot,action,rev,art);
 return result.error?json({error:result.error},result.status):json({ok:true});
 }catch{return json({error:"Publicatieproef niet bevestigd"},503);}
}
async function p29Image(req,b,path){
 try{
 if(new URL(req.url).search)return json({error:"Geen parameters toegestaan"},400);
 const m=/^\/beheer\/publicatie29\/(beeld|concept)\/([AB])$/.exec(path);if(!m)return json({error:"Niet gevonden"},404);
 const [,kind,slot]=m,s=(await p29Read(b,slot))?.s,now=Date.now();
 const art=kind==="beeld"?(p29Visible(s,now)?s.published:null):(s&&s.finishedAt===null&&now<s.revealAt?s.draft:null);
 if(!art||!k26Art(art))return json({error:"Beeld niet beschikbaar"},404);
 return new Response(Uint8Array.from(atob(art),c=>c.charCodeAt(0)),{headers:{"Content-Type":"image/jpeg","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow","Referrer-Policy":"no-referrer"}});
 }catch{return json({error:"Beeld niet beschikbaar"},503);}
}

function p29Page(){const nonce=k26New(),markup="<header>75 jaar verwondering</header><main><h1>Publicatiesysteem – proef 0.29</h1><p>Afgeschermde eenmalige serverproef met het eerder goedgekeurde fictieve schilderij. De echte kalender, collectie en homepage blijven ongewijzigd. Beide slots gebruiken afzonderlijke proefopslag; er worden geen echte inzendingen verwerkt.</p><section class=\"panel\"><p id=\"status\" role=\"status\">Status wordt opgehaald…</p><button id=\"refresh\" type=\"button\">Vernieuwen</button><p id=\"message\" role=\"status\"></p></section><div id=\"slots\"></div><p><a href=\"/beheer/galerij27\">Naar galerijproef 0.27</a> · <a href=\"/beheer\">Terug naar beheerdersatelier</a></p></main><footer>Herinneringen verdwijnen. De magie blijft.</footer>",script="\nconst $=id=>document.getElementById(id);\nconst fmt=new Intl.DateTimeFormat(\"nl-NL\",{dateStyle:\"short\",timeStyle:\"medium\",timeZone:\"Europe/Amsterdam\"});\nlet busy=false,view=null;\nconst el=(tag,text,parent)=>{const a=document.createElement(tag);if(text)a.textContent=text;parent.append(a);return a;};\nconst btn=(parent,label,fn,disabled=false)=>{const b=el(\"button\",label,parent);b.type=\"button\";b.disabled=disabled;b.onclick=fn;return b;};\nasync function request(path,method=\"GET\",rev=null){\n const headers={\"X-Atelier-Request\":\"1\"};if(rev)headers[\"X-K29-Revision\"]=rev;\n const r=await fetch(path,{method,headers,cache:\"no-store\",credentials:\"same-origin\",redirect:\"error\"});const v=await r.json();if(!r.ok)throw Error(v.error||\"HTTP \"+r.status);return v;\n}\nasync function change(s,action){\n if(busy)return;\n if(action===\"approve\"&&!confirm(\"Keur uitsluitend dit fictieve proefschilderij goed?\"))return;\n busy=true;render();try{await request(\"/beheer/api/publicatie29/\"+s.slot+\"/\"+action,\"POST\",action===\"start\"?null:s.revision);$(\"message\").textContent=\"Handeling bevestigd.\";}catch(e){$(\"message\").textContent=e.message;}finally{busy=false;await refresh();}\n}\nasync function check(s){\n try{const r=await fetch(\"/beheer/publicatie29/beeld/\"+s.slot,{cache:\"no-store\",credentials:\"same-origin\",redirect:\"error\"});$(\"message\").textContent=\"Proef \"+s.slot+\" – onthullingsroute: HTTP \"+r.status+(r.status===404?\" (beeld afgeschermd)\":r.status===200?\" (beeld beschikbaar)\":\" (controle niet bevestigd)\");if(r.body)await r.body.cancel();}catch{$(\"message\").textContent=\"Beeldtoegang niet bevestigd.\";}\n}\nfunction render(){\n $(\"slots\").replaceChildren();$(\"refresh\").disabled=busy;if(!view)return;\n for(const s of view.slots){\n const card=el(\"section\",\"\",$(\"slots\"));card.className=\"panel\";\n el(\"h2\",\"Proef \"+s.slot+(s.slot===\"A\"?\" – met goedkeuring\":\" – zonder goedkeuring\"),card);\n el(\"p\",\"Status: \"+s.phase+\" · \"+(s.approved?\"Goedgekeurd\":\"Niet goedgekeurd\"),card);\n if(s.revealAt)el(\"p\",\"Geplande onthulling: \"+fmt.format(new Date(s.revealAt))+(s.finishedAt?\" · Afgehandeld: \"+fmt.format(new Date(s.finishedAt)):\"\"),card);\n el(\"p\",\"Concept in actieve opslag: \"+(s.draftStored?\"1\":\"0\")+\" · Onthulde schilderijen: \"+(s.published?\"1\":\"0\"),card);\n if(s.phase===\"niet gestart\")btn(card,\"Zet proefschilderij klaar (5 minuten)\",()=>change(s,\"start\"),busy);\n if(s.phase===\"voorbereiding\"){\n const image=el(\"img\",\"\",card);image.src=\"/beheer/publicatie29/concept/\"+s.slot;image.alt=\"Fictief proefschilderij ter beoordeling\";\n btn(card,\"Keur schilderij goed\",()=>change(s,\"approve\"),busy||s.approved);\n btn(card,\"Trek goedkeuring in\",()=>change(s,\"revoke\"),busy||!s.approved);\n }\n if(s.phase===\"afgerond\"){\n el(\"h3\",s.published?\"Schilderij onthuld in de afgeschermde proefgalerij\":\"Geen schilderij gepubliceerd\",card);\n if(s.published){const image=el(\"img\",\"\",card);image.src=s.image;image.alt=\"Onthuld fictief schilderij\";}\n }\n btn(card,\"Controleer onthullingsroute\",()=>check(s),busy);\n }\n}\nasync function refresh(){if(busy)return;busy=true;render();try{const v=await request(\"/beheer/api/publicatie29\");if(v.version!==\"0.29\"||v.acceptingSubmissions!==false||!Array.isArray(v.slots)||v.slots.length!==2)throw Error(\"Ongeldige status\");view=v;$(\"status\").textContent=\"Serververbinding actief · Echte collectie: \"+v.realPublished+\" van 75 · Inzendingen gesloten. Servertijd: \"+fmt.format(new Date(v.serverTime));}catch(e){view=null;$(\"status\").textContent=\"Serverstatus niet bevestigd: \"+e.message;}finally{busy=false;render();}}\n$(\"refresh\").onclick=refresh;refresh();\n";const headers=pub17Headers(nonce);headers["Content-Security-Policy"]=headers["Content-Security-Policy"].replace("img-src data:","img-src 'self'");return new Response("<!doctype html><html lang=\"nl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Publicatieproef 0.29</title><style nonce=\""+nonce+"\">"+PUB17_STYLE+" img{display:block;margin:1rem 0} </style></head><body>"+markup+"<script nonce=\""+nonce+"\">"+script+"</script></body></html>",{headers});}


const A30_PREFIX="atelier/v1/concept/";
const a30Key=n=>A30_PREFIX+String(n).padStart(2,"0")+".json";
const a30Enabled=env=>env.ATELIER_PUBLICATION_ENABLED==="true";
const a30Round=n=>Number.isInteger(n)&&n>=1&&n<=75?CAL18_ROUNDS[n-1]:null;
const a30Window=(r,t)=>!!r&&t>=Date.parse(r.closes_at)&&t<Date.parse(r.reveals_at);
function draftWindow(round,now) {
  return round?.number===1 && now>=Date.parse(round.opens_at) && now<Date.parse(round.reveals_at);
}
const a30Motifs=x=>Array.isArray(x)&&x.length>=1&&x.length<=12&&x.every(s=>typeof s==="string"&&s===s.trim()&&s.length>=2&&s.length<=100&&!/[\u0000-\u001f\u007f<>]/.test(s))&&new Set(x).size===x.length;
function a30Valid(s,n){
 return !!s&&Object.keys(s).sort().join(",")==="approved,art,motifs,number,revision"&&s.number===n&&!!a30Round(n)&&k26Id(s.revision)&&a30Motifs(s.motifs)&&(s.art===null||k26Art(s.art))&&typeof s.approved==="boolean"&&(!s.approved||s.art!==null);
}
function a30Mut(s,n,now,action,arg,rev,newRev){
 if(!a30Window(a30Round(n),now) && !(draftWindow(a30Round(n),now) && ["motifs","image","remove"].includes(action)))return k26Err("Buiten de atelierfase");
 if((s?.revision||null)!==rev)return k26Err("Status gewijzigd; vernieuw");
 if(action==="motifs"){
  if(!a30Motifs(arg))return k26Err("Gebruik 1–12 korte, unieke algemene motieven",400);
  if(s&&JSON.stringify(arg)===JSON.stringify(s.motifs))return {unchanged:true};
  return {state:{number:n,revision:newRev,motifs:arg,art:null,approved:false}};
 }
 if(!s)return k26Err("Bewaar eerst de motieven");
 if(action==="image"){if(!k26Art(arg))return k26Err("Ongeldig JPEG",400);return {state:{...s,revision:newRev,art:arg,approved:false}};}
 if(action==="remove")return {state:{...s,revision:newRev,art:null,approved:false}};
 if(action==="approve"){if(!s.art)return k26Err("Geen schilderij");return {state:{...s,revision:newRev,approved:true}};}
 if(action==="revoke")return {state:{...s,revision:newRev,approved:false}};
 return k26Err("Onbekende handeling",404);
}
async function a30Read(b,n){
 const o=await b.get(a30Key(n));if(!o)return null;
 if(!o.etag||o.size>2800000)throw Error("Ongeldige conceptopslag");
 const s=JSON.parse(await o.text());if(!a30Valid(s,n))throw Error("Ongeldig concept");
 return {s,etag:o.etag};
}
async function a30Change(b,n,action,arg,rev,clock=Date.now){
 for(let i=0;i<5;i++){
  const old=await a30Read(b,n),r=a30Mut(old?.s||null,n,clock(),action,arg,rev,k26New());if(!r.state)return r;
  if(!a30Valid(r.state,n))throw Error("Ongeldig concept");
  const saved=await b.put(a30Key(n),JSON.stringify(r.state),{onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
  if(saved)return {ok:true};
 }
 return k26Err("Gelijktijdige wijziging");
}
function a30Prompt(r,m){
 return "Maak één origineel nostalgisch sprookjesachtig digitaal schilderij, liggend 3:2, met fijn penwerk, zachte aquarel en gouache, warme gouden lichtaccenten, gedempte aardetinten en subtiele papierstructuur. Thema: "+r.title+". Combineer uitsluitend deze algemene motieven in één samenhangende scène: "+m.join(", ")+". Geen herkenbare personen, namen, logo’s, tekst, watermerken, bestaande personages of letterlijke kopieën van foto’s. Geen kader of passe-partout.";
}
async function a30CatalogRead(b){
 const o=await b.get(G27_CATALOG);if(!o)return {c:[],etag:null};
 if(!o.etag||o.size>10000)throw Error("Ongeldige catalogus");
 const c=JSON.parse(await o.text());if(!g27Validate(c))throw Error("Ongeldige catalogus");return {c,etag:o.etag};
}
function a30Bytes(x){return Uint8Array.from(atob(x),c=>c.charCodeAt(0));}
function a30Same(a,b){return a.length===b.length&&a.every((v,i)=>v===b[i]);}
// Only a reviewed final work is written to the public namespace. Image first, catalogue second.
// Retry after interruption: identical image and catalogue record are idempotent.
async function a30Publish(b,n,s,now){
 const r=a30Round(n);if(!r||!a30Valid(s,n)||!s.approved||now<Date.parse(r.reveals_at))throw Error("Publicatie niet toegestaan");
 const bytes=a30Bytes(s.art),key=g27ImageKey(n);
 await b.put(key,bytes,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"image/jpeg"}});
 const o=await b.get(key);
 if(!o||o.size!==bytes.length||!a30Same(bytes,new Uint8Array(await o.arrayBuffer())))throw Error("Afwijkend eindbeeld");
 for(let i=0;i<5;i++){
  const {c,etag}=await a30CatalogRead(b);if(c.some(x=>x.number===n))return;
  const next=[...c,{number:n,publishedAt:now}].sort((a,b)=>a.number-b.number);
  if(!g27Validate(next))throw Error("Ongeldige catalogus");
  if(await b.put(G27_CATALOG,JSON.stringify(next),{onlyIf:etag?{etagMatches:etag}:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}}))return;
 }
 throw Error("Catalogus niet bevestigd");
}
async function a30Finish(b,n,now){
 const r=a30Round(n);if(!r||now<Date.parse(r.reveals_at))return;
 const old=await a30Read(b,n);if(!old)return;
 if(old.s.approved)await a30Publish(b,n,old.s,now);
 await b.delete(a30Key(n));
 if(await b.head(a30Key(n)))throw Error("Concept niet verwijderd");
}
async function a30Cron(env,clock=Date.now){
 if(!a30Enabled(env))return;
 const b=env.ATELIER_BUCKET,now=clock(),p=await b.list({prefix:A30_PREFIX,limit:100});
 if(p.truncated)throw Error("Onverwachte conceptlijst");
 let count=0;for(const o of p.objects){const m=/^atelier\/v1\/concept\/([0-9]{2})\.json$/.exec(o.key);if(!m||!a30Round(Number(m[1])))throw Error("Ongeldige conceptsleutel");const n=Number(m[1]);if(now>=Date.parse(a30Round(n).reveals_at)&&count++<3)await a30Finish(b,n,now);}
}
async function a30Api(req,env,path,method){
 try{
 if(new URL(req.url).search)return json({error:"Geen parameters toegestaan"},400);
 const b=env.ATELIER_BUCKET,now=Date.now(),cal=cal18State(now),r=cal.round,enabled=a30Enabled(env);
 if(path==="/beheer/api/atelier30"&&method==="GET"){
  const c=await g27Read(b),old=r?await a30Read(b,r.number):null,s=old?.s||null;
  const mayApprove=enabled&&a30Window(r,now),editing=mayApprove||draftWindow(r,now);
  return json({version:"0.30",serverTime:now,phase:cal.phase,round:r,nextAt:cal.nextAt,acceptingSubmissions:false,publicationEnabled:enabled,mayApprove,editing,published:g28Catalog(c,now).length,concept:editing&&s?{revision:s.revision,motifs:s.motifs,art:s.art,approved:s.approved,prompt:a30Prompt(r,s.motifs)}:null});
 }
 const m=/^\/beheer\/api\/atelier30\/([1-9][0-9]?)\/(motifs|image|remove|approve|revoke)$/.exec(path);
 if(!m||method!=="POST")return json({error:"Niet gevonden"},404);
 const n=Number(m[1]),action=m[2];
 const draftOnly=draftWindow(r,now)&&["motifs","image","remove"].includes(action);
 if(!enabled&&!draftOnly)return json({error:"Definitieve publicatie nog niet geactiveerd"},403);
 if(!r||r.number!==n||(!a30Window(r,now)&&!draftOnly))return json({error:"Buiten de atelierfase"},409);
 const header=req.headers.get("X-A30-Revision"),rev=header==="new"?null:header;
 if(header!=="new"&&!k26Id(rev))return json({error:"Vernieuw de status"},400);
 let arg=null;
 if(action==="motifs"){
  if(req.headers.get("Content-Type")!=="application/json")return json({error:"Ongeldig formaat"},415);
  try{arg=JSON.parse(new TextDecoder().decode(await k26Body(req,8192)));}catch{return json({error:"Ongeldige motieven"},400);}
 }else if(action==="image"){
  if(req.headers.get("Content-Type")!=="image/jpeg")return json({error:"Kies JPEG"},415);
  try{const bytes=await k26Body(req,K22_PHOTO);if(!k22Jpeg(bytes))return json({error:"JPEG-structuur, afmetingen of metadata niet toegestaan"},400);arg=k22B64(bytes);}catch{return json({error:"Ongeldig beeld"},400);}
 }else if(!(await k26EmptyBody(req)))return json({error:"Onverwachte aanvraaginhoud"},400);
 const result=await a30Change(b,n,action,arg,rev);return result.error?json({error:result.error},result.status):json({ok:true});
 }catch{return json({error:"Atelierstatus niet bevestigd"},503);}
}

function a30Page(){const nonce=k26New(),markup="<header>75 jaar verwondering</header><main><h1>Het beheerdersatelier</h1><p>Versie 0.38 · Centrale beheeromgeving. Bewaar hier het conceptschilderij. Goedkeuring voor onthulling is mogelijk tijdens de atelierfase na sluiting van de inzendingen, zodra publicatie is ingeschakeld.</p><section class=\"panel\"><h2>De actuele schilderronde</h2><p id=\"status\" role=\"status\">Serverstatus ophalen…</p><p id=\"round\"></p><p id=\"dates\"></p><p id=\"collection\"></p><button id=\"refresh\">Vernieuwen</button><p id=\"message\" role=\"status\"></p></section><section class=\"panel\"><h2>01 · Herinneringen</h2><p><a id=\"current-intake\" hidden>Bekijk bijdragen voor het actuele doek</a></p><p><a href=\"/beheer/ontvangst34\">Open de afgeschermde proef</a>. Deze koppeling is in voorbereiding. Gebruik tot die tijd uitsluitend het afgeschermde proeftheater.</p><a href=\"/beheer/formulierkoppeling\">Eerdere formulierkoppelproef</a><p><a href=\"/beheer/herinneringen31\">Nieuwe ontvangstproef 0.31</a></p><p><a href=\"/beheer/keten32\">Integrale ketenproef 0.32</a></p></section><section class=\"panel\"><h2>02 · Schilderopdracht</h2><p>Noteer alleen algemene, niet-herleidbare motieven (één per regel, maximaal 12). Geen verhalen, namen, adressen of foto's naar ChatGPT. Controleer de opdracht zelf.</p><label for=\"motifs\">Algemene motieven</label><textarea id=\"motifs\" rows=\"5\" disabled></textarea><button id=\"save\" disabled>Bewaar motieven</button><label for=\"prompt\">Opdracht voor ChatGPT</label><textarea id=\"prompt\" rows=\"6\" readonly></textarea><button id=\"copy\" disabled>Kopieer opdracht</button></section><section class=\"panel\"><h2>03 · Kunstwerk en goedkeuring</h2><p>Maak het schilderij handmatig. Laad uitsluitend een nieuw kunstwerk in zonder herkenbare personen, logo's of persoonsgegevens. Het beeld wordt lokaal opnieuw gecodeerd naar JPEG van maximaal 1600 pixels. Controleer de afbeelding vóór goedkeuring.</p><input type=\"file\" id=\"file\" accept=\"image/jpeg,image/png,image/webp\" disabled><img id=\"image\" alt=\"Conceptschilderij\" hidden><p id=\"approval\">Nog niet beschikbaar.</p><button id=\"remove\" disabled>Verwerp schilderij</button><button id=\"approve\" disabled>Keur schilderij goed</button><button id=\"revoke\" disabled>Trek goedkeuring in</button></section><section class=\"panel\"><h2>04 · Onthulling en opschoning</h2><p>Na activering verwerkt de server het goedgekeurde eindbeeld vanaf de geplande onthulling. Het concept wordt daarna gewist. Opschoning van bronbijdragen is per ronde voorbereid en moet nog in Cloudflare worden getest.</p><p><a href=\"/beheer/publicatie29\">Resultaten publicatieproef 0.29</a></p><p><a href=\"/beheer/galerij27\">Afgeschermde galerij</a></p><p><a href=\"https://75jaarverwondering.nl/galerij-websiteproef.html#galerij\">Voorvertoning website</a></p></section><p><a href=\"/beheer\">Terug naar de eerdere beheerproeven</a></p></main><footer>Herinneringen verdwijnen. De magie blijft.</footer>",script="\nconst K22_PHOTO=2000000;\nfunction k22Jpeg(b){\n if(b.length<20||b.length>K22_PHOTO||b[0]!==255||b[1]!==216)return false;\n let i=2,sof=false,scan=false,entropy=false,app=false,scans=0,markers=0;\n while(i<b.length){\n  if(entropy){while(i<b.length&&b[i]!==255)i++;if(i>=b.length)return false;}\n  if(b[i++]!==255)return false;while(i<b.length&&b[i]===255)i++;if(i>=b.length)return false;\n  const m=b[i++];if(entropy&&(m===0||(m>=208&&m<=215)))continue;\n  entropy=false;if(++markers>512)return false;\n  if(m===217)return sof&&scan&&i===b.length;\n  if(![192,194,196,219,221,218,224].includes(m)||i+2>b.length)return false;\n  const n=b[i]*256+b[i+1],e=i+n;if(n<2||e>b.length)return false;\n  if(m===224){if(app||sof||n!==16||String.fromCharCode(...b.slice(i+2,i+7))!==\"JFIF\\0\"||b[i+14]!==0||b[i+15]!==0)return false;app=true;}\n  if(m===192||m===194){if(sof||n<8||b[i+2]!==8)return false;const h=b[i+3]*256+b[i+4],w=b[i+5]*256+b[i+6],c=b[i+7];if(!w||!h||w>1600||h>1600||![1,3].includes(c)||n!==8+3*c)return false;sof=true;}\n  if(m===218){if(!sof||n<6||++scans>32)return false;const c=b[i+2];if(c<1||c>3||n!==6+2*c)return false;scan=true;entropy=true;}\n  i=e;\n }\n return false;\n}\nfunction stripJpegMetadata(b){\n if(b.length<20||b.length>2000000||b[0]!==255||b[1]!==216)throw Error('De bewerkte JPEG is ongeldig.');\n const parts=[b.subarray(0,2)];let i=2,keep=2,entropy=false,markers=0;\n while(i<b.length){\n  if(entropy){while(i<b.length&&b[i]!==255)i++;if(i>=b.length)break;}\n  const start=i;if(b[i++]!==255)break;while(i<b.length&&b[i]===255)i++;if(i>=b.length)break;\n  const m=b[i++];if(entropy&&(m===0||(m>=208&&m<=215)))continue;\n  entropy=false;if(++markers>512)break;\n  if(m===217){if(i!==b.length)break;parts.push(b.subarray(keep,i));const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let pos=0;for(const p of parts){out.set(p,pos);pos+=p.length;}if(!k22Jpeg(out))throw Error('De bewerkte JPEG voldoet niet aan de veilige bestandsstructuur.');return out;}\n  if(i+2>b.length)break;const n=b[i]*256+b[i+1],e=i+n;if(n<2||e>b.length)break;\n  if((m>=224&&m<=239)||m===254){parts.push(b.subarray(keep,start));keep=e;}\n  else if(![192,194,196,219,221,218].includes(m))break;\n  if(m===218)entropy=true;i=e;\n }\n throw Error('De bewerkte JPEG voldoet niet aan de veilige bestandsstructuur.');\n}\nconst $=id=>document.getElementById(id);\nconst fmt=new Intl.DateTimeFormat(\"nl-NL\",{dateStyle:\"long\",timeStyle:\"short\",timeZone:\"Europe/Amsterdam\"});\nlet view=null,busy=false;\nconst when=x=>fmt.format(new Date(x));\nasync function req(path,method=\"GET\",body=null,type=null,rev=null){\n const headers={\"X-Atelier-Request\":\"1\"};if(type)headers[\"Content-Type\"]=type;if(rev!==null)headers[\"X-A30-Revision\"]=rev;\n const r=await fetch(path,{method,headers,body,credentials:\"same-origin\",cache:\"no-store\",redirect:\"error\"});const v=await r.json();if(!r.ok)throw Error(v.error||\"HTTP \"+r.status);return v;\n}\nfunction render(){\n const s=view?.concept,edit=!!view?.editing&&!busy,r=view?.round;\n $(\"status\").textContent=view?(view.publicationEnabled?\"Publicatiefunctie actief\":\"Definitieve publicatie geblokkeerd\")+\" · \"+(view.editing?\"Conceptbewerking beschikbaar\":view.phase):\"Serverstatus niet bevestigd\";\n $(\"round\").textContent=r?\"Doek \"+String(r.number).padStart(2,\"0\")+\" van 75 – \"+r.title:\"Geen actieve ronde\";\n $(\"current-intake\").hidden=!r;if(r)$(\"current-intake\").href=\"/beheer/doek\"+String(r.number).padStart(2,\"0\");else $(\"current-intake\").removeAttribute(\"href\");\n $(\"dates\").textContent=r?\"Opening: \"+when(r.opens_at)+\" · Sluiting: \"+when(r.closes_at)+\" · Onthulling: \"+when(r.reveals_at):\"\";\n $(\"collection\").textContent=view?view.published+\" van 75 schilderijen gepubliceerd · Servertijd: \"+when(view.serverTime):\"\";\n $(\"refresh\").disabled=busy;$(\"motifs\").disabled=!edit;$(\"save\").disabled=!edit;$(\"prompt\").value=s?.prompt||\"\";$(\"copy\").disabled=!edit||!s?.prompt;\n $(\"file\").disabled=!edit||!s?.motifs?.length;$(\"remove\").disabled=!edit||!s?.art;$(\"approve\").disabled=!edit||!view?.mayApprove||!s?.art||s?.approved;$(\"revoke\").disabled=!edit||!view?.mayApprove||!s?.approved;\n $(\"image\").hidden=!s?.art;if(s?.art)$(\"image\").src=\"data:image/jpeg;base64,\"+s.art;else $(\"image\").removeAttribute(\"src\");\n $(\"approval\").textContent=s?.approved?\"Goedgekeurd voor geplande onthulling.\":s?.art?\"Nog niet goedgekeurd.\":\"Geen conceptschilderij beschikbaar.\";\n}\nasync function refresh(){if(busy)return;busy=true;render();try{const v=await req(\"/beheer/api/atelier30\");if(v.version!==\"0.30\"||v.acceptingSubmissions!==false)throw Error(\"Ongeldige status\");view=v;$(\"motifs\").value=v.concept?.motifs?.join(\"\\n\")||\"\";}catch(e){view=null;$(\"motifs\").value=\"\";$(\"message\").textContent=e.message;}finally{busy=false;render();}}\nasync function change(action,body=null,type=null){if(busy||!view?.editing)return;busy=true;render();try{await req(\"/beheer/api/atelier30/\"+view.round.number+\"/\"+action,\"POST\",body,type,view.concept?.revision||\"new\");$(\"message\").textContent=\"Handeling bevestigd.\";}catch(e){$(\"message\").textContent=e.message;}finally{busy=false;await refresh();}}\n$(\"refresh\").onclick=()=>{if(!$(\"motifs\").disabled&&$(\"motifs\").value!==(view?.concept?.motifs?.join(\"\\n\")||\"\")&&!confirm(\"Niet opgeslagen motieven verwerpen?\"))return;refresh();};\n$(\"save\").onclick=()=>{if(view?.concept?.art&&!confirm(\"Bij gewijzigde motieven wordt het concept en de goedkeuring verwijderd. Doorgaan?\"))return;change(\"motifs\",JSON.stringify($(\"motifs\").value.split(\"\\n\").map(x=>x.trim()).filter(Boolean)),\"application/json\");};\n$(\"copy\").onclick=async()=>{try{await navigator.clipboard.writeText($(\"prompt\").value);$(\"message\").textContent=\"Opdracht gekopieerd.\";}catch{$(\"prompt\").select();$(\"message\").textContent=\"Kopieer de geselecteerde opdracht handmatig.\";}};\n$(\"remove\").onclick=()=>{if(confirm(\"Conceptschilderij verwerpen?\"))change(\"remove\");};\n$(\"approve\").onclick=()=>{if($(\"motifs\").value!==(view?.concept?.motifs?.join(\"\\n\")||\"\")){$(\"message\").textContent=\"Bewaar eerst gewijzigde motieven of vernieuw.\";return;}if(confirm(\"Bevestig dat dit eindwerk geschikt is voor openbare publicatie, geen persoonsgegevens bevat en je het mag publiceren.\"))change(\"approve\");};\n$(\"revoke\").onclick=()=>change(\"revoke\");\n$(\"file\").onchange=async()=>{const f=$(\"file\").files[0];$(\"file\").value=\"\";if(!f||busy||!view?.editing)return;if(view?.concept?.art&&!confirm(\"Vervang het bestaande concept en trek de goedkeuring in?\"))return;const revision=view?.concept?.revision;busy=true;render();let bitmap;try{if(![\"image/jpeg\",\"image/png\",\"image/webp\"].includes(f.type)||f.size>10000000)throw Error(\"Ongeldig of te groot bestand\");bitmap=await createImageBitmap(f);if(bitmap.width*bitmap.height>20000000)throw Error(\"Te veel pixels\");const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement(\"canvas\");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext(\"2d\");ctx.fillStyle=\"#ffffff\";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);const blob=await new Promise(r=>canvas.toBlob(r,\"image/jpeg\",.88));if(!blob||blob.size>2000000)throw Error(\"JPEG te groot\");busy=false;if(view?.concept?.revision!==revision)throw Error(\"Status gewijzigd\");await change(\"image\",stripJpegMetadata(new Uint8Array(await blob.arrayBuffer())),\"image/jpeg\");}catch(e){$(\"message\").textContent=e.message;}finally{bitmap?.close();busy=false;render();}};\nrefresh();\n";return new Response("<!doctype html><html lang=\"nl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Beheerdersatelier 0.30</title><style nonce=\""+nonce+"\">"+PUB17_STYLE+" textarea{width:100%;font:inherit;display:block;margin:.5rem 0}img{display:block;margin:1rem 0}</style></head><body>"+markup+"<script nonce=\""+nonce+"\">"+script+"</script></body></html>",{headers:pub17Headers(nonce)});}


const H31_KEY="proef/v31/herinneringen.json",H31_TTL=10*60000,H31_TYPES=["story","photo","both"];
const h31HashOK=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const h31Text={story:"Fictieve herinnering: dansende kaarsen in de blauwe schemering.",both:"Fictieve herinnering: een kronkelend bospad naar een klein huisje."};
function h31Entry(e){
 return !!e&&Object.keys(e).sort().join(",")==="codeHash,id,photo,story,type"&&k26Id(e.id)&&h31HashOK(e.codeHash)&&H31_TYPES.includes(e.type)&&e.story===(h31Text[e.type]||"")&&(e.type==="story"?e.photo===null:k26Art(e.photo));
}
function h31Valid(s){
 if(!s||Object.keys(s).sort().join(",")!=="entries,expiresAt,finishedAt,revision,selected,startedAt,used"||!k26Id(s.revision)||!Number.isSafeInteger(s.startedAt)||s.startedAt<=0||s.expiresAt!==s.startedAt+H31_TTL||!Array.isArray(s.entries)||s.entries.length>3||!s.entries.every(h31Entry)||!Array.isArray(s.used)||s.used.length>3||!s.used.every(t=>H31_TYPES.includes(t))||new Set(s.used).size!==s.used.length||!Array.isArray(s.selected)||new Set(s.selected).size!==s.selected.length||!s.selected.every(id=>s.entries.some(e=>e.id===id))||new Set(s.entries.map(e=>e.id)).size!==s.entries.length||new Set(s.entries.map(e=>e.type)).size!==s.entries.length||!s.entries.every(e=>s.used.includes(e.type)))return false;
 return s.finishedAt===null||Number.isSafeInteger(s.finishedAt)&&s.finishedAt>=s.expiresAt&&s.entries.length===0&&s.selected.length===0&&s.used.length===0;
}
function h31Mut(s,now,action,arg,rev,newRev){
 if(action==="finish"){
  if(!s||s.finishedAt!==null||now<s.expiresAt)return {unchanged:true};
  return {state:{...s,revision:newRev,entries:[],selected:[],used:[],finishedAt:now}};
 }
 if(action==="start"){
  if(s)return k26Err("Proef al gestart");
  return {state:{revision:newRev,startedAt:now,expiresAt:now+H31_TTL,finishedAt:null,entries:[],selected:[],used:[]}};
 }
 if(!s||s.finishedAt!==null||now>=s.expiresAt)return k26Err("Proef gesloten");
 if(action==="delete"){
  const e=s.entries.find(e=>e.id===arg?.id&&e.codeHash===arg?.hash);
  if(!e)return k26Err("Bijdrage of verwijdercode niet geldig",404);
  return {state:{...s,revision:newRev,entries:s.entries.filter(x=>x.id!==e.id),selected:s.selected.filter(id=>id!==e.id)}};
 }
 if(s.revision!==rev)return k26Err("Status gewijzigd; vernieuw");
 if(action==="submit"){
  if(!h31Entry(arg)||s.used.includes(arg.type)||s.entries.some(e=>e.id===arg.id))return k26Err("Ongeldige of reeds gebruikte proefbijdrage");
  return {state:{...s,revision:newRev,entries:[...s.entries,arg],used:[...s.used,arg.type]}};
 }
 if(action==="select"){
  if(!Array.isArray(arg)||arg.length>3||new Set(arg).size!==arg.length||!arg.every(id=>s.entries.some(e=>e.id===id)))return k26Err("Ongeldige selectie",400);
  return {state:{...s,revision:newRev,selected:arg}};
 }
 return k26Err("Niet gevonden",404);
}
async function h31Read(b){
 const o=await b.get(H31_KEY);if(!o)return null;
 if(!o.etag||o.size>6000000)throw Error("Ongeldige proefopslag");
 const s=JSON.parse(await o.text());if(!h31Valid(s))throw Error("Ongeldige proefstatus");
 return {s,etag:o.etag};
}
async function h31Change(b,action,arg=null,rev=null,clock=Date.now){
 for(let i=0;i<5;i++){
  const old=await h31Read(b),r=h31Mut(old?.s||null,clock(),action,arg,rev,k26New());if(!r.state)return r;
  if(!h31Valid(r.state))throw Error("Ongeldige nieuwe status");
  if(await b.put(H31_KEY,JSON.stringify(r.state),{onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}}))return {ok:true};
 }
 return k26Err("Gelijktijdige wijziging; vernieuw");
}
async function h31Cron(b,clock=Date.now){const r=await h31Change(b,"finish",null,null,clock);if(r.error)throw Error("Opschoning niet bevestigd");}
function h31View(s,now){
 const active=!!s&&s.finishedAt===null&&now<s.expiresAt;
 return {version:"0.31",serverTime:now,acceptingSubmissions:false,phase:!s?"niet gestart":s.finishedAt!==null?"afgerond":active?"actief":"afhandeling",revision:active?s.revision:null,expiresAt:s?.expiresAt||null,finishedAt:s?.finishedAt||null,stored:s?.entries.length||0,used:active?s.used:[],selected:active?s.selected:[],entries:active?s.entries.map(({id,type,story,photo})=>({id,type,story,photo})):[]};
}
async function h31Api(req,b,path,method){
 try{
 if(new URL(req.url).search)return json({error:"Geen parameters toegestaan"},400);
 if(path==="/beheer/api/herinneringen31"&&method==="GET")return json(h31View((await h31Read(b))?.s,Date.now()));
 const m=/^\/beheer\/api\/herinneringen31\/(start|submit|select|delete)$/.exec(path);
 if(!m||method!=="POST")return json({error:"Niet gevonden"},404);
 const action=m[1];let arg=null,code=null,rev=req.headers.get("X-H31-Revision");
 if(action==="start"){if(!(await k26EmptyBody(req)))return json({error:"Onverwachte inhoud"},400);}
 else{
  if(req.headers.get("Content-Type")!=="application/json")return json({error:"Ongeldig formaat"},415);
  let body;try{body=JSON.parse(new TextDecoder().decode(await k26Body(req,8192)));}catch{return json({error:"Ongeldige aanvraag"},400);}
  if(action!=="delete"&&!k26Id(rev))return json({error:"Vernieuw de status"},400);
  if(action==="submit"){
   if(!body||Object.keys(body).join(",")!=="type"||!H31_TYPES.includes(body.type))return json({error:"Alleen vaste fictieve proefbijdragen toegestaan"},400);
   const photo=body.type==="story"?null:await g27Test(b);
   if(body.type!=="story"&&!k26Art(photo))return json({error:"Proefbeeld niet beschikbaar"},503);
   code=k26New()+k26New();arg={id:k26New(),type:body.type,story:h31Text[body.type]||"",photo,codeHash:await k22Hash(code)};
  }else if(action==="select"){arg=body;}
  else {
   if(!body||Object.keys(body).sort().join(",")!=="code,id"||!k26Id(body.id)||typeof body.code!=="string"||body.code.length!==64||!/^[a-f0-9]+$/.test(body.code))return json({error:"Ongeldige verwijdercode"},400);
   arg={id:body.id,hash:await k22Hash(body.code)};
  }
 }
 const result=await h31Change(b,action,arg,rev);
 if(result.error)return json({error:result.error},result.status);
 return json(code?{ok:true,id:arg.id,deleteCode:code}:{ok:true});
 }catch{return json({error:"Proefhandeling niet bevestigd"},503);}
}

function h31Page(){const nonce=k26New(),markup="<header>75 jaar verwondering</header><main><h1>Herinneringen – ontvangstproef 0.31</h1><p>Afgeschermde eenmalige serverproef. Alleen drie vaste fictieve bijdragen; geen echte verhalen, foto's of persoonsgegevens. De proef duurt tien minuten. De echte collectie en openbare inzendfunctie blijven ongewijzigd.</p><section class=\"panel\"><p id=\"status\" role=\"status\">Status ophalen…</p><button id=\"refresh\">Vernieuwen</button><button id=\"start\" disabled>Start proef (10 minuten)</button><p id=\"message\" role=\"status\"></p></section><section class=\"panel\"><h2>01 · Ontvangst</h2><p>Verzend de vaste proefbijdragen afzonderlijk.</p><div id=\"send\"></div><div id=\"receipt\" hidden><label for=\"code\">Eenmalig getoonde verwijdercode (afgeschermd)</label><input id=\"code\" type=\"password\" readonly autocomplete=\"off\"><button id=\"use\">Gebruik verwijdercode</button><button id=\"hide\">Wis lokale code</button></div></section><section class=\"panel\"><h2>02 · Ontvangen herinneringen</h2><p id=\"counts\"></p><div id=\"entries\"></div><button id=\"select\" disabled>Bewaar selectie</button><p>De selectie is alleen een proefstatus; er wordt geen schilderij gepubliceerd.</p></section><section class=\"panel\"><h2>03 · Verwijderproef</h2><label for=\"entry\">Kies bijdrage</label><select id=\"entry\"></select><label for=\"deleteCode\">Verwijdercode</label><input type=\"password\" id=\"deleteCode\" autocomplete=\"off\" maxlength=\"64\"><button id=\"delete\" disabled>Verwijder bijdrage</button></section><p><a href=\"/beheer/atelier30\">Terug naar het centrale beheerdersatelier</a></p></main><footer>Herinneringen verdwijnen. De magie blijft.</footer>",script="\nconst $=id=>document.getElementById(id),fmt=new Intl.DateTimeFormat(\"nl-NL\",{dateStyle:\"short\",timeStyle:\"medium\",timeZone:\"Europe/Amsterdam\"}),names={story:\"Alleen verhaal\",photo:\"Alleen foto\",both:\"Verhaal en foto\"};\nlet view=null,busy=false,receiptId=null;\nconst el=(tag,txt,parent)=>{const a=document.createElement(tag);if(txt)a.textContent=txt;parent.append(a);return a;};\nfunction clearCode(){receiptId=null;$(\"code\").value=\"\";$(\"receipt\").hidden=true;}\nasync function req(path,method=\"GET\",arg=null){\n const headers={\"X-Atelier-Request\":\"1\"};if(view?.revision)headers[\"X-H31-Revision\"]=view.revision;\n if(arg!==null)headers[\"Content-Type\"]=\"application/json\";\n const r=await fetch(\"/beheer/api/herinneringen31\"+path,{method,headers,body:arg===null?null:JSON.stringify(arg),credentials:\"same-origin\",cache:\"no-store\",redirect:\"error\"});const v=await r.json();if(!r.ok)throw Error(v.error||\"HTTP \"+r.status);return v;\n}\nfunction render(){\n const active=view?.phase===\"actief\",selectedEntry=$(\"entry\").value;\n $(\"status\").textContent=view?\"Serververbinding actief · \"+view.phase+\" · Echte inzendingen gesloten\"+(view.expiresAt?\" · Opschoning vanaf \"+fmt.format(new Date(view.expiresAt)):\"\")+(view.finishedAt?\" · Afgehandeld \"+fmt.format(new Date(view.finishedAt)):\"\"):\"Serverstatus niet bevestigd\";\n $(\"refresh\").disabled=busy;$(\"start\").disabled=busy||view?.phase!==\"niet gestart\";$(\"send\").replaceChildren();$(\"entries\").replaceChildren();$(\"entry\").replaceChildren();\n for(const type of [\"story\",\"photo\",\"both\"]){const b=el(\"button\",\"Verzend \"+names[type].toLowerCase(),$(\"send\"));b.disabled=busy||!active||view.used.includes(type);b.onclick=()=>change(\"submit\",{type});}\n $(\"counts\").textContent=view?\"Bronnen in actieve opslag: \"+view.stored+\" · Geselecteerd: \"+view.selected.length:\"Geen bevestigde status\";\n for(const e of view?.entries||[]){\n  const card=el(\"div\",\"\",$(\"entries\"));card.className=\"panel\";\n  const label=el(\"label\",\"\",card),input=el(\"input\",\"\",label);input.type=\"checkbox\";input.value=e.id;input.checked=view.selected.includes(e.id);input.disabled=busy||!active;label.append(document.createTextNode(\" \"+names[e.type]));\n  if(e.story)el(\"p\",e.story,card);if(e.photo){const img=el(\"img\",\"\",card);img.src=\"data:image/jpeg;base64,\"+e.photo;img.alt=\"Fictief proefbeeld\";}\n  const option=el(\"option\",names[e.type],$(\"entry\"));option.value=e.id;\n }\n if([...$(\"entry\").options].some(o=>o.value===selectedEntry))$(\"entry\").value=selectedEntry;\n $(\"select\").disabled=busy||!active||!view.entries.length;$(\"delete\").disabled=busy||!active||!view.entries.length;\n if(!active){clearCode();$(\"deleteCode\").value=\"\";}\n}\nasync function refresh(){if(busy)return;busy=true;render();try{const v=await req(\"\");if(v.version!==\"0.31\"||v.acceptingSubmissions!==false||!Array.isArray(v.entries))throw Error(\"Ongeldige status\");view=v;}catch(e){view=null;$(\"message\").textContent=e.message;}finally{busy=false;render();}}\nasync function change(action,arg=null){\n if(busy)return;\n if(action===\"submit\"&&receiptId&&!confirm(\"De eerdere lokale verwijdercode wordt vervangen. Doorgaan?\"))return;\n busy=true;render();try{const v=await req(\"/\"+action,\"POST\",arg);$(\"message\").textContent=\"Handeling bevestigd.\";\n if(action===\"submit\"){clearCode();receiptId=v.id;$(\"code\").value=v.deleteCode;$(\"receipt\").hidden=false;}\n if(action===\"delete\"){$(\"deleteCode\").value=\"\";if(receiptId===arg.id)clearCode();}\n }catch(e){$(\"message\").textContent=e.message;}finally{busy=false;await refresh();}\n}\n$(\"refresh\").onclick=refresh;$(\"start\").onclick=()=>change(\"start\");$(\"select\").onclick=()=>change(\"select\",[...$(\"entries\").querySelectorAll(\"input:checked\")].map(e=>e.value));\n$(\"use\").onclick=()=>{if(receiptId){$(\"entry\").value=receiptId;$(\"deleteCode\").value=$(\"code\").value;$(\"deleteCode\").focus();}};\n$(\"hide\").onclick=clearCode;\n$(\"delete\").onclick=()=>{const id=$(\"entry\").value,code=$(\"deleteCode\").value.trim();if(confirm(\"Deze fictieve bijdrage verwijderen?\"))change(\"delete\",{id,code});};\nrefresh();\n";return new Response("<!doctype html><html lang=\"nl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Herinneringen 0.31</title><style nonce=\""+nonce+"\">"+PUB17_STYLE+" label,input,select{margin:.4rem} img{max-width:100%;display:block} [hidden]{display:none!important}</style></head><body>"+markup+"<script nonce=\""+nonce+"\">"+script+"</script></body></html>",{headers:pub17Headers(nonce)});}


const I32_SLOTS=["A","B","C","D"], I32_OPEN=240000,I32_TOTAL=720000;
const i32Key=s=>"proef/v32/keten-"+s+".json";
const I32_MOTIFS={story:["dansend kaarslicht","blauwe schemering"],photo:["warm vensterlicht","oude houten poort","hoge bomen"],both:["kronkelend bospad","klein huisje"]};
const i32Phase=(s,t)=>!s?"niet gestart":s.finishedAt!==null?"afgerond":t>=s.revealAt?"afhandeling":t>=s.closesAt?"atelier":"inzenden";
const i32Motifs=s=>[...new Set(s.entries.filter(e=>s.selected.includes(e.id)).flatMap(e=>I32_MOTIFS[e.type]))];
function i32Valid(s,slot){
 if(!s||Object.keys(s).sort().join(",")!=="approved,art,closesAt,entries,finishedAt,published,revealAt,revision,selected,slot,startedAt,used"||s.slot!==slot||!I32_SLOTS.includes(slot)||!k26Id(s.revision)||!Number.isSafeInteger(s.startedAt)||s.startedAt<=0||s.closesAt!==s.startedAt+I32_OPEN||s.revealAt!==s.startedAt+I32_TOTAL||typeof s.approved!=="boolean"||!Array.isArray(s.entries)||s.entries.length>3||!s.entries.every(h31Entry)||!Array.isArray(s.used)||s.used.length>3||!s.used.every(x=>H31_TYPES.includes(x))||new Set(s.used).size!==s.used.length||new Set(s.entries.map(e=>e.id)).size!==s.entries.length||new Set(s.entries.map(e=>e.type)).size!==s.entries.length||!s.entries.every(e=>s.used.includes(e.type))||!Array.isArray(s.selected)||new Set(s.selected).size!==s.selected.length||!s.selected.every(id=>s.entries.some(e=>e.id===id)))return false;
 if(s.finishedAt===null)return s.published===null&&(s.art===null||(s.selected.length>0&&k26Art(s.art)))&&(!s.approved||s.art!==null);
 return Number.isSafeInteger(s.finishedAt)&&s.finishedAt>=s.revealAt&&!s.entries.length&&!s.selected.length&&!s.used.length&&s.art===null&&!s.approved&&(s.published===null||k26Art(s.published));
}
function i32Mut(s,slot,t,action,arg,rev,newRev){
 if(!I32_SLOTS.includes(slot))return k26Err("Ongeldig proefslot",400);
 const phase=i32Phase(s,t);
 if(action==="start"){
  if(s)return k26Err("Proefslot al gebruikt");
  return {state:{slot,revision:newRev,startedAt:t,closesAt:t+I32_OPEN,revealAt:t+I32_TOTAL,finishedAt:null,entries:[],used:[],selected:[],art:null,approved:false,published:null}};
 }
 if(action==="finish"){
  if(phase!=="afhandeling")return {unchanged:true};
  return {state:{...s,revision:newRev,finishedAt:t,entries:[],used:[],selected:[],art:null,approved:false,published:s.approved?s.art:null}};
 }
 if(!["inzenden","atelier"].includes(phase))return k26Err("Proefvenster gesloten");
 if(action==="delete"){
  const e=s.entries.find(x=>x.id===arg?.id&&x.codeHash===arg?.hash);
  if(!e)return k26Err("Bijdrage of code niet geldig",404);
  const selected=s.selected.includes(e.id);
  return {state:{...s,revision:newRev,entries:s.entries.filter(x=>x.id!==e.id),selected:s.selected.filter(x=>x!==e.id),art:selected?null:s.art,approved:selected?false:s.approved}};
 }
 if(action==="submit"){
  if(phase!=="inzenden")return k26Err("Inzendvenster gesloten");
  if(!h31Entry(arg)||s.used.includes(arg.type)||s.entries.some(e=>e.id===arg.id))return k26Err("Ongeldige of reeds gebruikte proefbijdrage");
  return {state:{...s,revision:newRev,entries:[...s.entries,arg],used:[...s.used,arg.type]}};
 }
 if(phase!=="atelier")return k26Err("Atelierfase nog niet actief");
 if(s.revision!==rev)return k26Err("Status gewijzigd; vernieuw");
 if(action==="select"){
  if(!Array.isArray(arg)||arg.length>3||new Set(arg).size!==arg.length||!arg.every(id=>s.entries.some(e=>e.id===id)))return k26Err("Ongeldige selectie",400);
  const ids=s.entries.filter(e=>arg.includes(e.id)).map(e=>e.id);
  if(JSON.stringify(ids)===JSON.stringify(s.selected))return {unchanged:true};
  return {state:{...s,revision:newRev,selected:ids,art:null,approved:false}};
 }
 if(action==="image"){if(!s.selected.length||!k26Art(arg))return k26Err("Selecteer eerst herinneringen en kies een geldig proefbeeld",400);return {state:{...s,revision:newRev,art:arg,approved:false}};}
 if(action==="remove")return {state:{...s,revision:newRev,art:null,approved:false}};
 if(action==="approve"){if(!s.art)return k26Err("Geen schilderij");return {state:{...s,revision:newRev,approved:true}};}
 if(action==="revoke")return {state:{...s,revision:newRev,approved:false}};
 return k26Err("Niet gevonden",404);
}
async function i32Read(b,slot){
 const o=await b.get(i32Key(slot));if(!o)return null;
 if(!o.etag||o.size>8500000)throw Error("Ongeldige proefopslag");
 const s=JSON.parse(await o.text());if(!i32Valid(s,slot))throw Error("Ongeldige proefstatus");
 return {s,etag:o.etag};
}
async function i32Change(b,slot,action,arg=null,rev=null,clock=Date.now){
 for(let attempt=0;attempt<5;attempt++){
  const old=await i32Read(b,slot),r=i32Mut(old?.s||null,slot,clock(),action,arg,rev,k26New());if(!r.state)return r;
  if(!i32Valid(r.state,slot))throw Error("Ongeldige nieuwe status");
  if(await b.put(i32Key(slot),JSON.stringify(r.state),{onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}}))return {ok:true};
 }
 return k26Err("Gelijktijdige wijziging; vernieuw");
}
async function i32Cron(b,clock=Date.now){
 const results=await Promise.allSettled(I32_SLOTS.map(async slot=>{const r=await i32Change(b,slot,"finish",null,null,clock);if(r.error)throw Error("Afhandeling niet bevestigd");}));
 if(results.some(r=>r.status==="rejected"))throw Error("Ketenproef niet afgehandeld");
}
function i32View(s,slot,t,form=false){
 const phase=i32Phase(s,t),active=phase==="inzenden"||phase==="atelier",visible=phase==="afgerond"&&!!s.published&&t>=s.finishedAt;
 const base={slot,phase,closesAt:s?.closesAt||null,revealAt:s?.revealAt||null,finishedAt:s?.finishedAt||null};
 if(form)return {...base,used:phase==="inzenden"?s.used:[]};
 return {...base,revision:active?s.revision:null,stored:s?.entries.length||0,selected:active?s.selected:[],entries:active?s.entries.map(({id,type,story,photo})=>({id,type,story,photo})):[],prompt:phase==="atelier"&&s.selected.length?a30Prompt({title:"Waar het allemaal begon (fictieve ketenproef)"},i32Motifs(s)):"",art:phase==="atelier"?s.art:null,approved:phase==="atelier"&&s.approved,published:visible?s.published:null,conceptStored:!!s?.art};
}
async function i32Api(req,env,path,method){
 try{
 if(new URL(req.url).search)return json({error:"Geen parameters toegestaan"},400);
 const b=env.ATELIER_BUCKET,t=Date.now();
 if(method==="GET"&&["/beheer/api/keten32","/beheer/api/keten32/form"].includes(path)){
  const form=path.endsWith("/form"),states=await Promise.all(I32_SLOTS.map(s=>i32Read(b,s)));
  const base={version:"0.32.1",serverTime:t,acceptingSubmissions:false,slots:states.map((x,i)=>i32View(x?.s,I32_SLOTS[i],t,form))};
  return json(form?base:{...base,realPublished:g28Catalog(await g27Read(b),t).length});
 }
 const m=/^\/beheer\/api\/keten32\/([ABCD])\/(start|submit|delete|select|image|remove|approve|revoke)$/.exec(path);
 if(!m||method!=="POST")return json({error:"Niet gevonden"},404);
 const [,slot,action]=m,rev=req.headers.get("X-I32-Revision");let arg=null,code=null;
 if(["select","image","remove","approve","revoke"].includes(action)&&!k26Id(rev))return json({error:"Vernieuw de status"},400);
 if(action==="image"){
  if(req.headers.get("Content-Type")!=="image/jpeg")return json({error:"Kies JPEG"},415);
  try{const bytes=await k26Body(req,K22_PHOTO);if(!k22Jpeg(bytes))return json({error:"JPEG niet toegestaan"},400);arg=k22B64(bytes);}catch{return json({error:"Ongeldig proefbeeld"},400);}
 }else if(["submit","select","delete"].includes(action)){
  if(req.headers.get("Content-Type")!=="application/json")return json({error:"Ongeldig formaat"},415);
  let body;try{body=JSON.parse(new TextDecoder().decode(await k26Body(req,8192)));}catch{return json({error:"Ongeldige aanvraag"},400);}
  if(action==="submit"){
   if(!body||Object.keys(body).sort().join(",")!=="privacy,rights,type"||body.privacy!==true||body.rights!==true||!H31_TYPES.includes(body.type))return json({error:"Alleen vaste fictieve bijdragen met beide verklaringen toegestaan"},400);
   const photo=body.type==="story"?null:await g27Test(b);
   if(body.type!=="story"&&!k26Art(photo))return json({error:"Proefbeeld niet beschikbaar"},503);
   code=k26New()+k26New();arg={id:k26New(),type:body.type,story:h31Text[body.type]||"",photo,codeHash:await k22Hash(code)};
  }else if(action==="select")arg=body;
  else{
   if(!body||Object.keys(body).sort().join(",")!=="code,id"||!k26Id(body.id)||!h31HashOK(body.code))return json({error:"Ongeldige verwijdercode"},400);
   arg={id:body.id,hash:await k22Hash(body.code)};
  }
 }else if(!(await k26EmptyBody(req)))return json({error:"Onverwachte aanvraaginhoud"},400);
 const result=await i32Change(b,slot,action,arg,rev);
 return result.error?json({error:result.error},result.status):json(code?{ok:true,id:arg.id,deleteCode:code}:{ok:true});
 }catch{return json({error:"Ketenhandeling niet bevestigd"},503);}
}

function i32Page(form=false){const nonce=k26New(),markup=form?"<header>75 jaar verwondering</header><main><h1>Deel jouw herinnering – ketenproef 0.32.1</h1><p>Afgeschermd proefinzendformulier. Kies uitsluitend een vaste fictieve bijdrage. Geen echte inzendingen.</p><section class=\"panel\"><p id=\"status\" role=\"status\">Status ophalen…</p><label>Proefslot <select id=\"slot\"><option>A</option><option>B</option><option selected>C</option><option>D</option></select></label><button id=\"refresh\">Vernieuwen</button><p id=\"dates\"></p><p id=\"message\" role=\"status\"></p></section><section class=\"panel\"><h2>Deel een fictieve herinnering</h2><label>Soort <select id=\"type\"><option value=\"story\">Alleen verhaal – dansende kaarsen</option><option value=\"photo\">Alleen foto – vast proefbeeld</option><option value=\"both\">Verhaal en foto – kronkelend bospad</option></select></label><p><label><input id=\"rights\" type=\"checkbox\"> Ik bevestig dat dit fictief proefmateriaal is.</label></p><p><label><input id=\"privacy\" type=\"checkbox\"> Ik begrijp de tijdelijke verwerking in de proef.</label></p><button id=\"send\" disabled>Verzend proefherinnering</button><div id=\"receipt\" hidden><p>Bewaar de codes zolang de proef loopt. Een nieuwe bijdrage vervangt de lokaal getoonde codes.</p><label>Inzendcode <input id=\"id\" readonly type=\"password\" autocomplete=\"off\"></label><label>Verwijdercode <input id=\"code\" readonly type=\"password\" autocomplete=\"off\"></label><button id=\"use\">Gebruik verwijdercode</button><button id=\"hide\">Wis lokale codes</button></div></section><section class=\"panel\"><h2>Verwijder een proefherinnering</h2><p>Ook tijdens atelierfase mogelijk. Een geselecteerde verwijderde bijdrage trekt een eventueel concept en goedkeuring in.</p><label>Inzendcode <input id=\"deleteId\" type=\"password\" autocomplete=\"off\"></label><label>Verwijdercode <input id=\"deleteCode\" type=\"password\" autocomplete=\"off\"></label><button id=\"delete\" disabled>Verwijder proefherinnering</button></section><p><a href=\"/beheer/keten32\">Naar beheerproef</a></p></main><footer>Herinneringen verdwijnen. De magie blijft.</footer>":"<header>75 jaar verwondering</header><main><h1>Integrale ketenproef 0.32.1</h1><p>Vier eenmalige afgeschermde proefronden (C en D zijn nieuwe herkansingen): vier minuten inzenden en acht minuten atelier. Alleen fictieve bijdragen en een fictief schilderij. Geen echte inzendingen, AI-API of openbare publicatie.</p><section class=\"panel\"><p id=\"status\" role=\"status\">Status ophalen…</p><label>Proefslot <select id=\"slot\"><option>A</option><option>B</option><option selected>C</option><option>D</option></select></label><button id=\"refresh\">Vernieuwen</button><button id=\"start\" disabled>Start proefronde (12 minuten)</button><p id=\"dates\"></p><p id=\"message\" role=\"status\"></p><a href=\"/beheer/keten32-inzenden\" target=\"_blank\" rel=\"noopener noreferrer\">Open afzonderlijk proefinzendformulier</a></section><section class=\"panel\"><h2>01 · Herinneringen</h2><p id=\"counts\"></p><div id=\"entries\"></div><button id=\"select\" disabled>Bewaar selectie</button></section><section class=\"panel\"><h2>02 · Schilderopdracht</h2><textarea id=\"prompt\" rows=\"7\" readonly></textarea><button id=\"copy\" disabled>Kopieer opdracht voor ChatGPT</button></section><section class=\"panel\"><h2>03 · Kunstwerk en goedkeuring</h2><p>Gebruik alleen een fictief kunstwerk zonder persoonsgegevens. JPEG, PNG of WebP, maximaal 10 MB. Lokaal opnieuw gecodeerd naar JPEG van maximaal 1600 pixels.</p><input type=\"file\" id=\"file\" accept=\"image/jpeg,image/png,image/webp\" disabled><img id=\"image\" alt=\"Fictief concept\" hidden><p id=\"approval\"></p><button id=\"remove\" disabled>Verwerp schilderij</button><button id=\"approve\" disabled>Keur schilderij goed</button><button id=\"revoke\" disabled>Trek goedkeuring in</button></section><section class=\"panel\"><h2>04 · Onthulling en opschoning</h2><p id=\"result\"></p><img id=\"published\" alt=\"Onthuld proefschilderij\" hidden></section><p><a href=\"/beheer/atelier30\">Terug naar het beheerdersatelier</a></p></main><footer>Herinneringen verdwijnen. De magie blijft.</footer>",script=form?"const FORM=true;\n\nconst $=id=>document.getElementById(id),fmt=new Intl.DateTimeFormat(\"nl-NL\",{dateStyle:\"short\",timeStyle:\"medium\",timeZone:\"Europe/Amsterdam\"}),names={story:\"Alleen verhaal\",photo:\"Alleen foto\",both:\"Verhaal en foto\"};\nlet view=null,busy=false;\nconst current=()=>view?.slots.find(s=>s.slot===$(\"slot\").value);\nconst el=(tag,txt,parent)=>{const a=document.createElement(tag);if(txt)a.textContent=txt;parent.append(a);return a;};\nconst when=x=>fmt.format(new Date(x));\nasync function req(path,method=\"GET\",body=null,type=null,rev=null){\n const headers={\"X-Atelier-Request\":\"1\"};if(type)headers[\"Content-Type\"]=type;if(rev)headers[\"X-I32-Revision\"]=rev;\n const r=await fetch(\"/beheer/api/keten32\"+path,{method,headers,body,credentials:\"same-origin\",cache:\"no-store\",redirect:\"error\"});const v=await r.json();if(!r.ok)throw Error(v.error||\"HTTP \"+r.status);return v;\n}\nasync function refresh(){if(busy)return;busy=true;render();try{const v=await req(FORM?\"/form\":\"\");if(v.version!==\"0.32.1\"||v.acceptingSubmissions!==false||!Array.isArray(v.slots)||v.slots.length!==4)throw Error(\"Ongeldige status\");view=v;}catch(e){view=null;$(\"message\").textContent=e.message;}finally{busy=false;render();}}\nfunction common(s){$(\"refresh\").disabled=busy;$(\"slot\").disabled=busy;$(\"status\").textContent=s?\"Serververbinding actief · Proef \"+s.slot+\" · \"+s.phase+\" · Echte inzendingen gesloten\"+(FORM?\"\":\" · Echte collectie: \"+view.realPublished+\" van 75\"):\"Serverstatus niet bevestigd\";$(\"dates\").textContent=s?.revealAt?\"Sluiting: \"+when(s.closesAt)+\" · Onthulling vanaf: \"+when(s.revealAt)+(s.finishedAt?\" · Afgehandeld: \"+when(s.finishedAt):\"\"):\"\";}\nasync function change(action,arg=null,type=null){\n if(busy||!current())return;const s=current();busy=true;render();\n try{const v=await req(\"/\"+s.slot+\"/\"+action,\"POST\",arg,type,s.revision);$(\"message\").textContent=\"Handeling bevestigd.\";if(FORM&&action===\"submit\"){clearCodes();receiptSlot=s.slot;$(\"id\").value=v.id;$(\"code\").value=v.deleteCode;$(\"receipt\").hidden=false;$(\"rights\").checked=false;$(\"privacy\").checked=false;}if(FORM&&action===\"delete\"){if($(\"id\").value===$(\"deleteId\").value)clearCodes();$(\"deleteId\").value=\"\";$(\"deleteCode\").value=\"\";}}\n catch(e){$(\"message\").textContent=e.message;}finally{busy=false;await refresh();}\n}\nconst post=(a,v)=>change(a,JSON.stringify(v),\"application/json\");\n$(\"refresh\").onclick=refresh;\n\nlet receiptSlot=null;\nfunction clearCodes(){receiptSlot=null;$(\"id\").value=\"\";$(\"code\").value=\"\";$(\"receipt\").hidden=true;}\nfunction render(){const s=current(),active=s?.phase===\"inzenden\"&&!busy;common(s);\n for(const o of $(\"type\").options)o.disabled=!!s?.used?.includes(o.value);\n $(\"type\").disabled=!active;$(\"rights\").disabled=!active;$(\"privacy\").disabled=!active;\n $(\"send\").disabled=!active||s?.used?.includes($(\"type\").value)||!$(\"rights\").checked||!$(\"privacy\").checked;\n $(\"delete\").disabled=busy||![\"atelier\",\"inzenden\"].includes(s?.phase);\n if(![\"atelier\",\"inzenden\"].includes(s?.phase)||receiptSlot&&receiptSlot!==s?.slot){clearCodes();$(\"deleteId\").value=\"\";$(\"deleteCode\").value=\"\";}\n}\n$(\"slot\").onchange=()=>{clearCodes();$(\"deleteId\").value=\"\";$(\"deleteCode\").value=\"\";render();};\nfor(const id of [\"type\",\"rights\",\"privacy\"])$(id).onchange=render;\n$(\"send\").onclick=()=>{if(receiptSlot&&!confirm(\"Eerdere lokale codes vervangen?\"))return;post(\"submit\",{type:$(\"type\").value,rights:$(\"rights\").checked,privacy:$(\"privacy\").checked});};\n$(\"use\").onclick=()=>{$(\"deleteId\").value=$(\"id\").value;$(\"deleteCode\").value=$(\"code\").value;};$(\"hide\").onclick=clearCodes;\n$(\"delete\").onclick=()=>{if(confirm(\"Deze fictieve herinnering verwijderen?\"))post(\"delete\",{id:$(\"deleteId\").value.trim(),code:$(\"deleteCode\").value.trim()});};\nrefresh();\n":"const FORM=false;\nconst K22_PHOTO=2000000;\nfunction k22Jpeg(b){\n if(b.length<20||b.length>K22_PHOTO||b[0]!==255||b[1]!==216)return false;\n let i=2,sof=false,scan=false,entropy=false,app=false,scans=0,markers=0;\n while(i<b.length){\n  if(entropy){while(i<b.length&&b[i]!==255)i++;if(i>=b.length)return false;}\n  if(b[i++]!==255)return false;while(i<b.length&&b[i]===255)i++;if(i>=b.length)return false;\n  const m=b[i++];if(entropy&&(m===0||(m>=208&&m<=215)))continue;\n  entropy=false;if(++markers>512)return false;\n  if(m===217)return sof&&scan&&i===b.length;\n  if(![192,194,196,219,221,218,224].includes(m)||i+2>b.length)return false;\n  const n=b[i]*256+b[i+1],e=i+n;if(n<2||e>b.length)return false;\n  if(m===224){if(app||sof||n!==16||String.fromCharCode(...b.slice(i+2,i+7))!==\"JFIF\\0\"||b[i+14]!==0||b[i+15]!==0)return false;app=true;}\n  if(m===192||m===194){if(sof||n<8||b[i+2]!==8)return false;const h=b[i+3]*256+b[i+4],w=b[i+5]*256+b[i+6],c=b[i+7];if(!w||!h||w>1600||h>1600||![1,3].includes(c)||n!==8+3*c)return false;sof=true;}\n  if(m===218){if(!sof||n<6||++scans>32)return false;const c=b[i+2];if(c<1||c>3||n!==6+2*c)return false;scan=true;entropy=true;}\n  i=e;\n }\n return false;\n}\nfunction stripJpegMetadata(b){\n if(b.length<20||b.length>2000000||b[0]!==255||b[1]!==216)throw Error('De bewerkte JPEG is ongeldig.');\n const parts=[b.subarray(0,2)];let i=2,keep=2,entropy=false,markers=0;\n while(i<b.length){\n  if(entropy){while(i<b.length&&b[i]!==255)i++;if(i>=b.length)break;}\n  const start=i;if(b[i++]!==255)break;while(i<b.length&&b[i]===255)i++;if(i>=b.length)break;\n  const m=b[i++];if(entropy&&(m===0||(m>=208&&m<=215)))continue;\n  entropy=false;if(++markers>512)break;\n  if(m===217){if(i!==b.length)break;parts.push(b.subarray(keep,i));const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let pos=0;for(const p of parts){out.set(p,pos);pos+=p.length;}if(!k22Jpeg(out))throw Error('De bewerkte JPEG voldoet niet aan de veilige bestandsstructuur.');return out;}\n  if(i+2>b.length)break;const n=b[i]*256+b[i+1],e=i+n;if(n<2||e>b.length)break;\n  if((m>=224&&m<=239)||m===254){parts.push(b.subarray(keep,start));keep=e;}\n  else if(![192,194,196,219,221,218].includes(m))break;\n  if(m===218)entropy=true;i=e;\n }\n throw Error('De bewerkte JPEG voldoet niet aan de veilige bestandsstructuur.');\n}\n\nconst $=id=>document.getElementById(id),fmt=new Intl.DateTimeFormat(\"nl-NL\",{dateStyle:\"short\",timeStyle:\"medium\",timeZone:\"Europe/Amsterdam\"}),names={story:\"Alleen verhaal\",photo:\"Alleen foto\",both:\"Verhaal en foto\"};\nlet view=null,busy=false;\nconst current=()=>view?.slots.find(s=>s.slot===$(\"slot\").value);\nconst el=(tag,txt,parent)=>{const a=document.createElement(tag);if(txt)a.textContent=txt;parent.append(a);return a;};\nconst when=x=>fmt.format(new Date(x));\nasync function req(path,method=\"GET\",body=null,type=null,rev=null){\n const headers={\"X-Atelier-Request\":\"1\"};if(type)headers[\"Content-Type\"]=type;if(rev)headers[\"X-I32-Revision\"]=rev;\n const r=await fetch(\"/beheer/api/keten32\"+path,{method,headers,body,credentials:\"same-origin\",cache:\"no-store\",redirect:\"error\"});const v=await r.json();if(!r.ok)throw Error(v.error||\"HTTP \"+r.status);return v;\n}\nasync function refresh(){if(busy)return;busy=true;render();try{const v=await req(FORM?\"/form\":\"\");if(v.version!==\"0.32.1\"||v.acceptingSubmissions!==false||!Array.isArray(v.slots)||v.slots.length!==4)throw Error(\"Ongeldige status\");view=v;}catch(e){view=null;$(\"message\").textContent=e.message;}finally{busy=false;render();}}\nfunction common(s){$(\"refresh\").disabled=busy;$(\"slot\").disabled=busy;$(\"status\").textContent=s?\"Serververbinding actief · Proef \"+s.slot+\" · \"+s.phase+\" · Echte inzendingen gesloten\"+(FORM?\"\":\" · Echte collectie: \"+view.realPublished+\" van 75\"):\"Serverstatus niet bevestigd\";$(\"dates\").textContent=s?.revealAt?\"Sluiting: \"+when(s.closesAt)+\" · Onthulling vanaf: \"+when(s.revealAt)+(s.finishedAt?\" · Afgehandeld: \"+when(s.finishedAt):\"\"):\"\";}\nasync function change(action,arg=null,type=null){\n if(busy||!current())return;const s=current();busy=true;render();\n try{const v=await req(\"/\"+s.slot+\"/\"+action,\"POST\",arg,type,s.revision);$(\"message\").textContent=\"Handeling bevestigd.\";if(FORM&&action===\"submit\"){clearCodes();receiptSlot=s.slot;$(\"id\").value=v.id;$(\"code\").value=v.deleteCode;$(\"receipt\").hidden=false;$(\"rights\").checked=false;$(\"privacy\").checked=false;}if(FORM&&action===\"delete\"){if($(\"id\").value===$(\"deleteId\").value)clearCodes();$(\"deleteId\").value=\"\";$(\"deleteCode\").value=\"\";}}\n catch(e){$(\"message\").textContent=e.message;}finally{busy=false;await refresh();}\n}\nconst post=(a,v)=>change(a,JSON.stringify(v),\"application/json\");\n$(\"refresh\").onclick=refresh;\n\nfunction img(id,data){$(id).hidden=!data;if(data)$(id).src=\"data:image/jpeg;base64,\"+data;else $(id).removeAttribute(\"src\");}\nfunction render(){\n const s=current(),edit=s?.phase===\"atelier\"&&!busy;common(s);\n $(\"start\").disabled=busy||s?.phase!==\"niet gestart\";\n $(\"counts\").textContent=s?\"Bronnen in actieve opslag: \"+s.stored+\" · Geselecteerd: \"+s.selected.length:\"Geen bevestigde status\";\n $(\"entries\").replaceChildren();\n for(const e of s?.entries||[]){const d=el(\"div\",\"\",$(\"entries\"));d.className=\"panel\";const l=el(\"label\",\"\",d),c=el(\"input\",\"\",l);c.type=\"checkbox\";c.value=e.id;c.checked=s.selected.includes(e.id);c.disabled=!edit;l.append(document.createTextNode(\" \"+names[e.type]));if(e.story)el(\"p\",e.story,d);if(e.photo){const i=el(\"img\",\"\",d);i.src=\"data:image/jpeg;base64,\"+e.photo;i.alt=\"Fictief proefbeeld\";}}\n $(\"select\").disabled=!edit||!s?.entries.length;$(\"prompt\").value=s?.prompt||\"\";$(\"copy\").disabled=!edit||!s?.prompt;\n $(\"file\").disabled=!edit||!s?.selected.length;img(\"image\",s?.art);$(\"approval\").textContent=s?.approved?\"Goedgekeurd voor geplande onthulling.\":s?.art?\"Nog niet goedgekeurd.\":\"Geen conceptschilderij.\";\n $(\"remove\").disabled=!edit||!s?.art;$(\"approve\").disabled=!edit||!s?.art||s?.approved;$(\"revoke\").disabled=!edit||!s?.approved;\n $(\"result\").textContent=s?.phase===\"afgerond\"?(s.published?\"Goedgekeurd schilderij onthuld in de afgeschermde proefgalerij.\":\"Geen schilderij gepubliceerd.\")+\" · Concept in opslag: \"+Number(s.conceptStored)+\" · Bronnen: \"+s.stored:\"Nog geen afhandeling. Concept in actieve opslag: \"+Number(!!s?.conceptStored);img(\"published\",s?.published);\n}\n$(\"slot\").onchange=render;$(\"start\").onclick=()=>change(\"start\");$(\"select\").onclick=()=>post(\"select\",[...$(\"entries\").querySelectorAll(\"input:checked\")].map(e=>e.value));\n$(\"copy\").onclick=async()=>{try{await navigator.clipboard.writeText($(\"prompt\").value);$(\"message\").textContent=\"Opdracht gekopieerd.\";}catch{$(\"prompt\").select();}};\n$(\"remove\").onclick=()=>{if(confirm(\"Verwerp het concept?\"))change(\"remove\");};$(\"approve\").onclick=()=>{if(confirm(\"Bevestig dat dit uitsluitend fictief, geschikt proefmateriaal is.\"))change(\"approve\");};$(\"revoke\").onclick=()=>change(\"revoke\");\n$(\"file\").onchange=async()=>{const f=$(\"file\").files[0];$(\"file\").value=\"\";if(!f||busy||current()?.phase!==\"atelier\")return;if(current()?.art&&!confirm(\"Vervang concept en trek goedkeuring in?\"))return;busy=true;render();let b;try{if(![\"image/jpeg\",\"image/png\",\"image/webp\"].includes(f.type)||f.size>10000000)throw Error(\"Ongeldig bestand\");b=await createImageBitmap(f);if(b.width*b.height>20000000)throw Error(\"Te veel pixels\");const k=Math.min(1,1600/Math.max(b.width,b.height)),c=document.createElement(\"canvas\");c.width=Math.max(1,Math.round(b.width*k));c.height=Math.max(1,Math.round(b.height*k));const x=c.getContext(\"2d\");x.fillStyle=\"#fff\";x.fillRect(0,0,c.width,c.height);x.drawImage(b,0,0,c.width,c.height);const blob=await new Promise(r=>c.toBlob(r,\"image/jpeg\",.88));if(!blob||blob.size>2000000)throw Error(\"JPEG te groot\");const bytes=stripJpegMetadata(new Uint8Array(await blob.arrayBuffer()));busy=false;await change(\"image\",bytes,\"image/jpeg\");}catch(e){$(\"message\").textContent=e.message;}finally{b?.close();busy=false;render();}};\nrefresh();\n";return new Response("<!doctype html><html lang=\"nl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Ketenproef 0.32.1</title><style nonce=\""+nonce+"\">"+PUB17_STYLE+" textarea{width:100%;font:inherit}img{max-width:100%;display:block}label{display:block;margin:.4rem 0}[hidden]{display:none!important}</style></head><body>"+markup+"<script nonce=\""+nonce+"\">"+script+"</script></body></html>",{headers:pub17Headers(nonce)});}

async function stripCanvasColorProfile(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const parts = [];
  let start = 0, pos = 2;
  while (pos + 4 <= bytes.length && bytes[pos] === 255) {
    const marker = bytes[pos + 1];
    if (marker === 218 || marker === 217) break;
    const size = bytes[pos + 2] * 256 + bytes[pos + 3];
    const end = pos + 2 + size;
    if (size < 2 || end > bytes.length) throw Error('Ongeldige foto.');
    if (marker === 226 && String.fromCharCode(...bytes.slice(pos+4,pos+15)) === 'ICC_PROFILE') {
      parts.push(bytes.subarray(start,pos));
      start = end;
    }
    pos = end;
  }
  return new Blob([...parts, bytes.subarray(start)], {type:'image/jpeg'});
}
const intakePrefix = "atelier34/voorbereiding/";
const intakePath = "/beheer/ontvangst34";
function escapeIntake(value) {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
async function intakeEntries(bucket,prefix=intakePrefix) {
  const entries = [];
  let cursor;
  do {
    const page = await bucket.list({prefix, cursor, include:["customMetadata"]});
    entries.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return entries;
}
async function cleanIntake(bucket, now,prefix=intakePrefix) {
  for (const entry of await intakeEntries(bucket,prefix)) {
    if (Number(entry.customMetadata?.expires || entry.uploaded.getTime() + 600000) <= now) await bucket.delete(entry.key);
  }
}
async function readIntake(request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error("Leeg formulier");
  let size = 0;
  const chunks = [];
  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > K22_BODY) { await reader.cancel(); throw Error("Bestand te groot"); }
    chunks.push(value);
  }
  return new Response(new Blob(chunks), {headers:{"Content-Type":request.headers.get("Content-Type") || ""}}).formData();
}
function paintingBrief(nonce, selectedCount, round=CAL18_ROUNDS[0]) {
  const title = '<section><h2>Schilderopdracht voor Doek '+roundLabel(round.number)+'</h2>';
  if (!selectedCount) return title + '<p>Selecteer eerst een ontvangen herinnering.</p></section>';
  return title + `<p>Geselecteerde bijdragen: ${selectedCount}. Bekijk je selectie en beschrijf de algemene motieven, bijvoorbeeld een bospad of warm vensterlicht. Laat namen en persoonlijke details weg.</p>
<label for="motifs">Beeldmotieven (één per regel)</label><textarea rows="4" id="motifs" maxlength="800"></textarea>
<label for="brief">Schilderopdracht</label><textarea id="brief" rows="7" readonly></textarea>
<button id="copy-brief" type="button" disabled>Kopieer opdracht voor ChatGPT</button><p id="copy-status" role="status"></p></section>
<script nonce="${nonce}">const makeBrief=${a30Prompt.toString()};
const motifs=document.getElementById('motifs'),brief=document.getElementById('brief'),copy=document.getElementById('copy-brief'),statusText=document.getElementById('copy-status');
motifs.oninput=()=>{const items=motifs.value.split(String.fromCharCode(10)).map(x=>x.trim()).filter(Boolean);brief.value=items.length?makeBrief({title:${JSON.stringify(round.title).replace(/</g,"\\u003c")}},items):"";copy.disabled=!items.length;statusText.textContent="";};
copy.onclick=async()=>{try{await navigator.clipboard.writeText(brief.value);statusText.textContent="Schilderopdracht gekopieerd.";}catch{brief.focus();brief.select();statusText.textContent="De opdracht is geselecteerd. Kopieer de tekst.";}};</script>`;
}

async function intake34(request, env, live=false, round=CAL18_ROUNDS[0]) {
  const intakePrefix=live?roundPrefix(round.number):"atelier34/voorbereiding/";
  const intakePath=live?"/beheer/doek"+roundLabel(round.number):"/beheer/ontvangst34";
  const bucket = env.ATELIER_BUCKET;
  const path = new URL(request.url).pathname;
  const home = () => Response.redirect(new URL(intakePath, request.url), 303);
  if (request.method === "POST") {
    if (request.headers.get("Origin") !== new URL(request.url).origin) return json({error:"Ongeldige herkomst"},403);
    if (path === intakePath && !live) {
      let form;
      try { form = await readIntake(request); } catch { return json({error:"Controleer het formulier en de bestandsgrootte."},400); }
      const story = form.get("story"), file = form.get("photo");
      if (!k22Story(story) || form.get("rights") !== "yes" || form.get("privacy") !== "yes") return json({error:"Controleer de tekst en beide verklaringen."},400);
      let photo = "";
      if (file?.size) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!k22Jpeg(bytes)) return json({error:"De voorbereide foto is ongeldig."},400);
        photo = "data:image/jpeg;base64," + k22B64(bytes);
      }
      if (!story && !photo) return json({error:"Voeg een verhaal of foto toe."},400);
      const id = crypto.randomUUID();
      await bucket.put(intakePrefix + id, JSON.stringify({story,photo}), {onlyIf:{etagDoesNotMatch:"*"},customMetadata:{selected:"no"}});
      return home();
    }
    const match = (live ? new RegExp("^"+intakePath+"/([a-f0-9]{64})/(kies|los|wis)$") : /^\/beheer\/ontvangst34\/([a-f0-9-]{36})\/(kies|los|wis)$/).exec(path);
    if (!match) return json({error:"Onbekende actie"},404);
    const key = intakePrefix + match[1];
    if(live&&match[2]!=="wis"&&Date.now()>=Date.parse(round.reveals_at))return json({error:"Deze ronde is afgelopen"},409);
    if (match[2] === "wis") { await bucket.delete(key); return home(); }
    const object = await bucket.get(key);
    if (!object) return json({error:"Bijdrage is verwijderd"},404);
    const saved = await bucket.put(key,object.body,{onlyIf:{etagMatches:object.etag},customMetadata:{selected:match[2]==="kies"?"yes":"no",expires:object.customMetadata?.expires || String(object.uploaded.getTime()+600000)}});
    if (!saved) return json({error:"De bijdrage is gewijzigd. Vernieuw het overzicht."},409);
    return home();
  }
  if (request.method !== "GET" || path !== intakePath) return json({error:"Onbekende actie"},404);
  const nonce = crypto.randomUUID();
  let selectedCount = 0;
  const cards = [];
  for (const item of await intakeEntries(bucket,intakePrefix)) {
    if(live&&(!/^[a-f0-9]{64}$/.test(item.key.slice(intakePrefix.length))||Date.now()>=Date.parse(round.reveals_at)))continue;
    const object = await bucket.get(item.key);
    if (!object) continue;
    const {story,photo} = await object.json();
    const id = item.key.slice(intakePrefix.length), selected = object.customMetadata?.selected==="yes";
    if (selected) selectedCount++;
    const action = intakePath+"/"+id+"/";
    cards.push('<article><p>'+escapeIntake(story)+'</p>'+(photo?'<img alt="Ingezonden testbeeld" src="'+escapeIntake(photo)+'">':'')+'<form method="post"><button formaction="'+action+(selected?'los':'kies')+'">'+(selected?'Selectie opheffen':'Selecteren')+'</button> <button formaction="'+action+'wis">Verwijder bijdrage</button></form></article>');
  }
  if(live)return new Response('<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Doek '+roundLabel(round.number)+' · Herinneringen</title><style nonce="'+nonce+'">'+PUB17_STYLE+' img{max-width:100%;max-height:240px}textarea,label{display:block;width:100%;margin:.6rem 0}</style><main><a href="/beheer/atelier30">Terug naar het atelier</a><h1>Doek '+roundLabel(round.number)+' · Ontvangen herinneringen</h1><p>'+escapeIntake(round.title)+'</p>'+ (cards.join("")||"<p>Er zijn nog geen bijdragen.</p>")+paintingBrief(nonce,selectedCount,round)+'</main></html>',{headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; img-src data:; style-src 'nonce-"+nonce+"'; form-action 'self'; frame-ancestors 'none'" }});
  const html = `<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Herinneringen in het atelier</title><style nonce="${nonce}">${PUB17_STYLE}img{max-width:100%;max-height:240px}label,textarea{display:block;margin:.7rem 0}article{border-top:1px solid;padding:1rem 0}p{white-space:pre-wrap}</style><main><a href="/beheer/atelier30">Terug naar het atelier</a><h1>Herinneringen</h1><p>Afgeschermde voorbereiding. Gebruik een verzonnen verhaal of testbeeld. De geplande opschoning verwijdert de bijdrage vanaf tien minuten na ontvangst.</p><form id="send" method="post" enctype="multipart/form-data"><label>Jouw herinnering<textarea name="story" maxlength="2000"></textarea></label><label>Foto (JPEG, PNG of WebP, maximaal 5 MB)<input type="file" id="photo" accept="image/jpeg,image/png,image/webp"></label><label><input required name="rights" value="yes" type="checkbox"> Ik mag dit materiaal gebruiken.</label><label><input required name="privacy" value="yes" type="checkbox"> Mijn testbijdrage bevat uitsluitend fictief materiaal.</label><button>Verstuur naar het atelier</button><p role="status" id="msg"></p></form><h2>Ontvangen bijdragen</h2>${cards.join("") || "<p>Er zijn nog geen bijdragen.</p>"}</main><script nonce="${nonce}">${stripCanvasColorProfile.toString()}
const form=document.querySelector('#send');form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('button');button.disabled=true;const msg=document.querySelector('#msg');try{const data=new FormData(form);data.set('story',data.get('story').trim());const f=document.querySelector('#photo').files[0];if(f){if(f.size>5000000||!['image/jpeg','image/png','image/webp'].includes(f.type))throw Error('Kies een JPEG, PNG of WebP van maximaal 5 MB.');const b=await createImageBitmap(f);try{if(b.width*b.height>20000000)throw Error('Kies een foto kleiner dan 20 megapixel.');const scale=Math.min(1,1600/Math.max(b.width,b.height));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(b.width*scale));c.height=Math.max(1,Math.round(b.height*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(b,0,0,c.width,c.height);const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.84));if(!blob||blob.size>2000000)throw Error('Kies een kleinere foto.');data.set('photo',await stripCanvasColorProfile(blob),'beeld.jpg');}finally{b.close();}}if(!f&&!data.get('story'))throw Error('Voeg een verhaal of foto toe.');const res=await fetch(location.pathname,{method:'POST',body:data});if(!res.ok)throw Error('Ontvangst niet bevestigd. Controleer het overzicht.');location.replace(location.pathname);}catch(err){msg.textContent=err.message;button.disabled=false;}};</script></html>`;
  return new Response(html,{headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; img-src data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}

const firstRoundPrefix = "inzendingen/doek-01/";
const roundLabel=n=>String(n).padStart(2,"0");
const roundPrefix=n=>"inzendingen/doek-"+roundLabel(n)+"/";
function routeRound(label){if(!/^(0[1-9]|[1-6][0-9]|7[0-5])$/.test(label))return null;return CAL18_ROUNDS[Number(label)-1]||null;}
async function cleanLiveRounds(bucket,now){for(const entry of await intakeEntries(bucket,"inzendingen/doek-")){const m=/^inzendingen\/doek-(0[1-9]|[1-6][0-9]|7[0-5])\/[a-f0-9]{64}$/.exec(entry.key);if(!m)continue;const r=routeRound(m[1]);if(r&&now>=Date.parse(r.reveals_at)){await bucket.delete(entry.key);if(await bucket.head(entry.key))throw Error("Opschoning niet bevestigd");}}}
const visitorOrigins = ["https://75jaarverwondering.nl","https://www.75jaarverwondering.nl"];
function round35Open(env,now,round=CAL18_ROUNDS[0]) {
  const enabled=round.number===1?env.INZENDINGEN_DOEK_01==="open":env.INZENDINGEN_VOLGENDE_RONDES==="open";
  return enabled && !!env.TURNSTILE_SECRET &&
    now >= Date.parse(round.opens_at) && now < Date.parse(round.closes_at);
}
async function visitor35(request,env,path,round=CAL18_ROUNDS[0]) {
  const label=roundLabel(round.number),route="/doek"+label+"/",prefix=roundPrefix(round.number);
  const origin = request.headers.get("Origin");
  const reply=(value,status=200)=>{
    const response=json(value,status);
    if(visitorOrigins.includes(origin))response.headers.set("Access-Control-Allow-Origin",origin);
    response.headers.set("Vary","Origin");
    return response;
  };
  if(!visitorOrigins.includes(origin))return reply({error:"Ongeldige herkomst"},403);
  if(new URL(request.url).search)return reply({error:"Geen parameters toegestaan"},400);
  const open=()=>round35Open(env,Date.now(),round);
  if(path===route+"status" && request.method==="GET")return reply({open:open(),number:round.number,version:"0.38"});
  if(request.method!=="POST")return reply({error:"Methode niet toegestaan"},405);
  const bucket=env.ATELIER_BUCKET;
  try {
    if(path===route+"wis"){
      const form=await readIntake(request),code=form.get("code");
      if(typeof code!=="string"||!/^[a-f0-9]{32}$/.test(code))return reply({error:"Controleer je verwijdercode."},400);
      const key=prefix+await k22Hash(code);await bucket.delete(key);if(await bucket.head(key))return reply({error:"Verwijdering niet bevestigd."},503);
      return reply({deleted:true});
    }
    if(path!==route+"inzenden")return reply({error:"Onbekende route"},404);
    if(!open())return reply({error:"Deze schilderronde is gesloten."},403);
    const form=await readIntake(request),story=form.get("story"),file=form.get("photo"),token=form.get("cf-turnstile-response");
    if(!k22Story(story)||(!story&&!file)||form.get("rights")!=="yes"||form.get("privacy")!=="yes")return reply({error:"Controleer de bijdrage en beide verklaringen."},400);
    if(typeof token!=="string"||!token||token.length>2048)return reply({error:"Voltooi de veiligheidscontrole."},403);
    const check=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token}),signal:AbortSignal.timeout(8000)});
    const verified=await check.json();
    if(!check.ok||!verified.success||verified.hostname!==new URL(origin).hostname||verified.action!=="doek"+label)return reply({error:"Veiligheidscontrole mislukt."},403);
    let photo="";
    if(file){if(typeof file==="string"||file.size>K22_PHOTO)return reply({error:"Ongeldige foto."},400);
      const bytes=new Uint8Array(await file.arrayBuffer());if(!k22Jpeg(bytes))return reply({error:"Ongeldige JPEG."},400);
      photo="data:image/jpeg;base64,"+k22B64(bytes);}
    const code=crypto.randomUUID().replaceAll("-","");
    const key=prefix+await k22Hash(code);
    if(!open())return reply({error:"Deze schilderronde is gesloten."},403);
    const saved=await bucket.put(key,JSON.stringify({story,photo}),{onlyIf:{etagDoesNotMatch:"*"},customMetadata:{selected:"no",expires:String(Date.parse(round.reveals_at))}});
    if(!saved)return reply({error:"Opslag niet bevestigd."},503);
    if(Date.now()>=Date.parse(round.reveals_at)){await bucket.delete(key);return reply({error:"Deze schilderronde is afgelopen."},409);}
    return reply({code},201);
  }catch{return reply({error:"Verwerking niet bevestigd. Controleer je verbinding."},503);}
}

async function browserBeheer(request, env, ctx, path, method) {
  if (!(await browserAuthorized(ctx, env))) return json({error:"Cloudflare Access vereist"},403);
  const liveMatch=/^\/beheer\/doek(0[1-9]|[1-6][0-9]|7[0-5])(?:\/|$)/.exec(path);if(liveMatch)return intake34(request,env,true,routeRound(liveMatch[1]));
  if (path === intakePath || path.startsWith(intakePath+"/")) return intake34(request,env);
  if (method === "GET" && (path === "/beheer" || path === "/beheer/")) return beheerPagina();
  if (method === "GET" && path === "/beheer/inzendproef") return inzendProefPagina();
  if (method === "GET" && path === "/beheer/website-opslagproef") return websiteOpslagPagina();
  if (method === "GET" && path === "/beheer/rondeproef") return round14Page();
  if (method === "GET" && path === "/beheer/kunstwerkproef") return art16Page();
  if (method === "GET" && path === "/beheer/publicatieproef") return pub17Page();
  if (method === "GET" && path === "/beheer/kalenderproef") return cal18Page();
  if (method === "GET" && path === "/beheer/cyclusproef") return c19Page();
  if(method==="GET"&&path==="/beheer/koppelproef")return k21Page();
  if(method==="GET"&&path==="/beheer/formulierkoppeling")return k22Page();
  if(method==="GET"&&path==="/beheer/kunstintegratie")return k26Page();
  if(method==="GET"&&path==="/beheer/galerij27")return g27Page();
  if(method==="GET"&&path==="/beheer/publicatie29")return p29Page();
  if(method==="GET"&&path==="/beheer/atelier30")return a30Page();
  if(method==="GET"&&path==="/beheer/herinneringen31")return h31Page();
  if(method==="GET"&&path==="/beheer/keten32")return i32Page();
  if(method==="GET"&&path==="/beheer/keten32-inzenden")return i32Page(true);
  if(method==="GET"&&path.startsWith("/beheer/publicatie29/"))return p29Image(request,env.ATELIER_BUCKET,path);
  if(method==="GET"&&path.startsWith("/beheer/galerij27/beeld/"))return g27Api(request,env.ATELIER_BUCKET,path);
  if (request.headers.get("X-Atelier-Request") !== "1") return json({error:"Niet toegestaan"},403);
  if (method !== "GET" && request.headers.get("Origin") !== new URL(request.url).origin)
    return json({error:"Ongeldige herkomst"},403);
  if(path==="/beheer/api/koppelproef"||path.startsWith("/beheer/api/koppelproef/"))return k21Admin(env.ATELIER_BUCKET,path,method);
  if(path==="/beheer/api/formulierkoppeling"||path.startsWith("/beheer/api/formulierkoppeling/"))return k22Admin(env.ATELIER_BUCKET,path,method);
  if(path.startsWith("/beheer/api/kunstintegratie/"))return k26Api(request,env.ATELIER_BUCKET,path,method);
  if(path==="/beheer/api/galerij27"&&method==="GET")return g27Api(request,env.ATELIER_BUCKET,path);
  if(path==="/beheer/api/publicatie29"||path.startsWith("/beheer/api/publicatie29/"))return p29Api(request,env.ATELIER_BUCKET,path,method);
  if(path==="/beheer/api/atelier30"||path.startsWith("/beheer/api/atelier30/"))return a30Api(request,env,path,method);
  if(path==="/beheer/api/herinneringen31"||path.startsWith("/beheer/api/herinneringen31/"))return h31Api(request,env.ATELIER_BUCKET,path,method);
  if(path==="/beheer/api/keten32"||path.startsWith("/beheer/api/keten32/"))return i32Api(request,env,path,method);
  if (path === "/beheer/api/cyclusproef" || path.startsWith("/beheer/api/cyclusproef/")) return c19Api(env.ATELIER_BUCKET,path,method);
  if (path === "/beheer/api/publicatieproef" || path.startsWith("/beheer/api/publicatieproef/")) return pub17Api(env.ATELIER_BUCKET,path,method);
  if (path === "/beheer/api/kunstwerkproef" || path.startsWith("/beheer/api/kunstwerkproef/")) return art16Api(env.ATELIER_BUCKET,path,method);
  if (path === "/beheer/api/rondeproef" || path.startsWith("/beheer/api/rondeproef/")) return round14Api(env.ATELIER_BUCKET,path,method);
  if (path === "/beheer/api/website-opslagproef") {
    if(method!=="GET"&&method!=="DELETE")return json({error:"Methode niet toegestaan"},405);
    return proef(method,env.ATELIER_BUCKET,STORAGE_KEY,STORAGE_DATA);
  }
  if (path === "/beheer/api/inzendproef") return formProef(request,env.ATELIER_BUCKET,method);
  if (path === "/beheer/api/herinneringen" || path.startsWith("/beheer/api/herinneringen/")) return testApi(env.ATELIER_BUCKET,path,method);
  if (path === "/beheer/api/proef") return proef(method, env.ATELIER_BUCKET, FOTO_KEY, FOTO_DATA);
  if (method === "GET" && path === "/beheer/api/status") {
    try {
      const page = await env.ATELIER_BUCKET.list({limit:1});
      return json({storageConnected:true,storageEmpty:page.objects.length===0&&!page.truncated,acceptingSubmissions:false});
    } catch { return json({error:"Opslag niet beschikbaar"},503); }
  }
  return json({error:"Niet gevonden"},404);
}

// Alleen publieke, niet-persoonlijke status. Geen opslagtoegang en geen inzending.
function websiteStatus(request){
  const origin=request.headers.get("Origin");
  const allowed=new Set(["https://75jaarverwondering.nl","https://www.75jaarverwondering.nl"]);
  if(origin&&!allowed.has(origin))return json({error:"Ongeldige herkomst"},403);
  const response=json({atelier:"75 jaar verwondering",version:"0.15",connectionTest:true,acceptingSubmissions:false});
  const headers=new Headers(response.headers);
  headers.set("Vary","Origin");
  if(origin)headers.set("Access-Control-Allow-Origin",origin);
  return new Response(response.body,{status:response.status,headers});
}

// Transportproef: geen R2-binding, geen log van inhoud, geen terugsturen van invoer.
const STORAGE_KEY="proef/v13/website.json";
const STORAGE_RECORD={...FORM_RECORD,id:"WEB-PROEF-001",title:"Beveiligde herinnering uit de website"};
const STORAGE_DATA=JSON.stringify(STORAGE_RECORD);
const ROUND14_ITEMS=[
  {...FORM_RECORD,id:"RONDE-14-001",round:14,title:"Het eerste bezoek",story:FORM_RECORD.story},
  {...FORM_RECORD,id:"RONDE-14-002",round:14,title:"Het kronkelpad",story:"Fictieve test: een kronkelend pad langs oude bomen."},
  {...FORM_RECORD,id:"RONDE-14-003",round:14,title:"Een avond vol licht",story:"Fictieve test: gouden lichtjes boven een stil dorpsplein."}
];
const round14Key=item=>"proef/v14/ronde/"+item.id+".json";
const round14Data=(item,selected)=>JSON.stringify({...item,selected});
async function readRound14(bucket,item){
  const obj=await bucket.get(round14Key(item));
  if(!obj)return null;
  const no=round14Data(item,false),yes=round14Data(item,true);
  if(obj.size>Math.max(new TextEncoder().encode(no).length,new TextEncoder().encode(yes).length))throw Error("Onverwachte proefinhoud");
  const raw=await obj.text();
  if(raw!==no&&raw!==yes)throw Error("Onverwachte proefinhoud");
  return {record:JSON.parse(raw),etag:obj.etag};
}
const ROUND15_PLAN="proef/v15/plan.json",ROUND15_RECEIPT="proef/v15/gewist.json",ROUND15_TICK="proef/v15/cron.json";
const ROUND15_MIN=60000;
async function round15Meta(bucket,key){
  const obj=await bucket.get(key);
  if(!obj)return null;
  if(obj.size>512)throw Error("Onverwachte proefstatus");
  const v=JSON.parse(await obj.text());
  const expected=key===ROUND15_PLAN?["startedAt","closeAt","purgeAt"]:key===ROUND15_RECEIPT?["verifiedAt"]:["checkedAt"];
  if(!v||Object.keys(v).sort().join(",")!==expected.slice().sort().join(",")||expected.some(k=>!Number.isSafeInteger(v[k])||v[k]<=0))throw Error("Onverwachte proefstatus");
  if(key===ROUND15_PLAN&&(v.closeAt!==v.startedAt+2*ROUND15_MIN||v.purgeAt!==v.startedAt+4*ROUND15_MIN))throw Error("Ongeldige proefplanning");
  return v;
}
async function round15State(bucket,now=Date.now()){
  const plan=await round15Meta(bucket,ROUND15_PLAN);
  if(!plan)return {phase:"niet gestart",plan:null};
  return {phase:now<plan.closeAt?"open":now<plan.purgeAt?"gesloten":"verwijdermoment bereikt",plan};
}
async function round15Allows(bucket){
  const state=await round15State(bucket);
  return state.phase==="niet gestart"||state.phase==="open";
}
async function round15Cron(bucket,now=Date.now()){
  const state=await round15State(bucket,now);
  if(state.phase!=="verwijdermoment bereikt"){
    await bucket.put(ROUND15_TICK,JSON.stringify({checkedAt:now}),{httpMetadata:{contentType:"application/json"}});
    return;
  }
  const receipt=await round15Meta(bucket,ROUND15_RECEIPT);
  // Eerst alle drie vaste objecten valideren. Nooit een wildcard of een hele bucket wissen.
  const found=[];
  for(const item of ROUND14_ITEMS){if(await readRound14(bucket,item))found.push(item);}
  if(found.length&&receipt)await bucket.delete(ROUND15_RECEIPT);
  for(const item of found)await bucket.delete(round14Key(item));
  for(const item of ROUND14_ITEMS)if(await bucket.head(round14Key(item)))throw Error("Afwezigheid niet bevestigd");
  if(!receipt||found.length)await bucket.put(ROUND15_RECEIPT,JSON.stringify({verifiedAt:Date.now()}),{httpMetadata:{contentType:"application/json"}});
}
async function round15Status(bucket){
  const state=await round15State(bucket),tick=await round15Meta(bucket,ROUND15_TICK),receipt=await round15Meta(bucket,ROUND15_RECEIPT);
  const items=[];
  for(const item of ROUND14_ITEMS){const found=await readRound14(bucket,item);if(found)items.push(found.record);}
  const verified=!!(state.plan&&receipt&&receipt.verifiedAt>=state.plan.purgeAt&&items.length===0);
  return {items,phase:verified?"gewist en gecontroleerd":state.phase,plan:state.plan,tick:tick?.checkedAt||null,verifiedAt:verified?receipt.verifiedAt:null,acceptingSubmissions:false};
}
async function round15Start(bucket){
  const now=Date.now(),tick=await round15Meta(bucket,ROUND15_TICK);
  if(!tick||now-tick.checkedAt>180000||tick.checkedAt>now)return json({error:"Cron nog niet recent bevestigd"},409);
  if(await round15Meta(bucket,ROUND15_PLAN))return json({error:"Proef al gestart"},409);
  if(await round15Meta(bucket,ROUND15_RECEIPT))return json({error:"Onverwachte afsluitstatus"},409);
  for(const item of ROUND14_ITEMS)if(!await readRound14(bucket,item))return json({error:"Eerst alle drie proefinzendingen ontvangen"},409);
  const plan={startedAt:now,closeAt:now+2*ROUND15_MIN,purgeAt:now+4*ROUND15_MIN};
  const saved=await bucket.put(ROUND15_PLAN,JSON.stringify(plan),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
  return saved?json({started:true,plan}):json({error:"Proef al gestart"},409);
}

async function round14Api(bucket,path,method){
  try{
    if(path==="/beheer/api/rondeproef"&&method==="GET")return json(await round15Status(bucket));
    if(path==="/beheer/api/rondeproef/start"&&method==="POST")return round15Start(bucket);
    if(!await round15Allows(bucket))return json({error:"Proefronde gesloten"},409);
    const match=/^\/beheer\/api\/rondeproef\/(RONDE-14-00[123])(?:\/(selecteer|deselecteer))?$/.exec(path);
    if(!match)return json({error:"Niet gevonden"},404);
    const item=ROUND14_ITEMS.find(x=>x.id===match[1]),action=match[2];
    if(!((action&&method==="POST")||(!action&&method==="DELETE")))return json({error:"Methode niet toegestaan"},405);
    const current=await readRound14(bucket,item);
    if(!current)return json({error:"Niet gevonden"},404);
    if(action){
      if(!await round15Allows(bucket))return json({error:"Proefronde gesloten"},409);
      const updated=await bucket.put(round14Key(item),round14Data(item,action==="selecteer"),{onlyIf:{etagMatches:current.etag},httpMetadata:{contentType:"application/json"}});
      return updated?json({updated:true}):json({error:"Gelijktijdige wijziging; vernieuw"},409);
    }
    await bucket.delete(round14Key(item));
    if(await bucket.head(round14Key(item)))return json({error:"Afwezigheid niet bevestigd"},503);
    return json({deleted:true});
  }catch{return json({error:"Opslagbewerking niet beschikbaar of onverwachte inhoud"},503);}
}
async function websiteTransport(request,env,store=false,roundItem=null,cycle=null,link21=null){
  const origin=request.headers.get("Origin");
  if(origin!=="https://75jaarverwondering.nl"&&origin!=="https://www.75jaarverwondering.nl")
    return json({error:"Ongeldige herkomst"},403);
  const reply=(value,status=200)=>{
    const response=json(value,status), headers=new Headers(response.headers);
    headers.set("Access-Control-Allow-Origin",origin);
    headers.set("Vary","Origin");
    return new Response(response.body,{status:response.status,headers});
  };
  if(request.method!=="POST")return reply({error:"Methode niet toegestaan"},405);
  if(roundItem&&!cycle&&!link21){try{if(!await round15Allows(env.ATELIER_BUCKET))return reply({error:"Proefronde gesloten"},409);}catch{return reply({error:"Rondestatus niet beschikbaar"},503);}}
  const type=request.headers.get("Content-Type")||"";
  if(!type.toLowerCase().startsWith("multipart/form-data;")||type.length>256)
    return reply({error:"Ongeldig proefformulier"},415);
  if(Number(request.headers.get("Content-Length")||0)>8192)
    return reply({error:"Proefformulier te groot"},413);
  const reader=request.body?.getReader();
  if(!reader)return reply({error:"Leeg proefformulier"},400);
  const chunks=[];let total=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      total+=value.byteLength;
      if(total>8192){await reader.cancel();return reply({error:"Proefformulier te groot"},413);}
      chunks.push(value);
    }
    const form=await new Response(new Blob(chunks),{headers:{"Content-Type":type}}).formData();
    if([...form.keys()].sort().join(",")!==(link21?"permit,photo,privacy,rights,story,turnstile":"photo,privacy,rights,story,turnstile")||
       form.get("story")!==(roundItem||FORM_RECORD).story||form.get("rights")!=="yes"||form.get("privacy")!=="yes")
      return reply({error:"Alleen vaste fictieve proefgegevens toegestaan"},400);
    const photo=form.get("photo"),expected=atob(FORM_RECORD.photo.split(",")[1]);
    if(typeof photo==="string"||!photo||photo.type!=="image/png"||photo.name!=="proef.png"||photo.size!==expected.length)
      return reply({error:"Alleen vaste PNG-testafbeelding toegestaan"},400);
    const bytes=new Uint8Array(await photo.arrayBuffer());
    for(let i=0;i<bytes.length;i++)if(bytes[i]!==expected.charCodeAt(i))
      return reply({error:"Afwijkende testafbeelding"},400);
    const token=form.get("turnstile");
    if(typeof token!=="string"||!token.trim()||token.length>2048)
      return reply({error:"Veiligheidscontrole vereist"},403);
    if(typeof env.TURNSTILE_SECRET!=="string"||!env.TURNSTILE_SECRET.trim())
      return reply({error:"Veiligheidscontrole niet beschikbaar",diagnostic:"T01"},503);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
    try{
      const response=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{
        method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
        body:new URLSearchParams({secret:env.TURNSTILE_SECRET.trim(),response:token}),
        redirect:"manual",signal:controller.signal
      });
      const validation=await response.json().catch(()=>null);
      const codes=Array.isArray(validation?.["error-codes"])?validation["error-codes"]:[];
      if(codes.includes("invalid-input-secret")||codes.includes("missing-input-secret"))
        return reply({error:"Veiligheidscontrole niet beschikbaar",diagnostic:"T02"},503);
      if(!response.ok)return reply({error:"Veiligheidscontrole niet beschikbaar",diagnostic:"T03"},503);
      if(!validation)return reply({error:"Veiligheidscontrole niet beschikbaar",diagnostic:"T04"},503);
      if(validation.success!==true)
        return reply({error:"Veiligheidscontrole niet geslaagd",diagnostic:codes.includes("timeout-or-duplicate")?"T05":codes.includes("internal-error")?"T06":"T07"},403);
      if(validation.hostname!==new URL(origin).hostname||validation.action!==(link21?"koppel_proef":roundItem?"ronde_proef":store?"opslag_proef":"transport_proef"))
        return reply({error:"Veiligheidscontrole niet geslaagd",diagnostic:"T08"},403);
    }catch{return reply({error:"Veiligheidscontrole niet beschikbaar",diagnostic:controller.signal.aborted?"T09":"T10"},503);}
    finally{clearTimeout(timer);}
    if(link21){try{const r=await k21Store(env.ATELIER_BUCKET,link21,form.get("permit"));return r.error?reply({error:r.error},r.status):reply(r,201);}catch{return reply({error:"Opslag niet bevestigd"},503);}}
    if(cycle){try{const result=await c19Submit(env.ATELIER_BUCKET,cycle.n,cycle.id);if(result.error)return reply({error:result.error},result.status);return reply({version:"0.19",roundTest:true,id:roundItem.id,storageTest:true,storyVerified:true,photoVerified:true,turnstileVerified:true,stored:true,acceptingSubmissions:false},201);}catch{return reply({error:"Opslag niet beschikbaar"},503);}}
    if(roundItem){
      try{
        const bucket=env.ATELIER_BUCKET,key=round14Key(roundItem),data=round14Data(roundItem,false);
        if(!await round15Allows(bucket))return reply({error:"Proefronde gesloten"},409);
        const saved=await bucket.put(key,data,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
        if(!saved)return reply({error:"Proefinzending bestaat al; wis deze eerst"},409);
        if(!await round15Allows(bucket))return reply({error:"Proefronde gesloten"},409);
        const current=await readRound14(bucket,roundItem);
        if(!current)return reply({error:"Opslag niet bevestigd"},503);
        return reply({version:"0.15",roundTest:true,id:roundItem.id,storageTest:true,storyVerified:true,photoVerified:true,turnstileVerified:true,stored:true,acceptingSubmissions:false},201);
      }catch{return reply({error:"Opslag niet beschikbaar"},503);}
    }
    if(store){
      try{
        const bucket=env.ATELIER_BUCKET;
        const saved=await bucket.put(STORAGE_KEY,STORAGE_DATA,{onlyIf:new Headers({"If-None-Match":"*"}),httpMetadata:{contentType:"application/json"}});
        if(!saved)return reply({error:"Proefinzending bestaat al; wis deze eerst"},409);
        const object=await bucket.get(STORAGE_KEY);
        if(!object||object.size!==new TextEncoder().encode(STORAGE_DATA).length||await object.text()!==STORAGE_DATA)
          return reply({error:"Opslag niet bevestigd"},503);
        return reply({version:"0.15",storageTest:true,storyVerified:true,photoVerified:true,turnstileVerified:true,stored:true,acceptingSubmissions:false},201);
      }catch{return reply({error:"Opslag niet beschikbaar"},503);}
    }
    return reply({version:"0.15",transportTest:true,storyVerified:true,photoVerified:true,turnstileVerified:true,stored:false,acceptingSubmissions:false});
  }catch{return reply({error:"Proefverzoek kon niet worden verwerkt"},400);}
}


const G28_ORIGINS=["https://75jaarverwondering.nl","https://www.75jaarverwondering.nl"];
function g28Catalog(c,now){
 if(!g27Validate(c)||!Number.isFinite(now))throw Error("Ongeldige catalogus");
 return c.filter(x=>x.publishedAt<=now&&Date.parse(CAL18_ROUNDS[x.number-1].reveals_at)<=now).map(x=>({number:x.number,image:"/collectie/beeld/"+x.number,publishedAt:new Date(x.publishedAt).toISOString()}));
}
function g28View(c,now){const cal=cal18State(now);return {version:"0.28",serverTime:new Date(now).toISOString(),phase:cal.phase,current:cal.round?.number||null,nextAt:cal.nextAt,acceptingSubmissions:false,paintings:g28Catalog(c,now),rounds:CAL18_ROUNDS.map(r=>({number:r.number,title:r.title,opens_at:r.opens_at,closes_at:r.closes_at,reveals_at:r.reveals_at}))};}
async function g28Public(request,env,path){
 const u=new URL(request.url),origin=request.headers.get("Origin");
 const reply=(value,status=200)=>{const r=json(value,status),h=new Headers(r.headers);h.set("Vary","Origin");if(G28_ORIGINS.includes(origin))h.set("Access-Control-Allow-Origin",origin);return new Response(r.body,{status:r.status,headers:h});};
 if(request.method!=="GET")return reply({error:"Methode niet toegestaan"},405);
 if(u.search)return reply({error:"Geen parameters toegestaan"},400);
 if(origin&&!G28_ORIGINS.includes(origin))return reply({error:"Ongeldige herkomst"},403);
 try{
 const b=env.ATELIER_BUCKET,now=Date.now(),c=await g27Read(b);
 if(path==="/collectie/status")return reply(g28View(c,now));
 const m=/^\/collectie\/beeld\/([1-9][0-9]?)$/.exec(path);
 if(!m||!g28Catalog(c,now).some(x=>x.number===Number(m[1])))return reply({error:"Niet beschikbaar"},404);
 const o=await b.get(g27ImageKey(Number(m[1])));if(!o||o.size>K22_PHOTO)return reply({error:"Niet beschikbaar"},404);
 const bytes=new Uint8Array(await o.arrayBuffer());if(!k22Jpeg(bytes))return reply({error:"Niet beschikbaar"},503);
 return new Response(bytes,{headers:{"Content-Type":"image/jpeg","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Disposition":"inline"}});
 }catch{return reply({error:"Collectie tijdelijk niet beschikbaar"},503);}
}


// 0.33: visitor calendar only. No intake, body reading or storage.
function f33View(now){
 const c=cal18State(now),r=c.round;
 return {version:"0.33",serverTime:new Date(now).toISOString(),phase:c.phase,round:r?{number:r.number,title:r.title,opens_at:r.opens_at,closes_at:r.closes_at,reveals_at:r.reveals_at}:null,nextAt:c.nextAt,acceptingSubmissions:false,submissionReady:false,privacyReady:false,deletionReady:false};
}
function f33Route(req,path,now=Date.now()){
 const origin=req.headers.get("Origin"),allowed=["https://75jaarverwondering.nl","https://www.75jaarverwondering.nl"];
 const reply=(value,status=200)=>{const r=json(value,status),h=new Headers(r.headers);h.set("Vary","Origin");if(allowed.includes(origin))h.set("Access-Control-Allow-Origin",origin);return new Response(r.body,{status:r.status,headers:h});};
 if(origin!==null&&!allowed.includes(origin))return reply({error:"Ongeldige herkomst"},403);
 if(new URL(req.url).search)return reply({error:"Geen parameters toegestaan"},400);
 if(path==="/inzenden/status"){if(req.method!=="GET")return reply({error:"Methode niet toegestaan"},405);return reply(f33View(now));}
 if(req.method!=="POST")return reply({error:"Methode niet toegestaan"},405);
 return reply({error:"Het atelier is nog gesloten",acceptingSubmissions:false},503);
}

export default {
  async scheduled(controller,env,ctx){const results=await Promise.allSettled([cleanLiveRounds(env.ATELIER_BUCKET,Date.now()),cleanIntake(env.ATELIER_BUCKET,Date.now()),round15Cron(env.ATELIER_BUCKET),c19Cron(env.ATELIER_BUCKET),k21Cron(env.ATELIER_BUCKET),k22Cron(env.ATELIER_BUCKET),k26Cron(env.ATELIER_BUCKET),p29Cron(env.ATELIER_BUCKET),a30Cron(env),h31Cron(env.ATELIER_BUCKET),i32Cron(env.ATELIER_BUCKET)]);if(results.some(r=>r.status==="rejected"))throw Error("Geplande proefcontrole niet bevestigd");},
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    const method = request.method;
    const visitorMatch=/^\/doek(0[1-9]|[1-6][0-9]|7[0-5])\/(status|inzenden|wis)$/.exec(path);if(visitorMatch)return visitor35(request,env,path,routeRound(visitorMatch[1]));
    if(path==="/inzenden/status"||path==="/submit"||path==="/inzenden/wis")return f33Route(request,path);
    if(path==="/collectie/status"||path.startsWith("/collectie/beeld/"))return g28Public(request,env,path);

    const k22match=/^\/website-formulierkoppeling\/(both|story|photo)(\/wis)?$/.exec(path);
    if(k22match)return k22match[2]?k22DeleteRequest(request,env,k22match[1]):k22Transport(request,env,k22match[1]);
    const k21match=/^\/website-koppelproef\/(manual|auto)(\/wis)?$/.exec(path);
    if(k21match)return k21match[2]?k21DeleteRequest(request,env,k21match[1]):websiteTransport(request,env,false,ROUND14_ITEMS[0],null,k21match[1]);
    if(path==="/galerij-cyclusproef"){if(method!=="GET")return json({error:"Methode niet toegestaan"},405);return c19Gallery(env.ATELIER_BUCKET);}
    const cycleMatch=/^\/website-cyclus-proef\/([12])\/RONDE-14-00([123])$/.exec(path);
    if(cycleMatch)return websiteTransport(request,env,false,ROUND14_ITEMS[Number(cycleMatch[2])-1],{n:Number(cycleMatch[1]),id:C19_IDS[Number(cycleMatch[2])-1]});
    if(path==="/kalender-status"){if(method!=="GET")return json({error:"Methode niet toegestaan"},405);return cal18Status(request);}
    if(path==="/galerij-proef"){if(method!=="GET")return json({error:"Methode niet toegestaan"},405);return pub17Gallery(env.ATELIER_BUCKET);}
    if(path==="/website-transport-proef")return websiteTransport(request,env);
    if(path==="/website-opslag-proef")return websiteTransport(request,env,true);
    const roundMatch=/^\/website-ronde-proef\/(RONDE-14-00[123])$/.exec(path);
    if(roundMatch)return websiteTransport(request,env,false,ROUND14_ITEMS.find(x=>x.id===roundMatch[1]));
    if(path==="/website-status"){
      if(method!=="GET")return json({error:"Methode niet toegestaan"},405);
      return websiteStatus(request);
    }

    if (method === "GET" && (path === "/" || path === "/status")) {
      return json({ atelier: "75 jaar verwondering", version: "0.38", acceptingSubmissions: false, roundStatusEndpoint: "doekNN/status" });
    }

    if (path === "/beheer" || path.startsWith("/beheer/")) {
      return browserBeheer(request, env, ctx, path, method);
    }

    if (path === "/admin" || path.startsWith("/admin/")) {
      if (!(await authorized(request, env.ADMIN_TOKEN))) {
        return json({ error: "Niet toegestaan" }, 401);
      }
      if (path === "/admin/proef") {
        return proef(method, env.ATELIER_BUCKET);
      }
      if (method === "GET" && path === "/admin/status") {
        try {
          const page = await env.ATELIER_BUCKET.list({ limit: 1 });
          return json({ storageConnected: true, storageEmpty: page.objects.length === 0 && !page.truncated, acceptingSubmissions: false });
        } catch {
          return json({ error: "Opslag niet beschikbaar" }, 503);
        }
      }
      return json({ error: "Niet gevonden" }, 404);
    }

    return json({ error: "Niet gevonden" }, 404);
  }
};
