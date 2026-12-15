import { descriptor as rawDescriptor } from '../../.generated/runtime-3304-manifest.mjs';
import { validateRuntimeDescriptor } from '../runtime/version-pin.mjs';
import { compileRuntime3304 } from './compiler.mjs';
import { reportingContract } from '../runtime-reporting-v1/contract.mjs';
import {requestReportingContract} from '../runtime-325/contract.mjs';
import {pageRequestReportingContract} from '../runtime-327/contract.mjs';
const runtimeDescriptor=validateRuntimeDescriptor(rawDescriptor);
import { previewInput } from './snapshot.mjs';
import { digest } from '../runtime/preview-snapshot.mjs';
import { assertPinnedRuntime } from '../runtime/version-pin.mjs';
import { prebidRequirements, sha256 } from '../runtime/prebid-artifact-check-v2.mjs';
import { finalizeJavaScript } from '../runtime/artifact-minifier.mjs';

import {packageReadme} from './readme.mjs';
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
  if (prebid !== null) throw Error('Do not attach a Prebid artifact to a GAM-only bundle.');
  const requirements = prebidRequirements(input, config);
  if (requirements.issues.length) throw new Error(requirements.issues.map((issue) => issue.message).join(' '));
  if (requirements.required || Object.hasOwn(input, 'countrySignal') || input.options.currencyConversion.enabled ||
      input.options.currencyConversion.url !== '') throw Error('Unexpected external service in React 3.30.4.');
  input.contextualSignals.prebidVersion = null;
  // Validate layout before parsing/minifying source. This never guesses unsupported settings.
  const placeholderCss = input.conditionalCss;
  const generated = compileRuntime3304(input);
  const js = await finalizeJavaScript(generated.adsJs, { cleanComments });
  const files = Object.create(null);
  files['ads.js'] = text.encode(js.adsJs);
  files['ads.min.js'] = text.encode(js.adsMinJs);
  files['sticky.css'] = text.encode('/* Sticky is disabled for this configuration. */\n');
  files['min-height.css'] = text.encode(placeholderCss);
  const requestLabels = {
    ...reportingContract,
    scope: 'per-key',
    keys: {
      ...Object.fromEntries(Object.entries(reportingContract.keys).map(([key, value]) => [key, {...value, scope:'slot'}])),
      refresh_policy: {scope:'slot', values:['initial','user_action','gam_only'], meaning:'First request for an ID, first request for a replacement or explicit renewal, and subsequent timed refresh. A renewal does not prove a human interaction.'},
      ...requestReportingContract.keys,
      ...pageRequestReportingContract.keys,
    },
    limitations: [...pageRequestReportingContract.limitations, ...requestReportingContract.limitations, ...reportingContract.limitations.map(value => value.replace('GAM-only and GAM-only TakeOver/Interstitial do not send aq_* keys. Keys are slot-level only; do not configure aq_* as page-level defaults.', 'GAM-only omits aq_bid_origin and the three auction-result keys (aq_bidder_count, aq_bid_count, aq_timed_out), while page timing still applies. Auction-result and bid-origin keys are slot-level; aq_first_request and aq_consent_wait are page-level.').replace('omit aq_* rather than invent zero/no', 'omit the three auction-result keys rather than invent zero/no')),
      'The nine request/auction labels above remain slot-level. aq_first_request and aq_consent_wait are page-level; publisher keywords or stale page targeting cannot override the reserved request labels.',
      'HTML 3.30.4 omits the optional country targeting signal.'],
  };
  files['gam-reporting.json'] = text.encode(JSON.stringify(requestLabels, null, 2) + '\n');
  // Only normalized public runtime settings, never arbitrary saved admin/connector fields.
  files['config.json'] = text.encode(`${JSON.stringify({ schemaVersion: 1, siteId: snapshot.site.id, runtime: pin,
    core: input.core, options: input.options, deals: input.deals, outstream: input.outstream, adPosition: input.overlay, lazyRules: input.lazyRules, conditionalUnits: input.conditionalUnits, conditionalRuleExclusions: input.conditionalRuleExclusions, sizeMapNormalization: input.sizeMapNormalization, interstitialRules: input.interstitialRules, contextualSignals: input.contextualSignals, bidderRules: input.bidderRules, bidderAccounts: input.bidderAccounts, bidCache: input.bidCache, bidCacheExclusions: input.bidCacheExclusions, adaptiveAuctionTimeout: input.adaptiveAuctionTimeout, placementSignals: input.placementSignals, output: { cleanComments }, prebidBuild: null }, null, 2)}\n`);
  const units = input.core.explicitUnits.filter((u) => u.id !== input.options.sticky.bottomAdUnitId && u.id !== input.overlay?.code);
  const htmlUnits = units.map((u) => `  <div id="${escapeHtml(u.id)}" class="wrapperAd${u.type === 'BTF' ? ' lazyAd' : ''}"></div>`).join('\n');
  files['implementation.html'] = text.encode(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ad runtime 3.30.4 — React with HTML divs</title>
<!-- For React use className instead of class. Keep each placement ID unique. Place the site's approved CMP before ad libraries. -->
<link rel="stylesheet" href="./min-height.css">
<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>
<script defer src="./ads.min.js"></script>
</head><body>
${htmlUnits}
</body></html>\n`);
  const csv = (v) => `"${String(v).replace(/"/g, '""')}"`;
  files['div-export.csv'] = text.encode(['ad_unit,type,html', ...units.map((u) => [u.id, u.type,
    `<div id="${escapeHtml(u.id)}" class="wrapperAd${u.type === 'BTF' ? ' lazyAd' : ''}"></div>`].map(csv).join(','))].join('\n') + '\n');
  files['README.txt'] = text.encode(packageReadme(input,pin));
  const manifest = {
    schemaVersion: 1, kind: 'builtin-runtime-candidate', completeRelease: false,
    siteId: snapshot.site.id, buildTimestamp, configHash: await digest(snapshot),
    runtime: pin, prebidBuild: null, minifier: js.minifier,
    patches: [...generated.patches, 'responsive zero-height reset', 'parser-based output formatting'],
    warnings: [...generated.warnings, 'Package creation, staging and publication are separate explicit actions.'],
    files: {},
  };
  for (const name of ['ads.js','ads.min.js','config.json','README.txt','implementation.html']) {
    const content = new TextDecoder().decode(files[name]);
    if (/__AD_GEO|tessera|prebid-professor|mbaucal/i.test(content)) {
      throw Error('HTML 3.30.4 found an internal reference in ' + name + '. Review the saved settings.');
    }
  }
  for (const [name, bytes] of Object.entries(files)) manifest.files[name] = { byteSize: bytes.byteLength, sha256: await sha256(bytes) };
  files['manifest.json'] = text.encode(`${JSON.stringify(manifest, null, 2)}\n`);
  return { manifest, files };
}
