import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {createUnitRule} from '../../worker/unit-rules.ts';
import {updateAdvancedRule} from '../../worker/advanced-rules.ts';
import {updateUserIdConfig,defaultUserIdSettings} from '../../worker/user-id-config.ts';
import {createBidder} from '../../worker/bidders.ts';
import {updateRuntimeIntegrations} from '../../worker/runtime-integrations.ts';
import {generateReleaseWithRuntimeControls} from '../../worker/runtime-controls-release.ts';
import {assertCompilerStrings,assertSchainCompatibility,assertSnapshotCompilerCompatibility} from '../../worker/compiler-input-compatibility.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
const request=body=>new Request('https://test.invalid/api/settings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
const fixtures=[];const setup=options=>{const f=adminAuditStore(options);fixtures.push(f);return f;};test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
const configSnapshot=config=>({config:{config_json:JSON.stringify(config)},bidders:[],overrides:[],rules:[]});
test('Unit rules and Refresh reject timeouts that frozen generators cannot accept',async()=>{
 const f=setup();for(const key of ['__DEFAULT__','__ATF__','__BTF__','P1']){
  const rule=await createUnitRule(request({ruleKey:key,rule:{timeout:45000}}),f.env,'audit-site');assert.equal(rule.status,422);assert.match(await rule.text(),/30000/);
  const advanced=await updateAdvancedRule(request({timeout:45000}),f.env,'audit-site',key);assert.equal(advanced.status,422);assert.match(await advanced.text(),/30000/);
 }
 assert.equal(f.log.batches,0);assert.equal((await createUnitRule(request({ruleKey:'P1',rule:{timeout:30000}}),f.env,'audit-site')).status,201);
});
test('ID5 numeric Partner Number strings normalize to numbers before saving generated userSync',async()=>{
 const f=setup(),body=defaultUserIdSettings().userIdConfig;body.modules=[{name:'id5Id',moduleCode:'id5IdSystem',enabled:true,params:{partner:'1355'},storage:{type:'html5',name:'id5id',expires:90,refreshInSeconds:7200}}];
 const response=await updateUserIdConfig(request(body),f.env,'audit-site');assert.equal(response.status,200,await response.clone().text());const saved=f.readConfig();assert.equal(saved.userIdConfig.modules[0].params.partner,1355);assert.equal(saved.userSync.userIds[0].params.partner,1355);
 assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(configSnapshot(saved),{version:'3.16.0'}));
});
for(const separator of ['\u2028','\u2029'])test(`bidder API refuses Unicode separator ${separator.codePointAt(0).toString(16)} with field feedback and no write`,async()=>{
 const f=setup();const response=await createBidder(request({bidder:'openx',params:{nested:{placement:'one'+separator+'two'}}}),f.env,'audit-site');assert.equal(response.status,422);assert.match(await response.text(),/params.nested.placement.*Unicode line separator/);assert.equal(f.log.batches,0);
 assert.throws(()=>assertCompilerStrings({nested:['one'+separator+'two']},'Bidder params'),/Bidder params.nested\[0\]/);
 assert.throws(()=>assertCompilerStrings({nested:{['one'+separator+'two']:1}},'Bidder params'),/Unicode line separator in a field name/);
});
for(const token of ['$$','$&',"$'",'$`'])test(`SChain ${JSON.stringify(token)} is rejected for older scripts but allowed for literal-safe version`,async()=>{
 const f=setup();const schain={enabled:true,version:'1.0',complete:1,nodes:[{asi:'seller.invalid',sid:'left'+token+'right',hp:1}]};
 let response=await updateRuntimeIntegrations(request({schain,consent:{mode:'cmp'}}),f.env,'audit-site');assert.equal(response.status,422);assert.match(await response.text(),/SChain node 1.sid.*replacement token/);assert.equal(f.log.batches,0);
 const c=f.readConfig();c.builtinRuntimeSelection={runtime:{runtimeId:'tessera-3.16.1',runtimeVersion:'3.16.1'}};f.writeConfig(c);
 response=await updateRuntimeIntegrations(request({schain,consent:{mode:'cmp'}}),f.env,'audit-site');assert.equal(response.status,200,await response.clone().text());assert.equal(f.readConfig().runtimeControls.schain.nodes[0].sid,'left'+token+'right');
 assert.throws(()=>assertSchainCompatibility(schain,{id:'tessera-3.16.0',version:'3.16.0'}),/unsupported/);assert.doesNotThrow(()=>assertSchainCompatibility(schain,{id:'tessera-3.16.1',version:'3.16.1'}));
});
test('ordinary dollar strings remain valid for older scripts',async()=>{
 const f=setup(),schain={enabled:true,version:'1.0',complete:1,nodes:[{asi:'seller.invalid',sid:'Ca$h',rid:'R$D',name:'Sell$er',hp:1}]};assert.equal((await updateRuntimeIntegrations(request({schain,consent:{mode:'cmp'}}),f.env,'audit-site')).status,200);
});
test('already saved problematic values stop legacy Generate before artifact writes',async()=>{
 for(const kind of ['timeout','id5','separator','schain']){const f=setup();const c=f.readConfig();if(kind==='timeout')f.sqlite.prepare("INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES('bad','audit-site','__DEFAULT__','{\"timeout\":45000}')").run();
 if(kind==='id5')c.userSync={userIds:[{name:'id5Id',params:{partner:'1355'}}]};
 if(kind==='separator')f.sqlite.prepare("UPDATE bidders SET params_json=? WHERE publisher_id='audit-site'").run(JSON.stringify({placement:'one\u2028two'}));
 if(kind==='schain')c.runtimeControls.schain={enabled:true,nodes:[{asi:'seller.invalid',sid:'s$&t',hp:1}]};f.writeConfig(c);
 const response=await generateReleaseWithRuntimeControls(request({}),f.env,'audit-site');assert.equal(response.status,422,kind+':'+await response.clone().text());assert.equal(f.log.puts.length,0);assert.equal(f.sqlite.prepare("SELECT count(*) n FROM releases WHERE publisher_id='audit-site'").get().n,0);
 }
});


