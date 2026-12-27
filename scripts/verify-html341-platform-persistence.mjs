/** Registered service/config persistence witness. No browser, publisher traffic,
 * deployment, SDK execution, revenue or whole-version native claim is made. */
import '../worker/runtime-canonical/install-app.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {unzipSync} from 'fflate';
import {adminAuditStore} from '../tests/support/admin-audit-store.mjs';
import {descriptor,sourceComponents} from '../.generated/runtime-341-manifest.mjs';
import {runtime341Source} from './prepare-runtime341.mjs';
import {runtimeReleaseHistory} from '../worker/runtime/runtime-release-history.mjs';
import {runtimeCatalog,readPinnedSiteRuntime} from '../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {digest} from '../worker/runtime/preview-snapshot.mjs';
import {parsePrebidHeader} from '../worker/runtime/prebid-artifact-check.mjs';
import {readPreviewSnapshot} from '../worker/runtime/builtin-preview-service.mjs';
import {siteRuntimeResponse} from '../worker/site-runtime/service.mjs';
import {generatePackage,readPackage,packageDownload} from '../worker/site-runtime/releases.mjs';
import {activatePrebidBuild} from '../worker/prebid-builds.ts';
import {updatePrebidMode} from '../worker/prebid-mode.ts';
import {getPublisherCompatibility,updatePublisherCompatibility} from '../worker/publisher-compatibility.ts';
import {normalizePublisherCompatibility} from '../shared/publisher-compatibility/settings-v2.mjs';
import {normalizeContainerLayoutSettings} from '../shared/container-layout/settings-v2.mjs';
import {withAuthenticatedActor} from '../worker/http.ts';

const root=resolve(fileURLToPath(new URL('../',import.meta.url))),actor='persistence@qualification.invalid',site='audit-site';
const args=process.argv.slice(2);assert(args.length===0||(args.length===2&&args[0]==='--out'),'Use only --out <directory>.');
const out=resolve(root,args[1]??'.generated/html341-platform-persistence');
const encode=value=>new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value,null,2)+'\n');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const git=(...argv)=>execFileSync('git',argv,{cwd:root,encoding:'utf8'}).trim();
const snapshot=f=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),site,{includePrebid:true});
const config=s=>JSON.parse(s.config.config_json);
const requestedId=s=>config(s).builtinRuntimeSelection.requestedPrebidBuildId;
const canonical=value=>JSON.stringify(value,(_key,row)=>row&&typeof row==='object'&&!Array.isArray(row)?Object.fromEntries(Object.keys(row).sort().map(key=>[key,row[key]])):row);
async function save(path,value){const target=resolve(out,path),bytes=value instanceof Uint8Array?value:encode(value);await mkdir(resolve(target,'..'),{recursive:true});await writeFile(target,bytes);return {path:target,sha256:sha(bytes)};}
function invariant(s){const copy=structuredClone(s),c=config(copy);delete c.enablePrebid;if(c.builtinRuntimeSelection)c.builtinRuntimeSelection.prebid=null;
 // One deliberate unrelated integration save changes this field later.
 if(c.runtimeControls?.publisherCompatibility)delete c.runtimeControls.publisherCompatibility.fallbackToTags;
 copy.config.config_json=canonical(c);return copy;}
const active=f=>f.sqlite.prepare("SELECT id,status,published_at FROM releases WHERE publisher_id=? AND status IN ('production','staging') ORDER BY id").all(site);
async function stateEvidence(f,prefix){const s=await snapshot(f),rows={snapshot:s,config:config(s),publisher:f.sqlite.prepare('SELECT * FROM publishers WHERE id=?').get(site),
 configRow:f.sqlite.prepare('SELECT * FROM publisher_configs WHERE publisher_id=?').get(site),bidders:f.sqlite.prepare('SELECT * FROM bidders WHERE publisher_id=? ORDER BY bidder').all(site),
 overrides:f.sqlite.prepare('SELECT * FROM bidder_overrides WHERE publisher_id=? ORDER BY bidder,scope_type,scope_key').all(site),units:f.sqlite.prepare('SELECT * FROM ad_units WHERE publisher_id=? ORDER BY sort_order,code').all(site),
 maps:f.sqlite.prepare('SELECT * FROM size_maps WHERE publisher_id=? ORDER BY name').all(site),rules:f.sqlite.prepare('SELECT * FROM unit_rules WHERE publisher_id=? ORDER BY rule_key').all(site),
 builds:f.sqlite.prepare('SELECT * FROM prebid_builds WHERE publisher_id=? ORDER BY id').all(site),channels:active(f)};
 return {snapshot:s,refs:{snapshot:await save(prefix+'/snapshot.json',s),config:await save(prefix+'/config.json',rows.config),rows:await save(prefix+'/rows.json',rows)},invariant:await digest(invariant(s))};}
