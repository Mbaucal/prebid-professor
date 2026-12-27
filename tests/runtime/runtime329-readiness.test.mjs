import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {previewInput} from '../../worker/runtime-329/snapshot.mjs';
import {compileRuntime329} from '../../worker/runtime-329/compiler.mjs';
import {descriptor} from '../../.generated/runtime-329-manifest.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
function readiness(cache){
  const source=compileRuntime329(previewInput(bidCacheSite({cache:{enabled:cache,maxBidAgeSeconds:60}}),descriptor,'20261207_100000')).adsJs;
  const nodes=[];(function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id?.name==='createTesseraReadiness')nodes.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(parse(source,{ecmaVersion:2015}));
  assert.equal(nodes.length,1);return vm.runInNewContext('('+source.slice(nodes[0].start,nodes[0].end)+')');
}
for(const cache of [false,true])for(const revokeAt of ['none','placement',...(cache?['cache']:[])])test(`actual generated readiness rechecks consent after callback-capable placement/cache reads: cache ${cache}, revoke ${revokeAt}`,async()=>{
  let cmp,calls=0,completions=0;const handlers={};
  const pb={setConfig(){},onEvent:(name,fn)=>handlers[name]=fn,offEvent:(name)=>delete handlers[name],getAdserverTargetingForAdUnitCode:()=>({}),requestBids(input){calls++;handlers.auctionInit?.({auctionId:input.auctionId,timeout:100});input.bidsBackHandler({},false,input.auctionId);}};
  const win={setTimeout,clearTimeout,pbjs:pb,__tcfapi(name,version,cb){cmp=cb;cb({gdprApplies:false},true)}};
  const revoke=()=>cmp({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'},true);
  const api=readiness(cache)(win,{configure(){},auctionTimeout:{resolve:()=>({timeoutMs:100}),started:()=>({failsafeMs:600})},rawRequest:(p,input)=>p.requestBids(input),placementUnits(units){if(revokeAt==='placement')revoke();return units;},cacheRequest(){if(revokeAt==='cache')revoke();}});
  api.request(pb,{adUnits:[{code:'Billboard'}],timeout:100,bidsBackHandler(){completions++;}});
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(calls,revokeAt==='none'?1:0);assert.equal(completions,1);
  assert.equal(api.snapshot().consent.ready,revokeAt==='none');
});
