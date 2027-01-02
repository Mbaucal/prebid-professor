import {descriptor as html3414Preview4} from '../../.generated/runtime-3414-preview4-manifest.mjs';
import {descriptor as html3414Preview3} from '../../.generated/runtime-3414-preview3-manifest.mjs';
import {descriptor as html3414Preview2} from '../../.generated/runtime-3414-preview2-manifest.mjs';
import {descriptor as html3414} from '../../.generated/runtime-3414-manifest.mjs';
import {descriptor as html3413} from '../../.generated/runtime-3413-manifest.mjs';
import {descriptor as html3412} from '../../.generated/runtime-3412-manifest.mjs';
import {descriptor as html3411} from '../../.generated/runtime-3411-manifest.mjs';
import {descriptor as opt3401} from '../../.generated/runtime-3401-manifest.mjs';
import {descriptor as opt340} from '../../.generated/runtime-340-manifest.mjs';
import {descriptor as unified339} from '../../.generated/runtime-339-manifest.mjs';
import { validateAdUnitCode } from '../../shared/gam/ad-unit-code.mjs';
import { readPackage } from './releases.mjs';
import { testPageScript } from '../../.generated/test-page-client.mjs';
import {savedReactPreview,renderReactPackageTestPage,reactSimulationCsp} from './react-test-page.mjs';
import {integrationRuntimeProfile} from '../../shared/integration-kit/profiles.mjs';
import {descriptor as cmpPublisher,fullDescriptor as cmpManaged,staticDescriptor as cmpStatic} from '../../.generated/runtime-338-manifest.mjs';
import {assertPinnedRuntime} from '../runtime/version-pin.mjs';
import {descriptor as html341} from '../../.generated/runtime-341-manifest.mjs';
import {canonicalSources} from '../../.generated/browser-canonical-source.mjs';
import {sha256} from '../runtime/prebid-artifact-check.mjs';
import {isHtml341Runtime,html341PackageInventory,assertHtml341PackageMetadata,assertHtml341NativeIntegrity} from '../../shared/runtime-html/artifact-profile.mjs';
import {isInactiveHtml341Source} from '../experiments/html341-source.mjs';

const decode = new TextDecoder('utf-8', { fatal: true });
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const json = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
function base64(bytes) {
  let result = '';
  for (let i = 0; i < bytes.length; i += 8192) result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
}
const check = (ok, message, status = 409) => { if (!ok) throw Object.assign(new Error(message), { status }); };
const cmpProfiles=[html3414Preview4,html3414Preview3,html3414Preview2,html3414,html3413,html3412,html3411,html341,opt3401,opt340,unified339,cmpPublisher,cmpManaged,cmpStatic];
const validated341 = new WeakMap();
const claims341 = runtime => [html341,html3411,html3412,html3413,html3414,html3414Preview2,html3414Preview3,html3414Preview4].some(profile=>runtime?.runtimeId===profile.id||runtime?.runtimeVersion===profile.version);
const htmlDescriptor=runtime=>[html341,html3411,html3412,html3413,html3414,html3414Preview2,html3414Preview3,html3414Preview4].find(profile=>runtime?.runtimeId===profile.id&&runtime?.runtimeVersion===profile.version);

