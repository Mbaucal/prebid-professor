import test from 'node:test';
import assert from 'node:assert/strict';
import {adRuntimeLoaderSource} from '../../shared/integration-kit-v2/build.mjs';
import {startupManagedLoader} from '../../worker/runtime-338/artifact-candidate.mjs';
const source=startupManagedLoader(adRuntimeLoaderSource);
const loader=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
function browser(){
  const scripts=[],timers=new Map();let sequence=0;
  const doc={baseURI:'https://publisher.invalid/',scripts};
  const head={appendChild(script){scripts.push(script);script.parentNode=head;},removeChild(script){scripts.splice(scripts.indexOf(script),1);script.parentNode=null;}};doc.head=head;
  doc.createElement=()=>{const listeners=new Map();return {src:'',parentNode:null,attributes:{},setAttribute(name,value){this.attributes[name]=value;},addEventListener(name,fn){listeners.set(name,fn);},removeEventListener(name,fn){if(listeners.get(name)===fn)listeners.delete(name);},emit(name){listeners.get(name)?.();}};};
  const win={document:doc,URL,location:{origin:'https://publisher.invalid'},setTimeout(fn){timers.set(++sequence,fn);return sequence;},clearTimeout(id){timers.delete(id);}};
  return {win,scripts,timers};
}
const api=()=>({protocol:'managed-display-v1',beginPage(){},setSignals(){},registerSlot(){},disposeSlot(){},disposePage(){},subscribeStatus(){return()=>{};}});
const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();};

test('new managed loader initializes the wrapper before GPT and deduplicates concurrent loads',async()=>{
  const b=browser(),load=loader.createAdRuntimeLoader(b.win);
  const first=load({runtimeUrl:'/ads.js',nonce:'approved'}),second=load({runtimeUrl:'/ads.js'});
  assert.equal(first,second);assert.equal(b.scripts.length,1);assert.equal(b.scripts[0].src,'https://publisher.invalid/ads.js');assert.equal(b.scripts[0].attributes.nonce,'approved');
  b.win.adRuntime=api();b.scripts[0].emit('load');await flush();
  assert.equal(b.scripts.length,2);assert.equal(b.scripts[1].src,'https://securepubads.g.doubleclick.net/tag/js/gpt.js');
  b.win.googletag={apiReady:true};b.scripts[1].emit('load');assert.equal(await first,b.win.adRuntime);assert.equal(b.timers.size,0);
});

test('Prebid package loads wrapper then exact SDK then GPT and retains pin ownership through retry',async()=>{
  const b=browser(),load=loader.createAdRuntimeLoader(b.win),options={runtimeUrl:'/ads.js',prebidUrl:'/prebid.js',prebidVersion:'11.34.0'};
  let pending=load(options);assert.equal(b.scripts[0].src,'https://publisher.invalid/ads.js');
  b.win.adRuntime=api();b.scripts[0].emit('load');await flush();
  assert.equal(b.scripts[1].src,'https://publisher.invalid/prebid.js');assert.equal(b.scripts.length,2);
  b.scripts[1].emit('error');await assert.rejects(pending,/could not be loaded/);await flush();
  await assert.rejects(load({...options,runtimeUrl:'/different.js'}),/One ad runtime URL/);
  await assert.rejects(load({...options,prebidVersion:'11.11.0'}),/One pinned Prebid URL/);
  pending=load(options);await flush();assert.equal(b.scripts.filter(s=>s.src.endsWith('/ads.js')).length,1);assert.equal(b.scripts[1].src,'https://publisher.invalid/prebid.js');
  b.win.pbjs={version:'11.34.0',requestBids(){},setConfig(){},onEvent(){}};b.scripts[1].emit('load');await flush();
  assert.equal(b.scripts[2].src,'https://securepubads.g.doubleclick.net/tag/js/gpt.js');b.win.googletag={apiReady:true};b.scripts[2].emit('load');assert.equal(await pending,b.win.adRuntime);assert.equal(b.timers.size,0);
});

test('new loader keeps SSR, URL and incompatible existing SDK guards',async()=>{
  await assert.rejects(loader.createAdRuntimeLoader(null)({runtimeUrl:'/ads.js'}),/browser effect/);
  const b=browser(),load=loader.createAdRuntimeLoader(b.win);
  await assert.rejects(load({runtimeUrl:'javascript:alert(1)'}),/HTTPS/);
  b.win.pbjs={version:'11.11.0',requestBids(){},setConfig(){},onEvent(){}};
  await assert.rejects(load({runtimeUrl:'/ads.js',prebidUrl:'/prebid.js',prebidVersion:'11.34.0'}),/does not match/);
  assert.equal(b.scripts.length,0);
});
