import { descriptor as rawDescriptor } from '../../.generated/runtime-3303-manifest.mjs';
import { validateRuntimeDescriptor } from '../runtime/version-pin.mjs';
import { compileRuntime3303 } from './compiler.mjs';
import { accountDealPlan as dealPlan } from '../../shared/bidder-accounts/deals.mjs';
import { reportingContract } from '../runtime-reporting-v1/contract.mjs';
import {requestReportingContract} from '../runtime-325/contract.mjs';
import {pageRequestReportingContract} from '../runtime-327/contract.mjs';
const runtimeDescriptor=validateRuntimeDescriptor(rawDescriptor);
import { previewInput } from './snapshot.mjs';
import {requireConsistentTidVersion} from './compatibility.mjs';
import { digest } from '../runtime/preview-snapshot.mjs';
import { assertPinnedRuntime } from '../runtime/version-pin.mjs';
import { parsePrebidHeader, prebidRequirements, sha256 } from '../runtime/prebid-artifact-check-v2.mjs';
import { finalizeJavaScript } from '../runtime/artifact-minifier.mjs';
import { stickyStyles } from '../runtime-3191/styles.mjs';

import {packageReadme,bidCacheHtmlNote} from './readme.mjs';
const text = new TextEncoder();
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** In-memory only. Never creates a stored Release, changes a channel or publishes. */
export async function buildArtifactCandidate({ snapshot, takeOver = { enabled: false }, pin, buildTimestamp, prebid = null, countryTarget = 'main' }) {
  assertPinnedRuntime(pin, runtimeDescriptor, { configSchemaVersion: 1, capabilities: ['config-preview'] });
  const input = previewInput(snapshot, runtimeDescriptor, buildTimestamp, takeOver, countryTarget);
  const config = JSON.parse(snapshot.config.config_json);
  const outputConfig = config.runtimeControls?.output ?? {};
  const cleanComments = outputConfig.cleanComments ?? true;
  if (typeof cleanComments !== 'boolean') throw new Error('Output cleanComments must be a boolean.');
  const requirements = prebidRequirements(input, config);
  if (requirements.issues.length) throw new Error(requirements.issues.map((issue) => issue.message).join(' '));
  // A URL in a publisher's conditional mapping is a comparison value.
  // Check the service configuration, not arbitrary strings in CMS rules.
  const conversion = input.options.currencyConversion;
  if (Object.hasOwn(input, 'countrySignal') || conversion?.enabled !== requirements.required ||
      (!requirements.required && conversion.url !== '')) {
    throw Error('HTML 3.30.3 service settings do not match the selected demand mode.');
  }
  let prebidPin = null;
  if (input.outstream.disabledRefreshCodes.length && prebid?.report?.build?.version !== '11.34.0') throw Error('This Outstream pilot requires the verified Prebid 11.34.0 build.');
  if (requirements.required) {
    if (!prebid?.report || prebid.report.status !== 'checked' || prebid.report.siteId !== snapshot.site.id || !(prebid.bytes instanceof ArrayBuffer)) {
      throw new Error('A checked Prebid artifact for this site is required.');
    }
    if (prebid.bytes.byteLength < 1 || prebid.bytes.byteLength > 8 * 1024 * 1024) throw new Error('Ad runtime bundles support Prebid files up to 8 MB.');
    const hash = await sha256(prebid.bytes);
    if (hash !== prebid.report.build?.sha256 || prebid.bytes.byteLength !== prebid.report.build?.byteSize) throw new Error('Prebid artifact changed after verification.');
    if (JSON.stringify(requirements.modules) !== JSON.stringify(prebid.report.requiredModules)) throw new Error('Prebid requirements differ from the generated configuration.');
    const header = parsePrebidHeader(new TextDecoder().decode(prebid.bytes.slice(0,500_000)));
    if (!requirements.modules.includes('currency') || !header.modules.includes('currency') ||
        !prebid.report.declaredModules?.includes('currency')) {
      throw Error('HTML 3.30.3 requires the Prebid currency module. Select a checked build with currency conversion.');
    }
    prebidPin = { ...prebid.report.build, modules: [...prebid.report.declaredModules] };
  } else if (prebid !== null) throw new Error('Do not attach a Prebid artifact to a GAM-only bundle.');

  if(prebidPin)requireConsistentTidVersion(prebidPin.version);
  const isolatesBidderAccounts = input.bidderAccounts.some(account => account.baseAdapter !== account.bidder || account.schain.mode !== 'inherit');
  if (prebidPin && isolatesBidderAccounts && !(Number(String(prebidPin.version || '').replace(/^v/, '').split('.')[0]) >= 10)) {
    throw new Error('Bidder aliases and per-account SChain require Prebid.js 10 or later. Select a compatible checked Prebid build before generating this package.');
  }
  input.contextualSignals.prebidVersion = prebidPin ? String(prebidPin.version).replace(/^v/, '') : null;
  // Validate layout before parsing/minifying source. This never guesses unsupported settings.
  const placeholderCss = input.conditionalCss;
  const stickyCss = stickyStyles(input.options.sticky.bottomAdUnitId);
  const generated = compileRuntime3303(input);
  const js = await finalizeJavaScript(generated.adsJs, { cleanComments });
  const files = Object.create(null);
  files['ads.js'] = text.encode(js.adsJs);
  files['ads.min.js'] = text.encode(js.adsMinJs);
  files['sticky.css'] = text.encode(stickyCss || '/* Sticky is disabled for this configuration. */\n');
  files['min-height.css'] = text.encode(placeholderCss);
  const requestLabels = {
    ...reportingContract,
    scope: 'per-key',
    keys: {
      ...Object.fromEntries(Object.entries(reportingContract.keys).map(([key, value]) => [key, {...value, scope:'slot'}])),
      refresh_policy: {...reportingContract.keys.refresh_policy, scope:'slot', meaning:'Executed request path, not winning demand. Each refresh starts a new auction even when an admitted cached primary is selected; aq_bid_origin reports that selection separately.'},
      ...requestReportingContract.keys,
      ...pageRequestReportingContract.keys,
    },
    limitations: [...pageRequestReportingContract.limitations, ...requestReportingContract.limitations, ...reportingContract.limitations.map(value => value.replace('GAM-only and GAM-only TakeOver/Interstitial do not send aq_* keys. Keys are slot-level only; do not configure aq_* as page-level defaults.', 'GAM-only omits aq_bid_origin and the three auction-result keys (aq_bidder_count, aq_bid_count, aq_timed_out), while page timing still applies. Auction-result and bid-origin keys are slot-level; aq_first_request and aq_consent_wait are page-level.').replace('omit aq_* rather than invent zero/no', 'omit the three auction-result keys rather than invent zero/no')),
      'The nine request/auction labels above remain slot-level. aq_first_request and aq_consent_wait are page-level; publisher keywords or stale page targeting cannot override the reserved request labels.',
      'HTML 3.30.3 omits the optional country targeting signal.'],
  };
  files['gam-reporting.json'] = text.encode(JSON.stringify(requestLabels, null, 2) + '\n');
  files['deals-plan.json'] = text.encode(JSON.stringify(dealPlan(snapshot,input.deals??{schemaVersion:1,entries:[]}),null,2)+'\n');
  if (prebid) files['prebid.js'] = new Uint8Array(prebid.bytes.slice(0));
  // Only normalized public runtime settings, never arbitrary saved admin/connector fields.
  files['config.json'] = text.encode(`${JSON.stringify({ schemaVersion: 1, siteId: snapshot.site.id, runtime: pin,
    core: input.core, options: input.options, deals: input.deals, outstream: input.outstream, adPosition: input.overlay, lazyRules: input.lazyRules, conditionalUnits: input.conditionalUnits, conditionalRuleExclusions: input.conditionalRuleExclusions, sizeMapNormalization: input.sizeMapNormalization, interstitialRules: input.interstitialRules, contextualSignals: input.contextualSignals, bidderRules: input.bidderRules, bidderAccounts: input.bidderAccounts, bidCache: input.bidCache, bidCacheExclusions: input.bidCacheExclusions, adaptiveAuctionTimeout: input.adaptiveAuctionTimeout, placementSignals: input.placementSignals, output: { cleanComments }, prebidBuild: prebidPin }, null, 2)}\n`);
  const units = input.core.explicitUnits.filter((u) => u.id !== input.options.sticky.bottomAdUnitId && u.id !== input.overlay?.code);
  const htmlUnits = units.map((u) => `  <div id="${escapeHtml(u.id)}" class="wrapperAd${u.type === 'BTF' ? ' lazyAd' : ''}"></div>`).join('\n');
  const pbTag = requirements.required ? '  <script src="./prebid.js"></script>\n' : '';
  files['implementation.html'] = text.encode(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ad runtime 3.30.3 — HTML integration example</title>
${prebidPin ? bidCacheHtmlNote(input) : ''}
<!-- Ad runtime 3.30.3 integration example. Place the site's approved CMP before ad libraries. -->
<link rel="stylesheet" href="./min-height.css">
${stickyCss ? '<!-- sticky.css is optional: ads.js injects the identical stylesheet. -->\n' : ''}<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>
${pbTag}<script defer src="./ads.min.js"></script>
</head><body>
${htmlUnits}
</body></html>\n`);
  const csv = (v) => `"${String(v).replace(/"/g, '""')}"`;
  files['div-export.csv'] = text.encode(['ad_unit,type,html', ...units.map((u) => [u.id, u.type,
    `<div id="${escapeHtml(u.id)}" class="wrapperAd${u.type === 'BTF' ? ' lazyAd' : ''}"></div>`].map(csv).join(','))].join('\n') + '\n');
  files['README.txt'] = text.encode(packageReadme(input,pin,prebidPin));
  const manifest = {
    schemaVersion: 1, kind: 'builtin-runtime-candidate', completeRelease: false,
    siteId: snapshot.site.id, buildTimestamp, configHash: await digest(snapshot),
    runtime: pin, prebidBuild: prebidPin, minifier: js.minifier,
    patches: [...generated.patches, ...(stickyCss ? ['shared injected/exported sticky stylesheet'] : []), 'responsive zero-height reset', 'parser-based output formatting'],
    warnings: [...generated.warnings, 'Package creation, staging and publication are separate explicit actions.'],
    files: {},
  };
  for (const name of ['ads.js','ads.min.js','config.json','README.txt','implementation.html']) {
    const content = new TextDecoder().decode(files[name]);
    if (/__AD_GEO|tessera|prebid-professor|mbaucal/i.test(content)) {
      throw Error('HTML 3.30.3 found an internal reference in ' + name + '. Review the saved settings.');
    }
  }
  for (const [name, bytes] of Object.entries(files)) manifest.files[name] = { byteSize: bytes.byteLength, sha256: await sha256(bytes) };
  files['manifest.json'] = text.encode(`${JSON.stringify(manifest, null, 2)}\n`);
  return { manifest, files };
}
