import test from 'node:test';
import assert from 'node:assert/strict';
import {createDynamicFloorsController} from '../../worker/runtime-332/browser-dynamic-floors.mjs';
import {previewInput} from '../../worker/runtime-332/snapshot.mjs';
import {descriptor} from '../../.generated/runtime-332-manifest.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

test('case-colliding inventory cannot borrow another position floor across separate natural requests',async()=>{
  const calls=[],nativeModel={enabled:true,currency:'EUR',floorMin:0.04,enforcement:{enforceJS:true,floorDeals:false},
    data:{currency:'EUR',schema:{fields:['mediaType','size'],delimiter:'|'},values:{'*|*':0.1}}};
  const time=Date.UTC(2026,11,9,10),remote={schemaVersion:1,siteId:'case-site',modelVersion:'case_1',
    issuedAt:new Date(time-1000).toISOString(),expiresAt:new Date(time+3600000).toISOString(),currency:'EUR',
    schema:{fields:['adUnitCode','mediaType','size'],delimiter:'|'},values:{'*|*|*':0.2,'P1|banner|300x250':5}};
  class Clock extends Date{static now(){return time;}}
  let current;
  const win={Date:Clock,performance:{now:()=>0},navigator:{userAgent:'Desktop'},URL,TextDecoder,AbortController,
    setTimeout,clearTimeout,addEventListener(){},removeEventListener(){},
    fetch:async()=>{calls.push('model');return new Response(JSON.stringify(remote),{headers:{'content-type':'application/json'}});}};
  const pb={version:'11.34.0',getConfig:()=>current};
  const owner=createDynamicFloorsController(win,{enabled:true,siteId:'case-site',endpoint:'https://synthetic.invalid/model.json',
    allowedCodes:['P1','p1']},()=>({ready:true,epoch:1}));
  try{
    const original=structuredClone(nativeModel);
    const configured=owner.configuration(pb,{floors:nativeModel});current=configured.floors;
    assert.deepEqual(current,original,'the native manual model must remain configured');
    const first=[{code:'P1',mediaTypes:{banner:{sizes:[[300,250]]}},bids:[]}];
    assert.equal(owner.prepare(first,'first-upper'),first);
    await new Promise(resolve=>setImmediate(resolve));
    const later=[{code:'p1',mediaTypes:{banner:{sizes:[[300,250]]}},bids:[]}];
    assert.equal(owner.prepare(later,'later-lower'),later);
    assert.equal(Object.hasOwn(later[0],'floors'),false,'uppercase P1 remote prices must not be attached to lowercase p1');
    assert.deepEqual(current,original);assert.deepEqual(calls,[]);
    assert.equal(owner.snapshot().configured,false);
  }finally{owner.stop();}
});

test('saved ON rejects case-colliding positions even when initial and lazy requests would be separate; OFF is preserved',()=>{
  const snapshot=bidCacheSite(),p1=snapshot.units.find(unit=>unit.code==='P1');
  p1.type='ATF';snapshot.units.push({...p1,code:'p1',type:'BTF',sort_order:2});
  const config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.floors={enabled:true,currency:'EUR',hardFloor:0.04,bidderFloors:{},rules:{}};
  config.runtimeControls.dynamicFloors={enabled:true,endpoint:'https://synthetic.invalid/model.json'};
  snapshot.config.config_json=JSON.stringify(config);
  const before=structuredClone(snapshot);
  assert.throws(()=>previewInput(snapshot,descriptor,'20261209_100000'),/case|ambiguous|unique/i);
  assert.deepEqual(snapshot,before);
  config.runtimeControls.dynamicFloors.enabled=false;snapshot.config.config_json=JSON.stringify(config);
  const input=previewInput(snapshot,descriptor,'20261209_100000');
  assert(input.core.explicitUnits.some(unit=>unit.id==='P1'));
  assert(input.core.explicitUnits.some(unit=>unit.id==='p1'));
});
