import test from 'node:test';
import assert from 'node:assert/strict';
import {scriptVersionsWith,scriptVersionText,neededCapabilities} from '../../worker/site-runtime/script-versions.mjs';
import {savedScriptNeeds,savedScriptVersionLabels,savedNoticedScriptApplies,requireSavedOptionsRuntime,requireBidderRulesScript,scriptGuidance} from '../../worker/site-runtime/script-version-guidance.mjs';
import {bidCacheScriptVersions,bidCacheGeneratorMessage} from '../../worker/site-runtime/prebid-cache-settings.mjs';
import {recommendedRuntimeRelease} from '../../shared/runtime-notices.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {publicRuntimeChoices,runtimeIntegrationSuffix,htmlDeliveryNote,isHtmlWithoutCountryVersion} from '../../src/site-workspace/runtime-labels.ts';

const preview={id:'ad-runtime-3.37.3',version:'3.37.3',channel:'preview',codeSha256:'a'.repeat(64),capabilities:['config-preview','gpt-only','publisher-compatibility']};
const emptyWidth={...preview,id:'ad-runtime-3.37.2',version:'3.37.2',codeSha256:'e'.repeat(64)};
const earlier={...preview,id:'ad-runtime-3.37.1',version:'3.37.1',codeSha256:'d'.repeat(64)};
const historical={...preview,id:'ad-runtime-3.37.0',version:'3.37.0',codeSha256:'c'.repeat(64)};
const historicalPin={runtimeId:historical.id,runtimeVersion:historical.version,runtimeSha256:historical.codeSha256,capabilities:historical.capabilities};
const ordinary={id:'ad-runtime-3.21.2',version:'3.21.2',channel:'stable',codeSha256:'b'.repeat(64),capabilities:['config-preview','gpt-only','bid-cache']};
const pin={runtimeId:preview.id,runtimeVersion:preview.version,runtimeSha256:preview.codeSha256,capabilities:preview.capabilities};
const config=enabled=>({enablePrebid:false,runtimeControls:{publisherCompatibility:{schemaVersion:1,enabled}}});
const snapshot=enabled=>({config:{config_json:JSON.stringify(config(enabled))},bidders:[]});

test('adding a first-listed compatibility preview preserves the stable recommendation and registry input',()=>{
  const history=[preview,...runtimeReleaseHistory],before=JSON.stringify(history);
  assert.deepEqual(recommendedRuntimeRelease(history),recommendedRuntimeRelease(runtimeReleaseHistory));
  assert.equal(recommendedRuntimeRelease([preview,historical,ordinary]),ordinary);
  assert.equal(recommendedRuntimeRelease([preview]),undefined);
  assert.equal(JSON.stringify(history),before);
});
test('the preview is explicitly selectable and named, with a GAM-only explanation',()=>{
  const choices=publicRuntimeChoices([ordinary,historical,earlier,emptyWidth,preview]);assert.deepEqual(choices.map(choice=>choice.version),['3.37.3','3.37.2','3.37.1','3.37.0','3.21.2']);
  assert.equal(choices[0],preview);assert.match(runtimeIntegrationSuffix(pin),/Publisher integration.*GAM only/);
  assert.match(runtimeIntegrationSuffix(pin,true),/Publisher integration/);assert.match(htmlDeliveryNote(pin,false),/existing HTML containers/);
  assert.match(htmlDeliveryNote(pin,true),/Switch to GAM \/ AdX only/);
  assert.equal(isHtmlWithoutCountryVersion('3.37.3'),true,'Unit rules must not present country lookup as available');
  assert.equal(runtimeIntegrationSuffix({...pin,runtimeId:'unrelated'}),'');
});
test('generic version guidance does not present a specialist preview without an explicit compatibility need',()=>{
  for(const capabilities of[[],['config-preview'],['gpt-only']])assert.deepEqual(scriptVersionsWith(capabilities,[preview,historical,ordinary],[]),[ordinary]);
  assert.equal(scriptVersionText(['publisher-compatibility'],[preview,historical,ordinary],[]),'3.37.3 (Preview)');
  assert.deepEqual(scriptVersionsWith(['publisher-compatibility','bid-cache'],[preview,historical,ordinary],[]),[]);
});
test('active compatibility is a saved capability; dormant settings preserve the ordinary needs contract',()=>{
  assert.deepEqual(savedScriptNeeds(snapshot(false)),{accounts:[],rules:false,cache:false,timeout:false});
  assert.deepEqual(neededCapabilities(savedScriptNeeds(snapshot(true))),['publisher-compatibility']);
  const dual=runtimeReleaseHistory.find(row=>row.id==='ad-runtime-3.41.2');
  assert(dual.capabilities.includes('publisher-compatibility')&&dual.capabilities.includes('bidder-rules'));
  // 3.41.0-3.41.4 now carry Limited notices and the corrected 3.41.4-preview.2 is not a numeric general choice,
  // so no version is named; the noticed dual-mode releases still apply both options and stay selectable.
  assert.deepEqual(savedScriptVersionLabels('bidder-rules',snapshot(true)),[],'no Limited dual-mode release is named for the explicitly requested integration');
  assert.equal(savedNoticedScriptApplies('bidder-rules',snapshot(true)),true,'the panels say that no corrected version is offered instead of that none applies');
});
test('older selected scripts receive the explicit 3.37.3 recovery choice without changing settings',()=>{
  const active=snapshot(true),before=structuredClone(active);
  assert.throws(()=>requireSavedOptionsRuntime(active,ordinary),/Publisher integration requires script 3\.37\.3 in GAM \/ AdX only mode/);
  assert.throws(()=>requireBidderRulesScript(config(true),ordinary),/Select it explicitly/);
  assert.equal(scriptGuidance(savedScriptNeeds(active),preview),null);
  assert.equal(scriptGuidance(savedScriptNeeds(active),historical),null,'the earlier explicit compatibility pin remains supported');
  assert.equal(scriptGuidance(savedScriptNeeds(active),earlier),null,'the 3.37.1 pin also remains supported');
  assert.equal(scriptGuidance(savedScriptNeeds(active),emptyWidth),null,'the 3.37.2 pin also remains supported');
  const beforePin=structuredClone(historicalPin);
  assert.match(runtimeIntegrationSuffix(historicalPin),/Publisher integration.*GAM only/);
  assert.deepEqual(historicalPin,beforePin,'displaying the corrected release must not upgrade a saved pin');
  assert.doesNotThrow(()=>requireSavedOptionsRuntime(snapshot(false),ordinary));
  assert.deepEqual(active,before);
});
test('bid-cache wording cannot send an active compatibility site to an incompatible older cache script',()=>{
  const history=[preview,historical,ordinary],active=config(true),dormant=config(false);
  assert.deepEqual(bidCacheScriptVersions(active,[],history,[]),[]);
  assert.match(bidCacheGeneratorMessage(active,[],history,[]),/No available script version applies bid caching and publisher integration together/);
  assert.deepEqual(bidCacheScriptVersions(dormant,[],history,[]),['3.21.2']);
});
