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
  const patches = [...previous.patches, '3.30.3: Preserve reserved space when collapse is disabled and log absent containers only in debug mode.'];
  return {...previous, adsJs, adsMinJs:adsJs, patches};
}
