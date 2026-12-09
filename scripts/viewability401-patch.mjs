/** Separate opt-in source patch; released sources and packages remain immutable. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

export const VIEWABILITY401_VARIANT = 'ad-viewability-1';
export const VIEWABILITY401_UPSTREAM = Object.freeze({version:'11.34.0',commit:'195e0c6069928ed906bde550cb4e4183d1dc8474',lockSha256:'077338389169c8834d5bd1dedacd92094fb3b0e05a1c54fb4de7ffaa4b7d02d9'});
// The display source deliberately starts AFTER the separately proven observer patch.
export const VIEWABILITY401_BEFORE = Object.freeze({
  'src/adRendering.ts':'e066ac83443da4196aff9427b1eb4ea4a91d3e3f8ae70368c287785964181be5',
  'creative/renderers/display/renderer.js':'c1cba10b9a44edef8a8e82ddd0df362dc18d8421d7af8f920d1678829fb4a8bc',
  'modules/tcfControl.ts':'350f6c5957799e33934f5c6099aec82db8b164bc4ee8f13aa8ec64a8dd2f799a',
});
export const viewability401Sha = value => createHash('sha256').update(value).digest('hex');

function once(source,before,after,name) {
  assert.equal(source.split(before).length,2,`Ambiguous native viewability insertion: ${name}`);
  return source.replace(before,()=>after);
}

export function viewability401PatchedSource(name,source) {
  assert.equal(viewability401Sha(source),VIEWABILITY401_BEFORE[name],`Unexpected native source: ${name}`);
  if(name === 'src/adRendering.ts') {
    source=once(source,"import { getCreativeRenderer } from './creativeRenderers.js';\n",
      "import { getCreativeRenderer } from './creativeRenderers.js';\nimport { beginAdViewabilityRender, adViewabilityFrameCreated, adViewabilityCommentCreated } from '../libraries/adViewability401/lifecycle.js';\n",name);
    source=once(source,'  function renderFn(adData) {\n',
      "  function renderFn(adData) {\n    const adViewabilityRender = !legacyRender && !adData.instl && bid?.mediaType === 'banner'\n      ? beginAdViewabilityRender(doc, bid, bid.adId) : null;\n",name);
    source=once(source,"    insertElement(creativeComment, doc, 'html');\n",
      "    insertElement(creativeComment, doc, 'html');\n    if (adViewabilityRender) adViewabilityCommentCreated(adViewabilityRender, creativeComment);\n",name);
    return once(source,'        mkFrame: createIframe,\n',
      '        mkFrame: createIframe,\n        adViewabilityFrame: adViewabilityRender ? (frame) => adViewabilityFrameCreated(adViewabilityRender, frame) : undefined,\n',name);
  }
  if(name === 'creative/renderers/display/renderer.js') {
    source=once(source,'{ mkFrame, sendMessage }, win)', '{ mkFrame, sendMessage, adViewabilityFrame }, win)',name);
    return once(source,'    doc.body.appendChild(mkFrame(doc, attrs));',
      "    const adViewabilityCreativeFrame = mkFrame(doc, attrs);\n    doc.body.appendChild(adViewabilityCreativeFrame);\n    if (typeof adViewabilityFrame === 'function') adViewabilityFrame(adViewabilityCreativeFrame);",name);
  }
  if(name === 'modules/tcfControl.ts') {
    return once(source,'export function uninstall() {\n',
      "// Read-only optional feedback guard; never changes native enforcement.\nexport function adViewabilityTcfInstalled() {\n  return hooksAdded && RULE_HANDLES.length > 0 && ACTIVE_RULES.purpose[7] != null;\n}\n\nexport function uninstall() {\n",name);
  }
  throw new Error('Unsupported native source patch.');
}

/** Validate every source before writing any; repeated application is refused. */
export async function applyViewability401Patch(upstream) {
  const changes=[];
  for(const [name,beforeSha256] of Object.entries(VIEWABILITY401_BEFORE)) {
    const before=await readFile(resolve(upstream,name),'utf8');
    const after=viewability401PatchedSource(name,before);
    changes.push({name,beforeSha256,afterSha256:viewability401Sha(after),after});
  }
  for(const {name,after} of changes) await writeFile(resolve(upstream,name),after);
  return changes.map(({name,beforeSha256,afterSha256})=>({name,beforeSha256,afterSha256}));
}

export function viewability401Modules(profile) {
  assert(profile && typeof profile === 'object' && !Array.isArray(profile),'Use an explicit complete module profile.');
  assert.equal(profile.version,VIEWABILITY401_UPSTREAM.version,'This checked build supports explicit Prebid 11.34.0 only; no implicit upgrade.');
  assert(Array.isArray(profile.modules) && profile.modules.length>0 && profile.modules.length<=1000 &&
    profile.modules.every(name=>typeof name==='string' && /^[A-Za-z0-9][A-Za-z0-9_]{0,119}$/.test(name)), 'Invalid complete module profile.');
  assert(!profile.modules.includes('bidViewability') && !profile.modules.includes('bidViewabilityIO'),'Conflicting stock viewability modules are never silently dropped; use a new explicit profile.');
  assert(!profile.modules.includes('viewability401Qa') && !profile.modules.includes('contextualAuditRtdProvider'),'Synthetic audit modules cannot enter the production profile.');
  const modules=[...new Set([...profile.modules,'adViewability'])].sort();
  for(const name of ['consentManagementTcf','tcfControl','allowActivities']) assert(modules.includes(name),`The reviewed native build requires ${name}.`);
  return modules;
}
