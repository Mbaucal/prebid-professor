/** Independent offline startup arbitration controls. Compile the actual new runtime,
 * extract its startup prefix through accessor-safe metadata initialization with Acorn, then
 * replace only its ad body by a counter. No native ad calls or network are used.
 * Frozen legacy loaders are exercised elsewhere; this suite covers neutral 1.5.
 */
import assert from 'node:assert/strict';
import {createNeutralLoaderPage} from '../support/neutral-loader-page.mjs';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {parse} from 'acorn';
import {createHash} from 'node:crypto';
import * as L from '../../worker/experiments/ab-loader-1.5.0.mjs';
import {compileRuntime329} from '../../worker/runtime-329/compiler.mjs';
import {previewInput as legacyPreview} from '../../worker/runtime-329/snapshot.mjs';
import {descriptor as legacyDescriptor} from '../../.generated/runtime-329-manifest.mjs';
import vm from 'node:vm';
import {compileRuntime330} from '../../worker/runtime-330/compiler.mjs';
import {previewInput} from '../../worker/runtime-330/snapshot.mjs';
import {descriptor} from '../../.generated/runtime-330-manifest.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
const registry=JSON.parse(readFileSync(new URL('../../worker/experiments/ab-loader-registry.json',import.meta.url),'utf8'));
const sha=s=>createHash('sha256').update(s).digest('hex'),hex=c=>c.repeat(64),sri='sha384-'+Buffer.alloc(48,1).toString('base64');
const runtimeProofs=[false,true].map(cache=>{
 const snapshot=bidCacheSite({cache:{enabled:cache,maxBidAgeSeconds:60}});
 const source=compileRuntime330(previewInput(snapshot,descriptor,'20261207_120000')).adsJs;
 const ast=parse(source,{ecmaVersion:'latest'});
 const startup=ast.body.map(n=>n.expression?.callee).find(n=>n?.type==='FunctionExpression'&&n.body.body.some(s=>source.slice(s.start,s.end).includes('window.__AD_RUNTIME_STARTED')));
 assert(startup,'actual startup IIFE');
 const marker=startup.body.body.find(n=>n.type==='IfStatement'&&n.test.type==='UnaryExpression'&&n.test.operator==='!'&&n.test.argument.type==='CallExpression'&&n.test.argument.callee.name==='initializeAdRuntimeMetadata');
 assert(marker,'actual accessor-safe metadata initialization');
 const prefix=source.slice(startup.body.start+1,marker.end);
 assert(prefix.includes('if(existingAdRuntime(window))return;'),'actual third guard');
 return {sourceSha:sha(source),prefixSha:sha(prefix),prefix};
});
assert.equal(runtimeProofs[0].prefix,runtimeProofs[1].prefix,'both cache arms preserve the actual startup contract');
const runtimeSource='(function(){'+runtimeProofs[0].prefix+'\nwindow.probeStarts=(window.probeStarts||0)+1;return true;})()';
const legacySource=compileRuntime329(legacyPreview(bidCacheSite({cache:{enabled:false,maxBidAgeSeconds:60}}),legacyDescriptor,'20261207_110000')).adsJs;
const legacyAst=parse(legacySource,{ecmaVersion:'latest'});
const legacyStartup=legacyAst.body.map(n=>n.expression?.callee).find(n=>n?.type==='FunctionExpression'&&n.body.body.some(st=>legacySource.slice(st.start,st.end).includes('window.__TESSERA_RUNTIME_STARTED')));
assert(legacyStartup,'actual legacy startup');
const legacyLastMarker=legacyStartup.body.body.find(n=>n.type==='ExpressionStatement'&&n.expression.type==='AssignmentExpression'&&n.expression.left.type==='MemberExpression'&&n.expression.left.object.name==='window'&&n.expression.left.property.name==='ADOPS_GENERATOR_PROFILE');
assert(legacyLastMarker,'actual legacy marker assignments');
const legacyPrefix=legacySource.slice(legacyStartup.body.start+1,legacyLastMarker.end);
const legacyProbe='(function(){'+legacyPrefix+'\nwindow.legacyBodyStarts=(window.legacyBodyStarts||0)+1;return true;})()';
const intendedMetadata={ADS_BUILD_TS:'20261207_120000',ADOPS_RELEASE:'20261207_120000',ADOPS_SITE_ID:'bc-site',ADOPS_GENERATOR_PROFILE:'ad-runtime-3.30.0'};

