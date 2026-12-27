import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {parse} from 'acorn';
import {unzipSync} from 'fflate';
import * as plain from '../../worker/experiments/ab-loader-1.6.2.mjs';
import * as counted from '../../worker/experiments/ab-loader-1.6.3.mjs';
import registry from '../../worker/experiments/ab-loader-registry.json' with {type:'json'};
import {checkAbCompatibility, composeAbBundle, abGamIdentity, isAbTestSchema} from '../../worker/experiments/ab-bundle.mjs';
import {previewAbMemoryMeasurements} from '../../worker/experiments/ab-measurement.mjs';
import {validatePageCountReceipt} from '../../worker/experiments/ab-page-count-contracts.mjs';
import {createAbTest, readAbZip, readAbTest} from '../../worker/experiments/ab-store.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {neutralDraft, NEUTRAL_SITE as site} from '../support/neutral-ab-fixtures.mjs';
import {pageCountingConfig, PAGE_COUNT_STAMP} from '../support/ab-page-count-page.mjs';

const encoder=new TextEncoder(), decode=b=>new TextDecoder().decode(b);
const hash=x=>createHash('sha256').update(x).digest('hex');
const gpt='https://securepubads.g.doubleclick.net/tag/js/gpt.js';
const actor={email:'qa@example.invalid'};

// This suite deliberately uses synthetic, manifest-bound source arms. It is
// loader/package/receiver qualification, not a full runtime or hosted publisher test.
// Synthetic saved scripts use the real neutral startup guard. Each requests
// only a simulated slot. No storage, network or real ad service is available.
async function draft(label, options={}) {
  const pkg=await neutralDraft({label,third:options.third,script:`
    window.order.push('wrapper-' + window.arm);
    window.googletag.cmd.push(function() { window.googletag.pubads().refresh([]); });
  `});
  const files=pkg.files, manifest=JSON.parse(decode(files['manifest.json']));
  const version=options.version??'3.40.1';
  const runtime={...manifest.runtime,runtimeId:'ad-runtime-'+version,runtimeVersion:version,runtimeSha256:options.runtimeSha??'6'.repeat(64),
    capabilities:['neutral-publisher-output','consent-lifecycle','gpt-only','refresh-dispatch','revenue-optimization']};
  const config={schemaVersion:1,siteId:site,runtime,prebidBuild:options.prebid?manifest.prebidBuild:null,core:{generatorProfileId:runtime.runtimeId,gamPath:'/123/site/'},options:{enablePrebid:Boolean(options.prebid)},
    publisherBindings:{slot:{gamPath:'/123/site/position'}},consentLifecycle:{mode:options.mode??'recover',stallAfterMs:30000},
    revenueOptimization:{scopes:{__DEFAULT__:{refreshBatchWindowMs:label==='A'?2000:250}}}};
  if (!options.prebid) delete files['prebid.js'];
  manifest.prebidBuild=config.prebidBuild;manifest.runtime=runtime;
  files['config.json']=encoder.encode(JSON.stringify(config));
  files['implementation.html']=encoder.encode(options.example??'<script src="./ads.min.js"></script>\n<script async src="'+gpt+'" crossorigin="anonymous"></script>');
  manifest.configHash=hash(files['config.json']);
  manifest.files=Object.fromEntries(Object.entries(files).filter(([k])=>k!=='manifest.json').map(([k,b])=>[k,{byteSize:b.length,sha256:hash(b)}]));
  files['manifest.json']=encoder.encode(JSON.stringify(manifest));
  const {descriptor}=await describeCandidate(site,{files});
  return {files,release:{siteId:site,id:descriptor.releaseId,note:label,runtime}};
}
// Model the authenticated MAIN storage envelope. Production save/download is
// separately qualified on the compiled Worker; this fixture does not simulate it.
const publicScript='<script src="./ads.js"></script>';
const gptScript='<script async src="'+gpt+'" crossorigin="anonymous"></script>';
async function mainRelease(label,options={}) {
  const candidate=await draft(label,options);
  const files=Object.fromEntries(Object.entries(candidate.files).map(([path,bytes])=>[path,bytes.slice()]));
  const id=candidate.release.id.replace('builtin-draft-','builtin-release-');
  files['implementation.html']=encoder.encode(options.example??publicScript+'\n'+gptScript);
  const manifest={...JSON.parse(decode(files['manifest.json'])),kind:'builtin-runtime-release',releaseId:id};
  manifest.files=Object.fromEntries(Object.entries(files).filter(([path])=>path!=='manifest.json')
    .map(([path,bytes])=>[path,{byteSize:bytes.length,sha256:hash(bytes)}]));
  files['manifest.json']=encoder.encode(JSON.stringify(manifest));
  return {files,manifest,release:{id,publisher_id:site,notes:label}};
}
const input={site,actor,a:await draft('A'),b:await draft('B'),name:'Refresh comparison',testId:'p1_3401',trafficBPercent:50};
const bundle=opts=>composeAbBundle({...input,...opts});

