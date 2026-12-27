import {PAGE_COUNT_ENDPOINT,PAGE_COUNT_LIMITS, pageCountFail as fail} from './ab-page-count-contracts.mjs';
import {receivePageCount,pageCountOriginAllowed,readPageCounts,readPageCountCollections,registerSavedPageCounts} from './ab-page-count-store.mjs';
import {readAbTest,listAbTests} from './ab-store.mjs';
import {readPageCountStop,savePageCountStop} from './ab-page-count-stop.mjs';
const baseHeaders={'cache-control':'private, no-store','content-type':'application/json; charset=utf-8','x-content-type-options':'nosniff','vary':'Origin'};
const response=(value,status=200,origin=null,extra={})=>Response.json(value,{status,headers:{...baseHeaders,...(origin?{'access-control-allow-origin':origin}:{}),...extra}});
async function body(request){
  const type=(request.headers.get('content-type')??'').split(';')[0].trim().toLowerCase();
  if(!['application/json','text/plain'].includes(type))fail(415,'Use a UTF-8 JSON or text/plain receipt.');
  const length=request.headers.get('content-length');if(length&&Number(length)>PAGE_COUNT_LIMITS.bodyBytes)fail(413,'Page-count request exceeds 8 KiB.');
  const reader=request.body?.getReader();if(!reader)fail(400,'A page-count request body is required.');
  const chunks=[];let size=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>PAGE_COUNT_LIMITS.bodyBytes){await reader.cancel().catch(()=>{});fail(413,'Page-count request exceeds 8 KiB.');}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{fail(400,'A valid UTF-8 JSON body is required.');}
}
/** Exact public route, mounted before sign-in. Every other path falls through. */
export async function pageCountIntakeResponse(request,env,{now=Date.now()}={}){
  const url=new URL(request.url);if(url.pathname!==PAGE_COUNT_ENDPOINT)return null;
  const origin=request.headers.get('origin');
  try{
    if(url.search)return response({error:'Unknown page-count query.'},400);
    if(request.method==='OPTIONS'){
      const headers=(request.headers.get('access-control-request-headers')??'').toLowerCase().split(',').map(value=>value.trim()).filter(Boolean);
      if(!origin||request.headers.get('access-control-request-method')!=='POST'||headers.some(name=>name!=='content-type')||!await pageCountOriginAllowed(env,origin,now))return response({error:'Page origin is not approved.'},403);
      return new Response(null,{status:204,headers:{...baseHeaders,'access-control-allow-origin':origin,'access-control-allow-methods':'POST','access-control-allow-headers':'content-type','access-control-max-age':'300'}});
    }
    if(request.method!=='POST')return response({error:'Method not allowed.'},405,null,{allow:'POST, OPTIONS'});
    const result=await receivePageCount(env,await body(request),{origin,now});
    return response({accepted:true,collectionId:result.collectionId,pageId:result.pageId,sequence:result.sequence},200,result.origin);
  }catch(error){return response({error:[400,403,404,409,410,413,415,422,429,503].includes(error?.status)?error.message:'Page-count receipt could not be confirmed. Retry the same page.',...(error?.code?{code:error.code}:{})},[400,403,404,409,410,413,415,422,429,503].includes(error?.status)?error.status:503,error.allowedOrigin??null);}
}
/** Caller owns sign-in, same-origin mutation checks and site existence. */
export async function pageCountPrivateResponse(request,env,{site,bucket,base,actor,readVersion,now=Date.now()}){
  const url=new URL(request.url);if(!url.pathname.startsWith(base+'/'))return null;
  const rest=url.pathname.slice(base.length);
  if(rest==='/page-counts'){
    if(request.method!=='GET')return response({error:'Method not allowed.'},405,null,{allow:'GET'});
    if(url.search)return response({error:'Unknown page-count query.'},400);
    try{
      const {tests}=await listAbTests(bucket,site);
      return response(await readPageCountCollections(env,{site,tests,now}));
    }catch(error){return response({error:[400,404,409,422,503].includes(error?.status)?error.message:'Page-count packages could not be read. Retry.'},[400,404,409,422,503].includes(error?.status)?error.status:503);}
  }
  if(!/^\/abx-[a-f0-9]{64}\/measurement\/page-counts(?:\/|$)/.test(rest))return null;
  const match=rest.match(/^\/(abx-[a-f0-9]{64})\/measurement\/page-counts(?:\/(export\.json|stop|register))?$/);
  if(!match)return response({error:'Page-count route not found.'},404);
  const [,id,action]=match,method=['stop','register'].includes(action)?'POST':'GET';
  if(request.method!==method)return response({error:'Method not allowed.'},405,null,{allow:method});
  if(url.search)return response({error:'Unknown page-count query.'},400);
  try{
    const saved=await readAbTest(bucket,site,id),context={site,record:saved.record,recordSha256:saved.recordSha256,now};
    let detail;
    if(action==='stop'||action==='register'){
      const input=await body(request);
      if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).join(',')!=='confirmId')fail(422,'Confirm the exact collection ID.');
      if(input.confirmId!==saved.record.pageCounting?.id)fail(422,'Confirm the exact collection ID.');
      const scope={site,record:saved.record,recordSha256:saved.recordSha256};
      const marker=action==='stop'?await savePageCountStop(bucket,scope,now):await readPageCountStop(bucket,scope);
      detail=await registerSavedPageCounts(env,{...context,confirmId:input.confirmId,actor,readVersion,stoppedAt:marker?Date.parse(marker.requestedAt):null});
    }else{
      detail=await readPageCounts(env,context);
      const marker=saved.record.pageCounting?await readPageCountStop(bucket,{site,record:saved.record,recordSha256:saved.recordSha256}):null;
      if(marker&&detail.status!=='stopped'){detail.stopPending=true;detail.notes.unshift('A Stop request is saved but counter confirmation is missing. Retry Stop or complete setup; the saved request prevents reactivation.');}
    }
    return response(detail,200,null,action==='export.json'?{'content-disposition':`attachment; filename="page-counts-${saved.record.testId}-${id.slice(-8)}.json"`}:{});
  }catch(error){return response({error:[400,404,409,413,415,422,503].includes(error?.status)?error.message:'Page counts could not be read or changed. Retry.',...(error?.code?{code:error.code}:{})},[400,404,409,413,415,422,503].includes(error?.status)?error.status:503);}
}
