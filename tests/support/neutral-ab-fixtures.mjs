import {createHash} from 'node:crypto';
import {syntheticDraft} from './ab-synthetic-drafts.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {finalizeJavaScript} from '../../worker/runtime/artifact-minifier.mjs';
import {PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE} from '../../shared/runtime-branding/public-contract-v1.mjs';
const encode=new TextEncoder(),decode=new TextDecoder(),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const NEUTRAL_SITE='neutral-site';
const site=NEUTRAL_SITE;
export async function neutralDraft({label='A',script='',helper=PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE,third='if(existingAdRuntime(window))return;',publisher={}}={}){
  const draft=await syntheticDraft({siteId:site,note:label});
  const js=`(function(){'use strict';if(window.__AD_RUNTIME_STARTED||existingAdRuntime(window))return;window.__AD_RUNTIME_STARTED={siteId:${JSON.stringify(site)},version:'20261207_120000'};${third}${helper}\nwindow.arm=${JSON.stringify(label)};${script}})();`;
  const finalized=await finalizeJavaScript(js);
  draft.files['ads.js']=encode.encode(finalized.adsJs);draft.files['ads.min.js']=encode.encode(finalized.adsMinJs);
  const runtime={schemaVersion:1,configSchemaVersion:1,runtimeId:'ad-runtime-3.30.0',runtimeVersion:'3.30.0',runtimeSha256:hash(draft.files['ads.min.js']),capabilities:['neutral-publisher-output']};
  const config=JSON.parse(decode.decode(draft.files['config.json']));Object.assign(config,{runtime,publisher});draft.files['config.json']=encode.encode(JSON.stringify(config));
  const manifest=JSON.parse(decode.decode(draft.files['manifest.json']));manifest.runtime=runtime;manifest.configHash=hash(draft.files['config.json']);
  manifest.files=Object.fromEntries(Object.entries(draft.files).filter(([p])=>p!=='manifest.json').map(([p,b])=>[p,{byteSize:b.length,sha256:hash(b)}]));
  draft.files['manifest.json']=encode.encode(JSON.stringify(manifest));
  const {descriptor}=await describeCandidate(site,{files:draft.files});draft.release={...draft.release,id:descriptor.releaseId,runtime};return draft;
}
