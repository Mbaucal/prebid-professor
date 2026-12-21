// Real HTTP handlers, SQLite/CAS/audit and explicit development catalog.
// Native-byte readiness is separately tested; these are intent-save checks.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHtml341ControlsStore} from '../support/html341-controls-store.mjs';
const stores=[];test.afterEach(()=>{while(stores.length)stores.pop().close();});
function store(options){const f=createHtml341ControlsStore(options);stores.push(f);return f;}
async function payload(f){const response=await f.read();assert.equal(response.status,200);return response.json();}

for(const enablePrebid of [false,true])test('341 '+(enablePrebid?'pending ON':'OFF')+' saves typed requested controls without requiring or adopting SDK proof',async()=>{
  const f=store({enablePrebid}),before=f.readConfig(),value=await payload(f);
  for(const name of ['bidViewability','dynamicFloors','keywordGate']) {
    assert.equal(value[name+'Availability'].editable,true);assert.equal(value[name+'Availability'].eligible,false);
    assert.equal(value[name+'Availability'].status,enablePrebid?'setup-required':'inactive');
  }
  value.controls.bidViewability={enabled:true,firePixels:true};
  value.controls.dynamicFloors={enabled:true,endpoint:'https://publisher.fixture.invalid/updated.json'};
  value.controls.keywordGate={enabled:true,key:'audience',values:['new'],pauseRefresh:true};
  const response=await f.save(value.controls);assert.equal(response.status,200,await response.clone().text());
  const saved=f.readConfig();assert.deepEqual(saved.builtinRuntimeSelection,before.builtinRuntimeSelection);
  assert.deepEqual(saved.runtimeControls.bidViewability,value.controls.bidViewability);
  assert.deepEqual(saved.runtimeControls.dynamicFloors,value.controls.dynamicFloors);
  assert.deepEqual(saved.runtimeControls.keywordGate,value.controls.keywordGate);
  assert.equal(saved.runtimeControls.floors.enabled,false);assert.equal(saved.runtimeControls.floors.currency,'GBP');
  assert(!Object.hasOwn(saved,'userSync'));assert.equal(saved.unchangedFalse,false);assert.deepEqual(saved.unchanged,before.unchanged);
  assert.equal(f.reads(),0);assert.equal(f.log.puts.length,0);
  assert.equal(f.sqlite.prepare('SELECT actor FROM audit_log ORDER BY rowid DESC LIMIT 1').get().actor,'operator@fixture.invalid');
});

test('unrelated 341 controls save keeps absent and malformed unedited requested fields exactly',async()=>{
  for(const options of [{omitAll:true},{invalidFeedback:true},{userSync:false}]) {
    const f=store(options),before=f.readConfig(),value=await payload(f);
    const body={sticky:value.controls.sticky,floors:value.controls.floors,output:{cleanComments:false}};
    const response=await f.save(body);assert.equal(response.status,200,await response.clone().text());
    const saved=f.readConfig();
    for(const name of ['bidViewability','dynamicFloors','keywordGate']) {
      assert.equal(Object.hasOwn(saved.runtimeControls,name),Object.hasOwn(before.runtimeControls,name));
      assert.deepEqual(saved.runtimeControls[name],before.runtimeControls[name]);
    }
    assert.equal(Object.hasOwn(saved,'userSync'),Object.hasOwn(before,'userSync'));assert.deepEqual(saved.userSync,before.userSync);
    assert.deepEqual(saved.builtinRuntimeSelection,before.builtinRuntimeSelection);assert.equal(f.reads(),0);
  }
});

test('pending requested A survives a controls save while the unrelated current row is B',async()=>{
  const f=store({enablePrebid:true}),config=f.readConfig();
  config.builtinRuntimeSelection.requestedPrebidBuildId='retained-request-a';
  config.builtinRuntimeSelection.prebid={id:'retained-request-a',version:'11.34.0',sha256:'a'.repeat(64),byteSize:100,modules:['pubmaticBidAdapter']};
  f.writeConfig(config);
  const value=await payload(f);
  for(const field of ['bidViewability','dynamicFloors','keywordGate'])assert.equal(value[field+'Availability'].status,'setup-required');
  const response=await f.save({sticky:value.controls.sticky,floors:value.controls.floors,output:{cleanComments:false}});
  assert.equal(response.status,200,await response.clone().text());
  assert.deepEqual(f.readConfig().builtinRuntimeSelection,config.builtinRuntimeSelection);
  assert.deepEqual(f.readConfig().runtimeControls.keywordGate,config.runtimeControls.keywordGate);
  assert.equal(f.reads(),0);assert.equal(f.log.puts.length,0);
});

test('malformed explicit edits still return 422 without writes or audit events',async()=>{
  for(const patch of [
    {bidViewability:{enabled:false,firePixels:true}},
    {dynamicFloors:{enabled:true,endpoint:'http://publisher.fixture.invalid/floors.json'}},
    {keywordGate:{enabled:true,key:'audience',values:['duplicate','duplicate']}},
  ]) {
    const f=store(),before=f.readConfig(),value=await payload(f),changes=f.sqlite.prepare('SELECT total_changes() n').get().n;
    const response=await f.save({...value.controls,...patch});assert.equal(response.status,422,await response.clone().text());
    assert.deepEqual(f.readConfig(),before);assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n,changes);assert.equal(f.reads(),0);
  }
});

test('pending 341 controls cannot overwrite a concurrent script or build-intent change',async()=>{
  const f=store({enablePrebid:true}),value=await payload(f),latest=f.readConfig();
  latest.builtinRuntimeSelection.requestedPrebidBuildId='explicit-newer-request';
  latest.unchanged.concurrent='keep the newer edit';
  const batch=f.env.DB.batch.bind(f.env.DB),auditBefore=f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n;
  let raced=false;
  f.env.DB.batch=async statements=>{assert.equal(raced,false);raced=true;f.writeConfig(latest);return batch(statements);};
  const response=await f.save({...value.controls,keywordGate:{enabled:true,key:'audience',values:['stale'],pauseRefresh:true}});
  assert.equal(response.status,409,await response.clone().text());assert.equal(raced,true);
  assert.deepEqual(f.readConfig(),latest);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n,auditBefore);
  assert.equal(f.reads(),0);assert.equal(f.log.puts.length,0);
});

test('neighboring historical selection does not gain the 341 editable activation path',async()=>{
  const f=store(),config=f.readConfig();config.builtinRuntimeSelection.schemaVersion=1;config.builtinRuntimeSelection.runtime.runtimeVersion='3.40.1';f.writeConfig(config);
  const before=f.readConfig(),value=await payload(f);value.controls.bidViewability={enabled:true,firePixels:true};
  const response=await f.save(value.controls);assert.equal(response.status,422,await response.clone().text());assert.deepEqual(f.readConfig(),before);
});