async function operation(f,label,path,method,body,run,steps,prefix){const before=await stateEvidence(f,prefix+'/'+label+'/before'),request=withAuthenticatedActor(new Request('https://persistence.qualification.invalid'+path,{method,...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})}),actor);
 const response=await run(request),raw=new Uint8Array(await response.arrayBuffer()),value=JSON.parse(new TextDecoder().decode(raw));assert.equal(response.status,200,JSON.stringify(value));
 const after=await stateEvidence(f,prefix+'/'+label+'/after');steps.push({operation:label,path,method,status:response.status,request:await save(prefix+'/'+label+'/request.json',body??{}),response:await save(prefix+'/'+label+'/response.json',raw),before:before.refs,after:after.refs,invariantBefore:before.invariant,invariantAfter:after.invariant});return {before,after,value};}
async function reopen(f,label,steps,prefix){return operation(f,label,'/api/publishers/'+site+'/builtin-site-settings','GET',null,request=>siteRuntimeResponse(request,f.env,site,actor),steps,prefix);}
async function originalPackage(f,label,artifacts,prefix,source){const saved=await snapshot(f),selected=await readPinnedSiteRuntime({siteId:site,snapshot:saved,catalog:runtimeCatalog},f.env.BUILDS),original=selected.snapshot;
 const revision=await digest(saved),result=await generatePackage(f.env,site,actor,{revision,notes:'Persistence witness '+label}),id=result.release.id;
 const response=await packageDownload(f.env,site,id),zipBytes=new Uint8Array(await response.arrayBuffer());assert.equal(response.status,200);
 const files=unzipSync(zipBytes),pkg=await readPackage(f.env,site,id),manifest=JSON.parse(new TextDecoder().decode(files['manifest.json'])),enabled=config(original).enablePrebid;
 assert.equal(Object.keys(files).length,enabled?13:11);assert.deepEqual(Object.keys(files).sort(),Object.keys(pkg.files).sort());
 for(const[name,bytes]of Object.entries(files)){assert.deepEqual(bytes,pkg.files[name],name);await save(prefix+'/'+label+'/files/'+name,bytes);}
 assert.equal(manifest.kind,'builtin-runtime-release');assert.equal(manifest.snapshotHash,await digest(original));assert.equal(manifest.configHash,sha(files['config.json']));assert.equal(manifest.mode.effectivePrebid,enabled);assert.equal(manifest.runtime.runtimeSha256,descriptor.codeSha256);
 if(enabled){assert.equal(sha(files['prebid.js']),source.sdk.sha256);assert.equal(manifest.prebidBuild.id,source.sdk.id);assert.equal(manifest.nativeBootstrap.sha256,source.sdk.sha256);}
 else{assert.equal(files['prebid.js'],undefined);assert.equal(files['deals-plan.json'],undefined);assert.equal(manifest.prebidBuild,null);assert.equal(manifest.nativeBootstrap,null);for(const name of ['ads.js','ads.min.js'])assert(!new TextDecoder().decode(files[name]).includes('__AD_SDK_LEASE_341'));}
 const snapshotRef=await save(prefix+'/'+label+'/original-snapshot.json',original),digestInput=encode(canonical(original));assert.equal(sha(digestInput),await digest(original));
 const digestRef=await save(prefix+'/'+label+'/snapshot-digest-input.json',digestInput),zipRef=await save(prefix+'/'+label+'/original.zip',zipBytes),generation=await save(prefix+'/'+label+'/generation.json',{request:{revision,notes:'Persistence witness '+label},response:result,downloadStatus:response.status,zip:zipRef});
 const artifact={key:prefix.replaceAll('/','-')+'-'+label,filesDir:resolve(out,prefix,label,'files'),sourceKind:manifest.kind,
 originalSnapshot:{...snapshotRef,expectedConfigHash:await digest(original),digestInputPath:digestRef.path,digestInputSha256:digestRef.sha256},
 sdkReference:enabled?{profile:'feature1134',sha256:source.sdk.sha256,modules:source.sdk.modules}:null,
 acquisition:{kind:'local-parity',zip:zipRef,provenance:generation},roles:{primaryLogicalId:'P1',peerLogicalId:'P2',stickyLogicalId:'Sticky'}};
 artifacts.push(artifact);return {releaseId:id,zip:zipRef,generation,artifactKey:artifact.key,enabled,members:Object.keys(files).sort(),manifest:await save(prefix+'/'+label+'/manifest.json',files['manifest.json'])};}
