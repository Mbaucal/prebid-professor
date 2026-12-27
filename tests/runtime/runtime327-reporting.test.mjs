import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {compileRuntime327} from '../../worker/runtime-327/compiler.mjs';
import {compileRuntime326} from '../../worker/runtime-326/compiler.mjs';
import {previewInput} from '../../worker/runtime-327/snapshot.mjs';
import {runtimeCatalog,buildArtifactCandidate} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {runtime325BrowserSite} from './runtime325-browser-site.mjs';
import {sourceFiles,runtime327Source} from '../../scripts/prepare-runtime327.mjs';

const descriptor=runtimeCatalog.find(row=>row.version==='3.27.0');
const snapshot=runtime325BrowserSite({kind:'gam'});
const input=previewInput(snapshot,descriptor,'20261202_120000');
const compiled=compileRuntime327(input).adsJs;
const names=new Set(['createGamReporting','createTesseraRequestMetrics','createGamPageRequestMarker']);
const helpers=[];
(function walk(node){
  if(!node||typeof node!=='object')return;
  if(node.type==='FunctionDeclaration'&&names.has(node.id?.name))helpers.push(compiled.slice(node.start,node.end));
  for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);
})(parse(compiled,{ecmaVersion:2015}));
assert.equal(helpers.length,3,'Actual generated program has one canonical copy of each reporter');

function fixture() {
  const page={Variant:'B',VersionId:'release_1',publisher_key:'retained',aq_page_request:'forged_page'};
  const slots=[],wire=[];
  const merge=(target,values)=>{for(const[key,value]of Object.entries(values))if(value===null)delete target[key];else target[key]=value;};
  const win={document:{},performance:{now:()=>1200},googletag:{setConfig({targeting}){merge(page,targeting);}}};
  const service={getSlots:()=>slots.slice(),getTargeting:key=>page[key]===undefined?[]:[page[key]]};
  const context=vm.createContext({window:win});
  vm.runInContext(helpers.join('\n')+'\nthis.make=createGamReporting;',context);
  const make=()=>context.make({owns:slot=>slot.owned,pageRequestCountable:slot=>slot.regular,code:slot=>slot.id,prebid:()=>false});
  const reporter=make();
  function slot(id,owned=true,regular=true) {
    const values={slot_key:'retained',aq_page_request:'forged_slot'};
    const result={id,owned,regular,values,setConfig({targeting}){merge(values,targeting);},
      setTargeting(key,value){values[key]=value;},clearTargeting(key){delete values[key];},
      getTargeting(key){return values[key]===undefined?[]:[values[key]];}};
    slots.push(result);return result;
  }
  function native(list,options){
    assert.equal(this,service);
    wire.push({list:list.slice(),options,page:{...page},slots:list.map(slot=>({id:slot.id,...slot.values}))});
    return 'native value';
  }
  return {page,win,service,slots,wire,make,reporter,slot,native};
}

test('generated 3.27 reporter marks one initial attempt, clears live first and preserves request labels/arguments',()=>{
  const h=fixture(),a=h.slot('A'),b=h.slot('B'),foreign=h.slot('Foreign',false),options={changeCorrelator:false};
  assert.equal(h.reporter.send(h.native,h.service,[a,b,foreign],options),'native value');
  assert.equal(h.wire.length,1);assert.equal(h.wire[0].options,options);
  assert.equal(h.wire[0].slots[0].aq_page_request,'first');
  assert.equal(h.wire[0].slots[1].aq_page_request,'other');
  assert.equal(h.wire[0].slots[2].aq_page_request,'forged_slot','Unowned slot targeting is not rewritten');
  assert.equal(h.wire[0].page.aq_page_request,undefined,'Reserved page key is narrowly removed');
  assert.equal(a.values.aq_page_request,'other','No live first survives native return');
  h.reporter.plan(a,30);h.reporter.send(h.native,h.service,[a],options);
  const row=h.wire[1].slots[0];assert.equal(row.aq_page_request,'other');
  assert.equal(row.refresh_count,'1');assert.equal(row.refresh_interval,'30');
  assert.equal(row.slot_key,'retained');assert.equal(h.page.Variant,'B');assert.equal(h.page.VersionId,'release_1');
  assert.equal(h.page.publisher_key,'retained');
  assert.equal(h.win.__AD_PAGE_REQUEST.snapshot().coverage,'unknown');
  assert.equal(h.win.__AD_PAGE_REQUEST.snapshot().serverReceipt,false);
});

