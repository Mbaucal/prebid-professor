import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeCatalog, previewInput, buildArtifactCandidate,prebidRequirementsForRuntime} from '../../worker/test-workspace/runtime-catalog.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {prebidRequirements, inspectPrebidArtifact, sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {positionFixture} from '../support/position-runtime-fixture.mjs';
import {mapping} from '../support/conditional-maps-fixture.mjs';
import {configure, TS} from './artifact-fixture.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {GROUP_RULE_FORMAT_SCRIPTS, groupRuleFormatText} from '../../src/site-workspace/group-rule-scripts.ts';

/* Unit rules help text (src/components/UnitRulesPanel.tsx) names the scripts where Default, ATF and BTF
 * conditions skip TakeOver and Outstream instead of rejecting the package. The compilers decide this per
 * version, with no capability, so the list is static and checked here against generated packages, for
 * both formats. Every numeric release from 3.21.0 on must be classified: a new release fails this test
 * until it is added to GROUP_RULE_FORMAT_SCRIPTS or to REJECTS below. */
const REJECTS = ['3.21.0', '3.22.0', '3.30.4', '3.34.0', '3.34.1', '3.37.0', '3.37.1', '3.37.2', '3.37.3', '3.37.4', '3.38.0', '3.39.0', '3.40.0', '3.40.1'];
const numbers = version => version.split('.').map(Number);
const from3210 = version => { const [major, minor] = numbers(version); return major > 3 || (major === 3 && minor >= 21); };
const releases = runtimeReleaseHistory.filter(release => (/^\d+\.\d+\.\d+$/.test(release.version)||release.version==='3.41.4-preview.2'||release.version==='3.41.4-preview.3'||release.version==='3.41.4-preview.4') && from3210(release.version));

async function prebid(snapshot, descriptor) {
  const input = previewInput(snapshot, descriptor, TS), requirements = ['ad-runtime-3.41.0','ad-runtime-3.41.1','ad-runtime-3.41.2','ad-runtime-3.41.3','ad-runtime-3.41.4','ad-runtime-3.41.4-preview.2','ad-runtime-3.41.4-preview.3','ad-runtime-3.41.4-preview.4'].includes(descriptor.id) ?prebidRequirementsForRuntime(input,JSON.parse(snapshot.config.config_json),'11.34.0'):prebidRequirements(input, JSON.parse(snapshot.config.config_json));
  if (!requirements.required) return null;
  const bytes = new TextEncoder().encode(`/* prebid.js v11.34.0\nModules: ${requirements.modules.join(', ')} */\nvoid 0;`).buffer;
  const build = {id: 'b', publisher_id: snapshot.site.id, status: 'current', version: '11.34.0', file_key: `publishers/${snapshot.site.id}/prebid-builds/b/prebid.js`, modules_json: JSON.stringify(requirements.modules)};
  const object = {size: bytes.byteLength, customMetadata: {sha256: await sha256(bytes), version: '11.34.0'}, async arrayBuffer() { return bytes; }};
  return {bytes, report: await inspectPrebidArtifact({siteId: snapshot.site.id, builds: [build], requirements}, {async get() { return object; }})};
}
// The help text states both formats, so each one is generated: a TakeOver position (Overlay) and an Outstream
// position (P2), each with the reason a script that does not skip it gives.
const FORMATS = {
  TakeOver: {site: () => configure(positionFixture(true), config => { config.runtimeControls.adPositions.Overlay.frequencyMinutes = 5; }),
    code: 'Overlay', refusal: /^Overlay: key-value rules currently support in-page Banner and Sticky positions/},
  Outstream: {site: () => bidCacheSite({outstream: true}), code: 'P2', refusal: /^P2: key-value map rules currently support Banner\. Keep Outstream/},
};
/** A Default or ATF condition reaching TakeOver or Outstream is excluded (true) or refused (false). */
async function excludes(descriptor, scope, format) {
  const {site, code, refusal} = FORMATS[format], snapshot = site(), label = `${descriptor.version} ${scope} ${format}`;
  // 3.30.1 through 3.30.4 explicitly reject country rules. Exercise the same slot action with a page keyword.
  const condition = ['ad-runtime-3.30.1', 'ad-runtime-3.30.2', 'ad-runtime-3.30.3', 'ad-runtime-3.30.4', 'ad-runtime-3.37.0', 'ad-runtime-3.37.1', 'ad-runtime-3.37.2', 'ad-runtime-3.37.3', 'ad-runtime-3.37.4', 'ad-runtime-3.38.0', 'ad-runtime-3.39.0','ad-runtime-3.40.0','ad-runtime-3.40.1'].includes(descriptor.id)
    ? {key: 'category', operator: 'notEquals', value: 'News'}
    : {key: 'geo_country', operator: 'notEquals', value: 'RS'};
  snapshot.rules = [...snapshot.rules.filter(rule => rule.rule_key !== scope), {rule_key: scope, rule_json: JSON.stringify({conditionalMappings: [
    mapping({sizeMapKey: null, slotAction: 'disable', conditions: [condition]})]})}];
  try {
    const result = await buildArtifactCandidate({snapshot, pin: pinRuntime(descriptor, {allowPreview: true}), buildTimestamp: TS, prebid: await prebid(snapshot, descriptor)});
    const config = JSON.parse(new TextDecoder().decode(result.files['config.json']));
    const exclusions = config.conditionalRuleExclusions ?? config.core?.conditionalRuleExclusions;
    assert.deepEqual(exclusions, [{code, format, scopes: [scope]}], label);
    return true;
  } catch (error) {
    if (error instanceof assert.AssertionError) throw error;
    assert.match(error.message, ['ad-runtime-3.40.0','ad-runtime-3.40.1'].includes(descriptor.id)?new RegExp('^GAM / AdX '+descriptor.version.replaceAll('.','\\.')+' does not support Prebid\\.'):descriptor.id==='ad-runtime-3.39.0'?/^GAM \/ AdX layout and tags 3\.39\.0 does not support Prebid\./:['ad-runtime-3.37.4','ad-runtime-3.38.0'].includes(descriptor.id)?/^Container recovery 3\.37\.4 requires GAM \/ AdX only\./:['ad-runtime-3.37.0','ad-runtime-3.37.1','ad-runtime-3.37.2','ad-runtime-3.37.3'].includes(descriptor.id) ? new RegExp('^Publisher integration '+descriptor.version.replaceAll('.','\\.')+' requires GAM / AdX only\\.') : descriptor.id==='ad-runtime-3.30.4'
      ? /^React 3\.30\.4 supports standard GAM display slots only\./
      : ['ad-runtime-3.34.0','ad-runtime-3.34.1'].includes(descriptor.id)?new RegExp('^Managed display '+descriptor.version.replaceAll('.','\\.')+' supports GAM/AdX only\\.'):refusal, label);
    return false;
  }
}

