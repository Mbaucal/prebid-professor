// Source-bound protocol unit controls only; no native-visibility qualification.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const source=readFileSync(new URL('./native_visibility_bridge.mjs',import.meta.url),'utf8');
const helper=source.slice(source.indexOf('function returnedNativeTabState('),source.indexOf('\nconst send='));
const blankURLs=new Set(['about:blank','about:newtab','chrome://newtab/']);
const returnedNativeTabState=Function('blankURLs','return ('+helper.trim()+')')(blankURLs);
const start=source.indexOf("      if(['tab-lease-begin'");
const end=source.indexOf("      if(!['prepare'",start);
const branch=source.slice(start,end).replace('        continue;','        return;');
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const runBranch=new AsyncFunction('request','flags','engine','nativeBrowser','tabLeases','blankURLs','returnedNativeTabState','send','randomUUID',branch);
function fixture({closed=true,authorized=true}={}){
  const calls=[];const context={guid:'context-owned'};
  function page(guid,url,isClosed){return {guid,browserContext:context,isClosed,
    mainFrame:()=>({url:()=>url}),delegate:{_targetId:'target-'+guid,_mainFrameSession:{_client:{send:async(method)=>{
      calls.push({guid,method});if(isClosed())throw Error('Closed native session must never be queried');
      return method==='Browser.getWindowForTarget'?{windowId:42,bounds:{}}:{};
    }}}}};}
  const original=page('original','https://owned.invalid/original',()=>false);
  const blank=page('new-blank','about:blank',()=>closed);
  context.pages=()=>[original,blank];
  const lease={token:'lease-owned',original,blank,context,contextGuid:context.guid,pageGuid:original.guid,url:original.mainFrame().url(),closeAuthorized:authorized,originalWindowId:42};
  const request={id:1,command:'tab-lease-returned',pageGuid:original.guid,url:lease.url,contextGuid:context.guid,lease:lease.token};
  const results=[];
  return {calls,context,original,blank,lease,request,results,async run(){
    await runBranch(request,new Map([['--headful',true]]),'chromium',{contexts:()=>[context]},new Map([[lease.token,lease]]),blankURLs,returnedNativeTabState,value=>results.push(value),()=> 'fresh-lease');
    return results.at(-1);
  }};
}
test('a natively closed leased blank never receives a protocol command after CtrlW',async()=>{
 const h=fixture();const r=await h.run();assert.equal(r.state,'original-only');assert.equal(r.retiredBlankNativeClosed,true);
 assert.equal(r.initializedPageCount,1);assert.equal(r.blank,null);assert.equal(r.chromiumNativeWindows[0].windowId,42);
 assert.ok(h.calls.length);assert.ok(h.calls.every(c=>c.guid==='original'));
});
test('an exact still-open blank remains pending without querying its dying session',async()=>{
 const h=fixture({closed:false});const r=await h.run();assert.equal(r.state,'owned-blank-closing');assert.equal(r.retiredBlankNativeClosed,false);
 assert.equal(r.initializedPageCount,2);assert.equal(r.blank.pageGuid,'new-blank');assert.ok(h.calls.every(c=>c.guid==='original'));
});
test('return cannot be polled without exact prior close authorization',async()=>{
 const h=fixture({authorized:false});await assert.rejects(h.run(),/prior close authorization/);assert.deepEqual(h.calls,[]);
});
test('replacement blank cannot inherit the lease',async()=>{
 const h=fixture({closed:false});h.context.pages=()=>[h.original,{...h.blank,guid:'foreign'}];
 await assert.rejects(h.run(),/GUID was replaced/);assert.deepEqual(h.calls,[]);
});
test('a retired original never qualifies as a returned page',async()=>{
 const h=fixture();h.original.isClosed=()=>true;await assert.rejects(h.run(),/no longer uniquely owned/);assert.deepEqual(h.calls,[]);
});
test('final original native window identity remains exact',async()=>{
 const h=fixture();h.lease.originalWindowId=43;await assert.rejects(h.run(),/window identity changed/);
});
test('a foreign original context cannot be adopted on return',async()=>{
 const h=fixture();h.request.contextGuid='foreign';await assert.rejects(h.run(),/no longer uniquely owned/);assert.deepEqual(h.calls,[]);
});
test('close-ready still checks both open native targets and rejects wrong blank identity',async()=>{
 const h=fixture({closed:false,authorized:false});Object.assign(h.request,{command:'tab-lease-close-ready',blankGuid:'foreign',blankUrl:'about:blank'});
 await assert.rejects(h.run(),/not authorized/);assert.equal(h.lease.closeAuthorized,false);assert.ok(h.calls.some(c=>c.guid==='new-blank'));
});
test('valid close-ready authorizes only the exact live blank pair',async()=>{
 const h=fixture({closed:false,authorized:false});Object.assign(h.request,{command:'tab-lease-close-ready',blankGuid:'new-blank',blankUrl:'about:blank'});
 const r=await h.run();assert.equal(r.closeReady,true);assert.equal(h.lease.closeAuthorized,true);assert.equal(r.state,'owned-blank-pair');
 assert.equal(r.chromiumNativeWindows.length,2);
});
