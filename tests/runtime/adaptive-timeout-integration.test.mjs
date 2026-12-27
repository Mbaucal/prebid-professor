import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {unzipSync} from 'fflate';
import {parse} from 'acorn';
import {mainAbFixture} from '../support/ab-tests-main-fixture.mjs';
import {workspaceStore,ORIGIN,TEST_EMAIL,TEST_PASSWORD} from '../support/test-workspace-store.mjs';
import testWorker from '../../worker/test-workspace/index.mjs';
import {runtimeCatalog,previewInput,buildArtifactCandidate} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {runtime326Source} from '../../scripts/prepare-runtime326.mjs';
import {DEFAULT_ADAPTIVE_TIMEOUT,normalizeAdaptiveTimeout} from '../../shared/auction-timeout/settings.mjs';
import {ADAPTIVE_TIMEOUT_FIELDS,adaptiveTimeoutValidationMessage} from '../../shared/admin/adaptive-timeout.mjs';
import {configurationErrorMessage,knownConfigurationError} from '../../worker/runtime/configuration-error.mjs';
import {abTestIdentity,checkAbCompatibility,composeAbBundle} from '../../worker/experiments/ab-bundle.mjs';
import {packageDownload,readPackage} from '../../worker/site-runtime/releases.mjs';
import {settingsForScript} from '../../worker/site-runtime/prebid-cache-settings.mjs';
import {runtime324Site} from './runtime324-site.mjs';
import {prebidRequirements,inspectPrebidArtifact,sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
const descriptor=runtimeCatalog.find(row=>row.version==='3.26.0'),stamp='20261120_120000',text=bytes=>new TextDecoder().decode(bytes),json=bytes=>JSON.parse(text(bytes));
test('historical named-script generators refuse an enabled unsupported adaptive policy',()=>{
 const config={enablePrebid:true,adaptiveAuctionTimeout:{enabled:true},builtinRuntimeSelection:{runtime:pinRuntime(descriptor,{allowPreview:true})}},before=structuredClone(config);
 assert.throws(()=>settingsForScript(config,30),error=>error.status===409&&error.message==='Named scripts use the reviewed Tanjug baseline and cannot apply adaptive auction timeout. Turn off adaptive timeout in Config → Delivery → Refresh to create a named script, or use Generate with script 3.26.0.');
 assert.deepEqual(config,before,'The refusal must preserve the policy and selected runtime');
 assert.doesNotThrow(()=>settingsForScript({enablePrebid:true,adaptiveAuctionTimeout:{enabled:false}},30));
});

test('admin validation maps only exact known frozen diagnostics to visible labels and whole-number units',()=>{
 for(const[key,label,min,max]of ADAPTIVE_TIMEOUT_FIELDS){
  for(const value of [min-1,max+1,min+0.5]){
   let raw;try{normalizeAdaptiveTimeout({[key]:value});}catch(error){raw=error;}
   const expected=`${label} must be a whole number between ${min} and ${max} ms.`;
   assert(raw);assert.equal(adaptiveTimeoutValidationMessage(raw),expected);
   assert.equal(configurationErrorMessage(raw),expected);assert(knownConfigurationError(raw));
   assert.equal(configurationErrorMessage(Error(expected)),expected,'Mapped service errors remain allowlisted');
  }
 }
 assert.equal(configurationErrorMessage(Error('Adaptive auction timeout minimum must not exceed maximum.')),'Minimum local timeout must not exceed Maximum local timeout.');
 assert.equal(configurationErrorMessage(Error('Adaptive auction timeout enabled must be a boolean.')),'Enable adaptive auction timeout must be on or off.');
 const generic=configurationErrorMessage(Error('unknown'));
 for(const message of ['Adaptive auction timeout password must be an integer between 0 and 5000.','Adaptive auction timeout minMs must be an integer between 0 and 5000.','Minimum local timeout must be a whole number between 0 and 5000 ms.','Minimum local timeout must be a whole number between 100 and 10000 ms.\nDATABASE_SECRET','Adaptive auction timeout minMs must be an integer between 100 and 10000. SENSITIVE_STORAGE']){
  assert.equal(configurationErrorMessage(Error(message)),generic,message);
 }
 assert.deepEqual(normalizeAdaptiveTimeout(null),DEFAULT_ADAPTIVE_TIMEOUT,'Intentional null/default compatibility is unchanged');
});

test('3.26 Preview retains its earlier release history, source and full combined capabilities',async()=>{
 const old=JSON.parse(execFileSync('git',['show','f9cac007a1287ec1f108a8445a198f925d49ccbd:worker/runtime/runtime-releases.json'],{encoding:'utf8'}));
 const index=runtimeReleaseHistory.findIndex(row=>row.id===descriptor.id&&row.version===descriptor.version&&row.codeSha256===descriptor.codeSha256);
 assert(index>=0,'The exact frozen 3.26 source must remain registered');
 assert.deepEqual(runtimeReleaseHistory.slice(index+1),old);assert.equal(descriptor.channel,'preview');assert.throws(()=>pinRuntime(descriptor),/explicit opt-in/);
 for(const capability of runtimeCatalog.find(row=>row.version==='3.25.1').capabilities)assert(descriptor.capabilities.includes(capability));
 assert(descriptor.capabilities.includes('adaptive-auction-timeout'));assert.equal((await runtime326Source(process.cwd())).codeSha256,descriptor.codeSha256);
 const oldSource=await import('../../scripts/prepare-runtime3251.mjs');assert.equal((await oldSource.runtime3251Source(process.cwd())).codeSha256,'e92b88fcb1ea6e48b1e7f4c92a6b78543e3682f6348833cfdefa072c593527c7');
});

for(const cache of [false,true])test(`complete combined artifact retains contracts, aliases, rules, maps and syntax (cache ${cache})`,async()=>{
 const snapshot=runtime324Site({cache}),config=json(new TextEncoder().encode(snapshot.config.config_json));config.adaptiveAuctionTimeout={enabled:true};snapshot.config.config_json=JSON.stringify(config);
 const before=structuredClone(snapshot),input=previewInput(snapshot,descriptor,stamp),requirements=prebidRequirements(input,config);
 const bytes=new TextEncoder().encode(`/* prebid.js v11.34.0\nModules: ${requirements.modules.join(', ')} */\nvoid 0;`).buffer;
 const build={id:'timeout-fixture',publisher_id:snapshot.site.id,status:'current',version:'11.34.0',file_key:`publishers/${snapshot.site.id}/prebid-builds/timeout-fixture/prebid.js`,modules_json:JSON.stringify(requirements.modules)};
 const object={size:bytes.byteLength,customMetadata:{sha256:await sha256(bytes),version:'11.34.0'},arrayBuffer:async()=>bytes};
 const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{get:async()=>object});assert.equal(report.status,'checked');
 const result=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:stamp,prebid:{bytes,report}});
 assert.deepEqual(snapshot,before);assert(result.files&&result.manifest,'Catalog dispatch must call the artifact builder');
 const output=json(result.files['config.json']);assert.equal(output.runtime.runtimeVersion,'3.26.0');assert.equal(output.bidderRules.enabled,true);assert(output.bidderAccounts.some(x=>x.bidder==='pm_ag'));assert.equal(output.contextualSignals.enabled,true);
 assert.deepEqual(output.adaptiveAuctionTimeout,normalizeAdaptiveTimeout({enabled:true}));assert.equal(!!output.bidCache,cache);
 assert(result.files['deals-plan.json']&&result.files['gam-reporting.json']);assert(!result.files['adaptive-timeout.json'],'Keep the established complete package inventory');
 assert(text(result.files['README.txt']).includes('publisher RTD'));assert(json(result.files['gam-reporting.json']).keys.aq_bid_origin);
 for(const file of ['ads.js','ads.min.js'])parse(text(result.files[file]),{ecmaVersion:2015});
 for(const [name,metadata]of Object.entries(result.manifest.files))assert.equal(await sha256(result.files[name]),metadata.sha256);
});

