import {descriptor as parentDescriptor} from '../../.generated/runtime-3414-manifest.mjs';
import {createArtifactBuilder3414,runtimeReadme3414} from '../runtime-3414/artifact-candidate.mjs';
import {assertPinnedRuntime,pinRuntime,validateRuntimeDescriptor} from '../runtime/version-pin.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {patchRuntime3414Preview2} from './compiler.mjs';
import {restoreSdkLeaseSource3414Preview2} from './native-bootstrap.mjs';

const encode=value=>new TextEncoder().encode(value),decode=value=>new TextDecoder().decode(value);
export function runtimeReadme3414Preview2(descriptor,enabled,projection) {
  return runtimeReadme3414(descriptor,enabled,projection)
    .replace('Universal HTML 3.41.4','Universal HTML 3.41.4-preview.2') +
    '\nLayout recovery retains deferred discovery notifications for all compatible HTML publishers. Publisher geometry and consent remain authoritative.\n';
}
/** A new package reuses the exact validated parent and rehashes its own bytes. */
export function createArtifactBuilder3414Preview2(authoritativeDescriptor) {
  const descriptor=validateRuntimeDescriptor(authoritativeDescriptor);
  if(descriptor.id!=='ad-runtime-3.41.4-preview.2'||descriptor.version!=='3.41.4-preview.2')throw Error('Register universal HTML 3.41.4-preview.2.');
  const parentBuilder=createArtifactBuilder3414(parentDescriptor);
  return async function buildArtifactCandidate(args) {
    assertPinnedRuntime(args.pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview','dual-mode-html']});
    const snapshot=structuredClone(args.snapshot);
    const candidate=await parentBuilder({...args,snapshot,pin:pinRuntime(parentDescriptor,{allowPreview:true})});
    const {files,manifest}=candidate,enabled=manifest.mode.effectivePrebid;
    const config=JSON.parse(decode(files['config.json']));
    const js=await finalizeJavaScript(patchRuntime3414Preview2(decode(files['ads.js']),manifest.mode.projection),{
      cleanComments:JSON.parse(snapshot.config.config_json).runtimeControls?.output?.cleanComments??true
    });
    if(enabled){js.adsJs=restoreSdkLeaseSource3414Preview2(js.adsJs);js.adsMinJs=restoreSdkLeaseSource3414Preview2(js.adsMinJs);}
    files['ads.js']=encode(js.adsJs);files['ads.min.js']=encode(js.adsMinJs);
    config.runtime=args.pin;config.core.generatorProfileId=descriptor.id;
    files['config.json']=encode(JSON.stringify(config,null,2)+'\n');
    files['implementation.html']=encode(decode(files['implementation.html']).replace(/(<title>(?:Universal|Inactive) HTML )3\.41\.4(<\/title>)/,'$13.41.4-preview.2$2'));
    files['README.txt']=encode(manifest.mode.inactiveFormats.length&&config.core.explicitUnits.length===0?
      decode(files['README.txt']).replaceAll('3.41.4','3.41.4-preview.2').replace(/Source SHA-256: [a-f0-9]{64}/,'Source SHA-256: '+descriptor.codeSha256):
      runtimeReadme3414Preview2(descriptor,enabled,manifest.mode.projection));
    manifest.runtime=args.pin;manifest.minifier=js.minifier;
    manifest.patches=[...manifest.patches,'3.41.4-preview.2: deferred container and publisher discovery survives admission scans with inherited CMP, BTF, refresh and saved controls'];
    manifest.files={};
    for(const[name,bytes]of Object.entries(files))if(name!=='manifest.json')manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
    files['manifest.json']=encode(JSON.stringify(manifest,null,2)+'\n');
    return candidate;
  };
}
