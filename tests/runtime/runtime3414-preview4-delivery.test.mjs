/* MBA-534. Entire generated programs from zipped package bytes, offline only.
 * All GPT reads/writes, consent, Prebid bids, rendering and time are emulated.
 * The generated ads.js and ads.min.js are executed verbatim in the staged page. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {zipSync,unzipSync} from 'fflate';
import {parse} from 'acorn';
import {walk3412} from '../../worker/runtime-3412/publisher.mjs';
import {assertHtml3414Preview4ProgramContract} from '../../scripts/html3414-preview4-parity-contract.mjs';
import {createArtifactBuilder3414Preview4} from '../../worker/runtime-3414-preview4/artifact-candidate.mjs';
import {descriptor as selected} from '../../.generated/runtime-3414-preview4-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {checkedPrebid341} from '../support/runtime341-native-fixture.mjs';
import {stagedParsePage,returningVisitor} from '../support/staged-parse-page.mjs';
import {fakePrebid} from './bid-cache323-page.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

const stamp='20270102_100000';
const decode=bytes=>new TextDecoder().decode(bytes);
const deprecatedMethods=['setTargeting','clearTargeting','getTargeting','getTargetingKeys','updateTargetingFromMap','enableSingleRequest','setCentering','collapseEmptyDivs','disableInitialLoad'];
const manifestHash=(b,algorithm,encoding='hex')=>createHash(algorithm).update(b).digest(encoding);
function snapshotFor(projection,{gate=false,generic=false}={}) {
 const snapshot=bidCacheSite({takeOver:projection==='extended-gam'}),config=JSON.parse(snapshot.config.config_json);
 config.enablePrebid=projection==='native';
 if(gate)config.runtimeControls.keywordGate={enabled:true,key:'segment',values:['blocked'],pauseRefresh:false};
 if(!generic)config.runtimeControls.publisherCompatibility={schemaVersion:1,enabled:true,keywordSource:'window',duplicateDomIds:'visible-only',
   sendPosition:true,legacyRefreshBucket:true,articleTagsMode:'multiple',fallbackToTags:true,units:{P1:{domId:'publisher-slot',gamPath:'/999/news/Original',position:'Sponsored'}}};
 snapshot.config.config_json=JSON.stringify(config);
 snapshot.units.find(u=>u.code==='P1').type='BTF';
 snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:true,minSeconds:30,minViewPct:60,exitViewPct:59,accumulateViewTime:true,checkEveryMs:1000}})},
   {rule_key:'__BTF__',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:500,renderMarginPx:500}})}];
 return snapshot;
}
async function build(projection,options) {
 const snapshot=snapshotFor(projection,options),before=structuredClone(snapshot);
 const proof=projection==='native'?await checkedPrebid341(snapshot):null;
 const candidate=await createArtifactBuilder3414Preview4(selected)({snapshot,pin:pinRuntime(selected,{allowPreview:true}),prebid:proof?.prebid??null,buildTimestamp:stamp});
 assert.deepEqual(snapshot,before);
 const files=unzipSync(zipSync(candidate.files,{level:0})),manifest=JSON.parse(decode(files['manifest.json']));
 assert.equal(manifest.mode.projection,projection);
 assert.equal(manifest.runtime.runtimeVersion,selected.version);
 const config=JSON.parse(decode(files['config.json']));
 for(const name of ['ads.js','ads.min.js'])assert.equal(assertHtml3414Preview4ProgramContract(decode(files[name]),{mode:manifest.mode,config}).runtimeId,selected.id);
 for(const [name,info] of Object.entries(manifest.files)){
   assert.equal(info.sha256,manifestHash(files[name],'sha256'));
   assert.equal(info.byteSize,files[name].length);
 }
 if(proof)assert.deepEqual(files['prebid.js'],new Uint8Array(proof.prebid.bytes));
 else assert(!files['prebid.js']);
 return files;
}
function recordApi(destination,available,log,store,config){
 const set=(key,item)=>{if(item===null)store.delete(key);else store.set(key,[].concat(item).map(String));};
 const old={
  getTargeting:key=>[...(store.get(key)||[])],getTargetingKeys:()=>[...store.keys()],
  setTargeting(key,item){set(key,item);return destination;},
  clearTargeting(key){assert.notEqual(key,undefined);store.delete(key);return destination;},
  updateTargetingFromMap(map){for(const [k,v] of Object.entries(map))set(k,v);return destination;},
  enableSingleRequest(){config.singleRequest=true;return true;},setCentering(v){config.centering=v;},
  collapseEmptyDivs(v){config.collapseDiv=v?'BEFORE_FETCH':'ON_NO_FILL';},disableInitialLoad(){config.disableInitialLoad=true;}
 };
 for(const key of deprecatedMethods){
   delete destination[key];
   if(available)destination[key]=(...args)=>{log.push(key);return old[key](...args);};
 }
 return {
  setConfig(data){
   for(const [k,v] of Object.entries(data)){
    if(k!=='targeting'){config[k]=v;continue;}
    assert(v && typeof v==='object','Clearing the whole targeting map destroys publisher keys');
    for(const [key,value] of Object.entries(v))set(key,value);
   }
  },
  getConfig(key){
   assert(key==='targeting'||(Array.isArray(key)&&key.includes('targeting')));
   return {targeting:Object.fromEntries([...store].map(([k,v])=>[k,v.slice()]))};
  }
 };
}
function instrument(page,available){
 const {googletag:g,service}=page,reads=[],calls=[],slotMaps=new Map(),config={},pageMap=new Map([['publisher_global',['global-keep']]]);
 const pageAPI=recordApi(service,available,reads,pageMap,config);
 g.cmd.push(()=>{
  Object.assign(g,pageAPI);
  const define=g.defineSlot,refresh=service.refresh;
  g.defineSlot=(...args)=>{
   const slot=define(...args),map=new Map([['publisher_slot',['slot-keep']]]);
   slotMaps.set(slot,map);Object.assign(slot,recordApi(slot,available,reads,map,{}));
   return slot;
  };
  service.refresh=function(list,...args){
   const copy=m=>Object.fromEntries([...m].sort().map(([k,v])=>[k,[...v]]));
   calls.push({at:page.clock.now()-1700000000000,config:{...config},page:copy(pageMap),slots:Array.from(list,s=>({path:s.getAdUnitPath(),keys:copy(slotMaps.get(s))}))});
   return refresh.call(this,list,...args);
  };
 });
 return {calls,reads,slotMaps,pageMap,config};
}
async function render(files,name,{available=false,gate=false,generic=false,missingSdk=false}={}){
 const page=stagedParsePage(decode(files[name]),{creatives:true,liveIntersections:true,consentData:returningVisitor()});
 const stats=instrument(page,available),win=page.context;
 const {head,currentScript}=page.document;currentScript.src=currentScript.getAttribute('src');win.URL=URL;win.crypto=globalThis.crypto;
 win.adsKeywords={category:'Sports',tags:'One, Two',segment:'free'};
 const sdkEvents=[],auctions=[],timeouts=[];
 const append=head.appendChild.bind(head);
 head.appendChild=function(node){
  const result=append(node);
  if(node.tagName==='SCRIPT'&&node.src?.endsWith('prebid.js')){
   sdkEvents.push({src:node.src,integrity:node.integrity});
   page.clock.setTimeout(()=>{
    if(missingSdk)return node.onerror();
    const state=fakePrebid(page.clock,{modules:['tcfControl'],respond:auction=>{
     auctions.push(auction.codes);
     return auction.codes.map(code=>({code,bidder:'pubmatic',cpm:1.5})).filter(()=>auction.index<2);
    }});
    // The legacy synthetic responder emits bidRequested without per-bid IDs.
    // Give each request a stable ID before the wrapper's own listeners run.
    const requestId=(auction,bidder,code)=>auction+'/'+bidder+'/'+code;
    state.pb.onEvent('bidRequested',event=>{
      const auction=state.auctions.find(a=>a.id===event.auctionId);
      event.bids=auction.codes.map(adUnitCode=>({adUnitCode,bidId:requestId(event.auctionId,event.bidderCode,adUnitCode)}));
    });
    state.pb.onEvent('bidResponse',bid=>{bid.requestId=requestId(bid.auctionId,bid.bidderCode,bid.adUnitCode);});
    state.pb.getBidResponsesForAdUnitCode=code=>({bids:state.bids.filter(b=>b.adUnitCode===code)});
    state.pb.getBidResponseByAdId=id=>state.bids.find(b=>b.adId===id);
    const request=state.pb.requestBids;
    state.pb.requestBids=options=>{
      // One timeout, after both initial bids and a natural no-bid.
      if(state.auctions.length===3){timeouts.push(page.clock.now());return request({...options,bidsBackHandler:()=>{}});}
      return request(options);
    };
    const pending=win.pbjs.que.slice();Object.assign(win.pbjs,state.pb,{libLoaded:true});
    for(const fn of pending)fn();
    node.onload();
   },10);
  }
  return result;
 };
 page.run();await page.tick(10);page.gpt();await page.tick(10);
 page.openBody().parse([{id:'Billboard',className:'wrapperAd',width:970,after:1600},{id:generic?'P1':'publisher-slot',className:'wrapperAd',width:320}]);
 await page.tick(30);page.contentLoaded();await page.tick(350);assert.equal(stats.calls.length,0,'No request before consent');
 page.decide();await page.tick(5000);
 const admission=stats.calls.length;
 page.document.querySelector('.content').boxHeight=30;
 page.document.querySelector('.content').style.display='block';
 await page.tick(5000);
 if(gate){
  // Publisher page keys and unrelated slot keys must outlive hb_* clearing.
  stats.pageMap.set('hb_pb_legacy',['0.90']);
  for(const map of stats.slotMaps.values())map.set('hb_adid_legacy',['obsolete']);
  win.adsKeywords.segment='blocked';
 }
 await page.tick(65000);
 return {...stats,admission,sdkEvents,auctions,timeouts,errors:page.errors};
}

function checkProgram(files,name){
 const found=[];
 walk3412(parse(decode(files[name]),{ecmaVersion:2015}),node=>{
  if(node.type!=='MemberExpression')return;
  const name=node.computed?node.property.value:node.property.name;
  if(deprecatedMethods.includes(name))found.push(name);
 });
 assert.deepEqual(found,[],name+' includes legacy GPT member accesses');
}
function checkWire(data,files,mode,{gate=false,generic=false,missingSdk=false}={}){
 const native=mode==='native',bidding=native&&!missingSdk;
 assert.deepEqual(data.errors,[]);
 assert.deepEqual(data.reads,[],'Do not use legacy methods even when they exist');
 assert.equal(data.admission,mode==='extended-gam'?2:1);
 const sdkEvents=native?[{src:'https://cdn.staged.example.invalid/prebid.js',integrity:'sha384-'+manifestHash(files['prebid.js'],'sha384','base64')}]:[];
 assert.deepEqual(data.sdkEvents,sdkEvents);
 assert.equal(data.auctions.length,bidding?(gate?2:6):0);
 assert.equal(data.timeouts.length,bidding&&!gate?1:0);
 const initial=mode==='extended-gam'?['/999/bidcache/Overlay','/999/bidcache/Billboard']:['/999/bidcache/Billboard'];
 assert.deepEqual(data.calls.slice(0,data.admission).flatMap(c=>c.slots.map(s=>s.path)),initial);
 const sequence=[];
 for(const call of data.calls){
  assert.equal(call.config.disableInitialLoad,true);
  assert.equal(call.config.singleRequest,true);
  assert.equal(call.config.centering,true);
  assert.deepEqual(call.page.publisher_global,['global-keep']);
  if(!generic)assert.deepEqual(call.page.articleTags,['One','Two']);
  assert.equal(call.page.position,undefined);
  for(const slot of call.slots){
   const keys=slot.keys;
   assert.deepEqual(keys.publisher_slot,['slot-keep']);
   if(slot.path.endsWith('/Overlay'))continue;
   const billboard=slot.path.endsWith('/Billboard');
   if(!billboard)assert.equal(slot.path,generic?'/999/bidcache/P1':'/999/news/Original');
   const i=sequence.filter(v=>v===slot.path).length;
   sequence.push(slot.path);
   if(!generic)assert.deepEqual(keys.position,[billboard?'Billboard':'Sponsored']);
   else assert.equal(keys.position,undefined);
   assert.deepEqual(keys.refresh_count,[String(i)]);
   if(!generic)assert.deepEqual(keys.refresh_bucket,[i?String(i):'initial']);
   assert.deepEqual(keys.refresh_interval,[i===0?'initial':gate?'unscheduled':'30']);
   if(bidding&&i===0){
    assert.deepEqual(keys.hb_pb,['1.50']);
    assert.deepEqual(keys.hb_bidder,['pubmatic']);
    assert.ok(keys.hb_adid?.[0]);
    assert.deepEqual(keys.hb_adid,keys.hb_adid_pubmatic);
    assert.deepEqual(keys.aq_bid_origin,['fresh']);
   }else assert.deepEqual(Object.keys(keys).filter(k=>/^hb_(?!ver(?:sion)?$)/.test(k)),[]);
   if(gate){
    const segment=i?'blocked':'free';
    assert.deepEqual(call.page.segment,[segment]);
    assert.deepEqual(keys.segment,[segment]);
    assert.equal(call.page.hb_pb_legacy,undefined);
   }
  }
 }
 assert.equal(sequence.length,6);
 assert.equal(new Set(sequence).size,2);
 for(const path of new Set(sequence))assert.equal(sequence.filter(v=>v===path).length,3);
}
for(const [mode,options] of [['gam-only',{}],['extended-gam',{}],['native',{}],['native',{gate:true}],['gam-only',{generic:true}]]){
 test('MBA-534 full ZIP and request targeting, '+mode+' '+JSON.stringify(options),async()=>{
  const files=await build(mode,options);
  for(const name of ['ads.js','ads.min.js']){
   checkProgram(files,name);
   const absent=await render(files,name,options);
   checkWire(absent,files,mode,options);
   const both=await render(files,name,{...options,available:true});
   checkWire(both,files,mode,options);
   assert.deepEqual(both.calls,absent.calls);
   if(mode==='native'&&!options.gate){
    const blocked=await render(files,name,{missingSdk:true});
    checkWire(blocked,files,mode,{missingSdk:true});
   }
  }
 });
}
