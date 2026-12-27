/** Actual frozen loaders in node:vm; DOM/TT callbacks and network are synthetic. */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import * as v110 from '../../worker/experiments/ab-loader-1.1.0.mjs';
import * as v111 from '../../worker/experiments/ab-loader-1.1.1.mjs';
import * as v120 from '../../worker/experiments/ab-loader-1.2.0.mjs';
import * as v130 from '../../worker/experiments/ab-loader-1.3.0.mjs';
import * as v140 from '../../worker/experiments/ab-loader-1.4.0.mjs';
import * as v141 from '../../worker/experiments/ab-loader-1.4.1.mjs';
import {pageCountPage} from '../support/ab-page-count-page.mjs';

const {validateAbMemoryMeasurement:validate,previewAbMemoryMeasurements:preview}=await import(
  process.env.MBA437_MEASUREMENT_MODULE?pathToFileURL(process.env.MBA437_MEASUREMENT_MODULE):new URL('../../worker/experiments/ab-measurement.mjs',import.meta.url));
const registry=JSON.parse(readFileSync(new URL('../../worker/experiments/ab-loader-registry.json',import.meta.url),'utf8'));
const modern=[v111,v120,v140,v141];
const page=(L,options={})=>pageCountPage({L,ready:false,...options});
const events=(p,type)=>p.measurement().events.filter(row=>row.type===type);
function plan(value){return {schemaVersion:1,kind:'tessera-ab-report-plan',id:'abm-'+'d'.repeat(64),site:value.site,experimentId:value.experimentId,testId:value.testId,recordSha256:'f'.repeat(64),zipSha256:'e'.repeat(64),
  loader:value.loader,trafficBPercent:value.trafficBPercent,
  arms:Object.fromEntries(['A','B'].map(side=>[side,{...value.arms[side],runtimeVersion:'3.25.1',runtimeSha256:'b'.repeat(64)}])),prebidSha256:null,
  report:{networkCode:'999',inventoryPath:'/999/count-site/',startDate:'2026-11-27',endDate:'2026-11-28',currency:'EUR',timeZone:'Europe/Belgrade',revenueBasis:'net',revenueMetric:'total'},
  source:{savedPackageScopeVerified:true,gamReportSourceVerified:false},measurement:{collection:'disabled',coverage:'unknown',revenueReady:false},createdAt:'2026-11-29T12:00:00.000Z',createdBy:'qa@example.invalid'};}
function accepted(p){const value=p.measurement();assert.equal(validate(plan(value),value),value);return value;}
function blockedSetup(p,kind,which=()=>true){
  let calls=0;
  if(kind==='dom'){
    const native=p.document.createElement;
    p.document.createElement=function(){if(which(++calls))throw Error('Synthetic DOM construction failure');return native.apply(this,arguments);};
  }else if(kind==='tt'){
    const native=p.document.createElement;
    p.document.createElement=function(){
      const script=native.apply(this,arguments);let url;
      // Exercise the src assignment boundary even when an earlier attempt has
      // already cached its private Trusted Types policy.
      Object.defineProperty(script,'src',{get(){return url;},set(value){if(which(++calls))throw TypeError('Synthetic Trusted Types denial');url=value;}});
      return script;
    };
  }
  else{
    const native=p.document.head.appendChild;
    p.document.head.appendChild=function(){if(which(++calls))throw Error('Synthetic append failure');return native.apply(this,arguments);};
  }
}
const each=(name,run)=>{for(const L of modern)test(L.AB_LOADER_VERSION+': '+name,()=>run(L));};

for(const L of [v110,...modern])test(L.AB_LOADER_VERSION+': actual registered success retains its precise memory schema and pin',()=>{
  assert.equal(createHash('sha256').update(L.AB_LOADER_TEMPLATE).digest('hex'),registry[L.AB_LOADER_VERSION].sha256);
  const p=page(L);p.flush();p.load();const value=accepted(p);
  assert.equal(value.schemaVersion,L===v110?1:2);assert.equal(value.assignment.variant,'B');
  const result=preview(plan(value),[value]);assert.equal(result.execution.B.B,1);assert.equal(result.revenueReady,false);assert.equal(result.winner,null);
});