async function fixture(userSync){const f=adminAuditStore({config:{enablePrebid:false}}),sdkPath=resolve(root,'vendor/prebid/ad-viewability-11.34.0-1/prebid.js'),sdkBytes=new Uint8Array(await readFile(sdkPath)),sdkManifest=JSON.parse(await readFile(resolve(sdkPath,'../manifest.json'),'utf8')),header=parsePrebidHeader(new TextDecoder().decode(sdkBytes));
 assert.equal(sha(sdkBytes),sdkManifest.buildSha256);assert.equal(header.version,sdkManifest.prebidVersion);
 const sdk={id:'persistence-native',sha256:sha(sdkBytes),modules:header.modules,version:header.version,path:sdkPath};
 const key=`publishers/${site}/prebid-builds/${sdk.id}/prebid.js`;f.sqlite.prepare("UPDATE prebid_builds SET id=?,file_key=?,version=?,modules_json=? WHERE publisher_id=?").run(sdk.id,key,sdk.version,JSON.stringify(sdk.modules),site);f.objects.set(key,sdkBytes);f.metadata.set(key,{sha256:sdk.sha256,version:sdk.version});
 f.env.BUILDS.head=async name=>{const bytes=f.objects.get(name);return bytes?{size:bytes.length,customMetadata:f.metadata.get(name)}:null;};
 f.sqlite.prepare("UPDATE bidders SET params_json=?,account_json=? WHERE publisher_id=? AND bidder='pubmatic'").run(JSON.stringify({publisherId:'synthetic',adSlot:'saved-slot'}),JSON.stringify({baseAdapter:'pubmatic',displayName:'Saved SSP',schain:{mode:'inherit'}}),site);
 f.sqlite.prepare("INSERT INTO ad_units(id,publisher_id,code,type,size_map_key,sort_order) VALUES('persist-p2',?,'P2','BTF','display',2),('persist-sticky',?,'Sticky','ATF','display',3)").run(site,site);
 f.sqlite.prepare("INSERT INTO bidder_overrides(id,publisher_id,bidder,scope_type,scope_key,params_json,enabled) VALUES('persist-override',?,'pubmatic','adunit','P1',?,1)").run(site,JSON.stringify({publisherId:'synthetic',adSlot:'saved-override'}));
 f.sqlite.prepare("INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES('persist-default',?,'__DEFAULT__',?)").run(site,JSON.stringify({timeout:1500,cmpTimeout:8000,refresh:{enabled:true,minSeconds:30,minViewPct:50,minGapSeconds:30,maxRefreshes:20,accumulateViewTime:false}}));
 const units=(await snapshot(f)).units,c={enablePrebid:false,savedPublisherTargeting:{section:'news',articleTags:['local','culture'],tags:['fallback'],adsKeywords:{topic:['Serbia','travel']}},prebidBidCache:{enabled:true,maxBidAgeSeconds:45},
 runtimeControls:{sticky:{bottomAdUnitId:'Sticky',topAdUnitId:''},floors:{enabled:false,currency:'EUR',hardFloor:.04},currencyConversion:{enabled:false},output:{cleanComments:true},adPositions:{},
 consentLifecycle:{mode:'recover',stallAfterMs:30000},...normalizeContainerLayoutSettings({containerRecovery:{enabled:true},layoutPolicies:{P1:{centering:'publisher-css',recoverEmptyFixedParent:true}}},units),
 publisherCompatibility:normalizePublisherCompatibility({schemaVersion:1,enabled:true,keywordSource:'global-binding',duplicateDomIds:'visible-only',sendPosition:true,legacyRefreshBucket:true,articleTagsMode:'multiple',fallbackToTags:true,
 units:{P1:{domId:'Publisher_P1',gamCode:'Saved_Article',position:'article'},P2:{domId:'Publisher_P2',gamCode:'Saved_Peer',position:'peer'},Sticky:{domId:'Publisher_Sticky',gamCode:'Saved_Sticky',position:'sticky'}}},units),
 revenueOptimization:{schemaVersion:1,scopes:{__DEFAULT__:{refreshBatchWindowMs:250,advertiserIds:[12345]}}},bidViewability:{enabled:false,firePixels:false},dynamicFloors:{enabled:false,endpoint:'https://publisher.invalid/floors.json'},keywordGate:{enabled:false,key:'section',values:['news'],pauseRefresh:true}},
 builtinRuntimeSelection:{schemaVersion:1,runtime:pinRuntime(runtimeCatalog.find(row=>row.version==='3.40.1'),{allowPreview:true}),prebid:null}};
 if(userSync!==undefined)c.userSync=userSync;f.writeConfig(c);return {f,sdk};}

