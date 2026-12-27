import {compilationInput3411} from './snapshot.mjs';
import {prebidRequirements} from './prebid-requirements.mjs';
import {parsePrebidHeader, sha256} from '../runtime/prebid-artifact-check-v2.mjs';
import {requireConsistentTidVersion} from '../runtime-330/compatibility.mjs';
import {inspectViewabilityBuild} from '../../shared/bid-viewability/build-proof.mjs';
import {parse} from 'acorn';
import {createSdkLease3411} from './browser-sdk-lease.mjs';
import {runtimeBody3411,literal3411,walk3411} from './publisher.mjs';

const tokens = new WeakMap();
const moduleName = /^[A-Za-z0-9][A-Za-z0-9_]{0,119}$/;
const versionName = /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?$/;
const hashName = /^[a-f0-9]{64}$/;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function check(value, message) { if (!value) throw Error(message); }
function modules(value) {
  check(Array.isArray(value) && value.length <= 1000 && value.every(name => typeof name === 'string' && moduleName.test(name)) && new Set(value).size === value.length,
    'Bootstrap requires exact valid Prebid module declarations.');
  return value.slice();
}
function identity(input) {
  compilationInput3411(input);
  check(record(input) && record(input.core) && input.core.generatorProfileId === 'ad-runtime-3.41.1' &&
    typeof input.core.siteId === 'string' && /^[a-z0-9][a-z0-9-]{0,97}$/.test(input.core.siteId) &&
    record(input.options) && input.options.enablePrebid === true, 'A validated Prebid-enabled 3.41.1 input is required.');
  const serialized = JSON.stringify(input);
  check(typeof serialized === 'string', 'Bootstrap input cannot be bound.');
  return serialized;
}