function memoryPlan({record:r}) {
  return {schemaVersion:1,kind:'tessera-ab-report-plan',id:'abm-'+'d'.repeat(64),site,experimentId:r.id,testId:r.testId,
    recordSha256:'f'.repeat(64),zipSha256:r.bundle.zipSha256,loader:r.loader,trafficBPercent:r.trafficBPercent,
    arms:Object.fromEntries(['A','B'].map(side=>[side,{release:r.arms[side].release,runtimeVersion:'3.40.1',scriptSha256:r.arms[side].sha256,runtimeSha256:'6'.repeat(64)}])),prebidSha256:null,
    report:{networkCode:'123',inventoryPath:'/123/site/',startDate:'2026-11-17',endDate:'2026-11-18',currency:'EUR',timeZone:'Europe/Belgrade',revenueBasis:'net',revenueMetric:'total'},
    source:{savedPackageScopeVerified:true,gamReportSourceVerified:false},measurement:{collection:'disabled',coverage:'unknown',revenueReady:false},
    createdAt:'2026-11-20T16:00:00.000Z',createdBy:actor.email};
}

function page(bundle,{ready=false,managed=true,existing=false,forced=false,transport='hang',conflict=false,nativeSetConflict=false,initialSlots=[],definedSlotTargeting={}}={}){
  const files=unzipSync(bundle.zip), source=decode(files['ads.js']), scripts=[],timers=new Map(),events=[],labels=[],requests=[],commands=[],callbacks={};
  const slots=[],nativeRequests=[],nativeDisplays=[];
  let serial=0, reentered=false,slotSequence=0;
  function nativeSlot(id,targeting={}) {
    const values=new Map(Object.entries(targeting).map(([key,value])=>[key,[].concat(value)])),configs=[];
    const slot={getSlotElementId:()=>id,
      getTargeting:key=>values.get(key)?.slice()??[],
      setTargeting(key,value){values.set(key,[].concat(value));return this;},
      clearTargeting(key){if(arguments.length)values.delete(key);else values.clear();return this;},
      setConfig(settings){
        configs.push(structuredClone(settings));
        if(settings?.targeting===null)values.clear();
        else for(const [key,value] of Object.entries(settings?.targeting??{}))values.set(key,[].concat(value));
        return this;
      },
      addService(service){assert.equal(service,pubads);if(!slots.includes(this))slots.push(this);return this;},
      configs};
    return slot;
  }
  const values=new Map(conflict?[['Variant',['publisher']]]:[]);
  const pubads={getTargeting:k=>values.get(k)??[],setTargeting(k,v){
      if(nativeSetConflict==='before'&&!reentered&&k==='VersionId'){reentered=true;pubads.setTargeting('Variant','native-conflict');}
      values.set(k,[].concat(v));
      if(nativeSetConflict&&nativeSetConflict!=='before'&&!reentered&&k==='VersionId'){reentered=true;pubads.setTargeting('Variant','native-conflict');}
      return this;},
    clearTargeting(k){if(arguments.length)values.delete(k);else values.clear();return this;},getSlots:()=>slots.slice(),
    refresh(requested){labels.push([values.get('VersionId')?.[0],values.get('Variant')?.[0]]);
      nativeRequests.push(Array.from(requested??slots,slot=>slot.getSlotElementId()));}};
  const service=pubads;
  for(const row of initialSlots)nativeSlot(row.id,row.targeting).addService(service);
  const googletag={cmd:ready?{push(fn){fn();}}:commands,apiReady:ready,pubads:()=>service,
    defineSlot(_path,_sizes,id){return nativeSlot(id??'display-'+(++slotSequence),definedSlotTargeting);},
    defineOutOfPageSlot(_path,id){return nativeSlot(typeof id==='string'?id:'oop-'+(++slotSequence),definedSlotTargeting);},
    display(id){nativeDisplays.push(id);},setConfig(){}};
  const root={src:'https://publisher.example/ads.js',nonce:'test-nonce',getAttribute:k=>k==='data-ad-gpt'&&managed?'after-wrapper':null};
  const document={currentScript:root,baseURI:'https://publisher.example/',scripts:existing?[{src:gpt+'?already=1'}]:[],
    head:{appendChild(s){scripts.push(s);events.push(s.src===gpt?'gpt':'arm');}},createElement(){return {setAttribute(){}};}};
  class Clock extends Date {constructor(){super(PAGE_COUNT_STAMP);} static now(){return PAGE_COUNT_STAMP;}}
  const publisher=Object.freeze({Variant:'unrelated',VersionId:'unrelated'});
  const win={window:null,document,order:events,URL,Date:Clock,Uint32Array,googletag,adsKeywords:publisher,
    location:{origin:'https://publisher.example',search:forced?'?ad_variant=A':''},
    addEventListener(type,fn){callbacks[type]=fn;},
    crypto:{getRandomValues(a){a.fill(0xffffffff);return a;}},
    setTimeout(fn,ms){timers.set(++serial,{fn,ms});return serial;},clearTimeout(id){timers.delete(id);},
    fetch(url,opts){const body=JSON.parse(opts.body);requests.push(body);validatePageCountReceipt(body,PAGE_COUNT_STAMP);
      assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');
      if(transport==='hang')return new Promise(()=>{});
      if(transport==='throw')throw Error('blocked');
      return Promise.resolve({ok:true,json:async()=>({accepted:true,collectionId:body.collectionId,pageId:body.pageId,sequence:body.sequence})});}};
  win.window=win;vm.createContext(win);
  function run(){document.currentScript=root;vm.runInContext(source,win);assert.equal(win.adsKeywords,publisher);}
  run();
  const keywordSnapshot=JSON.stringify(publisher);
  vm.runInContext("let adsKeywords=Object.freeze({Variant:'lexical-foreign',VersionId:'lexical-foreign',articleTags:['science','culture']});",win);
  const tick=ms=>{const timer=[...timers].find(([,t])=>t.ms===ms);assert(timer);timers.delete(timer[0]);timer[1].fn();};
  return {scripts,events,requests,labels,win,run,tick,service,slots,nativeRequests,nativeDisplays,
    foreignKeywords() {
      vm.runInContext("for (var source of [window.adsKeywords,adsKeywords]) for (var key of ['Variant','VersionId']) window.googletag.pubads().setTargeting(key,source[key]);",win);
      assert.equal(JSON.stringify(publisher),keywordSnapshot);
      assert.equal(vm.runInContext("adsKeywords.Variant + ':' + adsKeywords.VersionId",win),'lexical-foreign:lexical-foreign');
    },
    foreignSetConfig() { win.googletag.setConfig({targeting:{Variant:'foreign',VersionId:'foreign',category:'science'}}); },
    snapshot:()=>win.AdVariant.snapshot(),
    memory:()=>JSON.parse(JSON.stringify(win.AdVariant.measurement())),
    pagehide(){callbacks.pagehide?.({persisted:true});},
    async settle(){for(let i=0;i<10;i++){await Promise.resolve();if([...timers.values()].some(t=>t.ms===0))tick(0);}},
    execute(s=scripts.at(-1)){
      document.currentScript=s;vm.runInContext(decode(files[new URL(s.src).pathname.slice(1)]),win);
      document.currentScript=null;s.onload?.();
    },
    drain(){googletag.apiReady=true;googletag.cmd={push(fn){fn();}};while(commands.length)commands.shift()();},
  };
}

