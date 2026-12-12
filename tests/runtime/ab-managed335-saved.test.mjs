/** Real registered335 compiler output saved/read through the immutable draft store.
 * All SDK bytes are checked locally; no publisher, network or ad request is used. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {unzipSync} from 'fflate';
import {descriptor as descriptor335} from '../../.generated/runtime-335-manifest.mjs';
import {descriptor as descriptor333} from '../../.generated/runtime-333-manifest.mjs';
import {buildArtifactCandidate as build335} from '../../worker/runtime-335/artifact-candidate.mjs';
import {buildArtifactCandidate as build333} from '../../worker/runtime-333/artifact-candidate.mjs';
import {previewInput as input335} from '../../worker/runtime-335/snapshot.mjs';
import {prebidRequirements} from '../../worker/runtime-335/prebid-requirements.mjs';
import {inspectPrebidArtifact} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {runtime335Source} from '../../scripts/prepare-runtime335.mjs';
import {expectedIntegrationKitFiles} from '../../shared/integration-kit/profiles.mjs';
import {describeCandidate,saveDraftRelease,readDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
import {readPackage,generatePackage} from '../../worker/site-runtime/releases.mjs';
import {siteRuntimeSettings,changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {composeAbBundle,checkAbCompatibility,abTestIdentity,abGamIdentity} from '../../worker/experiments/ab-bundle.mjs';
import {createAbTest,readAbZip,readAbRecordBytes} from '../../worker/experiments/ab-store.mjs';
import {isolatedStore} from '../support/isolated-draft-store.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {workspaceStore} from '../support/test-workspace-store.mjs';
import {applyBidderAccountSchema} from '../support/bidder-account-schema.mjs';

const SITE='test-site',STAMP='20261211_000000',ACTOR={email:'qa@example.invalid'},encode=new TextEncoder(),decode=new TextDecoder(),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const store=isolatedStore(),env={DB:store.db,BUILDS:store.bucket};
test.after(()=>store.close());
function snapshot({prebid=false,cache=false,format='both',ids=['P1','P2']}={}){
 const config={enablePrebid:prebid,userSync:{syncEnabled:false,syncsPerBidder:0,syncDelay:0,auctionDelay:0,userIds:[]},runtimeControls:{integrationKitFormat:format,sticky:{bottomAdUnitId:'',topAdUnitId:''},floors:{enabled:false},currencyConversion:{enabled:false},keywordGate:{enabled:false,key:'',values:[],pauseRefresh:true}}};
 if(prebid){config.prebidBidCache={enabled:cache,maxBidAgeSeconds:60};config.runtimeControls.schain={enabled:true,nodes:[{asi:'seller.example.invalid',sid:'fixture-seller',hp:1}]};}
 return{site:{id:SITE,name:'Saved managed A/B fixture',domain:'example.invalid',gam_path:'/12345/test-site/'},config:{config_json:JSON.stringify(config)},units:ids.map(code=>({code,type:'ATF',enabled:1,size_map_key:'display',media_type:'banner'})),maps:[{name:'display',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]},{viewport:[1000,0],sizes:[[728,90]]}])}],rules:[],bidders:prebid?[{bidder:'pubmatic',enabled:1,params_json:'{"publisherId":"preview-publisher","adSlot":"preview-only"}'}]:[],overrides:[]};
}
async function compiler(version){
 if(version==='3.35.0')return{descriptor:descriptor335,build:build335,input:input335,requirements:prebidRequirements,source:runtime335Source};
 const key=({'3.35.1':'3351','3.35.2':'3352','3.35.3':'3353','3.35.4':'3354','3.36.0':'336','3.36.1':'3361'})[version];assert.ok(key,'Only explicit registered full profiles belong to this matrix');
 const modules=await Promise.all([import('../../.generated/runtime-'+key+'-manifest.mjs'),import('../../worker/runtime-'+key+'/artifact-candidate.mjs'),import('../../worker/runtime-'+key+'/snapshot.mjs'),import('../../worker/runtime-'+key+'/prebid-requirements.mjs'),import('../../scripts/prepare-runtime'+key+'.mjs')]);
 return{descriptor:modules[0].descriptor,build:modules[1].buildArtifactCandidate,input:modules[2].previewInput,requirements:modules[3].prebidRequirements,source:modules[4]['runtime'+key+'Source']};
}
async function checkedPrebid(saved,profile){
 const folder=new URL('../../vendor/prebid/observer-lifecycle-11.34.0-tessera-1/',import.meta.url),body=await readFile(new URL('prebid.js',folder)),config=JSON.parse(await readFile(new URL('prebid-config.json',folder),'utf8')),bytes=body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength),requirements=profile.requirements(profile.input(saved,profile.descriptor,STAMP,{enabled:false}),JSON.parse(saved.config.config_json),config.version);
 const build={id:'preview-vendor',publisher_id:SITE,status:'current',version:config.version,file_key:`publishers/${SITE}/prebid-builds/preview-vendor/prebid.js`,modules_json:JSON.stringify(config.modules)},bucket={get:async()=>({size:bytes.byteLength,customMetadata:{sha256:hash(body),version:config.version},arrayBuffer:async()=>bytes})};
 const report=await inspectPrebidArtifact({siteId:SITE,builds:[build],requirements},bucket);assert.equal(report.status,'checked',JSON.stringify(report));return{bytes,report};
}
async function saved(candidate,note){const{draft}=await saveDraftRelease(store.store,{siteId:SITE,candidate,actor:ACTOR.email,note});return readPackage(env,SITE,draft.id,{testOnly:true});}
async function legacy(){const candidate=await build333({snapshot:snapshot(),takeOver:{enabled:false},pin:pinRuntime(descriptor333,{allowPreview:true}),buildTimestamp:STAMP,prebid:null});return saved(candidate,'Legacy GAM control');}
async function generated(options={},note='Saved335 control',version='3.35.0'){
 const profile=await compiler(version),registered=runtimeReleaseHistory.find(row=>row.id==='ad-runtime-'+version&&row.version===version);assert.ok(registered,'This suite requires final registered'+version+', never an unregistered descriptor shortcut');assert.equal(registered.codeSha256,profile.descriptor.codeSha256);assert.equal((await profile.source(process.cwd())).codeSha256,profile.descriptor.codeSha256);
 const input=snapshot(options),before=JSON.stringify(input),candidate=await profile.build({snapshot:input,takeOver:{enabled:false},pin:pinRuntime(profile.descriptor,{allowPreview:true}),buildTimestamp:STAMP,prebid:options.prebid?await checkedPrebid(input,profile):null});assert.equal(JSON.stringify(input),before);return saved(candidate,note);
}
const fixtures=new Map();
function packages(version='3.35.0'){
 if(!fixtures.has(version)){const make=(options,note)=>generated(options,note,version);fixtures.set(version,(async()=>({gam:await make({},'Managed GAM'),off:await make({prebid:true,cache:false},'Cache off'),on:await make({prebid:true,cache:true},'Cache on'),html:await make({format:'html'},'HTML only'),react:await make({format:'react'},'React only'),htmlOff:await make({format:'html',prebid:true,cache:false},'HTML cache off'),htmlOn:await make({format:'html',prebid:true,cache:true},'HTML cache on'),reactOff:await make({format:'react',prebid:true,cache:false},'React cache off'),reactOn:await make({format:'react',prebid:true,cache:true},'React cache on'),positions:await make({ids:['P1','P3']},'Different positions')}))());}
 return fixtures.get(version);
}
const input=(a,b,over={})=>({site:SITE,a,b,trafficBPercent:50,testId:'managed335_cache',name:'Saved335 cache comparison',...over});
async function changed(pkg,path,value){const files={...pkg.files,[path]:value},manifest=JSON.parse(decode.decode(files['manifest.json']));manifest.files[path]={...manifest.files[path],byteSize:value.byteLength,sha256:hash(value)};files['manifest.json']=encode.encode(JSON.stringify(manifest,null,2)+'\n');return saved({files},'Modified saved '+path);}

test('historical neutral333 A/A keeps its pre335 exact identity and ZIP bytes',async()=>{
 const pkg=await legacy();assert.equal(pkg.release.id,'builtin-draft-bd7bdaca53e83128c73394ee233f3e7f694ee3d75cc7c65549dde96b1067cc95');
 const bundle=await composeAbBundle(input(pkg,pkg,{testId:'legacy335_guard',name:'Legacy archive guard'}));
 assert.equal(bundle.id,'abx-cf5ad0b83914bddf2852c51098f4da5a41bfd5ee31b492fc4aa80b4e57ff6638');assert.equal(bundle.zipSha256,'2c84163192acde2be3c4f9716b02096a1910191d76638243f2d801ccb0569888');assert.deepEqual(Object.keys(bundle.files).sort(),['_headers','ads.js',`r/${pkg.release.id}/ads.js`].sort());
});
for(const version of['3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.36.0','3.36.1']){
test('saved'+version+' GAM and Prebid cache pairs preserve exact arm, SDK and installation bytes',async()=>{
 const P=await packages(version);
 for(const[a,b]of[[P.gam,P.gam],[P.off,P.on],[P.html,P.html],[P.react,P.react],[P.htmlOff,P.htmlOn],[P.reactOff,P.reactOn]]){
  const beforeA=Object.fromEntries(Object.entries(a.files).map(([path,bytes])=>[path,hash(bytes)])),beforeB=Object.fromEntries(Object.entries(b.files).map(([path,bytes])=>[path,hash(bytes)])),result=await checkAbCompatibility(input(a,b));assert.equal(result.compatible,true,JSON.stringify(result));assert.ok(result.checks.some(row=>row.check==='integration'&&row.result==='same-managed-lifecycle'));
  const first=await composeAbBundle(input(a,b)),again=await composeAbBundle(input(a,b)),archive=unzipSync(first.zip),format=JSON.parse(decode.decode(a.files['config.json'])).integrationKitFormat;
  assert.equal(first.record.loader.version,'1.5.0');assert.deepEqual(abGamIdentity(first.record),{key:'VersionId',value:'managed335_cache',label:'Version ID'});assert.equal(first.record.pageCounting,undefined);assert.doesNotMatch(decode.decode(first.files['ads.js']),/collectionEndpoint|all-assigned-v1|received-page-count/);
  assert.equal(again.id,first.id);assert.deepEqual(again.zip,first.zip);assert.equal(first.id,'abx-'+hash(encode.encode(abTestIdentity(first.record))));
  for(const pkg of[a,b])assert.deepEqual(archive[`r/${pkg.release.id}/ads.js`],pkg.files['ads.min.js']);
  for(const path of[...expectedIntegrationKitFiles(format),'implementation.html','min-height.css','sticky.css'])assert.deepEqual(archive[path],a.files[path],path+' must remain exact saved installation bytes');
  if(a.files['prebid.js']){assert.deepEqual(archive['prebid.js'],a.files['prebid.js']);assert.equal(first.record.prebid.sha256,hash(a.files['prebid.js']));assert.equal(first.record.prebid.version,'11.34.0');const ca=JSON.parse(decode.decode(a.files['config.json'])),cb=JSON.parse(decode.decode(b.files['config.json']));assert.deepEqual(ca.core.bidders,cb.core.bidders);assert.equal(ca.core.bidders[0].params.publisherId,'preview-publisher');assert.deepEqual(ca.options.schain,{ver:'1.0',complete:1,nodes:[{asi:'seller.example.invalid',sid:'fixture-seller',hp:1}]});assert.deepEqual(ca.options.schain,cb.options.schain);assert.ok(first.record.configDiff.some(row=>row.field==='bidCache.enabled'));}
  else{assert.equal(archive['prebid.js'],undefined);assert.equal(first.record.prebid,null);}
  assert.equal(archive['ads.min.js'],undefined,'Only the root loader is installed; arm scripts have immutable nested paths');assert.match(decode.decode(archive['implementation.html']),/runtimeUrl: new URL\("\.\/ads\.js"/);assert.doesNotMatch(decode.decode(archive['implementation.html']),/ads\.min\.js/);
  assert.deepEqual(Object.fromEntries(Object.entries(a.files).map(([path,bytes])=>[path,hash(bytes)])),beforeA);assert.deepEqual(Object.fromEntries(Object.entries(b.files).map(([path,bytes])=>[path,hash(bytes)])),beforeB);
 }
});
test('saved'+version+' refuses mixed lifecycle, installation, SDK and explicit paid counting before storage writes',async()=>{
 const P=await packages(version),old=await legacy();
 for(const[a,b,code]of[[P.gam,old,'integration-protocol-differs'],[P.gam,P.html,'integration-layout-differs'],[P.gam,P.positions,'integration-layout-differs'],[P.gam,P.off,'integration-kit-differs']]){const result=await checkAbCompatibility(input(a,b));assert.equal(result.compatible,false);assert.equal(result.refusal.code,code);}
 for(const path of['integration/shared/ad-runtime-loader.js','implementation.html','min-height.css','sticky.css']){const altered=await changed(P.on,path,encode.encode(decode.decode(P.on.files[path])+'\n/* changed saved installation */\n'));assert.equal((await checkAbCompatibility(input(P.off,altered))).refusal.code,'integration-kit-differs','The shared installation must match for '+path);}
 await assert.rejects(()=>composeAbBundle(input(P.off,P.on,{loaderVersion:'1.2.0'})),error=>error.status===422&&error.code==='neutral-loader-required');
 for(const over of[{reportingKey:'TestId'},{pageCounting:null}]){const r2=memoryR2();await assert.rejects(()=>createAbTest(r2.bucket,{...input(P.off,P.on),actor:ACTOR,...over}),error=>error.status===422);assert.equal(r2.log.puts.length,0);}
});
test('stored'+version+' A/B downloads retain installation files and do not reconstruct from current helpers',async()=>{
 const P=await packages(version),r2=memoryR2(),args={...input(P.off,P.on),actor:ACTOR,now:new Date('2026-12-11T12:00:00Z')},first=await createAbTest(r2.bucket,args),original=await readAbZip(r2.bucket,SITE,first.record.id),puts=r2.log.puts.length;
 const expected=await composeAbBundle(input(P.off,P.on));assert.deepEqual(original.bytes,expected.zip);const read=await readAbRecordBytes(r2.bucket,SITE,first.record.id);assert.equal(hash(read.bytes),first.recordSha256);
 const repeat=await createAbTest(r2.bucket,args);assert.equal(repeat.created,false);assert.equal(repeat.record.id,first.record.id);assert.equal(r2.log.puts.length,puts);assert.deepEqual((await readAbZip(r2.bucket,SITE,first.record.id)).bytes,original.bytes);
 const entries=unzipSync(original.bytes);for(const path of expectedIntegrationKitFiles('both'))assert.deepEqual(entries[path],P.off.files[path]);assert.equal(hash(original.bytes),first.record.bundle.zipSha256);
 const descriptor=await describeCandidate(SITE,{files:P.off.files});assert.equal(descriptor.descriptor.releaseId,P.off.release.id);const draft=await readDraftRelease(store.store,{siteId:SITE,releaseId:P.off.release.id});assert.deepEqual(draft.files,P.off.files,'Saving an A/B test never rewrites the saved source package');
});
test('actual MAIN saved'+version+' release keeps its lifecycle installation in the A/B ZIP',async()=>{
 await packages(version);const f=workspaceStore();
 try{
  f.sqlite.exec((await readFile(new URL('../../migrations/0001_initial.sql',import.meta.url),'utf8')).split('INSERT OR IGNORE INTO publishers')[0]);applyBidderAccountSchema(f.sqlite);
  const original=snapshot();f.sqlite.prepare('INSERT INTO publishers(id,name,domain,gam_path) VALUES(?,?,?,?)').run(SITE,original.site.name,original.site.domain,original.site.gam_path);f.sqlite.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)').run('cfg335',SITE,original.config.config_json);
  for(const[index,unit]of original.units.entries())f.sqlite.prepare('INSERT INTO ad_units(id,publisher_id,code,type,size_map_key,sort_order) VALUES(?,?,?,?,?,?)').run('u335-'+index,SITE,unit.code,unit.type,unit.size_map_key,index);
  f.sqlite.prepare('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)').run('map335',SITE,'display',original.maps[0].map_json);
  const objects=new Map();f.env.BUILDS={async get(key){const row=objects.get(key);return row?{size:row.bytes.length,customMetadata:row.meta,arrayBuffer:async()=>row.bytes.slice().buffer}:null;},async put(key,bytes,options){if(objects.has(key))return null;objects.set(key,{bytes:new Uint8Array(bytes).slice(),meta:options.customMetadata});return{};}};
  const settings=await siteRuntimeSettings(f.env,SITE),selected=settings.runtimes.find(row=>row.pin.runtimeId==='ad-runtime-'+version);assert.ok(selected,'The final registered'+version+' must be available to the MAIN selector');
  await changeSiteRuntime(f.env,SITE,ACTOR.email,{action:'version',revision:settings.revision,runtime:selected.pin,allowPreview:true});const{release}=await generatePackage(f.env,SITE,ACTOR.email,{revision:(await siteRuntimeSettings(f.env,SITE)).revision,notes:'Saved335 on MAIN'}),pkg=await readPackage(f.env,SITE,release.id);
  assert.match(pkg.release.id,/^builtin-release-[a-f0-9]{64}$/);const bundle=await composeAbBundle(input(pkg,pkg,{testId:'main335_guard'}));assert.equal(bundle.record.arms.A.name,'Saved335 on MAIN');for(const path of[...expectedIntegrationKitFiles('both'),'implementation.html','min-height.css','sticky.css'])assert.deepEqual(bundle.files[path],pkg.files[path]);assert.deepEqual(bundle.files[`r/${pkg.release.id}/ads.js`],pkg.files['ads.min.js']);
 }finally{f.sqlite.close();}
});
}
