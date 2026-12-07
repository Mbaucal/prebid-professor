import test from 'node:test';
import assert from 'node:assert/strict';
import {createTesseraPlacementSignals} from '../../worker/runtime-329/browser-placement-signals.mjs';

function harness({positions=[],placements=[{code:'P1',physicalId:'P1',path:'/123/site/P1'}],config,width=1440}={}) {
  const slots=Object.create(null);
  for(const plan of placements)slots[plan.code]={getSlotElementId:()=>plan.physicalId,getAdUnitPath:()=>plan.path};
  const win={innerWidth:width,pbjs:{getConfig:()=>config}};
  const api=createTesseraPlacementSignals(win,{positions,placements},{slot:code=>slots[code]});
  return {api,slots,win};
}
const unit=code=>({code,mediaTypes:{banner:{sizes:[[300,250]]}},bids:[{bidder:'openx',params:{unit:'exact-id'}}]});

test('default unknown position is omitted, while automatic identity uses the actual owned GPT slot',()=>{
  const h=harness(),before=unit('P1'),after=h.api.decorate(before);
  assert.equal(after.mediaTypes.banner.pos,undefined);
  assert.equal(after.ortb2Imp.ext.gpid,'/123/site/P1');
  assert.deepEqual(after.ortb2Imp.ext.data.adserver,{name:'gam',adslot:'/123/site/P1'});
  assert.equal(before.ortb2Imp,undefined);assert.equal(after.bids,before.bids);
});
test('explicit device zero overrides the saved default and never creates a guessed position',()=>{
  const h=harness({positions:[{code:'P1',pos:1,devices:{mobile:0,tablet:3}}]});
  assert.equal(h.api.decorate(unit('P1')).mediaTypes.banner.pos,1);
  h.win.innerWidth=800;assert.equal(h.api.decorate(unit('P1')).mediaTypes.banner.pos,3);
  h.win.innerWidth=390;assert.equal(h.api.decorate(unit('P1')).mediaTypes.banner.pos,undefined);
  assert.equal(h.api.ownedContext('P1').pos,0);
});
test('publisher banner/ORTB positions and GPID have priority over saved settings',()=>{
  const h=harness({positions:[{code:'P1',pos:6,devices:{},gpid:'manual'}]});
  const before=unit('P1');before.mediaTypes.banner.pos=3;
  before.ortb2Imp={banner:{pos:1},ext:{gpid:'publisher',data:{adserver:{name:'custom',adslot:'custom-slot'},other:['preserved']},extra:{v:1}}};
  const after=h.api.decorate(before);
  assert.equal(after,before);assert.equal(after.ortb2Imp.ext.gpid,'publisher');assert.equal(after.mediaTypes.banner.pos,3);
});
test('only touched branches are copied and unrelated FPD and bidder identities remain intact',()=>{
  const h=harness({positions:[{code:'P1',pos:1,devices:{},gpid:'manual'}]});
  const before=unit('P1'),marker={foo:'bar'};before.ortb2Imp={ext:{data:{custom:marker},deal:{id:'deal'}}};
  const after=h.api.decorate(before);
  assert.notEqual(after,before);assert.notEqual(after.mediaTypes,before.mediaTypes);assert.notEqual(after.ortb2Imp.ext,before.ortb2Imp.ext);
  assert.equal(after.ortb2Imp.ext.data.custom,marker);assert.equal(after.ortb2Imp.ext.deal,before.ortb2Imp.ext.deal);
  assert.equal(before.mediaTypes.banner.pos,undefined);assert.equal(before.ortb2Imp.ext.gpid,undefined);
  assert.equal(after.ortb2Imp.ext.gpid,'manual');assert.equal(after.bids[0].params.unit,'exact-id');
});
test('all compiled duplicate paths receive stable physical suffixes before lazy slots exist',()=>{
  const h=harness({placements:[{code:'P1',physicalId:'P1',path:'/123/shared'},{code:'P2',physicalId:'P2',path:'/123/shared'}]});
  delete h.slots.P2;
  assert.equal(h.api.decorate(unit('P1')).ortb2Imp.ext.gpid,'/123/shared#P1');
  h.slots.foreign={getSlotElementId:()=> 'foreign',getAdUnitPath:()=> '/123/shared'};
  assert.equal(h.api.decorate(unit('P1')).ortb2Imp.ext.gpid,'/123/shared#P1');
});
test('foreign late GPT slots do not alter a compiled unique GPID',()=>{
  const h=harness();const first=h.api.decorate(unit('P1')).ortb2Imp.ext.gpid;
  h.slots.foreign={getSlotElementId:()=> 'foreign',getAdUnitPath:()=> '/123/site/P1'};
  assert.equal(h.api.decorate(unit('P1')).ortb2Imp.ext.gpid,first);
});
test('MCM paths stay complete by default, and explicit normalization also considers every compiled path',()=>{
  const plans=[{code:'P1',physicalId:'P1',path:'/123,456/shared'},{code:'P2',physicalId:'P2',path:'/123,789/shared'}];
  const whole=harness({placements:plans});assert.equal(whole.api.decorate(unit('P1')).ortb2Imp.ext.gpid,'/123,456/shared');
  const normalized=harness({placements:plans,config:{mcmEnabled:true}}),after=normalized.api.decorate(unit('P1'));
  assert.equal(after.ortb2Imp.ext.gpid,'/123/shared#P1');assert.equal(after.ortb2Imp.ext.data.adserver.adslot,'/123/shared');
});
test('custom native callback is never called or bypassed by automatic GPID',()=>{
  let calls=0;const custom=()=>{calls++;return 'custom-result';};
  const h=harness({config:{customPreAuction:custom}}),after=h.api.decorate(unit('P1'));
  assert.equal(after.ortb2Imp.ext.gpid,undefined);assert.equal(after.ortb2Imp.ext.data.adserver.adslot,'/123/site/P1');
  assert.equal(calls,0);assert.equal(h.api.ownedContext('P1').custom,custom);
});
test('explicit disabled module permits only explicit identity and leaves position independent',()=>{
  const h=harness({config:{enabled:false},positions:[{code:'P1',pos:5,devices:{}}]}),before=unit('P1'),after=h.api.decorate(before);
  assert.equal(after.mediaTypes.banner.pos,5);assert.equal(after.ortb2Imp,undefined);
  const manual=harness({config:{enabled:false},positions:[{code:'P1',pos:0,devices:{},gpid:'manual'}]});
  assert.deepEqual(manual.api.decorate(unit('P1')).ortb2Imp,{ext:{gpid:'manual'}});
});
test('TakeOver identity uses its explicit physical GPT slot without changing logical rules code',()=>{
  const h=harness({placements:[{code:'Overlay',physicalId:'adsx-takeover-slot',path:'/123/site/Overlay'}]});
  const slot=h.slots.Overlay;delete h.slots.Overlay;
  const after=h.api.decorate(unit('Overlay'),slot);assert.equal(after.code,'Overlay');assert.equal(after.ortb2Imp.ext.gpid,'/123/site/Overlay');
  assert.equal(h.api.ownedContext('Overlay',slot).id,'adsx-takeover-slot');
});
test('prototype-shaped and Unicode/punctuation GAM codes remain ordinary own identities',()=>{
  for(const code of ['__proto__','constructor','toString','1.a/Ž']){
    const h=harness({placements:[{code,physicalId:code,path:'/123/site/'+code}],positions:[{code,pos:3,devices:{}}]});
    const after=h.api.decorate(unit(code));assert.equal(after.mediaTypes.banner.pos,3);assert.equal(after.ortb2Imp.ext.gpid,'/123/site/'+code);
  }
});
test('publisher accessors are not invoked and a failed decoration preserves the exact original unit',()=>{
  const h=harness({positions:[{code:'P1',pos:1,devices:{}}]}),before=unit('P1');let calls=0;
  before.ortb2Imp={ext:{}};Object.defineProperty(before.ortb2Imp.ext,'gpid',{get(){calls++;return 'secret';},enumerable:true});
  assert.equal(h.api.decorate(before),before);assert.equal(calls,0);assert.equal(h.api.snapshot().unavailable,1);
});
test('config failure and mismatched actual GPT identity do not invent a placement',()=>{
  const h=harness();h.win.pbjs.getConfig=()=>{throw Error('unavailable');};const before=unit('P1');assert.equal(h.api.decorate(before),before);assert.equal(h.api.ownedContext('P1'),null);
  const changed=harness();changed.slots.P1.getAdUnitPath=()=>'/123/other';assert.equal(changed.api.decorate(before),before);assert.equal(changed.api.ownedContext('P1'),null);
});
test('owned context and diagnostic snapshots are detached and carry no request/user IDs',()=>{
  const h=harness({positions:[{code:'P1',pos:1,devices:{mobile:3}}]});h.api.decorate(unit('P1'));
  const stamp=h.api.ownedContext('P1');h.win.innerWidth=390;const next=h.api.ownedContext('P1');assert.equal(stamp.pos,1);assert.equal(next.pos,3);assert.notEqual(stamp,next);
  const snapshot=h.api.snapshot();snapshot.positions[0].gpid='changed';assert.equal(h.api.snapshot().positions[0].gpid,'/123/site/P1');
  assert(!JSON.stringify(snapshot).includes('auctionId'));assert(!JSON.stringify(snapshot).includes('source.tid'));
});
test('owned cache stamp distinguishes MCM and custom-policy changes without rewriting its earlier value',()=>{
  const config={},h=harness({config,placements:[{code:'P1',physicalId:'P1',path:'/123,456/site/P1'}]});
  const original=h.api.ownedContext('P1');assert.equal(original.mode,'auto');assert.equal(original.mcm,false);
  config.mcmEnabled=true;const normalized=h.api.ownedContext('P1');
  assert.equal(normalized.path,original.path);assert.equal(normalized.gpid,null);assert.equal(normalized.mcm,true);assert.equal(original.mcm,false);
  const callback=()=> 'publisher';config.customPreAuction=callback;const delegated=h.api.ownedContext('P1');
  assert.equal(delegated.mode,'custom');assert.equal(delegated.custom,callback);assert.equal(normalized.custom,null);
  config.enabled=false;assert.equal(h.api.ownedContext('P1').mode,'disabled');
});

test('native useDefaultPreAuction false omits automatic GPID, preserves metadata and explicit overrides',()=>{
  const h=harness({config:{enabled:true,useDefaultPreAuction:false}}),before=h.api.ownedContext('P1'),after=h.api.decorate(unit('P1'));
  assert.equal(after.ortb2Imp.ext.gpid,undefined);assert.deepEqual(after.ortb2Imp.ext.data.adserver,{name:'gam',adslot:'/123/site/P1'});assert.equal(before.mode,'no-default');
  const publisher=unit('P1');publisher.ortb2Imp={ext:{gpid:'publisher'}};assert.equal(h.api.decorate(publisher).ortb2Imp.ext.gpid,'publisher');
  const manual=harness({config:{useDefaultPreAuction:false},positions:[{code:'P1',pos:0,devices:{},gpid:'manual'}]});assert.equal(manual.api.decorate(unit('P1')).ortb2Imp.ext.gpid,'manual');
  h.win.pbjs.getConfig=()=>({enabled:true});assert.equal(h.api.ownedContext('P1').mode,'auto');assert.equal(before.mode,'no-default');
});
