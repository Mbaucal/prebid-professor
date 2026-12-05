/** Actual versioned loader -> HTTP intake -> real SQLite; no external requests. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import * as current from '../../worker/experiments/ab-loader-1.4.1.mjs';
import * as frozen from '../../worker/experiments/ab-loader-1.4.0.mjs';
import * as uncounted from '../../worker/experiments/ab-loader-1.2.0.mjs';
import {pageCountPage} from '../support/ab-page-count-page.mjs';
import {setup} from '../support/ab-page-count-fixture.mjs';
import {pageCountIntakeResponse} from '../../worker/experiments/ab-page-count-api.mjs';
const registry=JSON.parse(readFileSync(new URL('../../worker/experiments/ab-loader-registry.json',import.meta.url),'utf8'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const terminalEvents=p=>p.measurement().events.filter(row=>row.type==='terminal-failure');
const last=p=>p.requests.at(-1).payload;
async function settle(p){
  // The actual receiver hashes with WebCrypto, so yield real event-loop turns
  // without advancing the page's virtual request/arm deadlines while it works.
  const until=Date.now()+5000;
  do{
    await p.settle();await new Promise(resolve=>setImmediate(resolve));
    const count=p.counting();
    if(count.status==='rejected'||count.status==='acknowledged'&&count.acknowledgedSequence===count.pendingSequence)return;
  }while(Date.now()<until);
  assert.fail('Local intake did not settle: '+JSON.stringify(p.counting()));
}
function block(p,kind){
  const native=p.document.createElement;
  if(kind==='dom')p.document.createElement=()=>{throw Error('Synthetic construction failure');};
  else if(kind==='append')p.document.head.appendChild=()=>{throw Error('Synthetic append failure');};
  else p.document.createElement=function(){
    const element=native.apply(this,arguments);
    Object.defineProperty(element,'src',{set(){throw TypeError('Synthetic Trusted Types src denial');}});
    return element;
  };
}
async function counted(label,{L=current,random=0}={}){
  const f=await setup(label,{loader:{version:L.AB_LOADER_VERSION,sha256:registry[L.AB_LOADER_VERSION].sha256}}),responses=[];
  const send=async payload=>{
    const response=await pageCountIntakeResponse(new Request(f.config.endpoint,{method:'POST',
      headers:{origin:f.origin,'content-type':'text/plain;charset=UTF-8'},body:JSON.stringify(payload)}),f.env,{now:f.now});
    responses.push({sequence:payload.sequence,status:response.status});return response;
  };
  const p=pageCountPage({L,random,ready:false,counting:f.config,origin:f.origin,stamp:f.now,transport:({payload})=>send(payload)});
  return {f,p,responses,send};
}
async function firstFailed(c){
  const {p}=c;await settle(p);assert.equal(p.scripts.length,0);
  assert.equal(last(p).sequence,0);assert.equal(last(p).observations.terminalFailure,false);
  p.flush();await settle(p);p.service.setTargeting('Variant','foreign');await settle(p);p.error();await settle(p);
  assert.equal(terminalEvents(p).length,1,'Historical memory event remains unchanged');
  assert.equal(p.state().attempts.length,1);assert.equal(p.state().attempts[0].eligible,false);
}
function assertCounts(detail,{executed=0,terminal=0}={}){
  assert.equal(detail.totals.A.received,1);assert.equal(detail.totals.B.received,0);
  assert.equal(detail.totals.A.executedA,executed);assert.equal(detail.totals.A.terminalFailure,terminal);
  assert.equal(detail.coverage,'unknown');assert.equal(detail.revenueReady,false);
}

for(const outcome of ['recovered','error','no-start','dom','tt','append'])test('1.4.1 first A failure -> pending second A -> '+outcome+' survives real intake, monotone and reordered receipts',async()=>{
  const c=await counted('terminal_'+outcome.replace('-','_')),{p,f}=c;
  try{
    await firstFailed(c);
    assert.equal(last(p).observations.terminalFailure,false,'A second A remains legally available');
    assert.equal(last(p).observations.executed,null);assertCounts(await f.detail());
    if(['dom','tt','append'].includes(outcome))block(p,outcome);
    p.service.setTargeting('Variant','foreign');await settle(p);
    assert.equal(p.state().attempts.length,2);assert.equal(terminalEvents(p).length,1);
    if(!['dom','tt','append'].includes(outcome)){
      assert.equal(p.state().attempts[1].eligible,true);assert.equal(last(p).observations.terminalFailure,false);
      p.advance(16000);await settle(p);
      assert.equal(p.state().attempts[1].state,'slow');assert.equal(last(p).observations.terminalFailure,false,'Deadline does not retire an eligible arm');
      if(outcome==='recovered'){
        assert.equal(p.load(),true);assert.equal(p.runtime(p.scripts[0]),false);assert.equal(p.runtime(p.scripts[1]),false);
      }else if(outcome==='error')p.error();else p.scripts[1].onload();
      await settle(p);
    }
    const recovered=outcome==='recovered',receipt=last(p);
    assert.equal(receipt.observations.executed,recovered?'A':null);
    assert.equal(receipt.observations.terminalFailure,!recovered);
    assert.equal(terminalEvents(p).length,1,'Final second failure has no second memory event to trigger a wire update');
    assert.equal(p.measurement().events.filter(row=>row.type==='runtime-started').length,Number(recovered));
    assert.equal(p.counting().status,'acknowledged');assert.equal(p.counting().acknowledgedSequence,p.counting().pendingSequence);
    assert(c.responses.every(row=>row.status===200),JSON.stringify(c.responses));
    const expected={executed:Number(recovered),terminal:Number(!recovered)};
    assertCounts(await f.detail(),expected);
    // Newest-first retries still merge with the irreversible SQL max/coalesce rules.
    for(const row of [...p.requests].reverse())assert.equal((await c.send(row.payload)).status,200);
    for(const row of p.requests)assert.equal((await c.send(row.payload)).status,200);
    assertCounts(await f.detail(),expected);
    // Admit the final receipt first in a separate empty database, then older
    // snapshots. The assignment and final outcome still count exactly once.
    const reordered=await setup('reverse_'+outcome.replace('-','_'),{loader:{version:'1.4.1',sha256:registry['1.4.1'].sha256}});
    try{
      for(const row of [...p.requests].reverse())await reordered.receive({...row.payload,collectionId:reordered.config.id,capability:reordered.config.capability});
      assertCounts(await reordered.detail(),expected);
    }finally{reordered.close();}
    const stored=f.sqlite.prepare('SELECT * FROM abpc_pages').all();assert.equal(stored.length,1);
    assert.equal(stored[0].terminal_failure,Number(!recovered));assert.equal(stored[0].executed,recovered?'A':null);
  }finally{f.close();}
});

test('frozen 1.4.0 retains the original 422 and clearing a previously accepted terminal flag still cannot repair SQL',async()=>{
  const c=await counted('frozen_terminal',{L:frozen}),{p,f}=c;
  try{
    await firstFailed(c);assert.equal(last(p).observations.terminalFailure,true);
    p.service.setTargeting('Variant','foreign');assert.equal(p.load(),true);await settle(p);
    assert.equal(p.counting().status,'rejected');assert.equal(p.counting().lastError,'http-422');
    assert.equal(last(p).observations.executed,'A');assert.equal(last(p).observations.terminalFailure,true);
    const corrected={...last(p),observations:{...last(p).observations,terminalFailure:false}};
    assert.equal((await c.send(corrected)).status,409,'An accepted SQL terminal flag cannot be undone by a later receipt');
    assert.equal(f.sqlite.prepare('SELECT terminal_failure FROM abpc_pages').get().terminal_failure,1);
  }finally{f.close();}
});

for(const failedIndex of [0,1])test('1.4.1 a slow eligible A is not terminal when the other legal A fails: '+failedIndex,async()=>{
  const c=await counted('slow_'+failedIndex),{p,f}=c;
  try{
    await settle(p);p.flush();await settle(p);p.advance(8000);await settle(p);p.error(p.scripts[failedIndex]);await settle(p);p.advance(8000);await settle(p);
    assert.equal(p.state().attempts.length,2);assert.equal(last(p).observations.terminalFailure,false);
    assert.equal(p.load(p.scripts[1-failedIndex]),true);await settle(p);
    assert.equal(last(p).observations.executed,'A');assert.equal(last(p).observations.terminalFailure,false);
    assert(c.responses.every(row=>row.status===200));assertCounts(await f.detail(),{executed:1});
  }finally{f.close();}
});

test('1.4.1 an external running runtime retires both eligible candidates without reporting terminal failure',async()=>{
  const c=await counted('external'),{p,f}=c;
  try{
    await settle(p);p.flush();await settle(p);p.advance(8000);p.document.currentScript={src:'https://publisher.example/foreign.js'};
    p.sandbox.__TESSERA_RUNTIME_STARTED={external:true};await settle(p);
    assert.equal(p.state().attempts.length,2);assert(p.state().attempts.every(row=>!row.eligible));
    assert.equal(p.state().runtimeStarted,true);assert.equal(p.state().executionArm,null);
    assert.equal(last(p).observations.terminalFailure,false);assert.equal(last(p).observations.executed,null);
    assert(c.responses.every(row=>row.status===200));assertCounts(await f.detail());
  }finally{f.close();}
});

test('frozen loader hashes and counted configuration schema remain unchanged from the release',()=>{
  assert.equal(hash(frozen.AB_LOADER_TEMPLATE),'9c224503b4b7c80b63ff8b28e5b1816de4f2f9dfb65dd5221eb5b2b728204d21');
  assert.equal(hash(uncounted.AB_LOADER_TEMPLATE),'b9d4fa8a5850c82a740eb7f4ad98bee267749bed81a68b93aca62de2cbcc372d');
  assert.equal(current.AB_LOADER_CONFIG_SCHEMA,frozen.AB_LOADER_CONFIG_SCHEMA);
  assert.equal(hash(current.AB_LOADER_TEMPLATE),registry['1.4.1'].sha256);
});

for(const scenario of ['normal','fallback','slow-first','recovered-control','failed-control'])test('1.4.1 preserves frozen and uncounted native startup, targeting and request behavior: '+scenario,()=>{
  const results=[];
  for(const L of [uncounted,frozen,current]){
    const p=pageCountPage({L,ready:false,random:scenario.includes('control')?0:0xffffffff});p.flush();
    if(scenario==='fallback')p.error();
    if(scenario==='slow-first')p.advance(16000);
    if(scenario.includes('control')){p.service.setTargeting('Variant','foreign');p.error();p.service.setTargeting('Variant','foreign');}
    if(scenario==='failed-control')p.error();else assert.equal(p.load(scenario==='slow-first'?p.scripts[0]:undefined),true);
    p.duplicate();const state=p.state(),memory=p.measurement();delete state.loader;delete state.pageCounting;delete memory.loader;
    results.push({state,memory,armRequests:p.order.filter(row=>row==='arm-requested'),
      targeting:{Variant:p.service.getTargeting('Variant'),VersionId:p.service.getTargeting('VersionId')}});
    if(L===uncounted)assert.equal(p.requests.length,0);
  }
  assert.deepEqual(results[2],results[1]);assert.deepEqual(results[2],results[0]);
});
