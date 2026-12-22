import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {descriptor341,STAMP341,checkedPrebid341} from '../support/runtime341-native-fixture.mjs';
import {previewInput,compilationInput341,bindNativeVersion341} from '../../worker/runtime-341/snapshot.mjs';
import {mintVerifiedBootstrap341} from '../../worker/runtime-341/native-bootstrap.mjs';
import {compileRuntime341} from '../../worker/runtime-341/compiler.mjs';
import {walk341} from '../../worker/runtime-341/publisher.mjs';

for(const prebid of [false,true])test(`${prebid?'ON':'extended OFF'} render callback maps actual N to L before showing authored Sticky D`,async()=>{
 const snapshot=bidCacheSite({takeOver:true}),config=JSON.parse(snapshot.config.config_json);
 config.enablePrebid=prebid;config.runtimeControls.sticky={bottomAdUnitId:'Billboard'};
 config.runtimeControls.publisherCompatibility={schemaVersion:1,enabled:true,units:{Billboard:{domId:'authored-sticky-D',gamPath:'/999/original/sticky'}},duplicateDomIds:'visible-only'};
 snapshot.config.config_json=JSON.stringify(config);
 const input=previewInput(snapshot,descriptor341,STAMP341);let token;
 if(prebid){const checked=await checkedPrebid341(snapshot);bindNativeVersion341(input,checked.prebid.report.build.version);token=await mintVerifiedBootstrap341(input,checked.prebid,checked.requirements);}
 assert.equal(compilationInput341(input).mode.projection,prebid?'native':'extended-gam');
 const source=compileRuntime341(input,token).adsJs,ast=parse(source,{ecmaVersion:2015}),callbacks=[],functions=new Map();
 walk341(ast,node=>{
  if(node.type==='FunctionDeclaration'&&['getStickyHost','showSticky','hideSticky'].includes(node.id.name))functions.set(node.id.name,source.slice(node.start,node.end));
  if(node.type!=='CallExpression'||node.callee.property?.name!=='addEventListener'||node.arguments[0]?.value!=='slotRenderEnded')return;
  const wrapper=node.arguments[1],callback=wrapper?.callee?.object?.name==='_adPublisher'&&wrapper.callee.property.name==='event'?wrapper.arguments[0]:null;
  if(callback?.type==='FunctionExpression'&&source.slice(callback.start,callback.end).includes('showSticky('))callbacks.push(source.slice(callback.start,callback.end));
 });
 assert.equal(callbacks.length,1);assert.equal(functions.size,3);
 const classes=new Set(),outer={id:'authored-sticky-D',classList:{add:value=>classes.add(value),remove:value=>classes.delete(value)},style:{}},inner={id:'actual-native-N',classList:{add(){throw Error('Native host must not own Sticky presentation');}},style:{}};
 const slot={getSlotElementId:()=>inner.id,getTargeting:()=>['openx'],getResponseInformation:()=>null},getter=slot.getSlotElementId;
 let scheduled=0,retries=0;const sticky={closed:false,currentH:0};
 const context={DEBUG_MODE:false,STICKY_TOP_TARGET_ID:'',STICKY_TARGET_ID:'Billboard',ALLOW_CLOSE_PORTAL:false,COLLAPSE_EMPTY_SLOTS:false,
  _sticky:sticky,_slotMeta:{},document:{body:{style:{}}},
  _adPublisher:{slotCode:value=>{assert.equal(value,slot);return 'Billboard';},element:code=>code==='Billboard'?inner:null,presentation:code=>code==='Billboard'?outer:null},
  _adLayoutReadiness:{rendered(){}},adRefresh340:{rendered(){}},ensureStickyCss(){},ensureStickyClose(){},
  computeTargetH:(_code,height)=>height,scheduleStickyTimer(){scheduled++;},clearStickyTimer(){},scheduleStickyEmptyRetry(){retries++;}};
 const callback=vm.runInNewContext([...functions.values()].join('\n')+'\n('+callbacks[0]+')',context);
 callback({slot,isEmpty:false,size:[320,50]});
 assert(classes.has('ad-loaded'));assert.equal(outer.style.minHeight,'50px');assert.equal(sticky.everFilled,true);assert.equal(scheduled,1);
 callback({slot,isEmpty:true,size:null});
 assert(!classes.has('ad-loaded'));assert.equal(outer.style.minHeight,'0px');assert.equal(retries,1);
 assert.equal(slot.getSlotElementId,getter);assert.equal(slot.getSlotElementId(),'actual-native-N');
});

test('existing unsupported Top Sticky guard preserves saved intent',()=>{
 const snapshot=bidCacheSite(),config=JSON.parse(snapshot.config.config_json);config.runtimeControls.sticky.topAdUnitId='P1';snapshot.config.config_json=JSON.stringify(config);const original=structuredClone(snapshot);
 assert.throws(()=>previewInput(snapshot,descriptor341,STAMP341),/Top sticky is not supported/);assert.deepEqual(snapshot,original);
});
