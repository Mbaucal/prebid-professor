/** Saved export contract only: no MAIN service, browser, SDK or filesystem fixture. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {savedExportProfile,validateSavedExportSetup,verifySavedExportMember} from '../../src/export/saved-setup.mjs';
import {html341PackageInventory,assertHtml341PackageMetadata,assertHtml341NativeIntegrity} from '../../shared/runtime-html/artifact-profile.mjs';
const encode=text=>new TextEncoder().encode(text),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const releaseId='builtin-release-'+'1'.repeat(64),siteId='saved-export-site';
function fixture(version='3.41.2',enabled=true,{sourceKind='release',projection=enabled?'native':'gam-only',namespace='pbjs'}={}){
 const sdk=encode('/* inert saved SDK member; never executes */'),build=enabled?{id:'saved-sdk',version:'11.34.0',sha256:hash(sdk),byteSize:sdk.length,modules:['pubmaticBidAdapter','consentManagementTcf']}:null;
 const bootstrap=enabled?{schemaVersion:1,protocol:'ad-sdk-bootstrap-1',namespace,asset:'prebid.js',version:build.version,sha256:build.sha256,byteSize:build.byteSize,integrity:'sha384-'+createHash('sha384').update(sdk).digest('base64'),requiredModules:['pubmaticBidAdapter']}:null;
 const runtime={schemaVersion:1,configSchemaVersion:1,runtimeId:'ad-runtime-'+version,runtimeVersion:version,runtimeSha256:'a'.repeat(64),capabilities:['consent-lifecycle','native-sdk-bootstrap','publisher-compatibility','gam-request-reporting']};
 const config={schemaVersion:1,siteId,runtime,options:{enablePrebid:enabled},prebidBuild:build,nativeBootstrap:bootstrap};
 const files={'config.json':encode(JSON.stringify(config)),'implementation.html':encode('<!-- approved CMP stub first -->\n<script src="./ads.min.js"></script>\n<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>\n'),'README.txt':encode('Keep the saved CMP instructions. Do not add a separate Prebid script tag.\n')};
 if(enabled)files['prebid.js']=sdk;
 const manifest={schemaVersion:1,siteId,runtime:structuredClone(runtime),kind:sourceKind==='release'?'builtin-runtime-release':'builtin-runtime-candidate',completeRelease:sourceKind==='release',...(sourceKind==='release'?{releaseId,version:releaseId}:{}),mode:{schemaVersion:1,requestedPrebid:enabled,effectivePrebid:enabled,projection,inactiveFormats:[]},prebidBuild:structuredClone(build),nativeBootstrap:structuredClone(bootstrap),files:Object.fromEntries(Object.entries(files).map(([n,b])=>[n,{sha256:hash(b),byteSize:b.length}]))};
 return {config,manifest,files,args:{config,manifest,siteId,...(sourceKind==='release'?{releaseId}:{}),sourceKind}};
}
for(const version of ['3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4'])for(const enabled of [false,true])test(version+' saved '+(enabled?'ON':'OFF')+' owns its handoff and keeps the saved demand mode',()=>{
 const f=fixture(version,enabled),before=structuredClone(f.args),profile=savedExportProfile(f.config),setup=validateSavedExportSetup(f.args);
 assert.deepEqual(profile,{cmp:true,selfOwnedSdk:true,runtimeVersion:version,prebidEnabled:enabled});assert.equal(setup.prebidEnabled,enabled);assert.deepEqual(setup.prebidBuild,f.manifest.prebidBuild);assert.deepEqual(f.args,before);
});

