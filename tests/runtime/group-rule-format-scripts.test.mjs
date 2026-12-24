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
 * both formats. Every selectable numeric release from 3.21.0 on must be classified: a new release fails this test
 * until it is added to GROUP_RULE_FORMAT_SCRIPTS or to REJECTS below. */
const REJECTS = ['3.21.0', '3.22.0', '3.39.0', '3.40.0', '3.40.1'];
const numbers = version => version.split('.').map(Number);
const from3210 = version => { const [major, minor] = numbers(version); return major > 3 || (major === 3 && minor >= 21); };
const releases = runtimeReleaseHistory.filter(release => runtimeCatalog.some(runtime=>runtime.id===release.id&&runtime.version===release.version&&runtime.codeSha256===release.codeSha256) && /^\d+\.\d+\.\d+$/.test(release.version) && from3210(release.version));

async function prebid(snapshot, descriptor) {
  const input = previewInput(snapshot, descriptor, TS), requirements = ['ad-runtime-3.41.0','ad-runtime-3.41.1','ad-runtime-3.41.2','ad-runtime-3.41.3','ad-runtime-3.41.4'].includes(descriptor.id)
    ?prebidRequirementsForRuntime(input,JSON.parse(snapshot.config.config_json),'11.34.0')
    :prebidRequirements(input, JSON.parse(snapshot.config.config_json));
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
/** A Default or ATF country rule that reaches the TakeOver or Outstream position: excluded (true) or refused (false). */
async function excludes(descriptor, scope, format) {
  const {site, code, refusal} = FORMATS[format], snapshot = site(), label = `${descriptor.version} ${scope} ${format}`;
  snapshot.rules = [...snapshot.rules.filter(rule => rule.rule_key !== scope), {rule_key: scope, rule_json: JSON.stringify({conditionalMappings: [
    mapping({sizeMapKey: null, slotAction: 'disable', conditions: [{key: 'geo_country', operator: 'notEquals', value: 'RS'}]})]})}];
  try {
    const result = await buildArtifactCandidate({snapshot, pin: pinRuntime(descriptor, {allowPreview: true}), buildTimestamp: TS, prebid: await prebid(snapshot, descriptor)});
    const config = JSON.parse(new TextDecoder().decode(result.files['config.json']));
    const exclusions = config.conditionalRuleExclusions ?? config.core?.conditionalRuleExclusions;
    assert.deepEqual(exclusions, [{code, format, scopes: [scope]}], label);
    return true;
  } catch (error) {
    if (error instanceof assert.AssertionError) throw error;
    if(['ad-runtime-3.40.0','ad-runtime-3.40.1'].includes(descriptor.id))assert.equal(error.message,'GAM / AdX '+descriptor.version+' does not support Prebid.',label);
    else if(descriptor.id==='ad-runtime-3.39.0')assert.equal(error.message,'GAM / AdX layout and tags 3.39.0 does not support Prebid.',label);
    else assert.match(error.message, refusal, label);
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
  assert.deepEqual([...GROUP_RULE_FORMAT_SCRIPTS], ['3.21.1', '3.21.2', '3.22.1', '3.22.2', '3.23.0', '3.24.0', '3.41.0', '3.41.1', '3.41.2', '3.41.3', '3.41.4']);
  // The help names only scripts this line registers: MAIN also lists 3.25.0, 3.25.1 and 3.26.0, which TEST does not offer.
  assert.deepEqual(GROUP_RULE_FORMAT_SCRIPTS.filter(version => !releases.some(release => release.version === version)), [], 'Every listed script is registered');
});

test('the help text names every listed script and 3.22.0 explicitly, never "and later"', () => {
  const text = groupRuleFormatText();
  assert.equal(text, 'In scripts 3.21.1, 3.21.2, 3.22.1, 3.22.2, 3.23.0, 3.24.0, 3.41.0, 3.41.1, 3.41.2, 3.41.3 and 3.41.4, Default, ATF and BTF conditions apply only to those formats; '
    + 'TakeOver and Outstream keep their own maps and serving behavior. Scripts before 3.21.1 and script 3.22.0 can reject packages when those group rules reach TakeOver or Outstream.');
  assert.doesNotMatch(text, /or later|and later/);
});

test('the new GAM-only group-rule classification still generates its ordinary program',async()=>{
 const descriptor=runtimeCatalog.find(runtime=>runtime.version==='3.39.0'),snapshot=configure(positionFixture(false),config=>{config.runtimeControls.adPositions={};});
 snapshot.units=snapshot.units.filter(unit=>unit.code!=='Overlay');
 const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:TS,prebid:null});
 const config=JSON.parse(new TextDecoder().decode(candidate.files['config.json']));assert.equal(config.runtime.runtimeVersion,'3.39.0');assert.equal(config.options.enablePrebid,false);assert(!candidate.files['prebid.js']);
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