// The route supplies lineage; saved JSON cannot choose its own validation mode.
// Copy bytes before asynchronous verification and retain an opaque receipt only
// until the synchronous renderer has consumed that exact private snapshot.
export async function verifiedPackageTestModel(files,siteId,releaseId,{sourceKind}={}) {
  const config=JSON.parse(decode.decode(files['config.json']));
  if(!claims341(config.runtime))return packageTestModel(files,siteId,releaseId);
  assertPinnedRuntime(config.runtime,htmlDescriptor(config.runtime),{configSchemaVersion:1,capabilities:['consent-lifecycle','publisher-compatibility','gam-request-reporting']});
  const manifest=JSON.parse(decode.decode(files['manifest.json']));
  const names=html341PackageInventory(config.runtime,{prebidEnabled:manifest.mode?.effectivePrebid});
  check(JSON.stringify(Object.keys(files).sort())===JSON.stringify(names),'HTML 3.41 test package file set differs.');
  const copied={};let total=0;
  for(const name of names){const value=files[name];check(value instanceof Uint8Array&&value.byteLength>0&&value.byteLength<=8388608,'HTML 3.41 test package bytes differ.');total+=value.byteLength;check(total<=12582912,'HTML 3.41 test package exceeds 12 MB.');copied[name]=value.slice();}
  const safeConfig=JSON.parse(decode.decode(copied['config.json'])),safeManifest=JSON.parse(decode.decode(copied['manifest.json']));
  assertPinnedRuntime(safeConfig.runtime,htmlDescriptor(safeConfig.runtime),{configSchemaVersion:1,capabilities:['consent-lifecycle','publisher-compatibility','gam-request-reporting']});
  const inventory=await Promise.all(names.map(async name=>({name,byteSize:copied[name].byteLength,sha256:await sha256(copied[name])})));
  assertHtml341PackageMetadata({runtime:safeConfig.runtime,manifest:safeManifest,config:safeConfig,prebidBuild:safeConfig.prebidBuild,sourceKind,inventory});
  await assertHtml341NativeIntegrity(safeManifest,copied['prebid.js']);
  const inactive=isInactiveHtml341Source(safeManifest,safeConfig);
  const receipt={};validated341.set(receipt,{files:copied,manifest:safeManifest,inactive});
  try{return packageTestModel(copied,siteId,releaseId,receipt);}finally{validated341.delete(receipt);}
}
function cmpStartup(runtime){
  if(!cmpProfiles.some(profile=>profile.id===runtime?.runtimeId||profile.version===runtime?.runtimeVersion))return false;
  const profile=cmpProfiles.find(profile=>profile.id===runtime?.runtimeId&&profile.version===runtime?.runtimeVersion);
  try{assertPinnedRuntime(runtime,profile,{configSchemaVersion:1,capabilities:['consent-lifecycle']});}
  catch{throw Object.assign(Error('The saved CMP lifecycle runtime pin does not match a registered preview source.'),{status:409});}
  return true;
}

// The authenticated HTML response has an opaque origin. Ad code cannot read the
// admin session, storage or API responses. Assets are embedded after the existing
// package reader verifies them: no public draft endpoint or auth bypass is added.
export const testPageHeaders = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'private, no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow, noarchive',
  'cross-origin-opener-policy': 'same-origin',
  'content-security-policy': "sandbox allow-scripts allow-popups; default-src 'none'; script-src 'unsafe-inline' https: data: blob:; style-src 'unsafe-inline' https: data:; img-src https: data: blob:; font-src https: data:; connect-src https:; frame-src https: data: blob:; worker-src blob:; media-src https: data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

