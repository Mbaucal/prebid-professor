import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runtimeCatalog,descriptorForPin,readPinnedSiteRuntime,prepareSiteRuntimeSelection} from '../../worker/test-workspace/runtime-catalog.mjs';
import {descriptor} from '../../.generated/runtime-341-manifest.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {publicMainRuntimeCatalog,isPublicMainRuntime} from '../../worker/site-runtime/public-runtime-policy.mjs';
import {siteRuntimeSettings} from '../../worker/site-runtime/service.mjs';
import {getDealSettings} from '../../worker/site-runtime/deal-settings.mjs';
import {outstreamSettingsResponse} from '../../worker/site-runtime/outstream-settings.mjs';
import {outstreamContext} from '../../shared/outstream/selected-settings.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {getContainerLayout} from '../../worker/container-layout.ts';
import {getPublisherCompatibility} from '../../worker/publisher-compatibility.ts';
import {getRevenueOptimization} from '../../worker/revenue-optimization.ts';
import {getRuntimeIntegrations} from '../../worker/runtime-integrations.ts';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {integrationRuntimeProfile} from '../../shared/integration-kit/profiles.mjs';
const fixtures=[];test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
function fixture(){const f=adminAuditStore({config:{enablePrebid:false}});fixtures.push(f);return f;}
const state=f=>JSON.stringify({configs:f.sqlite.prepare('SELECT * FROM publisher_configs').all(),builds:f.sqlite.prepare('SELECT * FROM prebid_builds').all(),releases:f.sqlite.prepare('SELECT * FROM releases').all(),audits:f.sqlite.prepare('SELECT * FROM audit_log').all(),objects:[...f.objects].map(([key,bytes])=>[key,Array.from(bytes)])});
const pin=()=>pinRuntime(descriptor,{allowPreview:true});

test('the generated exact HTML 341 profile is offered once in TEST and MAIN with native and GAM capabilities',()=>{
 const matches=runtimeCatalog.filter(row=>row.id==='ad-runtime-3.41.0'||row.version==='3.41.0');assert.equal(matches.length,1);assert.deepEqual(matches[0],{...descriptor,capabilities:[...descriptor.capabilities].sort()});
 assert.equal(descriptor.channel,'preview');assert.equal(descriptor.configSchemaVersion,1);assert.throws(()=>pinRuntime(descriptor),/explicit opt-in/);
 for(const capability of ['gpt-only','config-preview','gam-request-reporting','consent-lifecycle','publisher-compatibility','revenue-optimization','bidder-accounts','bid-cache','prebid-deals','outstream-pilot','dual-mode-html','native-sdk-bootstrap','auction-refresh-revalidation'])assert(descriptor.capabilities.includes(capability),capability);
 assert.equal(integrationRuntimeProfile(pin()),null,'This is the shared HTML profile; no React profile is introduced.');
 assert.equal(publicMainRuntimeCatalog(runtimeCatalog).filter(row=>row.id===descriptor.id).length,1);assert.deepEqual(descriptorForPin(pin()),matches[0]);
 assert.throws(()=>descriptorForPin({...pin(),runtimeSha256:'0'.repeat(64)}));
 assert.equal(isPublicMainRuntime({id:'ad-runtime-3.42.0',version:'3.42.0'}),false);assert.equal(isPublicMainRuntime({id:'ad-runtime-3.40.1',version:'3.41.0'}),false);
});

test('central preparation runs 341 after its unchanged parent and source registration stays exact',async()=>{
 const source=await readFile(new URL('../../scripts/prepare-builtin-runtime.mjs',import.meta.url),'utf8');
 assert.match(source,/import \{prepareRuntime341\} from '\.\/prepare-runtime341\.mjs'/);assert.equal(source.split('await prepareRuntime341(root);').length,2);assert(source.indexOf('await prepareRuntime341(root);')>source.indexOf('await prepareRuntime3401(root);'));
 const release=runtimeReleaseHistory.find(row=>row.id===descriptor.id&&row.version===descriptor.version);assert(release);assert.equal(release.codeSha256,descriptor.codeSha256);
});

