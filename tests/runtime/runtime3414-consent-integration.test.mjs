import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {createConsentLifecycle} from '../../worker/runtime-338/browser-readiness.mjs';
import {createReadiness3412} from '../../worker/runtime-3412/browser-readiness.mjs';
import {createSdkLease3412} from '../../worker/runtime-3412/browser-sdk-lease.mjs';
import {createConsentLifecycle3414} from '../../worker/runtime-3414/browser-consent-lifecycle.mjs';
import {patchConsentLifecycle3414} from '../../worker/runtime-3414/consent-lifecycle.mjs';
import {descriptor as inheritedDescriptor} from '../../.generated/runtime-3413-manifest.mjs';
import {createArtifactBuilder3413} from '../../worker/runtime-3413/artifact-candidate.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {checkedPrebid341} from '../support/runtime341-native-fixture.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

const projections=['gam-only','extended-gam','native'];
const key=node=>node.key?.name??node.key?.value;
function walk(node,fn,parent=null){
  if(!node||typeof node!=='object')return;
  if(node.type)fn(node,parent);
  for(const [name,value]of Object.entries(node)){
    if(['start','end','loc','raw'].includes(name))continue;
    if(Array.isArray(value))for(const child of value)walk(child,fn,node);
    else if(value&&typeof value==='object')walk(value,fn,node);
  }
}
function strip(node,transform=value=>value){
  if(Array.isArray(node))return node.map(value=>strip(value,transform));
  if(!node||typeof node!=='object')return node;
  const replacement=transform(node);
  if(replacement!==node)return strip(replacement);
  return Object.fromEntries(Object.entries(node).filter(([name])=>!['start','end','loc','raw'].includes(name))
    .map(([name,value])=>[name,strip(value,transform)]));
}
const inherited=new Map();
function parentCandidate(projection){
  if(!inherited.has(projection))inherited.set(projection,(async()=>{
    const snapshot=bidCacheSite({takeOver:projection==='extended-gam'}),before=structuredClone(snapshot),config=JSON.parse(snapshot.config.config_json);
    config.enablePrebid=projection==='native';snapshot.config.config_json=JSON.stringify(config);
    snapshot.units.find(unit=>unit.code==='P1').type='BTF';
    snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:false}})}];
    const saved=structuredClone(snapshot),proof=projection==='native'?await checkedPrebid341(snapshot):null;
    const candidate=await createArtifactBuilder3413(inheritedDescriptor)({snapshot,
      pin:pinRuntime(inheritedDescriptor,{allowPreview:true}),prebid:proof?.prebid??null,buildTimestamp:'20261224_120000'});
    assert.deepEqual(snapshot,saved,'The compile-only input remains unchanged');
    assert(before.units.length>0);
    assert.equal(candidate.manifest.mode.projection,projection);
    return candidate;
  })());
  return inherited.get(projection);
}

for(const projection of projections)for(const file of ['ads.js','ads.min.js'])
test(`CMP stage preserves every other inherited ${projection} node in ${file}`,async()=>{
  const parent=await parentCandidate(projection),source=new TextDecoder().decode(parent.files[file]),original=parse(source,{ecmaVersion:2015});
  const factory=[],hook=[];
  walk(original,node=>{
    if(node.type==='FunctionDeclaration'&&node.id.name==='createConsentLifecycle')factory.push(node);
    if(node.type==='Property'&&key(node)==='nativeStarted')hook.push(node);
  });
  assert.equal(factory.length,1);assert.equal(hook.length,1);
  const output=patchConsentLifecycle3414(source,projection),tree=parse(output,{ecmaVersion:2015});
  const normalized=strip(tree,node=>{
    if(node.type==='FunctionDeclaration'&&node.id?.name==='createConsentLifecycle3414')return factory[0];
    if(node.type==='Identifier'&&node.name==='createConsentLifecycle3414')return {...node,name:'createConsentLifecycle'};
    if(node.type==='Property'&&key(node)==='nativeStarted')return hook[0];
    return node;
  });
  assert.deepEqual(normalized,strip(original),'Only the lifecycle, constructor reference and native observation hook change');
  assert.equal(output.includes('createGamAutomaticLazy3413'),projection==='gam-only','The Source777 Automatic BTF owner is inherited');
  assert(output.includes('function createConsentLifecycle3414'));
  assert.throws(()=>patchConsentLifecycle3414(output,projection),/boundaries changed/,'Do not silently reapply a stage');
});

