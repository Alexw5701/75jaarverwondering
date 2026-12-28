import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {prepare,replaceExactly} from './prepare-cron-038.mjs';

// Stage two is deliberately guarded against exact stage-one source. No deployment.
const LOOP_DECODE='function a30Bytes(x){const raw=atob(x),out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return out;}';
const NATIVE_DECODE=LOOP_DECODE.replace('const raw=atob(x)', 'if(typeof Uint8Array.fromBase64==="function")return Uint8Array.fromBase64(x);const raw=atob(x)');
const LOOP_SAME='function a30Same(a,b){if(a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;}';
const FAST_SAME=`function a30Same(a,b){
 if(a.length!==b.length)return false;
 let i=0;
 if(a instanceof Uint8Array&&b instanceof Uint8Array&&a.byteOffset%4===0&&b.byteOffset%4===0){
  const n=Math.floor(a.length/4),aa=new Uint32Array(a.buffer,a.byteOffset,n),bb=new Uint32Array(b.buffer,b.byteOffset,n);
  for(let j=0;j<n;j++)if(aa[j]!==bb[j])return false;i=n*4;
 }
 for(;i<a.length;i++)if(a[i]!==b[i])return false;return true;
}`;
const OLD_ART=String.raw`function k26Art(x){try{return typeof x==="string"&&x.length<=2666668&&x.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(x)&&k22Jpeg(a30Bytes(x));}catch{return false;}}`;
const NEW_ART=String.raw`function k26ArtBytes(x){
 try{
  if(typeof x!=="string"||x.length>2666668||x.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(x))return null;
  const bytes=a30Bytes(x);return k22Jpeg(bytes)?bytes:null;
 }catch{return null;}
}
function k26Art(x){return k26ArtBytes(x)!==null;}`;
const OLD_VALID=`function a30Valid(s,n){
 return !!s&&Object.keys(s).sort().join(",")==="approved,art,motifs,number,revision"&&s.number===n&&!!a30Round(n)&&k26Id(s.revision)&&a30Motifs(s.motifs)&&(s.art===null||k26Art(s.art))&&typeof s.approved==="boolean"&&(!s.approved||s.art!==null);
}`;
const NEW_VALID=`function a30Shape(s,n){
 return !!s&&Object.keys(s).sort().join(",")==="approved,art,motifs,number,revision"&&s.number===n&&!!a30Round(n)&&k26Id(s.revision)&&a30Motifs(s.motifs)&&typeof s.approved==="boolean"&&(!s.approved||s.art!==null);
}
function a30Validated(s,n){
 if(!a30Shape(s,n))return null;
 if(s.art===null)return {bytes:null};
 const bytes=k26ArtBytes(s.art);return bytes?{bytes}:null;
}
function a30Valid(s,n){return a30Validated(s,n)!==null;}`;
const OLD_READ=` const s=JSON.parse(await o.text());if(!a30Valid(s,n))throw Error("Ongeldig concept");
 return {s,etag:o.etag};`;
const NEW_READ=` const s=JSON.parse(await o.text()),checked=a30Validated(s,n);if(!checked)throw Error("Ongeldig concept");
 return withBytes?{s,etag:o.etag,bytes:checked.bytes}:{s,etag:o.etag};`;
const OLD_PUBLISH=`async function a30Publish(b,n,s,now){
 const r=a30Round(n);if(!r||!a30Valid(s,n)||!s.approved||now<Date.parse(r.reveals_at))throw Error("Publicatie niet toegestaan");
 const bytes=a30Bytes(s.art),key=g27ImageKey(n);`;
const NEW_PUBLISH=`async function a30Publish(b,n,checked,now){
 // Only the private a30Finish may call this, directly with a30Read's validated result.
 const {s,etag,bytes}=checked;
 const r=a30Round(n);if(!r||!etag||!a30Shape(s,n)||!s.approved||now<Date.parse(r.reveals_at)||!(bytes instanceof Uint8Array)||!bytes.length)throw Error("Publicatie niet toegestaan");
 const key=g27ImageKey(n);`;
const OLD_ENCODE='function k22B64(bytes){let s="";for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);}';
const NEW_ENCODE=OLD_ENCODE.replace('let s=""','if(typeof bytes.toBase64==="function")return bytes.toBase64();let s=""');

export function prepareHeavy(source){
 source=prepare(source);
 if((source.match(/\ba30Publish\s*\(/g)||[]).length!==2)throw Error('Onverwachte publicatie-aanroep; patch gestopt');
 for(const [old,next] of [
  [LOOP_DECODE,NATIVE_DECODE],[LOOP_SAME,FAST_SAME],[OLD_ART,NEW_ART],[OLD_VALID,NEW_VALID],[OLD_READ,NEW_READ],
  ['async function a30Read(b,n){','async function a30Read(b,n,withBytes=false){'],
  ['const old=await a30Read(b,n);if(!old)return;','const old=await a30Read(b,n,true);if(!old)return;'],
  [OLD_PUBLISH,NEW_PUBLISH],['if(old.s.approved)await a30Publish(b,n,old.s,now);','if(old.s.approved)await a30Publish(b,n,old,now);'],
  ['\n  if(entropy){while(i<b.length&&b[i]!==255)i++;if(i>=b.length)return false;}\n','\n  if(entropy){i=b.indexOf(255,i);if(i<0)return false;}\n'],
  [OLD_ENCODE,NEW_ENCODE]
 ])source=replaceExactly(source,old,next);
 return source;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [,,input,output]=process.argv;
 if(!input||!output||input===output)throw Error('Gebruik: node prepare-heavy-038.mjs bron.mjs kandidaat.mjs');
 writeFileSync(output,prepareHeavy(readFileSync(input,'utf8')),{flag:'wx'});
 console.log('Kandidaat geschreven; geen uitrol uitgevoerd.');
}
