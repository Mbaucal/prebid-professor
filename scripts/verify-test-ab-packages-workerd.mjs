/** LOCAL compiled TEST Worker, real temporary D1/R2 and saved-original A/B arms.
 * No hosted account, remote binding, collector registration or publisher write.
 */
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {mkdtemp,readdir,readFile,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {unzipSync} from 'fflate';
import {Miniflare} from './local-miniflare.mjs';

const origin='https://prebid-professor-test.mbaucal.workers.dev',base='/test-api/ab-packages';
const directory=await mkdtemp(join(tmpdir(),'tessera-test-ab-workerd-'));
const compiled='.generated/test-workspace-active-dry-run';
const modules=(await readdir(compiled)).filter(name=>/\.m?js$/.test(name));
assert.equal(modules.length,1);
const script=await readFile(join(compiled,modules[0]),'utf8');
const config=JSON.parse(await readFile('ops/runtime-test/wrangler.jsonc','utf8'));
assert.equal(config.name,'prebid-professor-test');assert.equal(config.vars.TEST_WORKSPACE_ENABLED,'false');
const password=randomBytes(24).toString('base64url');
const bindings={...config.vars,TEST_WORKSPACE_ENABLED:'true',TEST_PUBLIC_ORIGIN:origin,TEST_ADMIN_EMAIL:'tester@example.invalid',
  TEST_ADMIN_PASSWORD:password,TEST_SESSION_SECRET:randomBytes(48).toString('base64url')};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),checks=[],events=[],downloads=[];
let mf,cookie='',outbound=0,phase='authentication';
const checked=(name,ok=true)=>{assert(ok,name);checks.push({name,passed:true});};
function start(extraBindings={}){return new Miniflare({name:'local-test-ab-workerd',modules:true,script,
  compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,host:'127.0.0.1',port:0,cf:false,
  bindings:{...bindings,...extraBindings},resourcePersistencePath:directory,
  d1Databases:{DB:'local-test-ab-d1'},r2Buckets:{BUILDS:'local-test-ab-r2'},
  outboundService:()=>{outbound++;return new Response('No outbound requests in local verification',{status:503});}});}
async function call(path,{method='GET',body,authenticated=true,requestOrigin=origin,urlOrigin=origin,headers={}}={}){
  const response=await mf.dispatchFetch(urlOrigin+path,{method,redirect:'manual',headers:{...(authenticated&&cookie?{cookie}:{}),
    ...(method==='POST'?{origin:requestOrigin,'content-type':'application/json'}:{}),...headers},
    body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)});
  events.push({phase,path,method,status:response.status,local:true});return response;
}
async function json(path,options,status=200){const response=await call(path,options),data=await response.json();
  assert.equal(response.status,status,`${phase}: ${path}: ${response.status}: ${data.error??'unexpected status'}`);return data;}
async function bytes(path){const response=await call(path);assert.equal(response.status,200,path);
  const value=new Uint8Array(await response.arrayBuffer());return {bytes:value,sha256:sha(value),header:response.headers.get('x-content-sha256')};}
