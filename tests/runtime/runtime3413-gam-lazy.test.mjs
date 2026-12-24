import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {createGamAutomaticLazy3413} from '../../worker/runtime-3413/browser-gam-lazy.mjs';
import {descriptor as parentDescriptor} from '../../.generated/runtime-3412-manifest.mjs';
import {previewInput,compilationInput3413,bindNativeVersion3413} from '../../worker/runtime-3413/snapshot.mjs';
import {compileRuntime3413} from '../../worker/runtime-3413/compiler.mjs';
import {createArtifactBuilder3413} from '../../worker/runtime-3413/artifact-candidate.mjs';
import {mintVerifiedBootstrap3413} from '../../worker/runtime-3413/native-bootstrap.mjs';
import {prebidRequirements} from '../../worker/runtime-3413/prebid-requirements.mjs';
import {previewInput as parentInput,bindNativeVersion3412} from '../../worker/runtime-3412/snapshot.mjs';
import {compileRuntime3412} from '../../worker/runtime-3412/compiler.mjs';
import {mintVerifiedBootstrap3412} from '../../worker/runtime-3412/native-bootstrap.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {checkedPrebid341} from '../support/runtime341-native-fixture.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {bidCachePage,decided} from './bid-cache323-page.mjs';

const stamp='20261225_120000';
const descriptor={...parentDescriptor,id:'ad-runtime-3.41.3',version:'3.41.3',codeSha256:'c'.repeat(64)};
function fixture({observer=true,queued=false,consent=true}={}) {
  const observers=[],hosts=new Map(),currentSlots=new Set(),handed=new Map(),commands=[],pending=[],dispatches=[],gam=[];
  const events=new Map(),documentEvents=new Map();
  let allowed=true,active=true,readyConsent=consent,sequence=0,fail=false;
  const win={adSlots:{},document:{addEventListener:(name,fn)=>documentEvents.set(name,fn),removeEventListener:name=>documentEvents.delete(name)},
    addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name)};
  if(observer)win.IntersectionObserver=function(callback,settings){
    const io={settings,targets:new Set(),disconnected:false,observe(node){io.targets.add(node);},unobserve(node){io.targets.delete(node);},disconnect(){io.disconnected=true;io.targets.clear();},
      fire(node,{ratio=1,intersecting=true}={}){callback([{target:node,intersectionRatio:ratio,isIntersecting:intersecting}]);}};
    observers.push(io);return io;
  };
  const hooks={current:slot=>currentSlots.has(slot)&&win.adSlots[slot.code]===slot,element:code=>hosts.get(code),
    requestable:()=>allowed&&active,rule:()=>null,excluded:()=>false,config:()=>({type:'BTF'}),
    handed:code=>handed.has(code),enqueue:fn=>queued?commands.push(fn):fn(),dispatch(list){dispatches.push(...list);pending.push(...list);if(readyConsent)finish();}};
  const create=vm.runInNewContext('('+createGamAutomaticLazy3413.toString()+')');
  const lazy=create(win,{displayPct:.5},hooks);
  function finish() {
    if(!readyConsent)return;
    const list=pending.splice(0);
    for(const slot of list)if(lazy.requestable(slot)&&!fail){assert(!handed.has(slot.code));handed.set(slot.code,slot);gam.push(slot);}
    lazy.settled(list);
  }
  function add(code,host={id:code,isConnected:true}) {
    const slot={code,number:++sequence};hosts.set(code,host);win.adSlots[code]=slot;currentSlots.add(slot);lazy.observe(code);
    return {code,slot,host,io:observers.at(-1)};
  }
  function retire(row,{disconnect=true}={}) {
    lazy.retire(row.code,row.host,row.slot);currentSlots.delete(row.slot);if(disconnect)row.host.isConnected=false;
    if(win.adSlots[row.code]===row.slot)delete win.adSlots[row.code];
    // Mirrors the inherited publisher's retirement of logical send state.
    handed.delete(row.code);
  }
  return {win,hooks,lazy,observers,events,documentEvents,commands,pending,dispatches,gam,handed,add,retire,finish,
    allowed:value=>{allowed=value;},active:value=>{active=value;},fail:value=>{fail=value;},
    grant(){readyConsent=true;finish();},gpt(){commands.splice(0).forEach(fn=>fn());}};
}

