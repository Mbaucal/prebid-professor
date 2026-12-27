import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {compileRuntime331} from '../../worker/runtime-331/compiler.mjs';
import {previewInput} from '../../worker/runtime-331/snapshot.mjs';
import {prebidRequirements} from '../../worker/runtime-331/prebid-requirements.mjs';
import {compileRuntime330} from '../../worker/runtime-330/compiler.mjs';
import {previewInput as previousInput} from '../../worker/runtime-330/snapshot.mjs';
import {descriptor as previous} from '../../.generated/runtime-330-manifest.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
// Compiler-only descriptor: artifact/pin eligibility is tested separately with
// the registered source hash and exact approved native bytes.
const descriptor={...previous,id:'ad-runtime-3.31.0',version:'3.31.0',capabilities:[...previous.capabilities,'bid-viewability']};
const stamp='20261209_100000';
function site(enabled,firePixels=false){
 const snapshot=bidCacheSite({cache:{enabled:true,maxBidAgeSeconds:120},takeOver:true});
 const config=JSON.parse(snapshot.config.config_json);
 config.runtimeControls.bidViewability={enabled,firePixels};
 config.runtimeControls.schain={enabled:true,version:'1.0',complete:1,nodes:[{asi:'publisher.example.invalid',sid:'ad-runtime-3.30.0',hp:1}]};
 snapshot.bidders[0].params_json=JSON.stringify({publisherId:'1',adSlot:'3.30.0'});
 snapshot.config.config_json=JSON.stringify(config);return snapshot;
}
const offSite=site(false),onSite=site(true);
const offInput=previewInput(offSite,descriptor,stamp),onInput=previewInput(onSite,descriptor,stamp);
const off=compileRuntime331(offInput).adsJs,on=compileRuntime331(onInput).adsJs;
function walk(node,visitor){if(!node||typeof node!=='object')return;visitor(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(item=>walk(item,visitor));else if(value&&typeof value==='object')walk(value,visitor);}
const tree=parse(on,{ecmaVersion:2015});let getter;
walk(tree,node=>{if(node.type==='Property'&&node.key?.name==='viewabilityConsent'){assert.equal(getter,undefined);getter=node.value;}});
function consentGetter(current,native,hasArgument=true){
 const context={consent:{ready:true,epoch:7},consentKey:JSON.stringify(current)};
 const read=vm.runInNewContext('('+on.slice(getter.start,getter.end)+')',context);
 return hasArgument?read(native):read();
}
test('snapshot retains IDs, SChain and all parent settings without mutating input',()=>{
 const inputSite=site(true),before=structuredClone(inputSite),input=previewInput(inputSite,descriptor,stamp);
 assert.deepEqual(inputSite,before);assert.equal(input.core.generatorProfileId,descriptor.id);
 assert.deepEqual(input.bidViewability,{enabled:true,firePixels:false});
 assert.equal(input.options.schain.nodes[0].sid,'ad-runtime-3.30.0');
 assert.equal(input.core.bidders[0].params.adSlot,'3.30.0');
 const copy=structuredClone(input);assert.throws(()=>compileRuntime331(copy),/validated snapshot/);
});
test('OFF adds only owned profile/cache versions to inherited browser output',()=>{
 const snapshot=site(false),config=JSON.parse(snapshot.config.config_json);delete config.runtimeControls.bidViewability;snapshot.config.config_json=JSON.stringify(config);
 const old=compileRuntime330(previousInput(snapshot,previous,stamp)).adsJs;
 // The fixture's publisher strings use these values too; replace only the
 // compiler-owned metadata argument and the cache version property.
 const normalized=off.replace('"20261209_100000","20261209_100000","bc-site","ad-runtime-3.31.0"','"20261209_100000","20261209_100000","bc-site","ad-runtime-3.30.0"').replace('var AD_BID_CACHE={"version":"3.31.0"','var AD_BID_CACHE={"version":"3.30.0"');
 assert.equal(normalized,old);
 assert(!off.includes('__AD_VIEWABILITY'));assert(!off.includes('function createAdViewabilityController'));
 assert(off.includes('"adSlot":"3.30.0"'));assert(off.includes('"sid":"ad-runtime-3.30.0"'));
});
test('ON installs canonical controller and hooks only the owned dispatch and slot boundaries',()=>{
 assert.equal((on.match(/function createAdViewabilityController\(/g)||[]).length,1);
 assert.equal((on.match(/_adViewability\.defined\(slot,id\)/g)||[]).length,1);
 assert.equal((on.match(/config\.bidViewability\.before\(service,list\)/g)||[]).length,1);
 assert(on.includes("protocol:'ad-viewability-runtime-1',runtimeVersion:'3.31.0'"));
 assert(!/tessera/i.test(on));assert.equal(onInput.core.generatorProfileId,descriptor.id);
 // A repeated compile retains the private validated identity and source bytes.
 assert.equal(compileRuntime331(onInput).adsJs,on);
});
test('invalid or GAM-only activation is refused without mutating saved options',()=>{
 const snapshot=site(true),config=JSON.parse(snapshot.config.config_json);config.enablePrebid=false;snapshot.config.config_json=JSON.stringify(config);
 assert.throws(()=>previewInput(snapshot,descriptor,stamp),/requires Prebid/);
 assert.throws(()=>previewInput(site(true),previous,stamp),/3.31/);
 assert.throws(()=>compileRuntime331({...onInput,bidViewability:{enabled:false,firePixels:true}}),/Enable bid/);
});
test('consent getter compares canonical native scope, TC and additional consent, never exposes raw values',()=>{
 assert(getter);const native={gdprApplies:true,consentString:'TC-current',addtlConsent:'AC-current'};
 const ready=consentGetter([true,'TC-current','AC-current'],native);assert.equal(ready.ready,true);assert.equal(ready.epoch,7);assert.deepEqual(Object.keys(ready),['ready','epoch']);
 for(const row of [{...native,gdprApplies:false},{...native,consentString:'TC-old'},{...native,addtlConsent:'AC-old'},{consentString:'TC-current'}])assert.equal(consentGetter([true,'TC-current','AC-current'],row).ready,false);
 assert.equal(consentGetter([false,'irrelevant','irrelevant'],{gdprApplies:false}).ready,true);
 let called=0;const accessor={gdprApplies:true,consentString:'TC-current'};Object.defineProperty(accessor,'addtlConsent',{get(){called++;return '';}});
 assert.equal(consentGetter([true,'TC-current',''],accessor).ready,false);assert.equal(called,0);
 assert.equal(consentGetter([true,'TC-current','AC-current'],null).ready,false);
 assert.equal(consentGetter([true,'TC-current','AC-current'],null,false).ready,true);
});
test('native module requirements follow exact 11.34 map and keep every site demand module',()=>{
 const input=previewInput(site(true),descriptor,stamp);input.core.bidders.push({bidder:'adform',params:{}});input.bidderAccounts.push({bidder:'adform',baseAdapter:'adform',displayName:'',schain:{mode:'inherit'}});
 const requirements=prebidRequirements(input,{},'11.34.0');assert.deepEqual(requirements.issues,[]);
 for(const code of ['adfBidAdapter','pubmaticBidAdapter','openxBidAdapter','adViewability','consentManagementTcf','tcfControl','allowActivities','schain'])assert(requirements.modules.includes(code),code);
 assert(!requirements.modules.includes('adformBidAdapter'));assert.equal(requirements.viewabilityRequired,true);
 assert(prebidRequirements(input,{},'11.11.0').issues.some(row=>row.code==='bid_viewability_native_version'));
 const old=prebidRequirements(offInput,{},'11.11.0');assert.equal(old.viewabilityRequired,undefined);assert(!old.modules.includes('adViewability'));
});