export function packageTestModel(files, siteId, releaseId, receipt) {
  check(files['config.json'] && files['ads.min.js'] && files['min-height.css'], 'This package does not contain the required test files.');
  const config = JSON.parse(decode.decode(files['config.json']));
  const validation=receipt&&validated341.get(receipt),modern=claims341(config.runtime);
  check(!modern||(isHtml341Runtime(config.runtime)&&validation?.files===files),'HTML 3.41 test packages require verified archived bytes.');
  const mode=modern?validation.manifest.mode:null;
  check(config.siteId === siteId && config.core && Array.isArray(config.core.explicitUnits), 'Package test configuration does not match this site.');
  const units = config.core.explicitUnits;
  const inactive=!!(modern&&validation.inactive);
  check((units.length > 0||inactive) && units.length <= 500 && new Set(units.map(u => u.id)).size === units.length, 'Package positions are empty or duplicated.');
  check(units.every(u => (validateAdUnitCode(u.id).length === 0 || (typeof u.id === 'string' && /^[A-Za-z][A-Za-z0-9_:-]{100,127}$/.test(u.id))) && ['ATF','BTF'].includes(u.type)), 'Package positions are invalid.');
  check(typeof config.core.gamPath === 'string' && config.core.sizeMapsRaw && typeof config.core.sizeMapsRaw === 'object', 'Package GAM path or size maps are missing.');
  let adUnitPath = config.core.gamPath.trim();
  if (adUnitPath && !adUnitPath.startsWith('/')) adUnitPath = '/' + adUnitPath;
  if (adUnitPath && !adUnitPath.endsWith('/')) adUnitPath += '/';
  check(Boolean(config.prebidBuild) === Boolean(files['prebid.js']), 'Package Prebid dependency is inconsistent.');
  const overlay = config.adPosition?.code || (config.options?.takeOver?.enabled ? config.options.takeOver.adUnitCode : null);
  const normal = units.filter(u => u.id !== overlay);
  const sticky = [config.options?.sticky?.bottomAdUnitId, config.options?.sticky?.topAdUnitId].filter(Boolean);
  const lazyRules = config.lazyRules || {};
  const lazyFor = unit => ({enabled:unit.type === 'BTF', ...lazyRules.__DEFAULT__, ...lazyRules[unit.type === 'ATF' ? '__ATF__' : '__BTF__'], ...lazyRules[unit.id]});
  // The physical publisher DIV may differ from its GAM unit or even its root.
  // Read the archived generator binding, never the current site editor state.
  const publisherBindings = config.publisherBindings;
  check(publisherBindings === undefined || (publisherBindings && typeof publisherBindings === 'object' && !Array.isArray(publisherBindings)),
    'Package publisher GAM mapping is invalid.');
  const bindingFor = unit => {
    if(!modern)return null;
    const matches=Object.entries(publisherBindings).filter(([dom,binding])=>mode.projection==='gam-only'?dom===unit.id:binding?.code===unit.id);
    const [dom,binding]=matches.length===1?matches[0]:[],logical=mode.projection==='gam-only'?binding?.code:unit.id;
    check(binding&&typeof logical==='string'&&validateAdUnitCode(logical).length===0&&binding.code===logical&&
      binding.domId===dom&&typeof binding.domId==='string'&&binding.domId.length>0&&binding.domId.length<=256&&!/[\u0000-\u0020\u007f]/.test(binding.domId)&&
      (mode.projection!=='gam-only'||binding.domId===unit.id)&&typeof binding.gamPath==='string'&&binding.gamPath.startsWith('/')&&binding.gamPath.length>1,
      'Package publisher GAM mapping is invalid.');
    return binding;
  };
  const expectedGamPath = unit => {
    if(modern)return bindingFor(unit).gamPath;
    if (!Object.hasOwn(publisherBindings || {},unit.id)) return adUnitPath + unit.id;
    const binding = publisherBindings[unit.id];
    check(binding && binding.domId === unit.id && typeof binding.gamPath === 'string' && binding.gamPath.startsWith('/') && binding.gamPath.length > 1,
      'Package publisher GAM mapping is invalid.');
    return binding.gamPath;
  };
  const cmpLifecycleStartup=cmpStartup(config.runtime);
  const integrationProfile=integrationRuntimeProfile(config.runtime),managedDisplay=integrationProfile!==null;
  const reactPreview=savedReactPreview(files,managedDisplay,integrationProfile?.kitVersion,config.runtime);
  let prebidAsset=null;
  if(files['prebid.js']){
    const manifest=files['manifest.json']?JSON.parse(decode.decode(files['manifest.json'])):null,sha256=manifest?.files?.['prebid.js']?.sha256||config.prebidBuild?.sha256;
    prebidAsset={version:config.prebidBuild.version,sha256:typeof sha256==='string'&&/^[a-f0-9]{64}$/.test(sha256)?sha256:null,byteSize:files['prebid.js'].byteLength};
  }
  const renderedUnits=normal.map(u => ({id:modern?bindingFor(u).code:u.id,...(modern?{logicalId:bindingFor(u).code,domId:bindingFor(u).domId}:{}),expectedGamPath:expectedGamPath(u),type:u.type,sizes:u.sizes||[],sizeMapName:u.sizeMapName,sticky:sticky.includes(u.id),lazy:managedDisplay?config.managedDisplay?.units?.find(unit=>unit.id===u.id)?.lazy||lazyFor(u):lazyFor(u)}));
  check(!modern||new Set(renderedUnits.map(unit=>unit.id)).size===renderedUnits.length&&new Set(renderedUnits.map(unit=>unit.domId)).size===renderedUnits.length,'Package publisher GAM mapping is ambiguous.');
  return {
    siteId, releaseId, runtimeVersion: config.runtime?.runtimeVersion || 'Unknown',
    ...(modern?{html341:true,runtimeId:config.runtime.runtimeId,mode,inactive,nativeBootstrap:mode.effectivePrebid?config.nativeBootstrap:null}:{}),
    ...(cmpLifecycleStartup?{cmpLifecycleStartup:true}:{}),
    ...(managedDisplay ? {managedDisplay:true} : {}),
    ...(reactPreview ? {reactPreview} : {}),
    ...(reactPreview ? {previewPolicy:{keywordGate:config.keywordGate||config.managedDisplay?.keywordGate||{enabled:false,key:'',values:[],pauseRefresh:true}}} : {}),
    ...(reactPreview&&prebidAsset ? {prebidAsset} : {}),
    adUnitPath, units:renderedUnits,
    maps: config.core.sizeMapsRaw, overlay, prebidVersion: config.prebidBuild?.version || null,
    assets: {ads:base64(files['ads.min.js']), css:base64(files['min-height.css']), stickyCss:files['sticky.css'] ? base64(files['sticky.css']) : null, prebid:files['prebid.js'] ? base64(files['prebid.js']) : null},
  };
}