test('Automatic GAM loading preserves its threshold and claims one accepted initial',()=>{
  const f=fixture(),row=f.add('Reusable');
  assert.equal(row.io.settings.rootMargin,'0px');assert.deepEqual(Array.from(row.io.settings.threshold),[.5]);
  row.io.fire(row.host,{intersecting:false});row.io.fire(row.host,{ratio:.49});assert.equal(f.gam.length,0);
  row.io.fire(row.host,{ratio:.5});row.io.fire(row.host);f.lazy.observeAll();row.io.fire(row.host);
  assert.deepEqual(f.gam,[row.slot]);assert.deepEqual(f.dispatches,[row.slot]);
});

for(const initiallyBlocked of [false,true])test('zero-width '+(initiallyBlocked?'initial host':'viewport entry')+' recovers on a real wake without another threshold crossing',()=>{
  const f=fixture();if(initiallyBlocked)f.allowed(false);
  const row=f.add('Reusable');f.allowed(false);row.io.fire(row.host);
  assert.equal(f.dispatches.length,0);assert(!row.io.targets.has(row.host));
  f.allowed(true);f.lazy.observeAll();assert(row.io.targets.has(row.host));row.io.fire(row.host);
  f.lazy.observeAll();row.io.fire(row.host);assert.deepEqual(f.gam,[row.slot]);
});

test('an unsettled CMP attempt remains single through waits and a late grant',()=>{
  const f=fixture({consent:false}),row=f.add('Reusable');row.io.fire(row.host);
  for(let i=0;i<5;i++){f.lazy.observeAll();row.io.fire(row.host);}
  assert.deepEqual(f.dispatches,[row.slot]);assert.equal(f.gam.length,0);assert.equal(f.pending.length,1);
  f.grant();f.lazy.observeAll();row.io.fire(row.host);assert.deepEqual(f.gam,[row.slot]);
});

test('a consent-held initial refused while hidden resumes on visibilitychange',()=>{
  const f=fixture({consent:false}),row=f.add('Reusable');row.io.fire(row.host);f.active(false);f.grant();
  assert.equal(f.gam.length,0);assert.equal(f.pending.length,0);
  f.active(true);f.documentEvents.get('visibilitychange')();row.io.fire(row.host);
  assert.deepEqual(f.gam,[row.slot]);assert.equal(f.dispatches.length,2);
});

test('a queued hidden initial resumes on focus without an extra pending delivery',()=>{
  const f=fixture({queued:true}),row=f.add('Reusable');row.io.fire(row.host);f.active(false);f.gpt();
  assert.equal(f.dispatches.length,0);f.active(true);f.events.get('focus')();row.io.fire(row.host);f.gpt();
  assert.deepEqual(f.gam,[row.slot]);
});

test('a recovery wake during pending cleanup is replayed only after ownership is released',()=>{
  const f=fixture({consent:false}),row=f.add('Reusable');row.io.fire(row.host);f.allowed(false);
  const settled=f.lazy.settled;
  f.lazy.settled=function(slots){f.allowed(true);f.lazy.observeAll();settled(slots);};
  f.grant();assert.equal(f.gam.length,0);assert(row.io.targets.has(row.host),'the wake is not lost during cleanup');
  row.io.fire(row.host);assert.deepEqual(f.gam,[row.slot]);
});

test('replacement with the same DOM ID retires the accepted logical marker and stale callbacks',()=>{
  const f=fixture(),old=f.add('Reusable');old.io.fire(old.host);assert.equal(f.handed.get(old.code),old.slot);
  f.retire(old);assert(!f.handed.has(old.code));const next=f.add(old.code);
  old.io.fire(old.host);next.io.fire(next.host);old.io.fire(next.host);f.lazy.observeAll();next.io.fire(next.host);
  assert.deepEqual(f.gam,[old.slot,next.slot]);assert(old.io.disconnected);assert.equal(next.host.id,old.host.id);
  assert.equal(f.lazy.requestable(old.slot),false);
});