async function main(){assert.equal(git('rev-parse','--show-toplevel'),root);assert.equal(git('status','--porcelain','--untracked-files=normal'),'','Use a clean registered source worktree.');
 const sourceHead=git('rev-parse','HEAD'),fresh=await runtime341Source(root);assert.equal(fresh.codeSha256,descriptor.codeSha256);assert.deepEqual(fresh.components,sourceComponents);
 const release=runtimeReleaseHistory.find(row=>row.id===descriptor.id&&row.version===descriptor.version);assert.equal(release?.codeSha256,descriptor.codeSha256);assert.equal(runtimeCatalog.filter(row=>row.id===descriptor.id).length,1);
 await mkdir(out,{recursive:true});const source={runtimeId:descriptor.id,version:descriptor.version,runtimeSha256:descriptor.codeSha256,sourceHead,sourceRoot:root,
 descriptor:await save('source/descriptor.json',descriptor),release:await save('source/release.json',release),components:await save('source/components.json',sourceComponents)};
 const harnessPaths=['scripts/verify-html341-platform-persistence.mjs','tests/support/admin-audit-store.mjs','worker/site-runtime/service.mjs','worker/site-runtime/releases.mjs','worker/prebid-builds.ts','worker/prebid-mode.ts','worker/publisher-compatibility.ts','worker/test-workspace/runtime-catalog.mjs'];
 const harness={sourceRoot:root,sourceHead,files:Object.fromEntries(await Promise.all(harnessPaths.map(async path=>[path,sha(await readFile(resolve(root,path)))])))},cases=[],artifacts=[];
 globalThis.fetch=()=>{throw Error('No network operations in config persistence qualification.');};
 for(const userSync of [undefined,false]){const name=userSync===undefined?'absent-user-sync':'false-user-sync',prefix='cases/'+name,{f,sdk}=await fixture(userSync),steps=[],packages=[];
  try{const initial=await stateEvidence(f,prefix+'/initial'),channels=active(f),initialPackage=await generatePackage(f.env,site,actor,{revision:await digest(initial.snapshot),notes:'Historical package before 341'}),oldId=initialPackage.release.id;
   const oldZip=new Uint8Array(await(await packageDownload(f.env,site,oldId)).arrayBuffer()),oldRef=await save(prefix+'/historical-original.zip',oldZip);
   const setup=await operation(f,'setup-on','/api/publishers/'+site+'/builtin-site-settings','POST',{action:'setup',revision:await digest(await snapshot(f)),runtime:pinRuntime(descriptor,{allowPreview:true}),allowPreview:true,enablePrebid:true},request=>siteRuntimeResponse(request,f.env,site,actor),steps,prefix);
   assert.equal(config(setup.after.snapshot).builtinRuntimeSelection.prebid,null);assert.equal(requestedId(setup.after.snapshot),null,'Choosing a generator must not adopt ambient current SDK.');
   await operation(f,'explicit-sdk-selection','/api/publishers/'+site+'/prebid-builds/'+sdk.id+'/activate','POST',null,request=>activatePrebidBuild(request,f.env,site,sdk.id),steps,prefix);
   const on=(await reopen(f,'reopen-on',steps,prefix)).after;assert.equal(requestedId(on.snapshot),sdk.id);assert.equal(config(on.snapshot).builtinRuntimeSelection.prebid.sha256,sdk.sha256);const baseline=on.invariant;
   packages.push(await originalPackage(f,'on-original',artifacts,prefix,{sdk}));
   await operation(f,'off','/api/publishers/'+site+'/prebid-mode','PUT',{enabled:false},request=>updatePrebidMode(request,f.env,site),steps,prefix);
   const off=(await reopen(f,'reopen-off',steps,prefix)).after;assert.equal(off.invariant,baseline);assert.equal(config(off.snapshot).enablePrebid,false);assert.equal(config(off.snapshot).builtinRuntimeSelection.prebid,null);assert.equal(requestedId(off.snapshot),sdk.id);packages.push(await originalPackage(f,'off-original',artifacts,prefix,{sdk}));
   await operation(f,'on-again','/api/publishers/'+site+'/prebid-mode','PUT',{enabled:true},request=>updatePrebidMode(request,f.env,site),steps,prefix);
   const again=(await reopen(f,'reopen-on-again',steps,prefix)).after;assert.equal(again.invariant,baseline);assert.equal(requestedId(again.snapshot),sdk.id);assert.equal(config(again.snapshot).builtinRuntimeSelection.prebid.sha256,sdk.sha256);packages.push(await originalPackage(f,'on-again-original',artifacts,prefix,{sdk}));
   const integration=await(await getPublisherCompatibility(f.env,site)).json();await operation(f,'unrelated-integration-save','/api/publishers/'+site+'/publisher-compatibility','PUT',{expectedRevision:integration.revision,settings:{...integration.settings,fallbackToTags:false}},request=>updatePublisherCompatibility(request,f.env,site),steps,prefix);
   const final=(await reopen(f,'reopen-after-unrelated-save',steps,prefix)).after;assert.equal(final.invariant,baseline);assert.equal(config(final.snapshot).runtimeControls.publisherCompatibility.fallbackToTags,false);assert.equal(requestedId(final.snapshot),sdk.id);assert.equal(config(final.snapshot).builtinRuntimeSelection.prebid.sha256,sdk.sha256);packages.push(await originalPackage(f,'after-unrelated-original',artifacts,prefix,{sdk}));
   for(const step of steps){const saved=JSON.parse(await readFile(step.after.config.path,'utf8'));assert.equal(Object.hasOwn(saved,'userSync'),userSync!==undefined);if(userSync!==undefined)assert.equal(saved.userSync,userSync);}
   assert.deepEqual(active(f),channels);assert.equal(sha(new Uint8Array(await(await packageDownload(f.env,site,oldId)).arrayBuffer())),oldRef.sha256);assert.equal(sha(f.objects.get(`publishers/${site}/prebid-builds/${sdk.id}/prebid.js`)),sdk.sha256);
   cases.push({name,requestedUserSync:userSync===undefined?'absent':false,initial:initial.refs,baselineInvariant:baseline,finalInvariant:final.invariant,operations:steps,packages,historicalPackage:{releaseId:oldId,originalZip:oldRef,unchanged:true},sdk:{...sdk,evidence:await save(prefix+'/sdk-reference.json',sdk)},channelsBefore:channels,channelsAfter:active(f),status:'PASS'});
  }finally{f.close();}
 }
 const receipt={schemaVersion:1,kind:'runtime341-platform-persistence',status:'PASS',completed:true,scope:'registered-service-config-persistence',source,harness,cases,artifacts,
 limits:['Actual registered service/D1/R2/package persistence only. No native SDK execution, UI acceptance, hosted TEST or whole-version claim.','All data and partner parameters are synthetic; original generated MAIN ZIP members are retained byte for byte.']};
 await save('receipt.json',receipt);console.log(JSON.stringify({status:'PASS',scope:receipt.scope,cases:cases.length,artifacts:artifacts.length,source:source.runtimeSha256,receipt:resolve(out,'receipt.json')}));}
main().catch(async error=>{await mkdir(out,{recursive:true});await save('failure.json',{schemaVersion:1,kind:'runtime341-platform-persistence',status:'FAIL',completed:false,message:error.message,stack:error.stack});console.error(error);process.exitCode=1;});
