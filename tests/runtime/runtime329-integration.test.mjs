import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'acorn';
import {previewInput} from '../../worker/runtime-329/snapshot.mjs';
import {previewInput as previousInput} from '../../worker/runtime-328/snapshot.mjs';
import {compileRuntime329} from '../../worker/runtime-329/compiler.mjs';
import {compileRuntime328} from '../../worker/runtime-328/compiler.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-329/artifact-candidate.mjs';
import {descriptor} from '../../.generated/runtime-329-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {prebidRequirements,inspectPrebidArtifact,sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
const TS='20261207_100000',decode=bytes=>new TextDecoder().decode(bytes);
function site(cache=true){const s=bidCacheSite({cache:{enabled:cache,maxBidAgeSeconds:60},takeOver:true}),c=JSON.parse(s.config.config_json);c.runtimeControls.placementSignals={schemaVersion:1,units:{Billboard:{pos:1,devices:{mobile:3}},Overlay:{pos:7}}};s.config.config_json=JSON.stringify(c);return s;}
async function checked(snapshot,version='11.34.0'){
  const input=previewInput(snapshot,descriptor,TS),requirements=prebidRequirements(input,JSON.parse(snapshot.config.config_json));assert.deepEqual(requirements.issues,[]);
  const bytes=new TextEncoder().encode(`/* prebid.js v${version}\nModules: ${requirements.modules.join(', ')} */\nvoid 0;`).buffer;
  const build={id:'placement',publisher_id:snapshot.site.id,status:'current',version,file_key:`publishers/${snapshot.site.id}/prebid-builds/placement/prebid.js`,modules_json:JSON.stringify(requirements.modules)};
  const object={size:bytes.byteLength,customMetadata:{sha256:await sha256(bytes),version},async arrayBuffer(){return bytes;}};
  const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(){return object;}});assert.equal(report.status,'checked');return {bytes,report};
}
const build=(snapshot,prebid)=>buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:TS,prebid});

test('placement metadata extends inherited demand without changing account IDs, SChain, formats, maps or refresh',()=>{
  const s=site(),before=structuredClone(s),c=JSON.parse(s.config.config_json);delete c.runtimeControls.placementSignals;const stripped=structuredClone(s);stripped.config.config_json=JSON.stringify(c);
  const input=previewInput(s,descriptor,TS),old=previousInput(stripped,descriptor,TS),{placementSignals,...other}=input;
  assert.deepEqual(other,old);assert.deepEqual(s,before);assert.deepEqual(placementSignals.positions,[{code:'Billboard',pos:1,devices:{mobile:3}},{code:'Overlay',pos:7,devices:{}}]);
  assert.deepEqual(placementSignals.placements.find(p=>p.code==='Overlay'),{code:'Overlay',physicalId:'adsx-takeover-slot',path:'/999/bidcache/Overlay',suffix:false});
});

test('disabled/draft metadata remains saved but is omitted from reachable emission; missing units reject',()=>{
  const s=site(),c=JSON.parse(s.config.config_json);s.units.push({code:'Draft',type:'DRAFT',enabled:0});c.runtimeControls.placementSignals.units.Draft={pos:3};s.config.config_json=JSON.stringify(c);
  assert(!previewInput(s,descriptor,TS).placementSignals.positions.some(row=>row.code==='Draft'));
  c.runtimeControls.placementSignals.units.Gone={pos:1};s.config.config_json=JSON.stringify(c);assert.throws(()=>previewInput(s,descriptor,TS),/missing ad unit: Gone/);
});

