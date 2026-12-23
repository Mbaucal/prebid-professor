import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {html3411PackageFixture} from '../support/html3411-package-fixture.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {checkAbCompatibility} from '../../worker/experiments/ab-bundle.mjs';
import {PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE} from '../../shared/runtime-branding/public-contract-v1.mjs';

const encode=value=>new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
// Original controlled admission fixture metadata, with complete rehashed arms.
// These are not compiler output or native SDK acceptance evidence.
async function arm(version,{enabled=false,label='A'}={}){
 const {files,manifest,config}=html3411PackageFixture({prebidEnabled:enabled});
 Object.assign(manifest.runtime,{runtimeId:'ad-runtime-'+version,runtimeVersion:version});
 manifest.runtime.capabilities.push('neutral-publisher-output','consent-lifecycle','refresh-dispatch','revenue-optimization');manifest.runtime.capabilities.sort();
 config.runtime=structuredClone(manifest.runtime);
 config.core={generatorProfileId:config.runtime.runtimeId,gamPath:'/123/site/',explicitUnits:[{id:'AuthorDiv'}]};
 config.options.sticky={};config.consentLifecycle={mode:'recover',stallAfterMs:30000};
 config.revenueOptimization={scopes:{__DEFAULT__:{refreshBatchWindowMs:label==='A'?2000:250}}};
 files['ads.js']=files['ads.min.js']=encode(`(function(){'use strict';if(window.__AD_RUNTIME_STARTED||existingAdRuntime(window))return;window.__AD_RUNTIME_STARTED={siteId:'test-site',version:'synthetic'};if(existingAdRuntime(window))return;${PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE}\nwindow.controlledArm=${JSON.stringify(label)};})();`);
 files['implementation.html']=encode('<script src="./ads.min.js"></script>\n<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>');
 files['config.json']=encode(config);
 manifest.files=Object.fromEntries(Object.entries(files).filter(([name])=>name!=='manifest.json').map(([name,bytes])=>[name,{byteSize:bytes.length,sha256:hash(bytes)}]));
 files['manifest.json']=encode(manifest);
 const {descriptor}=await describeCandidate('test-site',{files});
 return {files,release:{id:descriptor.releaseId,siteId:'test-site',note:label}};
}
for(const versions of [['3.41.0','3.41.1'],['3.41.1','3.41.2']])test(`A/B ${versions.join(' versus ')} explains version mismatch before mode/protocol checks`,async()=>{
 const result=await checkAbCompatibility({site:'test-site',a:await arm(versions[0]),b:await arm(versions[1],{label:'B'})});
 assert.equal(result.compatible,false);assert.equal(result.refusal.code,'cmp-runtime-differs');assert.equal(result.refusal.check,'startup');
 assert.match(result.refusal.message,/same exact runtime version and build/);assert.doesNotMatch(result.refusal.message,/same mode/);
});
for(const version of ['3.41.0','3.41.1','3.41.2'])test(`same ${version} A/B mode mismatch keeps the mode diagnostic`,async()=>{
 const result=await checkAbCompatibility({site:'test-site',a:await arm(version),b:await arm(version,{enabled:true,label:'B'})});
 assert.equal(result.compatible,false);assert.equal(result.refusal.code,'prebid-differs');assert.equal(result.refusal.check,'prebid');
 assert.match(result.refusal.message,/same mode and exact native SDK descriptor/);
});