test('the Unit rules list of scripts that skip TakeOver and Outstream for group rules matches generated packages', async () => {
  const unclassified = releases.filter(release => !GROUP_RULE_FORMAT_SCRIPTS.includes(release.version) && !REJECTS.includes(release.version)).map(release => release.version);
  assert.deepEqual(unclassified, [], 'Classify each new release for the Unit rules help text');
  for (const release of releases) {
    const descriptor = runtimeCatalog.find(entry => entry.version === release.version && entry.codeSha256 === release.codeSha256);
    assert(descriptor, release.version);
    for (const format of Object.keys(FORMATS)) for (const scope of ['__DEFAULT__', '__ATF__'])
      assert.equal(await excludes(descriptor, scope, format), GROUP_RULE_FORMAT_SCRIPTS.includes(release.version), `${release.version} ${scope} ${format}`);
  }
  assert.deepEqual([...GROUP_RULE_FORMAT_SCRIPTS], ['3.21.1', '3.21.2', '3.22.1', '3.22.2', '3.23.0', '3.24.0', '3.25.0', '3.25.1', '3.26.0', '3.27.0', '3.28.0', '3.29.0', '3.30.0', '3.30.1', '3.30.2', '3.30.3', '3.31.0', '3.32.0', '3.33.0', '3.35.0', '3.35.1', '3.35.2', '3.35.3', '3.35.4', '3.38.1', '3.38.2', '3.41.0', '3.41.1', '3.41.2', '3.41.3', '3.41.4', '3.41.4-preview.2', '3.41.4-preview.3', '3.41.4-preview.4']);
});