const fullGate={enabled:true,key:'access_mode',values:['preview'],pauseRefresh:true};
const exactRuntime=version=>{const runtime=runtimeCatalog.find(value=>value.id==='ad-runtime-'+version&&value.version===version);assert(runtime,'Register the exact '+version+' preflight profile.');return runtime;};
test('CMP preflight preserves the selected static, managed and publisher keyword policies',()=>{
  const saved=prebid=>configSnapshot({enablePrebid:prebid,runtimeControls:{keywordGate:fullGate}});
  assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(saved(false),exactRuntime('3.38.1')));
  assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(saved(true),exactRuntime('3.38.1')));
  assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(saved(true),exactRuntime('3.38.2')));
  assert.throws(()=>assertSnapshotCompilerCompatibility(saved(false),exactRuntime('3.38.2')),/Enable Prebid/);
  assert.throws(()=>assertSnapshotCompilerCompatibility(saved(false),exactRuntime('3.38.0')),/Key-value Prebid control/);
  const runtime=exactRuntime('3.38.2');
  for(const candidate of [{...runtime,id:'ad-runtime-3.38.1'}, {...runtime,version:'3.38.3'},
    {...runtime,capabilities:runtime.capabilities.filter(value=>value!=='keyword-prebid-gate')}]){
    assert.throws(()=>assertSnapshotCompilerCompatibility(saved(true),candidate),/Key-value Prebid control/);
  }
});
test('exact GAM-only managed preflight accepts its own keyword policy and preserves its scope',()=>{
  for(const version of ['3.34.0','3.34.1']){
    const saved=bidCacheSite({cache:{enabled:false,maxBidAgeSeconds:60}}),config=JSON.parse(saved.config.config_json);config.enablePrebid=false;config.runtimeControls.keywordGate=fullGate;saved.config.config_json=JSON.stringify(config);
    const before=structuredClone(saved),runtime=exactRuntime(version);
    assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(saved,runtime));
    assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(saved,{...runtime,id:undefined,version:undefined,runtimeId:runtime.id,runtimeVersion:runtime.version}));
    assert.deepEqual(saved,before);
    config.enablePrebid=true;saved.config.config_json=JSON.stringify(config);
    assert.throws(()=>assertSnapshotCompilerCompatibility(saved,runtime),new RegExp('Managed display '+version.replaceAll('.','\\.')+' supports GAM/AdX only'));
  }
});
test('exact full managed preflight uses its own enabled keyword and dynamic floor guards',()=>{
  for(const version of ['3.35.0','3.35.1','3.35.2','3.35.3','3.35.4']){
    const runtime=exactRuntime(version),saved=configSnapshot({enablePrebid:false,runtimeControls:{keywordGate:fullGate}}),before=structuredClone(saved);
    assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(saved,runtime));
    assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(saved,{...runtime,id:undefined,version:undefined,runtimeId:runtime.id,runtimeVersion:runtime.version}));
    assert.deepEqual(saved,before);
    const config={enablePrebid:true,runtimeControls:{keywordGate:fullGate,floors:{enabled:true,currency:'EUR'},dynamicFloors:{enabled:true,endpoint:'https://floor-model.example.invalid/model.json'}}};
    assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(configSnapshot(config),runtime));
    config.enablePrebid=false;assert.throws(()=>assertSnapshotCompilerCompatibility(configSnapshot(config),runtime),/Dynamic floors require Prebid/);
  }
});
test('managed preflight does not infer support from a mismatched pair, future version or capability alone',()=>{
  for(const version of ['3.35.2','3.35.3','3.35.4']){
    const runtime=exactRuntime(version),saved=configSnapshot({enablePrebid:false,runtimeControls:{keywordGate:fullGate}});
    for(const candidate of [{...runtime,id:version==='3.35.2'?'ad-runtime-3.35.1':'ad-runtime-3.35.2'}, {...runtime,version:'3.35.5'}, {...runtime,id:'other'}, {...runtime,id:'ad-runtime-3.35.5',version:'3.35.5'}])
      assert.throws(()=>assertSnapshotCompilerCompatibility(saved,candidate),/Key-value Prebid control requires the explicitly selected 3\.33\.0/);
    assert.throws(()=>assertSnapshotCompilerCompatibility(saved,{...runtime,capabilities:runtime.capabilities.filter(value=>value!=='keyword-prebid-gate')}),new RegExp('explicitly selected '+version.replaceAll('.','\\.')));
  }
});
test('full managed preflight retains generic saved-value protections after its versioned guards',()=>{
  for(const version of ['3.35.2','3.35.3','3.35.4']){
    const runtime=exactRuntime(version),base={enablePrebid:true,runtimeControls:{keywordGate:fullGate}};
    const badSync={...base,userSync:{userIds:[{name:'id5Id',params:{partner:'1355'}}]}};
    assert.throws(()=>assertSnapshotCompilerCompatibility(configSnapshot(badSync),runtime),/ID5 params.partner must be a positive integer/);
    const unicode={...base,userSync:{example:'left\u2028right'}};assert.throws(()=>assertSnapshotCompilerCompatibility(configSnapshot(unicode),runtime),/Unicode line separator/);
    const saved=configSnapshot(base);saved.rules=[{rule_key:'P1',rule_json:JSON.stringify({timeout:45000})}];
    assert.throws(()=>assertSnapshotCompilerCompatibility(saved,runtime),/between 100 and 30000/);
  }
});
