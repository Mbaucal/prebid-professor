import {getRevenueOptimization,updateRevenueOptimization,deleteRevenueOptimization} from '../revenue-optimization.ts';
import {getContainerLayout,updateContainerLayout,deleteContainerLayout} from '../container-layout.ts';
import {getPublisherCompatibility,updatePublisherCompatibility} from '../publisher-compatibility.ts';
import {getRuntimeIntegrations,updateRuntimeIntegrations} from '../runtime-integrations.ts';
import {withAuthenticatedActor} from '../http.ts';
import {readPreviewSnapshot} from '../runtime/builtin-preview-service.mjs';
import {inspectTestSchema} from './schema.mjs';
import {assertWorkspaceSiteScope} from './site-draft.mjs';
import {TEST_SITE,jsonBody} from './boundary.mjs';

const paths={
  '/test-api/config-controls/revenue-optimization':{methods:['GET','PUT','DELETE'],fields:['expectedRevision','settings'],maxBytes:262144},
  '/test-api/config-controls/container-layout':{methods:['GET','PUT','DELETE'],fields:['expectedRevision','settings'],maxBytes:262144},
  '/test-api/config-controls/publisher-compatibility':{methods:['GET','PUT'],fields:['expectedRevision','settings']},
  '/test-api/config-controls/runtime-integrations':{methods:['GET','PUT'],fields:['expectedRevision','schain','consent','consentLifecycle']},
};
export function configControlsMethodAllowed(request){
  return paths[new URL(request.url).pathname]?.methods.includes(request.method)===true;
}
const result=(headers,body,status)=>Response.json({error:body},{status,headers});

/** Entered after the TEST router's exact host/binding/session/origin guards.
 * One fixed site; no production router, channel or publisher API fallback. */
export async function configControlsResponse(request,env,actor,headers){
  const url=new URL(request.url),route=paths[url.pathname];
  if(!route)return null;
  if(url.search)return result(headers,'Unknown query.',400);
  if(!route.methods.includes(request.method))return result(headers,'Method not allowed.',405);
  if(!(await inspectTestSchema(env.DB)).ready)return result(headers,'Prepare TEST data first.',409);
  assertWorkspaceSiteScope(await readPreviewSnapshot(env.DB.withSession('first-primary'),TEST_SITE,{includePrebid:true}));
  let verified=request;
  if(request.method!=='GET'){
    const body=await jsonBody(request,route.fields,route.maxBytes??65536);
    verified=withAuthenticatedActor(new Request(request.url,{method:request.method,headers:request.headers,body:JSON.stringify(body)}),actor.email);
  }
  let response;
  if(url.pathname.endsWith('/container-layout'))response=request.method==='GET'?await getContainerLayout(env,TEST_SITE)
    :request.method==='DELETE'?await deleteContainerLayout(verified,env,TEST_SITE):await updateContainerLayout(verified,env,TEST_SITE);
  else if(url.pathname.endsWith('/revenue-optimization'))response=request.method==='GET'?await getRevenueOptimization(env,TEST_SITE)
    :request.method==='DELETE'?await deleteRevenueOptimization(verified,env,TEST_SITE):await updateRevenueOptimization(verified,env,TEST_SITE);
  else if(url.pathname.endsWith('/publisher-compatibility'))response=request.method==='GET'?await getPublisherCompatibility(env,TEST_SITE):await updatePublisherCompatibility(verified,env,TEST_SITE);
  else response=request.method==='GET'?await getRuntimeIntegrations(env,TEST_SITE):await updateRuntimeIntegrations(verified,env,TEST_SITE);
  return new Response(response.body,{status:response.status,headers:{...headers,...Object.fromEntries(response.headers)}});
}