for(const [domain,gamPath]of [['alo.rs','/123/alo/'],['novosti.rs','/456/novosti/'],['unrelated.invalid','/789/general/']])test(`${domain} exposes the same explicit 341 choice without writes or SDK reads`,async()=>{
 const f=fixture();f.sqlite.prepare("UPDATE publishers SET domain=?,gam_path=? WHERE id='audit-site'").run(domain,gamPath);const before=state(f),settings=await siteRuntimeSettings(f.env,'audit-site');
 const options=settings.runtimes.filter(row=>row.version==='3.41.0');assert.equal(options.length,1);assert.deepEqual(options[0].pin,pin());assert.equal(settings.selected,null);assert.notEqual(settings.currentRuntime.version,'3.41.0');assert.equal(state(f),before);assert.equal(f.log.puts.length,0);
});

test('341 feature eligibility and API version metadata follow its exact identity without changing preferences',async()=>{
 const f=fixture(),c=f.readConfig();c.builtinRuntimeSelection={schemaVersion:2,runtime:pin(),prebid:null,requestedPrebidBuildId:null};c.keep={publisher:'unchanged'};f.writeConfig(c);const before=state(f);
 assert.equal((await getDealSettings(f.env,'audit-site')).servingAvailable,true);
 const response=await outstreamSettingsResponse(new Request('https://fixture.invalid/formats'),f.env,'audit-site','fixture@example.invalid');assert.equal(response.status,200);assert.equal((await response.json()).runtimeEligible,true);
 const snapshot=await readPreviewSnapshot(f.env.DB,'audit-site',{includePrebid:true});assert.equal(outstreamContext(snapshot).gamCodeCompatibility,true);assert.equal(outstreamContext(snapshot).responsiveSizing,true);
 for(const getter of [getContainerLayout,getPublisherCompatibility,getRevenueOptimization]){const r=await getter(f.env,'audit-site');assert.equal(r.status,200);assert((await r.json()).requiredScriptVersions.includes('3.41.0'));}
 const consent=await getRuntimeIntegrations(f.env,'audit-site');assert.equal(consent.status,200);assert((await consent.json()).consentLifecycleRequiredScriptVersions.includes('3.41.0'));
 assert.equal(state(f),before);assert.equal(f.log.puts.length,0);
 const invalid=f.readConfig();invalid.builtinRuntimeSelection.runtime={...invalid.builtinRuntimeSelection.runtime,runtimeId:'ad-runtime-3.41-wrong'};f.writeConfig(invalid);
 assert.equal((await getDealSettings(f.env,'audit-site')).servingAvailable,false);
 const wrongResponse=await outstreamSettingsResponse(new Request('https://fixture.invalid/formats'),f.env,'audit-site','fixture@example.invalid');assert.equal((await wrongResponse.json()).runtimeEligible,false);
});

test('the registered dual-mode catalog dispatches its own strict reader and pending selector without ambient SDK adoption',async()=>{
 const f=fixture(),c=f.readConfig();c.builtinRuntimeSelection={schemaVersion:2,runtime:pin(),prebid:null,requestedPrebidBuildId:null};f.writeConfig(c);
 const snapshot=await readPreviewSnapshot(f.env.DB,'audit-site',{includePrebid:true}),before=state(f),bucket={get(){assert.fail('OFF or pending without an SDK choice must not read R2');}};
 const off=await readPinnedSiteRuntime({siteId:'audit-site',snapshot,catalog:runtimeCatalog},bucket);assert.deepEqual(off.pin,pin());assert.equal(off.prebid,null);
 const pending=await prepareSiteRuntimeSelection({siteId:'audit-site',snapshot,catalog:runtimeCatalog,expectedRevision:await digest(snapshot),selection:{runtime:pin(),allowPreview:true,enablePrebid:true,prebidBuildId:null}},bucket);
 assert.equal(pending.selection.schemaVersion,2);assert.equal(pending.selection.requestedPrebidBuildId,null);assert.equal(pending.selection.prebid,null);assert.equal(pending.readiness.status,'setup-required');assert.equal(state(f),before);
});
