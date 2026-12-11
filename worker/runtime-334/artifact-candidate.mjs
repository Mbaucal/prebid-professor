import {descriptor as rawDescriptor} from '../../.generated/runtime-334-manifest.mjs';
import {validateRuntimeDescriptor,assertPinnedRuntime} from '../runtime/version-pin.mjs';
import {sha256} from '../runtime/prebid-artifact-check.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {escapeCssId,escapeHtml} from '../../shared/gam/ad-unit-code.mjs';
import {buildIntegrationKit} from '../../shared/integration-kit/build.mjs';
import {pageRequestReportingContract} from '../runtime-327/contract.mjs';
import {previewInput} from './snapshot.mjs';
import {compileRuntime334} from './compiler.mjs';
import {managedReadme} from './readme.mjs';

const descriptor=validateRuntimeDescriptor(rawDescriptor),encode=new TextEncoder();
export async function buildArtifactCandidate({snapshot,takeOver={enabled:false},pin,buildTimestamp,prebid=null}){
  assertPinnedRuntime(pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview','managed-display','keyword-gam-control']});
  if(prebid!==null)throw Error('Do not attach Prebid to the managed GAM-only pilot.');
  const input=previewInput(snapshot,descriptor,buildTimestamp,takeOver);
  const config=JSON.parse(snapshot.config.config_json),cleanComments=config.runtimeControls?.output?.cleanComments??true;
  const generated=compileRuntime334(input),js=await finalizeJavaScript(generated.adsJs,{cleanComments});
  const files=Object.create(null);
  files['ads.js']=encode.encode(js.adsJs);files['ads.min.js']=encode.encode(js.adsMinJs);
  files['config.json']=encode.encode(JSON.stringify({schemaVersion:1,siteId:snapshot.site.id,runtime:pin,core:input.core,options:input.options,managedDisplay:input.managedDisplay,integrationKitFormat:input.integrationKitFormat,output:{cleanComments},prebidBuild:null},null,2)+'\n');
  const css=[];
  for(const unit of input.managedDisplay.units){
    for(const row of unit.sizeMap){const heights=row.sizes.map(size=>size[1]);css.push(`@media (min-width:${row.viewport[0]}px) and (min-height:${row.viewport[1]}px){${escapeCssId(unit.id)}{min-height:${heights.length?Math.max(...heights):0}px;}}`);}
  }
  files['min-height.css']=encode.encode(css.join('\n')+'\n');
  files['sticky.css']=encode.encode('/* Managed ordinary display does not enable Sticky. */\n');
  files['README.txt']=encode.encode(managedReadme(input));
  files['gam-reporting.json']=encode.encode(JSON.stringify({...pageRequestReportingContract,managedDisplay:{refresh:['refresh_count','refresh_bucket','refresh_interval','refresh_policy'],timing:['aq_first_request','aq_consent_wait'],prebid:false,documentMarkerNeverResetsOnRoute:true}},null,2)+'\n');
  Object.assign(files,buildIntegrationKit({format:input.integrationKitFormat,units:input.managedDisplay.units.map(unit=>({id:unit.id})),siteName:snapshot.site.name}));
  const ids=input.managedDisplay.units.map(unit=>unit.id),literal=value=>JSON.stringify(value).replace(/</g,'\\u003c');
  files['implementation.html']=encode.encode(`<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Managed display preview — ${escapeHtml(snapshot.site.name)}</title>\n<link rel="stylesheet" href="./min-height.css">\n<!-- Load the publisher's approved CMP first. Use this preview OR the production React/HTML integration, never both. -->\n</head><body>\n${ids.map(id=>`<div id="${escapeHtml(id)}" class="wrapperAd"></div>`).join('\n')}\n<script type="module">\nimport {loadAdRuntime} from './integration/shared/ad-runtime-loader.js';\nconst api=await loadAdRuntime({runtimeUrl:new URL('./ads.js',import.meta.url).href});\nconst page=api.beginPage({key:'initial-preview',keywords:{},signalsReady:false});\nconst slots=${literal(ids)}.map(id=>api.registerSlot(page,{id,element:document.getElementById(id)}));\n// The host must explicitly declare its business signals ready; this is not CMP consent.\nwindow.updatePublisherAdSignals=({keywords,signalsReady})=>api.setSignals(page,{keywords,signalsReady});\nwindow.addEventListener('pagehide',event=>{if(event.persisted)return;slots.forEach(slot=>api.disposeSlot(slot));api.disposePage(page);});\n</script>\n</body></html>\n`);
  const csv=value=>`"${String(value).replace(/"/g,'""')}"`;
  files['div-export.csv']=encode.encode(['ad_unit,type,html',...input.managedDisplay.units.map(unit=>[unit.id,unit.type,`<div id="${escapeHtml(unit.id)}" class="wrapperAd"></div>`].map(csv).join(','))].join('\n')+'\n');
  const configurationSha256=await digest({managedDisplay:input.managedDisplay,integrationKitFormat:input.integrationKitFormat});
  const manifest={schemaVersion:1,kind:'builtin-runtime-candidate',completeRelease:false,siteId:snapshot.site.id,buildTimestamp,configHash:await digest(snapshot),runtime:pin,configurationSha256,integrationKitFormat:input.integrationKitFormat,managedDisplay:true,minifier:js.minifier,patches:generated.patches,warnings:['Managed GAM-only ordinary-display pilot; integration wiring and staging validation are required.','Package creation, staging and publication are separate explicit actions.'],prebidBuild:null,files:{}};
  for(const [name,bytes]of Object.entries(files))manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
  files['manifest.json']=encode.encode(JSON.stringify(manifest,null,2)+'\n');
  return {manifest,files};
}
