import {validateAdUnitCode} from '../gam/ad-unit-code.mjs';

/** Exact HTML 3.41 inventory. This classification is not runtime-source proof. */
const BASE_FILES = Object.freeze([
  'README.txt', 'ads.js', 'ads.min.js', 'config.json', 'div-export.csv',
  'implementation.html', 'manifest.json', 'min-height.css', 'sticky.css',
  'gam-reporting.json', 'publisher-integration.csv',
].sort());
const PREBID_FILES = Object.freeze([...BASE_FILES, 'prebid.js', 'deals-plan.json'].sort());
const SHA256 = /^[a-f0-9]{64}$/;
const BUILD_ID = /^[A-Za-z0-9_-]{1,120}$/;
const VERSION = /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?$/;
const MODULE = /^[A-Za-z0-9][A-Za-z0-9_]{0,119}$/;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const exact = (value,keys) => record(value) && same(Object.keys(value).sort(),[...keys].sort());
const requireThat = (condition,message) => {if(!condition)throw Error(message);};

export function isHtml3414Preview2Runtime(runtime) {
  return runtime?.runtimeId === 'ad-runtime-3.41.4-preview.2' && runtime?.runtimeVersion === '3.41.4-preview.2';
}

/** Other profiles keep their own inventories and limits. Mode is never inferred. */
export function html3414Preview2PackageInventory(runtime, {prebidEnabled, includeManifest = true} = {}) {
  if (!isHtml3414Preview2Runtime(runtime)) return null;
  if (!exact(runtime,['schemaVersion','runtimeId','runtimeVersion','runtimeSha256','configSchemaVersion','capabilities']) ||
      runtime.schemaVersion !== 1 || runtime.configSchemaVersion !== 1 ||
      typeof runtime.runtimeSha256 !== 'string' || !SHA256.test(runtime.runtimeSha256) ||
      !Array.isArray(runtime.capabilities) ||
      !runtime.capabilities.every(value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(value)) ||
      new Set(runtime.capabilities).size !== runtime.capabilities.length ||
      !['gam-request-reporting', 'publisher-compatibility'].every(value => runtime.capabilities.includes(value))) {
    throw Error('Invalid HTML 3.41 package runtime identity.');
  }
  if (typeof prebidEnabled !== 'boolean' || typeof includeManifest !== 'boolean') {
    throw Error('HTML 3.41 package mode must be explicit.');
  }
  const files = prebidEnabled ? PREBID_FILES : BASE_FILES;
  return Object.freeze(includeManifest ? [...files] : files.filter(name => name !== 'manifest.json'));
}

/** Metadata admission only; callers must independently verify every indexed byte.
 * Source kind is supplied by the route/store, never selected by the manifest.
 */
