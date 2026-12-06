// Proefversie 0.4 – gesloten atelier; vaste fictieve tekst en PNG in afgeschermde browserproef.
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

function beheerPagina() {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Beheerdersatelier – afgeschermde proef</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#f8f1e4;color:#293b32;font:16px/1.6 system-ui,sans-serif}header,footer{background:#203128;color:#e4cda0;padding:1.2rem 5%}header{font:1.4rem Georgia,serif}.hero{background:#25382e;color:#f5e6ca;padding:2rem 5%;border-bottom:4px solid #ac8b52}.inner,main{max-width:900px;margin:auto}main{padding:1.5rem 5% 3rem}h1,h2,h3{font-family:Georgia,serif;font-weight:normal;line-height:1.2}h1{font-size:clamp(2rem,5vw,3.8rem);margin:.3rem 0}h2{font-size:1.8rem}.eyebrow{font-size:.75rem;letter-spacing:.13em;text-transform:uppercase;font-weight:700}.notice{background:#eee3cf;border-left:3px solid #a48a55;padding:1rem;margin-bottom:1.2rem}.panel{background:#fffaf0;border:1px solid #cbb994;border-top:3px solid #a68b54;border-radius:5px;padding:1.2rem;margin-bottom:1rem}.row{display:flex;gap:.65rem;flex-wrap:wrap}button{font:inherit;border:1px solid #a68b54;border-radius:4px;padding:.65rem 1rem;background:#25382e;color:#f5e6ca;cursor:pointer}button:disabled{opacity:.5;cursor:default}button.remove{background:#fffaf0;color:#873f32;border-color:#b68b7c}button:focus-visible{outline:3px solid #bf8c39;outline-offset:3px}#entry{white-space:pre-wrap;overflow-wrap:anywhere}#msg{min-height:1.5em}.muted{color:#665d50;font-size:.88rem}[hidden]{display:none!important}
</style></head><body><header>75 jaar verwondering</header><div class="hero"><div class="inner"><div class="eyebrow">Het atelier achter de schermen</div><h1>Beheerdersatelier</h1><p>Afgeschermde proef met de echte Europese opslagruimte.</p></div></div>
<main><div class="notice"><strong>Proefstand – geen echte inzendingen.</strong> De openbare inzendfunctie blijft gesloten. Alleen een vooraf vastgelegde fictieve herinnering met een getekende PNG-testafbeelding kan worden aangemaakt, gelezen en verwijderd.</div>
<section class="panel"><div class="eyebrow">Doek 01 · 22–26 december 2026</div><h2>Waar het allemaal begon</h2><p>Opslagstatus: <strong id="storage">Nog niet gecontroleerd</strong></p><p>Fictieve herinnering: <strong id="count">–</strong></p><div class="row"><button id="refresh" type="button">Vernieuwen</button><button id="create" type="button" disabled>Maak proefinzending</button><button class="remove" id="remove" type="button" disabled>Wis proefinzending</button></div><p id="msg" role="status" aria-live="polite"></p></section>
<section class="panel" id="card" hidden><div class="eyebrow">PROEF-001 · Fictief</div><h2>Het eerste bezoek</h2><p id="entry"></p><img id="testphoto" alt="Getekend fictief huisje in het bos" width="288" height="192" hidden></section><p class="muted">Deze versie toont uitsluitend het vaste proefobject. Geen echte foto's, echte bijdragen of selectiebeheer. Verwijderen betreft alleen dit object.</p></main><footer><em>Herinneringen verdwijnen. De magie blijft.</em></footer>
<script nonce="${nonce}">
const $=id=>document.getElementById(id);
let busy=false,known=false,present=false;
function controls(){ $('refresh').disabled=busy; $('create').disabled=busy||!known||present; $('remove').disabled=busy||!known||!present; }
async function api(path,method='GET'){
 const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Accept':'application/json','X-Atelier-Request':'1'}});
 let data;try{data=await r.json()}catch{throw new Error('Geen geldig antwoord. Meld opnieuw aan indien nodig.')}
 return {status:r.status,data};
}
function clearImage(){ $('testphoto').hidden=true; $('testphoto').removeAttribute('src'); }
async function refresh(){
 clearImage();
 known=false;controls();$('storage').textContent='Wordt gecontroleerd…';$('count').textContent='–';$('card').hidden=true;$('entry').textContent='';
 const a=await api('/beheer/api/status');if(a.status!==200||a.data.storageConnected!==true)throw new Error('Opslag niet beschikbaar of toegang geweigerd.');
 $('storage').textContent=a.data.storageEmpty?'Bereikbaar en leeg':'Bereikbaar, bevat objecten';
 const b=await api('/beheer/api/proef');
 if(b.status===404&&b.data.error==='Geen proefobject gevonden'){present=false;$('count').textContent='0';}
 else if(b.status===200&&b.data.submission?.synthetic===true&&b.data.submission.id==='PROEF-001'){present=true;$('count').textContent='1';$('entry').textContent=b.data.submission.story;const photo=b.data.submission.photo;if(typeof photo!=='string'||!photo.startsWith('data:image/png;base64,')||photo.length>10000)throw new Error('Testafbeelding ontbreekt.');$('testphoto').src=photo;$('testphoto').hidden=false;$('card').hidden=false;}
 else throw new Error('Proefobject kan niet worden gecontroleerd.');
 known=true;controls();
}
async function run(action){
 if(busy)return;busy=true;controls();$('msg').textContent='';
 try{await action()}catch(e){clearImage();known=false;$('storage').textContent='Niet bevestigd';$('count').textContent='–';$('card').hidden=true;$('entry').textContent='';$('msg').textContent=e.message||'Verzoek mislukt.';}finally{busy=false;controls();}
}
$('refresh').onclick=()=>run(async()=>{await refresh();$('msg').textContent='Opslag gecontroleerd.';});
$('create').onclick=()=>run(async()=>{const r=await api('/beheer/api/proef','POST');if(r.status!==201)throw new Error('Aanmaken niet bevestigd. Vernieuw de status.');await refresh();$('msg').textContent='Proefverhaal en testafbeelding opgeslagen en teruggelezen.';});
$('remove').onclick=()=>{if(confirm('Uitsluitend de fictieve proefinzending wissen?'))run(async()=>{const r=await api('/beheer/api/proef','DELETE');if(r.status!==200||r.data.deleted!==true)throw new Error('Verwijdering niet bevestigd. Vernieuw de status.');await refresh();$('msg').textContent=present?'Proefobject nog aanwezig.':'Proefverhaal en testafbeelding gewist; afwezigheid gecontroleerd.';});};
window.addEventListener('pagehide',()=>{clearImage();$('entry').textContent='';$('card').hidden=true;});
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

async function browserBeheer(request, env, ctx, path, method) {
  if (!(await browserAuthorized(ctx, env))) return json({error:"Cloudflare Access vereist"},403);
  if (method === "GET" && (path === "/beheer" || path === "/beheer/")) return beheerPagina();
  if (request.headers.get("X-Atelier-Request") !== "1") return json({error:"Niet toegestaan"},403);
  if (method !== "GET" && request.headers.get("Origin") !== new URL(request.url).origin)
    return json({error:"Ongeldige herkomst"},403);
  if (path === "/beheer/api/proef") return proef(method, env.ATELIER_BUCKET, FOTO_KEY, FOTO_DATA);
  if (method === "GET" && path === "/beheer/api/status") {
    try {
      const page = await env.ATELIER_BUCKET.list({limit:1});
      return json({storageConnected:true,storageEmpty:page.objects.length===0&&!page.truncated,acceptingSubmissions:false});
    } catch { return json({error:"Opslag niet beschikbaar"},503); }
  }
  return json({error:"Niet gevonden"},404);
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    const method = request.method;

    if (method === "GET" && (path === "/" || path === "/status")) {
      return json({ atelier: "75 jaar verwondering", version: "0.4", acceptingSubmissions: false });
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

    if (path === "/submit") {
      return json({ error: "Het atelier is nog gesloten" }, 503);
    }
    return json({ error: "Niet gevonden" }, 404);
  }
};
