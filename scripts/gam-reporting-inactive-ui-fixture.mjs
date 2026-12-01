// Minified production component; local synthetic GAM and storage only.
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from '../tools/node_modules/esbuild/lib/main.js';
import {normalizeLinePlan} from '../shared/gam/line-items.mjs';
import {GamError} from '../shared/gam/plan.mjs';
import {gamResponse} from '../worker/integrations/gam-service.mjs';
import {trafficFixture,prebidPlan} from '../tests/gam/traffic-fixture.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),out=resolve(root,'.generated/qa-gam-reporting-inactive-ui');
await mkdir(out,{recursive:true});
await build({stdin:{contents:`import {createRoot} from 'react-dom/client';import Panel from './src/components/GamLineItemsPanel';import './src/styles.css';import './src/api-integrations.css';createRoot(document.getElementById('root')).render(<main className="gam-api"><Panel endpoint="/api/integrations/gam" connections={[{networkCode:'123456',name:'Synthetic network'}]} network="123456" onNetworkChange={()=>{}} onRunning={()=>{}} initialJobId={window.__jobId}/></main>);`,resolveDir:root,sourcefile:'mba440-fixture.tsx',loader:'tsx'},bundle:true,minify:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},outdir:out,entryNames:'panel',write:true,metafile:false});
const port=Number(process.env.GAM_REPORTING_INACTIVE_PORT||4490);
const f=trafficFixture(),origin=`http://127.0.0.1:${port}`,base='/api/integrations/gam',actor='qa@example.invalid';
const options={base,clientFactory:()=>f.client,trafficFactory:()=>f.traffic};
const priorVerified=process.env.GAM_REPORTING_PRIOR_VERIFIED==='1';
let next=5000,failReview=false,failTargetingRead=false,job;
const reads=[];
for(const method of ['query','byIds','byNames']){
 const original=f.traffic[method].bind(f.traffic);
 f.traffic[method]=async(kind,...args)=>{
  reads.push({method,kind,failed:kind==='key'&&failTargetingRead});
  if(kind==='key'&&failTargetingRead){failTargetingRead=false;throw new GamError('Synthetic targeting read unavailable',502);}
  return original(kind,...args);
 };
}
for(const spec of normalizeLinePlan(prebidPlan()).reporting.keys){
 const key={id:String(next++),name:spec.key==='Variant'?'variant':spec.key,displayName:spec.key,type:spec.type,status:'ACTIVE',reportableType:'ON'};f.db.key.push(key);
 for(const name of spec.values)f.db.value.push({id:String(next++),customTargetingKeyId:key.id,name:name==='cached'?'CACHED':name,displayName:name,matchType:'EXACT',status:'ACTIVE'});
}
const key=f.db.key.find(row=>row.name==='variant'),parent=f.db.key.find(row=>row.name==='aq_bid_origin'),value=f.db.value.find(row=>row.customTargetingKeyId===parent.id&&row.name==='CACHED');
async function action(path,body){const response=await gamResponse(new Request(origin+base+path,{method:body===undefined?'GET':'POST',headers:{origin,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),f.env,actor,options);if(!response.ok)throw Error(await response.text());return response.json();}
await action('/connect',{networkCode:'123456',credentials:{type:'service_account',client_email:'fixture@fixture.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nsynthetic\n-----END PRIVATE KEY-----'}});
job=await action('/line-items/preview',prebidPlan());
if(priorVerified)while(job.status==='reviewing')job=await action(`/line-items/jobs/${job.id}/review`,{cursor:job.cursor});
key.status=value.status='INACTIVE';
if(priorVerified)job=await action(`/line-items/jobs/${job.id}/review`,{cursor:job.cursor,retry:true});
while(job.status==='reviewing')job=await action(`/line-items/jobs/${job.id}/review`,{cursor:job.cursor});
createServer(async(req,res)=>{try{
 const url=new URL(req.url,origin);let response;
 if(url.pathname==='/__fixture__/activate'&&req.method==='POST'){key.status=value.status='ACTIVE';response=Response.json({activated:[key.id,value.id]});}
 else if(url.pathname==='/__fixture__/fail-next-review'&&req.method==='POST'){failReview=true;response=Response.json({queued:true});}
 else if(url.pathname==='/__fixture__/fail-next-targeting-read'&&req.method==='POST'){failTargetingRead=true;response=Response.json({queued:true});}
 else if(url.pathname==='/__fixture__/reset'&&req.method==='POST'){key.status=value.status='INACTIVE';job=await action(`/line-items/jobs/${job.id}`);job=await action(`/line-items/jobs/${job.id}/review`,{cursor:job.cursor,retry:true});while(job.status==='reviewing')job=await action(`/line-items/jobs/${job.id}/review`,{cursor:job.cursor});response=Response.json({id:job.id});}
 else if(url.pathname==='/__fixture__/state'){response=Response.json({id:job.id,key,value,priorVerified,reads,writes:f.calls,jobs:[...f.env.BUILDS.data.entries()].filter(([key])=>key.startsWith('api-integrations/gam/line-items/v1/jobs/')).map(([key,row])=>JSON.parse(row.body)).map(row=>({id:row.id,status:row.status,phase:row.phase,error:row.error,refs:row.refs}))});}
 else if(url.pathname.startsWith(base+'/')){let body='';for await(const chunk of req)body+=chunk;
  if(url.pathname.endsWith('/review')){await new Promise(resolve=>setTimeout(resolve,250));if(failReview){failReview=false;response=Response.json({error:'Synthetic GAM review unavailable; saved job retained.'},{status:503});}}
  response??=await gamResponse(new Request(url,{method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body})}),f.env,actor,options);
 }else if(url.pathname==='/panel.js'||url.pathname==='/panel.css')response=new Response(await readFile(out+url.pathname),{headers:{'content-type':url.pathname.endsWith('.js')?'application/javascript':'text/css'}});
 else if(url.pathname==='/')response=new Response(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/panel.css"></head><body><div id="root"></div><script>window.__jobId=${JSON.stringify(job.id)}</script><script src="/panel.js"></script></body></html>`,{headers:{'content-type':'text/html; charset=utf-8'}});
 else response=Response.json({error:'Fixture route unavailable'},{status:404});
 res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
}catch(error){console.error(error);res.writeHead(500);res.end('Fixture failure');}}).listen(port,'127.0.0.1',()=>console.log(`MBA440 actual minified panel fixture ${origin}; job ${job.id}`));