export function renderPackageTestPage(model) {
  const container = u => `<div id="${escape(u.domId||u.id)}" class="wrapperAd${u.type === 'BTF' ? ' lazyAd' : ''}"></div>`;
  let nativeFactory='';
  if(model.nativeBootstrap){
    const suffix=model.runtimeId===html3414Preview4.id?'3414Preview4':model.runtimeId===html3414Preview3.id?'3414Preview3':model.runtimeId===html3414Preview2.id?'3414Preview2':model.runtimeId===html3414.id?'3414':model.runtimeId===html3413.id?'3413':model.runtimeId===html3412.id?'3412':model.runtimeId===html3411.id?'3411':'341';
    const sourceSuffix=['3413','3414','3414Preview2','3414Preview3','3414Preview4'].includes(suffix)?'3412':suffix;
    const source=canonicalSources['worker/runtime-'+sourceSuffix+'/browser-sdk-lease.mjs']?.['createSdkLease'+sourceSuffix];
    check(typeof source==='string'&&!/<\/script/i.test(source),'The registered HTML 3.41 test-page SDK source is unavailable.');
    nativeFactory="<script>Object.defineProperty(window,'__AD_PREVIEW_SDK_FACTORY_"+suffix+"',{value:("+source+"),writable:false,configurable:false});</script>";
  }
  const cards = model.units.map(u => `<article class="slot-card" data-slot-card="${escape(u.id)}"><div class="slot-title"><strong>${escape(u.id)}</strong><small data-slot-state="${escape(u.id)}">Waiting</small></div>${u.sticky ? '<p class="muted">Sticky is attached directly to the page. Its saved CSS controls its screen position.</p>' : container(u)}</article>`).join('\n');
  const sticky = model.units.filter(u => u.sticky);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tessera · ${escape(model.siteId)} · Test page</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f2f5f7;color:#243945;font:15px/1.5 system-ui,sans-serif}header{background:#163e3d;color:#fff;padding:26px max(18px,calc((100vw - 1280px)/2))}h1{font-size:30px;margin:4px 0}h2{font-size:20px;margin:0 0 8px}header p{margin:6px 0;color:#c8e0dd}main{max-width:1320px;margin:auto;padding:20px}.panel,.metric,.slot-card{background:#fff;border:1px solid #dce5e7;border-radius:10px;padding:18px;margin-bottom:18px}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.metric strong{display:block;font-size:28px}.muted,small{color:#617582}.actions,.statuses{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.statuses{margin-bottom:14px}button{font:inherit;padding:9px 14px;border-radius:7px;border:1px solid #cfdcde;background:#fff;cursor:pointer;color:#20443f}button.primary{background:#08795f;color:white;border-color:#08795f}button:disabled{opacity:.5;cursor:default}.pill{display:inline-block;padding:3px 8px;background:#eaf0f3;border-radius:5px;font-size:12px}.ok{background:#dff3e9;color:#006647}.wait{background:#fff0cc;color:#785409}.bad{background:#ffe0e6;color:#a12438}.table-scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:13px;text-align:left}td,th{padding:10px;border-bottom:1px solid #e4ebee;vertical-align:top}th{color:#617582;background:#f6f8f9}.sizes{min-width:190px;max-width:360px;font-size:12px}.slot-title{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}.slot-card{scroll-margin-top:12px}.float{position:fixed;right:12px;bottom:12px;z-index:1000;display:flex;gap:8px}.float button{box-shadow:0 2px 14px #0002}pre{white-space:pre-wrap;word-break:break-word;max-height:280px;overflow:auto;font-size:12px}textarea{width:100%;min-height:160px}a{color:#08795f}summary{cursor:pointer}footer{margin:24px 0 90px;color:#617582;font-size:13px}@media(max-width:700px){main{padding:12px}.metrics{grid-template-columns:repeat(2,1fr);gap:8px}.metric,.panel,.slot-card{padding:12px}.metric{margin-bottom:4px}h1{font-size:25px}}
footer,code{overflow-wrap:anywhere}.statuses [hidden]{display:none}.manual-consent-choice{display:flex;align-items:flex-start;gap:8px;margin:0 0 14px}.manual-consent-choice input{margin-top:5px;flex:none}.manual-consent-warning{padding:12px;border-radius:7px}
[data-slot-card] .wrapperAd{outline:1px dashed #8ba8a2;background:repeating-linear-gradient(135deg,#f1f8f5,#f1f8f5 10px,#e8f1ee 10px,#e8f1ee 20px);margin-inline:auto}.sticky-state{margin:16px 0}.sticky-state p{margin:8px 0}.sticky-state code{font-size:12px}
</style></head><body>
<header><small style="color:#b5d7d0">TESSERA / ${escape(model.siteId)} / TEST PAGE</small><h1>Check your saved ad positions</h1><p>Original saved package · script ${escape(model.runtimeVersion)} · ${model.prebidVersion ? 'Prebid ' + escape(model.prebidVersion) : 'GAM / AdX only'}</p></header>
<main data-manual-gam-test-page>${model.reactPreview?'<nav class="panel actions" aria-label="Test page view"><strong>HTML test</strong><a href="?view=react">Open React test</a></nav>':''}<section class="metrics"><div class="metric"><span class="muted">DIVs present</span><strong data-metric="dom">—</strong></div><div class="metric"><span class="muted">GPT slots registered</span><strong data-metric="gpt">—</strong></div><div class="metric"><span class="muted">Active at this width</span><strong data-metric="active">—</strong></div><div class="metric"><span class="muted">Positions requested</span><strong data-metric="requests">—</strong></div></section>
<section class="panel"><div class="statuses"><span class="pill" data-asset="ads">ads.js: not started</span><span class="pill" data-asset="gpt">GPT: not started</span>${model.prebidVersion ? '<span class="pill" data-asset="prebid">Prebid: not started</span>' : ''}<span class="pill" data-viewport></span><span class="pill" data-consent hidden></span></div><label class="manual-consent-choice"><input type="checkbox" data-manual-consent autocomplete="off"> <span>Skip CMP check for this test</span></label><div class="actions"><button class="primary" data-action="start">Start test</button><button data-action="console" disabled>Google Publisher Console</button><button data-action="scan" disabled>Scroll through positions</button><button data-action="copy">Copy report</button><button data-action="restart">Restart test</button></div><p class="manual-consent-warning wait" data-manual-consent-warning role="status" aria-live="polite" hidden></p><p data-summary role="status">Ready to test the selected package.</p><p class="muted" data-consent-detail role="status" aria-live="polite" hidden></p><p class="muted">${model.inactive ? 'This saved package has no active positions. Start test loads its original inactive script; GPT and Prebid stay off.' : `Start test loads the saved script${model.prebidVersion ? ' and its original Prebid file' : ''} and Google GPT. This can send real ad requests. Empty responses are OK for this check. Lazy positions wait until you scroll near them; a disabled size-map breakpoint is not a missing slot.`}</p><p class="muted">This isolated test has no publisher CMP or publisher storage context. It does not confirm consent, demand or the layout on the real website. Your saved settings and published channels stay unchanged.</p><textarea data-report hidden readonly aria-label="Report to copy"></textarea></section>
${model.managedDisplay ? `<section class="panel" data-managed-controls><h2>Managed display test signals</h2><p>This package waits for the publisher's business signals before requesting ads. Enter test keywords as a JSON object, then explicitly declare them ready. Applying replaces the complete keyword object; it does not grant CMP consent or force a refresh.</p><p class="muted">These values can be sent to GAM when the CMP check allows a request, including with the explicit test override. Use only authorized test inventory and non-personal values. This isolated page has no publisher CMP: confirm final delivery and React navigation on publisher staging.</p><label for="test-keywords">Test keywords (JSON)</label><textarea id="test-keywords" data-managed-keywords spellcheck="false" disabled>{}</textarea><div class="actions"><label><input type="checkbox" data-managed-ready disabled> Business signals are ready</label><button data-action="signals" disabled>Apply test signals</button></div><p data-managed-feedback role="status" aria-live="polite">Start the test to initialize the managed API. Business readiness defaults to off.</p><pre data-managed-state aria-label="Managed runtime resources">Not started</pre></section>` : ''}
<section class="panel"><h2>All ${model.units.length} in-page positions</h2><div class="table-scroll"><table><thead><tr><th>Position</th><th>DIV</th><th>GPT</th><th>Sizes at this width</th><th>Requests</th><th>Last response</th></tr></thead><tbody data-rows></tbody></table></div><p class="muted" data-extras></p>${model.overlay ? `<p class="muted">TakeOver ${escape(model.overlay)} is created by the runtime. It has no handoff DIV and is shown separately when GPT registers it.</p>` : ''}</section>
${sticky.length ? `<section class="panel"><h2>Sticky inspection</h2><p class="muted">Live state reads the real ad container. An empty response can keep it hidden. Use CSS preview to see the saved Sticky position without an ad; it does not change the real slot or its GAM result.</p><div data-sticky-inspection></div><p class="muted">Opening the console with a button on this page saves the real state first and closes CSS preview. Compare it with Live state after opening. Google adds its own ad overlays. For a fresh comparison, open this page without console URL parameters.</p></section>` : ''}
<details class="panel"><summary>Package details and errors</summary><p>Package: <code>${escape(model.releaseId)}</code></p><p>GAM path: <code>${escape(model.adUnitPath)}</code></p><p>The table uses the saved package configuration. Registration, requests and responses are actual GPT observations, not simulated results.</p><pre data-errors>No errors recorded.</pre></details>
<h2>Test containers</h2><p class="muted">Diagnostic layout. Boxes show containers, not ad creatives. Sticky uses its original saved CSS; inspect its live state or enable CSS preview above. Resize and restart for a fresh mobile or desktop test.</p>${cards}
<footer>Saved release ${escape(model.releaseId)} · No release or configuration writes.</footer></main><div class="float"><button data-action="stop" hidden>Stop scrolling</button><button data-action="top">↑ Results</button></div>
${sticky.map(container).join('\n')}<script type="application/json" data-test-model>${json(model)}</script>${nativeFactory}<script>${testPageScript}</script></body></html>`;
}

// Caller must authenticate the actor before entering this read-only response.
export async function packageTestPageResponse(request, env, site, releaseId, options = {}) {
  try {
    check(request.method === 'GET', 'Method not allowed.', 405);
    const query = new URL(request.url).searchParams;
    const allowed={google_console:['','1'],google_force_console:['','1'],googfc:['','1'],view:['html','react'],delivery:['simulation','gam'],hydrate:['0','1']};
    check([...query].every(([key,value])=>Object.hasOwn(allowed,key)&&allowed[key].includes(value)&&query.getAll(key).length===1),'Unknown test-page option.',400);
    const react=query.get('view')==='react';
    check(react||(!query.has('delivery')&&!query.has('hydrate')),'React options require the React test view.',400);
    const saved = await readPackage(env, site, releaseId, options);
    const model=await verifiedPackageTestModel(saved.files,site,releaseId,{sourceKind:options.testOnly?'candidate':'release'}),delivery=query.get('delivery')||'simulation';
    return new Response(react?renderReactPackageTestPage(model,delivery):renderPackageTestPage(model),{headers:react&&delivery==='simulation'?{...testPageHeaders,'content-security-policy':reactSimulationCsp}:testPageHeaders});
  } catch (error) {
    return new Response(JSON.stringify({error:error.message}), {status:error.status || 422, headers:{'content-type':'application/json','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
  }
}
