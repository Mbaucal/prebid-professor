import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {parse} from 'acorn';
import {unzipSync} from 'fflate';
import * as plain from '../../worker/experiments/ab-loader-1.6.0.mjs';
import * as counted from '../../worker/experiments/ab-loader-1.6.1.mjs';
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

// Synthetic saved scripts use the real neutral startup guard. Each requests
// only a simulated slot. No storage, network or real ad service is available.
async function draft(label, options={}) {
  const pkg=await neutralDraft({label,third:options.third,script:`
    window.order.push('wrapper-' + window.arm);
    window.googletag.cmd.push(function() { window.googletag.pubads().refresh([]); });
  `});
  const files=pkg.files, manifest=JSON.parse(decode(files['manifest.json']));
  const runtime={...manifest.runtime,runtimeId:'ad-runtime-3.40.0',runtimeVersion:'3.40.0',runtimeSha256:'6'.repeat(64),
    capabilities:['neutral-publisher-output','consent-lifecycle','gpt-only','refresh-dispatch','revenue-optimization']};
  const config={schemaVersion:1,siteId:site,runtime,prebidBuild:options.prebid?manifest.prebidBuild:null,core:{generatorProfileId:runtime.runtimeId,gamPath:'/123/site/'},options:{enablePrebid:Boolean(options.prebid)},
    publisherBindings:{slot:{gamPath:'/123/site/position'}},consentLifecycle:{mode:options.mode??'recover',stallAfterMs:30000},
    revenueOptimization:{scopes:{__DEFAULT__:{refreshBatchWindowMs:label==='A'?2000:250}}}};
  if (!options.prebid) delete files['prebid.js'];
  manifest.prebidBuild=config.prebidBuild;manifest.runtime=runtime;
  files['config.json']=encoder.encode(JSON.stringify(config));
  files['implementation.html']=encoder.encode('<script src="./ads.min.js"></script>\n<script async src="'+gpt+'" crossorigin="anonymous"></script>');
  manifest.configHash=hash(files['config.json']);
  manifest.files=Object.fromEntries(Object.entries(files).filter(([k])=>k!=='manifest.json').map(([k,b])=>[k,{byteSize:b.length,sha256:hash(b)}]));
  files['manifest.json']=encoder.encode(JSON.stringify(manifest));
  const {descriptor}=await describeCandidate(site,{files});
  return {files,release:{siteId:site,id:descriptor.releaseId,note:label,runtime}};
}
const input={site,actor,a:await draft('A'),b:await draft('B'),name:'Refresh comparison',testId:'p1_340',trafficBPercent:50};
const bundle=opts=>composeAbBundle({...input,...opts});

function memoryPlan({record:r}) {
  return {schemaVersion:1,kind:'tessera-ab-report-plan',id:'abm-'+'d'.repeat(64),site,experimentId:r.id,testId:r.testId,
    recordSha256:'f'.repeat(64),zipSha256:r.bundle.zipSha256,loader:r.loader,trafficBPercent:r.trafficBPercent,
    arms:Object.fromEntries(['A','B'].map(side=>[side,{release:r.arms[side].release,runtimeVersion:'3.40.0',scriptSha256:r.arms[side].sha256,runtimeSha256:'6'.repeat(64)}])),prebidSha256:null,
    report:{networkCode:'123',inventoryPath:'/123/site/',startDate:'2026-11-17',endDate:'2026-11-18',currency:'EUR',timeZone:'Europe/Belgrade',revenueBasis:'net',revenueMetric:'total'},
    source:{savedPackageScopeVerified:true,gamReportSourceVerified:false},measurement:{collection:'disabled',coverage:'unknown',revenueReady:false},
    createdAt:'2026-11-20T16:00:00.000Z',createdBy:actor.email};
}

function page(bundle,{ready=false,managed=true,existing=false,forced=false,transport='hang',conflict=false}={}){
  const files=unzipSync(bundle.zip), source=decode(files['ads.js']), scripts=[],timers=new Map(),events=[],labels=[],requests=[],commands=[],callbacks={};
  let serial=0;
  const values=new Map(conflict?[['Variant',['publisher']]]:[]);
  const service={getTargeting:k=>values.get(k)??[],setTargeting(k,v){values.set(k,[].concat(v));return this;},
    clearTargeting(k){values.delete(k);return this;},getSlots:()=>[],
    refresh(){labels.push([values.get('VersionId')?.[0],values.get('Variant')?.[0]]);}};
  const googletag={cmd:ready?{push(fn){fn();}}:commands,apiReady:ready,pubads:()=>service,display(){},setConfig(){}};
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
  const tick=ms=>{const timer=[...timers].find(([,t])=>t.ms===ms);assert(timer);timers.delete(timer[0]);timer[1].fn();};
  return {scripts,events,requests,labels,win,run,tick,service,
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
    [{loaderVersion:'1.6.1'},'cmp-loader-required'],
    [{pageCounting:pageCountingConfig(),loaderVersion:'1.6.0'},'cmp-loader-required'],
    [{reportingKey:'TestId'},'neutral-version-id-required']]){
      const checked=await checkAbCompatibility({...input,...opts});
      assert.equal(checked.refusal?.code,code);await assert.rejects(bundle(opts),error=>error.code===code);
    }
});

test('counted 3.40.0 ZIP registration binds immutable source scripts and deduplicates real SQLite receipts',async()=>{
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
    assert.equal(detail.source.reportingKey,'VersionId');assert.equal(detail.source.loader.version,'1.6.1');
    assert.equal(detail.totals.B.received,1);assert.equal(detail.totals.B.executedA,1);assert.equal(detail.totals.B.fallback,1);
    assert.equal(detail.totals.A.received,0);assert.equal(detail.revenueReady,false);
    await assert.rejects(S.receivePageCount(db.env,p.requests[0],{origin:'https://other.example',now:PAGE_COUNT_STAMP}),e=>e.status===403);
  } finally {db.close();}
});