for(const L of [plain,counted]){
 const opts=L===counted?{pageCounting:pageCountingConfig()}:{};
 test(L.AB_LOADER_VERSION+' pinned CMP-first package preserves source bytes, saved identity, download and generation retry',async()=>{
   parse(L.AB_LOADER_TEMPLATE,{ecmaVersion:5});
   assert.equal(hash(L.AB_LOADER_TEMPLATE),registry[L.AB_LOADER_VERSION].sha256);
   const b=await bundle(opts), files=unzipSync(b.zip);
   assert.equal(b.record.loader.version,L.AB_LOADER_VERSION);assert(isAbTestSchema(b.record));
   assert.equal(abGamIdentity(b.record).key,'VersionId');
   assert.deepEqual(b.record.configDiff,[{field:'revenueOptimization',a:{__DEFAULT__:{refreshBatchWindowMs:2000}},b:{__DEFAULT__:{refreshBatchWindowMs:250}}}]);
   assert.match(decode(files['implementation.html']),/data-ad-gpt="after-wrapper"/);
   assert.doesNotMatch(decode(files['implementation.html']),/gpt\.js|ads\.min\.js/);
   assert.doesNotMatch(decode(files['ads.js']),/__TESSERA|__tessera|__tcfapi|sessionStorage|localStorage|document.cookie/);
   if(L===plain)assert.doesNotMatch(decode(files['ads.js']),/pageCounting|fetch|collect\/|countSend/);
   for(const side of ['A','B'])assert.deepEqual(files[b.record.arms[side].path],input[side.toLowerCase()].files['ads.min.js']);
   const r2=memoryR2(),saved=await createAbTest(r2.bucket,{...input,...opts});
   assert.equal((await createAbTest(r2.bucket,{...input,...opts})).created,false);
   assert.deepEqual((await readAbTest(r2.bucket,site,saved.record.id)).record,saved.record);
   assert.deepEqual((await readAbZip(r2.bucket,site,saved.record.id)).bytes,b.zip);
 });
 test(L.AB_LOADER_VERSION+' script decision and wrapper precede GPT; first and refresh requests carry one identity',async()=>{
   const b=await bundle(opts),p=page(b);
   assert.deepEqual(p.events,['arm']);assert.equal(p.labels.length,0);
   p.execute();assert.deepEqual(p.events,['arm','wrapper-B','gpt']);assert.equal(p.scripts[1].nonce,'test-nonce');
   p.drain();p.service.refresh([]);p.pagehide();p.run();
   assert.deepEqual(p.labels,[[input.testId,'B'],[input.testId,'B']]);
   assert.equal(p.scripts.length,2);assert.equal(p.snapshot().blockedDuplicateLoaders,1);
   assert.equal(p.requests.length,L===counted?1:0);
   assert.equal(previewAbMemoryMeasurements(memoryPlan(b),[p.memory()]).execution.B.B,1);
 });
 test(L.AB_LOADER_VERSION+' GPT preloaded, already requested or owned by site never gets a duplicate tag',async()=>{
   const b=await bundle(opts);
   for(const settings of [{ready:true},{existing:true},{managed:false}]){
     const p=page(b,settings);p.execute();p.drain();
     assert.deepEqual(p.events,['arm','wrapper-B']);assert.deepEqual(p.labels,[[input.testId,'B']]);
   }
 });
 test(L.AB_LOADER_VERSION+' deadline, error, late arm and missing response retain original assignment, admit one runtime',async()=>{
   const b=await bundle(opts);
   for(const mode of ['error','timeout','slow-wins']){
     const p=page(b,{transport:'ack'});const slow=p.scripts[0];
     if(mode==='error')slow.onerror();else p.tick(8000);
     const control=p.scripts[1];
     p.execute(mode==='slow-wins'?slow:control);p.execute(mode==='slow-wins'?control:slow);
     p.drain();await p.settle();
     assert.deepEqual(p.events,['arm','arm',mode==='slow-wins'?'wrapper-B':'wrapper-A','gpt']);
     assert.deepEqual(p.labels,[[input.testId,'B']]);assert.equal(p.snapshot().originalVariant,'B');
     const results=previewAbMemoryMeasurements(memoryPlan(b),[p.memory()]);
     assert.equal(results.execution.B[mode==='slow-wins'?'B':'A'],1);
     if(L===counted) {
       assert.equal(new Set(p.requests.map(r=>r.pageId)).size,1);assert.equal(p.requests.at(-1).assigned,'B');
       assert.equal(p.requests.at(-1).observations.executed,mode==='slow-wins'?'B':'A');
     }
   }
 });
 test(L.AB_LOADER_VERSION+' pre-existing GPT labels are preserved, QA stays out of measurements',async()=>{
   const b=await bundle(opts),forced=page(b,{forced:true}),conflict=page(b,{conflict:true});
   forced.execute();forced.drain();assert.equal(forced.requests.length,0);assert.equal(forced.snapshot().originalVariant,null);
   assert.deepEqual(forced.labels,[[undefined,undefined]]);
   conflict.execute();conflict.drain();assert.equal(conflict.snapshot().exclusionReason,'excluded-key-conflict');
   assert.deepEqual(conflict.labels,[[undefined,'publisher']]);
 });
}
test('counting transport failure never blocks startup, terminal failure does not load GPT',async()=>{
  const b=await bundle({pageCounting:pageCountingConfig()}),p=page(b,{transport:'throw'});
  p.execute();p.drain();assert.deepEqual(p.labels,[[input.testId,'B']]);
  const failed=page(b,{transport:'ack'});failed.scripts[0].onerror();failed.scripts[1].onerror();await failed.settle();
  assert.equal(failed.requests.at(-1).observations.terminalFailure,true);assert.deepEqual(failed.events,['arm','arm']);
});
test('refuse mismatched CMP, Prebid, mixed runtimes, stale startup guard and unselected counting before writing',async()=>{
  for(const [opts,code] of [
    [{a:await neutralDraft()},'cmp-pair-required'],
    [{a:await draft('different',{mode:'monitor'})},'consent-differs'],
    [{a:await draft('different',{prebid:true})},'cmp-package-invalid'],
    [{a:await draft('different',{third:''})},'startup-guard-missing'],
    [{loaderVersion:'1.5.0'},'cmp-loader-required'],
    [{loaderVersion:'1.6.3'},'cmp-loader-required'],
    [{pageCounting:pageCountingConfig(),loaderVersion:'1.6.2'},'cmp-loader-required'],
    [{reportingKey:'TestId'},'neutral-version-id-required']]){
      const checked=await checkAbCompatibility({...input,...opts});
      assert.equal(checked.refusal?.code,code);await assert.rejects(bundle(opts),error=>error.code===code);
    }
});