test('authenticated MAIN selection, revision-safe save and complete Generate/read/download preserve old ZIPs and other sites',async()=>{
 const h=await mainAbFixture();try{
  const endpoint='/api/publishers/alpha-site/builtin-site-settings',packages='/api/publishers/alpha-site/builtin-releases';
  const zipFor=async id=>new Uint8Array(await(await packageDownload(h.f.env,'alpha-site',id)).arrayBuffer());
  const oldId=h.versions['alpha-site'][0],oldZip=await zipFor(oldId);
  const beta=h.f.sqlite.prepare("SELECT config_json FROM publisher_configs WHERE publisher_id='beta-site'").get().config_json;
  let state=await h.json(endpoint);assert.equal(state.adaptiveTimeout.policy.enabled,false);assert.equal(state.adaptiveTimeout.supported,false);
  const before=h.persistent();await h.json(endpoint,{method:'POST',body:{action:'auction-timeout',revision:state.revision,policy:{enabled:true}}},422);assert.equal(h.persistent(),before);
  const selected=state.runtimes.find(x=>x.version==='3.26.0');await h.json(endpoint,{method:'POST',body:{action:'version',revision:state.revision,runtime:selected.pin,allowPreview:true}});
  state=await h.json(endpoint);assert.equal(state.adaptiveTimeout.supported,true);assert.equal(state.adaptiveTimeout.policy.enabled,false);
  const staleRevision=state.revision;await h.json(endpoint,{method:'POST',body:{action:'auction-timeout',revision:state.revision,policy:{enabled:true,minMs:900,maxMs:3600}}});
  state=await h.json(endpoint);assert.equal(state.adaptiveTimeout.policy.enabled,true);assert.equal(state.adaptiveTimeout.policy.minMs,900);
  const saved=h.persistent();await h.json(endpoint,{method:'POST',body:{action:'auction-timeout',revision:staleRevision,policy:{enabled:false}}},409);assert.equal(h.persistent(),saved);
  await h.json(endpoint,{method:'POST',body:{action:'version',revision:state.revision,runtime:state.runtimes.find(x=>x.version==='3.25.1').pin,allowPreview:true}},422);assert.equal(h.persistent(),saved);
  const listing=await h.json(packages),generated=await h.json(packages,{method:'POST',body:{action:'generate',revision:listing.revision,notes:'Adaptive timeout synthetic test'}},201);
  const inventory=await h.json(`${packages}/${generated.release.id}/index`);assert.equal(inventory.descriptor.releaseId,generated.release.id);
  const servedConfig=await h.json(`${packages}/${generated.release.id}/files/config.json`);assert.equal(servedConfig.adaptiveAuctionTimeout.maxMs,3600);
  const zip=unzipSync(await zipFor(generated.release.id));
  assert.equal(json(zip['manifest.json']).completeRelease,true);assert.equal(json(zip['manifest.json']).runtime.runtimeVersion,'3.26.0');assert.equal(json(zip['config.json']).adaptiveAuctionTimeout.maxMs,3600);assert(zip['deals-plan.json']);
  assert.deepEqual(await zipFor(oldId),oldZip);assert.equal(h.f.sqlite.prepare("SELECT config_json FROM publisher_configs WHERE publisher_id='beta-site'").get().config_json,beta);
  assert.equal((await h.request(endpoint,{method:'POST',auth:false,body:{}})).status,401);
  assert.equal((await h.request(endpoint,{method:'POST',origin:'https://foreign.invalid',body:{}})).status,403);
 }finally{h.close();}
});