test('the help text names every listed script and 3.22.0 explicitly, never "and later"', () => {
  const text = groupRuleFormatText();
  assert.equal(text, 'In scripts 3.21.1, 3.21.2, 3.22.1, 3.22.2, 3.23.0, 3.24.0, 3.25.0, 3.25.1, 3.26.0, 3.27.0, 3.28.0, 3.29.0, 3.30.0, 3.30.1, 3.30.2, 3.30.3, 3.31.0, 3.32.0, 3.33.0, 3.35.0, 3.35.1, 3.35.2, 3.35.3, 3.35.4, 3.38.1, 3.38.2, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4-preview.2, 3.41.4-preview.3 and 3.41.4-preview.4, Default, ATF and BTF conditions apply only to those formats; '
    + 'TakeOver and Outstream keep their own maps and serving behavior. Scripts before 3.21.1 and script 3.22.0 can reject packages when those group rules reach TakeOver or Outstream.');
  assert.doesNotMatch(text, /or later|and later/);
});

test('3.39.0 keeps group keyword conditions for ordinary GAM Banner/Sticky and explicitly refuses TakeOver',async()=>{
  const descriptor=runtimeCatalog.find(entry=>entry.id==='ad-runtime-3.39.0'&&entry.version==='3.39.0');assert(descriptor);
  assert(!GROUP_RULE_FORMAT_SCRIPTS.includes(descriptor.version));
  for(const format of Object.keys(FORMATS))for(const scope of ['__DEFAULT__','__ATF__'])assert.equal(await excludes(descriptor,scope,format),false);
  const takeover=positionFixture(false);
  assert.throws(()=>previewInput(takeover,descriptor,TS),/^Error: Container recovery 3\.37\.4 supports Banner, Branding and Sticky\. Disable TakeOver and Outstream for this profile\./);
  const snapshot=configure(bidCacheSite(),config=>{config.enablePrebid=false;config.runtimeControls.sticky.bottomAdUnitId='P1';});snapshot.bidders=[];
  snapshot.rules.push({rule_key:'__DEFAULT__',rule_json:JSON.stringify({conditionalMappings:[mapping({sizeMapKey:null,slotAction:'disable',conditions:[{key:'category',operator:'notEquals',value:'News'}]})]})});
  const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:TS});
  const config=JSON.parse(new TextDecoder().decode(candidate.files['config.json']));
  assert.equal(candidate.manifest.runtime.runtimeVersion,'3.39.0');assert.equal(config.options.enablePrebid,false);assert.equal(config.options.sticky.bottomAdUnitId,'P1');
  assert.deepEqual(config.conditionalRuleExclusions??config.core?.conditionalRuleExclusions??[],[]);
  assert(config.core.explicitUnits.some(unit=>unit.id==='Billboard'));assert(config.core.explicitUnits.some(unit=>unit.id==='P1'));
  for(const code of ['Billboard','P1']){
    const rules=config.conditionalUnits[code].rules;assert.equal(rules.length,1);assert.equal(rules[0].slotAction,'disable');
    assert.deepEqual(rules[0].conditions.map(({key,operator,value})=>({key,operator,value})),[{key:'category',operator:'notEquals',value:'News'}]);
  }
});

test('341 OFF keeps TakeOver group exclusions and explicitly marks native-only Outstream inactive',async()=>{
  const descriptor=runtimeCatalog.find(row=>row.version==='3.41.0');
  for(const format of Object.keys(FORMATS))for(const scope of ['__DEFAULT__','__ATF__']){
    const {site,code}=FORMATS[format],snapshot=configure(site(),config=>{config.enablePrebid=false;});
    snapshot.rules=[...snapshot.rules.filter(row=>row.rule_key!==scope),{rule_key:scope,rule_json:JSON.stringify({conditionalMappings:[
      mapping({sizeMapKey:null,slotAction:'disable',conditions:[{key:'geo_country',operator:'notEquals',value:'RS'}]})]})}];
    const original=structuredClone(snapshot),result=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:TS,prebid:null});
    const config=JSON.parse(new TextDecoder().decode(result.files['config.json']));
    assert.deepEqual(snapshot,original);assert.equal(Object.keys(result.files).length,11);assert.equal(result.files['prebid.js'],undefined);
    if(format==='TakeOver')assert.deepEqual(config.conditionalRuleExclusions??config.core.conditionalRuleExclusions,[{code,format,scopes:[scope]}]);
    else{assert.deepEqual(result.manifest.mode.inactiveFormats,[code]);assert(!config.core.explicitUnits.some(unit=>unit.id===code));}
  }
});
