import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {experimentInspectCommand,historicalExperimentInspectCommand} from '../../src/debug/experiment-inspect.mjs';
import {createNeutralLoaderPage} from '../support/neutral-loader-page.mjs';
import * as L from '../../worker/experiments/ab-loader-1.5.0.mjs';
import registry from '../../worker/experiments/ab-loader-registry.json' with {type:'json'};
import {PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE} from '../../shared/runtime-branding/public-contract-v1.mjs';
import {validateAbMemoryMeasurement,previewAbMemoryMeasurements} from '../../worker/experiments/ab-measurement.mjs';

const pin={version:L.AB_LOADER_VERSION,sha256:registry[L.AB_LOADER_VERSION].sha256},site='debug-site';
const arm=side=>({release:'builtin-release-'+side.toLowerCase().repeat(64),name:side,runtimeVersion:'3.30.0',path:'r/builtin-release-'+side.toLowerCase().repeat(64)+'/ads.js',sha256:'a'.repeat(64),integrity:'sha384-'+'A'.repeat(64)});
const config={schema:L.AB_LOADER_CONFIG_SCHEMA,id:'abx-'+'c'.repeat(64),site,testId:'debug_1',name:'Debug comparison',trafficBPercent:50,arms:{A:arm('A'),B:arm('B')},loader:pin};
const producer=`(function(){if(window.__AD_RUNTIME_STARTED||existingAdRuntime(window))return false;window.__AD_RUNTIME_STARTED={siteId:'${site}',version:'20261207_120000'};if(existingAdRuntime(window))return false;${PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE};window.ADS_BUILD_TS='20261207_120000';window.ADOPS_RELEASE='20261207_120000';window.ADOPS_SITE_ID='${site}';window.ADOPS_GENERATOR_PROFILE='ad-runtime-3.30.0';return true;})()`;
function plan(){return {schemaVersion:1,kind:'tessera-ab-report-plan',id:'abm-'+'d'.repeat(64),site,experimentId:config.id,testId:config.testId,recordSha256:'f'.repeat(64),zipSha256:'e'.repeat(64),loader:pin,trafficBPercent:50,
 arms:Object.fromEntries(['A','B'].map(side=>[side,{release:config.arms[side].release,runtimeVersion:'3.30.0',scriptSha256:'a'.repeat(64),runtimeSha256:'b'.repeat(64)}])),prebidSha256:null,
 report:{networkCode:'999',inventoryPath:'/999/debug-site/',startDate:'2026-12-01',endDate:'2026-12-07',currency:'EUR',timeZone:'Europe/Belgrade',revenueBasis:'net',revenueMetric:'total'},
 source:{savedPackageScopeVerified:true,gamReportSourceVerified:false},measurement:{collection:'disabled',coverage:'unknown',revenueReady:false},createdAt:'2026-12-07T12:00:00.000Z',createdBy:'qa@example.invalid'};}

test('future copied inspector is neutral, read-only, bounded, and exports no consent or user payloads',()=>{
 assert.doesNotMatch(experimentInspectCommand,/tessera/i);
 const calls=[],logs=[],window={__AD_RUNTIME_STARTED:{},pbjs:{version:'11.34.0'},
  __AD_RUNTIME_DIAGNOSTICS:{site:{snapshot:()=>({siteId:site,runtimeVersion:'3.30.0',initializations:1,attempts:1,totals:{requests:2,filled:1,empty:1},events:[{type:'filled-render',slot:'P1',elapsedMs:4,creativeId:'private-user-token'}]})}},
  __AD_GAM_MEASUREMENT:{site:{snapshot:()=>({runtimeVersion:'3.30.0',key:'VersionId',value:'debug_1',identity:{variant:'B'},appliedSlots:2,failedSlots:0,tcString:'private-user-token'})}},
  __AD_BID_CACHE:{site:{snapshot:()=>({siteId:site,runtimeVersion:'3.30.0',mode:'auction-with-cache',maxAgeSeconds:60,policy:{selections:{cache:1,fresh:1}}})}}};
 for(const key of ['fetch','__tcfapi','__gpp','localStorage','sessionStorage'])Object.defineProperty(window,key,{get(){calls.push(key);throw Error('Read-only inspection violated');}});
 let copied;const report=vm.runInNewContext(experimentInspectCommand,{window,document:{scripts:[]},URL,console:{group(){},groupEnd(){},table(){},log(r){logs.push(r);}},copy:s=>copied=s});
 assert.equal(report.runtimeMarkerPresent,true);assert.equal(report.runtimeDiagnostics[0].runtimeEntries,1);assert.equal(report.gamMeasurement[0].key,'VersionId');assert.equal(report.cacheDiagnostics[0].filterChecks.accepted,null);
 assert.equal(window.__AD_AB_DEBUG,report);assert.equal(report.confirmedRuntimeExecutions,null);assert.doesNotMatch(copied,/private-user-token|tessera/i);assert.deepEqual(calls,[]);assert.equal(logs.length,1);
 // The separately named historical command continues to inspect old read-only diagnostics.
 assert.match(historicalExperimentInspectCommand,/__tesseraExperiments/);
});

test('real neutral memory envelopes import with pinned identity and keep unknown coverage; wrong dialect cannot masquerade as either generation',()=>{
 const p=createNeutralLoaderPage(L.renderAbLoader(config),producer).run().drain();assert.equal(p.runtime(p.scripts[0]),true);p.document.currentScript=null;p.scripts[0].onload();
 const value=JSON.parse(JSON.stringify(p.sandbox.__AD_AB_LOADER.measurement()));assert.equal(value.kind,'ad-ab-memory-measurement');assert.equal(validateAbMemoryMeasurement(plan(),value),value);
 const preview=previewAbMemoryMeasurements(plan(),[value]);assert.equal(preview.kind,'ad-ab-memory-preview');assert.deepEqual(preview.assignments,{A:0,B:1});assert.deepEqual(preview.execution.B,{A:0,B:1,none:0});assert.equal(preview.coverage,'unknown');assert.equal(preview.winner,null);assert.equal(preview.revenueReady,false);assert.equal(preview.srm.status,'unavailable');assert.deepEqual(p.touched,[]);
 for(const change of [{kind:'tessera-ab-memory-measurement'},{loader:{...pin,version:'1.2.0'}},{loader:{...pin,sha256:'0'.repeat(64)}}])assert.throws(()=>validateAbMemoryMeasurement(plan(),{...value,...change}),error=>error.status===422);
});
