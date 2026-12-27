import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import relay from './texture-relay.mjs';
const source=readFileSync(new URL('./atelier.js',import.meta.url),'utf8');
// Test the pure publication validator without WebGL/browser.
const validator=source.slice(0,source.indexOf('function texture('));
const context=vm.createContext({Intl,document:{getElementById(){}}});
vm.runInContext(validator,context);
const rounds=Array.from({length:75},(_,i)=>({number:i+1,title:'Doek '+(i+1),reveals_at:'2026-12-26T19:52:00+01:00'}));
const painting={number:1,image:'/collectie/beeld/1',publishedAt:'2026-12-26T19:53:00+01:00'};
const fixture={version:'0.28',serverTime:'2026-12-26T20:00:00+01:00',rounds,paintings:[painting]};
const validate=v=>context.validated(v);
assert.equal(validate(fixture)[0].number,1);
assert.equal(validate({...fixture,paintings:[]}).length,0);
for(const p of [{...painting,image:'/inzending/1'},{...painting,publishedAt:'2026-12-26T19:51:00+01:00'},{...painting,publishedAt:'2026-12-26T20:01:00+01:00'},{...painting,number:76}]){
 assert.throws(()=>validate({...fixture,paintings:[p]}));
}
assert.throws(()=>validate({...fixture,paintings:[painting,painting]}));
assert.equal(validate({...fixture,paintings:Array.from({length:75},(_,i)=>({...painting,number:i+1,image:'/collectie/beeld/'+(i+1)}))}).length,75);
let seen=[];
const env={COLLECTION:{fetch:async request=>{
 const url=request.url;
 assert.equal(request.method,'GET');
 assert.equal(request.headers.get('Authorization'),null);
 seen.push(url);
 if(url.endsWith('/collectie/status'))return Response.json(fixture);
 if(url.endsWith('/collectie/beeld/1'))return new Response('image',{headers:{'Content-Type':'image/jpeg'}});
 throw Error('Unexpected public request');
}}};
const req=(path,origin='https://75jaarverwondering.nl')=>new Request('https://relay.example'+path,{headers:{Origin:origin}});
{
 const res=await relay.fetch(req('/beeld/1'),env);
 assert.equal(res.status,200);
 assert.equal(res.headers.get('Access-Control-Allow-Origin'),'https://75jaarverwondering.nl');
 assert.equal(res.headers.get('Cache-Control'),'no-store');
 assert.equal((await relay.fetch(req('/beeld/2'),env)).status,404);
 assert.equal((await relay.fetch(req('/beeld/1','https://other.example'),env)).status,403);
 assert.equal((await relay.fetch(req('/inzending/1'),env)).status,404);
 assert.ok(seen.every(x=>x.endsWith('/collectie/status')||x.endsWith('/collectie/beeld/1')));
}
console.log('PASS: publicatievalidatie, 75 doeken, route- en originbeperking, alleen openbare beeldopvraging.');
