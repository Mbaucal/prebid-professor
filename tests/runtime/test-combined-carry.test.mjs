import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {assertSnapshotCompilerCompatibility} from '../../worker/compiler-input-compatibility.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {isTestRuntimeAvailable,testRuntimeIdentities} from '../../worker/test-workspace/runtime-availability.mjs';
import {scriptVersionsWith,noticedScriptVersionApplies,pinnedReleaseApplies} from '../../worker/site-runtime/script-versions.mjs';
import {savedScriptVersionLabels,savedNoticedScriptApplies} from '../../worker/site-runtime/script-version-guidance.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {descriptor as revenue,sourceComponents as revenueSources} from '../../.generated/runtime-340-manifest.mjs';
import {descriptor as corrective,sourceComponents as correctiveSources} from '../../.generated/runtime-3401-manifest.mjs';
import {descriptor,sourceComponents} from '../../.generated/runtime-339-manifest.mjs';
const root=new URL('../../',import.meta.url),read=path=>readFileSync(new URL(path,root));
const baseline=JSON.parse(read('tests/support/test-carry501-baseline.json'));
// Explicit PM-reviewed TEST inventory exception; the original baseline receipt stays immutable.
const reviewedExceptions=Object.freeze({'worker/test-workspace/site-draft.mjs':Object.freeze({baseline:'80cf387e9d3afa6eace07f8536fa7a70e0f0238d154e83593c71e0b4bced518f',current:'8d34d70430b9b427706e8c489ff217f935fc46686c941d96f5b3312831e06c50'}),"worker/test-workspace/prebid-plan.mjs":Object.freeze({"baseline": "64ccec3974a305f1291fa98f9c57639dbbe7600639a38ef5e9750b814121feff", "current": "81bb546d17b67c6a86c079ef77f67ac78d14a417d715870eda37e5f0488b920f"}),"worker/test-workspace/prebid-settings.mjs":Object.freeze({"baseline": "e74d23a1cc1b9ccb50f7cda3a8284b5831c1096ac0554ea02cd1f50091e16c40", "current": "7f49a232e58cf1b745122467b608f850601fdbc2250d767d092ef0c98d64b290"})});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
test('combined Preview retains exact TEST bindings, authentication, storage and sealed toolchain',()=>{
 for(const [path,digest]of Object.entries(baseline.protectedFiles)){
  const exception=reviewedExceptions[path];if(exception)assert.equal(exception.baseline,digest,path+' original baseline');
  assert.equal(sha(read(path)),exception?.current??digest,path);
 }
 assert.deepEqual(Object.keys(reviewedExceptions),['worker/test-workspace/site-draft.mjs','worker/test-workspace/prebid-plan.mjs','worker/test-workspace/prebid-settings.mjs']);
 const configs=['ops/runtime-test/wrangler.jsonc','ops/runtime-test/wrangler.active.jsonc'].map(path=>JSON.parse(read(path)));
 for(const config of configs){assert.deepEqual(config.routes,[]);assert.deepEqual(config.triggers,{crons:[]});assert.equal(config.main,'../../worker/test-workspace/index.mjs');}
});
test('all original TEST release records and their order remain exact after new source registrations',()=>{
 const old=runtimeReleaseHistory.slice(-baseline.historicalReleases.length);
 assert.equal(old.length,27);
 for(let i=0;i<old.length;i++)assert.equal(sha(JSON.stringify(old[i])),baseline.historicalReleases[i].rowSha256,baseline.historicalReleases[i].version);
});
test('TEST availability adds the explicit combined and revenue Previews and source bytes match its registered pin',()=>{
 const identities=rows=>rows.map(row=>[row.id,row.version]).sort(([a,av],[b,bv])=>a.localeCompare(b)||av.localeCompare(bv));
 assert.deepEqual(identities(runtimeCatalog),[...testRuntimeIdentities].sort(([a,av],[b,bv])=>a.localeCompare(b)||av.localeCompare(bv)));
 assert.equal(runtimeCatalog.length,30);assert(runtimeCatalog.every(isTestRuntimeAvailable));
 assert(!isTestRuntimeAvailable({id:'ad-runtime-3.38.2',version:'3.38.2'}));
 const previous=runtimeReleaseHistory.find(row=>row.id===descriptor.id&&row.version===descriptor.version);
 assert.equal(previous.codeSha256,'24b6ed7172b87ced22d43c10c3015b3a91a85c7c3b7ca37423866b2ab075d761');
 assert.equal(previous.sourceCommit,'734aa7c79497e6b48dfffbfb4d710a86d7306ea9');
 const registered=runtimeReleaseHistory.find(row=>row.id===descriptor.id&&row.version===descriptor.version);
 assert(registered);assert.equal(descriptor.version,'3.39.0');assert.equal(descriptor.codeSha256,registered.codeSha256);
 assert.equal(sourceComponents.length,417);assert.equal(sha(JSON.stringify(sourceComponents)),descriptor.codeSha256);
 for(const component of sourceComponents)assert.equal(sha(component.path==='reference391.mjs'?read('.generated/reference391.mjs'):read(component.path)),component.sha256,component.path);
});

