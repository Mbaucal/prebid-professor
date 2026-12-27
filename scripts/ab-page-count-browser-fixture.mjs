/** Actual App/MAIN API and SQLite/R2; synthetic page receipts, no ads or external traffic. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {mainAbFixture,MAIN_AB_ORIGIN} from '../tests/support/ab-tests-main-fixture.mjs';
import {pageCountDay} from '../worker/experiments/ab-page-count-contracts.mjs';
import {TEST_EMAIL,TEST_PASSWORD} from '../tests/support/test-workspace-store.mjs';

let outbound=0;
globalThis.fetch=()=>{outbound++;throw Error('Outbound requests forbidden in page-count UI fixture');};
const h=await mainAbFixture(),experiments={};
const options={population:'all-assigned-v1',timeZone:'Europe/Belgrade',allowedOrigins:[MAIN_AB_ORIGIN],startsAt:new Date(Date.now()-3600000).toISOString(),endsAt:new Date(Date.now()+7*86400000).toISOString()};
const empty={requestedA:false,requestedB:false,executed:null,fallback:false,loadError:false,excluded:false,terminalFailure:false};
async function seedReceipts(record){
  const cases=[
    ['A',{requestedA:true,executed:'A'}],['A',{requestedA:true,executed:'A'}],
    ['A',{requestedA:true,loadError:true,terminalFailure:true}],['A',{}],
    ['B',{requestedA:true,requestedB:true,executed:'A',fallback:true,loadError:true}],
    ['B',{requestedB:true,executed:'B'}],['B',{requestedB:true,excluded:true}],['B',{requestedB:true,executed:'B'}],
  ];
  for(let i=0;i<cases.length;i++){
    const [assigned,observations]=cases[i],base={schemaVersion:1,collectionId:record.pageCounting.id,capability:record.pageCounting.capability,pageId:(i+1).toString(16).padStart(32,'0'),assigned,assignedAt:Date.now(),sequence:0,observations:empty};
    for(const body of [base,{...base,sequence:1,observations:{...empty,...observations}},{...base,sequence:1,observations:{...empty,...observations}}]){
      const response=await h.request('/api/ab-page-counts/collect',{method:'POST',auth:false,origin:MAIN_AB_ORIGIN,headers:{'content-type':'text/plain'},body});
      assert(response.ok,`Synthetic receipt refused: ${response.status} ${await response.text()}`);
    }
  }
}
for(const site of ['alpha-site','beta-site']){
  experiments[site]={};
  for(const width of [1440,390]){
    const saved=await h.json(`/api/publishers/${site}/ab-tests`,{method:'POST',body:{a:h.versions[site][0],b:h.versions[site][1],name:`${site} counted ${width}`,testId:`${site==='alpha-site'?'alpha':'beta'}_count_${width}`,trafficBPercent:50,reportingKey:'VersionId',pageCounting:options}},201);
    assert(saved.record.pageCounting);
    experiments[site][width]={id:saved.record.id,testId:saved.record.testId,name:saved.record.name,collectionId:saved.record.pageCounting.id};
    await seedReceipts(saved.record);
  }
  const old=await h.json(`/api/publishers/${site}/ab-tests`,{method:'POST',body:{a:h.versions[site][0],b:h.versions[site][1],name:`${site} earlier package`,testId:`${site==='alpha-site'?'alpha':'beta'}_earlier`,trafficBPercent:50,reportingKey:'VersionId'}},201);
  experiments[site].earlier={id:old.record.id,testId:old.record.testId,name:old.record.name};
}
// Separate records keep the original Measurement action tests independent of
// Overview selection, expiry, Stop and viewport-specific state.
const activity={},activityZone='Pacific/Auckland',activityNow=Date.now();
const dayOffset=(stamp,offset)=>{const date=pageCountDay(stamp,activityZone);return new Date(Date.parse(date+'T12:00:00.000Z')-offset*86400000).toISOString().slice(0,10);};
const metadata=record=>({id:record.id,testId:record.testId,name:record.name,collectionId:record.pageCounting.id});
async function activityPackage(site,width,kind,counting,headers={}){
  const body={a:h.versions[site][0],b:h.versions[site][1],name:`${site} ${kind} activity ${width}`,testId:`${site==='alpha-site'?'alpha':'beta'}_${kind}_${width}`,trafficBPercent:50,reportingKey:'VersionId',pageCounting:counting};
  const response=await h.request(`/api/publishers/${site}/ab-tests`,{method:'POST',body,headers});
  assert.equal(response.status,201,await response.clone().text());return (await response.json()).record;
}
function daily(record,date,A,B,expiresAt){
  const insert=h.f.sqlite.prepare('INSERT INTO abpc_daily (collection_id,received_date,assigned,received_count,requested_a,requested_b,executed_a,executed_b,fallback,load_error,excluded,terminal_failure,expires_at) VALUES (?,?,?,?,0,0,0,0,0,0,0,0,?)');
  for(const [arm,value] of [['A',A],['B',B]])insert.run(record.pageCounting.id,date,arm,value,expiresAt);
}
for(const site of ['alpha-site','beta-site']){
  activity[site]={};
  for(const width of [1440,390]){
    const scope={...options,timeZone:activityZone,startsAt:new Date(activityNow-29*86400000).toISOString(),endsAt:new Date(activityNow+12*3600000).toISOString()};
    const history=await activityPackage(site,width,'history',scope);
    for(const[offset,A,B]of [[0,12,5],[1,10,8],[3,7,9],[6,3,6],[7,80,100],[20,100,200]])daily(history,dayOffset(activityNow,offset),A,B,activityNow+(90-offset)*86400000);
    const emptyRecord=await activityPackage(site,width,'empty',scope);
    const scheduled=await activityPackage(site,width,'scheduled',{...scope,startsAt:new Date(activityNow+86400000).toISOString(),endsAt:new Date(activityNow+3*86400000).toISOString()});
    const stopped=await activityPackage(site,width,'stopped',scope);daily(stopped,dayOffset(activityNow,1),9,4,activityNow+89*86400000);
    await h.json(`/api/publishers/${site}/ab-tests/${stopped.id}/measurement/page-counts/stop`,{method:'POST',body:{confirmId:stopped.pageCounting.id}});
    activity[site][width]={history:metadata(history),empty:metadata(emptyRecord),scheduled:metadata(scheduled),stopped:metadata(stopped)};
  }
}
for(const width of [1440,390]){
  const nativeNow=Date.now,past=activityNow-100*86400000;Date.now=()=>past;
  try{
    const login=await h.request('/api/auth/login',{method:'POST',auth:false,body:{email:TEST_EMAIL,password:TEST_PASSWORD}});assert.equal(login.status,303);
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const record=await activityPackage('alpha-site',width,'expired',{...options,timeZone:activityZone,startsAt:new Date(past-86400000).toISOString(),endsAt:new Date(past+86400000).toISOString()},{cookie});
    daily(record,dayOffset(past,0),999,999,past+90*86400000);
    activity['alpha-site'][width].expired=metadata(record);
  }finally{Date.now=nativeNow;}
}
const activityBoundaryDate=new Date(activityNow).toISOString().slice(0,10),boundaryEnd=Date.parse(activityBoundaryDate+'T00:00:00.000Z');
for(const width of [1440,390]){
  const nativeNow=Date.now;Date.now=()=>boundaryEnd-1000;
  try{
    const login=await h.request('/api/auth/login',{method:'POST',auth:false,body:{email:TEST_EMAIL,password:TEST_PASSWORD}});assert.equal(login.status,303);
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const record=await activityPackage('alpha-site',width,'boundary',{...options,timeZone:'UTC',startsAt:new Date(boundaryEnd-86400000).toISOString(),endsAt:new Date(boundaryEnd).toISOString()},{cookie});
    Date.now=()=>boundaryEnd;
    for(const[assigned,pageId]of [['A','d'.repeat(32)],['B','e'.repeat(32)]]){
      const response=await h.request('/api/ab-page-counts/collect',{method:'POST',auth:false,origin:MAIN_AB_ORIGIN,headers:{'content-type':'text/plain'},body:{schemaVersion:1,collectionId:record.pageCounting.id,capability:record.pageCounting.capability,pageId,assigned,assignedAt:boundaryEnd-1,sequence:0,observations:empty}});
      assert(response.ok,`Boundary receipt refused: ${response.status} ${await response.text()}`);
    }
    activity['alpha-site'][width].boundary=metadata(record);
  }finally{Date.now=nativeNow;}
}
const activityAsOf=new Date().toISOString();
const baseline=h.persistent(),originalObjects=new Map([...h.r2.objects].map(([key,row])=>[key,createHash('sha256').update(row.bytes).digest('hex')]));
const publishers=[{id:'measurement-publisher',name:'Measurement Publisher',status:'active',sitesCount:2,notes:'',sites:['alpha-site','beta-site'].map(site=>({id:site,publisherAccountId:'measurement-publisher',name:site+'.example.invalid',domain:site+'.example.invalid',gamPath:'/999/'+site+'/',status:'draft',currentVersion:'draft',adsTxtUrl:'https://example.invalid/ads.txt',updatedAt:'2026-11-29T00:00:00Z',lastPublishedAt:null,adUnitsCount:1,biddersCount:0}))}];
const bundle=await build({stdin:{contents:`import {createRoot} from 'react-dom/client';import App from './src/App';import './src/dashboard-styles';createRoot(document.getElementById('root')).render(<App/>);`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,outdir:'.generated/ab-page-count-ui-bundle',jsx:'automatic',format:'iife',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
console.log(JSON.stringify({ready:true,origin:MAIN_AB_ORIGIN,experiments,activity,activityAsOf,activityToday:dayOffset(activityNow,0),activityMissingDay:dayOffset(activityNow,2),activityBoundaryDate,versions:h.versions,scope:'Actual App and authenticated MAIN API/SQLite/R2 with synthetic collector receipts; no executed ad scripts, live GAM or external requests'}));
for await(const line of createInterface({input:process.stdin})){
  try{
    const input=JSON.parse(line),url=new URL(input.path,MAIN_AB_ORIGIN);let response;
    if(url.pathname==='/')response=new Response('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>',{headers:{'content-type':'text/html'}});
    else if(['/fixture.js','/fixture.css'].includes(url.pathname)){
      const extension=url.pathname.endsWith('.js')?'.js':'.css';response=new Response(bundle.outputFiles.find(file=>file.path.endsWith(extension)).text,{headers:{'content-type':extension==='.js'?'application/javascript':'text/css'}});
    }else if(url.pathname==='/tessera-logo.png')response=new Response(readFileSync('public/tessera-logo.png'),{headers:{'content-type':'image/png'}});
    else if(url.pathname==='/api/publisher-accounts')response=Response.json({publishers});
    else if(url.pathname==='/api/organization')response=Response.json({agencies:[],memberships:[]});
    else if(url.pathname==='/api/auth/me')response=Response.json({ok:true,user:{email:'page-count-qa@example.invalid'}});
    else if(url.pathname==='/api/health')response=Response.json({ok:true,database:'connected',storage:'connected',service:'Synthetic QA'});
    else if(url.pathname==='/__qa/lose-registration'){
      const body=typeof input.body==='string'?JSON.parse(input.body):input.body;assert(/^apc-[a-f0-9]{64}$/.test(body.collectionId));
      h.f.sqlite.prepare('DELETE FROM abpc_collections WHERE id=?').run(body.collectionId);response=Response.json({removed:body.collectionId});
    }
    else if(url.pathname==='/__qa/inspect')response=Response.json({applicationDataUnchanged:h.persistent()===baseline,originalObjectsUnchanged:[...originalObjects].every(([key,sha])=>h.r2.objects.has(key)&&createHash('sha256').update(h.r2.objects.get(key).bytes).digest('hex')===sha),outboundRequests:outbound});
    else if(!url.pathname.startsWith('/api/'))response=new Response('Not found',{status:404});
    else response=await h.request(input.path,{method:input.method,body:input.body??undefined});
    assert(response instanceof Response);console.log(JSON.stringify({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()).toString('base64')}));
  }catch(error){console.log(JSON.stringify({error:error.message,stack:error.stack}));}
}
h.close();
