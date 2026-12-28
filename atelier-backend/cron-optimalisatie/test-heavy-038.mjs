import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {ORIGINAL_SCHEDULE,CANDIDATE_SCHEDULE,prepare,replaceExactly} from './prepare-cron-038.mjs';
import {prepareHeavy} from './prepare-heavy-038.mjs';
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
export {a30Bytes,a30Same,k26Art,k22Jpeg,k22B64,a30Cron,cleanLiveRounds,cleanIntake,CAL18_ROUNDS};
`;
// v33 publication functions + the observed live 0.38 cleanup functions/scheduler.
// This is an isolated hybrid test fixture, NOT a production-source replacement.
const original='// Versie 0.38 – uitsluitend lokale synthetische test\n'+replaceExactly(baseline,origV33,ORIGINAL_SCHEDULE)+liveHelpers;
const stageOne=prepare(original),candidate=prepareHeavy(original);
assert.throws(()=>prepareHeavy(original.replace("if(old.s.approved)await a30Publish(b,n,old.s,now);","if(false){}")));
assert.throws(()=>prepareHeavy(original+"\na30Publish();"));
assert.throws(()=>prepare(original.replace(ORIGINAL_SCHEDULE,'# changed')));
assert.throws(()=>prepare(candidate));
for(const [name,source] of [['old',original],['stageOne',stageOne],['new',candidate]])writeFileSync(join(dir,name+'.mjs'),source);
const counted=replaceExactly(candidate,'function a30Bytes(x){','function a30Bytes(x){decodeCount++;')+'\nlet decodeCount=0;export function countDecodes(){return decodeCount;}\n';
writeFileSync(join(dir,'counted.mjs'),counted);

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
 const old=await import(pathToFileURL(join(dir,'old.mjs'))),first=await import(pathToFileURL(join(dir,'stageOne.mjs'))),modern=await import(pathToFileURL(join(dir,'new.mjs')));
 const image=process.argv[3]?readFileSync(process.argv[3]):fixture(),art=image.toString('base64');
 assert.equal(old.k26Art(art),true);assert.equal(modern.k26Art(art),true);
 assert.deepEqual(modern.a30Bytes(art),new Uint8Array(image));
 assert.equal(modern.k22B64(image),art);
 for(const x of ['','AA==','AB==','AAA=','AAB=','AAAA','AA','AAA','A','A===','AAA!','AA==AA==','AA==\n',' A A = = ']){
  let a,b;try{a=[...old.a30Bytes(x)];}catch{a='err';}try{b=[...modern.a30Bytes(x)];}catch{b='err';}
  assert.deepEqual(b,a,'base64: '+JSON.stringify(x));
 }
 // Exercise fallback even on a runtime with native conversions.
 const nativeDecode=Object.getOwnPropertyDescriptor(Uint8Array,'fromBase64');
 const nativeEncode=Object.getOwnPropertyDescriptor(Uint8Array.prototype,'toBase64');
 try{
  Object.defineProperty(Uint8Array,'fromBase64',{value:undefined,configurable:true});
  Object.defineProperty(Uint8Array.prototype,'toBase64',{value:undefined,configurable:true});
  assert.deepEqual(modern.a30Bytes(art),new Uint8Array(image));assert.equal(modern.k22B64(image),art);assert.ok(modern.k26Art(art));
 }finally{
  if(nativeDecode)Object.defineProperty(Uint8Array,'fromBase64',nativeDecode);else delete Uint8Array.fromBase64;
  if(nativeEncode)Object.defineProperty(Uint8Array.prototype,'toBase64',nativeEncode);else delete Uint8Array.prototype.toBase64;
 }
 // JPEG decisions unchanged on malformed/truncated inputs and actual encoded bytes.
 for(const i of [0,1,2,3,7,10,20,24,Math.floor(image.length/2),image.length-2,image.length-1]){
  const m=new Uint8Array(image);m[i]^=255;
  assert.equal(modern.k22Jpeg(m),old.k22Jpeg(m));assert.equal(modern.k26Art(Buffer.from(m).toString('base64')),old.k26Art(Buffer.from(m).toString('base64')));
 }
 for(const i of [0,1,4,23,image.length-1,image.length+1])assert.equal(modern.k22Jpeg(image.subarray(0,i)),old.k22Jpeg(image.subarray(0,i)));
 for(const len of [0,1,2,3,4,5,7,8,9,101]){
   const a=Uint8Array.from({length:len+3},(_,i)=>i),b=a.slice();
   for(const off of [0,1,2,3]){
    assert.equal(modern.a30Same(a.subarray(off),b.subarray(off)),true);
    if(off<a.length){b[b.length-1]^=1;assert.equal(modern.a30Same(a.subarray(off),b.subarray(off)),false);b[b.length-1]^=1;}
   }
 }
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
 b.insert(key,JSON.stringify(concept));b.insert(source,'synthetisch');b.insert(next,'synthetisch');for(let i=0;i<18;i++){b.insert('inzendingen/doek-02/'+i.toString(16).padStart(64,'0'),'fictief');b.insert('inzendingen/doek-03/'+i.toString(16).padStart(64,'0'),'fictief');}b.insert(expired,'synthetisch',{customMetadata:{expires:String(due-5)}});b.insert(active,'synthetisch',{customMetadata:{expires:String(due+10000)}});
 // No scheduled publication or deletion before reveal time.
 const saved=Date.now;
 try{
  Date.now=()=>due-1;await modern.default.scheduled({},env);assert.ok(b.map.has(key)&&b.map.has(source)&&!b.map.has(imageKey));assert.ok(b.map.has(next)&&b.map.has(active));assert.ok(!b.map.has(expired));
  // A failure after image write must not remove the approved concept; next minute safely retries.
  Date.now=()=>due;b.failWrite=true;await assert.rejects(modern.default.scheduled({},env));assert.ok(b.map.has(key)&&b.map.has(imageKey)&&!b.map.has(cat));assert.ok(!b.map.has(source)&&b.map.has(next));assert.equal([...b.map.keys()].filter(k=>k.startsWith('inzendingen/doek-02/')).length,0);assert.equal([...b.map.keys()].filter(k=>k.startsWith('inzendingen/doek-03/')).length,19);
  b.failWrite=false;Date.now=()=>due+60000;await modern.default.scheduled({},env);
  assert.ok(!b.map.has(key));assert.deepEqual(b.map.get(imageKey).bytes,new Uint8Array(image));assert.equal(JSON.parse(new TextDecoder().decode(b.map.get(cat).bytes))[0].number,2);
  await modern.default.scheduled({},env);assert.equal(JSON.parse(new TextDecoder().decode(b.map.get(cat).bytes)).length,1);
  // Unapproved concepts are not published; future source keys survive.
  const rejected=new Bucket();rejected.insert(key,JSON.stringify({...concept,approved:false}));rejected.insert(next,'synthetisch');
  await modern.default.scheduled({},{...env,ATELIER_BUCKET:rejected});assert.ok(!rejected.map.has(key)&&!rejected.map.has(imageKey)&&!rejected.map.has(cat)&&rejected.map.has(next));assert.equal(b.trace.filter(x=>x[1].startsWith('proef/')).length,0);
 }finally{Date.now=saved}
 // Corrupt stored image must not write catalog or delete the concept.
 const bad=new Bucket();bad.insert(key,JSON.stringify(concept));bad.insert(imageKey,altered);
 await assert.rejects(modern.a30Cron({...env,ATELIER_BUCKET:bad},()=>due));
 assert.ok(bad.map.has(key)&&!bad.map.has(cat));
 const invalid=new Bucket();invalid.insert(key,JSON.stringify({...concept,art:art.slice(0,-4)}));
 await assert.rejects(modern.a30Cron({...env,ATELIER_BUCKET:invalid},()=>due));
 assert.ok(invalid.map.has(key)&&!invalid.map.has(imageKey)&&!invalid.map.has(cat));
 // Count exact decode calls in one approved publication.
 const countedMod=await import(pathToFileURL(join(dir,'counted.mjs')));
 const mk=()=>{const b=new Bucket();b.insert(key,JSON.stringify(concept));for(let i=0;i<18;i++){b.insert('inzendingen/doek-02/'+i.toString(16).padStart(64,'0'),'fictief');b.insert('inzendingen/doek-03/'+i.toString(16).padStart(64,'0'),'fictief');}return b;};
 const countedBucket=mk();await countedMod.a30Cron({...env,ATELIER_BUCKET:countedBucket},()=>due);
 assert.equal(countedMod.countDecodes(),1);
 // Local process CPU and elapsed time for complete simulated scheduled invocation;
 // includes mock-storage overhead and excludes fixture setup.
 const chain=async mod=>{
  const saved=Date.now,values=[],wall=[];
  try{Date.now=()=>due;
   for(let i=0;i<12;i++){
    const b=mk();const cpu=process.cpuUsage(),t=performance.now();
    await mod.default.scheduled({},{...env,ATELIER_BUCKET:b});
    const elapsed=performance.now()-t,c=process.cpuUsage(cpu);
    assert.ok(b.map.has(cat)&&!b.map.has(key));if(i>=2){values.push((c.user+c.system)/1000);wall.push(elapsed);}
   }
  }finally{Date.now=saved}
  const median=v=>{v.sort((a,b)=>a-b);return +((v[4]+v[5])/2).toFixed(2)};
  return {cpuMedianMs:median(values),elapsedMedianMs:median(wall)};
 };
 console.log(JSON.stringify({fullScheduledStageOne:await chain(first),fullScheduledHeavy:await chain(modern),approvedPublicationDecodeCount:countedMod.countDecodes(),nativeBase64:typeof Uint8Array.fromBase64==='function'}));
 // CPU timing is illustrative and local only, never a Cloudflare guarantee.
 for(const mod of [old,first,modern])mod.a30Bytes(art);
 const times=mod=>{const values=[];for(let i=0;i<5;i++){const t=performance.now();mod.a30Bytes(art);values.push(performance.now()-t)}return values.sort((a,b)=>a-b)[2].toFixed(2)};
 console.log('PASS: 3 live jobs, 8 opt-in test jobs, no early publication, retained future sources, retry and idempotence, byte equality, unchanged image validation.');
 console.log(JSON.stringify({fixtureBytes:image.length,decodeOldMedianMs:times(old),decodeStageOneMedianMs:times(first),decodeHeavyMedianMs:times(modern)}));
}finally{rmSync(dir,{recursive:true,force:true})}