test('MAIN API 422, saved-setting diagnosis and Generate share labels without changing settings or packages',async()=>{
 const h=await mainAbFixture();try{
  const endpoint='/api/publishers/alpha-site/builtin-site-settings',packages='/api/publishers/alpha-site/builtin-releases';
  let state=await h.json(endpoint);await h.json(endpoint,{method:'POST',body:{action:'version',revision:state.revision,runtime:state.runtimes.find(row=>row.version==='3.26.0').pin,allowPreview:true}});
  state=await h.json(endpoint);
  const before=h.persistent(),puts=h.r2.log.puts.length;
  for(const[key,label,min,max]of ADAPTIVE_TIMEOUT_FIELDS){
   const result=await h.json(endpoint,{method:'POST',body:{action:'auction-timeout',revision:state.revision,policy:{enabled:true,[key]:min+0.5}}},422);
   assert.equal(result.error,`${label} must be a whole number between ${min} and ${max} ms.`);
   assert.equal(h.persistent(),before);assert.equal(h.r2.log.puts.length,puts);
  }
  // An older/imported invalid saved config must get the same diagnostic on read and Generate.
  const row=h.f.sqlite.prepare("SELECT config_json FROM publisher_configs WHERE publisher_id='alpha-site'").get();
  const config=JSON.parse(row.config_json);config.adaptiveAuctionTimeout={enabled:true,slowConnectionAdjustmentMs:500.5};
  h.f.sqlite.prepare("UPDATE publisher_configs SET config_json=? WHERE publisher_id='alpha-site'").run(JSON.stringify(config));
  const invalid=h.persistent(),expected='Slow connection adjustment must be a whole number between 0 and 5000 ms.';
  state=await h.json(endpoint);assert.equal(state.adaptiveTimeout.validationIssue,expected);assert.equal(state.validationIssue,expected);
  const setup=await h.json(endpoint,{method:'POST',body:{action:'setup',revision:state.revision,runtime:state.selected,allowPreview:true,enablePrebid:false}},422);assert.equal(setup.error,expected);
  const listing=await h.json(packages);assert.equal(listing.error,expected);
  const generated=await h.json(packages,{method:'POST',body:{action:'generate',revision:listing.revision,notes:'Refused invalid config'}},422);
  assert.equal(generated.error,expected);assert.equal(h.persistent(),invalid);assert.equal(h.r2.log.puts.length,puts);
  await h.json(endpoint,{method:'POST',body:{action:'auction-timeout',revision:state.revision,policy:{enabled:true,minMs:1000,maxMs:3200}}});
  state=await h.json(endpoint);assert.equal(state.adaptiveTimeout.validationIssue,null);assert.equal(state.adaptiveTimeout.policy.maxMs,3200);assert.equal(state.selected.runtimeVersion,'3.26.0');
  for(const policy of [null,{}, {enabled:false,minMs:900}]){
   await h.json(endpoint,{method:'POST',body:{action:'auction-timeout',revision:state.revision,policy}});state=await h.json(endpoint);
   assert.deepEqual(state.adaptiveTimeout.policy,normalizeAdaptiveTimeout(policy));
  }
  await h.json(endpoint,{method:'POST',body:{action:'auction-timeout',revision:state.revision,policy:{enabled:true}}});
  h.f.sqlite.prepare("UPDATE publishers SET domain='tanjug.rs',gam_path='/22852026051/Tanjug.rs-Display/' WHERE id='alpha-site'").run();
  const library='/api/publishers/alpha-site/script-library',namedState=await h.json(library),namedBefore=h.persistent();
  const named=await h.json(library+'/scripts',{method:'POST',body:{revision:namedState.revision,name:'Refused named script',refreshSeconds:30}},409);
  assert.match(named.error,/Named scripts use the reviewed Tanjug baseline.*Turn off adaptive timeout.*or use Generate with script 3\.26\.0\./);
  assert.equal(h.persistent(),namedBefore);assert.equal(h.r2.log.puts.length,puts);
 }finally{h.close();}
});

