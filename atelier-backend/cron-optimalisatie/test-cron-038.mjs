import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {ORIGINAL_SCHEDULE,CANDIDATE_SCHEDULE,prepare,replaceExactly} from './prepare-cron-038.mjs';
const root=dirname(fileURLToPath(import.meta.url));
const baseline=readFileSync(process.argv[2]||join(root,'../worker-proef-v33.mjs'),'utf8');
const dir=mkdtempSync(join(tmpdir(),'cron038-'));
const origV33=baseline.split('\n').find(l=>l.includes('async scheduled(controller,env,ctx)'));
assert.ok(origV33);
const liveHelpers=String.raw`
const intakePrefix = "atelier34/voorbereiding/";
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
function routeRound(label){if(!/^(0[1-9]|[1-6][0-9]|7[0-5])$/.test(label))return null;return CAL18_ROUNDS[Number(label)-1]||null;}
async function cleanLiveRounds(bucket,now){for(const entry of await intakeEntries(bucket,"inzendingen/doek-")){const m=/^inzendingen\/doek-(0[1-9]|[1-6][0-9]|7[0-5])\/[a-f0-9]{64}$/.exec(entry.key);if(!m)continue;const r=routeRound(m[1]);if(r&&now>=Date.parse(r.reveals_at)){await bucket.delete(entry.key);if(await bucket.head(entry.key))throw Error("Opschoning niet bevestigd");}}}
export {a30Bytes,a30Same,k26Art,a30Cron,cleanLiveRounds,cleanIntake,CAL18_ROUNDS};
`;
// v33 publication functions + the observed live 0.38 cleanup functions/scheduler.
// This is an isolated hybrid test fixture, NOT a production-source replacement.
const original='// Versie 0.38 – uitsluitend lokale synthetische test\n'+replaceExactly(baseline,origV33,ORIGINAL_SCHEDULE)+liveHelpers;
const candidate=prepare(original);
assert.throws(()=>prepare(original.replace(ORIGINAL_SCHEDULE,'# changed')));
assert.throws(()=>prepare(candidate));
for(const [name,source] of [['old',original],['new',candidate]])writeFileSync(join(dir,name+'.mjs'),source);

