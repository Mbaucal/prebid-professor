import {descriptor} from '../../.generated/runtime-3374-manifest.mjs';
import {assertPinnedRuntime} from '../runtime/version-pin.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
import {publisherStickyStyles as stickyStyles} from './snapshot.mjs';
import {previewInput} from './snapshot.mjs';
import {compileRuntime3374} from './compiler.mjs';
const text=new TextEncoder(),csv=value=>'"'+String(value??'').replace(/"/g,'""')+'"';

/** A reviewable package only. This function performs no storage or hosted writes. */
export async function buildArtifactCandidate({snapshot,takeOver={enabled:false},pin,buildTimestamp,prebid=null,countryTarget='main'}){
  assertPinnedRuntime(pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview']});
  if(prebid!==null)throw Error('Container recovery 3.37.4 is GAM / AdX only; do not attach Prebid.');
  const input=previewInput(snapshot,descriptor,buildTimestamp,takeOver,countryTarget);
  const config=JSON.parse(snapshot.config.config_json),cleanComments=config.runtimeControls?.output?.cleanComments??true;
  if(typeof cleanComments!=='boolean')throw Error('Output cleanComments must be a boolean.');
  const generated=compileRuntime3374(input),js=await finalizeJavaScript(generated.adsJs,{cleanComments});
  const files=Object.create(null),bindings=Object.values(input.publisherBindings),stickyCss=stickyStyles(input.options.sticky.bottomAdUnitId);
  files['ads.js']=text.encode(js.adsJs);files['ads.min.js']=text.encode(js.adsMinJs);
  files['min-height.css']=text.encode(input.conditionalCss);files['sticky.css']=text.encode(stickyCss||'/* Sticky is disabled. */\n');
  files['config.json']=text.encode(JSON.stringify({schemaVersion:1,siteId:snapshot.site.id,runtime:pin,
    ...input,output:{cleanComments},prebidBuild:null},null,2)+'\n');
  files['publisher-integration.csv']=text.encode(['ad_unit,div_id,gam_path,position',...bindings.map(row=>[row.code,row.domId,row.gamPath,row.position].map(csv).join(','))].join('\n')+'\n');
  const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const divs=bindings.map(row=>`<div id="${escape(row.domId)}" class="wrapperAd"></div>`);
  files['div-export.csv']=text.encode(['ad_unit,type,html',...bindings.map((row,index)=>[row.code,snapshot.units.find(unit=>unit.code===row.code)?.type,divs[index]].map(csv).join(','))].join('\n')+'\n');
  files['implementation.html']=text.encode(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Container recovery 3.37.4</title></head><body>
<!-- Existing publisher containers can remain as they are. These divs are an example, not extra containers to paste into an existing page. Keep the approved publisher CMP. Replace the previous wrapper; never run both wrappers. Placeholder and Sticky styles are injected by ads.js. -->
${divs.join('\n')}
<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>
<script defer src="./ads.min.js"></script></body></html>\n`);
  const buckets=input.publisherCompatibility.enabled&&input.publisherCompatibility.legacyRefreshBucket?['initial','1','2','3','4_5','6_10','11_20','21_plus']:['initial','r1_3','r4_plus'];
  files['gam-reporting.json']=text.encode(JSON.stringify({schemaVersion:1,scope:'slot',keys:{position:{meaning:'Saved publisher position value, set immediately before each native request.'},refresh_count:{meaning:'Number of preceding successful native sends for this GPT slot.'},refresh_bucket:{values:buckets}},limitations:['No Prebid auctions or bidder-result targeting. GAM serving and revenue require publisher acceptance testing.']},null,2)+'\n');
  files['README.txt']=text.encode(`Container recovery 3.37.4\nSite: ${snapshot.site.domain}\nGAM / AdX only. Prebid, bidder sync, currency fetches and GEO lookup are disabled.\n\nUse the saved container and GAM mappings in config.json and publisher-integration.csv. Existing publisher IDs, classes and styles remain in place. Keep the approved publisher CMP and replace the previous wrapper rather than running both. Reserved-height and Sticky styles are injected by ads.js.\n\nGeneric container recovery is enabled by default for this version on any site, independently of publisher compatibility. Existing empty containers can become eligible when their layout has usable space. Hidden and intentionally clipped containers remain inactive. The wrapper rechecks layout changes and owns one native GPT slot for each selected visible container. It destroys an old responsive copy before activating another, and ignores callbacks from replaced slots. It does not create placements absent from the publisher page.\n\nOptional layout policies are off by default. Configure them per logical ad unit using Container layout under Runtime controls. Selecting this version does not copy layout adjustments from older publisher integrations. Available-space policies can constrain requested numeric sizes to measured clipping and width limits, with optional carrier anchoring. Content-alignment policies use an explicitly selected ancestor and measured reference width; they preserve and restore the publisher's original margin. Rules can be used on any publisher and do not infer a domain, GAM path or placement name.\n\nPublisher compatibility remains optional. When enabled, saved physical DIV mappings, GAM paths, position targeting, lexical adsKeywords support and refresh buckets are retained. Duplicated IDs remain on the publisher page; GPT receives a unique child in the active copy. Refresh counters belong to each native slot instance.\n\nThe approved CMP must report a completed decision. Missing CMP, unknown scope, errors and timeout never grant consent. Refresh, lazy loading, minimum heights and size maps follow the saved configuration.\n\nThis package is a reviewable candidate, not a publisher deployment. Synthetic tests do not prove GAM fill, campaign matching, SSP acceptance or revenue.\n`);
  const manifest={schemaVersion:1,kind:'builtin-runtime-candidate',completeRelease:false,siteId:snapshot.site.id,buildTimestamp,
    configHash:await digest(snapshot),runtime:pin,prebidBuild:null,minifier:js.minifier,patches:generated.patches,
    warnings:[...generated.warnings,'Publisher serving and revenue have not been verified.'],files:{}};
  for(const[name,bytes]of Object.entries(files))manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
  files['manifest.json']=text.encode(JSON.stringify(manifest,null,2)+'\n');
  return {manifest,files};
}
