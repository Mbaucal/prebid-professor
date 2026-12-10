/** Verify the exact production candidate before adding test-only instrumentation. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parsePrebidHeader} from '../worker/runtime/prebid-artifact-check-v2.mjs';
import {observer435Sha as sha,observer435Modules} from './observer435-patch.mjs';
import {observer435BuildPin,observer435SiteModules,normalizeObserver435SiteBanner} from './observer435-site-pins.mjs';

export async function observer435IntegrationCandidate(folder) {
  const candidateRoot=resolve(folder);
  const [manifestBytes,profileBytes,bytes]=await Promise.all(
    ['manifest.json','prebid-config.json','prebid.js'].map(name=>readFile(resolve(candidateRoot,name))));
  const candidate=JSON.parse(manifestBytes),profile=JSON.parse(profileBytes);
  const pin=observer435BuildPin(profile.version);
  assert.equal(candidate.schemaVersion,1,'Unknown candidate manifest.');
  assert.equal(candidate.prebidVersion,pin.version,'Candidate and module profile versions differ.');
  assert.equal(candidate.upstreamVersion,pin.version,'Candidate upstream version differs.');
  assert.equal(candidate.sourceRepository,'https://github.com/prebid/Prebid.js','Unknown upstream repository.');
  assert.equal(candidate.sourceCommit,pin.commit,'Unknown upstream source commit.');
  assert.equal(candidate.upstreamLockSha256,pin.lockSha256,'Unknown upstream lockfile.');
  assert.notEqual(candidate.isProductionCandidate,false,'A synthetic fixture cannot become a production candidate.');
  const header=parsePrebidHeader(bytes.toString('utf8').slice(0,500000));
  assert.equal(header.version,pin.version,'Prebid bytes and module profile versions differ.');
  assert.deepEqual(candidate.modules,header.modules,'Candidate manifest and actual header modules differ.');
  assert.deepEqual(profile.modules,header.modules,'Candidate module profile and actual header modules differ.');
  const selection=candidate.moduleSelection;
  assert(['explicit-module-profile','reviewed-tanjug-derived-profile'].includes(selection?.kind),'Unknown production module selection.');
  assert(!selection.inputFile||selection.inputFile==='modules-input.json','Unknown retained module input filename.');
  const inputBytes=selection.inputFile?await readFile(resolve(candidateRoot,selection.inputFile)):profileBytes;
  assert.equal(sha(inputBytes),selection.inputSha256,'Original module input differs from its recorded identity.');
  const originalProfile=JSON.parse(inputBytes);
  const selectedModules=selection.kind==='explicit-module-profile'
    ?observer435SiteModules(originalProfile,pin.version):observer435Modules(originalProfile,false);
  assert.deepEqual(selectedModules,header.modules,'Original module selection differs from the production profile.');
  assert(header.modules.includes('consentManagementTcf')&&header.modules.includes('tcfControl'),'Keep native TCF modules.');
  assert(!header.modules.includes('contextualAuditRtdProvider'),'The production candidate contains synthetic audit instrumentation.');
  assert.equal(bytes.length,candidate.byteSize,'Candidate byte length differs.');
  assert.equal(sha(bytes),candidate.buildSha256,'Candidate bytes differ from their manifest.');
  const normalized=normalizeObserver435SiteBanner(bytes,candidate.buildDate,pin.version);
  assert.equal(normalized.executableBodySha256,candidate.executableBodySha256,'Candidate executable-body identity differs.');
  assert.deepEqual(candidate.patches.map(row=>row.name).sort(),Object.keys(pin.before).sort(),'Unknown candidate source patch set.');
  for(const row of candidate.patches)assert.equal(row.beforeSha256,pin.before[row.name],'Unknown pre-patch source.');
  assert.equal(sha(await readFile(resolve(candidateRoot,'observer-lifecycle.patch'))),candidate.patchSha256,'Candidate patch file differs.');
  for(const renderer of ['display','native'])assert.equal(
    sha(await readFile(resolve(candidateRoot,`renderer-${renderer}.js`))),candidate.rendererSha256[renderer],'Candidate compiled renderer differs.');
  const extraModules=['contextualAuditRtdProvider',...(header.modules.includes('rtdModule')?[]:['rtdModule'])].sort();
  return {candidateRoot,candidate,profile,pin,manifestSha256:sha(manifestBytes),
    modules:[...header.modules,...extraModules].sort(),extraModules};
}
