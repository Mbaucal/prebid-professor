import {descriptor as gamDescriptor} from '../../.generated/runtime-3401-manifest.mjs';
import {buildArtifactCandidate as gamCandidate} from '../runtime-3401/artifact-candidate.mjs';
import {descriptor as nativeDescriptor} from '../../.generated/runtime-333-manifest.mjs';
import {buildArtifactCandidate as nativeCandidate} from '../runtime-333/artifact-candidate.mjs';
import {assertPinnedRuntime,pinRuntime,validateRuntimeDescriptor} from '../runtime/version-pin.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {previewInput,compilationInput3412,bindNativeVersion3412} from './snapshot.mjs';
import {reprofileRuntime3412,compileRuntime3412} from './compiler.mjs';
import {prebidRequirements} from './prebid-requirements.mjs';
import {mintVerifiedBootstrap3412,verifiedBootstrapMetadata3412,restoreSdkLeaseSource3412} from './native-bootstrap.mjs';
import {reservationStyles3412,stickyStyles3412} from './styles.mjs';
import {escapeHtml} from '../../shared/gam/ad-unit-code.mjs';
import {createInactiveCandidate3412} from './inactive.mjs';
import {publisherIntegrationCsv} from '../../shared/publisher-compatibility/package-profile.mjs';
const encode=value=>new TextEncoder().encode(value),decode=value=>new TextDecoder().decode(value);
export function runtimeReadme3412(descriptor,enabled,projection){
  return ['Universal HTML 3.41.2','Runtime: '+descriptor.version,'Source SHA-256: '+descriptor.codeSha256,'',
    enabled?'GAM / AdX + Prebid. The wrapper loads the checked adjacent prebid.js after an authoritative CMP response. Do not add a separate Prebid script tag.':
      'GAM / AdX only. Prebid, bidder sync and native auction waits are disabled.',
    '', 'Installation',
    'Keep the approved CMP stub first, the wrapper second and native GPT afterwards, as shown in implementation.html. Install only one wrapper.',
    'Choose either ads.js or ads.min.js. Upload and reference that same file; never load both or keep an older wrapper running alongside it.',
    'implementation.html references ads.min.js as its single-wrapper example. To use ads.js instead, upload ads.js and change that one script reference.',
    'When replacing an older installation, remove its old wrapper and any separate prebid.js script tag. This package owns SDK loading when Prebid is enabled; GAM / AdX-only mode needs no SDK.',
    enabled?'Upload the packaged prebid.js beside the selected wrapper. Keep its bytes unchanged; the wrapper enforces the checked SDK integrity.':
      'No prebid.js file is needed for this package.',
    'Keep existing publisher HTML divs, IDs, classes and styles. div-export.csv and implementation.html are examples, not additional containers to paste into an existing page.',
    'Use the saved GAM paths and authored container mappings in config.json and publisher-integration.csv. Size maps and configured request sizes remain authoritative.',
    'Reserved-height and Sticky styles are injected by the wrapper. Empty zero-width containers can recover when usable layout space becomes available; hidden or intentionally clipped containers stay inactive.',
    'Duplicated publisher IDs use the selected visible copy. An old responsive copy is retired before a replacement becomes active. Optional layout policies and centering are configured per logical ad unit.',
    'Set adsKeywords, articleTags or tags before the wrapper, according to the saved publisher targeting settings. Existing targeting and article tag formatting follow that configuration.',
    '', 'CMP and recovery',
    'The approved CMP must report a completed decision. Missing CMP, unknown scope, errors and timeout never grant permission. No consent is fabricated, overwritten or deleted.',
    'Recover mode can resume a late current CMP decision. A witnessed initial TCF stub may hand its listeners to the full CMP only when the real decisions agree. Later API replacement requires a page reload; native libraries can retain older consent.',
    'Review window.__AD_CMP.snapshot() for current CMP state. The diagnostic threshold reports stalled loading; it does not authorize serving or enable a regional bypass.',
    '', 'Loading, refresh and Sticky',
    'Automatic BTF loading uses the selected version visibility threshold when no explicit lazy rule is saved. Saved per-unit and ATF/BTF loading rules keep their configured distances.',
    enabled?'Automatic refresh checks each position before the native auction and again after it, immediately before the GAM request. Tab changes, lost visibility, changed consent and a closed Sticky cancel that position without consuming refresh or cached-bid counters.':
      'Automatic refresh checks each position immediately before the GAM request. Tab changes, lost visibility, changed consent and a closed Sticky cancel that position without consuming refresh counters.',
    'Eligible peer positions continue when another position is cancelled. Refresh campaign and advertiser exclusions remain effective.',
    'Sticky pauses while the page is in the background even when all other display refresh is disabled. Its initial load and refresh follow its own saved settings.',
    'The refresh batch window adds grouping time only. Adaptive lazy distances, refresh thresholds and revenue settings remain configurable for controlled A/B testing.',
    'Review window.__AD_REVENUE.snapshot() for local loading and refresh diagnostics. Calling a snapshot never requests an ad. Use gam-reporting.json for the existing reporting keys; diagnostics are not revenue or impression proof.',
    ...(projection!=='gam-only'?['', 'Container identity',
      'Authored publisher HTML divs and their IDs remain the host containers. GPT'+(enabled?' and Prebid':'')+' use unique native child IDs (ad-slot-3412-N) inside those hosts, separate from saved logical placement codes and authored DOM IDs. N may change with responsive container ownership and creation order.',
      'GAM paths, size maps and saved targeting remain mapped to logical placements. Use publisher-integration.csv to relate authored containers and those placements. Native child IDs are not replacement HTML divs to install.']:[]),
    ...(enabled?['', 'Prebid delivery and SSP reporting',
      'If the owned SDK takes longer than three seconds, the current request can continue through GAM subject to CMP. A later verified completion can serve a future eligible auction; it does not replay the request or load a second SDK.',
      'No valid eligible bid means GAM / AdX delivery subject to the CMP decision. Price buckets, currency, deal targeting, user IDs, SChain, floors, bidder rules and overrides follow the saved checked native profile.',
      'SSPs that report adUnitCode, OpenX divid or PubMatic pbcode may therefore show these native child IDs. Stable configured GPID, adserver.adslot, GAM paths and position targeting retain the saved placement mapping. Use publisher-integration.csv to relate authored containers to logical placements.']:[]),
    '', 'Saved settings and scope',
    'Requested preferences remain saved in Tessera. config.json contains the effective mode and can retain disabled bidder-rule or floor values with enabled:false; those inactive values do not enable demand.',
    projection==='gam-only'?'This GAM-only package uses the qualified 3.40.1 serving path with the new selected version identity.':
      'This package uses the shared native-container path for its selected HTML features.',
    'Generating this package changes no active script, publisher configuration or previously generated package. Synthetic tests do not prove GAM fill, campaign matching, SSP acceptance or Page RPM.',''].join('\n');
}
/** The catalog supplies its authoritative source descriptor, never user JSON. */
export function createArtifactBuilder3412(authoritativeDescriptor){
  const descriptor=validateRuntimeDescriptor(authoritativeDescriptor);
  if(descriptor.id!=='ad-runtime-3.41.2'||descriptor.version!=='3.41.2')throw Error('Register universal HTML 3.41.2.');
  return async function buildArtifactCandidate(args){
    assertPinnedRuntime(args.pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview','dual-mode-html']});
    const snapshot=structuredClone(args.snapshot),input=previewInput(snapshot,descriptor,args.buildTimestamp,args.takeOver,args.countryTarget),value=compilationInput3412(input);
    if(value.inactive)return createInactiveCandidate3412({...args,snapshot},input);
    const ordinary=value.mode.projection==='gam-only',enabled=value.mode.effectivePrebid;
    let token=null,bootstrap=null;
    const prebid=args.prebid==null?null:{bytes:args.prebid.bytes.slice(0),report:structuredClone(args.prebid.report)};
    if(enabled){
      bindNativeVersion3412(input,prebid?.report?.build?.version);
      const requirements=prebidRequirements(input,undefined,prebid?.report?.build?.version);
      token=await mintVerifiedBootstrap3412(input,prebid,requirements);bootstrap=verifiedBootstrapMetadata3412(input,token);
    }else if(prebid!==null)throw Error('Do not attach a Prebid artifact to a GAM-only bundle.');
    const packageSnapshot=structuredClone(value.parentSnapshot);
    if(!enabled){packageSnapshot.bidders=[];packageSnapshot.overrides=[];packageSnapshot.prebidBuilds=[];}
    const candidate=ordinary?await gamCandidate({...args,snapshot:value.snapshot,pin:pinRuntime(gamDescriptor,{allowPreview:true})}):
      await nativeCandidate({...args,snapshot:packageSnapshot,prebid,pin:pinRuntime(nativeDescriptor,{allowPreview:true})});
    const {files,manifest}=candidate;
    const generated=ordinary?{adsJs:reprofileRuntime3412(decode(files['ads.js'])),patches:manifest.patches}:compileRuntime3412(input,token);
    const js=await finalizeJavaScript(generated.adsJs,{cleanComments:value.config.runtimeControls?.output?.cleanComments??true});
    if(enabled){js.adsJs=restoreSdkLeaseSource3412(js.adsJs);js.adsMinJs=restoreSdkLeaseSource3412(js.adsMinJs);}
    files['ads.js']=encode(js.adsJs);files['ads.min.js']=encode(js.adsMinJs);
    const config=JSON.parse(decode(files['config.json']));
    Object.assign(config,{runtime:args.pin,nativeBootstrap:bootstrap});config.core.generatorProfileId=descriptor.id;
    if(!ordinary){
      const publicBindings=Object.fromEntries(Object.values(input.publisherBindings).map(row=>[row.domId,row]));
      Object.assign(config,{containerRecovery:input.containerRecovery,layoutPolicies:input.layoutPolicies,publisherCompatibility:input.publisherCompatibility,
        publisherBindings:publicBindings,consentLifecycle:input.consentLifecycle,revenueOptimization:input.revenueOptimization,countrySignal:input.countrySignal});
      files['min-height.css']=encode(reservationStyles3412(input));files['sticky.css']=encode(stickyStyles3412(input)||'/* Sticky is disabled. */\n');
      const csv=value=>'"'+String(value??'').replace(/"/g,'""')+'"';
      files['publisher-integration.csv']=encode(publisherIntegrationCsv(publicBindings));
      const units=input.core.explicitUnits.filter(unit=>unit.id!==input.overlay?.code&&unit.id!==input.options.sticky.bottomAdUnitId);
      const div=unit=>'<div id="'+escapeHtml(input.publisherBindings[unit.id].domId)+'" class="wrapperAd'+(unit.type==='BTF'?' lazyAd':'')+'"></div>';
      files['div-export.csv']=encode(['ad_unit,type,html',...units.map(unit=>[unit.id,unit.type,div(unit)].map(csv).join(','))].join('\n')+'\n');
      files['implementation.html']=encode('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Universal HTML 3.41.2</title></head><body>\n<!-- Keep the approved CMP stub before this wrapper. Existing authored containers remain unchanged; these are examples. Install only one wrapper. -->\n'+units.map(div).join('\n')+'\n<script src="./ads.min.js"></script>\n<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>\n</body></html>\n');
      if(!enabled)delete files['deals-plan.json'];
    }
    files['config.json']=encode(JSON.stringify(config,null,2)+'\n');
    files['implementation.html']=encode(decode(files['implementation.html']).replace(/<title>[^<]*<\/title>/,'<title>Universal HTML 3.41.2</title>'));
    files['README.txt']=encode(runtimeReadme3412(descriptor,enabled,value.mode.projection));
    Object.assign(manifest,{runtime:args.pin,configHash:await digest(value.originalSnapshot),mode:value.mode,nativeBootstrap:bootstrap,minifier:js.minifier});
    manifest.patches=[...generated.patches,'3.41.2: explicit dual-mode HTML profile; native preferences retained privately'];
    manifest.files={};
    for(const[name,bytes]of Object.entries(files))if(name!=='manifest.json')manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
    files['manifest.json']=encode(JSON.stringify(manifest,null,2)+'\n');
    return candidate;
  };
}
