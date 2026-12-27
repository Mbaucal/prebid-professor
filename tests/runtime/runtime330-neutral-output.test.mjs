import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {parse} from 'acorn';
import {previewInput} from '../../worker/runtime-330/snapshot.mjs';
import {compileRuntime330} from '../../worker/runtime-330/compiler.mjs';
import {neutralizePublisherRuntime} from '../../worker/runtime-330/neutralize.mjs';
import {descriptor as old} from '../../.generated/runtime-329-manifest.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
const descriptor={...old,id:'ad-runtime-3.30.0',version:'3.30.0',capabilities:[...old.capabilities,'neutral-publisher-output']};
const TS='20261207_120000',uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function nodes(source,type){const result=[];(function walk(node){if(!node||typeof node!=='object')return;if(node.type===type)result.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(parse(source,{ecmaVersion:2015}));return result;}
const generated=new Map();
function output(cache){if(!generated.has(cache)){const snapshot=bidCacheSite({cache:{enabled:cache,maxBidAgeSeconds:60},takeOver:true});generated.set(cache,compileRuntime330(previewInput(snapshot,descriptor,TS)).adsJs);}return generated.get(cache);}
function readiness(cache){const source=output(cache),functions=nodes(source,'FunctionDeclaration'),names=['createAdAuctionId','createAdReadiness'];return vm.runInNewContext(functions.filter(node=>names.includes(node.id?.name)).map(node=>source.slice(node.start,node.end)).join('\n')+'\ncreateAdReadiness;');}
for(const cache of [false,true])test(`clean owned publisher program has neutral names and stable inherited controls, cache ${cache}`,()=>{
 const source=output(cache);assert(!/tessera/i.test(source));assert(source.includes('ad-runtime-3.30.0'));assert(source.includes('__AD_RUNTIME_STARTED'));assert(source.includes('__AD_READINESS'));assert(source.includes('consistentTIDs: true'));assert(source.includes('aq_bid_origin'));assert(source.includes('aq_page_request'));
 if(cache){assert(source.includes('__AD_BID_CACHE'));assert(source.includes('ad-cache-managed-v1'));assert(source.includes('"version":"3.30.0"'));}assert(source.includes('"ad:takeover:"'));assert(!source.includes('Math.random().toString(36).slice(2)'));
 const startup=nodes(source,'IfStatement').find(node=>source.slice(node.test.start,node.test.end)==='window.__AD_RUNTIME_STARTED || existingAdRuntime(window)');assert(startup);
});

function adversarialSite(){
 const snapshot=bidCacheSite({cache:{enabled:true,maxBidAgeSeconds:60},takeOver:true});snapshot.site.name='Tessera Publisher';snapshot.site.domain='Tessera.example.invalid';snapshot.units[0].code='TESSERA_OVERLAY';
 snapshot.bidders=[{bidder:'tesserabuyer',enabled:1,params_json:JSON.stringify({unit:'TESSERA_OVERLAY',delDomain:'Tessera.example.invalid',cachePolicy:'tessera-3.24.0',__tesseraBidCache:'Tessera partner value'}),account_json:JSON.stringify({baseAdapter:'openx',displayName:'Tessera Buyer',schain:{mode:'inherit'}})}];
 const config=JSON.parse(snapshot.config.config_json);config.runtimeControls.schain={enabled:true,version:'1.0',complete:1,nodes:[{asi:'Tessera.seller.invalid',sid:'tessera:takeover:',name:'Tessera Seller',hp:1}]};config.runtimeControls.placementSignals={schemaVersion:1,units:{TESSERA_OVERLAY:{pos:1,gpid:'/Tessera/tessera-3.24.0'}}};snapshot.config.config_json=JSON.stringify(config);return snapshot;
}
test('publisher strings and exact old-like JSON keys stay unchanged data',()=>{
 const snapshot=adversarialSite();
 const before=structuredClone(snapshot),input=previewInput(snapshot,descriptor,TS),source=compileRuntime330(input).adsJs,literals=nodes(source,'Literal').map(node=>node.value);
 for(const value of ['TESSERA_OVERLAY','Tessera.example.invalid','tesserabuyer','tessera-3.24.0','__tesseraBidCache','Tessera partner value','Tessera.seller.invalid','tessera:takeover:','/Tessera/tessera-3.24.0'])assert(literals.includes(value),value);
 assert.deepEqual(snapshot,before);assert.equal(input.core.bidders[0].bidder,'tesserabuyer');assert.equal(input.bidderAccounts[0].baseAdapter,'openx');assert(source.includes('function createAdReadiness'));assert(!source.includes('function createTesseraReadiness'));
});

test('AST neutralizer refuses ambiguous identifier targets rather than changing a collision',()=>{
 assert.throws(()=>neutralizePublisherRuntime('var tesseraFoo=1;var adFoo=2;',''),/identifier collision/);
});

for(const cache of [false,true])for(const revokeAt of ['none','identity','placement',...(cache?['cache']:[])])test(`actual neutral readiness keeps final consent epoch guard, cache ${cache}, revoke ${revokeAt}`,async()=>{
 let cmp,calls=0,completions=0;const handlers={},ids=[];
 const pb={setConfig(){},onEvent:(name,fn)=>handlers[name]=fn,offEvent:name=>delete handlers[name],getAdserverTargetingForAdUnitCode:()=>({}),requestBids(input){calls++;ids.push(input.auctionId);handlers.auctionInit?.({auctionId:input.auctionId,timeout:100});input.bidsBackHandler({},false,input.auctionId);}};
 const win={crypto:webcrypto,setTimeout,clearTimeout,pbjs:pb,__tcfapi(name,version,cb){cmp=cb;cb({gdprApplies:false},true);}};
 const revoke=()=>cmp({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'},true);
 if(revokeAt==='identity')Object.defineProperty(win,'crypto',{get(){revoke();return webcrypto;}});
 const api=readiness(cache)(win,{configure(){},auctionTimeout:{resolve:()=>({timeoutMs:100}),started:()=>({failsafeMs:600})},rawRequest:(p,input)=>p.requestBids(input),placementUnits(units){if(revokeAt==='placement')revoke();return units;},cacheRequest(){if(revokeAt==='cache')revoke();}});
 api.request(pb,{adUnits:[{code:'Billboard'}],timeout:100,bidsBackHandler(bids,timedOut,id){completions++;if(revokeAt==='none'){assert.equal(id,ids[0]);assert(uuid.test(id));}}});await new Promise(resolve=>setTimeout(resolve,20));
 assert.equal(calls,revokeAt==='none'?1:0);assert.equal(completions,1);assert.equal(api.snapshot().consent.ready,revokeAt==='none');
});

test('unavailable auction identity settles only that opportunity and later entropy recovers',async()=>{
 let calls=0,completions=0,discard=0,crypto=null;const handlers={};
 const pb={setConfig(){},onEvent:(name,fn)=>handlers[name]=fn,offEvent:name=>delete handlers[name],getAdserverTargetingForAdUnitCode:()=>({}),requestBids(input){calls++;handlers.auctionInit?.({auctionId:input.auctionId,timeout:100});input.bidsBackHandler({},false,input.auctionId);}};
 const win={get crypto(){return crypto;},setTimeout,clearTimeout,pbjs:pb,__tcfapi(name,version,cb){cb({gdprApplies:false},true);}};
 const api=readiness(false)(win,{configure(){},discard(){discard++;},auctionTimeout:{resolve:()=>({timeoutMs:100}),started:()=>({failsafeMs:600})},rawRequest:(p,input)=>p.requestBids(input)});
 api.request(pb,{adUnits:[{code:'Billboard'}],bidsBackHandler(...args){completions++;assert.deepEqual(args,[undefined,undefined,undefined]);}});await new Promise(resolve=>setTimeout(resolve,20));assert.equal(calls,0);assert.equal(completions,1);assert(api.snapshot().events.some(row=>row.phase==='auction-id-unavailable'));assert(discard>0);
 crypto=webcrypto;api.request(pb,{adUnits:[{code:'Billboard'}],bidsBackHandler(bids,timedOut,id){completions++;assert(uuid.test(id));}});await new Promise(resolve=>setTimeout(resolve,20));assert.equal(calls,1);assert.equal(completions,2);
});

for(const cache of [false,true])for(const comments of [false,true])test(`complete readable/minified artifact is neutral with publisher comments ${comments}, cache ${cache}`,async()=>{
 const {descriptor:pinned}=await import('../../.generated/runtime-330-manifest.mjs'),{buildArtifactCandidate}=await import('../../worker/runtime-330/artifact-candidate.mjs'),{pinRuntime}=await import('../../worker/runtime/version-pin.mjs'),{prebidRequirements,inspectPrebidArtifact,sha256}=await import('../../worker/runtime/prebid-artifact-check-v2.mjs');
 const snapshot=bidCacheSite({cache:{enabled:cache,maxBidAgeSeconds:60},takeOver:true}),config=JSON.parse(snapshot.config.config_json);config.runtimeControls.output={cleanComments:comments};snapshot.config.config_json=JSON.stringify(config);
 const requirements=prebidRequirements(previewInput(snapshot,pinned,TS),config),bytes=new TextEncoder().encode('/* prebid.js v11.34.0\nModules: '+requirements.modules.join(', ')+' */\nvoid 0;').buffer;
 const build={id:'synthetic',publisher_id:snapshot.site.id,status:'current',version:'11.34.0',file_key:`publishers/${snapshot.site.id}/prebid-builds/synthetic/prebid.js`,modules_json:JSON.stringify(requirements.modules)},object={size:bytes.byteLength,customMetadata:{sha256:await sha256(bytes),version:'11.34.0'},async arrayBuffer(){return bytes;}};
 const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(){return object;}});assert.equal(report.status,'checked');
 const result=await buildArtifactCandidate({snapshot,pin:pinRuntime(pinned,{allowPreview:true}),buildTimestamp:TS,prebid:{bytes,report}});
 for(const [name,bytes]of Object.entries(result.files)){if(name==='prebid.js')continue;const text=new TextDecoder().decode(bytes);assert(!/tessera/i.test(text),name);if(name.endsWith('.js'))assert.doesNotThrow(()=>parse(text,{ecmaVersion:2015}));}
 assert.equal(result.manifest.runtime.runtimeId,'ad-runtime-3.30.0');assert(new TextDecoder().decode(result.files['README.txt']).includes('session frequency namespace starts fresh'));
});

for(const comments of [false,true])test(`GAM-only neutral artifact requires no auction entropy or Prebid file, comments ${comments}`,async()=>{
 const {descriptor:pinned}=await import('../../.generated/runtime-330-manifest.mjs'),{buildArtifactCandidate}=await import('../../worker/runtime-330/artifact-candidate.mjs'),{pinRuntime}=await import('../../worker/runtime/version-pin.mjs');
 const snapshot=bidCacheSite({takeOver:true}),config=JSON.parse(snapshot.config.config_json);config.enablePrebid=false;config.runtimeControls.output={cleanComments:comments};snapshot.config.config_json=JSON.stringify(config);
 const result=await buildArtifactCandidate({snapshot,pin:pinRuntime(pinned,{allowPreview:true}),buildTimestamp:TS,prebid:null});assert.equal(result.files['prebid.js'],undefined);assert.equal(result.manifest.prebidBuild,null);
 for(const [name,bytes]of Object.entries(result.files)){const text=new TextDecoder().decode(bytes);assert(!/tessera/i.test(text),name);if(name.endsWith('.js'))assert.doesNotThrow(()=>parse(text,{ecmaVersion:2015}));}
});

test('complete public artifact preserves publisher names, aliases, SChain and GPID strings including owned-like tokens',async()=>{
 const {readFile}=await import('node:fs/promises'),{descriptor:pinned}=await import('../../.generated/runtime-330-manifest.mjs'),{buildArtifactCandidate}=await import('../../worker/runtime-330/artifact-candidate.mjs'),{pinRuntime}=await import('../../worker/runtime/version-pin.mjs'),{prebidRequirements,inspectPrebidArtifact,sha256}=await import('../../worker/runtime/prebid-artifact-check-v2.mjs');
 const snapshot=adversarialSite(),before=structuredClone(snapshot),config=JSON.parse(snapshot.config.config_json),requirements=prebidRequirements(previewInput(snapshot,pinned,TS),config),native=await readFile(new URL('../../vendor/prebid/tanjug-11.34.0/prebid.js',import.meta.url)),bytes=native.buffer.slice(native.byteOffset,native.byteOffset+native.byteLength),modules=JSON.parse(await readFile(new URL('../../vendor/prebid/tanjug-11.34.0/prebid-config.json',import.meta.url),'utf8')).modules;
 const build={id:'checked-vendor',publisher_id:snapshot.site.id,status:'current',version:'11.34.0',file_key:`publishers/${snapshot.site.id}/prebid-builds/checked-vendor/prebid.js`,modules_json:JSON.stringify(modules)},object={size:bytes.byteLength,customMetadata:{sha256:await sha256(bytes),version:'11.34.0'},async arrayBuffer(){return bytes;}};
 const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(){return object;}});assert.equal(report.status,'checked');
 const result=await buildArtifactCandidate({snapshot,pin:pinRuntime(pinned,{allowPreview:true}),buildTimestamp:TS,prebid:{bytes,report}}),decode=bytes=>new TextDecoder().decode(bytes),publicConfig=JSON.parse(decode(result.files['config.json']));
 assert.equal(publicConfig.core.bidders[0].params.__tesseraBidCache,'Tessera partner value');assert.equal(publicConfig.bidderAccounts[0].displayName,'Tessera Buyer');assert.equal(publicConfig.placementSignals.positions[0].gpid,'/Tessera/tessera-3.24.0');
 for(const name of ['ads.js','ads.min.js']){const literals=nodes(decode(result.files[name]),'Literal').map(node=>node.value);for(const value of ['TESSERA_OVERLAY','tesserabuyer','Tessera.example.invalid','Tessera partner value','Tessera.seller.invalid','tessera:takeover:','/Tessera/tessera-3.24.0'])assert(literals.includes(value),name+':'+value);assert(decode(result.files[name]).includes('__tesseraBidCache'));}
 assert(decode(result.files['implementation.html']).includes('Tessera Publisher'));assert(decode(result.files['implementation.html']).includes('id="TESSERA_OVERLAY"'));assert(decode(result.files['README.txt']).includes('TESSERA_OVERLAY'));assert.deepEqual(new Uint8Array(result.files['prebid.js']),new Uint8Array(bytes));assert.deepEqual(snapshot,before);
});
