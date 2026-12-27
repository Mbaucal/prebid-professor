import {compileRuntime3303} from '../runtime-3303/compiler.mjs';
import {transform} from '../runtime-3302/program.mjs';
import {compilationInput, rememberInput} from '../runtime-3191/identity.mjs';
import {displayLifecycle} from './browser.mjs';
import {requireDisplay} from './settings-guard.mjs';

// Only edit recognized compiler nodes. In particular, never search/replace user
// configuration strings or treat the ad unit ID as the identity of a GPT slot.
function specialize({body, helper, check, one, walk, edit, read}) {
  const declaration = (id, scope = body) => one(scope, n => n.declarations?.[0]?.id.name === id);
  const find = (scope, predicate) => {
    const items = [];
    walk(scope, n => { if (predicate(n)) items.push(n); });
    return one(items, () => true);
  };
  const before = (node, text) => edit({start:node.start, end:node.start}, text);
  const after = (node, text) => edit({start:node.end, end:node.end}, text);
  const prepend = (fn, text) => before(fn.body.body[0], text);
  const metadata = one(body, n => n.test?.argument?.callee?.name === 'initializeAdRuntimeMetadata');
  const version = metadata.test.argument.arguments[1].elements[3];
  check(version.value === 'ad-runtime-3.30.3');
  edit(version, '"ad-runtime-3.30.4"');

  const configured = body.some(n => n.id?.name === 'adLazyRule');
  const refresh = body.some(n => n.id?.name === 'setupAutoRefresh');
  // Independent of the timed refresh scheduler, even when it is compiled out.
  // -1 allows unlimited renewals. Zero permits only the first dispatch per ID.
  const limit = body.find(n => n.declarations?.[0].id.name === 'MAX_REFRESHES_PER_SLOT');
  const renewalLimit = 'var MAX_RENEWALS_PER_SLOT = 20;';
  if (limit) after(limit, '\n' + renewalLimit);
  else before(declaration('_adDiscovery'), renewalLimit + '\n');
  // One discovery and first-request path, including all-ATF sites and builds
  // where 3.30.2 optimized out the default lazy observer or refresh scheduler.
  for (const name of ['adViewportInstallInitialResume','adViewportInitialSlots','startATF','startATFConfigured',
    'adHandleLateSlots','wireLazyBtf','adWireConfiguredLazy']) {
    if (body.some(n => n.id?.name === name)) edit(helper(name));
  }
  for (const name of ['AD_VIEWPORT_INITIAL_LISTENER','_adInitialStarted','_adInitialScanDone','AD_LAZY_STARTED']) {
    if (body.some(n => n.declarations?.[0].id.name === name)) edit(declaration(name));
  }
  edit(declaration('_adDiscovery'), displayLifecycle({refresh,configured}));
  edit(one(helper('init').body.body, n => n.expression?.callee?.name === 'adViewportInstallInitialResume'),
    'adWatch.install();');
  edit(helper('startAfterGptAndConsent').body, `{
    googletag.cmd.push(function() {
      installAdopsViewabilityTracking();
      var initial = Object.keys(window.adSlots).map(function(id) { return window.adSlots[id]; });
      window.__PP_CONSENT_TIMEOUT = getConsentTimeoutForSlots(initial);
      resolveConsent(function() {
        adWatch.begin();
        ${refresh ? 'setTimeout(setupAutoRefresh,1200);' : ''}
      });
    });
  }`);

  const define = helper('defineAllSlots').body.body;
  edit({start:define[0].start,end:helper('extractId',define).start});
  const setup = one(define, n => n.expression?.callee?.object?.property?.name === 'cmd').expression.arguments[0];
  prepend(setup, 'var wrappers=adWatch.collect();if(!wrappers.length){adWatch.resume();return;}');
  const initialize = one(setup.body.body, n => n.expression?.callee?.name === 'applyImmediateTargeting');
  const services = one(setup.body.body, n => n.test?.argument?.property?.name === '__ADS_GPT_SERVICES_ENABLED');
  before(initialize, 'if(!window.__ADS_GPT_SERVICES_ENABLED){');
  before(services, '}');
  const sra = find(services, n => n.expression?.callee?.property?.name === 'enableSingleRequest');
  edit(sra, "if(typeof googletag.setConfig==='function')googletag.setConfig({singleRequest:true});else googletag.pubads().enableSingleRequest();");
  const publish = find(setup, n => n.expression?.left?.object?.property?.name === 'adSlots');
  after(publish, 'adWatch.track(slot,el,id);');
  const failed = find(setup, n => n.type === 'IfStatement' && n.test?.right?.object?.property?.name === 'failed');
  edit(failed.test, '!id || window.adSlots[id]');
  // A transient failure may be retried on a later scan. Do not blacklist an ID.
  walk(setup, n => {
    if (n.expression?.left?.object?.object?.name === '_adDiscovery' && n.expression.left.object.property.name === 'failed') edit(n);
  });
  for (const node of setup.body.body) {
    if (node.test?.name === 'AD_LAZY_STARTED') edit(node);
  }
  edit(one(setup.body.body, n => n.expression?.callee?.name === 'adHandleLateSlots'), 'adWatch.resume();');

  // Keep the original CMP and request marker. Resume waiting positions only
  // after the CMP callback returns. A timer is never a consent decision.
  const accept = helper('accept', helper('createAdReadiness').body.body);
  after(one(accept.body.body, n => n.expression?.callee?.name === 'note'),
    'if(changed && ready)win.setTimeout(adWatch.resume,0);');
  const alive = one(read('_adReady').arguments[1].properties, n => n.key.name === 'alive');
  edit(alive.value, 'adWatch.alive');
  const marker = helper('createGamPageRequestMarker');
  after(helper('reset',marker.body.body).body.body.at(-1), 'state.firstSlot=null;');
  const send = helper('send',helper('createGamReporting').body.body);
  const label = find(send, n => n.left?.property?.name === 'refresh_policy' && n.right?.type === 'ConditionalExpression');
  edit(label.right, 's.sent===0?(adWatch.renewed(slot)?"user_action":"initial"):"gam_only"');
  const success = find(send, n => n.expression?.callee?.property?.name === 'commit');
  before(success, 'list.forEach(adWatch.sent);');

  // Prevent a late event or queued refresh from targeting the new incarnation.
  walk(body, node => {
    if (node.type !== 'CallExpression' || node.callee.property?.name !== 'addEventListener') return;
    const [event, callback] = node.arguments;
    if (!['slotRequested','slotRenderEnded','impressionViewable','slotVisibilityChanged'].includes(event.value)) return;
    const arg = callback.params[0].name;
    prepend(callback, 'if(!adWatch.live('+arg+'.slot))return;');
  });
  const gate = one(body, n => n.expression?.callee?.body?.body?.[0]?.declarations?.[0]?.id.name === 'S')
    .expression.callee.body.body;
  after(declaration('lastCallAt',gate), 'adWatch.gate(function(id){delete S[id];delete lastCallAt[id];});');
  const gateObserver = find(helper('installIO', gate), n => n.type === 'NewExpression' && n.callee.name === 'IntersectionObserver');
  const entry = find(gateObserver, n => n.declarations?.[0]?.id.name === 'el');
  after(entry, 'if(!id || document.getElementById(id)!==el || !adWatch.live(window.adSlots[id]))return;');
  const wrap = helper('wrapGPT',gate);
  const call = find(wrap, n => n.left?.object?.name === 'pa' && n.left.property?.name === 'refresh');
  const normalize = one(call.right.body.body, n => n.expression?.left?.name === 'slots');
  after(normalize, 'slots=slots.filter(adWatch.live);');
  if (refresh) {
    prepend(helper('tryRefresh'), 'if(!adWatch.live(slot)||_adLastRefreshSentAt[id]==null)return;');
    const batch = find(helper('fetchBidsAndRefresh'), n => n.expression?.callee?.object?.name === 'refreshList');
    prepend(batch.expression.arguments[0], 'if(!adWatch.live(s))return;');
  }
}

export function compileRuntime3304(input) {
  if (input.core?.generatorProfileId !== 'ad-runtime-3.30.4') throw Error('Select React 3.30.4.');
  requireDisplay(input);
  const inherited = {...input, core:{...input.core, generatorProfileId:'ad-runtime-3.30.3'}};
  const {safeInput, identity} = compilationInput(input);
  rememberInput(inherited, safeInput, identity);
  const previous = compileRuntime3303(inherited);
  const adsJs = transform(previous.adsJs, specialize, input);
  return {...previous, adsJs, adsMinJs:adsJs,
    patches:[...previous.patches,'3.30.4: Track late and replaced React display divs with one GPT owner.']};
}