class Bucket{
 map=new Map(); trace=[]; serial=0; failWrite=false;
 insert(key,bytes,meta={}){
  const v=typeof bytes==='string'?new TextEncoder().encode(bytes):new Uint8Array(bytes);
  this.map.set(key,{bytes:v,etag:String(++this.serial),uploaded:new Date(meta.uploaded||0),customMetadata:meta.customMetadata||{}});
 }
 async get(key){this.trace.push(['get',key]);const o=this.map.get(key);if(!o)return null;return {...o,size:o.bytes.length,text:async()=>new TextDecoder().decode(o.bytes),arrayBuffer:async()=>o.bytes.slice().buffer};}
 async head(key){this.trace.push(['head',key]);return this.map.get(key)||null;}
 async list({prefix,cursor,limit=1000}){this.trace.push(['list',prefix]);const all=[...this.map.entries()].filter(([k])=>k.startsWith(prefix)).sort(([a],[b])=>a.localeCompare(b));const i=Number(cursor||0),chunk=all.slice(i,i+Math.min(limit,2));return {objects:chunk.map(([key,o])=>({key,...o,size:o.bytes.length})),truncated:i+chunk.length<all.length,cursor:String(i+chunk.length)}}
 async put(key,value,options={}){this.trace.push(['put',key]);if(this.failWrite&&key==='galerij/v1/catalog.json')throw Error('fictieve opslagfout');const old=this.map.get(key),cond=options.onlyIf;if(cond?.etagDoesNotMatch==='*'&&old)return null;if(cond?.etagMatches&&old?.etag!==cond.etag)return null;this.insert(key,value);return this.map.get(key)}
 async delete(key){this.trace.push(['delete',key]);this.map.delete(key)}
}
// Structural JPEG fixture accepted by the existing validator; optionally use a genuinely encoded JPEG.
function fixture(){
 const prefix=Buffer.from([255,216,255,192,0,11,8,4,0,6,0,1,1,17,0,255,218,0,8,1,1,0,0,63,0]);
 return Buffer.concat([prefix,Buffer.alloc(1400000,42),Buffer.from([255,217])]);
}
try{
 const old=await import(pathToFileURL(join(dir,'old.mjs'))),modern=await import(pathToFileURL(join(dir,'new.mjs')));
 const image=process.argv[3]?readFileSync(process.argv[3]):fixture(),art=image.toString('base64');
 assert.equal(old.k26Art(art),true);assert.equal(modern.k26Art(art),true);
 assert.deepEqual(modern.a30Bytes(art),new Uint8Array(image));
 for(const x of [null,'','abcd','!!!!','AAAA=',art.slice(0,-4),art+'AAAA'])assert.equal(modern.k26Art(x),old.k26Art(x));
 const altered=new Uint8Array(image);altered[altered.length-1]^=1;assert.equal(modern.a30Same(image,altered),false);assert.equal(modern.a30Same(image,image),true);
 // Scheduled function calls in isolation: explicit opt-in, guard, and error isolation.
 const calls=[];const jobs=['cleanLiveRounds','cleanIntake','a30Cron','round15Cron','c19Cron','k21Cron','k22Cron','k26Cron','p29Cron','h31Cron','i32Cron'];
 let fault=null;
 const funcs=jobs.map(n=>async()=>{calls.push(n);if(n===fault)throw Error('geïnjecteerde fout')});
 const schedule=new Function('a30Enabled',...jobs,'return ({'+CANDIDATE_SCHEDULE+'}).scheduled')(e=>e.ATELIER_PUBLICATION_ENABLED==='true',...funcs);
 await schedule({},{});assert.deepEqual(calls,jobs.slice(0,3));calls.length=0;
 await schedule({},{ATELIER_LEGACY_CRON:'test-only'});assert.deepEqual(calls,jobs);calls.length=0;
 await schedule({},{ATELIER_LEGACY_CRON:'test-only',ATELIER_PUBLICATION_ENABLED:'true'});assert.deepEqual(calls,jobs.slice(0,3));calls.length=0;
 fault='cleanIntake';await assert.rejects(schedule({},{}));assert.deepEqual(calls,jobs.slice(0,3));fault=null;
 const b=new Bucket(),env={ATELIER_BUCKET:b,ATELIER_PUBLICATION_ENABLED:'true'};
 const r2=modern.CAL18_ROUNDS[1],due=Date.parse(r2.reveals_at),key='atelier/v1/concept/02.json',imageKey='galerij/v1/doek-02.jpg',cat='galerij/v1/catalog.json';
 const source='inzendingen/doek-02/'+'a'.repeat(64),next='inzendingen/doek-03/'+'b'.repeat(64);
 const expired='atelier34/voorbereiding/fictief1',active='atelier34/voorbereiding/fictief2';
 const concept={number:2,revision:'a'.repeat(32),motifs:['fictieve boom'],art,approved:true};
 b.insert(key,JSON.stringify(concept));b.insert(source,'synthetisch');b.insert(next,'synthetisch');b.insert(expired,'synthetisch',{customMetadata:{expires:String(due-5)}});b.insert(active,'synthetisch',{customMetadata:{expires:String(due+10000)}});
 // No scheduled publication or deletion before reveal time.
 const saved=Date.now;
 try{
  Date.now=()=>due-1;await modern.default.scheduled({},env);assert.ok(b.map.has(key)&&b.map.has(source)&&!b.map.has(imageKey));assert.ok(b.map.has(next)&&b.map.has(active));assert.ok(!b.map.has(expired));
  // A failure after image write must not remove the approved concept; next minute safely retries.
  Date.now=()=>due;b.failWrite=true;await assert.rejects(modern.default.scheduled({},env));assert.ok(b.map.has(key)&&b.map.has(imageKey)&&!b.map.has(cat));assert.ok(!b.map.has(source)&&b.map.has(next));
  b.failWrite=false;Date.now=()=>due+60000;await modern.default.scheduled({},env);
  assert.ok(!b.map.has(key));assert.deepEqual(b.map.get(imageKey).bytes,new Uint8Array(image));assert.equal(JSON.parse(new TextDecoder().decode(b.map.get(cat).bytes))[0].number,2);
  await modern.default.scheduled({},env);assert.equal(JSON.parse(new TextDecoder().decode(b.map.get(cat).bytes)).length,1);
  // Unapproved concepts are not published; future source keys survive.
  const rejected=new Bucket();rejected.insert(key,JSON.stringify({...concept,approved:false}));rejected.insert(next,'synthetisch');
  await modern.default.scheduled({},{...env,ATELIER_BUCKET:rejected});assert.ok(!rejected.map.has(key)&&!rejected.map.has(imageKey)&&!rejected.map.has(cat)&&rejected.map.has(next));assert.equal(b.trace.filter(x=>x[1].startsWith('proef/')).length,0);
 }finally{Date.now=saved}
 // CPU timing is illustrative and local only, never a Cloudflare guarantee.
 for(const mod of [old,modern])mod.a30Bytes(art);
 const times=mod=>{const values=[];for(let i=0;i<5;i++){const t=performance.now();mod.a30Bytes(art);values.push(performance.now()-t)}return values.sort((a,b)=>a-b)[2].toFixed(2)};
 console.log('PASS: 3 live jobs, 8 opt-in test jobs, no early publication, retained future sources, retry and idempotence, byte equality, unchanged image validation.');
 console.log(JSON.stringify({fixtureBytes:image.length,decodeOldMedianMs:times(old),decodeNewMedianMs:times(modern)}));
}finally{rmSync(dir,{recursive:true,force:true})}