for(const kind of ['dom','tt']){
  each(kind+' failures before both requests consume exactly two attempts and can terminate',L=>{
    for(const random of [0,0xffffffff]){
      const p=page(L,{random});blockedSetup(p,kind);p.flush();const value=accepted(p);
      assert.equal(events(p,'script-requested').length,0);assert.equal(events(p,'arm-failed').length,2);
      assert.equal(events(p,'terminal-failure').length,1);assert.equal(value.assignment.variant,random?'B':'A');
      assert.equal(value.events.at(-1).arm,'A');assert.equal(p.scripts.length,0);assert.equal(p.state().executionArm,null);
    }
  });
  each(kind+' failure of B before request allows a real control fallback',L=>{
    const p=page(L);blockedSetup(p,kind,n=>n===1);p.flush();assert.equal(p.scripts.length,1);p.load();const value=accepted(p);
    assert.deepEqual(events(p,'script-requested').map(row=>row.arm),['A']);assert.equal(value.assignment.variant,'B');
    const result=preview(plan(value),[value]);assert.equal(result.execution.B.A,1);assert.equal(result.fallbacks.B,1);
  });
  each(kind+' failure of first A before request permits one A retry, never a B fallback',L=>{
    const p=page(L,{random:0});blockedSetup(p,kind,n=>n===1);p.flush();p.load();const value=accepted(p);
    assert.equal(value.assignment.variant,'A');assert.equal(events(p,'control-retry').length,1);assert.equal(events(p,'fallback').length,0);
    assert.equal(preview(plan(value),[value]).execution.A.A,1);
  });
  each(kind+' failure constructing control after B deadline does not invalidate the pending B',L=>{
    const p=page(L);p.flush();const b=p.scripts[0];blockedSetup(p,kind);p.advance(8000);accepted(p);
    assert.equal(events(p,'arm-failed').at(-1).arm,'A');assert.equal(events(p,'arm-failed').at(-1).reason,kind==='tt'?'trusted-types-blocked':'error');
    assert.equal(p.load(b),true);const value=accepted(p);
    assert.equal(events(p,'fallback-requested').length,1);assert.equal(events(p,'fallback').length,0);
    assert.equal(events(p,'terminal-failure').length,0);assert.equal(preview(plan(value),[value]).execution.B.B,1);
  });
  each(kind+' failure constructing A retry leaves the first timed-out A eligible',L=>{
    const p=page(L,{random:0});p.flush();const a=p.scripts[0];blockedSetup(p,kind);p.advance(8000);accepted(p);
    assert.equal(events(p,'arm-failed').at(-1).reason,kind==='tt'?'trusted-types-blocked':'error');
    assert.equal(p.load(a),true);accepted(p);assert.equal(events(p,'runtime-started').length,1);assert.equal(events(p,'fallback').length,0);
  });
  each(kind+' setup failure under forced or pre-assignment excluded traffic is terminal but never assigned',L=>{
    // Establish the browser restriction before executing the unchanged rendered
    // loader; pre-assignment exclusions can insert A without waiting for GPT.
    const setup=kind==='dom'?"document.createElement=function(){throw Error('Synthetic DOM denial');};\n":
      "window.trustedTypes={createPolicy:function(){return {createScriptURL:function(){throw TypeError('Synthetic TT denial');}};}};\n";
    const harness={...L,renderAbLoader(config){return setup+L.renderAbLoader(config);}};
    for(const options of [{search:'?tessera_ab=B'},{keywords:{Variant:'foreign'}},{crypto:false}]){
      const p=page(harness,options);p.flush();const value=accepted(p);
      assert.equal(value.assignment,null);assert.equal(events(p,'script-requested').length,0);
      assert.equal(events(p,'arm-failed').length,1);assert.equal(events(p,'terminal-failure').length,1);
      assert.deepEqual(preview(plan(value),[value]).assignments,{A:0,B:0});
    }
  });
}

each('post-request append failures and onload-without-start failures remain distinct from construction failures',L=>{
  const p=page(L);blockedSetup(p,'append',n=>n===1);p.flush();p.load();accepted(p);
  assert.deepEqual(events(p,'script-requested').map(row=>row.arm),['B','A']);assert.equal(events(p,'arm-failed')[0].reason,'error');
  const loaded=page(L);loaded.flush();loaded.scripts[0].onload();loaded.load();accepted(loaded);
  assert.equal(events(loaded,'arm-failed')[0].reason,'no-start');
});

each('either same-arm A attempt may fail while the other crosses a deadline and wins',L=>{
  for(const failedIndex of [0,1]){
    const p=page(L,{random:0});p.flush();p.advance(8000);p.error(p.scripts[failedIndex]);p.advance(8000);accepted(p);
    assert.equal(p.load(p.scripts[1-failedIndex]),true);const value=accepted(p);
    assert.equal(preview(plan(value),[value]).execution.A.A,1);assert.equal(events(p,'runtime-started').length,1);
  }
});

each('exclusion may select A before the first B request without a fallback-requested event',L=>{
  const p=page(L);p.sandbox.adsKeywords={Variant:'foreign'};p.flush();p.load();const value=accepted(p);
  assert.deepEqual(events(p,'script-requested').map(row=>row.arm),['A']);assert.equal(events(p,'fallback-requested').length,0);
  assert.equal(events(p,'fallback').length,1);assert.equal(value.assignment.variant,'B');
  assert.equal(preview(plan(value),[value]).exclusions.afterAssignment,1);
});