test('counted 3.40.1 ZIP registration binds immutable source scripts and deduplicates real SQLite receipts',async()=>{
  const {store,S,C}=await import('../support/ab-page-count-fixture.mjs');
  const db=store(),r2=memoryR2(),origin='https://publisher.example';
  try {
    const provider=S.createPageCountingProvider({env:db.env,site,actor,domain:'publisher.example',
      endpoint:'https://measurement.example'+C.PAGE_COUNT_ENDPOINT,now:()=>PAGE_COUNT_STAMP});
    const opts=pageCountingConfig();
    const pageCounting=await provider.prepare({...input,options:{population:opts.population,timeZone:opts.timeZone,
      allowedOrigins:[origin],startsAt:opts.startsAt,endsAt:opts.endsAt}});
    const saved=await createAbTest(r2.bucket,{...input,pageCounting});
    await provider.register(saved);await provider.register(saved);
    const p=page(await bundle({pageCounting}),{transport:'ack'});
    p.scripts[0].onerror();p.execute();p.drain();await p.settle();
    assert(p.requests.length>=2);
    for(const req of [...p.requests,...p.requests.toReversed()]){
      const receipt=await S.receivePageCount(db.env,req,{origin,now:PAGE_COUNT_STAMP});
      assert.equal(receipt.accepted,true);
    }
    const detail=await S.readPageCounts(db.env,{site,...saved,now:PAGE_COUNT_STAMP});
    assert.equal(detail.source.reportingKey,'VersionId');assert.equal(detail.source.loader.version,'1.6.3');
    assert.equal(detail.totals.B.received,1);assert.equal(detail.totals.B.executedA,1);assert.equal(detail.totals.B.fallback,1);
    assert.equal(detail.totals.A.received,0);assert.equal(detail.revenueReady,false);
    await assert.rejects(S.receivePageCount(db.env,p.requests[0],{origin:'https://other.example',now:PAGE_COUNT_STAMP}),e=>e.status===403);
  } finally {db.close();}
});

