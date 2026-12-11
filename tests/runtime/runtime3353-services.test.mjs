import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {descriptor as parent} from '../../.generated/runtime-3352-manifest.mjs';
import {previewInput} from '../../worker/runtime-3353/snapshot.mjs';
import {compileRuntime3353} from '../../worker/runtime-3353/compiler.mjs';
import {runtime3352Source} from '../../scripts/prepare-runtime3352.mjs';
import {runtime3353Source,sourceFiles} from '../../scripts/prepare-runtime3353.mjs';
const descriptor={...parent,id:'ad-runtime-3.35.3',version:'3.35.3'};
const snapshot=bidCacheSite({takeOver:true,cache:{enabled:false,maxBidAgeSeconds:60}});snapshot.units=snapshot.units.filter(unit=>unit.code==='Overlay');const config=JSON.parse(snapshot.config.config_json);config.enablePrebid=false;config.runtimeControls.adPositions.Overlay.demand='gam';config.runtimeControls.sticky.bottomAdUnitId='';snapshot.config.config_json=JSON.stringify(config);
const source=compileRuntime3353(previewInput(snapshot,descriptor,'20261211_120000')).adsJs;
const nodes=[];(function walk(node){if(!node||typeof node!=='object')return;nodes.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(parse(source,{ecmaVersion:2015}));
const kernel=nodes.filter(node=>node.type==='FunctionDeclaration'&&node.id?.name==='createAdLifecycle');assert.equal(kernel.length,1);const kernelSource=source.slice(kernel[0].start,kernel[0].end);
const calls=nodes.filter(node=>node.type==='CallExpression'&&node.callee?.name==='createAdLifecycle');assert.equal(calls.length,1);const hook=calls[0].arguments[2].properties.filter(property=>property.key?.name==='services');assert.equal(hook.length,1);const servicesSource=source.slice(hook[0].value.start,hook[0].value.end);
function harness({consent=true,ready=true,foreign=false,throws=false}={}){
 let now=100000,serial=0,enabled=0,starts=0,resumes=0,requests=0,owner;const timers=new Map(),events=new Map(),elements=[];let gptConfig={};
 const doc={hidden:false,visibilityState:'visible',documentElement:{contains:element=>elements.includes(element)},getElementById:id=>elements.find(element=>element.id===id),querySelectorAll:()=>elements,addEventListener:()=>{}};
 const service={addEventListener:(type,callback)=>events.set(type,callback)};
 const tag={pubadsReady:foreign,pubads:()=>service,setConfig:value=>gptConfig={...gptConfig,...value},getConfig:key=>({[key]:gptConfig[key]}),enableServices:()=>{enabled++;if(throws)throw Error('native failure');tag.pubadsReady=true;},destroySlots:()=>{}};
 const win={document:doc,googletag:tag,setTimeout:(callback,delay=0)=>{const id=++serial;timers.set(id,{callback,at:now+delay});return id;},clearTimeout:id=>timers.delete(id),addEventListener:()=>{}};
 const Clock=class extends Date{static now(){return now;}};const context=vm.createContext({window:win,googletag:tag,Date:Clock,Map,Set,Object,Array,Infinity,TypeError,Error,Number,String,JSON});
 const services=vm.runInContext('('+servicesSource+')',context),engine={unit:()=>({type:'ATF'}),consent:()=>({ready:consent,phase:'cmp-loading'}),resources:()=>({}),signals:()=>{},invalidate:()=>{},services,
 documentStart:()=>{assert.equal(win.__ADS_GPT_SERVICES_ENABLED,true);starts++;},documentResume:()=>resumes++,sizes:()=>true,
 define:(list,done)=>{if(!win.__ADS_GPT_SERVICES_ENABLED){tag.enableServices();win.__ADS_GPT_SERVICES_ENABLED=true;}for(const element of list)owner.defined({getSlotElementId:()=>element.id},element.id,element);done();},defined:()=>{},retire:()=>{},request:()=>requests++,refreshRule:()=>({enabled:false}),lazyRule:()=>({enabled:false})};
 owner=vm.runInContext('('+kernelSource+')',context)(win,{siteId:'document-only',capabilities:[]},engine);
 const advance=duration=>{const end=now+duration;let loops=0;while(true){const next=[...timers].filter(([,item])=>item.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!next)break;assert(++loops<10000);now=next[1].at;timers.delete(next[0]);next[1].callback();}now=end;};
 const begin=(key='A',signalsReady=ready)=>owner.api.beginPage({key,keywords:{},signalsReady});
 const register=page=>{const node={id:'P1',nodeType:1,ownerDocument:doc,isConnected:true,getBoundingClientRect:()=>({top:0,bottom:250,left:0,right:300,height:250,width:300})};elements.push(node);owner.api.registerSlot(page,{id:'P1',element:node});};
 return {api:owner.api,win,tag,engine,advance,begin,register,setConsent:value=>consent=value,get enabled(){return enabled;},get starts(){return starts;},get requests(){return requests;},get resumes(){return resumes;}};
}
test('zero display registrations boot GPT services once before document formats',()=>{const h=harness();h.begin();h.advance(0);assert.equal(h.enabled,1);assert.equal(h.starts,1);assert.equal(h.api.inspect().resources.activeSlots,0);assert.equal(h.api.inspect().runtimeVersion,'3.35.3');h.advance(60000);h.begin('B');h.advance(1000);assert.equal(h.enabled,1);assert.equal(h.starts,1);assert(h.resumes>1);});
test('document services wait for both publisher readiness and real CMP decision',()=>{const h=harness({consent:false,ready:false}),page=h.begin();h.advance(2000);assert.equal(h.enabled,0);h.api.setSignals(page,{keywords:{},signalsReady:true});h.advance(2000);assert.equal(h.enabled,0);h.setConsent(true);h.advance(1000);assert.equal(h.enabled,1);assert.equal(h.starts,1);});
test('ordinary display initialization and document startup share one native enable',()=>{const h=harness(),page=h.begin();h.register(page);h.advance(0);assert.equal(h.enabled,1);assert.equal(h.starts,1);});
test('an empty page sends no demand and later display mounting reuses owned services',()=>{const h=harness(),page=h.begin();h.advance(5000);assert.equal(h.enabled,1);assert.equal(h.requests,0);assert.equal(h.api.inspect().resources.activeSlots,0);h.register(page);h.advance(1000);assert.equal(h.enabled,1);assert.equal(h.requests,1);assert.equal(h.api.inspect().resources.activeSlots,1);});
test('foreign GPT services fail closed before document boot',()=>{const h=harness({foreign:true});h.begin();h.advance(0);assert.equal(h.enabled,0);assert.equal(h.starts,0);assert.equal(h.api.inspect().failure.code,'gpt-ownership-error');});
test('an explicit native enable failure reports a bounded fatal status',()=>{const h=harness({throws:true});h.begin();h.advance(60000);assert.equal(h.enabled,1);assert.equal(h.starts,0);assert.equal(h.api.inspect().failure.code,'gpt-services-error');});
test('separate327component source retains immutable3352 identity',async()=>{const root=new URL('../..',import.meta.url).pathname;assert.equal((await runtime3352Source(root)).codeSha256,'52f29d105a6c565b87fff341c5213734f3b67d004e0269920cd66e566bf12e6b');assert.equal(sourceFiles.length,326);assert.equal(new Set(sourceFiles).size,326);assert.equal((await runtime3353Source(root)).components.length,327);});