each('forced and pre-assignment excluded traffic is not converted into randomized assignments',L=>{
  for(const options of [{search:'?tessera_ab=B'},{keywords:{Variant:'foreign'}},{crypto:false}]){
    const p=page(L,options);p.flush();p.load();const value=accepted(p);assert.equal(value.assignment,null);
    assert.deepEqual(preview(plan(value),[value]).assignments,{A:0,B:0});
  }
});

each('a foreign runtime retires candidates without inventing a terminal failure',L=>{
  const p=page(L);p.flush();p.document.currentScript={src:'https://publisher.example/foreign.js'};
  p.sandbox.__TESSERA_RUNTIME_STARTED={external:true};const value=accepted(p);
  assert.equal(p.state().executionArm,null);assert.equal(events(p,'terminal-failure').length,0);
  assert.equal(events(p,'exclusion').at(-1).reason,'existing-runtime-conflict');
  const forged=structuredClone(value);append(forged,{type:'terminal-failure',arm:'B',reason:'existing-runtime-conflict'});
  assert.throws(()=>validate(plan(forged),forged),/terminal failure/);
});

each('a load without startup must fail as no-start, not a later network error',L=>{
  const p=page(L);p.flush();p.scripts[0].onload();accepted(p);
  const value=p.measurement(),failed=value.events.findIndex(row=>row.type==='arm-failed');
  assert.equal(value.events[failed].reason,'no-start');value.events=value.events.slice(0,failed);
  append(value,{type:'arm-failed',arm:'B',reason:'error'});
  assert.throws(()=>validate(plan(value),value),/eligible attempt/);
});

for(const conflict of ['set','clear'])for(const failure of ['error','no-start'])each('repeated '+conflict+' conflict can recover the second A after historical '+failure,L=>{
  const p=page(L,{random:0});p.flush();
  const exclude=()=>conflict==='set'?p.service.setTargeting('Variant','foreign'):p.service.clearTargeting();
  exclude();if(failure==='error')p.error();else p.scripts[0].onload();
  const first=accepted(p);assert.equal(preview(plan(first),[first]).terminalFailures,1);
  exclude();const pending=accepted(p);
  assert.equal(p.scripts.length,2);assert.equal(events(p,'exclusion').length,1,'The frozen loader suppresses the repeated reason');
  assert.equal(events(p,'terminal-failure').length,1);assert.equal(preview(plan(pending),[pending]).terminalFailures,0);
  const noConflict=structuredClone(pending);noConflict.events=noConflict.events.filter(row=>row.type!=='exclusion');noConflict.events.forEach((row,i)=>row.seq=i+1);
  assert.throws(()=>validate(plan(noConflict),noConflict),/two-attempt/);
  p.load();const recovered=accepted(p),result=preview(plan(recovered),[first,pending,recovered]);
  assert.equal(result.terminalFailures,0);assert.equal(result.execution.A.A,1);assert.deepEqual(result.assignments,{A:1,B:0});
  assert.equal(result.revenueReady,false);assert.equal(result.winner,null);
});

for(const failure of ['error','no-start','dom','tt'])each('second A '+failure+' after conflict recovery is finally failed without a second terminal row',L=>{
  const p=page(L,{random:0});p.flush();p.service.setTargeting('Variant','foreign');p.error();
  if(failure==='dom'||failure==='tt')blockedSetup(p,failure);
  p.service.setTargeting('Variant','foreign');
  if(failure==='error')p.error();else if(failure==='no-start')p.scripts.at(-1).onload();
  const value=accepted(p);assert.equal(events(p,'terminal-failure').length,1);
  assert.equal(preview(plan(value),[value]).terminalFailures,1);
  forged(p,v=>append(v,{type:'script-requested',arm:'A'}),/two-attempt/);
  forged(p,v=>append(v,{type:'terminal-failure',arm:'A',reason:failure==='tt'?'trusted-types-blocked':failure==='no-start'?'no-start':'error'}),/terminal failure/);
});

each('an observable post-assignment conflict can recover first A while retaining original B',L=>{
  const p=page(L),native=p.service.setTargeting;
  p.service.setTargeting=function(key,value){if(key==='TestId'||key==='VersionId')throw Error('Synthetic label failure');return native.call(this,key,value);};
  p.flush();p.error();p.service.setTargeting('Variant','foreign');const pending=accepted(p);
  assert.equal(p.scripts.length,2);assert.equal(preview(plan(pending),[pending]).terminalFailures,0);
  p.load();const value=accepted(p),result=preview(plan(value),[value]);
  assert.equal(value.assignment.variant,'B');assert.equal(result.execution.B.A,1);assert.equal(result.fallbacks.B,1);assert.equal(result.terminalFailures,0);
});

