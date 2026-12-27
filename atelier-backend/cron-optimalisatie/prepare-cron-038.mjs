import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const ORIGINAL_SCHEDULE = '  async scheduled(controller,env,ctx){const results=await Promise.allSettled([cleanLiveRounds(env.ATELIER_BUCKET,Date.now()),cleanIntake(env.ATELIER_BUCKET,Date.now()),round15Cron(env.ATELIER_BUCKET),c19Cron(env.ATELIER_BUCKET),k21Cron(env.ATELIER_BUCKET),k22Cron(env.ATELIER_BUCKET),k26Cron(env.ATELIER_BUCKET),p29Cron(env.ATELIER_BUCKET),a30Cron(env),h31Cron(env.ATELIER_BUCKET),i32Cron(env.ATELIER_BUCKET)]);if(results.some(r=>r.status==="rejected"))throw Error("Geplande proefcontrole niet bevestigd");},';

export const CANDIDATE_SCHEDULE = `  async scheduled(controller,env,ctx){
    const now=Date.now(), b=env.ATELIER_BUCKET;
    // Keep all three existing production jobs, independent even when another fails.
    const live=await Promise.allSettled([
      cleanLiveRounds(b,now), cleanIntake(b,now), a30Cron(env,()=>now)
    ]);
    if(live.some(r=>r.status==="rejected"))throw Error("Geplande productiecontrole niet bevestigd");
    // Legacy synthetic exercises are explicitly opt-in on a separate test Worker.
    if(env.ATELIER_LEGACY_CRON==="test-only" && !a30Enabled(env)){
      const tests=await Promise.allSettled([
        round15Cron(b),c19Cron(b),k21Cron(b),k22Cron(b),
        k26Cron(b),p29Cron(b),h31Cron(b),i32Cron(b)
      ]);
      if(tests.some(r=>r.status==="rejected"))throw Error("Geplande proefcontrole niet bevestigd");
    }
  },`;

const ORIGINAL_DECODE='function a30Bytes(x){return Uint8Array.from(atob(x),c=>c.charCodeAt(0));}';
const CANDIDATE_DECODE='function a30Bytes(x){const raw=atob(x),out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return out;}';
const ORIGINAL_SAME='function a30Same(a,b){return a.length===b.length&&a.every((v,i)=>v===b[i]);}';
const CANDIDATE_SAME='function a30Same(a,b){if(a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;}';
const ORIGINAL_ART=String.raw`function k26Art(x){try{return typeof x==="string"&&x.length<=2666668&&x.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(x)&&k22Jpeg(Uint8Array.from(atob(x),c=>c.charCodeAt(0)));}catch{return false;}}`;
const CANDIDATE_ART=ORIGINAL_ART.replace('Uint8Array.from(atob(x),c=>c.charCodeAt(0))','a30Bytes(x)');

export function replaceExactly(source,old,next){
  if(source.split(old).length!==2)throw Error('Bron wijkt af; patch gestopt: '+old.slice(0,80));
  return source.replace(old,next);
}
export function prepare(source){
  if(!source.startsWith('// Versie 0.38'))throw Error('Geen herkenbare 0.38-bron; patch gestopt');
  for(const [old,next] of [[ORIGINAL_SCHEDULE,CANDIDATE_SCHEDULE],[ORIGINAL_DECODE,CANDIDATE_DECODE],[ORIGINAL_SAME,CANDIDATE_SAME],[ORIGINAL_ART,CANDIDATE_ART]])
    source=replaceExactly(source,old,next);
  return source;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [, , input, output]=process.argv;
  if(!input||!output||input===output)throw Error('Gebruik: node prepare-cron-038.mjs bron.mjs kandidaat.mjs (nieuwe bestandsnaam vereist)');
  const candidate=prepare(readFileSync(input,'utf8'));
  writeFileSync(output,candidate,{flag:'wx'});
  console.log('Kandidaat geschreven; geen uitrol uitgevoerd.');
}
