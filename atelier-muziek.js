/* Opt-in achtergrondmuziek voor 75 jaar verwondering. Geen externe muziekdiensten. */
(() => {
  "use strict";
  const SOURCE = new URL("verwondering.mp3", document.baseURI);
  const KEY = "verwondering-muziek-v1";
  const read = () => { try { const s = JSON.parse(sessionStorage.getItem(KEY) || "{}"); return {on:s.on === true, time:Number.isFinite(s.time) ? Math.max(0,s.time) : 0}; } catch { return {on:false,time:0}; } };
  const write = (on,time) => { try { sessionStorage.setItem(KEY,JSON.stringify({on,time:Number.isFinite(time)?time:0})); } catch {} };
  const style = document.createElement("style");
  style.textContent = `
  #atelier-muziek{position:fixed;right:max(14px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));z-index:90;display:flex;align-items:center;gap:.45rem;background:#25382e;color:#f5e6ca;border:1px solid #d6bc84;border-radius:999px;padding:.65rem .95rem;min-height:44px;font:600 14px/1.2 system-ui,sans-serif;box-shadow:0 3px 14px #0003;cursor:pointer;width:auto;max-width:calc(100vw - 28px);white-space:nowrap}
  #atelier-muziek[hidden]{display:none!important}#atelier-muziek:focus-visible{outline:3px solid #c3954a;outline-offset:3px}
  #atelier-muziek svg{width:20px;height:20px;flex-shrink:0}#atelier-muziek .music-slash{display:block}#atelier-muziek[data-playing="true"] .music-slash{display:none}
  body.atelier-muziek-beschikbaar{padding-bottom:64px}
  @media(max-width:480px){#atelier-muziek{font-size:13px;padding:.6rem .8rem}}
  `;
  document.head.append(style);
  const button=document.createElement("button");
  button.type="button";button.id="atelier-muziek";button.hidden=true;
  button.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-3v13M9 8l12-3"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="18" cy="15" rx="3" ry="2.5"/><path class="music-slash" d="M3 3l18 18"/></svg><span></span>';
  document.body.append(button);
  const audio=new Audio();audio.preload="none";audio.loop=true;audio.volume=.45;
  let pref=read(),busy=false,seekPending=pref.time,failed=false;
  const render=()=>{
    const playing=!audio.paused && !audio.ended;
    button.dataset.playing=String(playing);
    button.setAttribute("aria-pressed",String(playing));
    button.querySelector("span").textContent=playing?"Muziek uit":pref.on?"Muziek hervatten":"Muziek aan";
    button.title=playing?"Zet achtergrondmuziek uit":"Luister naar De klanken van verwondering";
  };
  const save=()=>write(pref.on,Number.isFinite(audio.currentTime)&&audio.currentTime>0?audio.currentTime:seekPending||0);
  audio.addEventListener("loadedmetadata",()=>{if(seekPending&&Number.isFinite(audio.duration)&&audio.duration>0){try{audio.currentTime=seekPending%audio.duration;}catch{} }seekPending=0;});
  audio.addEventListener("playing",()=>{failed=false;render();save();});
  audio.addEventListener("pause",render);
  audio.addEventListener("error",()=>{failed=true;pref.on=false;save();render();button.title="Muziek tijdelijk niet beschikbaar. Probeer opnieuw.";});
  async function start(){
    if(busy)return;busy=true;
    try{if(!audio.getAttribute("src")||failed){failed=false;audio.src=SOURCE.href;}await audio.play();}
    catch{render();}finally{busy=false;render();}
  }
  button.addEventListener("click",()=>{
    if(!audio.paused){pref.on=false;audio.pause();save();render();return;}
    if(busy)return;pref.on=true;save();render();void start();
  });
  let lastSave=0;
  audio.addEventListener("timeupdate",()=>{if(Date.now()-lastSave>3000){lastSave=Date.now();save();}});
  window.addEventListener("pagehide",save);
  render();
  // De knop wordt pas zichtbaar zodra het eigen MP3-bestand beschikbaar is.
  fetch(SOURCE.href,{method:"HEAD",credentials:"same-origin",cache:"no-cache"}).then(r=>{
    const type=r.headers.get("content-type")||"";
    if(!r.ok||!(/^(audio\/|application\/octet-stream)/i.test(type)))return;
    button.hidden=false;document.body.classList.add("atelier-muziek-beschikbaar");
    if(pref.on)void start();
  }).catch(()=>{});
})();