test('prototype GAM code is read before frozen mapper and original saved config is retained',()=>{
  const s=site(),c=JSON.parse(s.config.config_json);s.units[0].code='__proto__';delete c.runtimeControls.placementSignals.units.Billboard;
  Object.defineProperty(c.runtimeControls.placementSignals.units,'__proto__',{value:{pos:1,gpid:'/explicit/prototype'},enumerable:true});s.config.config_json=JSON.stringify(c);
  const before=structuredClone(s),input=previewInput(s,descriptor,TS),source=compileRuntime329(input).adsJs;
  assert.deepEqual(s,before);assert(input.placementSignals.positions.some(row=>row.code==='__proto__'&&row.gpid==='/explicit/prototype'));assert(input.placementSignals.placements.some(row=>row.code==='__proto__'));assert(!source.includes('TesseraGamCode'));assert.doesNotThrow(()=>parse(source,{ecmaVersion:2015}));
});

for(const cache of [false,true])test('readable/minified package carries explicit signals and preserves raw saved hash, cache '+cache,async()=>{
  const s=site(cache),before=structuredClone(s),prebid=await checked(s),result=await build(s,prebid);
  assert.deepEqual(s,before);assert.equal(result.manifest.configHash,await digest(s));
  const config=JSON.parse(decode(result.files['config.json']));assert.equal(config.placementSignals.schemaVersion,1);assert.equal(config.bidCache!==null,cache);
  for(const name of ['ads.js','ads.min.js']){const source=decode(result.files[name]);assert.doesNotThrow(()=>parse(source,{ecmaVersion:2015}));assert(source.includes('consistentTIDs'));assert(source.includes('__AD_PLACEMENT'));}
  assert(!prebid.report.requiredModules.includes('gptPreAuction'));assert.equal(JSON.parse(decode(result.files['gam-reporting.json'])).keys.aq_bid_origin.scope,'slot');
  for(const [name,row]of Object.entries(result.manifest.files))assert.equal(await sha256(result.files[name]),row.sha256,name);
});

test('checked actual core version governs support despite any stale saved build version',async()=>{
  const s=site();const c=JSON.parse(s.config.config_json);c.prebidVersion='11.34.0';s.config.config_json=JSON.stringify(c);
  await assert.rejects(build(s,await checked(s,'10.13.9')),/10\.14\.0/);
  const valid=await checked(s,'10.14.0');const result=await build(s,valid);assert.equal(result.manifest.prebidBuild.version,'10.14.0');
  const unknown={...valid,report:{...valid.report,build:{...valid.report.build,version:'unknown'}}};await assert.rejects(build(s,unknown),/10\.14\.0/);
});

test('GAM-only package needs no Prebid artifact and still emits inherited request reporting',async()=>{
  const s=site(),c=JSON.parse(s.config.config_json);c.enablePrebid=false;s.config.config_json=JSON.stringify(c);const result=await build(s,null);
  assert.equal(result.files['prebid.js'],undefined);assert.equal(result.manifest.prebidBuild,null);assert(decode(result.files['ads.js']).includes('aq_first_request'));
});

test('new runtime compiles the full MCM GAM path without changing frozen bridge or exposing a private prefix',()=>{
  const s=site(),before=structuredClone(s);s.site.gam_path='/999,123/placement/';
  const input=previewInput(s,descriptor,TS),source=compileRuntime329(input).adsJs;
  assert.equal(input.core.gamPath,s.site.gam_path);assert.equal(input.options.takeOver.codelessAdUnitPath,'/999,123/placement/Interstitial');
  assert(input.placementSignals.placements.every(p=>p.path.startsWith('/999,123/placement/')));assert(source.includes('"/999,123/placement/"'));assert(source.includes('"/999,123/placement/Interstitial"'));assert(!source.includes('TesseraMcm329'));
  const old=structuredClone(before);old.site.gam_path=s.site.gam_path;assert.throws(()=>compileRuntime328(previousInput(old,descriptor,TS)),/complete GAM path/);
  for(const path of ['/999,123/../','/999,123//x/','/999,123/space here/','/999,abc/placement/','/999,123,456/placement/']){const bad=site();bad.site.gam_path=path;assert.throws(()=>previewInput(bad,descriptor,TS),/MCM GAM path/);}
});
