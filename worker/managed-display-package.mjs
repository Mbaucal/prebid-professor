import {runtimeReleaseHistory} from './runtime/runtime-release-history.mjs';
import {assertPinnedRuntime,validateRuntimeDescriptor} from './runtime/version-pin.mjs';
import {expectedIntegrationKitFiles,INTEGRATION_KIT_FORMATS,integrationRuntimeProfile,managedPackageInventory,hasManagedDocumentOnlyInventory} from '../shared/integration-kit/profiles.mjs';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const check=(ok,message)=>{if(!ok)throw new Error(message);};

/** Mutable storage/deployment policy: no generated-module dependency or browser upload authority. */
export function assertManagedPackagePin(runtime) {
  const profile=integrationRuntimeProfile(runtime);
  check(profile,'Unknown managed integration runtime.');
  const release=runtimeReleaseHistory.find(row=>row.id===profile.id&&row.version===profile.version);
  check(release,'The managed display runtime is not registered.');
  const descriptor=validateRuntimeDescriptor(release);
  assertPinnedRuntime(runtime,descriptor,{configSchemaVersion:1,capabilities:['config-preview','managed-display','keyword-gam-control']});
  return descriptor;
}

/** Legacy inventories retain their historical rules; only the exact registered managed profile gains kit paths. */
export function managedIntegrationFiles(runtime,format) {
  const managed=integrationRuntimeProfile(runtime)!==null||runtime?.capabilities?.includes('managed-display');
  if(!managed)return null;
  assertManagedPackagePin(runtime);
  check(typeof format==='string'&&INTEGRATION_KIT_FORMATS.includes(format),'The stored managed integration format is missing or invalid.');
  return expectedIntegrationKitFiles(format);
}

export function managedPackageFileNames(runtime,format,{includeManifest=true,prebidEnabled=false}={}) {
  const kit=managedIntegrationFiles(runtime,format);
  return kit===null?null:managedPackageInventory(runtime,format,{includeManifest,prebidEnabled});
}

export function assertManagedIntegrationContents(files,config,manifest) {
  const names=managedIntegrationFiles(manifest.runtime,manifest.integrationKitFormat);
  if(names===null)return;
  check(same(Object.keys(files).sort(),managedPackageFileNames(manifest.runtime,manifest.integrationKitFormat,{prebidEnabled:config.options?.enablePrebid})),'Managed package file inventory differs from its exact profile.');
  assertManagedIntegrationMetadata(config,JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files['integration/manifest.json'])),manifest);
}

/** MAIN raw-asset reads validate the two metadata files without fetching every asset repeatedly. */
export function assertManagedIntegrationMetadata(config,kit,manifest) {
  const names=managedIntegrationFiles(manifest.runtime,manifest.integrationKitFormat);
  if(names===null)return;
  check(same(config.runtime,manifest.runtime),'Managed configuration and manifest runtime pins differ.');
  const profile=integrationRuntimeProfile(manifest.runtime);
  const enabled=config.options?.enablePrebid;
  check(typeof enabled==='boolean'&&same(config.prebidBuild,manifest.prebidBuild),'Managed demand mode or Prebid pins differ.');
  if(profile.demand==='gam')check(enabled===false&&config.prebidBuild===null,'Managed display packages must use GAM / AdX only.');
  else check(enabled?Boolean(manifest.prebidBuild):manifest.prebidBuild===null,'Managed Prebid mode differs from its artifact pin.');
  check(config.integrationKitFormat===manifest.integrationKitFormat,'Managed integration formats differ.');
  const ids=config.managedDisplay?.units?.map(unit=>unit.id);
  check(kit.schemaVersion===1&&kit.protocol==='managed-display-v1'&&kit.format===manifest.integrationKitFormat
    &&Array.isArray(ids)&&(ids.length>0||hasManagedDocumentOnlyInventory(config,profile))&&ids.every(id=>typeof id==='string')&&new Set(ids).size===ids.length
    &&same(kit.positions,ids)&&same(kit.files,names.filter(name=>name!=='integration/manifest.json')),
  'Managed integration kit metadata differs from its configured runtime.');
}
