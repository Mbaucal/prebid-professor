import test from 'node:test';
import assert from 'node:assert/strict';
import {managedHarness} from '../support/managed-lifecycle-harness.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {descriptor as parent} from '../../.generated/runtime-3353-manifest.mjs';
import {previewInput} from '../../worker/runtime-3354/snapshot.mjs';
import {compileRuntime3354} from '../../worker/runtime-3354/compiler.mjs';
import {previewInput as baselineInput} from '../../worker/runtime-3353/snapshot.mjs';
import {compileRuntime3353} from '../../worker/runtime-3353/compiler.mjs';
import {runtime3353Source} from '../../scripts/prepare-runtime3353.mjs';
import {runtime3354Source,sourceFiles} from '../../scripts/prepare-runtime3354.mjs';
const descriptor={...parent,id:'ad-runtime-3.35.4',version:'3.35.4'},site=bidCacheSite({cache:{enabled:false,maxBidAgeSeconds:60}});
const source=compileRuntime3354(previewInput(site,descriptor,'20261211_120000')).adsJs,baselineSource=compileRuntime3353(baselineInput(site,parent,'20261211_120000')).adsJs;
const harness = managedHarness(source, baselineSource);

for(const [name,options]of[['ATF',{type:'ATF'}],['BTF',{type:'BTF'}],['lazy',{type:'BTF',lazy:{enabled:true,fetchMarginPx:500,renderMarginPx:200}}]])test(name+' hidden ancestor defers demand and reveal resumes once',()=>{
 const h=harness(options),page=h.begin(),row=h.register(page);row.node.parentElement={nodeType:1,style:{display:'none'}};h.advance(10000);assert.equal(h.requests.length,0);row.node.parentElement.style.display='block';h.observerChange();h.advance(1000);assert.equal(h.requests.length,1);
});
test('frozen3353 before-control still reproduces hidden ATF demand',()=>{const h=harness({baseline:true}),page=h.begin(),row=h.register(page);row.node.parentElement={nodeType:1,style:{display:'none'}};h.advance(1000);assert.equal(h.requests.length,1);});
test('no client rect or zero width blocks, genuine positive-width zero height stays eligible',()=>{
 for(const variant of['no-box','zero-width','zero-height']){const h=harness(),page=h.begin(),row=h.register(page);if(variant==='no-box')row.node.layout=false;if(variant==='zero-width')row.node.width=0;if(variant==='zero-height')row.node.height=0;h.advance(1000);assert.equal(h.requests.length,variant==='zero-height'?1:0,variant);}
});
test('sticky owns its pre-fill hidden presentation but not a hidden publisher parent',()=>{
 const h=harness({sticky:true,type:'BTF'}),page=h.begin(),row=h.register(page);row.node.style.visibility='hidden';h.advance(1000);assert.equal(h.requests.length,0,'explicit inline hiding wins');delete row.node.style.visibility;const parent={nodeType:1,style:{visibility:'hidden'}};row.node.parentElement=parent;h.observerChange();h.advance(1000);assert.equal(h.requests.length,0);parent.style.visibility='visible';h.observerChange();h.advance(1000);assert.equal(h.requests.length,1);
});
test('wrapper-owned hidden empty Sticky remains eligible for its existing empty retry',()=>{
 const h=harness({sticky:true,type:'BTF'}),page=h.begin(),row=h.register(page);row.node.computedStyle={visibility:'hidden'};h.advance(0);assert.equal(h.requests.length,1);h.emit('slotRenderEnded',h.requests[0].slots[0],{isEmpty:true,size:null});h.advance(31000);assert.equal(h.requests.length,1);assert.equal(h.owner.refreshCode('P1'),true);assert.equal(h.requests.length,2);
});
test('a visibly reserved empty Sticky retains normal visibility refresh',()=>{const h=harness({sticky:true,type:'BTF'}),page=h.begin();h.register(page);h.advance(0);h.emit('slotRenderEnded',h.requests[0].slots[0],{isEmpty:true,size:null});h.advance(31000);assert.equal(h.requests.length,2);});
test('hidden in-flight auction loses its lease and cannot dispatch after reveal',()=>{
 const h=harness({defer:true}),page=h.begin(),row=h.register(page);h.advance(0);assert.equal(h.requests.length,1);const old=h.requests[0];row.node.parentElement={nodeType:1,style:{display:'none'}};h.observerChange();assert(h.destroyed.includes(old.slots[0]));assert.equal(h.dispatch(old),false);row.node.parentElement.style.display='block';h.observerChange();h.advance(500);assert.equal(h.requests.length,2);assert.notEqual(h.requests[1].slots[0],old.slots[0]);
});
test('hidden native queued slot is destroyed before delayed acknowledgement',()=>{
 const h=harness({nativeDelay:2000}),page=h.begin(),row=h.register(page);h.advance(100);const old=h.requests[0].slots[0];row.node.parentElement={nodeType:1,style:{display:'none'}};h.observerChange();h.advance(2500);assert(h.destroyed.includes(old));assert.equal(h.api.inspect().totals.requests,0);row.node.parentElement.style.display='block';h.observerChange();h.advance(2500);assert.equal(h.api.inspect().totals.requests,1);assert.equal(h.requests.length,2);
});
for(const [delay,label]of[[800,'500_999'],[1499,'1000_1499'],[1500,'timeout'],[62000,'timeout']])test('CMP actual waiting '+delay+'ms yields '+label+' without early services/demand',()=>{
 const h=harness({ready:false,deadline:1500}),page=h.begin();h.register(page);h.advance(0);assert.equal(h.win.__ADS_GPT_SERVICES_ENABLED,undefined);h.advance(delay);assert.equal(h.requests.length,0);h.consent(true);h.advance(500);assert.equal(h.wireLabels[0].aq_consent_wait,label);assert.equal(h.requests.length,1);
});
test('frozen3353 before-control misses the lifecycle CMP episode',()=>{const h=harness({ready:false,baseline:true}),page=h.begin();h.register(page);h.advance(10000);h.consent(true);h.advance(500);assert.equal(h.wireLabels[0].aq_consent_wait,'lt_500');});
test('business and hidden-only waiting do not turn a ready CMP into delay',()=>{
 for(const hidden of[false,true]){const h=harness({ready:false}),page=h.begin('A',{},hidden),row=h.register(page);if(hidden)row.node.parentElement={nodeType:1,style:{display:'none'}};h.advance(4000);h.consent(true);h.advance(5000);if(hidden){row.node.parentElement.style.display='block';h.observerChange();}else h.api.setSignals(page,{keywords:{},signalsReady:true});h.advance(1000);assert.equal(h.wireLabels[0].aq_consent_wait,'lt_500');}
});
test('ready decision is fixed before later library work and ready-to-ready identity updates',()=>{const h=harness({defer:true}),page=h.begin();h.register(page);h.advance(0);h.advance(10000);h.consent(true);h.advance(500);h.dispatch(h.requests[0]);assert.equal(h.wireLabels[0].aq_consent_wait,'lt_500');});
test('idle status is deduplicated; new subscriber, stall and resource transitions still publish',()=>{
 const h=harness(),rows=[],other=[],page=h.begin(),row=h.register(page),stop=h.api.subscribeStatus(state=>rows.push(state));h.advance(1000);assert(rows.length>0);rows.length=0;h.advance(10000);assert.equal(rows.length,0);const stopOther=h.api.subscribeStatus(state=>other.push(state));h.advance(0);assert.equal(other.length,1);assert.equal(rows.length,0);h.api.disposeSlot(row.handle);h.advance(500);assert.equal(other.at(-1).resources.activeSlots,0);assert.equal(other.at(-1).resources.observedElements,0);stop();stopOther();const count=other.length;h.advance(1000);assert.equal(other.length,count);
 const pending=harness(),pendingRows=[],p=pending.begin('A',{},false);pending.api.subscribeStatus(state=>pendingRows.push(state));pending.advance(5000);assert.equal(pendingRows.length,1);pending.advance(6000);assert.equal(pendingRows.length,2);assert.equal(pendingRows.at(-1).stalled,true);pending.api.setSignals(p,{keywords:{},signalsReady:true});pending.advance(1000);assert.equal(pendingRows.at(-1).phase,'ready');
});
test('one hundred mount/dispose cycles leave no geometry observer or status callback retention',()=>{
 const h=harness(),rows=[];for(let i=0;i<100;i++){const page=h.begin(String(i)),row=h.register(page),stop=h.api.subscribeStatus(state=>rows.push(state));h.advance(0);h.api.disposeSlot(row.handle);row.node.isConnected=false;h.api.disposePage(page);stop();h.advance(0);}assert.equal(h.api.inspect().resources.activeSlots,0);assert.equal(h.api.inspect().resources.observedElements,0);assert.equal(h.observers.filter(o=>o.active).length,0);const count=rows.length;h.advance(20000);assert.equal(rows.length,count);
});
test('keyword error spelling and immutable3353 source closure are preserved in their correct versions',async()=>{
 const h=harness();assert.throws(()=>h.begin('A',{bad:[]}),/Keyword values need 1–32 entries\./);assert(baselineSource.includes('Keyword values need1–32 entries.'));const root=new URL('../..',import.meta.url).pathname;assert.equal((await runtime3353Source(root)).codeSha256,'90c0dc17699210254fa3b779b6191263ab9361615ab5e543c6417c7d8e6754e9');assert.equal(sourceFiles.length,334);assert.equal((await runtime3354Source(root)).components.length,335);
});
