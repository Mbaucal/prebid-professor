import {descriptor as parentDescriptor} from '../../.generated/runtime-3414-preview2-manifest.mjs';
import {createArtifactBuilder3414Preview2,runtimeReadme3414Preview2} from '../runtime-3414-preview2/artifact-candidate.mjs';
import {automaticGamOwner3414Preview2} from '../runtime-3414-preview2/compiler.mjs';
import {assertPinnedRuntime,pinRuntime,validateRuntimeDescriptor} from '../runtime/version-pin.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {patchRuntime3414Preview3} from './compiler.mjs';
import {restoreSdkLeaseSource3414Preview3} from './native-bootstrap.mjs';

const encode=value=>new TextEncoder().encode(value),decode=value=>new TextDecoder().decode(value);
function exactly(text,from,to) {
  if(text.split(from).length!==2)throw Error('HTML3414 Preview3 README source changed.');
  return text.replace(from,()=>to);
}
export const STICKY_REFRESH_README='Sticky refresh continues after the Sticky fade-in: when a visibility check pauses a visible position, the position is checked once more after its check interval. Refresh rules, limits and consent are unchanged.';
/** The Preview2 README with its own identity and the Sticky refresh sentence. */
export function runtimeReadme3414Preview3(descriptor,enabled,projection,automatic=false) {
  const readme=exactly(runtimeReadme3414Preview2(descriptor,enabled,projection,automatic),'Universal HTML 3.41.4-preview.2\n','Universal HTML 3.41.4-preview.3\n');
  return readme+STICKY_REFRESH_README+'\n';
}
/** A new package reuses the exact validated Preview2 parent and rehashes its own bytes. */
export function createArtifactBuilder3414Preview3(authoritativeDescriptor) {
  const descriptor=validateRuntimeDescriptor(authoritativeDescriptor);
  if(descriptor.id!=='ad-runtime-3.41.4-preview.3'||descriptor.version!=='3.41.4-preview.3')throw Error('Register universal HTML 3.41.4-preview.3.');
  const parentBuilder=createArtifactBuilder3414Preview2(parentDescriptor);
  return async function buildArtifactCandidate(args) {
    assertPinnedRuntime(args.pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview','dual-mode-html']});
    const snapshot=structuredClone(args.snapshot);
    const candidate=await parentBuilder({...args,snapshot,pin:pinRuntime(parentDescriptor,{allowPreview:true})});
    const {files,manifest}=candidate,enabled=manifest.mode.effectivePrebid;
    const config=JSON.parse(decode(files['config.json']));
    const inherited=decode(files['ads.js']),automatic=automaticGamOwner3414Preview2(inherited);
    const js=await finalizeJavaScript(patchRuntime3414Preview3(inherited,manifest.mode.projection),{
      cleanComments:JSON.parse(snapshot.config.config_json).runtimeControls?.output?.cleanComments??true
    });
    if(enabled){js.adsJs=restoreSdkLeaseSource3414Preview3(js.adsJs);js.adsMinJs=restoreSdkLeaseSource3414Preview3(js.adsMinJs);}
    files['ads.js']=encode(js.adsJs);files['ads.min.js']=encode(js.adsMinJs);
    config.runtime=args.pin;config.core.generatorProfileId=descriptor.id;
    files['config.json']=encode(JSON.stringify(config,null,2)+'\n');
    files['implementation.html']=encode(decode(files['implementation.html']).replace(/(<title>(?:Universal|Inactive) HTML )3\.41\.4-preview\.2(<\/title>)/,'$13.41.4-preview.3$2'));
    files['README.txt']=encode(manifest.mode.inactiveFormats.length&&config.core.explicitUnits.length===0?
      decode(files['README.txt']).replaceAll('3.41.4-preview.2','3.41.4-preview.3').replace(/Source SHA-256: [a-f0-9]{64}/,'Source SHA-256: '+descriptor.codeSha256):
      runtimeReadme3414Preview3(descriptor,enabled,manifest.mode.projection,automatic));
    manifest.runtime=args.pin;manifest.minifier=js.minifier;
    manifest.patches=[...manifest.patches,'3.41.4-preview.3: Sticky refresh continues after the Sticky fade-in; a geometry check that pauses a visible position re-checks it once after its check interval, with inherited Preview2 behavior and saved controls'];
    manifest.files={};
    for(const[name,bytes]of Object.entries(files))if(name!=='manifest.json')manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
    files['manifest.json']=encode(JSON.stringify(manifest,null,2)+'\n');
    return candidate;
  };
}