test('A/B Check and new saved records show actual effective policies; historical retry preserves exact record and ZIP',async()=>{
 const h=await mainAbFixture();try{
  const settings='/api/publishers/alpha-site/builtin-site-settings',packages='/api/publishers/alpha-site/builtin-releases',experiments='/api/publishers/alpha-site/ab-tests';
  const old=await readPackage(h.f.env,'alpha-site',h.versions['alpha-site'][0]);
  const state=await h.json(settings);await h.json(settings,{method:'POST',body:{action:'version',revision:state.revision,runtime:state.runtimes.find(row=>row.version==='3.26.0').pin,allowPreview:true}});
  const versions={};
  for(const[name,policy]of Object.entries({off:{enabled:false},dormant:{enabled:false,minMs:2000,maxMs:2500},on:{enabled:true},custom:{enabled:true,minMs:2000,maxMs:2500}})){
   const current=await h.json(settings);await h.json(settings,{method:'POST',body:{action:'auction-timeout',revision:current.revision,policy}});
   const listing=await h.json(packages),result=await h.json(packages,{method:'POST',body:{action:'generate',revision:listing.revision,notes:name}},201);
   versions[name]=await readPackage(h.f.env,'alpha-site',result.release.id);
  }
  const params=(a,b)=>({site:'alpha-site',a,b,name:'Effective policy comparison',testId:'adaptive_review',trafficBPercent:50});
  const policyOf=result=>result.checks.find(row=>row.check==='adaptiveAuctionTimeout');
  const diffOf=result=>result.configDiff.find(row=>row.field==='adaptiveAuctionTimeout');
  const before=h.persistent(),puts=h.r2.log.puts.length;
  for(const[a,b]of [[old,versions.off],[versions.off,versions.dormant]]){
   const checked=await checkAbCompatibility(params(a,b));assert.equal(checked.compatible,true);
   assert.deepEqual(policyOf(checked),{check:'adaptiveAuctionTimeout',result:'same',a:{enabled:false},b:{enabled:false}});
   assert.equal(diffOf(checked),undefined,'Capabilities or dormant values must not pretend the policy differs');
   assert.equal(checked.configDiff.find(row=>row.field==='otherSettings'&&JSON.stringify(row).includes('adaptiveAuctionTimeout')),undefined);
  }
  for(const[a,b,expectedA,expectedB]of [[old,versions.on,{enabled:false},normalizeAdaptiveTimeout({enabled:true})],[versions.off,versions.custom,{enabled:false},normalizeAdaptiveTimeout({enabled:true,minMs:2000,maxMs:2500})],[versions.on,versions.custom,normalizeAdaptiveTimeout({enabled:true}),normalizeAdaptiveTimeout({enabled:true,minMs:2000,maxMs:2500})]]){
   const checked=await checkAbCompatibility(params(a,b));assert.equal(checked.compatible,true);
   assert.deepEqual(policyOf(checked),{check:'adaptiveAuctionTimeout',result:'differs',a:expectedA,b:expectedB});
   assert.deepEqual(diffOf(checked),{field:'adaptiveAuctionTimeout',a:expectedA,b:expectedB});
   const composed=await composeAbBundle(params(a,b));assert.deepEqual(composed.record.compatibility.checks,checked.checks);assert.deepEqual(composed.record.configDiff,checked.configDiff);
   const prior=structuredClone(composed.record);prior.compatibility.checks=prior.compatibility.checks.filter(row=>row.check!=='adaptiveAuctionTimeout');prior.configDiff=prior.configDiff.filter(row=>row.field!=='adaptiveAuctionTimeout');
   assert.equal(abTestIdentity(prior),abTestIdentity(composed.record),'Derived readout must not affect an A/B identity or its loader');
  }
  assert.equal(h.persistent(),before);assert.equal(h.r2.log.puts.length,puts,'Check and compose do not write');
  const body={a:old.release.id,b:versions.custom.release.id,name:'Effective policy comparison',testId:'adaptive_review',trafficBPercent:50};
  const created=await h.json(experiments,{method:'POST',body},201);assert.deepEqual(policyOf({checks:created.record.compatibility.checks}).b,normalizeAdaptiveTimeout({enabled:true,minMs:2000,maxMs:2500}));
  // Model a verified earlier record which did not include this derived adaptive readout.
  const recordKey=[...h.r2.objects.keys()].find(key=>key.endsWith(`/records/${created.record.id}.json`));assert(recordKey);
  const stored=h.r2.objects.get(recordKey),priorRecord=structuredClone(created.record);
  priorRecord.compatibility.checks=priorRecord.compatibility.checks.filter(row=>row.check!=='adaptiveAuctionTimeout');priorRecord.configDiff=priorRecord.configDiff.filter(row=>row.field!=='adaptiveAuctionTimeout');
  stored.bytes=new TextEncoder().encode(JSON.stringify(priorRecord,null,2)+'\n');stored.customMetadata.sha256=await sha256(stored.bytes);
  const priorBytes=stored.bytes.slice(),priorSha=stored.customMetadata.sha256,archive=await(await h.request(`${experiments}/${created.record.id}/download`)).arrayBuffer(),writes=h.r2.log.puts.length;
  const retry=await h.json(experiments,{method:'POST',body});assert.equal(retry.created,false);assert.equal(retry.record.id,created.record.id);assert.equal(retry.recordSha256,priorSha);assert.deepEqual(retry.record,priorRecord);
  assert.deepEqual(h.r2.objects.get(recordKey).bytes,priorBytes);assert.deepEqual(await(await h.request(`${experiments}/${created.record.id}/download`)).arrayBuffer(),archive);assert.equal(h.r2.log.puts.length,writes);
  const checked=await h.json(experiments+'/check',{method:'POST',body});assert.equal(policyOf(checked).b.minMs,2000,'A new Check can show richer metadata without rewriting old records');
 }finally{h.close();}
});

