import {descriptor as gamDescriptor} from '../../.generated/runtime-3401-manifest.mjs';
import {buildArtifactCandidate as gamCandidate} from '../runtime-3401/artifact-candidate.mjs';
import {descriptor as nativeDescriptor} from '../../.generated/runtime-333-manifest.mjs';
import {buildArtifactCandidate as nativeCandidate} from '../runtime-333/artifact-candidate.mjs';
import {assertPinnedRuntime,pinRuntime,validateRuntimeDescriptor} from '../runtime/version-pin.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {previewInput,compilationInput341,bindNativeVersion341} from './snapshot.mjs';
import {reprofileRuntime341,compileRuntime341} from './compiler.mjs';
import {prebidRequirements} from './prebid-requirements.mjs';
import {mintVerifiedBootstrap341,verifiedBootstrapMetadata341,restoreSdkLeaseSource341} from './native-bootstrap.mjs';
import {reservationStyles341,stickyStyles341} from './styles.mjs';
import {escapeHtml} from '../../shared/gam/ad-unit-code.mjs';
import {createInactiveCandidate341} from './inactive.mjs';
import {publisherIntegrationCsv} from '../../shared/publisher-compatibility/package-profile.mjs';
const encode=value=>new TextEncoder().encode(value),decode=value=>new TextDecoder().decode(value);
/** The catalog supplies its authoritative source descriptor, never user JSON. */
export function createArtifactBuilder341(authoritativeDescriptor){
  const descriptor=validateRuntimeDescriptor(authoritativeDescriptor);
  if(descriptor.id!=='ad-runtime-3.41.0'||descriptor.version!=='3.41.0')throw Error('Register universal HTML 3.41.0.');
  return async function buildArtifactCandidate(args){
    assertPinnedRuntime(args.pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview','dual-mode-html']});
    const snapshot=structuredClone(args.snapshot),input=previewInput(snapshot,descriptor,args.buildTimestamp,args.takeOver,args.countryTarget),value=compilationInput341(input);
    if(value.inactive)return createInactiveCandidate341({...args,snapshot},input);
    const ordinary=value.mode.projection==='gam-only',enabled=value.mode.effectivePrebid;
    let token=null,bootstrap=null;
    const prebid=args.prebid==null?null:{bytes:args.prebid.bytes.slice(0),report:structuredClone(args.prebid.report)};
    if(enabled){
      bindNativeVersion341(input,prebid?.report?.build?.version);
      const requirements=prebidRequirements(input,undefined,prebid?.report?.build?.version);
      token=await mintVerifiedBootstrap341(input,prebid,requirements);bootstrap=verifiedBootstrapMetadata341(input,token);
    }else if(prebid!==null)throw Error('Do not attach a Prebid artifact to a GAM-only bundle.');
    const packageSnapshot=structuredClone(value.parentSnapshot);
    if(!enabled){packageSnapshot.bidders=[];packageSnapshot.overrides=[];packageSnapshot.prebidBuilds=[];}
    const candidate=ordinary?await gamCandidate({...args,snapshot:value.snapshot,pin:pinRuntime(gamDescriptor,{allowPreview:true})}):
      await nativeCandidate({...args,snapshot:packageSnapshot,prebid,pin:pinRuntime(nativeDescriptor,{allowPreview:true})});
    const {files,manifest}=candidate;
    const generated=ordinary?{adsJs:reprofileRuntime341(decode(files['ads.js'])),patches:manifest.patches}:compileRuntime341(input,token);
    const js=await finalizeJavaScript(generated.adsJs,{cleanComments:value.config.runtimeControls?.output?.cleanComments??true});
    if(enabled){js.adsJs=restoreSdkLeaseSource341(js.adsJs);js.adsMinJs=restoreSdkLeaseSource341(js.adsMinJs);}
    files['ads.js']=encode(js.adsJs);files['ads.min.js']=encode(js.adsMinJs);
    const config=JSON.parse(decode(files['config.json']));
    Object.assign(config,{runtime:args.pin,nativeBootstrap:bootstrap});config.core.generatorProfileId=descriptor.id;
    if(!ordinary){
      const publicBindings=Object.fromEntries(Object.values(input.publisherBindings).map(row=>[row.domId,row]));
      Object.assign(config,{containerRecovery:input.containerRecovery,layoutPolicies:input.layoutPolicies,publisherCompatibility:input.publisherCompatibility,
        publisherBindings:publicBindings,consentLifecycle:input.consentLifecycle,revenueOptimization:input.revenueOptimization,countrySignal:input.countrySignal});
      files['min-height.css']=encode(reservationStyles341(input));files['sticky.css']=encode(stickyStyles341(input)||'/* Sticky is disabled. */\n');
      const csv=value=>'"'+String(value??'').replace(/"/g,'""')+'"';
      files['publisher-integration.csv']=encode(publisherIntegrationCsv(publicBindings));
      const units=input.core.explicitUnits.filter(unit=>unit.id!==input.overlay?.code&&unit.id!==input.options.sticky.bottomAdUnitId);
      const div=unit=>'<div id="'+escapeHtml(input.publisherBindings[unit.id].domId)+'" class="wrapperAd'+(unit.type==='BTF'?' lazyAd':'')+'"></div>';
      files['div-export.csv']=encode(['ad_unit,type,html',...units.map(unit=>[unit.id,unit.type,div(unit)].map(csv).join(','))].join('\n')+'\n');
      files['implementation.html']=encode('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Universal HTML 3.41.0</title></head><body>\n<!-- Keep the approved CMP stub before this wrapper. Existing authored containers remain unchanged; these are examples. Install only one wrapper. -->\n'+units.map(div).join('\n')+'\n<script src="./ads.min.js"></script>\n<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>\n</body></html>\n');
      if(!enabled)delete files['deals-plan.json'];
    }
    files['config.json']=encode(JSON.stringify(config,null,2)+'\n');
    files['implementation.html']=encode(decode(files['implementation.html']).replace(/<title>[^<]*<\/title>/,'<title>Universal HTML 3.41.0</title>'));
    files['README.txt']=encode(['Universal HTML 3.41.0','Runtime: '+descriptor.version,'Source SHA-256: '+descriptor.codeSha256,
      enabled?'Prebid: enabled. The wrapper loads the checked adjacent prebid.js only after an authoritative CMP response. Do not add a separate Prebid script tag.':'Prebid: disabled. This package makes no native SDK load or auction wait.',
      'Keep the CMP stub before the wrapper and native GPT after it. Use one of ads.js or ads.min.js, never both.',
      'Existing publisher containers and GAM paths remain in publisher-integration.csv. Runtime native child IDs are separate from saved logical policy and authored DOM IDs.',
      'Automatic refresh rechecks each position before the auction and after it, immediately before the actual GAM handoff. A cancelled position does not consume a refresh or cached-bid application.',
      'Requested site preferences remain saved in Tessera; only effective public settings are included here.',
      'This is a candidate package. Native acceptance, SSP delivery and revenue require separate verification. Generating it changes no active script, publisher configuration or prior package.',''].join('\n'));
    Object.assign(manifest,{runtime:args.pin,configHash:await digest(value.originalSnapshot),mode:value.mode,nativeBootstrap:bootstrap,minifier:js.minifier});
    manifest.patches=[...generated.patches,'3.41.0: explicit dual-mode HTML profile; native preferences retained privately'];
    manifest.files={};
    for(const[name,bytes]of Object.entries(files))if(name!=='manifest.json')manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
    files['manifest.json']=encode(JSON.stringify(manifest,null,2)+'\n');
    return candidate;
  };
}
