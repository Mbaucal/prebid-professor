import {runtimeReleaseHistory} from './runtime/runtime-release-history.mjs';
import {assertPinnedRuntime,validateRuntimeDescriptor} from './runtime/version-pin.mjs';
import {expectedIntegrationKitFiles,INTEGRATION_KIT_FORMATS} from '../shared/integration-kit/build.mjs';

const ID='ad-runtime-3.34.0', VERSION='3.34.0';
const CORE=Object.freeze(['README.txt','ads.js','ads.min.js','config.json','div-export.csv','gam-reporting.json','implementation.html','min-height.css','sticky.css']);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const check=(ok,message)=>{if(!ok)throw new Error(message);};

/** Mutable storage/deployment policy: no generated-module dependency or browser upload authority. */
export function assertManagedPackagePin(runtime) {
  const release=runtimeReleaseHistory.find(row=>row.id===ID&&row.version===VERSION);
  check(release,'The managed display runtime is not registered.');
  const descriptor=validateRuntimeDescriptor(release);
  assertPinnedRuntime(runtime,descriptor,{configSchemaVersion:1,capabilities:['config-preview','managed-display','keyword-gam-control']});
  return descriptor;
}

/** Legacy inventories retain their historical rules; only the exact registered managed profile gains kit paths. */
export function managedIntegrationFiles(runtime,format) {
  const managed=runtime?.runtimeId===ID||runtime?.capabilities?.includes('managed-display');
  if(!managed)return null;
  assertManagedPackagePin(runtime);
  check(typeof format==='string'&&INTEGRATION_KIT_FORMATS.includes(format),'The stored managed integration format is missing or invalid.');
  return expectedIntegrationKitFiles(format);
}

export function managedPackageFileNames(runtime,format,{includeManifest=true}={}) {
  const kit=managedIntegrationFiles(runtime,format);
  return kit===null?null:[...CORE,...kit,...(includeManifest?['manifest.json']:[])].sort();
}

export function assertManagedIntegrationContents(files,config,manifest) {
  const names=managedIntegrationFiles(manifest.runtime,manifest.integrationKitFormat);
  if(names===null)return;
  check(same(config.runtime,manifest.runtime),'Managed configuration and manifest runtime pins differ.');
  check(same(Object.keys(files).sort(),managedPackageFileNames(manifest.runtime,manifest.integrationKitFormat)),'Managed package file inventory differs from its exact profile.');
  check(config.integrationKitFormat===manifest.integrationKitFormat,'Managed integration formats differ.');
  check(config.options?.enablePrebid===false&&config.prebidBuild===null&&manifest.prebidBuild===null,'Managed display packages must use GAM / AdX only.');
  const kit=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files['integration/manifest.json']));
  const ids=config.managedDisplay?.units?.map(unit=>unit.id);
  check(kit.schemaVersion===1&&kit.protocol==='managed-display-v1'&&kit.format===manifest.integrationKitFormat
    &&Array.isArray(ids)&&ids.length>0&&ids.every(id=>typeof id==='string')&&new Set(ids).size===ids.length
    &&same(kit.positions,ids)&&same(kit.files,names.filter(name=>name!=='integration/manifest.json')),
  'Managed integration kit metadata differs from its configured runtime.');
}
