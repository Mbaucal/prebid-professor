import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildIntegrationKit} from '../../shared/integration-kit/build.mjs';
import {buildIntegrationKit as buildV2} from '../../shared/integration-kit-v2/build.mjs';
import {buildIntegrationKit as buildV3} from '../../shared/integration-kit-v3/build.mjs';
import {reactTestClients} from '../../.generated/react-test-page-clients.mjs';
import {savedReactPreview,renderReactPackageTestPage,reactSimulationCsp} from '../../worker/site-runtime/react-test-page.mjs';
import {packageTestModel,renderPackageTestPage,testPageHeaders} from '../../worker/site-runtime/test-page.mjs';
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
for(const version of ['3.36.0','3.36.1'])test(version+' preview verifies the matching archived v3 loader in simulation and manual GAM modes',()=>{
 const settings={format:'react',units:[{id:'P1'}],siteName:'New saved site'};
 const files={...fixture(),...buildV3(settings)},config=JSON.parse(new TextDecoder().decode(files['config.json']));
 config.runtime={runtimeId:'ad-runtime-'+version,runtimeVersion:version};
 files['config.json']=encode.encode(JSON.stringify(config));
 const model=packageTestModel(files,'site-a','saved-v3');
 assert.equal(model.reactPreview.profile,'kit-v3');
 for(const mode of ['simulation','gam']){
  const html=renderReactPackageTestPage(model,mode);
  const data=JSON.parse(html.match(/data-react-test-model>(.*?)<\/script>/s)[1]);
  assert.equal(data.reactPreview.profile,'kit-v3');
  assert.equal(data.deliveryMode,mode);
 }
 const oldLoader=buildV2(settings)['integration/shared/ad-runtime-loader.js'];
 assert.equal(packageTestModel({...files,'integration/shared/ad-runtime-loader.js':oldLoader},'site-a','wrong-loader').reactPreview,undefined);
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