for (const L of [plain,counted]) {
  const opts=L===counted?{pageCounting:pageCountingConfig()}:{};
  test(L.AB_LOADER_VERSION+' preserves assignment against global and lexical publisher keyword setters',async()=>{
    const b=await bundle(opts),p=page(b);
    p.execute();p.drain();
    assert.deepEqual(p.labels,[[input.testId,'B']]);
    p.foreignKeywords();p.service.refresh([]);
    p.foreignKeywords();p.service.refresh([]);
    assert.deepEqual(p.labels,Array.from({length:3},()=>[input.testId,'B']));
    assert.equal(p.snapshot().originalVariant,'B');
    assert.equal(p.snapshot().exclusionReason,null);
    assert.equal(p.memory().loader.version,L.AB_LOADER_VERSION);
    assert.equal(previewAbMemoryMeasurements(memoryPlan(b),[p.memory()]).execution.B.B,1);
    p.pagehide();await p.settle();
    assert.equal(p.requests.length,L===counted?1:0);
    for (const row of p.requests) assert.equal(row.assigned,'B');
  });
  test(L.AB_LOADER_VERSION+' clears owned measurement labels after publisher clear or page config conflict',async()=>{
    const b=await bundle(opts);
    for (const change of [
      p=>p.service.clearTargeting('Variant'),
      p=>p.service.clearTargeting(),
      p=>p.foreignSetConfig(),
    ]) {
      const p=page(b);p.execute();p.drain();
      assert.deepEqual(p.labels,[[input.testId,'B']]);
      change(p);p.service.refresh([]);
      assert.notEqual(p.labels.at(-1)[0],input.testId,'An excluded document cannot retain the owned VersionId at native handoff');
      assert(p.snapshot().exclusionReason,'The conflict must be visible in diagnostics');
      assert.equal(p.snapshot().originalVariant,'B','An exclusion cannot relabel the original assignment');
      p.pagehide();await p.settle();
      for (const row of p.requests) assert.equal(row.assigned,'B');
      assert.equal(L===plain?p.requests.length:0,0);
    }
  });
  test(L.AB_LOADER_VERSION+' protects newly defined display and OOP slots without removing eligible peers or ordinary targeting',async()=>{
    const b=await bundle(opts),p=page(b);
    p.execute();p.drain();
    const first=p.win.googletag.defineSlot('/123/display',[[300,250]],'first').addService(p.service);
    const peer=p.win.googletag.defineSlot('/123/display',[[300,250]],'peer').addService(p.service);
    const oop=p.win.googletag.defineOutOfPageSlot('/123/oop','interstitial').addService(p.service);
    for (const slot of [first,peer,oop]) {
      assert.equal(slot.setTargeting('Variant','foreign-slot'),slot);
      assert.equal(slot.setTargeting('VersionId','foreign-slot'),slot);
      slot.setTargeting('category',['science','culture']);
      const settings=Object.freeze({targeting:Object.freeze({Variant:'foreign',VersionId:'foreign',position:'article'}),collapseDiv:'ON_NO_FILL'});
      assert.equal(slot.setConfig(settings),slot);
      assert.deepEqual(slot.getTargeting('Variant'),[]);
      assert.deepEqual(slot.getTargeting('VersionId'),[]);
      assert.deepEqual(slot.getTargeting('category'),['science','culture']);
      assert.deepEqual(slot.getTargeting('position'),['article']);
      assert.deepEqual(slot.configs.at(-1),{targeting:{position:'article'},collapseDiv:'ON_NO_FILL'});
      assert.equal(settings.targeting.Variant,'foreign','Cleaning a native call cannot mutate publisher input');
    }
    p.service.setTargeting('category',['science']);p.foreignKeywords();
    p.service.refresh([first,peer,oop]);
    p.service.refresh();
    assert.deepEqual(p.nativeRequests,[[],['first','peer','interstitial'],['first','peer','interstitial']],
      'Ownership protection cannot split a permitted native refresh or remove a peer');
    assert.deepEqual(p.labels,Array.from({length:3},()=>[input.testId,'B']));
    assert.deepEqual(p.service.getTargeting('category'),['science']);
    assert.equal(p.snapshot().exclusionReason,null);
    p.pagehide();await p.settle();
    assert.equal(p.requests.length,L===counted?1:0);
  });
  test(L.AB_LOADER_VERSION+' pre-labelled native matching VersionId holds the whole document and preserves foreign keys',async()=>{
    const b=await bundle(opts),foreign={Variant:['publisher'],VersionId:[input.testId],category:['news']};
    const p=page(b,{ready:true,initialSlots:[{id:'pre-existing',targeting:foreign}],transport:'ack'});
    const slot=p.slots[0];
    assert.throws(()=>p.execute(),/A\/B startup held/);
    assert.throws(()=>p.service.refresh([slot]),/A\/B startup held/);
    assert.throws(()=>p.win.googletag.display('pre-existing'),/A\/B startup held/);
    for (const [key,values] of Object.entries(foreign)) assert.deepEqual(slot.getTargeting(key),values);
    assert.deepEqual(p.nativeRequests,[],'A held startup must not reach native refresh');
    assert.deepEqual(p.nativeDisplays,[],'A held startup must not reach native display');
    assert.deepEqual(p.labels,[]);
    assert.equal(p.snapshot().originalVariant,'B');
    assert.equal(p.snapshot().exclusionReason,'excluded-key-conflict');
    p.pagehide();await p.settle();
    if (L===plain) assert.equal(p.requests.length,0);
    else {
      assert(p.requests.length>0);
      for (const row of p.requests) assert.equal(row.assigned,'B');
      assert.equal(p.requests.at(-1).observations.excluded,true);
    }
  });
  test(L.AB_LOADER_VERSION+' foreign Variant-only or different VersionId retains full unmeasured native delivery',async()=>{
    const b=await bundle(opts);
    for (const foreign of [{Variant:['A'],category:['news']},{Variant:['A'],VersionId:['publisher-version'],category:['news']}]) {
      for (const existing of [true,false]) {
        const p=page(b,{ready:true,transport:'ack',...(existing?{initialSlots:[{id:'foreign',targeting:foreign}]}:{definedSlotTargeting:foreign})});
        const slot=existing?p.slots[0]:p.win.googletag.defineSlot('/123/display',[[300,250]],'foreign').addService(p.service);
        p.execute();
        const peer=p.win.googletag.defineSlot('/123/peer',[[300,250]],'peer').addService(p.service);
        p.service.refresh([slot,peer]);p.service.refresh();p.win.googletag.display('peer');
        assert.deepEqual(p.nativeRequests,[[],['foreign','peer'],['foreign','peer']]);
        assert.deepEqual(p.nativeDisplays,['peer']);
        assert(p.labels.every(([version,variant])=>version===undefined&&variant===undefined));
        for (const [key,values] of Object.entries(foreign)) assert.deepEqual(slot.getTargeting(key),values);
        assert.deepEqual(p.service.getTargeting('VersionId'),[]);
        assert.deepEqual(p.service.getTargeting('Variant'),[]);
        assert.equal(p.snapshot().exclusionReason,'excluded-key-conflict');
        assert.equal(p.snapshot().originalVariant,'B');
        p.pagehide();await p.settle();
        for (const row of p.requests) assert.equal(row.assigned,'B');
        if (L===plain) assert.equal(p.requests.length,0);
        else assert.equal(p.requests.at(-1).observations.excluded,true);
      }
    }
  });
  test(L.AB_LOADER_VERSION+' unsupported requested slot ownership throws before any member of a later batch is sent',async()=>{
    const b=await bundle(opts),p=page(b);p.execute();p.drain();
    const peer=p.win.googletag.defineSlot('/123/display',[[300,250]],'eligible-peer').addService(p.service);
    const unknown={getTargeting:key=>key==='Variant'?['foreign-slot']:[]};
    assert.throws(()=>p.service.refresh([peer,unknown]),/A\/B startup held/);
    assert.throws(()=>p.service.refresh([peer]),/A\/B startup held/,'The unsupported startup stays held until reload');
    assert.throws(()=>p.win.googletag.display('eligible-peer'),/A\/B startup held/);
    assert.deepEqual(p.nativeRequests,[[]]);
    assert.deepEqual(p.nativeDisplays,[]);
    assert.deepEqual(unknown.getTargeting('Variant'),['foreign-slot']);
    assert.deepEqual(peer.getTargeting('Variant'),[]);
    assert.equal(p.snapshot().originalVariant,'B');
  });
  test(L.AB_LOADER_VERSION+' replacement page getters or slot enumeration hold all subsequent native requests',async()=>{
    const b=await bundle(opts);
    for (const method of ['getTargeting','getSlots']) {
      const p=page(b,{transport:'ack'});p.execute();p.drain();
      const peer=p.win.googletag.defineSlot('/123/display',[[300,250]],'existing-peer').addService(p.service);
      peer.setTargeting('category','science');
      const original=p.service[method];
      p.service[method]=()=>[];
      assert.throws(()=>p.service.refresh([peer]),/A\/B startup held/,method+' ownership changed');
      assert.throws(()=>p.win.googletag.display('existing-peer'),/A\/B startup held/);
      p.service[method]=original;
      assert.throws(()=>p.service.refresh([peer]),/A\/B startup held/,'Restoring a getter cannot undo the required reload');
      assert.deepEqual(p.nativeRequests,[[]],'Only the original successful native request may have been sent');
      assert.deepEqual(p.nativeDisplays,[]);
      assert.deepEqual(peer.getTargeting('category'),['science']);
      assert.equal(p.snapshot().originalVariant,'B');
      p.pagehide();await p.settle();
      if (L===plain) assert.equal(p.requests.length,0);
      else {
        assert(p.requests.length>0);
        for (const row of p.requests) assert.equal(row.assigned,'B');
        assert.equal(p.requests.at(-1).observations.excluded,true);
      }
    }
  });
  test(L.AB_LOADER_VERSION+' reentrant native targeting conflict clears both owned keys before and after the native commit',async()=>{
    const b=await bundle(opts);
    for (const nativeSetConflict of ['before','after']) {
      const p=page(b,{nativeSetConflict,transport:'ack'});
      p.execute();p.drain();p.service.refresh([]);
      assert.deepEqual(p.labels,[[undefined,undefined],[undefined,undefined]],
        'A reentrant native setter cannot leave an orphaned owned page key after unwind: '+nativeSetConflict);
      assert.equal(p.snapshot().exclusionReason,'excluded-key-conflict');
      assert.equal(p.snapshot().originalVariant,'B');
      p.pagehide();await p.settle();
      for (const row of p.requests) assert.equal(row.assigned,'B');
      if (L===plain) assert.equal(p.requests.length,0);
      else assert.equal(p.requests.at(-1).observations.excluded,true,'Excluded accounting retains the original assignment');
    }
  });
  test(L.AB_LOADER_VERSION+' strict renderer accepts only exact 3.40.1 arm metadata and its own registered pin',async()=>{
    const b=await bundle(opts);
    const config={schema:L.AB_LOADER_CONFIG_SCHEMA,id:b.id,site,testId:input.testId,name:input.name,
      trafficBPercent:input.trafficBPercent,arms:b.record.arms,loader:b.record.loader,...opts};
    assert.equal(L.renderAbLoader(config),decode(b.files['ads.js']));
    for (const change of [
      c=>{c.arms.A.runtimeVersion='3.40.0';},
      c=>{c.arms.B.runtimeVersion='3.40.0';},
      c=>{c.loader.sha256='f'.repeat(64);},
      c=>{c.arms.A.path='r/another/ads.js';},
      c=>{c.extra='unrecognized';},
    ]) {
      const value=structuredClone(config);change(value);
      assert.throws(()=>L.renderAbLoader(value));
    }
  });
}

