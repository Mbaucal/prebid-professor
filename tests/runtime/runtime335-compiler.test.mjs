import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'acorn';
import vm from 'node:vm';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {descriptor as parent} from '../../.generated/runtime-333-manifest.mjs';
import {previewInput} from '../../worker/runtime-335/snapshot.mjs';
import {previewInput as parentInput} from '../../worker/runtime-333/snapshot.mjs';
import {compileRuntime335} from '../../worker/runtime-335/compiler.mjs';
import {compileRuntime333} from '../../worker/runtime-333/compiler.mjs';
import {sourceFiles,MODULE_SHA256,runtime335Source} from '../../scripts/prepare-runtime335.mjs';
import {sourceFiles as parentFiles,MODULE_SHA256 as parentModule} from '../../scripts/prepare-runtime333.mjs';

const descriptor={...parent,id:'ad-runtime-3.35.0',version:'3.35.0',capabilities:[...parent.capabilities,'managed-display','keyword-gam-control']};
function fixture({prebid=true,cache=true,gate=true,overlay=false}={}){
  const snapshot=bidCacheSite({cache:{enabled:cache,maxBidAgeSeconds:60},takeOver:overlay}),config=JSON.parse(snapshot.config.config_json);
  config.enablePrebid=prebid;config.runtimeControls.keywordGate={enabled:gate,key:'Mode',values:['promo'],pauseRefresh:true};snapshot.config.config_json=JSON.stringify(config);return snapshot;
}
function functionText(source,name){const found=[];(function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id?.name===name)found.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(parse(source,{ecmaVersion:2015}));assert.equal(found.length,1,name);return source.slice(found[0].start,found[0].end);}
for(const cache of [false,true])for(const gate of [false,true])test(`full managed compiler retains exact native configuration, cache=${cache} gate=${gate}`,()=>{
  const snapshot=fixture({cache,gate}),input=previewInput(snapshot,descriptor,'20261211_120000'),program=compileRuntime335(input).adsJs;
  const previous=compileRuntime333(parentInput(snapshot,parent,'20261211_120000')).adsJs;
  assert.equal(functionText(program,'adUnitFromCode'),functionText(previous,'adUnitFromCode'),'native account/SChain/deal/unit construction must not be rebuilt in the lifecycle adapter');
  assert(program.includes('managedNativeLease'));assert(program.includes('onManagedCancel'));assert(program.includes('backForwardCache:false,heavyAds:false'));
  assert(!/tessera/i.test(program));assert(!program.includes('pa.__ads_gate_wrapped = true;'));
  assert(program.includes('eventHistoryTTL:120,minBidCacheTTL:0,minTargetedBidCacheTTL:0'));
});
test('GAM-only key-value policy is supported without changing frozen333 guard',()=>{
  const snapshot=fixture({prebid:false,cache:false}),input=previewInput(snapshot,descriptor,'20261211_120000'),program=compileRuntime335(input).adsJs;
  assert.equal(input.options.enablePrebid,false);assert(program.includes('var HAS_PREBID = false;'));assert(program.includes('createKeywordPrebidGate'));
  assert.throws(()=>parentInput(snapshot,parent,'20261211_120000'),/Enable Prebid/);
});
test('document-owned formats are excluded from DOM integration inventory',()=>{
  const input=previewInput(fixture({overlay:true}),descriptor,'20261211_120000');assert(input.core.explicitUnits.some(unit=>unit.id==='Overlay')===false||input.overlay?.code==='Overlay');
  assert(!input.managedDisplay.units.some(unit=>unit.id==='Overlay'||unit.id==='Interstitial'));assert.deepEqual(input.managedDisplay.documentUnits.map(unit=>unit.id),['Overlay','Interstitial']);
  const program=compileRuntime335(input).adsJs;assert(program.includes('documentStart:function(){installAdopsViewabilityTracking();initTakeOver();}'));
});
test('source authority is one literal array retaining every immutable parent input',async()=>{
  assert.equal(MODULE_SHA256,parentModule);assert.equal(new Set(sourceFiles).size,sourceFiles.length);for(const path of parentFiles)assert(sourceFiles.includes(path),path);
  const tree=parse(await import('node:fs/promises').then(fs=>fs.readFile(new URL('../../scripts/prepare-runtime335.mjs',import.meta.url),'utf8')),{ecmaVersion:'latest',sourceType:'module'});
  const rows=tree.body.filter(node=>node.type==='ExportNamedDeclaration'&&node.declaration?.declarations?.some(item=>item.id.name==='sourceFiles'));
  assert.equal(rows.length,1);assert.equal(rows[0].declaration.declarations[0].init.type,'ArrayExpression');
  const source=await runtime335Source(new URL('../..',import.meta.url).pathname);assert.equal(source.components.length,303);assert.match(source.codeSha256,/^[a-f0-9]{64}$/);
});
test('actual compiled registry and registration preserve numeric, punctuated and prototype-like GAM codes',()=>{
  const snapshot=fixture({prebid:false,cache:false,gate:false}),ids=['123','P.1:foo-2','__proto__','constructor','toString'];
  snapshot.units=ids.map((code,sort_order)=>({...snapshot.units[0],code,sort_order}));
  const input=previewInput(snapshot,descriptor,'20261211_120000'),source=compileRuntime335(input).adsJs,tree=parse(source,{ecmaVersion:2015}),all=[];
  (function walk(node){if(!node||typeof node!=='object')return;all.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(tree);
  const registry=all.find(node=>node.type==='VariableDeclarator'&&node.id?.name==='_adManagedRegistrationUnits');
  const populate=all.find(node=>node.type==='ExpressionStatement'&&node.expression?.callee?.property?.name==='forEach'&&node.expression.arguments?.[0]?.params?.[0]?.name==='row'&&source.slice(node.start,node.end).includes('_adManagedRegistrationUnits[row[0]]=row[1]'));
  const engine=all.find(node=>node.type==='CallExpression'&&node.callee?.name==='createAdLifecycle').arguments[2];
  const lookup=engine.properties.find(node=>node.key?.name==='unit').value;
  const elements=[],doc={documentElement:{contains:node=>elements.includes(node)},querySelectorAll:()=>elements,getElementById:id=>elements.find(node=>node.id===id),addEventListener(){}};
  const window={document:doc,setTimeout(){return 1;},clearTimeout(){},addEventListener(){}};
  const context=vm.createContext({Object,Map,Set,Date,Array,Number,String,JSON,TypeError,Error,window});
  vm.runInContext('var '+source.slice(registry.start,registry.end)+';\n'+source.slice(populate.start,populate.end)+';\nvar lookup='+source.slice(lookup.start,lookup.end)+';\n'+functionText(source,'createAdLifecycle')+'\nvar owner=createAdLifecycle(window,{siteId:"compiled",capabilities:[]},{unit:lookup,consent:function(){return {ready:true,phase:"decision-ready"};},signals:function(){},invalidate:function(){}});',context);
  const page=window.adRuntime.beginPage({key:'compiled-codes',keywords:{},signalsReady:true});
  for(const id of ids){const element={id,nodeType:1,ownerDocument:doc,isConnected:true};elements.push(element);assert(window.adRuntime.registerSlot(page,{id,element}),id);}
  assert.equal(window.adRuntime.inspect().resources.activeSlots,ids.length);
  for(const id of ['hasOwnProperty','valueOf','unknown'])assert.throws(()=>window.adRuntime.registerSlot(page,{id,element:{}}),/not configured/,id);
});