test('retired IO for a reused physical node cannot acquire the new slot generation',()=>{
  const f=fixture(),old=f.add('Reusable');f.retire(old,{disconnect:false});const next=f.add(old.code,old.host);
  assert.notEqual(next.slot,old.slot);assert.equal(next.host,old.host);old.io.fire(old.host);
  assert.equal(f.dispatches.length,0);next.io.fire(next.host);assert.deepEqual(f.gam,[next.slot]);
});

test('retired queued GPT and CMP completions leave replacement and healthy peers independent',()=>{
  const f=fixture({queued:true,consent:false}),old=f.add('Reusable'),peer=f.add('Peer');
  old.io.fire(old.host);peer.io.fire(peer.host);f.retire(old);const next=f.add(old.code);next.io.fire(next.host);f.gpt();
  assert.deepEqual(f.dispatches,[peer.slot,next.slot]);f.retire(next);const current=f.add(old.code);current.io.fire(current.host);f.gpt();f.grant();
  assert.deepEqual(f.gam,[peer.slot,current.slot]);assert(!f.gam.includes(old.slot));assert(!f.gam.includes(next.slot));
});

test('a persistent native refusal parks until a real wake and stop removes wake listeners',()=>{
  const f=fixture(),row=f.add('Reusable');f.fail(true);row.io.fire(row.host);row.io.fire(row.host);
  assert.equal(f.gam.length,0);assert(!row.io.targets.has(row.host));assert.equal(f.dispatches.length,1,'an already queued duplicate IO entry cannot retry a parked refusal');
  f.fail(false);f.lazy.observeAll();row.io.fire(row.host);assert.deepEqual(f.gam,[row.slot]);
  f.lazy.stop();assert.equal(f.events.size,0);assert.equal(f.documentEvents.size,0);assert(row.io.disconnected);
});

test('missing IntersectionObserver retains the inherited absence of an automatic fallback',()=>{
  const f=fixture({observer:false});f.add('Reusable');f.lazy.observeAll();assert.equal(f.gam.length,0);assert.equal(f.dispatches.length,0);
});

for(const boundary of ['enqueue','dispatch'])test('synchronous '+boundary+' failure releases ownership and preserves the error',()=>{
  const f=fixture(),row=f.add('Reusable'),original=f.hooks[boundary],error=Error('synthetic boundary refusal');
  f.hooks[boundary]=()=>{throw error;};assert.throws(()=>row.io.fire(row.host),value=>value===error);
  assert(!row.io.targets.has(row.host));row.io.fire(row.host);assert.equal(f.gam.length,0);
  f.hooks[boundary]=original;f.lazy.observeAll();row.io.fire(row.host);assert.deepEqual(f.gam,[row.slot]);
});

function site(mode='gam-only') {
  const snapshot=bidCacheSite({takeOver:mode==='extended-gam'}),config=JSON.parse(snapshot.config.config_json);
  config.enablePrebid=mode==='native';snapshot.config.config_json=JSON.stringify(config);
  snapshot.units.find(unit=>unit.code==='P1').type='BTF';
  snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:false}})}];
  return snapshot;
}
function tree(source,upgrade=false) {
  const aliases=new Map([['ad-runtime-3.41.3','ad-runtime-3.41.2'],['3.41.3','3.41.2'],['__AD_AB_SDK_3413','__AD_AB_SDK_3412']]);
  function copy(value){
    if(Array.isArray(value))return value.map(copy);
    if(!value||typeof value!=='object')return value;
    return Object.fromEntries(Object.entries(value).filter(([key])=>!['start','end','raw'].includes(key)).map(([key,item])=>
      [key,key==='value'&&upgrade&&aliases.has(item)?aliases.get(item):copy(item)]));
  }
  return copy(parse(source,{ecmaVersion:2015}));
}

