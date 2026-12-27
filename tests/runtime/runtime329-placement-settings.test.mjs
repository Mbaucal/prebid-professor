import test from 'node:test';
import assert from 'node:assert/strict';
import {PLACEMENT_POSITION_VALUES,normalizePlacementSignal,normalizePlacementSignals,placementSignalsEntries} from '../../shared/placement-signals/settings-v1.mjs';

test('placement defaults are honest unknown, device zero is explicit and automatic GPID is absent',()=>{
 assert.deepEqual(PLACEMENT_POSITION_VALUES,[0,1,3,4,5,6,7]);
 assert.deepEqual(normalizePlacementSignal(),{pos:0,devices:{}});
 assert.equal(Object.keys(normalizePlacementSignals({schemaVersion:1,units:{Billboard:{pos:0,devices:{}}}}).units).length,0);
 const signal=normalizePlacementSignal({pos:1,devices:{mobile:0},gpid:' /123/Exact-Publisher-ID '});
 assert.deepEqual(signal,{pos:1,devices:{mobile:0},gpid:' /123/Exact-Publisher-ID '});
 assert(!Object.hasOwn(signal.devices,'tablet'));
 const cleared=normalizePlacementSignal({pos:1,devices:{mobile:0}});
 assert(!Object.hasOwn(cleared,'gpid'));
});

test('explicit invalid placement fields are rejected rather than reset to unknown',()=>{
 for(const value of [null,[],true,'1',{pos:'1'},{pos:2},{pos:-1},{pos:1.5},{pos:NaN},{devices:null},{devices:{phone:1}},{devices:{desktop:'1'}},{devices:{mobile:null}},{gpid:''},{gpid:'  '},{gpid:'x'.repeat(513)},{gpid:'x\ny'},{unknown:true}]) {
  assert.throws(()=>normalizePlacementSignal(value),JSON.stringify(value));
 }
 for(const value of [null,{}, {units:{}},{schemaVersion:2,units:{}},{schemaVersion:1,units:[]},{schemaVersion:1,units:{},extra:true},{schemaVersion:1,units:{Missing:{pos:1}}},{schemaVersion:1,units:{'/invalid':{pos:1}}}]) {
  assert.throws(()=>normalizePlacementSignals(value,[{code:'Billboard'}]),JSON.stringify(value));
 }
});

test('exact GAM codes remain own dictionary entries without prototype mutation or hidden accessors',()=>{
 const before=Object.getOwnPropertyDescriptors(Object.prototype);
 for(const code of ['__proto__','constructor','prototype','toString','Site/Display']) {
  const input=JSON.parse('{"schemaVersion":1,"units":{'+JSON.stringify(code)+':{"pos":1,"devices":{"mobile":0}}}}');
  const normalized=normalizePlacementSignals(input,[{code}]);
  assert.equal(Object.getPrototypeOf(normalized.units),null);
  assert(Object.hasOwn(normalized.units,code));
  assert.equal(normalized.units[code].devices.mobile,0);
  assert.deepEqual(placementSignalsEntries(input,[{code}]),[{code,pos:1,devices:{mobile:0}}]);
 }
 let invoked=false;const accessor={};Object.defineProperty(accessor,'pos',{get(){invoked=true;return 1;}});
 assert.throws(()=>normalizePlacementSignal(accessor));assert.equal(invoked,false);
 assert.throws(()=>normalizePlacementSignal(Object.create({pos:1})));
 assert.throws(()=>normalizePlacementSignal({[Symbol('extra')]:1}));
 assert.deepEqual(Object.getOwnPropertyDescriptors(Object.prototype),before);
});
