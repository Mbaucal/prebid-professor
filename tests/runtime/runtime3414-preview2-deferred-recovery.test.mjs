import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {createContainerRecovery} from '../../worker/runtime-339/browser-container.mjs';
import {createPublisher3412} from '../../worker/runtime-3412/browser-publisher.mjs';
import {createNativeIdentity3412} from '../../worker/runtime-3412/browser-identity.mjs';
import {createConsentLifecycle3414} from '../../worker/runtime-3414/browser-consent-lifecycle.mjs';
import {createContainerRecovery3414Preview2} from '../../worker/runtime-3414-preview2/browser-container.mjs';
import {createPublisherIntegration3414Preview2} from '../../worker/runtime-3414-preview2/browser-publisher-legacy.mjs';
import {createPublisher3414Preview2} from '../../worker/runtime-3414-preview2/browser-publisher.mjs';
import {compileRuntime3414} from '../../worker/runtime-3414/compiler.mjs';
import {previewInput} from '../../worker/runtime-3414/snapshot.mjs';
import {descriptor} from '../../.generated/runtime-3414-manifest.mjs';
import {genericSnapshot,STAMP} from '../support/runtime339-fixtures.mjs';

function declarations(source) {
  const found=new Map();
  function walk(node) {
    if(!node||typeof node!=='object')return;
    if(node.type==='FunctionDeclaration')found.set(node.id.name,source.slice(node.start,node.end));
    for(const child of Object.values(node))if(Array.isArray(child))child.forEach(walk);else if(child&&typeof child==='object')walk(child);
  }
  walk(parse(source,{ecmaVersion:2015}));return found;
}
const fixture=genericSnapshot();fixture.rules=[fixture.rules[0]];fixture.units[0].type='BTF';
const inheritedLegacy=declarations(compileRuntime3414(previewInput(fixture,descriptor,STAMP)).adsJs).get('createPublisherIntegration');
assert(inheritedLegacy);

class Declaration {
  constructor(){this.values={};}
  getPropertyValue(key){return this.values[key]||'';}
  getPropertyPriority(){return '';}
  setProperty(key,value){this.values[key]=value;}
  removeProperty(key){delete this.values[key];}
}
const css={display:'block',visibility:'visible',opacity:'1',contentVisibility:'visible',position:'static',
  overflowX:'visible',overflowY:'visible',transform:'none',clipPath:'none',clip:'auto',contain:'none',animationName:'none',transitionDuration:'0s',
  paddingLeft:'0px',paddingRight:'0px',paddingTop:'0px',paddingBottom:'0px',maxWidth:'none',maxInlineSize:'none',boxSizing:'border-box',height:'600px'};