for(const mode of ['extended-gam','native'])test('3.41.3 '+mode+' retains the exact 3.41.2 program structure, SDK proof and settings',async()=>{
  const snapshot=site(mode),saved=structuredClone(snapshot),current=previewInput(snapshot,descriptor,stamp),previous=parentInput(snapshot,parentDescriptor,stamp);
  assert.equal(compilationInput3413(current).mode.projection,mode);
  let token,oldToken;
  if(mode==='native'){
    const proof=await checkedPrebid341(snapshot),version=proof.prebid.report.build.version;
    bindNativeVersion3413(current,version);bindNativeVersion3412(previous,version);
    const requirements=prebidRequirements(current,undefined,version);
    [token,oldToken]=await Promise.all([mintVerifiedBootstrap3413(current,proof.prebid,requirements),mintVerifiedBootstrap3412(previous,proof.prebid,requirements)]);
  }
  const after=compileRuntime3413(current,token).adsJs,before=compileRuntime3412(previous,oldToken).adsJs;
  assert.deepEqual(tree(after,true),tree(before),'only the explicit runtime/version/AB-context literals may differ');
  assert(!after.includes('createGamAutomaticLazy3413'));assert.deepEqual(snapshot,saved);
  if(mode==='native'){assert(after.includes('__AD_AB_SDK_3413'));assert(after.includes('function createSdkLease3412'));}
});

test('the ordinary GAM package preserves authored IDs, GAM paths and publisher targeting in both programs',async()=>{
  const snapshot=site(),config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.publisherCompatibility={schemaVersion:1,enabled:true,keywordSource:'window',duplicateDomIds:'visible-only',sendPosition:true,legacyRefreshBucket:true,
    articleTagsMode:'multiple',fallbackToTags:true,units:{P1:{domId:'publisher-slot',gamPath:'/12345/alternate-root/Inventory',position:'SavedPosition'}}};
  snapshot.config.config_json=JSON.stringify(config);const saved=structuredClone(snapshot);
  const candidate=await createArtifactBuilder3413(descriptor)({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:stamp});
  assert.equal(candidate.manifest.mode.projection,'gam-only');
  for(const name of ['ads.js','ads.min.js']){
    const source=new TextDecoder().decode(candidate.files[name]);parse(source,{ecmaVersion:2015});
    assert(source.includes('createGamAutomaticLazy3413'));assert(!source.includes('createSdkLease3412'));
    let nativeAuctions=0;(function walk(node){if(!node||typeof node!=='object')return;if(node.type==='CallExpression'&&node.callee.property?.name==='requestBids')nativeAuctions++;for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(parse(source,{ecmaVersion:2015}));
    assert.equal(nativeAuctions,0);
    const page=bidCachePage(source,{containers:['Billboard','publisher-slot'],prebid:false,keywords:{articleTags:['Alpha','Beta'],articleId:'saved-id'}});
    // This old minimal DOM fixture stores property IDs separately from its
    // attribute selector map. Author the actual [id] attributes before startup.
    for(const id of ['Billboard','publisher-slot'])page.document.getElementById(id).setAttribute('id',id);
    page.run();
    page.consent(decided());await page.clock.tick(3000);assert.deepEqual(page.errors,[]);assert.deepEqual(page.fetches,[]);
    const slot=page.gptSlots().find(row=>row.getAdUnitPath()==='/12345/alternate-root/Inventory');assert(slot);
    assert.equal(slot.getSlotElementId(),'publisher-slot');assert.deepEqual(slot.getTargeting('position'),['SavedPosition']);
    assert.equal(page.requestsFor('publisher-slot').length,1);assert.equal(page.context.pbjs,undefined);
    assert.deepEqual(page.service.getTargeting('articleTags'),['Alpha','Beta']);
  }
  assert.deepEqual(snapshot,saved);
});
