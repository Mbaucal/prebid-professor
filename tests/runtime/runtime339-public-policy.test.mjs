import test from 'node:test';
import assert from 'node:assert/strict';
import {unzipSync} from 'fflate';
import worker from '../../worker/app-builtin-runtime-preview.ts';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {TEST_EMAIL,TEST_PASSWORD,TEST_SECRET} from '../support/test-workspace-store.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {siteRuntimeResponse} from '../../worker/site-runtime/service.mjs';
import {MAIN_RUNTIME_UNAVAILABLE,isPublicMainRuntime,publicMainRuntimeCatalog} from '../../worker/site-runtime/public-runtime-policy.mjs';
const origin='https://main-runtime-policy.invalid',site='audit-site',base='/api/publishers/'+site;
const internal=['3.38.0','3.38.1','3.38.2'];
const active=[];test.afterEach(()=>{while(active.length)active.pop().close();});
async function fixture(){
  const f=adminAuditStore({config:{enablePrebid:false}});active.push(f);
  Object.assign(f.env,{ADMIN_EMAIL:TEST_EMAIL,ADMIN_PASSWORD:TEST_PASSWORD,SESSION_SECRET:TEST_SECRET,ASSETS:{fetch(){assert.fail('No external assets');}}});
  const ctx={waitUntil(){},passThroughOnException(){}};
  const login=await worker.fetch(new Request(origin+'/api/auth/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env,ctx);
  assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];
  f.http=(path,method='GET',body)=>worker.fetch(new Request(origin+base+path,{method,headers:{origin,cookie,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}),f.env,ctx);
  f.json=async(path,method='GET',body,status=200)=>{const response=await f.http(path,method,body);assert.equal(response.status,status,await response.clone().text());return response.json();};
  f.state=()=>JSON.stringify({config:f.readConfig(),audit:f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all(),releases:f.sqlite.prepare('SELECT * FROM releases ORDER BY id').all(),puts:f.log.puts});
  return f;
}
const descriptor=version=>runtimeCatalog.find(row=>row.version===version);

test('MAIN exposes existing bundled choices plus 3.39, 3.40 and the Sticky correction, while internal descriptors/history stay intact',async()=>{
  const f=await fixture(),before=f.state(),settings=await f.json('/builtin-site-settings');
  const old=runtimeCatalog.filter(row=>!internal.includes(row.version)&&!['3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4'].includes(row.version));
  assert.equal(runtimeCatalog.length,64);assert.equal(runtimeReleaseHistory.length,65);
  assert.equal(old.length,50);assert.equal(settings.runtimes.length,old.length+11);
  assert.deepEqual(settings.runtimes.map(row=>row.version),[...old.map(row=>row.version),'3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']);
  assert.equal(settings.history.length,62,'History retains both old reference builds; only one is bundled/selectable.');
  const successor=settings.runtimes.find(row=>row.version==='3.41.4');
  assert.equal(successor.channel,'preview');assert.deepEqual(successor.pin,pinRuntime(descriptor('3.41.4'),{allowPreview:true}));
  assert.equal(successor.pin.runtimeSha256,'443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8');
  const preview4=settings.runtimes.find(row=>row.version==='3.41.4-preview.4');
  assert.equal(preview4.channel,'preview');assert.deepEqual(preview4.pin,pinRuntime(descriptor('3.41.4-preview.4'),{allowPreview:true}));
  for(const version of internal){assert(descriptor(version));assert(runtimeReleaseHistory.some(row=>row.version===version));assert(!settings.runtimes.some(row=>row.version===version));assert(!settings.history.some(row=>row.version===version));}
  assert.equal(f.state(),before);
});

test('MAIN allowlist rejects future identities and mismatched ID/version pairs without altering the raw catalog',()=>{
  const before=runtimeCatalog.slice();
  assert.equal(isPublicMainRuntime({id:'ad-runtime-3.42.0',version:'3.42.0'}),false);
  assert.equal(isPublicMainRuntime({id:'ad-runtime-3.41.5',version:'3.41.5'}),false);
  assert.equal(isPublicMainRuntime({runtimeId:'ad-runtime-3.38.0',runtimeVersion:'3.39.0'}),false);
  assert.equal(isPublicMainRuntime({runtimeId:'ad-runtime-3.39.0',runtimeVersion:'3.39.0'}),true);
  assert.equal(isPublicMainRuntime({runtimeId:'ad-runtime-3.41.2',runtimeVersion:'3.41.2'}),true);
  assert.equal(isPublicMainRuntime({runtimeId:'ad-runtime-3.41.3',runtimeVersion:'3.41.3'}),true);
  assert.equal(isPublicMainRuntime({runtimeId:'ad-runtime-3.41.4',runtimeVersion:'3.41.4'}),true);
  assert.equal(isPublicMainRuntime({runtimeId:'ad-runtime-3.41.4-preview.4',runtimeVersion:'3.41.4-preview.4'}),true);
  assert.equal(isPublicMainRuntime({runtimeId:'ad-runtime-3.41.4-preview.4',runtimeVersion:'3.41.4-preview.3'}),false);
  assert.equal(isPublicMainRuntime({runtimeId:'ad-runtime-3.41.4-preview.3',runtimeVersion:'3.41.4-preview.4'}),false);
  assert.equal(isPublicMainRuntime({runtimeId:'ad-runtime-3.41.4-preview.5',runtimeVersion:'3.41.4-preview.5'}),false);
  assert.equal(isPublicMainRuntime({runtimeId:'ad-runtime-3.41.4',runtimeVersion:'3.41.3'}),false);
  assert.equal(isPublicMainRuntime({runtimeId:'ad-runtime-3.41.3',runtimeVersion:'3.41.4'}),false);
  assert.equal(publicMainRuntimeCatalog([...runtimeCatalog,{id:'ad-runtime-3.42.0',version:'3.42.0'},{id:'ad-runtime-3.41.5',version:'3.41.5'}]).length,61);
  assert.deepEqual(runtimeCatalog,before);
});

test('MAIN control metadata recommends publicly offered versions while saved settings remain untouched',async()=>{
  const f=await fixture(),before=f.state(),layout=await f.json('/container-layout'),integration=await f.json('/publisher-compatibility'),consent=await f.json('/runtime-integrations');
  assert.deepEqual(consent.consentLifecycleRequiredScriptVersions,['3.41.4-preview.4', '3.41.4-preview.3', '3.41.4-preview.2', '3.41.4', '3.41.3', '3.41.2', '3.41.1', '3.41.0', '3.40.1', '3.40.0', '3.39.0']);assert.equal(consent.consentLifecycleRequiredScriptVersion,'3.39.0');
  for(const versions of [layout.requiredScriptVersions,integration.requiredScriptVersions,consent.consentLifecycleRequiredScriptVersions])assert(versions.every(version=>!internal.includes(version)));
  assert.equal(f.state(),before);
});

test('MAIN callers cannot opt into internal TEST policy through submitted JSON',async()=>{
  const f=await fixture(),settings=await f.json('/builtin-site-settings'),before=f.state();
  const response=await f.http('/builtin-site-settings','POST',{action:'setup',revision:settings.revision,runtime:pinRuntime(descriptor('3.38.0'),{allowPreview:true}),allowPreview:true,enablePrebid:false,testOnly:true});
  assert.equal(response.status,422);assert.equal(f.state(),before);
});

for(const setting of ['consent','layout'])test(`MAIN ${setting} compatibility guidance names offered scripts without changing frozen TEST diagnostics`,async()=>{
  const f=await fixture(),settings=await f.json('/builtin-site-settings'),pin=settings.runtimes.find(row=>row.version==='3.30.0').pin;
  await f.json('/builtin-site-settings','POST',{action:'setup',revision:settings.revision,runtime:pin,allowPreview:true,enablePrebid:false});
  if(setting==='consent'){
    const current=await f.json('/runtime-integrations');await f.json('/runtime-integrations','PUT',{expectedRevision:current.revision,schain:{enabled:false,version:'1.0',complete:1,nodes:[]},consent:{mode:'cmp'},consentLifecycle:{mode:'observe',stallAfterMs:30000}});
  }else{
    const current=await f.json('/container-layout');await f.json('/container-layout','PUT',{expectedRevision:current.revision,settings:{containerRecovery:{enabled:true},layoutPolicies:{}}});
  }
  const before=f.state(),review=await f.json('/builtin-site-settings');assert.match(review.validationIssue,/3\.39\.0/);assert.doesNotMatch(review.validationIssue,/3\.38\./);
  const packageReview=await f.json('/builtin-releases');assert.match(packageReview.error,/3\.39\.0/);assert.doesNotMatch(packageReview.error,/3\.38\./);
  const candidate=await f.json('/builtin-site-settings','POST',{action:'bundle',revision:review.revision,acknowledge:true},422);assert.match(candidate.error,/3\.39\.0/);assert.doesNotMatch(candidate.error,/3\.38\./);
  const saved=await f.json('/builtin-releases','POST',{action:'generate',revision:review.revision,notes:'Incompatible setting'},422);assert.match(saved.error,/3\.39\.0/);assert.doesNotMatch(saved.error,/3\.38\./);
  const legacy=await siteRuntimeResponse(new Request(origin+base+'/builtin-site-settings'),f.env,site,TEST_EMAIL,{testOnly:true}),legacyIssue=(await legacy.json()).validationIssue;
  if(setting==='consent')assert.match(legacyIssue,/3\.38\./);
  else assert.equal(legacyIssue,'Saved container layout settings require script 3.37.4. Select it explicitly before generating; existing packages stay unchanged.');
  assert.equal(f.state(),before);
});

for(const version of internal)for(const action of ['setup','version'])test(`MAIN ${action} rejects directly submitted internal ${version} pin without configuration or audit writes`,async()=>{
  const f=await fixture(),settings=await f.json('/builtin-site-settings'),before=f.state();
  const body={action,revision:settings.revision,runtime:pinRuntime(descriptor(version),{allowPreview:true}),allowPreview:true,...(action==='setup'?{enablePrebid:false}:{})};
  const result=await f.json('/builtin-site-settings','POST',body,422);assert.equal(result.error,MAIN_RUNTIME_UNAVAILABLE);assert.equal(f.state(),before);
});

test('MAIN explicitly saves 3.39 and still validates its exact source pin',async()=>{
  const f=await fixture(),settings=await f.json('/builtin-site-settings'),pin=settings.runtimes.find(row=>row.version==='3.39.0').pin;
  const before=f.state();
  const forged={...pin,runtimeSha256:descriptor('3.38.0').codeSha256};
  const bad=await f.http('/builtin-site-settings','POST',{action:'setup',revision:settings.revision,runtime:forged,allowPreview:true,enablePrebid:false});
  assert.notEqual(bad.status,200);assert.equal(f.state(),before);
  await f.json('/builtin-site-settings','POST',{action:'setup',revision:settings.revision,runtime:pin,allowPreview:true,enablePrebid:false});
  assert.deepEqual((await f.json('/builtin-site-settings')).selected,pin);
  assert.deepEqual(f.readConfig().builtinRuntimeSelection.runtime,pin);assert.equal(f.log.puts.length,0);
});

for(const version of ['3.39.0','3.40.0','3.40.1'])test(`offered MAIN ${version} generates candidate and immutable saved packages without changing the active site`,async()=>{
  const f=await fixture();
  if(version!=='3.39.0'){
    const config=f.readConfig();config.runtimeControls??={};
    config.runtimeControls.revenueOptimization={schemaVersion:1,scopes:{__DEFAULT__:{refreshBatchWindowMs:250,advertiserIds:[987]}}};
    f.writeConfig(config);
  }
  const settings=await f.json('/builtin-site-settings'),pin=settings.runtimes.find(row=>row.version===version).pin;
  await f.json('/builtin-site-settings','POST',{action:'setup',revision:settings.revision,runtime:pin,allowPreview:true,enablePrebid:false});
  const current=await f.json('/builtin-site-settings'),before=f.readConfig();
  const candidate=await f.http('/builtin-site-settings','POST',{action:'bundle',revision:current.revision,acknowledge:true});assert.equal(candidate.status,200,await candidate.clone().text());
  const candidateFiles=unzipSync(new Uint8Array(await candidate.arrayBuffer())),candidateManifest=JSON.parse(new TextDecoder().decode(candidateFiles['manifest.json']));assert.deepEqual(candidateManifest.runtime,pin);
  const saved=await f.json('/builtin-releases','POST',{action:'generate',revision:current.revision,notes:'Public combined Preview'},201);
  const download=await f.http('/builtin-releases','POST',{action:'download',releaseId:saved.release.id});assert.equal(download.status,200);
  const files=unzipSync(new Uint8Array(await download.arrayBuffer())),manifest=JSON.parse(new TextDecoder().decode(files['manifest.json']));assert.deepEqual(manifest.runtime,pin);assert.equal(manifest.kind,'builtin-runtime-release');
  assert.equal(Object.hasOwn(files,'prebid.js'),false);assert.match(new TextDecoder().decode(files['README.txt']),/CMP stub first/);
  if(version!=='3.39.0')assert.deepEqual(JSON.parse(new TextDecoder().decode(files['config.json'])).revenueOptimization.scopes,before.runtimeControls.revenueOptimization.scopes);
  assert.deepEqual(f.readConfig(),before);assert.equal(f.sqlite.prepare('SELECT current_release_id FROM publishers WHERE id=?').get(site).current_release_id,null);
});

for(const version of internal)test(`already saved ${version} remains visible/readable but both new MAIN generation paths refuse without writes`,async()=>{
  const f=await fixture(),pin=pinRuntime(descriptor(version),{allowPreview:true});
  const config=f.readConfig();config.builtinRuntimeSelection={schemaVersion:1,runtime:pin,allowPreview:true};f.writeConfig(config);
  const before=f.state(),settings=await f.json('/builtin-site-settings');
  assert.deepEqual(settings.selected,pin);assert.equal(settings.validationIssue,MAIN_RUNTIME_UNAVAILABLE);
  const packages=await f.json('/builtin-releases');assert.equal(packages.ready,false);assert.equal(packages.error,MAIN_RUNTIME_UNAVAILABLE);assert.equal(packages.nextStep,'versions');assert.deepEqual(packages.runtime,pin);
  const candidate=await f.json('/builtin-site-settings','POST',{action:'bundle',revision:settings.revision,acknowledge:true},422);assert.equal(candidate.error,MAIN_RUNTIME_UNAVAILABLE);
  const saved=await f.json('/builtin-releases','POST',{action:'generate',revision:settings.revision,notes:'Must not create a new dependency package'},422);assert.equal(saved.error,MAIN_RUNTIME_UNAVAILABLE);
  assert.equal(f.state(),before);
});

test('shared TEST service keeps its own internal catalog and selection rather than inheriting MAIN policy',async()=>{
  const f=await fixture(),url=origin+base+'/builtin-site-settings';
  const before=f.state(),get=await siteRuntimeResponse(new Request(url),f.env,site,TEST_EMAIL,{testOnly:true});
  assert.equal(get.status,200);const state=await get.json();assert.deepEqual(state.runtimes.map(row=>row.version),runtimeCatalog.map(row=>row.version));assert.equal(f.state(),before);
  const pin=pinRuntime(descriptor('3.38.0'),{allowPreview:true});
  const response=await siteRuntimeResponse(new Request(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'setup',revision:state.revision,runtime:pin,allowPreview:true,enablePrebid:false})}),f.env,site,TEST_EMAIL,{testOnly:true});
  assert.equal(response.status,200,await response.clone().text());assert.deepEqual(f.readConfig().builtinRuntimeSelection.runtime,pin);
});
