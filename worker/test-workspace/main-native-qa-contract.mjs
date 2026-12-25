import { check, exact, same, HASH, COMMIT, RUN, UUID, MAX_PROOF } from './native-qa-contract.mjs';
export { check, exact, same, active, revision, HASH, COMMIT, RUN, UUID, MAX_ZIP, MAX_MEMBER,
  MAX_EXPANDED, MAX_PROOF, MAX_INPUTS, MAX_REQUESTS, QA_TTL, ENGINES, ROLES } from './native-qa-contract.mjs';

// This is a separate execution authority. The historical TEST authority and its
// token-dependent dispatch protocol are intentionally unchanged.
export const MAIN_ORIGIN='https://prebid-professor-test.mbaucal.workers.dev';
export const MAIN_REPOSITORY='Mbaucal/prebid-professor';
export const MAIN_BRANCH='codex/mba518-3414-integration';
export const MAIN_WORKFLOW='test-workspace.yml';
export const MAIN_WORKFLOW_PATH='.github/workflows/'+MAIN_WORKFLOW;
export const MAIN_ATTEMPT=/^[1-9][0-9]{0,5}$/;
// A registry entry is insufficient: every executable cohort needs an explicit
// reviewed source, private SDK and unchanged original byte triplet here.
export const MAIN_CONTROL_CASES=Object.freeze(['baseline','zero-recovery','replacement','duplicates','cmp-recovery','native-tab','sticky-close','novosti-template',
  'gpt-ready-late-cmp','gpt-ready-stub-handoff','gpt-ready-stub-blocked','foreign-sdk-late-cmp','novosti-branding-1899','tcf-reject','outside-scope']);
export const MAIN_CANDIDATE_CASES=Object.freeze([...MAIN_CONTROL_CASES,'novosti-long-article-late-1899','novosti-long-article-late-480']);
export const MAIN_PROFILES=Object.freeze({
  control3414:Object.freeze({nativeCases:60,nativeCaseIds:MAIN_CONTROL_CASES,runtimeId:'ad-runtime-3.41.4',version:'3.41.4',
    sha256:'443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8',
    sdkSha256:'c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098',
    sdkByteSize:430649,sdkVersion:'11.11.0',
    sdkIntegrity:'sha384-CfLg4INhq7f0bN5m12CkIOTLr9oUCY/BaYIWs5CdN3iGTc/qDrAoFc28GFoaMWvB',
    originals:Object.freeze({
      on:Object.freeze({sha256:'6435c67a7e2314eedcd37f28bf38d5cbf8f0d9949bf36b6fc0bd2c6245c38b2b',byteSize:1525416}),
      off:Object.freeze({sha256:'828f92a0766ea73bf10f2b04ab7f88fce5b8919975c7c845339b8b11318ab97e',byteSize:644954}),
      onRoundtrip:Object.freeze({sha256:'e800b1097002a2443f16017a5045530a7155b26fae802d0d802bd18ed6656a7a',byteSize:1525416}),
    })}),
});
export function mainProfile(name){
  const allowed=typeof name==='string'&&Object.hasOwn(MAIN_PROFILES,name)?MAIN_PROFILES[name]:null;
  check(allowed,'Choose an explicitly reviewed MAIN original cohort.');
  const cases=allowed.generation===true?MAIN_CANDIDATE_CASES:MAIN_CONTROL_CASES;
  check(same(allowed.nativeCaseIds,cases)&&allowed.nativeCases===cases.length*4,'The MAIN native case profile needs review.');return allowed;
}
export function mainInputIds(value){
  check(exact(value,['on','off','onRoundtrip'])&&Object.values(value).every(id=>typeof id==='string'&&UUID.test(id))
    &&new Set(Object.values(value)).size===3,'Choose the exact ON, OFF and reopened ON originals.');return value;
}
export function admitMainInput(row,role,profileName){
  const allowed=mainProfile(profileName),pin=allowed.originals?.[role];
  if(allowed.generation===true)check(UUID.test(row.generatedSetId)&&row.generatedRole===role&&row.profile===profileName
    &&HASH.test(allowed.snapshotRevision)&&row.snapshotRevision===allowed.snapshotRevision&&HASH.test(row.zipSha256)&&Number.isSafeInteger(row.zipByteSize)&&row.zipByteSize>0,
    'Candidate originals must come from this service generation set.');
  else check(pin&&row.zipSha256===pin.sha256&&row.zipByteSize===pin.byteSize,'Original ZIP differs from this reviewed MAIN cohort.');
  check(row.runtime?.runtimeId===allowed.runtimeId&&row.runtime.runtimeVersion===allowed.version
    &&row.runtime.runtimeSha256===allowed.sha256&&row.generation?.runtimeSha256===allowed.sha256,
    'Original ZIP and reviewed MAIN runtime source differ.');
  check(row.mode?.requestedPrebid===(role!=='off')&&row.mode.effectivePrebid===(role!=='off'),'Original ON/OFF roles differ.');
  if(role==='off')check(row.prebidBuild===null&&row.nativeBootstrap===null,'The OFF original must not request an SDK.');
  else check(row.prebidBuild?.sha256===allowed.sdkSha256&&row.prebidBuild.byteSize===allowed.sdkByteSize
    &&row.prebidBuild.version===allowed.sdkVersion&&row.nativeBootstrap?.sha256===allowed.sdkSha256
    &&row.nativeBootstrap.byteSize===allowed.sdkByteSize&&row.nativeBootstrap.integrity===allowed.sdkIntegrity,
    'The original private SDK or SRI differs from the reviewed MAIN cohort.');
  return row;
}
export function mainClaim(body){
  check(exact(body,['runId','runAttempt','commit','manifestSha256'])&&typeof body.runId==='string'&&typeof body.runAttempt==='string'&&RUN.test(body.runId)&&MAIN_ATTEMPT.test(body.runAttempt)
    &&COMMIT.test(body.commit)&&HASH.test(body.manifestSha256),'Invalid MAIN workflow identity.');return body;
}
export function mainResult(body,engine){
  check(['chromium','firefox','webkit'].includes(engine)&&exact(body,['runId','runAttempt','commit','status','proof','receipt'])
    &&typeof body.runId==='string'&&typeof body.runAttempt==='string'&&RUN.test(body.runId)&&MAIN_ATTEMPT.test(body.runAttempt)&&COMMIT.test(body.commit)&&['pass','fail'].includes(body.status)
    &&exact(body.proof,['sha256','byteSize'])&&HASH.test(body.proof.sha256)&&Number.isSafeInteger(body.proof.byteSize)
    &&body.proof.byteSize>0&&body.proof.byteSize<=MAX_PROOF,'Invalid private MAIN result.');
  const keys=['engine','manifestSha256','runtimeSha256','requestedCohort','commandsPlanned','commandsAttempted','commandsPassed','casesTotal','casesPassed','profile','runId','runAttempt'];
  const r=body.receipt,allowed=mainProfile(r?.profile);
  check(exact(r,keys)&&r.engine===engine&&HASH.test(r.manifestSha256)&&r.runtimeSha256===allowed.sha256
    &&r.requestedCohort==='dual-mode'&&r.runId===body.runId&&r.runAttempt===body.runAttempt
    &&keys.slice(4,9).every(k=>Number.isSafeInteger(r[k])&&r[k]>=0&&r[k]<=100000)
    &&r.commandsPlanned===2&&r.commandsAttempted<=r.commandsPlanned&&r.commandsPassed<=r.commandsAttempted
    &&r.casesPassed<=r.casesTotal,'MAIN evidence must contain only the approved counters, identity and hashes.');
  check(body.status!=='pass'||(r.commandsAttempted===r.commandsPlanned&&r.commandsPassed===r.commandsPlanned
    &&r.casesTotal===allowed.nativeCases&&r.casesPassed===r.casesTotal),'Incomplete MAIN execution cannot be recorded as passed.');
  return {runId:body.runId,runAttempt:body.runAttempt,commit:body.commit,status:body.status,
    proof:{sha256:body.proof.sha256,byteSize:body.proof.byteSize},receipt:Object.fromEntries(keys.map(k=>[k,r[k]]))};
}

