import { WorkspaceError } from './boundary.mjs';

export const QA_ORIGIN = 'https://prebid-professor-test.mbaucal.workers.dev';
export const QA_REPOSITORY = 'Mbaucal/prebid-professor';
export const QA_BRANCH = 'feature/isolated-runtime-workspace-v1';
export const QA_WORKFLOW = 'test-workspace.yml';
export const QA_SOURCE = '777ffc882dfc5c96c376a650ab804105879193a6f42a4d400537beda90f35bb5';
export const QA_RUNTIME = 'ad-runtime-3.41.3';
// Every admitted profile is reviewed and pinned explicitly. A newly inserted
// registry entry alone never authorizes executing another uploaded program.
export const QA_PROFILES = Object.freeze({
  'ad-runtime-3.41.3':Object.freeze({version:'3.41.3',sha256:QA_SOURCE,purpose:'control'}),
  'ad-runtime-3.41.4':Object.freeze({version:'3.41.4',sha256:'443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8',purpose:'candidate'}),
});
export const MAX_ZIP = 13 * 1024 * 1024;
export const MAX_MEMBER = 8 * 1024 * 1024;
export const MAX_EXPANDED = 12 * 1024 * 1024;
export const MAX_PROOF = 32 * 1024 * 1024;
export const QA_TTL = 72 * 60 * 60 * 1000;
export const MAX_INPUTS = 48;
export const MAX_REQUESTS = 24;
export const ENGINES = ['chromium','firefox','webkit'];
export const ROLES = ['on','off','onRoundtrip'];
export const HASH = /^[a-f0-9]{64}$/;
export const COMMIT = /^[a-f0-9]{40}$/;
export const RUN = /^[1-9][0-9]{0,19}$/;
export const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const check = (condition,message,status=422) => {if(!condition)throw new WorkspaceError(status,message);};
export const exact = (object,keys) => object && typeof object==='object' && !Array.isArray(object)
  && JSON.stringify(Object.keys(object).sort())===JSON.stringify([...keys].sort());
export const same = (left,right) => JSON.stringify(left)===JSON.stringify(right);
export function profile(pin) {
  const allowed=typeof pin?.runtimeId==='string'&&Object.hasOwn(QA_PROFILES,pin.runtimeId)?QA_PROFILES[pin.runtimeId]:null;
  check(allowed && pin.runtimeVersion===allowed.version && pin.runtimeSha256===allowed.sha256,
    'Choose an original ZIP from a reviewed TEST profile.');
  return allowed;
}
export function active(row,time=Date.now()) {return Number.isSafeInteger(row?.expiresAt) && row.expiresAt>time;}
export function revision(value) {check(Number.isSafeInteger(value)&&value>=0,'Reload compatibility checks before continuing.',409);return value;}
export function inputIds(value) {
  check(value&&typeof value==='object'&&!Array.isArray(value),'Choose original ZIPs for the requested mode.');
  const keys=Object.hasOwn(value,'on')?(Object.hasOwn(value,'onRoundtrip')?ROLES:['on','off']):['off'];
  check(exact(value,keys)
    && Object.values(value).every(id=>typeof id==='string'&&UUID.test(id))
    && new Set(Object.values(value)).size===Object.values(value).length,'Choose original ZIPs for the requested mode.');
  return value;
}
export function requestedCohort(value){inputIds(value);return Object.hasOwn(value,'on')?'dual-mode':'adx-only';}
export function claim(body) {
  check(exact(body,['runId','commit','manifestSha256']) && RUN.test(body.runId)
    && COMMIT.test(body.commit) && HASH.test(body.manifestSha256),'Invalid compatibility workflow identity.');
  return body;
}
export function result(body,engine) {
  check(ENGINES.includes(engine) && exact(body,['runId','commit','status','proof','receipt'])
    && RUN.test(body.runId) && COMMIT.test(body.commit) && ['pass','fail'].includes(body.status)
    && exact(body.proof,['sha256','byteSize']) && HASH.test(body.proof.sha256)
    && Number.isSafeInteger(body.proof.byteSize) && body.proof.byteSize>0 && body.proof.byteSize<=MAX_PROOF,
    'Invalid private compatibility result.');
  const keys=['engine','manifestSha256','runtimeSha256','requestedCohort','commandsPlanned','commandsAttempted','commandsPassed','casesTotal','casesPassed'];
  const receipt=body.receipt;
  check(exact(receipt,keys) && receipt.engine===engine && HASH.test(receipt.manifestSha256)
    && Object.values(QA_PROFILES).some(item=>item.sha256===receipt.runtimeSha256)
    && ['adx-only','dual-mode'].includes(receipt.requestedCohort)
    && keys.slice(4).every(key=>Number.isSafeInteger(receipt[key])&&receipt[key]>=0&&receipt[key]<=100000)
    && receipt.commandsPlanned>0 && receipt.commandsAttempted<=receipt.commandsPlanned
    && receipt.commandsPassed<=receipt.commandsAttempted && receipt.casesPassed<=receipt.casesTotal,
    'Compatibility evidence must contain only the approved counters and hashes.');
  check(body.status!=='pass'||(receipt.commandsAttempted===receipt.commandsPlanned
    && receipt.commandsPassed===receipt.commandsPlanned && receipt.casesTotal>0 && receipt.casesPassed===receipt.casesTotal),
    'Incomplete execution cannot be recorded as passed.');
  return {runId:body.runId,commit:body.commit,status:body.status,
    proof:{sha256:body.proof.sha256,byteSize:body.proof.byteSize},
    receipt:Object.fromEntries(keys.map(key=>[key,receipt[key]]))};
}
