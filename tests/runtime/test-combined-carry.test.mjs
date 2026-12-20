import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {isTestRuntimeAvailable,testRuntimeIdentities} from '../../worker/test-workspace/runtime-availability.mjs';
import {descriptor,sourceComponents} from '../../.generated/runtime-339-manifest.mjs';
const root=new URL('../../',import.meta.url),read=path=>readFileSync(new URL(path,root));
const baseline=JSON.parse(read('tests/support/test-carry501-baseline.json'));
// Explicit PM-reviewed TEST inventory exception; the original baseline receipt stays immutable.
const reviewedExceptions=Object.freeze({'worker/test-workspace/site-draft.mjs':Object.freeze({baseline:'80cf387e9d3afa6eace07f8536fa7a70e0f0238d154e83593c71e0b4bced518f',current:'8d34d70430b9b427706e8c489ff217f935fc46686c941d96f5b3312831e06c50'})});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
test('combined Preview retains exact TEST bindings, authentication, storage and sealed toolchain',()=>{
 for(const [path,digest]of Object.entries(baseline.protectedFiles)){
  const exception=reviewedExceptions[path];if(exception)assert.equal(exception.baseline,digest,path+' original baseline');
  assert.equal(sha(read(path)),exception?.current??digest,path);
 }
 assert.deepEqual(Object.keys(reviewedExceptions),['worker/test-workspace/site-draft.mjs']);
 const configs=['ops/runtime-test/wrangler.jsonc','ops/runtime-test/wrangler.active.jsonc'].map(path=>JSON.parse(read(path)));
 for(const config of configs){assert.deepEqual(config.routes,[]);assert.deepEqual(config.triggers,{crons:[]});assert.equal(config.main,'../../worker/test-workspace/index.mjs');}
});
test('all original TEST release records and their order remain exact after new source registrations',()=>{
 const old=runtimeReleaseHistory.slice(-baseline.historicalReleases.length);
 assert.equal(old.length,27);
 for(let i=0;i<old.length;i++)assert.equal(sha(JSON.stringify(old[i])),baseline.historicalReleases[i].rowSha256,baseline.historicalReleases[i].version);
});
test('TEST availability adds only the explicit combined Preview and source bytes match its registered pin',()=>{
 const identities=rows=>rows.map(row=>[row.id,row.version]).sort(([a,av],[b,bv])=>a.localeCompare(b)||av.localeCompare(bv));
 assert.deepEqual(identities(runtimeCatalog),[...testRuntimeIdentities].sort(([a,av],[b,bv])=>a.localeCompare(b)||av.localeCompare(bv)));
 assert.equal(runtimeCatalog.length,27);assert(runtimeCatalog.every(isTestRuntimeAvailable));
 assert(!isTestRuntimeAvailable({id:'ad-runtime-3.38.2',version:'3.38.2'}));
 const registered=runtimeReleaseHistory.find(row=>row.id===descriptor.id&&row.version===descriptor.version);
 assert(registered);assert.equal(descriptor.version,'3.39.0');assert.equal(descriptor.codeSha256,registered.codeSha256);
 assert.equal(sourceComponents.length,417);assert.equal(sha(JSON.stringify(sourceComponents)),descriptor.codeSha256);
 for(const component of sourceComponents)assert.equal(sha(component.path==='reference391.mjs'?read('.generated/reference391.mjs'):read(component.path)),component.sha256,component.path);
});