/** Mint after the normal artifact checks; the token cannot be supplied as JSON. */
export async function mintVerifiedBootstrap3411(input, prebid, requirements) {
  const original = identity(input), normalized = structuredClone(input);
  check(record(prebid) && prebid.bytes instanceof ArrayBuffer && prebid.bytes.byteLength > 0 && prebid.bytes.byteLength <= 8 * 1024 * 1024,
    'A checked Prebid artifact of up to 8 MB is required for bootstrap.');
  // Copy every caller-owned value before the first asynchronous digest.
  const bytes = prebid.bytes.slice(0), report = structuredClone(prebid.report), needed = structuredClone(requirements);
  check(record(report) && report.status === 'checked' && report.required === true && report.siteId === normalized.core.siteId &&
    Array.isArray(report.issues) && report.issues.length === 0 && Array.isArray(report.missingModules) && report.missingModules.length === 0,
    'Bootstrap requires a checked artifact for this exact site.');
  check(record(needed) && needed.required === true && Array.isArray(needed.issues) && needed.issues.length === 0,
    'Resolve Prebid requirements before creating bootstrap metadata.');
  const requiredModules = modules(needed.modules), reported = modules(report.requiredModules), declared = modules(report.declaredModules);
  check(JSON.stringify(reported) === JSON.stringify(requiredModules) && requiredModules.every(name => declared.includes(name)) &&
    ['consentManagementTcf', 'tcfControl'].every(name => requiredModules.includes(name)),
    'Bootstrap module requirements differ from the checked artifact.');
  const actualRequirements=prebidRequirements(input,undefined,report.build?.version);
  check(actualRequirements.required===true && actualRequirements.issues.length===0 && JSON.stringify(actualRequirements.modules)===JSON.stringify(requiredModules),
    'Bootstrap requirements do not match the validated 3.41.1 configuration.');
  const build = report.build;
  check(record(build) && typeof build.id === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(build.id) &&
    typeof build.version === 'string' && versionName.test(build.version) && typeof build.sha256 === 'string' && hashName.test(build.sha256) &&
    Number.isSafeInteger(build.byteSize) && build.byteSize === bytes.byteLength,
    'The checked bootstrap build metadata is incomplete.');
  let header;
  try {
    const source = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    check(!source.trimStart().startsWith('<'), 'An HTML document cannot be used as the bootstrap SDK.');
    header = parsePrebidHeader(source.slice(0, 500000));
  } catch (_) { throw Error('The bootstrap SDK needs its original valid Prebid header.'); }
  check(header.version === build.version && JSON.stringify(header.modules) === JSON.stringify(declared),
    'Bootstrap bytes disagree with the checked version or modules.');
  requireConsistentTidVersion(build.version);
  if (normalized.outstream?.disabledRefreshCodes?.length) check(build.version === '11.34.0', 'This Outstream pilot requires the verified Prebid 11.34.0 build.');
  if (normalized.dynamicFloors?.enabled) check(['11.11.0', '11.34.0'].includes(build.version) &&
    ['priceFloors', 'currency'].every(name => requiredModules.includes(name)), 'Dynamic floors require the compatible checked native build and modules.');
  const actualHash = await sha256(bytes);
  check(actualHash === build.sha256, 'Prebid artifact changed after verification.');
  if (normalized.bidViewability?.enabled) {
    const result = await inspectViewabilityBuild(new Uint8Array(bytes), {version: build.version, sha256: actualHash, modules: declared});
    check(result.supported, result.reason || 'Select an approved native bid viewability build.');
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-384', bytes));
  const integrity = 'sha384-' + btoa(String.fromCharCode(...digest));
  check(identity(input) === original, 'Bootstrap input changed during artifact verification.');
  const descriptor = Object.freeze({schemaVersion: 1, protocol: 'ad-sdk-bootstrap-1', namespace: 'pbjs', asset: 'prebid.js',
    version: build.version, sha256: actualHash, byteSize: bytes.byteLength, integrity, requiredModules: Object.freeze(requiredModules)});
  const token = Object.freeze(Object.create(null));
  tokens.set(token, {input, original, descriptor});
  return token;
}

/** Only the exact input object and its untouched configuration can use a token. */
export function verifiedBootstrapMetadata3411(input, token) {
  const stored = record(token) && tokens.get(token);
  check(stored && stored.input === input && identity(input) === stored.original,
    'Use the opaque checked SDK token minted for this exact 3.41.1 input.');
  return stored.descriptor;
}

/** Capture the actual script URL/nonce before an asynchronous consent wait. */
export function installNativeBootstrap3411(source,input,token){
  if(input.options.enablePrebid!==true)return source;
  const descriptor=verifiedBootstrapMetadata3411(input,token),body=runtimeBody3411(source);
  const marker=body.find(node=>node.test?.argument?.callee?.name==='initializeAdRuntimeMetadata');
  if(!marker)throw Error('HTML3411 bootstrap metadata boundary changed.');
  const setup=`
${createSdkLease3411.toString()}
var _adSdk3411=(function(){
 var descriptor=${literal3411(descriptor)},script=document.currentScript,owner={},settings={owner:owner,baseUrl:script&&script.src||'',nonce:script&&script.nonce||''};
 var installed=Object.getOwnPropertyDescriptor(window,'__AD_AB_SDK_3411');
 if(installed){
  try{
   if(installed.writable||installed.configurable||!Object.prototype.hasOwnProperty.call(installed,'value'))throw Error('foreign-ab-context');
   var context=installed.value,names=['schemaVersion','runtimeId','descriptor','owner','rootLease','baseUrl','nonce'];
   if(!context||!Object.isFrozen(context)||Object.keys(context).sort().join(',')!==names.slice().sort().join(','))throw Error('foreign-ab-context');
   names.forEach(function(name){var field=Object.getOwnPropertyDescriptor(context,name);if(!field||!Object.prototype.hasOwnProperty.call(field,'value'))throw Error('foreign-ab-context');});
   if(context.schemaVersion!==1||context.runtimeId!=='ad-runtime-3.41.1'||JSON.stringify(context.descriptor)!==JSON.stringify(descriptor))throw Error('foreign-ab-context');
   settings={owner:context.owner,rootLease:context.rootLease,baseUrl:context.baseUrl,nonce:context.nonce};
  }catch(_){settings={owner:null,baseUrl:''};}
 }
 return createSdkLease3411(window,descriptor,settings);
})();
`;
  const result=source.slice(0,marker.end)+setup+source.slice(marker.end);parse(result,{ecmaVersion:2015});return result;
}

/** Formatting must not change the exact shared-root lease ownership contract. */
export function restoreSdkLeaseSource3411(source){
  const nodes=[];walk3411(parse(source,{ecmaVersion:2015}),node=>{if(node.type==='FunctionDeclaration'&&node.id.name==='createSdkLease3411')nodes.push(node);});
  if(nodes.length!==1)throw Error('HTML3411 needs exactly one canonical SDK lease factory.');
  const node=nodes[0],result=source.slice(0,node.start)+createSdkLease3411.toString()+source.slice(node.end);
  parse(result,{ecmaVersion:2015});return result;
}