test('3.40.1 mixed versions, different runtime pins and corrupt arm bytes refuse before any R2 write',async()=>{
  const corrupt=await draft('corrupt');corrupt.files['ads.min.js']=encoder.encode(decode(corrupt.files['ads.min.js'])+'\n/* changed */');
  for (const [changes,code] of [
    [{a:await draft('old',{version:'3.40.0'})},'cmp-pair-required'],
    [{b:await draft('old',{version:'3.40.0'})},'cmp-pair-required'],
    [{a:await draft('different-pin',{runtimeSha:'7'.repeat(64)})},'cmp-runtime-differs'],
    [{a:await draft('different-cmp',{mode:'observe'})},'consent-differs'],
    [{a:await draft('prebid',{prebid:true})},'cmp-package-invalid'],
    [{a:corrupt},'package-unverified'],
  ]) {
    const r2=memoryR2();
    await assert.rejects(createAbTest(r2.bucket,{...input,...changes}),error=>error.code===code);
    assert.deepEqual(r2.log.puts,[],'Refusal must precede an immutable file or TestId claim write');
    assert.equal(r2.objects.size,0);
  }
});

for (const L of [plain,counted]) {
  test(L.AB_LOADER_VERSION+' accepts verified MAIN releases with the public ads.js example and preserves saved arm bytes',async()=>{
    const opts=L===counted?{pageCounting:pageCountingConfig()}:{};
    const a=await mainRelease('MAIN A'),b=await mainRelease('MAIN B');
    const sources={A:a,B:b};
    const fingerprints=Object.fromEntries(Object.entries(sources).map(([side,pkg])=>[side,
      Object.fromEntries(Object.entries(pkg.files).map(([path,bytes])=>[path,hash(bytes)]))]));
    for (const pkg of Object.values(sources)) {
      assert.equal(pkg.manifest.kind,'builtin-runtime-release');
      assert.equal(pkg.manifest.releaseId,pkg.release.id);
      assert.equal(pkg.manifest.siteId,pkg.release.publisher_id);
      assert.equal(hash(pkg.files['implementation.html']),pkg.manifest.files['implementation.html'].sha256);
      assert.equal(decode(pkg.files['implementation.html']),publicScript+'\n'+gptScript);
    }
    const value={...input,a,b,...opts};
    assert.equal((await checkAbCompatibility(value)).compatible,true);
    const composed=await composeAbBundle(value),files=unzipSync(composed.zip);
    assert.equal(composed.record.loader.version,L.AB_LOADER_VERSION);
    assert.equal(decode(files['implementation.html']),'<script data-ad-gpt="after-wrapper" src="./ads.js"></script>\n');
    for (const [side,pkg] of Object.entries(sources)) {
      assert.deepEqual(files[composed.record.arms[side].path],pkg.files['ads.min.js']);
      assert.deepEqual(Object.fromEntries(Object.entries(pkg.files).map(([path,bytes])=>[path,hash(bytes)])),fingerprints[side]);
    }
    const r2=memoryR2(),saved=await createAbTest(r2.bucket,value);
    const reopened=await readAbTest(r2.bucket,site,saved.record.id);
    assert.equal(reopened.record.loader.version,L.AB_LOADER_VERSION);
    assert.deepEqual((await readAbZip(r2.bucket,site,saved.record.id)).bytes,composed.zip);
    const puts=r2.log.puts.length;
    assert.equal((await createAbTest(r2.bucket,value)).created,false);
    assert.equal(r2.log.puts.length,puts,'Retry must reuse the exact saved MAIN A/B ZIP');
    const p=page(composed);p.execute();p.drain();p.foreignKeywords();p.service.refresh([]);p.pagehide();await p.settle();
    assert.deepEqual(p.events,['arm','wrapper-MAIN B','gpt']);
    assert.deepEqual(p.labels,[[input.testId,'B'],[input.testId,'B']]);
    assert.equal(p.requests.length,L===counted?1:0);
    assert.equal(previewAbMemoryMeasurements(memoryPlan(composed),[p.memory()]).execution.B.B,1);
  });
}

