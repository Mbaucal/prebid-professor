import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {parse} from 'acorn';
import {createDynamicFloorsController} from '../../worker/runtime-332/browser-dynamic-floors.mjs';

const time=Date.UTC(2026,11,9,10,0,0);
const units=()=>[{code:'P1',mediaTypes:{banner:{sizes:[[300,250],[728,90]]}},ortb2Imp:{ext:{data:{gpid:'/123/P1'}}},
 bids:[{bidder:'openx',params:{unit:'123',delDomain:'synthetic.invalid'},renderer:{render(){return 'kept';}}}]}];
function manual(){return {enabled:true,currency:'USD',floorMin:0.2,enforcement:{enforceJS:true,enforcePBS:true,floorDeals:false,bidAdjustment:true},
 data:{currency:'USD',schema:{fields:['mediaType','size','deviceType','dayType','timeOfDay'],delimiter:'|'},values:{'*|*|*|*|*':0.6,'banner|300x250|desktop|*|*':1.2,'banner|728x90|desktop|*|*':0.8}},
 additionalSchemaFields:{deviceType(){return 'desktop';},dayType(){return 'weekday';},timeOfDay(){return 'morning';}}};}
function model(overrides={}){return {schemaVersion:1,siteId:'test-site',modelVersion:'prices_1',issuedAt:new Date(time-1000).toISOString(),expiresAt:new Date(time+3600000).toISOString(),currency:'USD',
 schema:{fields:['adUnitCode','mediaType','size','deviceType','country','dayType','timeOfDay'],delimiter:'|'},
 values:{'*|*|*|*|*|*|*':0.9,'p1|banner|300x250|desktop|rs|weekday|morning':2.3},...overrides};}
function response(data,options={}){let bytes=options.bytes||new TextEncoder().encode(typeof data==='string'?data:JSON.stringify(data));return {
 ok:options.ok??true,headers:new Headers({'content-type':options.type??'application/json',...(options.length===undefined?{}:{'content-length':String(options.length)})}),
 body:options.body??new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();}})};}
function harness({enabled=true,initial,ready=true,fetcher,allowedCodes=['P1','P2'],version='v11.34.0',currency='USD'}={}){
 let wall=time,mono=0,permission={ready,epoch:1},timers=new Map(),nextTimer=0,current=initial,calls=[],listeners=new Map();
 class Clock extends Date{static now(){return wall;}}
 const win={Date:Clock,performance:{now:()=>mono},navigator:{userAgent:'Desktop'},URL,TextDecoder,AbortController,
  setTimeout(fn,delay){const id=++nextTimer;timers.set(id,{fn,at:mono+delay});return id;},clearTimeout(id){timers.delete(id);},
  addEventListener(name,fn){listeners.set(name,fn);},removeEventListener(name,fn){if(listeners.get(name)===fn)listeners.delete(name);},
  __AD_GEO:{version:1,getSnapshot:()=>({version:1,status:'known',source:'cloudflare',country:'RS'})},
  fetch(url,init){calls.push({url,init});return fetcher?fetcher(url,init):Promise.resolve(response(model({currency})));}};
 const pb={version,getConfig(key){assert.equal(key,'floors');return current;}};
 const controller=createDynamicFloorsController(win,{enabled,endpoint:'https://models.example.invalid/floors.json',siteId:'test-site',allowedCodes},()=>permission);
 return {controller,win,pb,calls,timers,listeners,get current(){return current;},set current(value){current=value;},
  install(floors=manual()){floors.currency=currency;floors.data.currency=currency;const all={unrelated:'kept',floors};const next=controller.configuration(pb,all);if(Object.hasOwn(next,'floors'))current=next.floors;return next;},
  permission(value){permission=value;},tick(ms){wall+=ms;mono+=ms;for(const [id,timer]of [...timers])if(timer.at<=mono){timers.delete(id);timer.fn();}},pagehide(){listeners.get('pagehide')?.();}};
}
const settled=()=>new Promise(resolve=>setImmediate(resolve));
async function load(h,data=model()){h.win.fetch=(url,init)=>{h.calls.push({url,init});return Promise.resolve(response(data));};h.controller.prepare(units(),'auction_1');await settled();}

