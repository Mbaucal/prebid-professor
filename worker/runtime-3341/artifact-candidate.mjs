import {descriptor as rawDescriptor} from '../../.generated/runtime-3341-manifest.mjs';
import {validateRuntimeDescriptor,assertPinnedRuntime} from '../runtime/version-pin.mjs';
import {sha256} from '../runtime/prebid-artifact-check.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {escapeHtml} from '../../shared/gam/ad-unit-code.mjs';
import {managedMinHeightCss} from './styles.mjs';
import {buildIntegrationKit,buildHtmlIntegration} from '../../shared/integration-kit-v2/build.mjs';
import {pageRequestReportingContract} from '../runtime-327/contract.mjs';
import {previewInput} from './snapshot.mjs';
import {compileRuntime3341} from './compiler.mjs';
import {managedReadme} from './readme.mjs';

const descriptor=validateRuntimeDescriptor(rawDescriptor),encode=new TextEncoder();
export async function buildArtifactCandidate({snapshot,takeOver={enabled:false},pin,buildTimestamp,prebid=null}){
  assertPinnedRuntime(pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview','managed-display','keyword-gam-control']});
  if(prebid!==null)throw Error('Do not attach Prebid to the managed GAM-only pilot.');
  const input=previewInput(snapshot,descriptor,buildTimestamp,takeOver);
  const config=JSON.parse(snapshot.config.config_json),cleanComments=config.runtimeControls?.output?.cleanComments??true;
  const generated=compileRuntime3341(input),js=await finalizeJavaScript(generated.adsJs,{cleanComments});
  const files=Object.create(null);
  files['ads.js']=encode.encode(js.adsJs);files['ads.min.js']=encode.encode(js.adsMinJs);
  files['config.json']=encode.encode(JSON.stringify({schemaVersion:1,siteId:snapshot.site.id,runtime:pin,core:input.core,options:input.options,managedDisplay:input.managedDisplay,integrationKitFormat:input.integrationKitFormat,output:{cleanComments},prebidBuild:null},null,2)+'\n');
  files['min-height.css']=encode.encode(managedMinHeightCss(input.managedDisplay.units));
  files['sticky.css']=encode.encode('/* Managed ordinary display does not enable Sticky. */\n');
  files['README.txt']=encode.encode(managedReadme(input));
  files['gam-reporting.json']=encode.encode(JSON.stringify({...pageRequestReportingContract,managedDisplay:{refresh:['refresh_count','refresh_bucket','refresh_interval','refresh_policy'],timing:['aq_first_request','aq_consent_wait'],prebid:false,documentMarkerNeverResetsOnRoute:true}},null,2)+'\n');
  Object.assign(files,buildIntegrationKit({format:input.integrationKitFormat,units:input.managedDisplay.units.map(unit=>({id:unit.id})),siteName:snapshot.site.name}));
  files['implementation.html']=encode.encode(buildHtmlIntegration({units:input.managedDisplay.units.map(unit=>({id:unit.id})),siteName:snapshot.site.name,loaderImport:'./integration/shared/ad-runtime-loader.js',runtimeUrl:'./ads.js',stylesheetUrl:'./min-height.css'}));
  const csv=value=>`"${String(value).replace(/"/g,'""')}"`;
  files['div-export.csv']=encode.encode(['ad_unit,type,html',...input.managedDisplay.units.map(unit=>[unit.id,unit.type,`<div id="${escapeHtml(unit.id)}" class="wrapperAd"></div>`].map(csv).join(','))].join('\n')+'\n');
  const configurationSha256=await digest({managedDisplay:input.managedDisplay,integrationKitFormat:input.integrationKitFormat});
  const manifest={schemaVersion:1,kind:'builtin-runtime-candidate',completeRelease:false,siteId:snapshot.site.id,buildTimestamp,configHash:await digest(snapshot),runtime:pin,configurationSha256,integrationKitFormat:input.integrationKitFormat,managedDisplay:true,minifier:js.minifier,patches:generated.patches,warnings:['Managed GAM-only ordinary-display pilot; integration wiring and staging validation are required.','Package creation, staging and publication are separate explicit actions.'],prebidBuild:null,files:{}};
  for(const [name,bytes]of Object.entries(files))manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
  files['manifest.json']=encode.encode(JSON.stringify(manifest,null,2)+'\n');
  return {manifest,files};
}