test('isolated TEST authenticated editor selects, saves and generates 3.26 without changing earlier saved release bytes',async()=>{
 const f=workspaceStore();try{
  const login=await testWorker.fetch(new Request(ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);const cookie=login.headers.get('set-cookie').split(';')[0];
  const request=(path,body,origin=ORIGIN)=>testWorker.fetch(new Request(ORIGIN+path,{method:body?'POST':'GET',headers:{cookie,origin,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),f.env);
  const api=async(path,body,expected=200)=>{const r=await request(path,body),value=await r.json();assert.equal(r.status,expected,JSON.stringify(value));return value;};
  await api('/test-api/setup',{confirm:'prepare-empty-test-database'});
  const old=await api('/test-api/generate',{acknowledge:true});await api('/test-api/save',{receipt:old.receipt,acknowledge:true,note:'Original TEST package'});
  const objects=Object.fromEntries([...f.objects].map(([key,bytes])=>[key,bytes.slice()]));
  let state=await api('/test-api/site-runtime');const runtime=state.runtimes.find(x=>x.version==='3.26.0');
  await api('/test-api/site-runtime',{action:'version',revision:state.revision,runtime:runtime.pin,allowPreview:true});state=await api('/test-api/site-runtime');
  for(const[key,label,min,max]of ADAPTIVE_TIMEOUT_FIELDS){
   const refused=await api('/test-api/site-runtime',{action:'auction-timeout',revision:state.revision,policy:{enabled:true,[key]:min+0.5}},422);
   assert.equal(refused.error,`${label} must be a whole number between ${min} and ${max} ms.`);
   assert.equal((await api('/test-api/site-runtime')).revision,state.revision);
  }
  await api('/test-api/site-runtime',{action:'auction-timeout',revision:state.revision,policy:{enabled:true}});
  const generated=await api('/test-api/generate',{acknowledge:true});assert.equal(generated.descriptor.runtime.runtimeVersion,'3.26.0');assert(generated.adsJs.includes('__AD_AUCTION_TIMEOUT'));
  await api('/test-api/save',{receipt:generated.receipt,acknowledge:true,note:'Adaptive TEST package'});
  for(const [key,bytes]of Object.entries(objects))assert.deepEqual(f.objects.get(key),bytes,key);
  assert.equal((await request('/test-api/site-runtime',{action:'auction-timeout',revision:state.revision,policy:{enabled:false}},'https://foreign.invalid')).status,403);
 }finally{f.close();}
});