function complete3413(enabled,version='3.41.3'){
 // Inert members exercise saved Export metadata and the actual current profile
 // facade. They are not registered generator output or executable ad evidence.
 const f=fixture(version,enabled);
 Object.assign(f.config,{enablePrebid:enabled,publisherCompatibility:{},publisherBindings:{}});
 f.manifest.prebidEnabled=enabled;
 for(const name of ['ads.js','ads.min.js','div-export.csv','min-height.css','sticky.css','gam-reporting.json','publisher-integration.csv',...(enabled?['deals-plan.json']:[])])
  f.files[name]=encode('inert saved '+name+'\n');
 const reindex=()=>{
  f.files['config.json']=encode(JSON.stringify(f.config));
  f.manifest.configHash=hash(f.files['config.json']);f.manifest.snapshotHash='e'.repeat(64);
  f.manifest.files=Object.fromEntries(Object.entries(f.files).filter(([name])=>name!=='manifest.json').map(([name,bytes])=>[name,{sha256:hash(bytes),byteSize:bytes.length}]));
  f.files['manifest.json']=encode(JSON.stringify(f.manifest));
  return Object.entries(f.files).map(([name,bytes])=>({name,sha256:hash(bytes),byteSize:bytes.length}));
 };
 const admit=()=>assertHtml341PackageMetadata({runtime:f.config.runtime,manifest:f.manifest,config:f.config,
  prebidBuild:f.manifest.prebidBuild,sourceKind:'release',inventory:reindex()});
 return {...f,reindex,admit};
}
for(const enabled of [false,true])test('3.41.3 '+(enabled?'ON':'OFF')+' Export admits its complete saved inventory through the actual profile facade',async()=>{
 const f=complete3413(enabled),lineage=f.admit(),expected=html341PackageInventory(f.config.runtime,{prebidEnabled:enabled});
 assert.equal(expected.length,enabled?13:11);assert.deepEqual(Object.keys(f.files).sort(),expected);
 assert.equal(lineage.prebidEnabled,enabled);assert.equal(lineage.effectiveConfigSha256,hash(f.files['config.json']));
 assert.equal(validateSavedExportSetup(f.args).runtimeVersion,'3.41.3');
 await assertHtml341NativeIntegrity(f.manifest,f.files['prebid.js']);
 for(const name of Object.keys(f.manifest.files))await verifySavedExportMember(f.manifest,name,f.files[name]);
});
for(const enabled of [false,true])for(const [label,mutate] of [
 ['missing publisher mapping',f=>{delete f.files['publisher-integration.csv'];}],
 ['extra member',f=>{f.files['unexpected.js']=encode('unexpected');}],
 ['mixed runtime identity',f=>{f.manifest.runtime.runtimeVersion='3.41.2';}],
 ['missing effective publisher metadata',f=>{delete f.config.publisherBindings;}],
])test('3.41.3 '+(enabled?'ON':'OFF')+' complete saved Export rejects '+label,()=>{
 const f=complete3413(enabled);mutate(f);assert.throws(f.admit);
});
test('3.41.3 complete saved ON Export rejects an omitted deals plan and changed SDK bytes',async()=>{
 const missing=complete3413(true);delete missing.files['deals-plan.json'];assert.throws(missing.admit);
 const f=complete3413(true);f.admit();const altered=f.files['prebid.js'].slice();altered[0]^=1;
 await assert.rejects(assertHtml341NativeIntegrity(f.manifest,altered),/integrity differs/);
});
for(const enabled of [false,true])test('3.41.4 '+(enabled?'ON':'OFF')+' Export admits its complete saved inventory through the actual profile facade',async()=>{
 const f=complete3413(enabled,'3.41.4'),lineage=f.admit(),expected=html341PackageInventory(f.config.runtime,{prebidEnabled:enabled});
 assert.equal(expected.length,enabled?13:11);assert.deepEqual(Object.keys(f.files).sort(),expected);
 assert.equal(lineage.prebidEnabled,enabled);assert.equal(lineage.effectiveConfigSha256,hash(f.files['config.json']));
 assert.equal(validateSavedExportSetup(f.args).runtimeVersion,'3.41.4');
 await assertHtml341NativeIntegrity(f.manifest,f.files['prebid.js']);
 for(const name of Object.keys(f.manifest.files))await verifySavedExportMember(f.manifest,name,f.files[name]);
});
for(const enabled of [false,true])for(const [label,mutate] of [
 ['missing publisher mapping',f=>{delete f.files['publisher-integration.csv'];}],
 ['extra member',f=>{f.files['unexpected.js']=encode('unexpected');}],
 ['mixed runtime identity',f=>{f.manifest.runtime.runtimeVersion='3.41.2';}],
 ['missing effective publisher metadata',f=>{delete f.config.publisherBindings;}],
])test('3.41.4 '+(enabled?'ON':'OFF')+' complete saved Export rejects '+label,()=>{
 const f=complete3413(enabled,'3.41.4');mutate(f);assert.throws(f.admit);
});
test('3.41.4 complete saved ON Export rejects an omitted deals plan and changed SDK bytes',async()=>{
 const missing=complete3413(true,'3.41.4');delete missing.files['deals-plan.json'];assert.throws(missing.admit);
 const f=complete3413(true,'3.41.4');f.admit();const altered=f.files['prebid.js'].slice();altered[0]^=1;
 await assert.rejects(assertHtml341NativeIntegrity(f.manifest,altered),/integrity differs/);
});
test('extended-GAM OFF keeps self-owned handoff without enabling a saved SDK',()=>{
 const f=fixture('3.41.2',false,{projection:'extended-gam'});assert.equal(validateSavedExportSetup(f.args).prebidBuild,null);assert.equal(savedExportProfile(f.config).prebidEnabled,false);
});
test('capabilities recognize future valid saved CMP protocols instead of a version allowlist',()=>{
 const f=fixture('9.7.6',false);assert.equal(savedExportProfile(f.config).cmp,true);assert.equal(validateSavedExportSetup(f.args).runtimeVersion,'9.7.6');
});
test('older CMP and legacy demand flows preserve their different SDK ownership contracts',()=>{
 const f=fixture('3.38.0',false);f.config.runtime.capabilities=['consent-lifecycle'];f.manifest.runtime=structuredClone(f.config.runtime);delete f.config.nativeBootstrap;delete f.manifest.nativeBootstrap;delete f.manifest.mode;
 assert.equal(savedExportProfile(f.config).selfOwnedSdk,false);assert.equal(validateSavedExportSetup(f.args).cmp,true);
 for(const config of [{options:{enablePrebid:true}},{runtime:{runtimeId:'legacy',runtimeVersion:'3.35.4',capabilities:[]},options:{enablePrebid:false}}])assert.deepEqual(savedExportProfile(config),{cmp:false,selfOwnedSdk:false,runtimeVersion:config.runtime?.runtimeVersion??null,prebidEnabled:null});
});
test('candidate source is explicit and original TEST metadata is not relabeled as a complete release',()=>{
 const f=fixture('3.41.2',true,{sourceKind:'candidate'}),before=structuredClone(f.args);assert.equal(validateSavedExportSetup(f.args).prebidEnabled,true);assert.deepEqual(f.args,before);
 assert.throws(()=>validateSavedExportSetup({...f.args,sourceKind:'release',releaseId}));
 const release=fixture();assert.throws(()=>validateSavedExportSetup({...release.args,sourceKind:'candidate'}));
});
test('safe saved custom namespaces remain valid; prototype names and invalid identifiers refuse',()=>{
 assert.equal(validateSavedExportSetup(fixture('3.41.2',true,{namespace:'publisherPbjs_42'}).args).prebidEnabled,true);
 for(const namespace of ['__proto__','prototype','constructor','bad-name','1namespace'])assert.throws(()=>validateSavedExportSetup(fixture('3.41.2',true,{namespace}).args));
});
for(const [label,mutate]of [
 ['known modern capabilities missing',f=>{f.config.runtime.capabilities=[];}],
 ['known modern malformed capability array',f=>{f.config.runtime.capabilities='consent-lifecycle';}],
 ['runtime ID/version mismatch',f=>{f.config.runtime.runtimeId='ad-runtime-3.41.1';}],
 ['unknown saved demand',f=>{delete f.config.options.enablePrebid;}],
 ['config site mismatch',f=>{f.config.siteId='another-site';}],
 ['manifest site mismatch',f=>{f.manifest.siteId='another-site';}],
 ['runtime pin mismatch',f=>{f.manifest.runtime.runtimeSha256='b'.repeat(64);}],
 ['release identity mismatch',f=>{f.manifest.releaseId='builtin-release-'+'2'.repeat(64);}],
 ['incomplete release',f=>{f.manifest.completeRelease=false;}],
 ['missing HTML inventory',f=>{delete f.manifest.files['implementation.html'];}],
 ['missing saved README',f=>{delete f.manifest.files['README.txt'];}],
 ['invalid HTML digest',f=>{f.manifest.files['implementation.html'].sha256='no';}],
 ['mode differs from saved OFF/ON',f=>{f.manifest.mode.effectivePrebid=false;}],
 ['native projection differs',f=>{f.manifest.mode.projection='gam-only';}],
 ['SDK pin differs',f=>{f.config.prebidBuild.version='99.99.0';}],
 ['bootstrap pin differs',f=>{f.manifest.nativeBootstrap.sha256='b'.repeat(64);}],
 ['both bootstrap versions differ from SDK pin',f=>{f.config.nativeBootstrap.version=f.manifest.nativeBootstrap.version='99.99.0';}],
 ['SDK file omitted',f=>{delete f.manifest.files['prebid.js'];}],
 ])test('saved setup refuses '+label,()=>{const f=fixture();mutate(f);assert.throws(()=>validateSavedExportSetup(f.args));});
test('OFF rejects unexpected native bootstrap or a stored Prebid member',()=>{
 for(const mutate of [f=>{f.config.nativeBootstrap=f.manifest.nativeBootstrap={};},f=>{f.manifest.files['prebid.js']={sha256:'a'.repeat(64),byteSize:1};}]){const f=fixture('3.41.2',false);mutate(f);assert.throws(()=>validateSavedExportSetup(f.args));}
});
for(const name of ['config.json','implementation.html','README.txt'])test('actual '+name+' bytes must match saved length and SHA, including same-length corruption',async()=>{
 const f=fixture(),bytes=f.files[name];await verifySavedExportMember(f.manifest,name,bytes);
 const altered=bytes.slice();altered[0]^=1;await assert.rejects(verifySavedExportMember(f.manifest,name,altered),/checksum differs/);
 await assert.rejects(verifySavedExportMember(f.manifest,name,bytes.subarray(1)),/checksum differs/);
 await assert.rejects(verifySavedExportMember(f.manifest,'missing',bytes),/checksum differs/);
});