export function normalizedMainConfig(config){
  const value=JSON.parse(JSON.stringify(config));delete value.runtime;
  if(value.core){delete value.core.generatorProfileId;delete value.core.buildVersion;}
  if(value.options)delete value.options.buildTimestamp;
  return value;
}

// Both inputs are code-owned: a trusted audit row and the explicit profile.
// The base saved revision and actual compiler snapshot are different evidence.
export function mainGenerationInputs(inputs,allowed){
  if(!Array.isArray(inputs)||!allowed)return null;
  const kinds=allowed.generation===true?['configuration-snapshot','runtime-source','compiler-snapshot']:['configuration-snapshot','runtime-source'];
  if(inputs.length!==kinds.length||!inputs.every(input=>exact(input,['kind','sha256'])&&kinds.includes(input.kind)&&HASH.test(input.sha256))
    ||new Set(inputs.map(input=>input.kind)).size!==kinds.length)return null;
  const values=Object.fromEntries(inputs.map(input=>[input.kind,input.sha256]));
  if(values['runtime-source']!==allowed.sha256)return null;
  if(allowed.generation===true&&(values['configuration-snapshot']!==allowed.snapshotRevision||!HASH.test(allowed.snapshotRevision)))return null;
  return {configRevision:values['configuration-snapshot'],runtimeSha256:values['runtime-source'],
    ...(allowed.generation===true?{compilerSnapshotSha256:values['compiler-snapshot']}:{})};
}

export function assertMainCompilerSnapshot(manifest,generation,allowed){
  check(allowed.generation===true?HASH.test(generation.compilerSnapshotSha256)
    &&generation.compilerSnapshotSha256===manifest.configHash&&generation.configRevision===allowed.snapshotRevision:
    !Object.hasOwn(generation,'compilerSnapshotSha256'),'Original ZIP and effective compiler snapshot differ.');
}
