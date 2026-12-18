import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parse} from 'acorn';
import {descriptor} from '../../.generated/runtime-3373-manifest.mjs';
import {descriptor as previous} from '../../.generated/runtime-3372-manifest.mjs';
import {previewInput} from '../../worker/runtime-3373/snapshot.mjs';
import {runtime3373Source} from '../../scripts/prepare-runtime3373.mjs';
import {candidate3373,candidate3372} from '../../scripts/verify-runtime3373-branding.mjs';
import {brandingSnapshot,changedSnapshot,NOVOSTI_MAPS,NOVOSTI_UNITS,NOVOSTI_STAMP} from '../support/novosti-branding3373.mjs';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const decode=bytes=>new TextDecoder().decode(bytes);
let promise;const artifact=()=>promise??=candidate3373();

test('the supplied80measurements and diagnostic script remain unchanged evidence',async()=>{
  const root=new URL('../support/novosti-branding-reference3373/',import.meta.url);
  const provenance=JSON.parse(await readFile(new URL('provenance.json',root),'utf8'));
  for(const [name,entry]of Object.entries(provenance.files))assert.equal(hash(await readFile(new URL(name,root))),entry.sha256,name);
  const cases=[];for(const name of ['ads.js.json','ads.min.js.json'])cases.push(...JSON.parse(await readFile(new URL(name,root),'utf8')).cases);
  assert.equal(cases.length,80);assert.equal(provenance.originalPublisherScript.executed,false);
  assert.equal(cases.filter(row=>row.preferredBranding&&row.preferredBranding[0]<480).length,48);
  assert.equal(cases.filter(row=>row.preferredBranding?.[0]===480).length,16);
});

test('qualification keeps the actual savedsiteID and28units/eightmaps without Prebid activation',()=>{
  const snapshot=brandingSnapshot(),config=JSON.parse(snapshot.config.config_json);
  assert.equal(snapshot.site.id,'novosti-rs');assert.equal(snapshot.site.domain,'novosti.rs');assert.equal(snapshot.site.gam_path,'/34670701/novosti.rs/');
  assert.equal(snapshot.units.length,28);assert(snapshot.units.every(row=>row.enabled===1));assert.equal(snapshot.maps.length,8);
  assert.equal(snapshot.units.filter(row=>row.type==='ATF').length,6);assert.equal(snapshot.units.filter(row=>row.type==='BTF').length,22);
  assert.deepEqual(snapshot.bidders,[]);assert.equal(config.enablePrebid,false);
  assert.equal(config.runtimeControls.publisherCompatibility.enabled,true);
  assert.equal(config.runtimeControls.publisherCompatibility.keywordSource,'global-binding');
  assert.equal(config.runtimeControls.publisherCompatibility.duplicateDomIds,'visible-only');
  assert.equal(config.runtimeControls.publisherCompatibility.sendPosition,true);assert.equal(config.runtimeControls.publisherCompatibility.legacyRefreshBucket,true);
});

test('only four justified threshold corrections change the eight saved maps',()=>{
  const expected=structuredClone(NOVOSTI_MAPS);
  const billboard=expected.Billboard.find(row=>row.viewport[0]===1024),large=structuredClone(billboard);
  billboard.sizes=billboard.sizes.filter(size=>size[0]!==1060);large.viewport[0]=1060;expected.Billboard.push(large);
  for(const name of ['P','P5_P6','InText']){
    const base=expected[name].find(row=>row.viewport[0]===0),wide=structuredClone(base);
    base.sizes=base.sizes.filter(size=>!Array.isArray(size)||size[0]!==336);wide.viewport[0]=336;
    expected[name].splice(1,0,wide);
  }
  const maps=Object.fromEntries(brandingSnapshot().maps.map(row=>[row.name,JSON.parse(row.map_json)]));
  assert.deepEqual(maps,expected);assert.deepEqual(maps.Branding,NOVOSTI_MAPS.Branding);
});

