import {buildArtifactCandidate as staticCandidate} from '../runtime-333/artifact-candidate.mjs';
import {descriptor,fullDescriptor,staticDescriptor} from '../../.generated/runtime-338-manifest.mjs';
import {assertPinnedRuntime,pinRuntime} from '../runtime/version-pin.mjs';
import {buildArtifactCandidate as publisherCandidate} from '../runtime-3374/artifact-candidate.mjs';
import {buildArtifactCandidate as fullCandidate} from '../runtime-3354/artifact-candidate.mjs';
import {previewInput,parentProfile,parentSnapshot} from './snapshot.mjs';
import {patchConsentRuntime} from './compiler.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
const text=new TextEncoder(),decode=bytes=>new TextDecoder().decode(bytes);
/** Reorder only the recognized loader owned by this new managed package. */
export function startupManagedLoader(source){
  const substitutions=[
    ["        if (hasPrebid && !prebidReady()) throw new Error('The existing ad runtime is missing its selected Prebid SDK.');\n",''],
    ['        return Promise.resolve(existing);\n',''],
    [`    var loading = scriptOnce(gptUrl, gptReady).then(function() {
      if (!hasPrebid) return;
      return scriptOnce(prebidUrl, prebidReady).then(function() { if (!prebidReady()) throw new Error('The pinned Prebid script did not expose the selected SDK.'); });
    }).then(function() { return scriptOnce(runtimeUrl, function() { return !!runtime(); }); }).then(waitForRuntime);`,
    `    var loading = scriptOnce(runtimeUrl, function() { return !!runtime(); }).then(waitForRuntime).then(function(api) {
      var sdk = hasPrebid ? scriptOnce(prebidUrl, prebidReady).then(function() {
        if (!prebidReady()) throw new Error('The pinned Prebid script did not expose the selected SDK.');
      }) : Promise.resolve();
      return sdk.then(function() { return scriptOnce(gptUrl, gptReady); }).then(function() { return api; });
    });`],
    ['if (registry.runtimePromise === loading) { registry.runtimePromise = null; registry.runtimeUrl = null; }',
     'if (registry.runtimePromise === loading) { registry.runtimePromise = null; if (!win.adRuntime) registry.runtimeUrl = null; }']
  ];
  for(const[before,after]of substitutions){if(source.split(before).length!==2)throw Error('CMP managed loader startup boundary changed.');source=source.replace(before,()=>after);}
  return source;
}
function staticStartupExample(source){
  const ad='<script defer src="./ads.min.js"></script>',gpt='<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>',prebid='<script src="./prebid.js"></script>';
  if(source.split(ad).length!==2||source.split(gpt).length!==2||source.split('</body>').length!==2||source.split(prebid).length>2)throw Error('CMP HTML startup example boundary changed.');
  const pb=source.includes(prebid)?prebid+'\n':'';
  return source.replace(ad,'').replace(gpt,'').replace(prebid,'').replace('</body>',
    '<!-- Load the approved CMP stub first in the head. After these example containers, initialize the wrapper before native ad libraries. -->\n<script src="./ads.min.js"></script>\n'+pb+gpt+'\n</body>');
}
/** Replace only the frozen parents' startup prose for this new package. */
function startupInstructions(source){
  for(const [before,after]of [
    ['The included loader loads GPT, then ads.js once.','The included loader loads ads.js, then GPT once.'],
    ['The included loader loads GPT, the exact selected prebid.js, then ads.js once.','The included loader loads ads.js, the exact selected prebid.js, then GPT once.'],
    ['When Prebid is included, load prebid.js before the ad script.','When Prebid is included, load prebid.js after the ad script and before GPT.'],
    ['Set window.adsKeywords before ads.js, put the ad containers in the page HTML, and load ads.js with the defer tag shown in implementation.html.','Set window.adsKeywords before ads.js, put the ad containers in the page HTML, and load ads.js synchronously after those containers and before native ad libraries, as shown in implementation.html.'],
    ['The helper loads GPT, that exact Prebid SDK, then ads.js;','The helper loads ads.js first, then that exact Prebid SDK, then GPT;'],
    ['The helper loads GPT and the ad runtime once per document, including React StrictMode;','The helper loads the ad runtime first, then GPT once per document, including React StrictMode;']
  ])source=source.replaceAll(before,after);
  return source;
}
/** Parent validation and files stay authoritative; only this explicit version is changed. */
export async function buildArtifactCandidate(args){
  const selected=args.pin?.runtimeVersion==='3.38.2'?staticDescriptor:args.pin?.runtimeVersion==='3.38.1'?fullDescriptor:descriptor;
  assertPinnedRuntime(args.pin,selected,{configSchemaVersion:1,capabilities:['config-preview','consent-lifecycle']});
  const snapshot=structuredClone(args.snapshot),config=JSON.parse(snapshot.config.config_json),parent=parentProfile(snapshot,selected);
  const input=previewInput(snapshot,selected,args.buildTimestamp,args.takeOver,args.countryTarget);
  const candidate=await(parent.id==='ad-runtime-3.33.0'?staticCandidate:parent.id==='ad-runtime-3.37.4'?publisherCandidate:fullCandidate)({...args,snapshot:parentSnapshot(snapshot),pin:pinRuntime(parent,{allowPreview:true})});
  const source=patchConsentRuntime(decode(candidate.files['ads.js']),input.consentLifecycle,selected.id);
  const js=await finalizeJavaScript(source,{cleanComments:config.runtimeControls?.output?.cleanComments??true});
  candidate.files['ads.js']=text.encode(js.adsJs);candidate.files['ads.min.js']=text.encode(js.adsMinJs);
  if(candidate.files['integration/shared/ad-runtime-loader.js']){
    candidate.files['integration/shared/ad-runtime-loader.js']=text.encode(startupManagedLoader(decode(candidate.files['integration/shared/ad-runtime-loader.js'])));
    for(const name of ['integration/README.txt','integration/react/README.txt'])if(candidate.files[name]){
      const inherited=startupInstructions(decode(candidate.files[name]));
      candidate.files[name]=text.encode('CMP startup: load the approved CMP stub before this loader. This package loads the wrapper before its native ad libraries so it can observe the initial stub. Existing native libraries cannot establish that earlier startup history.\n\n'+inherited);
    }
  }else candidate.files['implementation.html']=text.encode(staticStartupExample(decode(candidate.files['implementation.html'])));
  const publicConfig=JSON.parse(decode(candidate.files['config.json']));
  publicConfig.runtime=args.pin;publicConfig.core.generatorProfileId=selected.id;publicConfig.consentLifecycle=input.consentLifecycle;
  if(publicConfig.managedDisplay)publicConfig.managedDisplay.runtimeVersion=selected.version;
  candidate.files['config.json']=text.encode(JSON.stringify(publicConfig,null,2)+'\n');
  const inheritedReadme=startupInstructions(decode(candidate.files['README.txt'])).replace(/^Runtime: /m,'Inherited parent runtime: ').replace(/^Source SHA-256: /m,'Inherited parent source SHA-256: ').replace(/^Ad runtime /m,'Inherited engine ').replace(/^Container recovery /m,'Inherited container engine ');
  candidate.files['README.txt']=text.encode(`CMP lifecycle ${selected.version}\nRuntime: ${selected.version}\nSource SHA-256: ${selected.codeSha256}\n\nMode: ${input.consentLifecycle.mode}. Diagnostic threshold: ${input.consentLifecycle.stallAfterMs} ms.\nLoad the approved CMP stub first, this wrapper second, and native GPT/Prebid libraries afterwards. A witnessed initial TCF stub can hand its queued listeners to the full CMP only after the replayed listener and a fresh current listener agree on the real decision. Native libraries loaded before the wrapper leave that earlier history unknown and cannot use this startup recovery. Later API replacement requires a page reload, because native Prebid/GPT listeners can retain an older decision.\nWaiting, errors and unknown scope never grant consent. Late current CMP decisions can resume the existing request flow. No CMP consent is deleted, fabricated or overwritten. Limited Ads and regional bypass are not enabled.\nDiagnostics: window.__AD_CMP.snapshot().\n\nParent profile: ${parent.version}. Its feature and integration instructions follow.\n\n`+inheritedReadme);
  const manifest=candidate.manifest;
  manifest.runtime=args.pin;manifest.configHash=await digest(snapshot);manifest.minifier=js.minifier;
  if(publicConfig.managedDisplay)manifest.configurationSha256=await digest({managedDisplay:publicConfig.managedDisplay,integrationKitFormat:publicConfig.integrationKitFormat});
  manifest.patches=[...manifest.patches,selected.version+': shared CMP lifecycle diagnostics and controlled recovery'];
  manifest.warnings=[...manifest.warnings,'Post-native CMP API replacement requires a page reload; no automatic serving fallback is enabled.'];
  manifest.files={};for(const[name,bytes]of Object.entries(candidate.files))if(name!=='manifest.json')manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
  candidate.files['manifest.json']=text.encode(JSON.stringify(manifest,null,2)+'\n');return candidate;
}