function append(value,...rows){for(const row of rows)value.events.push({seq:value.events.length+1,at:value.createdAt,...row});return value;}
function forged(p,change,pattern){const value=structuredClone(p.measurement());change(value);value.events.forEach((row,i)=>row.seq=i+1);assert.throws(()=>validate(plan(value),value),pattern);}

each('malformed histories cannot invent a third attempt, unauthorized retry, failure, load or execution',L=>{
  const failed=page(L);blockedSetup(failed,'dom');failed.flush();accepted(failed);
  forged(failed,value=>{value.events.pop();append(value,{type:'arm-failed',arm:'A',reason:'error'});},/eligible attempt/);
  const pending=page(L);pending.flush();
  forged(pending,value=>append(value,{type:'arm-failed',arm:'B',reason:'no-start'}),/eligible attempt/);
  forged(pending,value=>append(value,{type:'arm-failed',arm:'B',reason:'trusted-types-blocked'}),/eligible attempt/);
  forged(pending,value=>append(value,{type:'script-requested',arm:'A'}),/two-attempt/);
  const retry=page(L,{random:0});retry.flush();
  forged(retry,value=>append(value,{type:'script-requested',arm:'A'}),/two-attempt/);
  const afterFailure=page(L);afterFailure.flush();afterFailure.error();
  forged(afterFailure,value=>append(value,{type:'script-loaded',arm:'B'}),/two-attempt/);
  forged(afterFailure,value=>append(value,{type:'runtime-started',arm:'B'}),/after failure/);
  forged(afterFailure,value=>{value.events.find(row=>row.type==='fallback-requested').type='control-retry';value.events.find(row=>row.type==='control-retry').arm='A';delete value.events.find(row=>row.type==='control-retry').fromArm;delete value.events.find(row=>row.type==='control-retry').toArm;},/two-attempt/);
  const controlFailed=page(L);controlFailed.flush();blockedSetup(controlFailed,'tt');controlFailed.advance(8000);
  forged(controlFailed,value=>append(value,{type:'terminal-failure',arm:'A',reason:'trusted-types-blocked'}),/pending arm/);
  const started=page(L);started.flush();started.load();
  forged(started,value=>append(value,{type:'runtime-started',arm:'A'}),/after failure/);
  forged(started,value=>append(value,{type:'arm-failed',arm:'B',reason:'error'}),/eligible attempt/);
  forged(started,value=>append(value,{type:'script-requested',arm:'A'}),/two-attempt/);
});

test('1.3.0 actually exports snapshot only; unsupported versions or forged pins cannot invent a memory contract',()=>{
  const seed=page(v120),config=structuredClone(seed.config);delete config.site;
  config.schema=v130.AB_LOADER_CONFIG_SCHEMA;config.loader={version:'1.3.0',sha256:registry['1.3.0'].sha256};
  for(const arm of Object.values(config.arms)){arm.release=arm.release.replace('builtin-release-','original-source-');arm.path='r/'+arm.release+'/ads.js';}
  const values=new Map(),scripts=[],sandbox={window:null,document:{currentScript:{src:'https://publisher.example/ads.js'},head:{appendChild(script){scripts.push(script);}},createElement(){return {setAttribute(){}};}},
    URL,location:{search:''},crypto:{getRandomValues(a){a[0]=0xffffffff;return a;}},googletag:{cmd:{push(fn){fn();}},pubads(){return {getTargeting:k=>values.get(k)??[],setTargeting(k,v){values.set(k,[v]);},clearTargeting(k){values.delete(k);}};}}};
  sandbox.window=sandbox;vm.createContext(sandbox);vm.runInContext(v130.renderAbLoader(config),sandbox);
  assert.equal(scripts.length,1);assert.equal(sandbox.__tesseraAbLoader.snapshot().loader,'1.3.0');assert.equal(sandbox.__tesseraAbLoader.measurement,undefined);assert.equal(sandbox.AdVariant.measurement,undefined);
  const source=seed.measurement();
  for(const version of ['1.0.2','1.3.0','999.99.99']){
    const value=structuredClone(source);value.loader={version,sha256:registry[version]?.sha256??'e'.repeat(64)};
    assert.throws(()=>validate(plan(value),value),/unsupported/);
  }
  for(const version of ['1.6.0','1.6.1','1.6.2','1.6.3']){
    const forged=structuredClone(source);forged.loader={version,sha256:registry[version].sha256};
    assert.throws(()=>validate(plan(forged),forged),/complete memory measurement export/);
  }
  const value=structuredClone(source);value.loader.sha256='e'.repeat(64);assert.throws(()=>validate(plan(value),value),/unsupported/);
});
