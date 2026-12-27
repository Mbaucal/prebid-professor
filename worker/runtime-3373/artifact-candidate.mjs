import {descriptor} from '../../.generated/runtime-3373-manifest.mjs';
import {assertPinnedRuntime} from '../runtime/version-pin.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
import {publisherStickyStyles as stickyStyles} from './snapshot.mjs';
import {previewInput} from './snapshot.mjs';
import {compileRuntime3373} from './compiler.mjs';
const text=new TextEncoder(),csv=value=>'"'+String(value??'').replace(/"/g,'""')+'"';

/** A reviewable package only. This function performs no storage or hosted writes. */
export async function buildArtifactCandidate({snapshot,takeOver={enabled:false},pin,buildTimestamp,prebid=null,countryTarget='main'}){
  assertPinnedRuntime(pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview']});
  if(prebid!==null)throw Error('Publisher integration 3.37.3 is GAM / AdX only; do not attach Prebid.');
  const input=previewInput(snapshot,descriptor,buildTimestamp,takeOver,countryTarget);
  const config=JSON.parse(snapshot.config.config_json),cleanComments=config.runtimeControls?.output?.cleanComments??true;
  if(typeof cleanComments!=='boolean')throw Error('Output cleanComments must be a boolean.');
  const generated=compileRuntime3373(input),js=await finalizeJavaScript(generated.adsJs,{cleanComments});
  const files=Object.create(null),bindings=Object.values(input.publisherBindings),stickyCss=stickyStyles(input.options.sticky.bottomAdUnitId);
  files['ads.js']=text.encode(js.adsJs);files['ads.min.js']=text.encode(js.adsMinJs);
  files['min-height.css']=text.encode(input.conditionalCss);files['sticky.css']=text.encode(stickyCss||'/* Sticky is disabled. */\n');
  files['config.json']=text.encode(JSON.stringify({schemaVersion:1,siteId:snapshot.site.id,runtime:pin,
    ...input,output:{cleanComments},prebidBuild:null},null,2)+'\n');
  files['publisher-integration.csv']=text.encode(['ad_unit,div_id,gam_path,position',...bindings.map(row=>[row.code,row.domId,row.gamPath,row.position].map(csv).join(','))].join('\n')+'\n');
  const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const divs=bindings.map(row=>`<div id="${escape(row.domId)}" class="wrapperAd"></div>`);
  files['div-export.csv']=text.encode(['ad_unit,type,html',...bindings.map((row,index)=>[row.code,snapshot.units.find(unit=>unit.code===row.code)?.type,divs[index]].map(csv).join(','))].join('\n')+'\n');
  files['implementation.html']=text.encode(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Publisher integration 3.37.3</title></head><body>
<!-- Existing publisher containers can remain as they are. These divs are an example, not extra containers to paste into an existing page. Keep the approved publisher CMP. Replace the previous wrapper; never run both wrappers. Placeholder and Sticky styles are injected by ads.js. -->
${divs.join('\n')}
<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>
<script defer src="./ads.min.js"></script></body></html>\n`);
  const buckets=input.publisherCompatibility.enabled&&input.publisherCompatibility.legacyRefreshBucket?['initial','1','2','3','4_5','6_10','11_20','21_plus']:['initial','r1_3','r4_plus'];
  files['gam-reporting.json']=text.encode(JSON.stringify({schemaVersion:1,scope:'slot',keys:{position:{meaning:'Saved publisher position value, set immediately before each native request.'},refresh_count:{meaning:'Number of preceding successful native sends for this GPT slot.'},refresh_bucket:{values:buckets}},limitations:['No Prebid auctions or bidder-result targeting. GAM serving and revenue require publisher acceptance testing.']},null,2)+'\n');
  files['README.txt']=text.encode(`Publisher integration 3.37.3\nSite: ${snapshot.site.domain}\nGAM / AdX only. Prebid, bidder sync, currency fetches and GEO lookup are disabled.\n\nUse the saved publisher integration mappings in config.json and publisher-integration.csv. Existing publisher IDs/classes/styles stay in place. No additional CSS link is required: the wrapper injects reserved-height and Sticky styles. Keep the publisher's approved CMP. Replace the previous wrapper rather than running both.\n\nWhen visible-only duplicate handling is selected, one visible copy is chosen in document order. Duplicated publisher IDs are preserved; GPT gets a unique child container inside the chosen copy. A responsive switch destroys the old native slot before a new one is created. Creatives are never moved between copies. Old callbacks cannot update the new slot. Request history and counters belong to each native slot instance.\n\nThe global-binding keyword option reads the existing adsKeywords lexical binding with a window fallback; it does not assign to the publisher binding. articleId/articleTags arrays use the legacy comma-separated value. Keywords are refreshed at the actual send boundary; late values do not trigger extra requests. position and refresh labels are owned at slot scope.\n\nThe approved CMP must report a completed decision. Missing CMP, unknown scope, errors and timeout never grant consent. This deliberately does not reproduce the original unconditional timeout fallback. Refresh follows saved schedules; use 30 seconds, 60% visibility and a 20-refresh cap for the Novosti migration. Branding and Citulje must have refresh explicitly disabled.\n\nFor the explicitly opted-in Novosti site, left Branding compensates only its measured narrow container while retaining publisher transforms and the original six-pixel gap. Ordinary native GPT sizes and mappings are constrained by measured available horizontal space; a fixed-size slot with no fitting format waits for space rather than requesting a clipped creative. Existing HTML, classes and minimum heights remain the publisher source of layout.\n\nThis package is a local candidate, not a publisher deployment. Synthetic checks do not prove GAM fill, campaign matching, SSP acceptance or revenue.\n`);
  const manifest={schemaVersion:1,kind:'builtin-runtime-candidate',completeRelease:false,siteId:snapshot.site.id,buildTimestamp,
    configHash:await digest(snapshot),runtime:pin,prebidBuild:null,minifier:js.minifier,patches:generated.patches,
    warnings:[...generated.warnings,'Publisher serving and revenue have not been verified.'],files:{}};
  for(const[name,bytes]of Object.entries(files))manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
  files['manifest.json']=text.encode(JSON.stringify(manifest,null,2)+'\n');
  return {manifest,files};
}
