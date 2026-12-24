import {descriptor as parentDescriptor} from '../../.generated/runtime-3412-manifest.mjs';
import {createArtifactBuilder3412,runtimeReadme3412} from '../runtime-3412/artifact-candidate.mjs';
import {assertPinnedRuntime,pinRuntime,validateRuntimeDescriptor} from '../runtime/version-pin.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {patchRuntime3413} from './compiler.mjs';
import {restoreSdkLeaseSource3413} from './native-bootstrap.mjs';

const encode=value=>new TextEncoder().encode(value),decode=value=>new TextDecoder().decode(value);
export function runtimeReadme3413(descriptor,enabled,projection) {
  return runtimeReadme3412(descriptor,enabled,projection)
    .replace('Universal HTML 3.41.2','Universal HTML 3.41.3')
    .replace('This GAM-only package uses the qualified 3.40.1 serving path with the new selected version identity.',
      'This GAM-only package retains the qualified 3.40.1 serving path and adds physical-host ownership and layout recovery for Automatic BTF loading.');
}
/** A new package reuses the exact validated parent and rehashes its own bytes. */
export function createArtifactBuilder3413(authoritativeDescriptor) {
  const descriptor=validateRuntimeDescriptor(authoritativeDescriptor);
  if(descriptor.id!=='ad-runtime-3.41.3'||descriptor.version!=='3.41.3')throw Error('Register universal HTML 3.41.3.');
  const parentBuilder=createArtifactBuilder3412(parentDescriptor);
  return async function buildArtifactCandidate(args) {
    assertPinnedRuntime(args.pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview','dual-mode-html']});
    const snapshot=structuredClone(args.snapshot);
    const candidate=await parentBuilder({...args,snapshot,pin:pinRuntime(parentDescriptor,{allowPreview:true})});
    const {files,manifest}=candidate,enabled=manifest.mode.effectivePrebid;
    const config=JSON.parse(decode(files['config.json']));
    const js=await finalizeJavaScript(patchRuntime3413(decode(files['ads.js']),manifest.mode.projection),{
      cleanComments:JSON.parse(snapshot.config.config_json).runtimeControls?.output?.cleanComments??true
    });
    if(enabled){js.adsJs=restoreSdkLeaseSource3413(js.adsJs);js.adsMinJs=restoreSdkLeaseSource3413(js.adsMinJs);}
    files['ads.js']=encode(js.adsJs);files['ads.min.js']=encode(js.adsMinJs);
    config.runtime=args.pin;config.core.generatorProfileId=descriptor.id;
    files['config.json']=encode(JSON.stringify(config,null,2)+'\n');
    files['implementation.html']=encode(decode(files['implementation.html']).replace(/(<title>(?:Universal|Inactive) HTML )3\.41\.2(<\/title>)/,'$13.41.3$2'));
    files['README.txt']=encode(manifest.mode.inactiveFormats.length&&config.core.explicitUnits.length===0?
      decode(files['README.txt']).replaceAll('3.41.2','3.41.3').replace(/Source SHA-256: [a-f0-9]{64}/,'Source SHA-256: '+descriptor.codeSha256):
      runtimeReadme3413(descriptor,enabled,manifest.mode.projection));
    manifest.runtime=args.pin;manifest.minifier=js.minifier;
    manifest.patches=[...manifest.patches,'3.41.3: automatic GAM-only BTF recovery and physical ownership; all saved controls and native delivery are inherited'];
    manifest.files={};
    for(const[name,bytes]of Object.entries(files))if(name!=='manifest.json')manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
    files['manifest.json']=encode(JSON.stringify(manifest,null,2)+'\n');
    return candidate;
  };
}
