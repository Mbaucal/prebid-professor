import {compileRuntime3302} from '../runtime-3302/compiler.mjs';
import {transform} from '../runtime-3302/program.mjs';
import {compilationInput, rememberInput} from '../runtime-3191/identity.mjs';

function version({body, read, check, edit, one}) {
  const metadata = one(body, n => n.type === 'IfStatement' &&
    n.test.argument?.callee?.name === 'initializeAdRuntimeMetadata');
  const profile = metadata.test.argument.arguments[1].elements[3];
  check(profile.value === 'ad-runtime-3.30.2');
  edit(profile, '"ad-runtime-3.30.3"');
  if (body.some(n => n.declarations?.some(d => d.id.name === 'AD_BID_CACHE'))) {
    const version = one(read('AD_BID_CACHE').properties, n => (n.key.name ?? n.key.value) === 'version').value;
    check(version.value === '3.30.2');
    edit(version, '"3.30.3"');
  }
}

// The presentation flag only affects publisher CSS. Neither the timeout nor
// the optional markup can grant consent or trigger the ad delivery pipeline.
const waitingCopy = `
  var promoRoot = null, promoTimer = null;
  function endInitialPromo() {
    var root = promoRoot;
    if (!root) return;
    promoRoot = null;
    try { root.removeAttribute('data-ad-cmp-waiting'); } catch (_) {}
    try { if (promoTimer !== null) win.clearTimeout(promoTimer); } catch (_) {}
    promoTimer = null;
  }
  try {
    var html = win.document.documentElement;
    if (html && html.getAttribute('data-ad-cmp-promo') === 'local') {
      promoRoot = html;
      promoTimer = win.setTimeout(function() {
        promoTimer = null;
        if (!promoRoot || consent.ready || consent.phase === 'user-decision') return;
        try {
          if (promoRoot.getAttribute('data-ad-cmp-promo') === 'local') {
            promoRoot.setAttribute('data-ad-cmp-waiting', 'true');
          }
        } catch (_) {}
      }, 3000);
    }
  } catch (_) {}
`;

function displayPolicy({read, helper, one, edit, check, walk}) {
  const define = helper('defineAllSlots');
  const collapse = [], empty = [];
  walk(define, node => {
    const call = node.expression;
    if (node.type !== 'ExpressionStatement' || call?.type !== 'CallExpression') return;
    if (call.callee.property?.name === 'collapseEmptyDivs' && call.arguments[0]?.name === 'COLLAPSE_EMPTY_SLOTS') collapse.push(node);
    if (call.callee.object?.name === 'console' && call.callee.property?.name === 'error' &&
        call.arguments[0]?.value?.startsWith('Nema DOM kontejnera za oglase') &&
        call.arguments[1]?.name === 'AD_CONTAINER_SELECTOR') empty.push(call.callee);
  });
  const enabled = read('COLLAPSE_EMPTY_SLOTS').value;
  check(typeof enabled === 'boolean');
  // The legacy parameter selected BEFORE_FETCH vs ON_NO_FILL. Passing
  // false still enabled collapsing. Keep explicit collapse and overlay policy.
  edit(one(collapse, () => true), enabled ? `if (typeof googletag.setConfig === 'function') {
    googletag.setConfig({collapseDiv:'BEFORE_FETCH'});
  } else { googletag.pubads().collapseEmptyDivs(true); }` : '');
  check(!!helper('log'));
  edit(one(empty, () => true), 'log');

  const gate = helper('createAdReadiness');
  check(gate.params[0].name === 'win');
  const gateBody = gate.body.body;
  const start = one(gateBody, n => n.expression?.callee?.name === 'discover');
  const accept = helper('accept', gateBody);
  const state = one(accept.body.body, n => n.expression?.left?.name === 'consent');
  edit({start:start.start, end:start.start}, waitingCopy);
  edit({start:state.end, end:state.end}, "\nif (consent.ready || consent.phase === 'user-decision') endInitialPromo();\n");
}

export function compileRuntime3303(input) {
  if (input.core?.generatorProfileId !== 'ad-runtime-3.30.3') throw Error('Select HTML 3.30.3.');
  const inherited = {...input, core:{...input.core, generatorProfileId:'ad-runtime-3.30.2'}};
  const {safeInput, identity} = compilationInput(input);
  rememberInput(inherited, safeInput, identity);
  const previous = compileRuntime3302(inherited);
  const adsJs = transform(previous.adsJs, api => {
    version(api);
    displayPolicy(api);
  }, input);
  const patches = [...previous.patches, '3.30.3: Preserve reserved space when collapse is disabled, quiet missing containers and support optional local copy while the CMP loads.'];
  return {...previous, adsJs, adsMinJs:adsJs, patches};
}