/** Actual factories with deterministic event ordering; no browser/layout timing is simulated by a debug read. */
function harness({mode='native',parent=false,parentPublisher=parent,order='recovery-first',automatic=true}={}) {
  let now=0,nextTimer=0,publisher,recovery,cmpCallback;
  const timers=new Map(),observers=[],nodes=[],definitions=[],requests=[],pending=new Set();
  const counts={recoveryWake:0,publisherChange:0,automaticStop:0};
  function element(id,width=100) {
    const node={id,nodeType:1,tagName:'DIV',isConnected:true,hidden:false,style:new Declaration(),parentElement:null,parentNode:null,firstChild:null,children:[],width,
      get clientWidth(){return this.width;},clientHeight:600,getClientRects(){return [{}];},
      getBoundingClientRect(){return {left:0,right:this.width,top:0,bottom:600,width:this.width,height:600};},
      setAttribute(key,value){this[key]=value;},getAttribute(key){return this[key]||null;},
      appendChild(child){child.parentNode=this;child.parentElement=this;this.children.push(child);this.firstChild=this.children[0];if(!nodes.includes(child))nodes.push(child);},
      removeChild(child){this.children=this.children.filter(value=>value!==child);this.firstChild=this.children[0]||null;child.isConnected=false;child.parentNode=null;child.parentElement=null;},matches(){return true;}};
    nodes.push(node);return node;
  }
  const body=element('root',1000),ordinary=element('host-a'),late=element('host-b',0);
  body.appendChild(ordinary);body.appendChild(late);late.hidden=true;
  const doc={body,documentElement:body,styleSheets:[],adoptedStyleSheets:[],querySelectorAll(){return nodes.filter(node=>node.isConnected&&node.id);},
    getElementById(id){return nodes.find(node=>node.id===id&&node.isConnected)||null;},createElement(){return element('');},addEventListener(){},removeEventListener(){}};
  const win={document:doc,adSlots:{},getComputedStyle(node){return {...css,width:node.clientWidth+'px'};},
    setTimeout(fn,delay=0){timers.set(++nextTimer,{fn,at:now+delay});return nextTimer;},clearTimeout(id){timers.delete(id);},addEventListener(){},removeEventListener(){},
    MutationObserver:class {constructor(fn){observers.push(fn);}observe(){}disconnect(){}}};
  win.__tcfapi=(command,_version,callback)=>{
    if(command==='ping')callback({cmpStatus:'loaded',cmpLoaded:true,apiVersion:'2.0'},true);
    if(command==='addEventListener')cmpCallback=callback;
    if(command==='removeEventListener')callback(true);
  };
  const lifecycle=createConsentLifecycle3414(win,{now:()=>now},{mode:'recover'});lifecycle.start();
  function tick(ms) {
    const end=now+ms;
    for(let attempt=0;attempt<1000;attempt++) {
      const next=[...timers].filter(([,entry])=>entry.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];
      if(!next){now=end;return;}
      now=next[1].at;timers.delete(next[0]);next[1].fn();
    }
    throw Error('Unbounded deferred callbacks');
  }
  function handoff() {
    for(const slot of [...pending])if(publisher.requestable(slot)&&lifecycle.consume()){
      pending.delete(slot);requests.push(publisher.slotCode(slot));
    }
  }
  function define() {
    for(const host of publisher.containers()) {
      const code=mode==='legacy'?host.id:publisher.codeForElement(host);
      if(win.adSlots[code])continue;
      const slot={getSlotElementId:()=>host.id,getAdUnitPath:()=>'/synthetic/'+code};
      publisher.bind(slot,code);win.adSlots[code]=slot;definitions.push(code);pending.add(slot);
    }
    handoff();
  }
  const logical={A:{code:'A',domId:ordinary.id,gamPath:'/synthetic/A'},B:{code:'B',domId:late.id,gamPath:'/synthetic/B'}};
  const byDom=Object.fromEntries(Object.values(logical).map(row=>[row.domId,row]));
  const recoveryFactory=parent?createContainerRecovery:createContainerRecovery3414Preview2;
  recovery=recoveryFactory(win,{enabled:true,duplicateDomIds:'visible-only'},byDom,{sticky:()=>false,eligible:()=>true,registered:()=>false,
    wake(){counts.recoveryWake++;define();}});
  const settings={enabled:true,duplicateDomIds:'visible-only'};
  const hooks={sticky:()=>false,prepare:recovery.prepare,visible:(node,code)=>recovery.visible(node,logical[code].domId),prefer:recovery.prefer,
    select:(code,node)=>recovery.select(logical[code].domId,node),hold:(node,code)=>recovery.hold(node,logical[code].domId),sizes:()=>true,
    changed(){counts.publisherChange++;define();},wake(){define();},retire(code){delete win.adSlots[code];},close:code=>recovery.close(logical[code].domId)};
  if(mode==='legacy') {
    const context={_adContainerRecovery:recovery,_adLayoutReadiness:{stop(){}},window:win,adContainerPagehide(){},
      readPublisherKeywords:()=>({}),escapePublisherDomId:code=>'#'+code};
    if(automatic)context._adGamAutomaticLazy3413={stop(){counts.automaticStop++;}};
    const factory=vm.runInNewContext('('+ (parentPublisher?inheritedLegacy:createPublisherIntegration3414Preview2.toString()) +')',context);
    publisher=factory(win,settings,byDom,'',hooks);
  } else publisher=(parentPublisher?createPublisher3412:createPublisher3414Preview2)(win,settings,logical,'',hooks,createNativeIdentity3412(win,logical));
  recovery.start();publisher.start();define();tick(120);
  Object.assign(counts,{recoveryWake:0,publisherChange:0});
  const codeA=mode==='legacy'?ordinary.id:'A',codeB=mode==='legacy'?late.id:'B';
  function notify(){for(const fn of order==='publisher-first'?[...observers].reverse():observers)fn([]);}
  return {win,late,ordinary,recovery,publisher,counts,definitions,requests,lifecycle,tick,notify,codeA,codeB,
    show(){late.hidden=false;late.width=100;notify();},
    admitOrdinary(){assert.equal(publisher.requestable(win.adSlots[codeA]),true);},
    decide(){cmpCallback({gdprApplies:false,cmpStatus:'loaded',eventStatus:'tcloaded',listenerId:1},true);handoff();},
    pending(){cmpCallback({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown',listenerId:1},true);},
    hide(){late.hidden=true;notify();},handoff};
}

for(const mode of ['legacy','native'])for(const order of ['recovery-first','publisher-first']) {
  test(`${mode}/${order}: unchanged parent loses the transition consumed by ordinary admission`,()=>{
    const h=harness({mode,parent:true,order});h.show();h.admitOrdinary();h.tick(120);
    assert.equal(h.win.adSlots[h.codeB],undefined);
    assert.equal(h.counts.recoveryWake,0);assert.equal(h.counts.publisherChange,0);
  });
  test(`${mode}/${order}: inherited publisher scan with the Preview2 recovery still loses the transition`,()=>{
    // The container checkpoint alone does not deliver it: the publisher pendingChanges path is what binds the late host.
    const h=harness({mode,parentPublisher:true,order});h.show();h.admitOrdinary();h.tick(120);
    assert.equal(h.win.adSlots[h.codeB],undefined);
    assert.equal(h.counts.recoveryWake,0);assert.equal(h.counts.publisherChange,0);
  });
  test(`${mode}/${order}: pending selection survives admission and binds the late host once`,()=>{
    const h=harness({mode,order});h.show();h.admitOrdinary();h.admitOrdinary();
    assert.equal(h.win.adSlots[h.codeB],undefined,'No recursive discovery during ordinary admission');
    h.tick(39);assert.equal(h.win.adSlots[h.codeB],undefined,'Keep the 40ms batching boundary');
    h.tick(1);assert(h.win.adSlots[h.codeB]);
    assert.deepEqual(h.definitions.filter(code=>code===h.codeB),[h.codeB]);
    // Admission already measured the transition, so the container checkpoint finds no change and does not wake
    // (a wake here would resume per-slot initial starts and split the first GAM request, V-ALO-1).
    // The publisher keeps the selection it made during admission and announces it once.
    assert.equal(h.counts.recoveryWake,0);assert.equal(h.counts.publisherChange,1);
    assert.deepEqual(h.requests,[],'Recovery and discovery do not grant CMP permission');
    h.decide();assert.deepEqual([...h.requests].sort(),[h.codeA,h.codeB].sort());
    for(let repeat=0;repeat<4;repeat++){h.admitOrdinary();h.notify();h.handoff();h.tick(80);}
    assert.deepEqual(h.definitions.filter(code=>code===h.codeB),[h.codeB]);
    assert.equal(h.requests.filter(code=>code===h.codeB).length,1);
    assert.equal(h.counts.recoveryWake,0);assert.equal(h.counts.publisherChange,1);
  });
  test(`${mode}/${order}: a transition first measured by the container checkpoint still wakes discovery once`,()=>{
    // No admission scan runs before the deferred checkpoint: it measures the change itself and wakes once.
    const h=harness({mode,order});h.show();
    h.tick(39);assert.equal(h.win.adSlots[h.codeB],undefined,'Keep the 40ms batching boundary');
    h.tick(1);assert(h.win.adSlots[h.codeB]);
    assert.deepEqual(h.definitions.filter(code=>code===h.codeB),[h.codeB]);
    assert.equal(h.counts.recoveryWake+h.counts.publisherChange>=1,true);
    h.tick(200);assert.deepEqual(h.definitions.filter(code=>code===h.codeB),[h.codeB],'Discovered exactly once');
    h.decide();assert.equal(h.requests.filter(code=>code===h.codeB).length,1);
  });
  test(`${mode}/${order}: hidden late host and a pending CMP remain blocked`,()=>{
    const h=harness({mode,order});h.notify();h.admitOrdinary();h.tick(120);
    assert.equal(h.win.adSlots[h.codeB],undefined);
    assert.equal(h.counts.recoveryWake,0);assert.equal(h.counts.publisherChange,0);
    h.show();h.admitOrdinary();h.hide();h.pending();h.tick(120);h.handoff();
    assert.deepEqual(h.requests,[]);h.decide();
    assert.deepEqual(h.requests,[h.codeA],'A hidden selected host cannot be requested after consent');
    h.show();h.admitOrdinary();h.tick(120);h.handoff();
    assert.equal(h.requests.filter(code=>code===h.codeB).length,1);
  });
}

test('stopping recovery cancels a scheduled wake and further admission measures',()=>{
  const h=harness();h.show();h.admitOrdinary();h.recovery.stop();h.publisher.stop();h.tick(120);
  assert.equal(h.counts.recoveryWake,0);assert.equal(h.counts.publisherChange,0);
});
for(const automatic of [false,true])test(`legacy stop retains optional Automatic BTF ownership (${automatic})`,()=>{
  const h=harness({mode:'legacy',automatic});h.publisher.stop();
  assert.equal(h.counts.automaticStop,automatic?1:0);h.tick(120);
});
test('new serialized factory bodies keep ES2015 and exact inherited geometry/proof helpers',()=>{
  for(const factory of [createContainerRecovery3414Preview2,createPublisherIntegration3414Preview2,createPublisher3414Preview2])parse('('+factory.toString()+')',{ecmaVersion:2015});
  const before=declarations(createContainerRecovery.toString()),after=declarations(createContainerRecovery3414Preview2.toString());
  for(const [name,source]of before)if(name!=='createContainerRecovery')assert.equal(after.get(name),source,name+' inherited recovery helper changed');
  assert.deepEqual([...after.keys()].sort(),[...before.keys()].map(name=>name==='createContainerRecovery'?'createContainerRecovery3414Preview2':name).sort());
  // Only the factory name and the inspected version differ from the inherited recovery: no admission latch.
  assert.equal(createContainerRecovery3414Preview2.toString().replace('createContainerRecovery3414Preview2','createContainerRecovery').replace("version: '3.41.4-preview.2'","version: '3.39.0'"),
    createContainerRecovery.toString());
  const legacy=declarations(createPublisherIntegration3414Preview2.toString()),oldLegacy=declarations(inheritedLegacy);
  for(const [name,source]of oldLegacy)if(!['createPublisherIntegration','scan'].includes(name))assert.equal(legacy.get(name),source,name+' inherited legacy hook changed');
  const native=declarations(createPublisher3414Preview2.toString()),oldNative=declarations(createPublisher3412.toString());
  for(const [name,source]of oldNative)if(!['createPublisher3412','scan'].includes(name))assert.equal(native.get(name),source,name+' inherited native hook changed');
});