test('earlier publisher callback reentry cannot obtain another first from the compiled reporter',()=>{
  const h=fixture(),a=h.slot('A');let nested=false;
  function native(list,options){
    h.native.call(this,list,options);
    if(!nested){nested=true;h.reporter.send(native,h.service,[a],options);}
  }
  h.reporter.send(native,h.service,[a]);
  assert.deepEqual(h.wire.map(row=>row.slots[0].aq_page_request),['first','other']);
  assert.equal(a.values.aq_page_request,'other');
});

test('an uncertain native outcome is never replayed as first and preserves the exact exception',()=>{
  const h=fixture(),a=h.slot('A'),error=new Error('native exception');
  assert.throws(()=>h.reporter.send(()=>{throw error;},h.service,[a]),value=>value===error);
  assert.equal(a.values.aq_page_request,'other');
  h.reporter.send(h.native,h.service,[a]);
  assert.equal(h.wire[0].slots[0].aq_page_request,'other');
  assert.equal(h.win.__AD_PAGE_REQUEST.snapshot().nativeError,true);
  assert.equal(h.win.__AD_PAGE_REQUEST.snapshot().coverage,'unknown');
});

test('duplicate reporter and later/destroyed positions cannot re-arm a document attempt',()=>{
  const h=fixture(),a=h.slot('A');h.reporter.send(h.native,h.service,[a]);
  h.slots.splice(0,1);
  const late=h.slot('Late'),second=h.make();second.send(h.native,h.service,[late]);
  assert.equal(h.wire[1].slots[0].aq_page_request,'other');
  assert.equal(h.win.__AD_PAGE_REQUEST.snapshot().attempted,true);
});

test('special/control requests stay other and do not consume the first regular display attempt',()=>{
  const h=fixture(),guard=h.slot('Guard',true,false),overlay=h.slot('TakeOver',true,false),oop=h.slot('Interstitial',true,false);
  h.reporter.send(h.native,h.service,[guard,overlay,oop]);
  assert(h.wire[0].slots.every(slot=>slot.aq_page_request==='other'));
  assert.equal(h.win.__AD_PAGE_REQUEST.snapshot().claimed,false);
  const display=h.slot('Billboard');h.reporter.send(h.native,h.service,[display,overlay]);
  assert.equal(h.wire[1].slots[0].aq_page_request,'first');
  assert.equal(h.wire[1].slots[1].aq_page_request,'other');
  h.reporter.send(h.native,h.service,[display]);
  assert.equal(h.wire[2].slots[0].aq_page_request,'other');
});

test('3.27 is an explicit new pin with unchanged inherited adaptive/cache/deals capabilities and package contract',async()=>{
  const old=runtimeCatalog.find(row=>row.version==='3.26.0');
  assert.notEqual(runtimeCatalog[0].id,descriptor.id,'Default catalog selection is not upgraded');
  for(const capability of old.capabilities)assert(descriptor.capabilities.includes(capability));
  assert(descriptor.capabilities.includes('gam-page-request-marker'));
  assert(!compileRuntime326(input).adsJs.includes('aq_page_request'),'Old compiler remains unchanged');
  const pin=pinRuntime(descriptor,{allowPreview:true});
  const candidate=await buildArtifactCandidate({snapshot,pin,buildTimestamp:'20261202_120000'});
  const contract=JSON.parse(new TextDecoder().decode(candidate.files['gam-reporting.json']));
  assert.deepEqual(contract.keys.aq_page_request.values,['first','other']);
  assert(contract.limitations.some(value=>value.includes('marked initial DISPLAY request')));
  const saved=await describeCandidate(snapshot.site.id,candidate);
  assert.equal(saved.descriptor.runtime.runtimeVersion,'3.27.0');
  assert(candidate.files['deals-plan.json']);
  const readme=new TextDecoder().decode(candidate.files['README.txt']);
  assert.match(readme,/Coverage always remains unknown/);
  assert.match(readme,/not all pages with any GAM request/);
  assert.equal(sourceFiles.length,197);assert(!sourceFiles.includes('worker/experiments/gam-page-request-probe.mjs'));
  assert.equal((await runtime327Source(process.cwd())).codeSha256,descriptor.codeSha256);
});