test('verified 3.40.1 MAIN examples still reject missing, duplicate or reordered delivery tags before storage',async()=>{
  const b=await mainRelease('MAIN B');
  const examples=[
    gptScript,
    publicScript,
    publicScript+'\n'+publicScript+'\n'+gptScript,
    publicScript+'\n<script src="./ads.min.js"></script>\n'+gptScript,
    publicScript+'\n'+gptScript+'\n'+gptScript,
    gptScript+'\n'+publicScript,
    '<script src="./ads.min.js"></script>\n'+gptScript,
  ];
  for (const [index,example] of examples.entries()) {
    const a=await mainRelease('Invalid MAIN '+index,{example}),value={...input,a,b};
    assert.equal(hash(a.files['implementation.html']),a.manifest.files['implementation.html'].sha256,
      'This case must pass manifest hashing before the stricter delivery-order check');
    assert.equal((await checkAbCompatibility(value)).refusal.code,'cmp-example-invalid');
    const r2=memoryR2();
    await assert.rejects(createAbTest(r2.bucket,value),error=>error.code==='cmp-example-invalid');
    assert.deepEqual(r2.log.puts,[]);assert.equal(r2.objects.size,0);
  }
  const draftPublic=await draft('Draft public tag',{example:publicScript+'\n'+gptScript});
  const oldPublic=await mainRelease('Earlier MAIN public tag',{version:'3.40.0'});
  for (const value of [
    {...input,a:draftPublic},
    {...input,a:oldPublic,b:await mainRelease('Earlier MAIN B',{version:'3.40.0'})},
  ]) {
    const r2=memoryR2();
    assert.equal((await checkAbCompatibility(value)).refusal.code,'cmp-example-invalid');
    await assert.rejects(createAbTest(r2.bucket,value),error=>error.code==='cmp-example-invalid');
    assert.deepEqual(r2.log.puts,[]);
  }
});

test('MAIN public example support never bypasses source ownership or complete manifest hashing',async()=>{
  const b=await mainRelease('Verified MAIN B');
  for (const change of [
    pkg=>{pkg.files['implementation.html']=encoder.encode(decode(pkg.files['implementation.html'])+'\n<!-- altered after save -->');},
    pkg=>{pkg.release.publisher_id='another-site';},
    pkg=>{pkg.manifest.kind='builtin-runtime-candidate';},
    pkg=>{pkg.manifest.releaseId='builtin-release-'+'0'.repeat(64);},
    pkg=>{pkg.manifest.files['implementation.html'].sha256='0'.repeat(64);},
    pkg=>{delete pkg.manifest.files['implementation.html'];},
  ]) {
    const a=await mainRelease('Altered MAIN A');change(a);
    a.files['manifest.json']=encoder.encode(JSON.stringify(a.manifest));
    const value={...input,a,b},r2=memoryR2();
    assert.equal((await checkAbCompatibility(value)).refusal.code,'package-unverified');
    await assert.rejects(createAbTest(r2.bucket,value),error=>error.code==='package-unverified');
    assert.deepEqual(r2.log.puts,[]);assert.equal(r2.objects.size,0);
  }
});
