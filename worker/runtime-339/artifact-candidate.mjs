import {descriptor} from '../../.generated/runtime-339-manifest.mjs';
import {descriptor as parent} from '../../.generated/runtime-338-manifest.mjs';
import {buildArtifactCandidate as parentCandidate} from '../runtime-338/artifact-candidate.mjs';
import {assertPinnedRuntime,pinRuntime} from '../runtime/version-pin.mjs';
import {previewInput,parentSnapshot,hasReservationStyles} from './snapshot.mjs';
import {patchRuntime339,stickyStylesForInput} from './compiler.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
const encode=value=>new TextEncoder().encode(value),decode=value=>new TextDecoder().decode(value);
export async function buildArtifactCandidate(args){
  assertPinnedRuntime(args.pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview','consent-lifecycle','per-unit-centering','fixed-parent-recovery','article-tags-values']});
  const snapshot=structuredClone(args.snapshot),config=JSON.parse(snapshot.config.config_json),input=previewInput(snapshot,descriptor,args.buildTimestamp,args.takeOver,args.countryTarget);
  const candidate=await parentCandidate({...args,snapshot:parentSnapshot(snapshot),pin:pinRuntime(parent,{allowPreview:true})});
  const source=patchRuntime339(decode(candidate.files['ads.js']),input),js=await finalizeJavaScript(source,{cleanComments:config.runtimeControls?.output?.cleanComments??true});
  candidate.files['ads.js']=encode(js.adsJs);candidate.files['ads.min.js']=encode(js.adsMinJs);
  if(input.options.sticky.bottomAdUnitId&&candidate.files['sticky.css'])candidate.files['sticky.css']=encode(stickyStylesForInput(input));
  if(hasReservationStyles(input))candidate.files['min-height.css']=encode(input.conditionalCss);
  const publicConfig=JSON.parse(decode(candidate.files['config.json']));
  Object.assign(publicConfig,{runtime:args.pin,containerRecovery:input.containerRecovery,layoutPolicies:input.layoutPolicies,publisherCompatibility:input.publisherCompatibility,conditionalCss:input.conditionalCss});publicConfig.core.generatorProfileId=descriptor.id;
  candidate.files['config.json']=encode(JSON.stringify(publicConfig,null,2)+'\n');
  const inherited=decode(candidate.files['README.txt']).replace(/^Runtime: /m,'Inherited CMP runtime: ').replace(/^Source SHA-256: /m,'Inherited CMP source SHA-256: ').replace(/^CMP lifecycle /m,'Inherited CMP engine ');
  candidate.files['README.txt']=encode(`GAM / AdX layout and tags ${descriptor.version}\nRuntime: ${descriptor.version}\nSource SHA-256: ${descriptor.codeSha256}\n\nPer-unit centering defaults to inherited native behavior. Explicit Center applies only to the current owned GPT-generated child; Publisher CSS surrenders its known native centering. Publisher host layout is preserved. Fixed parent measurement needs both recovery enabled and the per-unit option; the one CSS pixel is only a measurement seed, never an ad format or a creative-space guarantee. Original sizes remain saved. Optional available-space policies filter against measured viewport and layout boundaries. Responsive reservations are fallback styles in the earliest CSS layer; authored publisher minimum heights take priority. Article tags keep legacy formatting by default; multiple values and missing/null fallback are explicit site options. In multiple mode, a null array member becomes the literal value "null"; a null primary field still selects the configured fallback.\nCMP startup and decision authority remain those of 3.38.0.\n\nInherited profile instructions:\n\n`+inherited);
  const manifest=candidate.manifest;manifest.runtime=args.pin;manifest.configHash=await digest(snapshot);manifest.minifier=js.minifier;manifest.patches=[...manifest.patches,'3.39.0: per-unit centering, controlled fixed-parent measurement and site articleTags values'];
  manifest.files={};for(const[name,bytes]of Object.entries(candidate.files))if(name!=='manifest.json')manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
  candidate.files['manifest.json']=encode(JSON.stringify(manifest,null,2)+'\n');return candidate;
}
