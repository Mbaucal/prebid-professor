// Actual controls handlers, current SQLite/R2 records, runtime snapshot and
// requirements, and approved native bytes. No model URL or ad request is used.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {approvedViewabilityBuilds} from '../../shared/bid-viewability/approved-builds.mjs';
import {approvedManagedViewabilityBuilds} from '../../shared/bid-viewability/managed-approved-builds.mjs';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {bidViewabilityAvailability as oldViewability} from '../../worker/runtime-333/controls-availability.mjs';
import {dynamicFloorsAvailability as oldDynamic} from '../../worker/runtime-333/dynamic-availability.mjs';
import {bidViewabilityAvailability,dynamicFloorsAvailability} from '../../worker/site-runtime/full-managed-availability.mjs';

const compiled=await build({stdin:{contents:`export {getRuntimeControls,updateRuntimeControls} from './worker/runtime-controls.ts';
export {withAuthenticatedActor} from './worker/http.ts';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,platform:'node',format:'esm'});
const api=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const legacy=approvedViewabilityBuilds[0],legacyBytes=new Uint8Array(await readFile(legacy.artifact));
const managed=approvedManagedViewabilityBuilds[0],managedBytes=new Uint8Array(await readFile(managed.artifact));
const stores=[];test.afterEach(()=>{while(stores.length)stores.pop().close();});
const key='publishers/audit-site/prebid-builds/audit-prebid/prebid.js';
function store(version='3.35.0'){
  const full=['3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.38.1'].includes(version),approved=full?managed:legacy,bytes=full?managedBytes:legacyBytes;
  const runtime=runtimeCatalog.find(row=>row.id==='ad-runtime-'+version&&row.version===version);assert(runtime,'Register the exact '+version+' profile first.');
  const f=adminAuditStore({modules:[...approved.modules],version:approved.version,config:{enablePrebid:true,runtimeControls:{
    sticky:{bottomAdUnitId:'',topAdUnitId:null,allowClosePortal:false},floors:{enabled:true,currency:'EUR',hardFloor:.04,bidderFloors:{},rules:{}},
    output:{cleanComments:true},bidViewability:{enabled:false,firePixels:false},dynamicFloors:{enabled:false,endpoint:'https://publisher.fixture.invalid/floors.json'},
  }}});stores.push(f);
  f.sqlite.prepare('UPDATE prebid_builds SET file_key=?').run(key);
  f.objects.set(key,bytes.slice());f.metadata.set(key,{sha256:approved.sha256});
  f.sqlite.prepare('UPDATE bidders SET params_json=?').run(JSON.stringify({publisherId:'1',adSlot:'fixture'}));
  const config=f.readConfig();config.builtinRuntimeSelection={schemaVersion:1,runtime:pinRuntime(runtime,{allowPreview:true}),
    prebid:{id:'audit-prebid',version:approved.version,sha256:approved.sha256,byteSize:bytes.byteLength,modules:[...approved.modules]}};f.writeConfig(config);
  if(version==='3.38.1'||version==='3.38.2'){
    config.runtimeControls.consentLifecycle={mode:'observe',stallAfterMs:45000};f.writeConfig(config);
  }
  let reads=0,primary=0;const get=f.env.BUILDS.get.bind(f.env.BUILDS),session=f.env.DB.withSession.bind(f.env.DB);
  f.env.BUILDS.get=async value=>{reads++;return get(value);};f.env.DB.withSession=bookmark=>{assert.equal(bookmark,'first-primary');primary++;return session(bookmark);};
  const request=body=>api.withAuthenticatedActor(new Request('https://controls.fixture.invalid/api/publishers/audit-site/runtime-controls',{
    method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),'operator@fixture.invalid');
  return {...f,runtime,bytes,reads:()=>reads,primary:()=>primary,read:()=>api.getRuntimeControls(f.env,'audit-site'),save:body=>api.updateRuntimeControls(request(body),f.env,'audit-site')};
}
async function payload(f){const response=await f.read();assert.equal(response.status,200);return response.json();}
async function refused(f,field,pattern){
  const value=await payload(f),before=f.readConfig(),changes=f.sqlite.prepare('SELECT total_changes() n').get().n;
  value.controls[field].enabled=true;
  const response=await f.save(value.controls);assert.equal(response.status,422,await response.clone().text());assert.match((await response.json()).error,pattern);
  assert.deepEqual(f.readConfig(),before);assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n,changes);
}

for(const version of ['3.33.0','3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.38.1','3.38.2'])test(version+' controls verify real approved build bytes and enable existing options without changing pins',async()=>{
  const f=store(version),before=f.readConfig(),fetch=globalThis.fetch;let requests=0;
  globalThis.fetch=async()=>{requests++;throw Error('No outbound requests allowed');};
  try{
    const value=await payload(f);assert.deepEqual(value.bidViewabilityAvailability,{eligible:true,reason:null});assert.deepEqual(value.dynamicFloorsAvailability,{eligible:true,reason:null});
    assert.deepEqual(f.readConfig(),before);assert(f.reads()>=2);assert(f.primary()>=2);assert.equal(f.log.puts.length,0);
    value.controls.bidViewability={enabled:true,firePixels:true};value.controls.dynamicFloors.enabled=true;
    const response=await f.save(value.controls);assert.equal(response.status,200,await response.clone().text());
    const saved=f.readConfig();assert.deepEqual(saved.builtinRuntimeSelection,before.builtinRuntimeSelection);
    assert.deepEqual(saved.runtimeControls.consentLifecycle,before.runtimeControls.consentLifecycle);
    assert.deepEqual(saved.runtimeControls.bidViewability,{enabled:true,firePixels:true});assert.equal(saved.runtimeControls.dynamicFloors.enabled,true);
    assert.equal(f.sqlite.prepare('SELECT actor FROM audit_log ORDER BY rowid DESC LIMIT 1').get().actor,'operator@fixture.invalid');assert.equal(requests,0);
  }finally{globalThis.fetch=fetch;}
});

for(const version of ['3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.38.1','3.38.2'])for(const field of ['bidViewability','dynamicFloors']){
  test(version+' '+field+' refuses stale pin, wrong file and equal-length byte tampering without writes',async()=>{
    for(const change of [f=>{const config=f.readConfig();config.builtinRuntimeSelection.runtime.runtimeSha256='0'.repeat(64);f.writeConfig(config);},
      f=>{f.sqlite.prepare("UPDATE prebid_builds SET file_key='publishers/other/prebid-builds/audit-prebid/prebid.js'").run();},
      f=>{const altered=f.bytes.slice();altered[altered.length-1]^=1;f.objects.set(key,altered);}]){
      const f=store(version);change(f);await refused(f,field,/3\.(?:35\.[01234]|38\.[12])|file path|file changed|checksum|reviewed/);
    }
  });
  test(version+' '+field+' rejects ambiguous current builds and fresh-site requirement changes',async()=>{
    const ambiguous=store(version);ambiguous.sqlite.prepare("INSERT INTO prebid_builds(id,publisher_id,version,file_key,modules_json,status) SELECT 'other',publisher_id,version,file_key,modules_json,'current' FROM prebid_builds WHERE id='audit-prebid'").run();
    await refused(ambiguous,field,/current.*build|build changed/);assert.equal(ambiguous.reads(),0);
    const missing=store(version);missing.sqlite.prepare("INSERT INTO bidders(id,publisher_id,bidder,params_json,enabled) VALUES('custom','audit-site','fixturecustom','{}',1)").run();
    await refused(missing,field,/missing required site modules|Review the site Prebid|Review the saved|requires fixturecustom/);
  });
  test(version+' '+field+' rejects config/build races after bytes are read',async()=>{
    for(const change of [f=>{const config=f.readConfig();config.changedDuringProof=true;f.writeConfig(config);},f=>{f.sqlite.prepare("UPDATE prebid_builds SET status='archived'").run();}]){
      const f=store(version),value=await payload(f);value.controls[field].enabled=true;
      const get=f.env.BUILDS.get.bind(f.env.BUILDS);f.env.BUILDS.get=async path=>{const object=await get(path);change(f);return object;};
      const response=await f.save(value.controls);assert.equal(response.status,422,await response.clone().text());assert.match((await response.json()).error,/changed|current.*build/);
      assert.equal(f.readConfig().runtimeControls[field].enabled,false);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM audit_log').get().n,0);
    }
  });
}

test('every older or future pair keeps exactly the immutable historical dispatch behavior',async()=>{
  const env={},config={enablePrebid:false,runtimeControls:{floors:{enabled:true,currency:'EUR'}}};
  for(const [runtimeId,runtimeVersion]of [['ad-runtime-3.34.1','3.34.1'],['ad-runtime-3.33.0','3.33.0'],['ad-runtime-3.35.0','3.35.1'],['ad-runtime-3.35.1','3.35.2'],['ad-runtime-3.35.2','3.35.3'],['ad-runtime-3.35.3','3.35.4'],['ad-runtime-3.35.4','3.35.5'],['other','3.35.0'],['ad-runtime-3.38.0','3.38.0'],['ad-runtime-3.38.1','3.38.2'],['ad-runtime-3.38.2','3.38.1'],['ad-runtime-3.38.2','3.38.3']]){
    const saved={...config,builtinRuntimeSelection:{runtime:{runtimeId,runtimeVersion}}};
    assert.deepEqual(await bidViewabilityAvailability(env,'audit-site',saved),await oldViewability(env,'audit-site',saved));
    assert.deepEqual(await dynamicFloorsAvailability(env,'audit-site',saved),await oldDynamic(env,'audit-site',saved));
  }
});


for(const version of ['3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.38.1'])test(version+' feedback refuses the valid historical native profile without changing settings',async()=>{
  const f=store(version),config=f.readConfig();
  config.builtinRuntimeSelection.prebid={id:'audit-prebid',version:legacy.version,sha256:legacy.sha256,byteSize:legacyBytes.byteLength,modules:[...legacy.modules]};
  f.writeConfig(config);f.objects.set(key,legacyBytes.slice());f.metadata.set(key,{sha256:legacy.sha256});
  f.sqlite.prepare('UPDATE prebid_builds SET version=?,modules_json=?').run(legacy.version,JSON.stringify(legacy.modules));
  const value=await payload(f);assert.equal(value.bidViewabilityAvailability.eligible,false);
  await refused(f,'bidViewability',/managed.*build|per-slot retirement|page restoration/i);
  assert.equal(f.log.puts.length,0);
});

test('3.38.2 feedback retains the static approved build contract rather than accepting managed bytes',async()=>{
  const f=store('3.38.2'),config=f.readConfig();
  config.builtinRuntimeSelection.prebid={id:'audit-prebid',version:managed.version,sha256:managed.sha256,byteSize:managedBytes.byteLength,modules:[...managed.modules]};
  f.writeConfig(config);f.objects.set(key,managedBytes.slice());f.metadata.set(key,{sha256:managed.sha256});
  f.sqlite.prepare('UPDATE prebid_builds SET version=?,modules_json=?').run(managed.version,JSON.stringify(managed.modules));
  const value=await payload(f);assert.equal(value.bidViewabilityAvailability.eligible,false);
  await refused(f,'bidViewability',/reviewed Prebid display feedback build/);assert.equal(f.log.puts.length,0);
});
