import {descriptor as parentDescriptor} from '../../.generated/runtime-3413-manifest.mjs';
import {createArtifactBuilder3413,runtimeReadme3413} from '../runtime-3413/artifact-candidate.mjs';
import {assertPinnedRuntime,pinRuntime,validateRuntimeDescriptor} from '../runtime/version-pin.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {patchRuntime3414} from './compiler.mjs';
import {restoreSdkLeaseSource3414} from './native-bootstrap.mjs';

const encode=value=>new TextEncoder().encode(value),decode=value=>new TextDecoder().decode(value);
export function runtimeReadme3414(descriptor,enabled,projection) {
  return runtimeReadme3413(descriptor,enabled,projection)
    .replace('Universal HTML 3.41.3','Universal HTML 3.41.4')
    .replace('Keep the approved CMP stub first, the wrapper second and native GPT afterwards, as shown in implementation.html. Install only one wrapper.',
      'Keep one wrapper and a valid publisher CMP. A late first CMP can recover after GPT loads, before any owned consent decision is used. Missing or unknown consent never permits a request.')
    .replace('Recover mode can resume a late current CMP decision. A witnessed initial TCF stub may hand its listeners to the full CMP only when the real decisions agree. Later API replacement requires a page reload; native libraries can retain older consent.',
      'Recover mode can resume an authoritative late first CMP. A witnessed initial TCF stub can hand off only after fresh current listener decisions agree. Replacement after a decision was used remains blocked and requires a page reload.')
    .replace('implementation.html references ads.min.js as its single-wrapper example. To use ads.js instead, upload ads.js and change that one script reference.',
      'Use the single wrapper file referenced by implementation.html. Select ads.js or ads.min.js consistently; saved release delivery can choose the readable file.');
}
/** A new package reuses the exact validated parent and rehashes its own bytes. */
export function createArtifactBuilder3414(authoritativeDescriptor) {
  const descriptor=validateRuntimeDescriptor(authoritativeDescriptor);
  if(descriptor.id!=='ad-runtime-3.41.4'||descriptor.version!=='3.41.4')throw Error('Register universal HTML 3.41.4.');
  const parentBuilder=createArtifactBuilder3413(parentDescriptor);
  return async function buildArtifactCandidate(args) {
    assertPinnedRuntime(args.pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview','dual-mode-html']});
    const snapshot=structuredClone(args.snapshot);
    const candidate=await parentBuilder({...args,snapshot,pin:pinRuntime(parentDescriptor,{allowPreview:true})});
    const {files,manifest}=candidate,enabled=manifest.mode.effectivePrebid;
    const config=JSON.parse(decode(files['config.json']));
    const js=await finalizeJavaScript(patchRuntime3414(decode(files['ads.js']),manifest.mode.projection),{
      cleanComments:JSON.parse(snapshot.config.config_json).runtimeControls?.output?.cleanComments??true
    });
    if(enabled){js.adsJs=restoreSdkLeaseSource3414(js.adsJs);js.adsMinJs=restoreSdkLeaseSource3414(js.adsMinJs);}
    files['ads.js']=encode(js.adsJs);files['ads.min.js']=encode(js.adsMinJs);
    config.runtime=args.pin;config.core.generatorProfileId=descriptor.id;
    files['config.json']=encode(JSON.stringify(config,null,2)+'\n');
    files['implementation.html']=encode(decode(files['implementation.html']).replace(/(<title>(?:Universal|Inactive) HTML )3\.41\.3(<\/title>)/,'$13.41.4$2'));
    files['README.txt']=encode(manifest.mode.inactiveFormats.length&&config.core.explicitUnits.length===0?
      decode(files['README.txt']).replaceAll('3.41.3','3.41.4').replace(/Source SHA-256: [a-f0-9]{64}/,'Source SHA-256: '+descriptor.codeSha256):
      runtimeReadme3414(descriptor,enabled,manifest.mode.projection));
    manifest.runtime=args.pin;manifest.minifier=js.minifier;
    manifest.patches=[...manifest.patches,'3.41.4: authoritative late CMP startup before owned decision use, with inherited BTF ownership and saved controls'];
    manifest.files={};
    for(const[name,bytes]of Object.entries(files))if(name!=='manifest.json')manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
    files['manifest.json']=encode(JSON.stringify(manifest,null,2)+'\n');
    return candidate;
  };
}