const side=c=>({release:'release-'+c,name:c,runtimeVersion:'3.30.0',path:'r/release-'+c+'/ads.js',sha256:hex(c),integrity:sri});
const config={schema:L.AB_LOADER_CONFIG_SCHEMA,id:'abx-'+hex('c'),site:'bc-site',testId:'probe_1',name:'Neutral startup proof',trafficBPercent:50,
 arms:{A:side('a'),B:side('b')},loader:{version:L.AB_LOADER_VERSION,sha256:registry[L.AB_LOADER_VERSION].sha256}};
const source=L.renderAbLoader(config);
const page=(globals,options)=>createNeutralLoaderPage(source,runtimeSource,globals,options);
const coherent={ADS_BUILD_TS:'20261207_180000',ADOPS_RELEASE:'20261207_180000',ADOPS_SITE_ID:'probe',ADOPS_GENERATOR_PROFILE:'legacy-profile'};
const check=(name,fn)=>test('neutral loader: '+name,fn);
check('clean starts exactly one B body and duplicate loader inserts nothing',()=>{const p=page().run().drain();assert.equal(p.scripts.length,1);assert(p.scripts[0].src.includes('release-b'));assert.equal(p.runtime(p.scripts[0]),true);p.document.currentScript=null;p.scripts[0].onload();p.run();assert.equal(p.scripts.length,1);assert.equal(p.sandbox.probeStarts,1);assert.deepEqual(p.touched,[]);return {starts:p.sandbox.probeStarts,snapshot:p.snap()};});
check('B error starts A; retired late B cannot start',()=>{const p=page().run().drain(),b=p.scripts[0];p.document.currentScript=null;b.onerror();assert.equal(p.scripts.length,2);assert.equal(p.runtime(p.scripts[1]),true);assert.equal(p.runtime(b),false);assert.equal(p.sandbox.probeStarts,1);return {starts:1,snapshot:p.snap()};});
check('B deadline then A wins; late B cannot start',()=>{const p=page().run().drain(),b=p.scripts[0];const t=[...p.timers.values()].find(t=>t.ms===8000);assert(t);t.fn();assert.equal(p.scripts.length,2);assert.equal(p.runtime(p.scripts[1]),true);assert.equal(p.runtime(b),false);assert.equal(p.sandbox.probeStarts,1);return {starts:1,snapshot:p.snap()};});
check('B deadline then slow B wins; late A cannot start',()=>{const p=page().run().drain(),b=p.scripts[0];[...p.timers.values()].find(t=>t.ms===8000).fn();assert.equal(p.scripts.length,2);assert.equal(p.runtime(b),true);assert.equal(p.runtime(p.scripts[1]),false);assert.equal(p.sandbox.probeStarts,1);return {starts:1,snapshot:p.snap()};});
check('unrelated ADS_BUILD_TS alone does not suppress clean startup',()=>{const p=page({ADS_BUILD_TS:'publisher-build'}).run().drain();assert.equal(p.scripts.length,1,JSON.stringify(p.snap()));return {snapshot:p.snap()};});
check('coherent legacy tuple excludes without new body',()=>{const p=page(coherent).run().drain();assert.equal(p.scripts.length,0);assert.equal(p.snap().status,'existing-runtime-conflict');return {snapshot:p.snap()};});
check('sentinel getter cannot crash loader or be invoked',()=>{let calls=0;const p=page({ADS_BUILD_TS:{probeDescriptor:true,value:{get(){calls++;throw Error('untrusted marker getter');},configurable:true}}}).run().drain();assert.equal(calls,0);assert.equal(p.scripts.length,1);return {calls,snapshot:p.snap()};});
check('Trusted Types neutral policy admits only two pinned arm URLs',()=>{const p=page({}, {trusted:'allow'}).run().drain();assert.equal(p.scripts.length,1);assert.equal(p.policies.length,1);assert.equal(p.policies[0].name,'ad-ab-loader');assert.throws(()=>p.policies[0].rules.createScriptURL('https://unapproved.example.invalid/ads.js'));assert.equal(p.runtime(p.scripts[0]),true);return {policies:p.policies.map(x=>x.name),snapshot:p.snap()};});
check('Trusted Types denial never bypasses URL enforcement or starts a body',()=>{const p=page({}, {trusted:'deny'}).run().drain();assert.equal(p.scripts.length,0);assert.equal(p.policies.length,1);assert.equal(p.sandbox.probeStarts,undefined);return {snapshot:p.snap()};});
check('DOM append failure has bounded fallback without body start',()=>{const p=page({}, {fail:'append'}).run().drain();assert.equal(p.scripts.length,0);assert.equal(p.snap().attempts.length,2);assert.equal(p.sandbox.probeStarts,undefined);return {snapshot:p.snap()};});
check('crypto failure chooses only unlabelled control without forbidden APIs',()=>{const p=page({crypto:{getRandomValues(){throw Error('No crypto');}}}).run().drain();assert.equal(p.scripts.length,1);assert(p.scripts[0].src.includes('release-a'));assert.equal(p.snap().originalVariant,null);assert.deepEqual(p.touched,[]);return {snapshot:p.snap()};});
check('partial legacy tuple completed before GPT drain inserts no new arm',()=>{const p=page({ADS_BUILD_TS:coherent.ADS_BUILD_TS}).run();assert.notEqual(p.snap().status,'existing-runtime-conflict','Partial markers alone must not exclude');Object.assign(p.sandbox,coherent);p.drain();assert.equal(p.scripts.length,0);return {snapshot:p.snap()};});
check('partial legacy tuple completed after arm load blocks body and fallback',()=>{const p=page({ADS_BUILD_TS:coherent.ADS_BUILD_TS}).run().drain();assert.equal(p.scripts.length,1);const loaded=p.scripts[0].onload;Object.assign(p.sandbox,coherent);assert.equal(p.runtime(p.scripts[0]),false);p.document.currentScript=null;loaded();assert.equal(p.sandbox.probeStarts,undefined);assert.equal(p.scripts.length,1);return {snapshot:p.snap()};});
check('keyword reentry completing legacy tuple during B startup read blocks body',()=>{let armed=false,p,calls=0;const marker={probeDescriptor:true,value:{get(){calls++;if(armed)Object.assign(p.sandbox,coherent);return {};},configurable:true}};p=page({adsKeywords:marker}).run().drain();assert.equal(p.scripts.length,1);armed=true;assert.equal(p.runtime(p.scripts[0]),false);assert.equal(p.sandbox.probeStarts,undefined);return {calls,snapshot:p.snap()};});
check('setter-side keyword reentry is stopped by actual runtime third guard',()=>{let armed=false,p,calls=0;const marker={probeDescriptor:true,value:{get(){if(armed&&++calls===2)Object.assign(p.sandbox,coherent);return {};},configurable:true}};p=page({adsKeywords:marker}).run().drain();assert.equal(p.scripts.length,1);armed=true;assert.equal(p.runtime(p.scripts[0]),false);assert.equal(calls,2,'second read occurs after setter claim');assert.equal(p.sandbox.probeStarts,undefined);assert.equal(p.snap().status,'existing-runtime-conflict');return {calls,snapshot:p.snap()};});
check('coherent other-site runtime is also an existing-owner conflict',()=>{const p=page({...coherent,ADOPS_SITE_ID:'other-site'}).run().drain();assert.equal(p.scripts.length,0);assert.equal(p.snap().status,'existing-runtime-conflict');return {snapshot:p.snap()};});
check('inherited marker tuple cannot falsely exclude',()=>{const p=page();Object.setPrototypeOf(p.sandbox,coherent);p.run().drain();assert.equal(p.scripts.length,1);return {snapshot:p.snap()};});
check('every legacy marker accessor is ignored without invocation',()=>{for(const name of Object.keys(coherent)){let calls=0;const globals={...coherent,[name]:{probeDescriptor:true,value:{get(){calls++;throw Error('untrusted '+name);},configurable:true}}};const p=page(globals).run().drain();assert.equal(calls,0,name);assert.equal(p.scripts.length,1,name);}return {accessors:Object.keys(coherent)};});

