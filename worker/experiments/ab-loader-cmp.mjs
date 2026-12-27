import {AB_LOADER_TEMPLATE as neutral} from './ab-loader-1.5.0.mjs';
import {AB_LOADER_TEMPLATE as receipts} from './ab-loader-1.4.1.mjs';
import {validatePageCountingConfig} from './ab-page-count-contracts.mjs';
import registry from './ab-loader-registry.json' with {type:'json'};
import {PUBLIC_AB_CONFIG_PLACEHOLDER} from '../../shared/runtime-branding/public-contract-v1.mjs';

// Keep the audited neutral two-attempt arbitration, SRI, nonce and external-owner
// guards. Compose the new templates from immutable source, never from an arm.
function position(text, token) {
  const start = text.indexOf(token);
  if (start === -1 || text.lastIndexOf(token) !== start) throw Error('CMP loader source boundary changed: ' + token);
  return start;
}
function replace(text, token, replacement) {
  const start = position(text, token);
  return text.slice(0, start) + replacement + text.slice(start + token.length);
}
function between(text, start, end, replacement) {
  const left = position(text, start), right = position(text, end);
  if (right <= left) throw Error('CMP loader source order changed.');
  return text.slice(0, left) + replacement + text.slice(right);
}

// In this profile the wrapper guards both global and lexical publisher keywords.
// Never read or replace a publisher object merely to reserve two keys. Existing
// GPT key conflicts still exclude the document, using the verified 1.5 gate.
const labels = `  function prepareLabels() {
    var g = w.googletag = w.googletag || {cmd: []}; g.cmd = g.cmd || [];
    status = 'assigned';
    g.cmd.push(function () {
      if (!assigned || exclusion || existingOwner() || everLabelled) return;
      try {
        var p = w.googletag.pubads();
        if (p.getTargeting('Variant').length || p.getTargeting('VersionId').length) { excludeKeys(); return; }
        if (!installGate(p)) { exclude('labels-unavailable'); return; }
        writingOwn = true;
        try {
          p.setTargeting('Variant', assigned); owned.Variant = assigned; everLabelled = true;
          p.setTargeting('VersionId', config.testId); owned.VersionId = config.testId;
        } finally { writingOwn = false; }
      } catch (_) { writingOwn = false; exclude('labels-unavailable'); }
    });
  }
`;

// An explicit installation mode owns ONE GPT script, loaded only after the
// selected runtime has executed. A publisher-owned GPT is never reinserted.
const gpt = `  var gptUrl = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js', gptRequested = false;
  function startGpt() {
    try {
      if (gptRequested || !tag || !tag.getAttribute || tag.getAttribute('data-ad-gpt') !== 'after-wrapper') return;
      if (w.googletag && (w.googletag.apiReady || w.googletag.pubadsReady)) return;
      var scripts = d.scripts || [];
      for (var i = 0; i < scripts.length; i++) {
        var src = scripts[i].src;
        if (!src) continue;
        var url = new URL(src, d.baseURI);
        if ((url.hostname === 'securepubads.g.doubleclick.net' || url.hostname === 'pagead2.googlesyndication.com') && url.pathname === '/tag/js/gpt.js') return;
      }
      var element = d.createElement('script');
      element.async = true; element.crossOrigin = 'anonymous';
      if (nonce) { element.nonce = nonce; element.setAttribute('nonce', nonce); }
      element.src = scriptUrl(gptUrl);
      gptRequested = true;
      element.onerror = function () { exclude('gpt-load-error'); };
      (d.head || d.documentElement).appendChild(element);
    } catch (_) { exclude('gpt-load-error'); }
  }
`;

