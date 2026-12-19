import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildIntegrationKit} from '../../shared/integration-kit/build.mjs';
import {buildIntegrationKit as buildV2} from '../../shared/integration-kit-v2/build.mjs';
import {reactTestClients} from '../../.generated/react-test-page-clients.mjs';
import {savedReactPreview,renderReactPackageTestPage,reactSimulationCsp} from '../../worker/site-runtime/react-test-page.mjs';
import {packageTestModel,renderPackageTestPage,testPageHeaders} from '../../worker/site-runtime/test-page.mjs';
import {fullDescriptor as cmpDescriptor} from '../../.generated/runtime-338-manifest.mjs';
import {startupManagedLoader} from '../../worker/runtime-338/artifact-candidate.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
const encode=new TextEncoder(),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function fixture(){return{...buildIntegrationKit({format:'react',units:[{id:'P1'}],siteName:'Original saved site'}),'config.json':encode.encode(JSON.stringify({siteId:'site-a',runtime:{runtimeId:'ad-runtime-3.34.0',runtimeVersion:'3.34.0'},core:{gamPath:'/123/site-a/',explicitUnits:[{id:'P1',type:'ATF',sizes:[[300,250]],sizeMapName:'display'}],sizeMapsRaw:{display:[{viewport:[0,0],sizes:[[300,250]]}]}},prebidBuild:null})),'ads.min.js':encode.encode('/* Original saved ads */'),'min-height.css':encode.encode('#P1{min-height:250px}')};}
test('React preview uses an exact archived adapter, loader and public-types source profile',()=>{
 const files=fixture(),preview=savedReactPreview(files,true);assert.equal(preview.profile,'kit-v1');
 for(const source of Object.values(preview.sources))assert.equal(source.sha256,sha(files[source.name]));
 for(const source of Object.values(preview.sources)){
  const changed={...files,[source.name]:encode.encode(new TextDecoder().decode(files[source.name])+'\n/* modified archive */')};
  assert.equal(savedReactPreview(changed,true),null,'Never replace changed '+source.name+' with current helper');
  const missing={...files};delete missing[source.name];assert.equal(savedReactPreview(missing,true),null);
 }
 assert.equal(savedReactPreview(files,false),null,'A matching helper does not make a historical runtime managed');
 const profile=reactTestClients.profiles.find(p=>p.id===preview.profile);
 for(const asset of [profile.adapter,reactTestClients.driver,reactTestClients.vendor])assert.equal(asset.sha256,sha(Buffer.from(asset.base64,'base64')));
});
test('only known saved React profiles offer the React view; original package bytes and HTML remain intact',()=>{
 const files=fixture(),model=packageTestModel(files,'site-a','release-1');assert.equal(model.reactPreview.profile,'kit-v1');assert.match(renderPackageTestPage(model),/Open React test/);
 const html=renderReactPackageTestPage(model);assert.match(html,/SIMULATION|Simulation is active/);assert.match(html,/data-react-test-model/);assert.match(html,/Original saved package/);
 const data=JSON.parse(html.match(/data-react-test-model>(.*?)<\/script>/s)[1]);assert.equal(data.assets.ads,Buffer.from(files['ads.min.js']).toString('base64'));assert.equal(data.deliveryMode,'simulation');
 assert.equal((html.match(/<script\b/g)||[]).length,4);assert.equal((html.match(/<\/script>/g)||[]).length,4);
 assert.match(html,/Prerender|Loading the React test/);assert.match(renderReactPackageTestPage(model,'gam'),/explicitly skip the CMP check for this test/);
 const changed={...files,'integration/react/AdRuntime.tsx':encode.encode('unknown source')},unknown=packageTestModel(changed,'site-a','release-2');assert.equal(unknown.reactPreview,undefined);assert.doesNotMatch(renderPackageTestPage(unknown),/Open React test/);assert.throws(()=>renderReactPackageTestPage(unknown),error=>error.status===409);
});
test('simulation tightens the existing opaque sandbox and never allows network or same-origin access',()=>{
 assert.match(reactSimulationCsp,/connect-src 'none'/);assert.match(reactSimulationCsp,/script-src 'unsafe-inline' data: blob:/);assert.doesNotMatch(reactSimulationCsp,/https:|allow-same-origin|allow-top-navigation|unsafe-eval/);
 assert.match(testPageHeaders['content-security-policy'],/connect-src https:/,'Manual HTML/GAM policy remains unchanged');
 const model=packageTestModel(fixture(),'site-a','release');model.releaseId='</script><script>alert(1)</script>';const html=renderReactPackageTestPage(model);assert.doesNotMatch(html,/<script>alert/);assert.match(html,/\\u003c\/script>/);
});
test('new managed and full-capability versions use their archived v2 source profile',()=>{
 for(const version of ['3.34.1','3.35.0','3.35.1','3.35.2','3.35.3','3.35.4']){
  const files={...fixture(),...buildV2({format:'react',units:[{id:'P1'}],siteName:'New saved site'})},config=JSON.parse(new TextDecoder().decode(files['config.json']));config.runtime={runtimeId:'ad-runtime-'+version,runtimeVersion:version};files['config.json']=encode.encode(JSON.stringify(config));
  assert.equal(packageTestModel(files,'site-a','new-release').reactPreview.profile,'kit-v2');
 }
 const mismatched={...fixture(),...buildV2({format:'react',units:[{id:'P1'}],siteName:'Wrong runtime pairing'})};assert.equal(packageTestModel(mismatched,'site-a','wrong-pair').reactPreview,undefined,'A known helper from another integration generation is not substituted');
});
test('CMP managed preview requires its own exact source profile and registered runtime pin',()=>{
 const files={...fixture(),...buildV2({format:'react',units:[{id:'P1'}],siteName:'CMP saved site'})};
 const config=JSON.parse(new TextDecoder().decode(files['config.json']));config.runtime=pinRuntime(cmpDescriptor,{allowPreview:true});files['config.json']=encode.encode(JSON.stringify(config));
 assert.equal(packageTestModel(files,'site-a','cmp-parent-helper').reactPreview,undefined,'The old loader does not establish wrapper-first startup');
 const loader='integration/shared/ad-runtime-loader.js';files[loader]=encode.encode(startupManagedLoader(new TextDecoder().decode(files[loader])));
 const model=packageTestModel(files,'site-a','cmp-saved');assert.equal(model.cmpLifecycleStartup,true);assert.equal(model.reactPreview.profile,'kit-v2-cmp3381');
 assert.equal(savedReactPreview(files,true,2),null,'A new helper never substitutes for an old saved runtime');
 for(const source of Object.values(model.reactPreview.sources)){
  const altered={...files,[source.name]:encode.encode(new TextDecoder().decode(files[source.name])+'\n/* changed */')};
  assert.equal(packageTestModel(altered,'site-a','cmp-changed').reactPreview,undefined,'Changed archived '+source.name+' must not use a current helper');
 }
 for(const runtime of [{...config.runtime,runtimeSha256:'e'.repeat(64)},{...config.runtime,runtimeVersion:'3.35.4'},{...config.runtime,runtimeId:'other'}]){
  const altered={...files,'config.json':encode.encode(JSON.stringify({...config,runtime}))};
  assert.throws(()=>packageTestModel(altered,'site-a','cmp-stale'),error=>error.status===409&&/runtime pin/.test(error.message));
 }
 assert.equal(model.reactPreview.sources.loader.sha256,sha(files[loader]));
});
test('document-only packages preserve their saved profile without inventing React display containers',()=>{
 const files={...fixture(),...buildV2({format:'react',units:[],siteName:'Document formats only'})},config=JSON.parse(new TextDecoder().decode(files['config.json']));
 config.runtime={runtimeId:'ad-runtime-3.35.3',runtimeVersion:'3.35.3'};
 config.core.explicitUnits=[{id:'Overlay',type:'ATF',sizes:[[300,250]],sizeMapName:'display'}];
 config.adPosition={code:'Overlay'};config.managedDisplay={units:[],documentUnits:[{id:'Overlay',format:'takeover'},{id:'Interstitial',format:'interstitial-fallback'}]};
 files['config.json']=encode.encode(JSON.stringify(config));
 const model=packageTestModel(files,'site-a','document-only');assert.equal(model.reactPreview.profile,'kit-v2');assert.deepEqual(model.units,[]);assert.equal(model.overlay,'Overlay');
 const html=renderReactPackageTestPage(model),data=JSON.parse(html.match(/data-react-test-model>(.*?)<\/script>/s)[1]);assert.deepEqual(data.units,[]);assert.equal(data.assets.ads,Buffer.from(files['ads.min.js']).toString('base64'));
 config.core.explicitUnits=[];files['config.json']=encode.encode(JSON.stringify(config));assert.throws(()=>packageTestModel(files,'site-a','invalid-empty'),/empty or duplicated/,'The document-only view does not relax malformed archive validation');
});
test('full preview records the archived SDK version, byte size and manifest-bound hash',()=>{
 const files={...fixture(),...buildV2({format:'react',units:[{id:'P1'}],siteName:'Full saved site'})},config=JSON.parse(new TextDecoder().decode(files['config.json'])),sdk=encode.encode('/* real bytes supplied by the archive reader, never rewritten */');
 config.runtime={runtimeId:'ad-runtime-3.35.0',runtimeVersion:'3.35.0'};config.prebidBuild={version:'11.34.0',sha256:sha(sdk)};files['config.json']=encode.encode(JSON.stringify(config));files['prebid.js']=sdk;files['manifest.json']=encode.encode(JSON.stringify({files:{'prebid.js':{sha256:sha(sdk),byteSize:sdk.byteLength}}}));
 const model=packageTestModel(files,'site-a','full-saved');assert.deepEqual(model.prebidAsset,{version:'11.34.0',sha256:sha(sdk),byteSize:sdk.byteLength});assert.equal(model.assets.prebid,Buffer.from(sdk).toString('base64'));assert.match(renderReactPackageTestPage(model),/data-react-test-model/);
});

test('only the manual GAM renderer marks the isolated consent test boundary',()=>{
 const model=packageTestModel(fixture(),'site-a','release');
 for(const mode of ['simulation','gam']){
  const html=renderReactPackageTestPage(model,mode),data=JSON.parse(html.match(/data-react-test-model>(.*?)<\/script>/s)[1]);
  assert.equal(data.deliveryMode,mode);
  assert.equal((html.match(/data-manual-gam-test-page/g)||[]).length,mode==='gam'?1:0);
  assert.doesNotMatch(html,/allow-same-origin/);
  assert.equal(data.assets.ads,Buffer.from(fixture()['ads.min.js']).toString('base64'),'The original archived ads bytes are unchanged');
 }
});