export function assertHtml3414Preview2PackageMetadata({runtime,manifest,config,prebidBuild,sourceKind,inventory}) {
  if(!isHtml3414Preview2Runtime(runtime))return null;
  requireThat(['candidate','release'].includes(sourceKind),'Explicit HTML 3.41 source kind is required.');
  requireThat(record(manifest)&&record(config)&&same(manifest.runtime,runtime)&&same(config.runtime,runtime),
    'HTML 3.41 configuration/runtime identity differs.');
  requireThat(manifest.schemaVersion===1&&config.schemaVersion===1&&typeof manifest.siteId==='string'&&
    manifest.siteId.length>0&&manifest.siteId===config.siteId,'HTML 3.41 configuration/site identity differs.');
  const mode=manifest.mode;
  requireThat(exact(mode,['schemaVersion','requestedPrebid','effectivePrebid','projection','inactiveFormats'])&&
    mode.schemaVersion===1&&typeof mode.requestedPrebid==='boolean'&&typeof mode.effectivePrebid==='boolean'&&
    mode.requestedPrebid===mode.effectivePrebid&&mode.effectivePrebid===config.options?.enablePrebid&&
    (mode.effectivePrebid?mode.projection==='native':['gam-only','extended-gam'].includes(mode.projection))&&
    Array.isArray(mode.inactiveFormats)&&new Set(mode.inactiveFormats).size===mode.inactiveFormats.length&&
    mode.inactiveFormats.every(code=>validateAdUnitCode(code).length===0),'HTML 3.41 package mode differs.');
  const expected=html3414Preview2PackageInventory(runtime,{prebidEnabled:mode.effectivePrebid});
  requireThat(Array.isArray(inventory)&&same(inventory.map(entry=>entry.name).sort(),expected),
    'HTML 3.41 package file set differs.');
  requireThat(record(manifest.files)&&same(Object.keys(manifest.files).sort(),expected.filter(name=>name!=='manifest.json')),
    'HTML 3.41 manifest inventory differs.');
  let packageByteSize=0;
  for(const entry of inventory){
    requireThat(record(entry)&&Number.isSafeInteger(entry.byteSize)&&entry.byteSize>0&&entry.byteSize<=8*1024*1024&&SHA256.test(entry.sha256),
      'HTML 3.41 file metadata differs.');
    packageByteSize+=entry.byteSize;
    if(entry.name!=='manifest.json')requireThat(manifest.files[entry.name]?.sha256===entry.sha256&&
      manifest.files[entry.name]?.byteSize===entry.byteSize,'HTML 3.41 manifest checksum differs.');
  }
  requireThat(packageByteSize<=12*1024*1024,'HTML 3.41 package exceeds 12 MB.');
  requireThat(same(manifest.prebidBuild,config.prebidBuild)&&same(manifest.prebidBuild,prebidBuild),
    'HTML 3.41 Prebid pin differs.');
  requireThat(record(config.publisherCompatibility)&&record(config.publisherBindings),
    'HTML 3.41 publisher integration is missing.');
  if(mode.effectivePrebid){
    const pin=manifest.prebidBuild,bootstrap=manifest.nativeBootstrap;
    const sdk=inventory.find(entry=>entry.name==='prebid.js');
    requireThat(exact(pin,['id','version','sha256','byteSize','modules'])&&typeof pin.id==='string'&&BUILD_ID.test(pin.id)&&
      typeof pin.version==='string'&&VERSION.test(pin.version)&&pin.sha256===sdk.sha256&&
      Number.isSafeInteger(pin.byteSize)&&pin.byteSize>0&&pin.byteSize<=8*1024*1024&&pin.byteSize===sdk.byteSize&&
      Array.isArray(pin.modules)&&pin.modules.length<=1000&&
      pin.modules.every(module=>typeof module==='string'&&MODULE.test(module))&&new Set(pin.modules).size===pin.modules.length,
      'HTML 3.41 Prebid bytes differ from the saved pin.');
    requireThat(exact(bootstrap,['schemaVersion','protocol','namespace','asset','version','sha256','byteSize','integrity','requiredModules'])&&
      bootstrap.schemaVersion===1&&bootstrap.protocol==='ad-sdk-bootstrap-1'&&bootstrap.asset==='prebid.js'&&
      typeof bootstrap.namespace==='string'&&/^[A-Za-z_$][A-Za-z0-9_$]{0,95}$/.test(bootstrap.namespace)&&
      !['__proto__','prototype','constructor'].includes(bootstrap.namespace)&&
      bootstrap.version===pin.version&&bootstrap.sha256===pin.sha256&&bootstrap.byteSize===pin.byteSize&&
      typeof bootstrap.integrity==='string'&&/^sha384-[A-Za-z0-9+/]{64}$/.test(bootstrap.integrity)&&
      Array.isArray(bootstrap.requiredModules)&&bootstrap.requiredModules.length<=1000&&new Set(bootstrap.requiredModules).size===bootstrap.requiredModules.length&&
      bootstrap.requiredModules.every(module=>typeof module==='string'&&MODULE.test(module)&&pin.modules.includes(module))&&
      same(config.nativeBootstrap,bootstrap),'HTML 3.41 native bootstrap identity differs.');
  }else requireThat(manifest.prebidBuild===null&&manifest.nativeBootstrap===null&&config.nativeBootstrap===null,
    'HTML 3.41 GAM-only package must not retain a native artifact.');
  const effectiveConfigSha256=manifest.files['config.json'].sha256;
  let requestedSnapshotSha256;
  if(sourceKind==='candidate'){
    requireThat(manifest.kind==='builtin-runtime-candidate'&&manifest.completeRelease===false&&SHA256.test(manifest.configHash),
      'HTML 3.41 candidate lineage differs.');
    requestedSnapshotSha256=manifest.configHash;
  }else{
    requireThat(manifest.kind==='builtin-runtime-release'&&manifest.completeRelease===true&&
      SHA256.test(manifest.snapshotHash)&&manifest.configHash===effectiveConfigSha256&&
      config.enablePrebid===mode.effectivePrebid&&manifest.prebidEnabled===mode.effectivePrebid,
      'HTML 3.41 release lineage differs.');
    requestedSnapshotSha256=manifest.snapshotHash;
  }
  return Object.freeze({sourceKind,requestedSnapshotSha256,effectiveConfigSha256,prebidEnabled:mode.effectivePrebid});
}

/** Check the SRI carried into the wrapper against the exact packaged SDK bytes. */
export async function assertHtml3414Preview2NativeIntegrity(manifest,bytes) {
  if(!isHtml3414Preview2Runtime(manifest?.runtime)||manifest.mode?.effectivePrebid!==true)return;
  requireThat(bytes instanceof Uint8Array&&bytes.byteLength>0&&bytes.byteLength===manifest.prebidBuild?.byteSize&&
    bytes.byteLength===manifest.nativeBootstrap?.byteSize,'HTML 3.41 native SDK bytes are missing or differ in length.');
  const [sha256,sha384]=await Promise.all(['SHA-256','SHA-384'].map(algorithm=>crypto.subtle.digest(algorithm,bytes)));
  const hex=Array.from(new Uint8Array(sha256),value=>'0123456789abcdef'[value>>>4]+'0123456789abcdef'[value&15]).join('');
  const integrity='sha384-'+btoa(String.fromCharCode(...new Uint8Array(sha384)));
  requireThat(hex===manifest.prebidBuild?.sha256&&integrity===manifest.nativeBootstrap?.integrity,
    'HTML 3.41 native SDK integrity differs.');
}
