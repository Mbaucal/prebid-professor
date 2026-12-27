import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parse} from 'acorn';
import {genericSnapshot,FIXTURE_STAMP} from '../support/runtime3374-fixture.mjs';
import {descriptor} from '../../.generated/runtime-339-manifest.mjs';
import {descriptor as parent} from '../../.generated/runtime-338-manifest.mjs';
import {previewInput,parentSnapshot} from '../../worker/runtime-339/snapshot.mjs';
import {previewInput as parentInput} from '../../worker/runtime-338/snapshot.mjs';
import {compileRuntime338} from '../../worker/runtime-338/compiler.mjs';
import {compileRuntime339,patchRuntime339} from '../../worker/runtime-339/compiler.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-339/artifact-candidate.mjs';
import {buildArtifactCandidate as parentCandidate} from '../../worker/runtime-338/artifact-candidate.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
function fixture(){const row=genericSnapshot(),config=JSON.parse(row.snapshot.config.config_json);config.runtimeControls.layoutPolicies={ArticleRectangle:{centering:'publisher-css',recoverEmptyFixedParent:true}};Object.assign(config.runtimeControls.publisherCompatibility,{articleTagsMode:'multiple',fallbackToTags:true});row.snapshot.config.config_json=JSON.stringify(config);return row.snapshot;}
function named(source,name){const found=[];(function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id.name===name)found.push(source.slice(node.start,node.end));for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(parse(source,{ecmaVersion:2015}));assert.equal(found.length,1,name);return found[0];}
test('the new compiler preserves exact CMP authority and dispatch code from its frozen parent',()=>{
  const snapshot=fixture(),before=structuredClone(snapshot),input=previewInput(snapshot,descriptor,FIXTURE_STAMP),source=compileRuntime339(input).adsJs;
  const inherited=compileRuntime338(parentInput(parentSnapshot(snapshot),parent,FIXTURE_STAMP)).adsJs;
  for(const name of ['createConsentLifecycle','createAdReadiness'])assert.equal(named(source,name),named(inherited,name));
  assert.match(source,/setCentering\(true\)/);assert.match(source,/ad-runtime-3\.39\.0/);assert.match(source,/function readPublisherKeywords/);assert.deepEqual(snapshot,before);
  assert.throws(()=>compileRuntime339({...input}),/validated snapshot/);
});
test('generated original files and saved config contain all options and accurate file hashes',async()=>{
  const snapshot=fixture(),pin=pinRuntime(descriptor,{allowPreview:true}),candidate=await buildArtifactCandidate({snapshot,pin,buildTimestamp:FIXTURE_STAMP});
  const config=JSON.parse(new TextDecoder().decode(candidate.files['config.json']));assert.equal(config.runtime.runtimeVersion,'3.39.0');assert.equal(config.layoutPolicies.ArticleRectangle.recoverEmptyFixedParent,true);assert.equal(config.layoutPolicies.ArticleRectangle.centering,'publisher-css');assert.equal(config.publisherCompatibility.articleTagsMode,'multiple');assert.equal(config.publisherCompatibility.fallbackToTags,true);
  assert(candidate.files['ads.js']);assert(candidate.files['ads.min.js']);assert.equal(candidate.files['prebid.js'],undefined);
  for(const[name,bytes]of Object.entries(candidate.files))assert(bytes.byteLength>0,name+' must remain saveable even without a Sticky');
  assert.match(config.conditionalCss,/@layer ad-runtime-reservations\{/);assert.match(config.conditionalCss,/:where\(#article\\:rectangle\)/);assert.equal(new TextDecoder().decode(candidate.files['min-height.css']),config.conditionalCss);
  for(const[name,meta]of Object.entries(candidate.manifest.files)){assert.equal(createHash('sha256').update(candidate.files[name]).digest('hex'),meta.sha256,name);assert.equal(candidate.files[name].byteLength,meta.byteSize);}
  assert.match(new TextDecoder().decode(candidate.files['implementation.html']),/ads\.min\.js[\s\S]*gpt\.js/);
  for(const script of ['ads.js','ads.min.js']){const source=new TextDecoder().decode(candidate.files[script]);parse(source,{ecmaVersion:2015});assert.match(source,/readPublisherKeywords/);assert.match(source,/createConsentLifecycle/);assert.match(source,/insertBefore\(adRuleStyle/);assert.doesNotMatch(source,/\bpbjs\s*[.[]/);}
  const readme=new TextDecoder().decode(candidate.files['README.txt']);assert.equal((readme.match(/^Runtime:/gm)||[]).length,1);assert.equal((readme.match(/^Source SHA-256:/gm)||[]).length,1);assert.match(readme,/Inherited CMP runtime: 3\.38\.0/);
});
test('original 2x1 formats remain unchanged and Sticky can select per-unit centering',()=>{
  const snapshot=fixture(),config=JSON.parse(snapshot.config.config_json);snapshot.maps[0].map_json=JSON.stringify([{viewport:[0,0],sizes:[[2,1],[120,600],[300,600]]}]);config.runtimeControls.sticky.bottomAdUnitId='ArticleRectangle';config.runtimeControls.layoutPolicies.ArticleRectangle={centering:'center',recoverEmptyFixedParent:true};snapshot.config.config_json=JSON.stringify(config);
  const input=previewInput(snapshot,descriptor,FIXTURE_STAMP);assert.deepEqual(input.core.sizeMapsRaw.OnlyRectangle[0].sizes,[[2,1],[120,600],[300,600]]);assert.doesNotThrow(()=>compileRuntime339(input));
  config.enablePrebid=true;snapshot.config.config_json=JSON.stringify(config);assert.throws(()=>previewInput(snapshot,descriptor,FIXTURE_STAMP),/does not support Prebid/);
});
test('Sticky publisher CSS also removes managed host centering without changing close-button geometry',async()=>{
  const snapshot=fixture(),config=JSON.parse(snapshot.config.config_json);config.runtimeControls.sticky.bottomAdUnitId='ArticleRectangle';config.runtimeControls.layoutPolicies.ArticleRectangle={centering:'publisher-css'};snapshot.config.config_json=JSON.stringify(config);
  const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:FIXTURE_STAMP}),css=new TextDecoder().decode(candidate.files['sticky.css']);
  assert.match(css,/display:flex;align-items:flex-start/);assert.doesNotMatch(css,/display:flex;justify-content:center;align-items:flex-start/);assert.match(css,/justify-content:center!important/);
  for(const name of ['ads.js','ads.min.js'])assert(new TextDecoder().decode(candidate.files[name]).includes('display:flex;align-items:flex-start'));
});
test('a Sticky-only site keeps the exact parent reservation placeholders and every file stays saveable',async()=>{
  const snapshot=fixture(),config=JSON.parse(snapshot.config.config_json);snapshot.units=snapshot.units.slice(0,1);delete config.runtimeControls.publisherCompatibility.units.DeferredRectangle;config.runtimeControls.sticky.bottomAdUnitId='ArticleRectangle';config.runtimeControls.layoutPolicies.ArticleRectangle={centering:'center'};snapshot.config.config_json=JSON.stringify(config);
  const input=previewInput(snapshot,descriptor,FIXTURE_STAMP),inherited=parentInput(parentSnapshot(snapshot),parent,FIXTURE_STAMP);
  assert.equal(input.conditionalCss,inherited.conditionalCss);assert.equal(input.conditionalCss.replace(/\/\*[\s\S]*?\*\//g,'').trim(),'');assert.doesNotThrow(()=>compileRuntime339(input));
  const broken=compileRuntime338(inherited).adsJs.replace('adRuleStyle.textContent','adRuleStyle.otherContent');assert.throws(()=>patchRuntime339(broken,input),/reservations boundary changed \(1\)/,'empty reservation data must not excuse a missing owned boundary');
  const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:FIXTURE_STAMP}),old=await parentCandidate({snapshot:parentSnapshot(snapshot),pin:pinRuntime(parent,{allowPreview:true}),buildTimestamp:FIXTURE_STAMP});
  assert.deepEqual(candidate.files['min-height.css'],old.files['min-height.css']);assert.equal(JSON.parse(new TextDecoder().decode(candidate.files['config.json'])).conditionalCss,inherited.conditionalCss);
  for(const[name,bytes]of Object.entries(candidate.files))assert(bytes.byteLength>0,name+' must remain saveable for a Sticky-only site');
});
test('publisher data equal to a compiler regex sentinel stays data and cannot add patch boundaries',async()=>{
  const snapshot=fixture(),config=JSON.parse(snapshot.config.config_json),sentinel='(?=[\\[{: .#>+~\\s]|$)';config.runtimeControls.publisherCompatibility.units.ArticleRectangle.position=sentinel;snapshot.config.config_json=JSON.stringify(config);
  const input=previewInput(snapshot,descriptor,FIXTURE_STAMP);assert.equal(input.publisherBindings['article:rectangle'].position,sentinel);assert.doesNotThrow(()=>compileRuntime339(input));
  const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:FIXTURE_STAMP});assert.equal(JSON.parse(new TextDecoder().decode(candidate.files['config.json'])).publisherBindings['article:rectangle'].position,sentinel);
});