for(const attackedMarker of Object.keys(intendedMetadata))check('metadata setter '+attackedMarker+' cannot synchronously start the legacy runtime',()=>{
 let p,calls=0;
 const setter={probeDescriptor:true,value:{configurable:true,enumerable:true,get(){return undefined;},set(){
  calls++;
  Object.defineProperty(p.sandbox,attackedMarker,{value:undefined,writable:true,enumerable:true,configurable:true});
  vm.runInContext(legacyProbe,p.sandbox);
 }}};
 p=page({[attackedMarker]:setter}).run().drain();assert.equal(p.scripts.length,1);assert.equal(p.runtime(p.scripts[0]),true);
 assert.equal(calls,0,'new runtime must not invoke publisher metadata accessors');assert.equal(p.sandbox.legacyBodyStarts,undefined);assert.equal(p.sandbox.probeStarts,1);
 for(const [name,value]of Object.entries(intendedMetadata)){const descriptor=Object.getOwnPropertyDescriptor(p.sandbox,name);assert(Object.hasOwn(descriptor,'value'));assert.equal(descriptor.value,value);}
 assert.notEqual(p.snap().status,'existing-runtime-conflict','new own metadata must not look like a foreign owner');
});
check('nonconfigurable metadata accessors fail closed without any marker writes or callbacks',()=>{
 for(const attackedMarker of Object.keys(intendedMetadata)){
  let calls=0;const getter=()=>{calls++;return undefined;},setter=()=>{calls++;};
  const p=page({[attackedMarker]:{probeDescriptor:true,value:{configurable:false,enumerable:true,get:getter,set:setter}}}).run().drain();
  assert.equal(p.scripts.length,1);assert.equal(p.runtime(p.scripts[0]),false);assert.equal(calls,0,attackedMarker);assert.equal(p.sandbox.probeStarts,undefined);
  for(const name of Object.keys(intendedMetadata))if(name!==attackedMarker)assert.equal(Object.getOwnPropertyDescriptor(p.sandbox,name),undefined,'preflight must refuse before any write: '+name);
  assert.equal(Object.getOwnPropertyDescriptor(p.sandbox,attackedMarker).get,getter);
 }
});
check('conflicting nonconfigurable readonly metadata data fails before any marker write',()=>{
 for(const attackedMarker of Object.keys(intendedMetadata)){
  const p=page({[attackedMarker]:{probeDescriptor:true,value:{value:'publisher-owned-conflict',writable:false,configurable:false,enumerable:true}}}).run().drain();
  assert.equal(p.runtime(p.scripts[0]),false);assert.equal(p.sandbox.probeStarts,undefined);
  for(const name of Object.keys(intendedMetadata))if(name!==attackedMarker)assert.equal(Object.getOwnPropertyDescriptor(p.sandbox,name),undefined,'atomic preflight: '+name);
  assert.equal(p.sandbox[attackedMarker],'publisher-owned-conflict');
 }
});
check('matching readonly marker values and writable nonconfigurable data preserve exact native metadata',()=>{
 for(const [attackedMarker,value]of Object.entries(intendedMetadata))for(const writable of [false,true]){
  const p=page({[attackedMarker]:{probeDescriptor:true,value:{value:writable?'publisher-placeholder':value,writable,configurable:false,enumerable:false}}}).run().drain();
  assert.equal(p.runtime(p.scripts[0]),true);assert.equal(p.sandbox.probeStarts,1);
  for(const [name,expected]of Object.entries(intendedMetadata))assert.equal(Object.getOwnPropertyDescriptor(p.sandbox,name).value,expected,name);
  const descriptor=Object.getOwnPropertyDescriptor(p.sandbox,attackedMarker);assert.equal(descriptor.writable,writable);assert.equal(descriptor.configurable,false);assert.equal(descriptor.enumerable,false);
 }
});