test('3373 is separately selected and attests its full additive source without mutating snapshot',async()=>{
  assert.equal(descriptor.id,'ad-runtime-3.37.3');assert.equal(descriptor.version,'3.37.3');assert.equal(descriptor.channel,'preview');
  assert.equal(previous.codeSha256,'35577a7dbd158ce5d81c113113540b88a52d22081fe140ee433bd70c63b7ec01');
  const snapshot=brandingSnapshot(),before=structuredClone(snapshot);previewInput(snapshot,descriptor,NOVOSTI_STAMP);assert.deepEqual(snapshot,before);
  assert.equal((await runtime3373Source(process.cwd())).codeSha256,descriptor.codeSha256);
});

for(const [name,change]of [
  ['otherpublisher',s=>{s.site.domain='other.example.invalid';}],
  ['lookalike-domain',s=>{s.site.domain='novosti.rs.example.invalid';}],
  ['otherGAMroot',s=>{s.site.gam_path='/123/novosti.rs/';}],
  ['disabledcompatibility',s=>{const config=JSON.parse(s.config.config_json);config.runtimeControls.publisherCompatibility.enabled=false;s.config.config_json=JSON.stringify(config);}],
])test('new readiness and alignment do not affect '+name,async()=>{
  const snapshot=changedSnapshot(change),[a,b]=await Promise.all([candidate3373(snapshot),candidate3372(snapshot)]);
  assert.doesNotMatch(decode(a.files['ads.js']),/__AD_NOVOSTI_READINESS/);
  assert.equal(decode(a.files['ads.js']).replaceAll('3.37.3','3.37.2'),decode(b.files['ads.js']));
  assert.deepEqual(a.files['sticky.css'],b.files['sticky.css']);assert.deepEqual(a.files['min-height.css'],b.files['min-height.css']);
});

test('both programs remain ES2015 with exact package hashes and28GAMidentities',async()=>{
  const result=await artifact();
  for(const name of ['ads.js','ads.min.js'])parse(decode(result.files[name]),{ecmaVersion:2015});
  for(const [name,entry]of Object.entries(result.manifest.files))assert.equal(hash(result.files[name]),entry.sha256,name);
  const config=JSON.parse(decode(result.files['config.json']));assert.equal(config.siteId,'novosti-rs');
  assert.equal(config.options.enablePrebid,false);assert.deepEqual(config.core.bidders,[]);assert.equal(config.prebidBuild,null);
  assert.deepEqual(new Set(Object.values(config.publisherBindings).map(row=>row.code)),new Set(NOVOSTI_UNITS.map(row=>row.code)));
  assert.equal(config.publisherBindings.Adhesion.gamPath,'/34670701/novosti.rs/Sticky');assert.equal(config.publisherBindings.Adhesion.position,'Adhesion');
  assert.equal(config.publisherBindings.Citulje_P1.gamPath,'/34670701/citulje.novosti.rs/P1');assert.equal(config.publisherBindings.Citulje_P1.position,'citulje');
});

test('physical IDs equal to another logical code remain separate readonly binding data',()=>{
  const snapshot=changedSnapshot(s=>{const config=JSON.parse(s.config.config_json);config.runtimeControls.publisherCompatibility.units.Billboard={domId:'P1'};config.runtimeControls.publisherCompatibility.units.P1={domId:'slot:box'};s.config.config_json=JSON.stringify(config);});
  const input=previewInput(snapshot,descriptor,NOVOSTI_STAMP),bindings=input.novostiReadiness.bindings;
  assert.equal(bindings.find(row=>row.code==='Billboard').domId,'P1');assert.equal(bindings.find(row=>row.code==='P1').domId,'slot:box');
  assert.equal(bindings.find(row=>row.code==='Billboard').gamPath,'/34670701/novosti.rs/Billboard');assert.equal(bindings.find(row=>row.code==='P1').gamPath,'/34670701/novosti.rs/P1');
});