test('CMP patch refuses altered inherited authorities and ambiguous references',async()=>{
  const source=new TextDecoder().decode((await parentCandidate('native')).files['ads.js']);
  assert.throws(()=>patchConsentLifecycle3414(source.replace('maxRegistrations = bounded(settings.maxRegistrations, 8','maxRegistrations = bounded(settings.maxRegistrations, 9'),'native'),/unchanged inherited CMP/);
  assert.throws(()=>patchConsentLifecycle3414(source+'\nvoid createConsentLifecycle;','native'),/boundaries changed/);
  assert.throws(()=>patchConsentLifecycle3414(source,'unrecognized'),/explicit inherited HTML projection/);
});

function factories(projection){
  const source=createConsentLifecycle.toString()+'\n'+createReadiness3412.toString()+
    '\nvar lifecycleFactory=createConsentLifecycle;globalThis.factories={readiness:createReadiness3412,lifecycle:lifecycleFactory};';
  // This uses the actual inherited controller rather than a replacement
  // request/consent implementation. Only its serialized observation is changed.
  const context={Date,Promise,Set,WeakMap,Object,Array,JSON,Number,Math};
  vm.runInNewContext(patchConsentLifecycle3414(source,projection),context);
  return context.factories;
}
function browser({gptReady=true,foreign=true}={}){
  let time=0,sequence=0,foreignCalls=0,scriptCalls=0;
  const timers=new Map();
  const foreignSdk={que:[],libLoaded:true,version:'v11.34.0',requestBids(){foreignCalls++;},setConfig(){foreignCalls++;},onEvent(){foreignCalls++;}};
  const win={URL,location:{href:'https://isolated.fixture.invalid/'},googletag:{apiReady:gptReady},
    setTimeout(fn,ms){timers.set(++sequence,{fn,at:time+ms});return sequence;},clearTimeout:id=>timers.delete(id),
    addEventListener(){},removeEventListener(){},document:{createElement(){scriptCalls++;throw Error('Foreign SDK must not trigger injection');},head:{appendChild(){throw Error('No external resources');}}}};
  if(foreign)win.pbjs=foreignSdk;
  function tick(ms=0){
    const end=time+ms;
    for(let count=0;count<10000;count++){
      const next=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next){time=end;return;}
      time=next[1].at;timers.delete(next[0]);next[1].fn();
    }
    throw Error('Unbounded timers');
  }
  return {win,tick,timers,foreignSdk,foreignCalls:()=>foreignCalls,scriptCalls:()=>scriptCalls};
}
function currentCmp(data){
  let count=0;const callbacks=[];
  const fn=(command,version,callback)=>{
    assert.equal(version,2);
    if(command==='ping')callback({cmpLoaded:true,cmpStatus:'loaded',apiVersion:'2.0'},true);
    if(command==='addEventListener'){callbacks.push(callback);callback({...data,listenerId:++count},true);}
    if(command==='removeEventListener')callback(true);
  };
  fn.callbacks=callbacks;return fn;
}
const rejected={gdprApplies:true,cmpStatus:'loaded',eventStatus:'tcloaded',tcString:'actual-reject',purpose:{consents:{}},vendor:{consents:{}}};
const flush=async()=>{for(let n=0;n<4;n++)await Promise.resolve();};