test('OFF is inert and preserves configuration/request identities',()=>{
 const h=harness({enabled:false});const all={floors:manual()};const request=units();assert.equal(h.controller.configuration(h.pb,all),all);assert.equal(h.controller.prepare(request,'a'),request);
 assert.equal(h.calls.length,0);assert.equal(h.listeners.size,0);assert.equal(h.timers.size,0);h.controller.stop();h.controller.consentChanged();assert.equal(h.controller.snapshot().phase,'disabled');
});
test('canonical source remains self-contained ES2015 and serializable',async()=>{
 const source=await readFile(new URL('../../worker/runtime-332/browser-dynamic-floors.mjs',import.meta.url),'utf8');
 parse(source,{ecmaVersion:2015,sourceType:'module'});
 const factory=vm.runInNewContext('('+createDynamicFloorsController.toString()+')');assert.equal(typeof factory,'function');
 const off=factory({}, {enabled:false},()=>({ready:false,epoch:0}));assert.equal(off.snapshot().enabled,false);
});
test('initial native configuration omits global data/endpoint work and retains saved enforcement',()=>{
 const h=harness(),original=manual(),before=structuredClone({...original,additionalSchemaFields:{}}),next=h.install(original);
 assert.equal(next.unrelated,'kept');assert.equal(next.floors.enabled,true);assert.deepEqual(next.floors.enforcement,before.enforcement);assert.equal(next.floors.floorMin,0.2);
 assert.deepEqual(next.floors.endpoint,{});assert.equal(next.floors.auctionDelay,0);assert.equal(next.floors.skipRate,0);assert(!Object.hasOwn(next.floors,'data'));assert(!Object.hasOwn(next.floors,'additionalSchemaFields'));
 assert.equal(h.calls.length,0);assert.equal(original.data.values['banner|300x250|desktop|*|*'],1.2);
});
test('first natural request uses saved manual model without waiting; next uses remote',async()=>{
 const h=harness();h.install();const original=units(),first=h.controller.prepare(original,'a');
 assert.equal(first[0].floors.values['banner|300x250'],1.2);assert.equal(first[0].floors.values['*|*'],0.6);assert.equal(first[0].floors.modelVersion,'manual');assert.equal(h.calls.length,1);
 assert.notEqual(first,original);assert.notEqual(first[0],original[0]);assert.notEqual(first[0].bids[0],original[0].bids[0]);assert.equal(first[0].bids[0].params,original[0].bids[0].params);assert.equal(first[0].bids[0].renderer.render(), 'kept');assert.equal(first[0].ortb2Imp,original[0].ortb2Imp);assert(!Object.hasOwn(original[0],'floors'));
 await settled();assert.equal(h.controller.snapshot().phase,'ready');const second=h.controller.prepare(original,'b');assert.equal(second[0].floors.values['banner|300x250'],2.3);assert.equal(second[0].floors.values['*|*'],0.9);assert.equal(second[0].floors.modelVersion,'prices_1');
 assert.equal(first[0].floors.values['banner|300x250'],1.2);assert.equal(h.calls.length,1);assert.equal(h.timers.size,0);
});
test('remote may lower manual contextual floor but cannot change saved native floorMin/deal policy',async()=>{
 const h=harness();h.install();await load(h,model({values:{'*|*|*|*|*|*|*':0.1}}));const next=h.controller.prepare(units(),'b');
 assert.equal(next[0].floors.values['*|*'],0.1);assert.equal(h.current.floorMin,0.2);assert.equal(h.current.enforcement.floorDeals,false);assert.equal(next[0].floors.currency,'USD');
});
test('one model identity/currency is selected for every unit while excluded positions retain manual prices',async()=>{
 const h=harness();h.install();await load(h);const request=[...units(),{...units()[0],code:'TakeOver'}];const next=h.controller.prepare(request,'b');
 assert.equal(next[0].floors.values['banner|300x250'],2.3);assert.equal(next[1].floors.values['banner|300x250'],1.2);assert.equal(next[0].floors.modelVersion,next[1].floors.modelVersion);assert.equal(next[0].floors.currency,next[1].floors.currency);assert.deepEqual(next[0].floors.schema,next[1].floors.schema);
 assert(h.controller.snapshot().events.some(row=>row.reason==='position-excluded'&&row.source==='manual'));
});
test('unknown GEO uses valid wildcard model and never matches known country rule',async()=>{
 const h=harness();h.install();h.win.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'unknown',source:null,country:null})};await load(h);const next=h.controller.prepare(units(),'b');
 assert.equal(next[0].floors.values['*|*'],0.9);assert.equal(next[0].floors.values['banner|300x250'],undefined);assert.equal(next[0].floors.modelVersion,'prices_1');
});
test('rule specificity and left-to-right field precedence survive contextual collapse',async()=>{
 const h=harness();h.install();await load(h,model({schema:{fields:['country','mediaType','size'],delimiter:'|'},values:{'*|*|*':0.5,'rs|*|*':2,'*|banner|*':3,'*|banner|300x250':4,'rs|banner|300x250':5}}));
 const next=h.controller.prepare(units(),'b')[0].floors.values;assert.equal(next['*|*'],2);assert.equal(next['banner|*'],2);assert.equal(next['banner|300x250'],5);
});
test('request context is frozen when later GEO/day/model changes occur',async()=>{
 const h=harness();h.install();await load(h);const first=h.controller.prepare(units(),'a');h.win.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'known',source:'cloudflare',country:'US'})};h.tick(86400000);const second=h.controller.prepare(units(),'b');
 assert.equal(first[0].floors.values['banner|300x250'],2.3);assert.equal(first[0].floors.modelVersion,'prices_1');assert.equal(second[0].floors.modelVersion,'manual');assert.equal(first[0].floors.values['*|*'],0.9);
});
test('foreign initial global floor configuration is omitted rather than reapplied or changed',()=>{
 const foreign={enabled:true,endpoint:{url:'https://foreign.example.invalid/model'},data:{currency:'USD',schema:{fields:['mediaType'],delimiter:'|'},values:{'*':4}}},h=harness({initial:foreign});const next=h.install();
 assert(!Object.hasOwn(next,'floors'));assert.equal(h.current,foreign);const request=units();assert.equal(h.controller.prepare(request,'a'),request);assert.equal(h.calls.length,0);assert.equal(h.controller.snapshot().source,'conflict');
});
test('later foreign floor configuration is preserved and cancels an owned fetch',async()=>{
 let resolve;const h=harness({fetcher:()=>new Promise(done=>{resolve=done;})});h.install();h.controller.prepare(units(),'a');const foreign={...h.current,data:{values:{'*':5}}};h.current=foreign;
 const request=units(),next=h.controller.prepare(request,'b');assert.equal(next[0].floors.values['banner|300x250'],1.2);assert.equal(next[0].floors.modelVersion,'manual');assert.equal(h.current,foreign);assert.equal(h.calls[0].init.signal.aborted,true);resolve(response(model()));await settled();assert.equal(h.controller.snapshot().source,'conflict');assert.equal(h.controller.snapshot().modelVersion,null);assert.equal(h.controller.owned(),false);
});
test('pending/unknown consent sends no model request and keeps manual fallback',()=>{
 const h=harness({ready:false});h.install();assert.equal(h.controller.prepare(units(),'a')[0].floors.modelVersion,'manual');assert.equal(h.calls.length,0);h.permission({ready:true});h.controller.prepare(units(),'b');assert.equal(h.calls.length,0);
});
test('consent epoch change discards a late successful model and cancellation is not permission',async()=>{
 let resolve;const h=harness({fetcher:()=>new Promise(done=>{resolve=done;})});h.install();h.controller.prepare(units(),'a');h.permission({ready:false,epoch:2});h.controller.consentChanged();assert.equal(h.calls[0].init.signal.aborted,true);
 resolve(response(model()));await settled();assert.equal(h.controller.snapshot().modelVersion,null);assert.equal(h.controller.prepare(units(),'b')[0].floors.modelVersion,'manual');assert.equal(h.calls.length,1);
});
test('completion rechecks consent even if external invalidation callback was missed',async()=>{
 let resolve;const h=harness({fetcher:()=>new Promise(done=>{resolve=done;})});h.install();h.controller.prepare(units(),'a');h.permission({ready:true,epoch:2});resolve(response(model()));await settled();assert.equal(h.controller.snapshot().modelVersion,null);assert.equal(h.controller.snapshot().pending,false);
});
test('one full-body deadline aborts slow body after successful headers',async()=>{
 let body;const h=harness({fetcher:()=>Promise.resolve(response(null,{body:new ReadableStream({start(controller){body=controller;}})}))});h.install();h.controller.prepare(units(),'a');await settled();h.tick(1000);assert.equal(h.controller.snapshot().pending,false);assert.equal(h.calls[0].init.signal.aborted,true);assert(h.controller.snapshot().events.some(row=>row.reason==='timeout'));
 assert.throws(()=>body.enqueue(new TextEncoder().encode(JSON.stringify(model()))));assert.equal(h.controller.prepare(units(),'b')[0].floors.modelVersion,'manual');assert.equal(h.calls.length,1);
});
test('failures use a 60 second retry budget only at natural request opportunities',async()=>{
 const h=harness({fetcher:()=>Promise.resolve(response(null,{ok:false}))});h.install();h.controller.prepare(units(),'a');await settled();h.tick(59999);h.controller.prepare(units(),'b');assert.equal(h.calls.length,1);h.tick(1);assert.equal(h.calls.length,1);h.controller.prepare(units(),'c');assert.equal(h.calls.length,2);await settled();
});
test('oversized body and declared size are refused without accepting model',async()=>{
 for(const options of [{bytes:new Uint8Array(131073)},{length:131073}]){const h=harness({fetcher:()=>Promise.resolve(response(model(),options))});h.install();h.controller.prepare(units(),'a');await settled();assert.equal(h.controller.snapshot().modelVersion,null);assert(h.controller.snapshot().events.some(row=>row.reason==='body-too-large'));assert.equal(h.controller.prepare(units(),'b')[0].floors.values['banner|300x250'],1.2);}
});
test('invalid model variants fail to manual without partially accepting rules',async()=>{
 const invalid=[{siteId:'another-site'},{currency:'EUR'},{schemaVersion:2},{unexpected:true},{modelVersion:'https://secret.invalid'},
  {expiresAt:new Date(time).toISOString()},{issuedAt:new Date(time+60001).toISOString()},{issuedAt:'2026-02-30T10:00:00Z'},
  {expiresAt:new Date(time+86400001).toISOString()},{schema:{fields:['country','country'],delimiter:'|'},values:{'*|*':1}},
  {values:{'*|*|*|*|*|*|*':null}},{values:{'*|*|*|*|*|*|*':-1}},{values:{'*|*|*|*|*|*|*':1001}},
  {values:{'p1|banner|300x250|desktop|rs|weekday|morning':1}},
  {schema:{fields:['country'],delimiter:'|'},values:{'*':1,ZZ:2}},
  {schema:{fields:['mediaType'],delimiter:'|'},values:{'*':1,secret:2}},
  {schema:{fields:['adUnitCode'],delimiter:'|'},values:{'*':1,P1:2,p1:3}}];
 for(const override of invalid){const h=harness();h.install();await load(h,model(override));assert.equal(h.controller.snapshot().modelVersion,null,JSON.stringify(override));assert.equal(h.controller.prepare(units(),'b')[0].floors.values['banner|300x250'],1.2);}
});
test('invalid transport response shapes remain manual',async()=>{
 for(const options of [{type:'text/html'},{ok:false},{bytes:new Uint8Array([255,255])},{body:{}}]){const h=harness({fetcher:()=>Promise.resolve(response(model(),options))});h.install();h.controller.prepare(units(),'a');await settled();assert.equal(h.controller.snapshot().modelVersion,null);assert.equal(h.controller.snapshot().pending,false);}
});
test('missing AbortController or streaming APIs never starts unbounded transport',()=>{
 for(const key of ['AbortController','TextDecoder']){const h=harness();h.install();h.win[key]=undefined;assert.equal(h.controller.prepare(units(),'a')[0].floors.modelVersion,'manual');assert.equal(h.calls.length,0);assert.equal(h.timers.size,0);}
});
test('stopped/pagehide state cancels pending work and never resumes on same document',async()=>{
 let resolve;const h=harness({fetcher:()=>new Promise(done=>{resolve=done;})});h.install();h.controller.prepare(units(),'a');h.pagehide();resolve(response(model()));await settled();const next=h.controller.prepare(units(),'b');assert.equal(next[0].floors.modelVersion,'manual');assert.equal(next[0].floors.values['banner|300x250'],1.2);assert.equal(h.calls.length,1);assert.equal(h.listeners.size,0);assert.equal(h.controller.snapshot().stopped,true);assert.equal(h.controller.snapshot().phase,'stopped');assert.equal(h.controller.snapshot().modelVersion,null);
});
test('valid oversized unit collections retain contextual saved fallback rather than dropping floors',async()=>{
 const h=harness();h.install();await load(h);const request=Array.from({length:129},(_,i)=>({...units()[0],code:'P'+(i+1)})),next=h.controller.prepare(request,'b');assert.equal(next.length,129);assert(next.every(unit=>unit.floors?.values['banner|300x250']===1.2));assert(next.every(unit=>unit.floors.modelVersion==='manual'));
});
test('case-colliding compiled codes keep the global manual model even when requested separately',async()=>{
 for(const order of [['P1','p1'],['p1','P1']]){
  const h=harness({allowedCodes:['P1','p1']}),floors=manual(),next=h.install(floors);
  assert.equal(next.floors,floors);assert.equal(h.current,floors);assert.equal(h.current.data.values['banner|300x250|desktop|*|*'],1.2);
  await load(h,model({schema:{fields:['adUnitCode'],delimiter:'|'},values:{'*':0.9,P1:5}}));
  for(const code of order){const request=[{...units()[0],code}];assert.equal(h.controller.prepare(request,'separate_'+code),request);assert(!Object.hasOwn(request[0],'floors'));}
  assert.equal(h.calls.length,0);assert.equal(h.controller.owned(),false);assert.equal(h.controller.snapshot().configured,false);assert.equal(h.controller.snapshot().phase,'unavailable');assert.equal(h.controller.snapshot().modelVersion,null);
  assert(h.controller.snapshot().events.some(row=>row.reason==='case-colliding-ad-unit-codes'));
 }
 const unaffected=harness({allowedCodes:['P1','P2']});unaffected.install();await load(unaffected,model({schema:{fields:['adUnitCode'],delimiter:'|'},values:{'*':0.9,P1:5}}));
 assert.equal(unaffected.controller.prepare(units(),'normal')[0].floors.values['*|*'],5);assert.equal(unaffected.calls.length,1);
});
test('transport request is credential-free, nonredirecting and carries no automatic page/user query',async()=>{
 const h=harness();h.install();await load(h);assert.equal(h.calls[0].url,'https://models.example.invalid/floors.json');const init=h.calls[0].init;assert.equal(init.credentials,'omit');assert.equal(init.referrerPolicy,'no-referrer');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.method,'GET');assert(!Object.hasOwn(init,'body'));assert(!Object.hasOwn(init,'headers'));
 const snapshot=h.controller.snapshot();assert(!JSON.stringify(snapshot).includes('https://'));snapshot.events[0].reason='changed';assert.notEqual(h.controller.snapshot().events[0].reason,'changed');for(let i=0;i<80;i++)h.controller.prepare(units(),'n'+i);assert.equal(h.controller.snapshot().events.length,50);
});
test('zero models are retained as explicit zero data, never invented positive or null floor',async()=>{
 const h=harness();h.install();await load(h,model({schema:{fields:['mediaType','size'],delimiter:'|'},values:{'*|*':0}}));const next=h.controller.prepare(units(),'b');assert.equal(next[0].floors.values['*|*'],0);assert.equal(next[0].floors.modelVersion,'prices_1');assert.equal(h.current.floorMin,0.2);
});
test('foreign per-unit floor schemas refuse only the current owned opportunity without mutation',async()=>{
 const h=harness();h.install();await load(h);const request=units(),foreign={schema:{fields:['country'],delimiter:'|'},values:{'*':4}};request[0].floors=foreign;
 assert.throws(()=>h.controller.prepare(request,'b'),/external ad-unit floor/);assert.equal(request[0].floors,foreign);assert(!Object.hasOwn(request[0].bids[0],'getFloor'));assert(h.controller.snapshot().events.some(row=>row.reason==='unit-floor-conflict'));
 const next=h.controller.prepare(units(),'c');assert.equal(next[0].floors.values['banner|300x250'],2.3);
});
test('owned currency guards reject missing conversions while preserving quote placeholders and original calling convention',()=>{
 const h=harness();h.install();let calls=0,receiver,received;
 h.pb.bidderSettings={standard:{bidCpmAdjustment:function(){calls++;receiver=this;received=[...arguments];return arguments[0]*0.9;}},openx:{bidCpmAdjustment(cpm){return cpm;}}};
 const original=h.pb.bidderSettings.standard.bidCpmAdjustment;h.controller.guardAdjustments(h.pb,['standard','openx']);const guarded=h.pb.bidderSettings.standard.bidCpmAdjustment;assert.notEqual(guarded,original);
 const context={owned:true},placeholder={cpm:2},extra={same:true};assert.equal(guarded.call(context,2,placeholder,extra),1.8);assert.equal(calls,1);assert.equal(receiver,context);assert.equal(received[1],placeholder);assert.equal(received[2],extra);
 assert.equal(guarded(2,{currency:'EUR',adId:'response'}),0);assert.equal(calls,1);assert.equal(guarded(2,{adId:'missing-currency'}),0);assert.equal(guarded(2,{currency:'usd',requestId:'bad-currency'}),0);
 let converted=0;h.pb.convertCurrency=(amount,from,to)=>{converted++;assert.equal(amount,2);assert.equal(from,'EUR');assert.equal(to,'USD');return 2.2;};
 assert.equal(guarded(2,{currency:'EUR',adId:'response'}),1.8);assert.equal(converted,1);assert.equal(received[0],2);assert.equal(calls,2);
 assert.equal(guarded(2,{currency:'USD',adId:'response'}),1.8);assert.equal(converted,1);h.controller.guardAdjustments(h.pb,['standard','openx']);assert.equal(h.pb.bidderSettings.standard.bidCpmAdjustment,guarded);
 for(const result of [0,-1,Infinity,NaN,undefined]){h.pb.convertCurrency=()=>result;assert.equal(guarded(2,{currency:'EUR',auctionId:'response'}),0);}h.pb.convertCurrency=()=>{throw Error('rates unavailable');};assert.equal(guarded(2,{currency:'EUR',adId:'response'}),0);
 assert(h.controller.snapshot().events.some(row=>row.reason==='currency-unavailable'));assert(!JSON.stringify(h.controller.snapshot()).includes('missing-currency'));
});
test('currency guard never wraps an unlisted or subsequently foreign adjustment',()=>{
 const h=harness();h.install();const foreign=cpm=>cpm;h.pb.bidderSettings={standard:{bidCpmAdjustment:foreign},unlisted:{bidCpmAdjustment:foreign}};h.controller.guardAdjustments(h.pb,['standard']);assert.equal(h.pb.bidderSettings.unlisted.bidCpmAdjustment,foreign);
 const replacement=cpm=>cpm*2;h.pb.bidderSettings.standard.bidCpmAdjustment=replacement;h.controller.guardAdjustments(h.pb,['standard']);assert.equal(h.pb.bidderSettings.standard.bidCpmAdjustment,replacement);assert(h.controller.snapshot().events.some(row=>row.reason==='adjustment-owner-changed'));
});
test('late enforcement-only changes keep manual per-unit fallback without overwriting the foreign setting',async()=>{
 const h=harness();h.install();await load(h);assert.equal(h.controller.owned(),true);const foreign={...h.current,enforcement:{...h.current.enforcement,floorDeals:true}};h.current=foreign;
 const next=h.controller.prepare(units(),'b');assert.equal(next[0].floors.values['banner|300x250'],1.2);assert.equal(next[0].floors.modelVersion,'manual');assert.equal(h.current,foreign);assert.equal(h.current.enforcement.floorDeals,true);assert.equal(h.calls.length,1);assert.equal(h.controller.snapshot().phase,'conflict');assert.equal(h.controller.owned(),false);
});
test('an unbounded saved manual expansion keeps its original global native model and skips dynamic admission',()=>{
 const h=harness(),floors=manual();for(let i=0;i<65;i++)floors.data.values['custom'+i+'|'+(i+1)+'x250|*|*|*']=1;
 const next=h.install(floors);assert.equal(next.floors,floors);assert.equal(h.controller.snapshot().configured,false);assert.equal(h.controller.snapshot().phase,'unavailable');const request=units();assert.equal(h.controller.prepare(request,'a'),request);assert.equal(h.calls.length,0);
});
