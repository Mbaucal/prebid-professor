import {descriptor} from '../../.generated/runtime-3401-manifest.mjs';
import {descriptor as parent} from '../../.generated/runtime-340-manifest.mjs';
import {buildArtifactCandidate as parentCandidate} from '../runtime-340/artifact-candidate.mjs';
import {assertPinnedRuntime,pinRuntime} from '../runtime/version-pin.mjs';
import {previewInput} from './snapshot.mjs';
import {patchRuntime3401} from './compiler.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
const encode=s=>new TextEncoder().encode(s),decode=s=>new TextDecoder().decode(s);
export async function buildArtifactCandidate(args){
  assertPinnedRuntime(args.pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview','consent-lifecycle','refresh-dispatch','revenue-optimization']});
  const snapshot=structuredClone(args.snapshot),config=JSON.parse(snapshot.config.config_json);
  const input=previewInput(snapshot,descriptor,args.buildTimestamp,args.takeOver,args.countryTarget);
  const candidate=await parentCandidate({...args,snapshot,pin:pinRuntime(parent,{allowPreview:true})});
  const {files,manifest}=candidate;
  const source=patchRuntime3401(decode(files['ads.js']));
  const js=await finalizeJavaScript(source,{cleanComments:config.runtimeControls?.output?.cleanComments??true});
  files['ads.js']=encode(js.adsJs);
  files['ads.min.js']=encode(js.adsMinJs);
  if(files['implementation.html'])files['implementation.html']=encode(decode(files['implementation.html']).replace(/<title>[^<]*<\/title>/,'<title>Revenue optimization 3.40.1</title>'));
  const publicConfig=JSON.parse(decode(files['config.json']));
  Object.assign(publicConfig,{runtime:args.pin,revenueOptimization:input.revenueOptimization});
  publicConfig.core.generatorProfileId=descriptor.id;
  files['config.json']=encode(JSON.stringify(publicConfig,null,2)+'\n');
  const instructions=decode(files['README.txt']);
  const boundary=instructions.indexOf('\nInherited profile instructions\n');
  if(boundary<0)throw Error('Unexpected inherited documentation for 3.40.1.');
  const inherited=instructions.slice(boundary+'\nInherited profile instructions\n'.length);
  files['README.txt']=encode(['GAM / AdX revenue optimization','Runtime: '+descriptor.version,'Source SHA-256: '+descriptor.codeSha256,
    'Keep the CMP stub before this wrapper and the native GPT library after it. Install only one wrapper.',
    'Automatic refresh rechecks each active position at dispatch. Verify inventory declarations and exclusions before deployment.',
    'Sticky pauses in the background even when display refresh is disabled.',
    'The refresh batch window adds grouping time only. Loading distances control the first GAM request in pixels.',
    'Review local diagnostics with window.__AD_REVENUE.snapshot(). It never requests an ad.',
    '', 'Inherited profile instructions','',inherited].join('\n'));
  manifest.runtime=args.pin;
  manifest.configHash=await digest(snapshot);
  manifest.minifier=js.minifier;
  manifest.patches.push('3.40.1: pause and resume Sticky dwell independently of display refresh');
  manifest.files={};
  for(const[name,bytes]of Object.entries(files)) if(name!=='manifest.json')
    manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
  files['manifest.json']=encode(JSON.stringify(manifest,null,2)+'\n');
  return candidate;
}