for(const projection of ['extended-gam','native'])for(const kind of ['reject','outside'])
test(`${projection}: foreign native SDK never suppresses consent-gated GAM (${kind})`,async()=>{
  const f=browser(),factory=factories(projection),foreignBefore=Object.getOwnPropertyDescriptors(f.foreignSdk);
  const descriptor={schemaVersion:1,protocol:'ad-sdk-bootstrap-1',namespace:'pbjs',asset:'prebid.js',
    version:'11.34.0',sha256:'a'.repeat(64),byteSize:1,integrity:'sha384-'+'A'.repeat(64),requiredModules:['consentManagementTcf','tcfControl']};
  const sdk=projection==='native'?createSdkLease3412(f.win,descriptor,{baseUrl:'https://isolated.fixture.invalid/ads.js',owner:{}}):null;
  let gam=0,auctions=0,fallbacks=0;
  const slot={code:'logical-slot'},service={refresh(slots){assert.equal(slots[0],slot);gam++;}};
  const ready=factory.readiness(f.win,{lifecycleFactory:factory.lifecycle,lifecycleSettings:{mode:'recover',stallAfterMs:1000},
    sdk,auctionId:()=>null,code:value=>value.code,clear(){},apply(){},operations:{snapshot:()=>({})},rawDispatch:(native,slots)=>native.refresh(slots)});
  if(projection==='native')ready.whenConsent(()=>ready.prebid(()=>auctions++,()=>{fallbacks++;ready.dispatch(service,[slot]);}));
  else ready.dispatch(service,[slot]);
  f.tick(35000);await flush();assert.equal(gam,0);assert.equal(f.foreignCalls(),0);
  const data=kind==='outside'?{gdprApplies:false}:rejected;
  f.win.__tcfapi=currentCmp(data);f.tick(250);await flush();f.tick(0);await flush();f.tick(0);
  assert.equal(gam,1);assert.equal(auctions,0);assert.equal(fallbacks,projection==='native'?1:0);
  assert.equal(f.foreignCalls(),0);assert.equal(f.scriptCalls(),0);assert.equal(f.win.pbjs,f.foreignSdk);
  assert.deepEqual(Object.getOwnPropertyDescriptors(f.foreignSdk),foreignBefore);
  const state=ready.snapshot();assert.equal(state.consent.ready,true);assert.equal(state.consentLifecycle.reloadRequired,false);
  if(sdk){assert.equal(state.sdk.status,'unavailable');assert.equal(state.sdk.reason,'foreign-sdk');assert(state.events.some(event=>event.phase==='prebid-unavailable'&&event.reason==='foreign-sdk'));}
  else assert.equal(state.sdk,null);
});

test('OFF observation excludes a foreign pbjs while native observation requires actual lease ownership',()=>{
  const source=createConsentLifecycle.toString()+'\n'+createReadiness3412.toString()+'\nvar f=createConsentLifecycle;';
  for(const projection of ['extended-gam','native']){
    const patched=patchConsentLifecycle3414(source,projection),tree=parse(patched,{ecmaVersion:2015}),hooks=[];
    walk(tree,node=>{if(node.type==='Property'&&key(node)==='nativeStarted')hooks.push(node.value);});
    const hookSource=patched.slice(hooks[0].start,hooks[0].end),foreign={libLoaded:true};let getters=0;
    const win={googletag:{apiReady:false}};Object.defineProperty(win,'pbjs',{get(){getters++;return foreign;}});
    const observe=vm.runInNewContext('('+hookSource+')',{win,sdk:{owns:()=>false}});
    assert.equal(observe(),false);assert.equal(getters,0);
    if(projection==='extended-gam')assert(!hookSource.includes('pbjs'));
    else {
      const owned={googletag:{apiReady:false},pbjs:foreign};
      assert.equal(vm.runInNewContext('('+hookSource+')',{win:owned,sdk:{owns:value=>value===foreign}})(),true);
    }
  }
});
