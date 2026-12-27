// Read-only WebXR image relay. No storage or private data; public routes via service binding.
const UPSTREAM='https://verwondering-atelier.geevanlierop.workers.dev';
const SITE='https://75jaarverwondering.nl';
export default {
 async fetch(req,env){
  const u=new URL(req.url),m=/^\/beeld\/([1-9]|[1-6][0-9]|7[0-5])$/.exec(u.pathname);
  const headers={'Access-Control-Allow-Origin':SITE,'Vary':'Origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  const fail=(status)=>new Response(null,{status,headers});
  if(req.method!=='GET'||u.search||!m)return fail(404);
  if(req.headers.get('Origin')!==SITE)return fail(403);
  const n=Number(m[1]);
  try{
   const status=await env.COLLECTION.fetch(new Request(UPSTREAM+'/collectie/status',{method:'GET',redirect:'error'}));
   if(!status.ok)return fail(503);
   const v=await status.json(),now=Date.parse(v.serverTime);
   if(v.version!=='0.28'||!Number.isFinite(now)||!Array.isArray(v.paintings)||!Array.isArray(v.rounds))return fail(503);
   const r=v.rounds.find(x=>x.number===n),p=v.paintings.find(x=>x.number===n);
   const published=Date.parse(p?.publishedAt),reveal=Date.parse(r?.reveals_at);
   if(!p||p.image!=='/collectie/beeld/'+n||!Number.isFinite(published)||!Number.isFinite(reveal)||published<reveal||published>now)return fail(404);
   const image=await env.COLLECTION.fetch(new Request(UPSTREAM+p.image,{method:'GET',redirect:'error'}));
   const type=image.headers.get('Content-Type');
   if(!image.ok||!['image/jpeg','image/png','image/webp'].includes(type))return fail(502);
   headers['Content-Type']=type;
   return new Response(image.body,{headers});
  }catch{return fail(503)}
 }
};