export function makeLoader(version, counted) {
  const schema = counted ? 'ad-ab-loader-config-3' : 'ad-ab-loader-config-2';
  let text = replace(neutral, '/* ad-ab-loader 1.5.0 */', '/* ad-ab-loader ' + version + ' */');
  text = between(text, '  function checkKeys()', '  function clearOwned()', '');
  text = between(text, '          if (!runtimeValue && attempt && attempt.arm !== config.arms.A && checkKeys())', '          return runtimeValue;', '');
  text = replace(text, 'function excludeKeys(deferControl) { keyConflict = true; cleanKeywordCopies(); exclude(\'excluded-key-conflict\', deferControl); }',
    "function excludeKeys() { keyConflict = true; exclude('excluded-key-conflict'); }");
  text = replace(text, '            if (checkKeys()) excludeKeys();\n', '');
  text = replace(text, '          if (checkKeys()) excludeKeys();\n', '');
  text = replace(text, '    if (checkKeys()) { excludeKeys(true); next = config.arms.A; }\n', '');
  text = replace(text, '  if (checkKeys()) { excludeKeys(); launch(); return; }\n', '');
  text = between(text, '  function prepareLabels()', '  try { base = tag', labels + gpt);
  text = replace(text, "try { prepareLabels(); } catch (_) { exclude('labels-unavailable'); launch(); }",
    "try { prepareLabels(); } catch (_) { exclude('labels-unavailable'); }\n  launch();");
  text = replace(text, "attempt.state = 'loaded'; armStatus = 'loaded';", "attempt.state = 'loaded'; armStatus = 'loaded'; startGpt();");
  text = replace(text, "u !== armUrl('B')", "u !== armUrl('B') && u !== gptUrl");
  if (counted) {
    // The optional wire contract is exactly 1.4.1, including terminal recovery.
    // No receiver or storage changes, and no counting code in the plain loader.
    const transport = receipts.slice(position(receipts, '  var countStatus ='), position(receipts, '  function stamp()'));
    text = replace(text, '  function stamp()', transport + '  function stamp()');
    text = replace(text, 'else droppedEvents++;', 'else droppedEvents++;\n      countObserved(type, detail);');
    text = replace(text, '  function updatePending(reason) {', '  function updatePending(reason) {\n    countSync();');
    text = replace(text, 'droppedEvents: droppedEvents}});', 'droppedEvents: droppedEvents}, pageCounting: countingSnapshot()});');
    text = replace(text, 'inspect: inspect, measurement: measurement}', 'inspect: inspect, measurement: measurement, pageCounting: countingSnapshot}');
    text = replace(text, 'snapshot: snapshot, measurement: measurement}', 'snapshot: snapshot, measurement: measurement, pageCounting: countingSnapshot}');
  }
  const parts = text.split(PUBLIC_AB_CONFIG_PLACEHOLDER);
  if (parts.length !== 2) throw Error('Invalid CMP loader template.');
  function render(config) {
    const required = ['schema','id','site','testId','name','trafficBPercent','arms','loader',...(counted ? ['pageCounting'] : [])];
    check(exact(config, required) && config.schema === schema, 'Use the matching CMP-first A/B loader configuration.');
    check(/^abx-[a-f0-9]{64}$/.test(string(config.id)) && /^[a-z0-9][a-z0-9-]{0,97}$/.test(string(config.site)), 'Choose the saved test and site.');
    check(/^[a-z0-9_]{1,24}$/.test(string(config.testId)) && named(config.name, 60), 'Use a valid Version ID and test name.');
    check(Number.isInteger(config.trafficBPercent) && config.trafficBPercent >= 0 && config.trafficBPercent <= 100, 'Choose a B share from 0 to 100.');
    check(exact(config.arms, ['A','B']), 'Choose two compatible saved scripts.');
    const A = arm(config.arms.A), B = arm(config.arms.B);
    check(A.release !== B.release || JSON.stringify(A) === JSON.stringify(B), 'A saved release can identify only one script.');
    check(exact(config.loader, ['version','sha256']) && config.loader.version === version && config.loader.sha256 === registry[version].sha256, 'Choose a verified CMP-first A/B loader.');
    const normalized = {schema,id:config.id,site:config.site,testId:config.testId,name:config.name,
      trafficBPercent:config.trafficBPercent,arms:{A,B},loader:{version,sha256:registry[version].sha256}};
    if (counted) {
      const c = validatePageCountingConfig(config.pageCounting);
      normalized.pageCounting = {schemaVersion:1,id:c.id,endpoint:c.endpoint,capability:c.capability,
        origins:c.origins,timeZone:c.timeZone,startsAt:c.startsAt,endsAt:c.endsAt,population:c.population,retention:{pageHours:24,dailyDays:90}};
    }
    return parts[0] + JSON.stringify(normalized).replace(/[<>&\u2028\u2029]/g, c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')) + parts[1];
  }
  return {AB_LOADER_TEMPLATE:text,AB_LOADER_CONFIG_SCHEMA:schema,renderAbLoader:render};
}
const check=(ok,message)=>{if(!ok)throw Object.assign(new Error(message),{status:400});};
const exact=(v,keys)=>v!==null && typeof v==='object' && !Array.isArray(v) && Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
const string=v=>typeof v==='string'?v:'';
const named=(v,n)=>string(v).trim().length>0 && v.length<=n;
function arm(value) {
  const keys=['release','name','runtimeVersion','path','sha256','integrity'];
  check(exact(value,keys) && value.runtimeVersion==='3.40.0' && named(value.name,160), 'Choose a named 3.40.0 source.');
  check(/^builtin-(draft|release)-[a-f0-9]{64}$/.test(string(value.release)) && value.path==='r/'+value.release+'/ads.js', 'Use a saved 3.40.0 release path.');
  check(/^[a-f0-9]{64}$/.test(string(value.sha256)) && /^sha384-[A-Za-z0-9+/]{64}$/.test(string(value.integrity)), 'Use verified release bytes.');
  return Object.fromEntries(keys.map(k=>[k,value[k]]));
}