async function allObjects(){
  const bucket=await mf.getR2Bucket('BUILDS'),objects=[];let cursor;
  do{const list=await bucket.list({limit:1000,...(cursor?{cursor}:{})});objects.push(...list.objects);cursor=list.truncated?list.cursor:undefined;}while(cursor);
  const result=new Map();for(const object of objects){const stored=await bucket.get(object.key);result.set(object.key,sha(new Uint8Array(await stored.arrayBuffer())));}return result;
}
async function state(){const db=await mf.getD1Database('DB'),values=[];
  for(const table of ['publishers','publisher_configs','ad_units','size_maps','unit_rules','bidders','bidder_overrides','prebid_builds','releases','builtin_draft_uploads','tessera_test_environment'])
    values.push([table,(await db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()).results]);
  values.push(['schema',(await db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY name").all()).results]);
  return JSON.stringify(values);
}
async function saveSource(name,displayRefresh){
  // Synthetic fixture preparation only. A/B routes must never make these writes.
  const db=await mf.getD1Database('DB');
  const refresh={enabled:displayRefresh,minSeconds:30,minViewPct:50,checkEveryMs:1000,requirePreviousViewable:false};
  await db.prepare("UPDATE unit_rules SET rule_json=? WHERE publisher_id='test-site' AND rule_key='__DEFAULT__'").bind(JSON.stringify({timeout:1500,refresh})).run();
  await db.prepare("INSERT INTO unit_rules (id,publisher_id,rule_key,rule_json) VALUES ('local-ab-sticky','test-site','Sticky',?) ON CONFLICT(publisher_id,rule_key) DO UPDATE SET rule_json=excluded.rule_json")
    .bind(JSON.stringify({refresh:{...refresh,enabled:true}})).run();
  const generated=await json('/test-api/generate',{method:'POST',body:{acknowledge:true,takeOverEnabled:false}});
  assert.equal(generated.descriptor.runtime.runtimeVersion,'3.40.1');
  assert.equal(generated.descriptor.runtime.runtimeSha256,'8f09bd178f71217f9ed09b7a73350a6db03acea6355a719b17c7eff0f875a9d8');
  const saved=await json('/test-api/save',{method:'POST',body:{receipt:generated.receipt,acknowledge:true,note:name}});
  assert.equal(saved.draft.completeRelease,false);assert.equal(saved.draft.publishable,false);
  const original=await bytes('/test-api/releases/'+saved.draft.id+'/download');
  return {id:saved.draft.id,zip:original,files:unzipSync(original.bytes)};
}

try{
  mf=start();await mf.ready;
  await json(base,{authenticated:false},401);
  const db=await mf.getD1Database('DB');
  checked('Unauthenticated A/B access cannot initialize local D1',(await db.prepare("SELECT name FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'").all()).results.length===0);
  await json(base,{urlOrigin:'https://prebid-professor.mbaucal.workers.dev'},404);
  checked('Production hostname cannot reach the TEST A/B surface');
  const login=await call('/api/auth/login',{method:'POST',authenticated:false,headers:{'content-type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({email:bindings.TEST_ADMIN_EMAIL,password}).toString()});
  assert.equal(login.status,303);cookie=login.headers.get('set-cookie').split(';')[0];
  await json('/test-api/setup',{method:'POST',body:{confirm:'prepare-empty-test-database'}});
  const empty=await json(base);
  checked('The authenticated compiled empty list initializes no A/B schema or collector',empty.arms.length===0&&empty.tests.length===0);

  phase='saved-originals';
  const settings=await json('/test-api/runtime-selection'),runtime=settings.runtimes.find(row=>row.version==='3.40.1');assert(runtime);
  await json('/test-api/runtime-selection',{method:'POST',body:{expectedRevision:settings.revision,
    selection:{runtime:runtime.pin,allowPreview:true,enablePrebid:false,prebidBuildId:null}}});
  const a=await saveSource('Local original: Sticky only',false),b=await saveSource('Local original: Mixed refresh',true);
  assert.notEqual(a.id,b.id);
  const listing=await json(base);
  checked('The compiled flow offers the two actual saved original 3.40.1 drafts',listing.arms.length===2&&listing.arms.every(row=>[a.id,b.id].includes(row.id)));
  const initialState=await state(),originalObjects=await allObjects();
  const input={name:'Local original A/B',testId:'local_3401',releaseA:a.id,releaseB:b.id,trafficBPercent:50,pageCounting:false};

  phase='guards';
  for(const extra of [{site:'foreign-site'},{siteId:'foreign-site'},{loaderVersion:'1.6.0'},{files:{'ads.js':'untrusted'}},{collector:'https://foreign.invalid'}])
    await json(base,{method:'POST',body:{...input,...extra}},422);
  await json(base,{method:'POST',requestOrigin:'https://foreign.invalid',body:input},403);
  await json(base,{method:'POST',body:{...input,releaseB:'builtin-draft-'+'0'.repeat(64)}},404);
  await json(base+'?site=foreign-site',{},400);
  checked('Foreign site/source/loader/collector fields, missing sources and CSRF refuse before A/B writes',JSON.stringify([...await allObjects()])===JSON.stringify([...originalObjects])&&await state()===initialState);

  phase='compose';
  for(const counted of [false,true]){
    const body={...input,testId:counted?'local_counted_3401':'local_3401',pageCounting:counted};
    const saved=await json(base,{method:'POST',body},201),id=saved.test.id;
    checked(`Compiled original-arm ${counted?'counted':'plain'} composition uses the new loader`,saved.created===true&&saved.test.loaderVersion===(counted?'1.6.3':'1.6.2')&&saved.test.pageCounting===counted);
    const recordResponse=await call(base+'/'+id+'/record');assert.equal(recordResponse.status,200);
    const recordBytes=new Uint8Array(await recordResponse.arrayBuffer()),record=JSON.parse(new TextDecoder().decode(recordBytes));
    const download=await bytes(base+'/'+id+'/download'),files=unzipSync(download.bytes);
    checked('Downloaded A/B ZIP checksum matches its original saved record',download.sha256===record.bundle.zipSha256&&download.header===download.sha256);
    assert.deepEqual(files['r/'+a.id+'/ads.js'],a.files['ads.min.js']);assert.deepEqual(files['r/'+b.id+'/ads.js'],b.files['ads.min.js']);
    checked('Both original saved arm programs are carried byte for byte');
    if(counted){
      assert.equal(record.pageCounting.endpoint,'https://collector.example.invalid/api/ab-page-counts/collect');
      assert.deepEqual(record.pageCounting.origins,['https://publisher.example.invalid']);
      await json('/api/ab-page-counts/collect',{method:'POST',body:{}},404);
      checked('Counted composition registers no intake or live collector');
    }
    const retried=await json(base,{method:'POST',body});
    checked('Retry returns the same immutable test and original ZIP',retried.created===false&&retried.test.id===id&&(await bytes(base+'/'+id+'/download')).sha256===download.sha256);
    await mkdir('.generated/test-ab-packages',{recursive:true});
    await writeFile('.generated/test-ab-packages/'+(counted?'counted':'plain')+'.zip',download.bytes);
    await writeFile('.generated/test-ab-packages/'+(counted?'counted':'plain')+'-record.json',recordBytes);
    downloads.push({id,testId:body.testId,pageCounting:counted,loaderVersion:record.loader.version,sha256:download.sha256,recordSha256:sha(recordBytes)});
  }
  checked('Creating A/B tests leaves every saved arm/configuration and the exact D1 schema unchanged',await state()===initialState);
  const after=await allObjects();for(const [key,value]of originalObjects)assert.equal(after.get(key),value,key);
  checked('Only the isolated test-site A/B prefix receives new R2 objects',[...after.keys()].filter(key=>!originalObjects.has(key)).every(key=>key.startsWith('site-experiments/v1/test-site/')));
  for(const path of [base+'/'+downloads[0].id+'/mark-live',base+'/'+downloads[0].id+'/publish',base+'/'+downloads[0].id+'/events','/cdn/test-site/'+downloads[0].id+'/ads.js'])
    await json(path,{method:'POST',body:{}},404);
  await json(base+'/'+downloads[0].id+'/download',{authenticated:false},401);
  checked('No live, publish, public script or unsigned download operation is exposed');

  phase='restart';
  await mf.dispose();mf=null;mf=start();await mf.ready;
  const reopened=await json(base);
  checked('Both committed A/B tests survive a complete local workerd restart',reopened.tests.length===2&&downloads.every(row=>reopened.tests.some(item=>item.id===row.id)));
  for(const row of downloads){assert.equal((await bytes(base+'/'+row.id+'/download')).sha256,row.sha256);assert.equal((await bytes(base+'/'+row.id+'/record')).sha256,row.recordSha256);}
  for(const source of [a,b])assert.equal((await bytes('/test-api/releases/'+source.id+'/download')).sha256,source.zip.sha256);
  checked('Restart preserves byte-identical A/B ZIPs, records and both original source ZIPs');
  checked('No configuration or schema change is hidden by restart',await state()===initialState);
  await mf.dispose();mf=null;mf=start({TEST_BUCKET_NAME:'foreign-bucket'});await mf.ready;
  await json(base,{},503);checked('A changed storage identity fails the compiled TEST boundary');
  checked('No outbound application request was attempted',outbound===0);
  const report={scope:'LOCAL compiled TEST Worker + temporary Miniflare D1/R2, original saved synthetic 3.40.1 arms; NOT hosted or native-GPT delivery',
    compiledSha256:sha(script),checks,events,downloads,passed:checks.length,failed:0,outbound,hostedTest:false,productionChanged:false,collectorActivated:false,credentialsInArtifact:false};
  await writeFile('.generated/test-ab-packages/workerd.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
}catch(error){console.error(JSON.stringify({scope:'LOCAL compiled TEST A/B verification',phase,failed:1,error:String(error?.message||'Verification failed').slice(0,500),checks,events,outbound}));process.exitCode=1;}
finally{if(mf)await mf.dispose();await rm(directory,{recursive:true,force:true});}
