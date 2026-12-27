import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeCatalog,previewInput,buildArtifactCandidate} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {genericSnapshot} from '../support/runtime3374-fixture.mjs';
import {normalizeContainerLayoutSettings,legacyContainerLayoutControls} from '../../shared/container-layout/settings-v2.mjs';
import {normalizePublisherCompatibility,legacyPublisherCompatibility} from '../../shared/publisher-compatibility/settings-v2.mjs';
import {buildArtifactCandidate as old3374} from '../../worker/runtime-3374/artifact-candidate.mjs';
import {buildArtifactCandidate as old338} from '../../worker/runtime-338/artifact-candidate.mjs';
import {describeCandidate,saveDraftRelease,readDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
import {isolatedStore} from '../support/isolated-draft-store.mjs';
import {packageTestModel} from '../../worker/site-runtime/test-page.mjs';
import {configurationErrorMessage} from '../../worker/runtime/configuration-error.mjs';
const stamp='20261220_010000';
const decode=bytes=>new TextDecoder().decode(bytes);
const descriptor=version=>runtimeCatalog.find(row=>row.version===version);
function configured(advanced=false){
  const {snapshot}=genericSnapshot();snapshot.site.id='test-site';
  const c=JSON.parse(snapshot.config.config_json),r=c.runtimeControls;
  Object.assign(r,normalizeContainerLayoutSettings({layoutPolicies:{ArticleRectangle:{centering:advanced?'publisher-css':'inherit',recoverEmptyFixedParent:advanced}}},snapshot.units));
  r.publisherCompatibility=normalizePublisherCompatibility({...r.publisherCompatibility,articleTagsMode:advanced?'multiple':'legacy',fallbackToTags:advanced},snapshot.units);
  snapshot.config.config_json=JSON.stringify(c);return snapshot;
}
for(const [version,builder]of [['3.37.4',old3374],['3.38.0',old338]])test(`${version}: inactive v2 defaults compile through frozen parent without mutating saved input`,async()=>{
  const snapshot=configured(),before=structuredClone(snapshot),d=descriptor(version),pin=pinRuntime(d,{allowPreview:true});
  const viaCatalog=await buildArtifactCandidate({snapshot,pin,buildTimestamp:stamp});
  const parent=structuredClone(snapshot),c=JSON.parse(parent.config.config_json);
  c.runtimeControls=legacyContainerLayoutControls(c.runtimeControls);
  c.runtimeControls.publisherCompatibility=legacyPublisherCompatibility(c.runtimeControls.publisherCompatibility);
  parent.config.config_json=JSON.stringify(c);
  const direct=await builder({snapshot:parent,pin,buildTimestamp:stamp});
  for(const name of ['ads.js','ads.min.js'])assert.deepEqual(viaCatalog.files[name],direct.files[name],name);
  assert.deepEqual(snapshot,before);
});
for(const version of ['3.37.4','3.38.0'])test(`${version}: active new options refuse with actionable error before any package build`,()=>{
  assert.throws(()=>previewInput(configured(true),descriptor(version),stamp),error=>{
    assert.match(error.message,/3\.39\.0/);assert.equal(configurationErrorMessage(error),error.message);return true;
  });
});
test('combined profile is explicit GAM-only and preserves all new controls through immutable storage and test-page model',async()=>{
  const snapshot=configured(true),before=structuredClone(snapshot),d=descriptor('3.39.0');
  assert.throws(()=>pinRuntime(d),/explicit opt-in/);
  const pin=pinRuntime(d,{allowPreview:true});
  const result=await buildArtifactCandidate({snapshot,pin,buildTimestamp:stamp});
  assert.deepEqual(snapshot,before);
  const config=JSON.parse(decode(result.files['config.json']));
  assert.equal(config.runtime.runtimeVersion,'3.39.0');
  assert.equal(config.options.enablePrebid,false);
  assert.equal(config.layoutPolicies.ArticleRectangle.centering,'publisher-css');
  assert.equal(config.layoutPolicies.ArticleRectangle.recoverEmptyFixedParent,true);
  assert.equal(config.publisherCompatibility.articleTagsMode,'multiple');
  assert.equal(config.publisherCompatibility.fallbackToTags,true);
  assert.ok(config.consentLifecycle);
  await describeCandidate('test-site',result);
  const f=isolatedStore();
  try{
    const saved=await saveDraftRelease(f.store,{siteId:'test-site',candidate:result,actor:'fixture@example.invalid',note:'Combined original package regression'});
    const reopened=await readDraftRelease(f.store,{siteId:'test-site',releaseId:saved.draft.id});
    for(const[name,bytes]of Object.entries(result.files))assert.deepEqual(reopened.files[name],bytes,name);
    const model=packageTestModel(reopened.files,'test-site',saved.draft.id);
    assert.equal(model.cmpLifecycleStartup,true);
    assert.equal(model.runtimeVersion,'3.39.0');
  }finally{f.close();}
});
test('unrelated saved change keeps layout, tag and consent policies in the next generated package',async()=>{
  const snapshot=configured(true),d=descriptor('3.39.0'),pin=pinRuntime(d,{allowPreview:true});
  const first=await buildArtifactCandidate({snapshot,pin,buildTimestamp:stamp});
  const c=JSON.parse(snapshot.config.config_json);c.operatorNote='Unrelated saved value';snapshot.config.config_json=JSON.stringify(c);
  const second=await buildArtifactCandidate({snapshot,pin,buildTimestamp:'20261220_010001'});
  const a=JSON.parse(decode(first.files['config.json'])),b=JSON.parse(decode(second.files['config.json']));
  for(const field of ['layoutPolicies','containerRecovery','publisherCompatibility','consentLifecycle'])assert.deepEqual(b[field],a[field],field);
});