test('TEST revenue Preview registers its exact standalone source closure and retains parent inputs',()=>{
 const release=runtimeReleaseHistory.find(row=>row.id===revenue.id&&row.version===revenue.version);
 assert.equal(revenue.version,'3.40.0');assert.equal(revenue.codeSha256,'7e1fc7f3470ad980e553394690b61df7817f83e36e212fb0acf027f651bf20a3');assert.equal(release.codeSha256,revenue.codeSha256);
 assert.equal(release.sourceManifest,'scripts/prepare-runtime340.mjs');
 assert.equal(revenueSources.length,426);assert.equal(sha(JSON.stringify(revenueSources)),revenue.codeSha256);
 for(const component of revenueSources)assert.equal(sha(component.path==='reference391.mjs'?read('.generated/reference391.mjs'):read(component.path)),component.sha256,component.path);
 assert.deepEqual(revenueSources.filter(row=>sourceComponents.some(input=>input.path===row.path)),sourceComponents);
});

test('TEST Sticky correction adds only its own closure and retains every frozen revenue input',()=>{
 const release=runtimeReleaseHistory.find(row=>row.id===corrective.id&&row.version===corrective.version);
 assert.equal(corrective.version,'3.40.1');assert.equal(corrective.channel,'preview');
 assert.equal(release.codeSha256,corrective.codeSha256);assert.equal(release.sourceManifest,'scripts/prepare-runtime3401.mjs');
 assert.equal(correctiveSources.length,431);assert.equal(sha(JSON.stringify(correctiveSources)),corrective.codeSha256);
 for(const component of correctiveSources)assert.equal(sha(component.path==='reference391.mjs'?read('.generated/reference391.mjs'):read(component.path)),component.sha256,component.path);
 assert.deepEqual(correctiveSources.filter(row=>revenueSources.some(input=>input.path===row.path)),revenueSources);
 assert.equal(runtimeCatalog.find(row=>row.version===revenue.version).codeSha256,revenue.codeSha256);
 assert(!isTestRuntimeAvailable({id:revenue.id,version:corrective.version}));
 assert(!isTestRuntimeAvailable({id:corrective.id,version:revenue.version}));
});

test('revenue settings require an exact eligible version, including the corrective Preview capability',()=>{
 const config={enablePrebid:false,runtimeControls:{revenueOptimization:{schemaVersion:1,scopes:{__DEFAULT__:{refreshBatchWindowMs:100}}}}};
 const snapshot={config:{config_json:JSON.stringify(config)},rules:[],units:[],bidders:[]};
 for(const runtime of [revenue,corrective,pinRuntime(corrective,{allowPreview:true})]){
  assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(snapshot,runtime));
 }
 for(const runtime of [descriptor,{...corrective,version:revenue.version},{...corrective,id:revenue.id},
     {...corrective,capabilities:corrective.capabilities.filter(name=>name!=='revenue-optimization')}]){
  assert.throws(()=>assertSnapshotCompilerCompatibility(snapshot,runtime),/Saved revenue settings require GAM/);
 }
});

test('TEST recommendations use its offered engines while exact archived pins retain raw registry lookup',()=>{
 const archived=runtimeReleaseHistory.find(row=>row.id==='ad-runtime-3.35.4');assert(archived);
 assert(!isTestRuntimeAvailable(archived));
 assert.deepEqual(scriptVersionsWith(['bid-cache']),[]);
 assert.deepEqual(scriptVersionsWith(['publisher-compatibility']).map(row=>row.version),['3.39.0','3.41.0']);
 assert.deepEqual(scriptVersionsWith(['publisher-compatibility','revenue-optimization']).map(row=>row.version),['3.40.1','3.41.0']);
 assert.equal(noticedScriptVersionApplies(['bid-cache']),true);
 assert.equal(noticedScriptVersionApplies(['bid-cache'],undefined,[{version:archived.version,runtimeSha256:archived.codeSha256}]),false);
 assert.deepEqual(scriptVersionsWith(['bid-cache'],[archived],[]).map(row=>row.version),['3.35.4'],'an explicit caller inventory remains authoritative');
 const pin=pinRuntime(archived,{allowPreview:true});assert.equal(pinnedReleaseApplies(pin,['bid-cache']),true);
 assert.equal(pinnedReleaseApplies({...pin,runtimeSha256:'0'.repeat(64)},['bid-cache']),false);
 const snapshot={config:{config_json:JSON.stringify({enablePrebid:true,runtimeControls:{bidderRules:{schemaVersion:1,enabled:true,rules:[]}}})},bidders:[]};
 assert.deepEqual(savedScriptVersionLabels('bidder-rules',snapshot,[]),[]);
 assert.equal(savedNoticedScriptApplies('bidder-rules',snapshot,[]),false);
});
