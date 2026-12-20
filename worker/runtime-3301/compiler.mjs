import {parse} from 'acorn';
import {compileRuntime330} from '../runtime-330/compiler.mjs';
import {compilationInput, rememberInput} from '../runtime-3191/identity.mjs';
export {idempotentStickyStyles} from '../runtime-330/compiler.mjs';

function check(ok) {
  if (!ok) throw Error('3.30.1 inherited HTML runtime structure changed.');
}

function one(nodes, match) {
  const found = nodes.filter(match);
  check(found.length === 1);
  return found[0];
}

function field(node) {
  return node.key.name ?? node.key.value;
}

// Edit only the known compiler-owned nodes. A publisher may use a version
// string as a site, slot, placement or rule name.
function htmlProgram(source) {
  const statements = parse(source, {ecmaVersion:2015}).body;
  const [empty, bootstrap, main] = statements;
  check(statements.length === 3 && empty.type === 'EmptyStatement' &&
    bootstrap.expression?.callee?.body.body[0]?.type === 'TryStatement' &&
    source.slice(bootstrap.start, bootstrap.end).includes('function createCountrySignal(') &&
    main.expression?.callee?.type === 'FunctionExpression');
  const body = main.expression.callee.body.body;
  const declarations = body.filter(n => n.type === 'VariableDeclaration').flatMap(n => n.declarations);
  const read = name => one(declarations, n => n.id.name === name).init;
  const helper = (name, scope = body) => one(scope, n => n.type === 'FunctionDeclaration' && n.id.name === name);
  const edits = [];
  const edit = (node, text = '') => edits.push({start:node.start, end:node.end, text});

  const metadata = one(body, n => n.type === 'IfStatement' &&
    n.test.argument?.callee?.name === 'initializeAdRuntimeMetadata');
  const profile = metadata.test.argument.arguments[1].elements[3];
  check(profile.value === 'ad-runtime-3.30.0');
  edit(profile, '"ad-runtime-3.30.1"');
  if (declarations.some(n => n.id.name === 'AD_BID_CACHE')) {
    const version = one(read('AD_BID_CACHE').properties, n => field(n) === 'version').value;
    check(version.value === '3.30.0');
    edit(version, '"3.30.1"');
  }

  // Country is unavailable from the outset. No timer, GPT retry, or call
  // to a country provider that may happen to exist on the publisher page.
  const settled = one(read('AD_GEO_STATE').properties, n => field(n) === 'settled').value;
  check(settled.value === false);
  edit(settled, 'true');
  edit(helper('adGeoStart'));
  edit(helper('adGeoNormalizeCountry'));
  // A pre-existing GPT value belongs to the publisher. Do not write or clear it.
  edit(helper('adGeoApplyTargeting'));
  edit(one(helper('applyImmediateTargeting').body.body, n =>
    n.type === 'ExpressionStatement' && n.expression.callee?.name === 'adGeoApplyTargeting'));
  edit(one(helper('adGeoKeywords').body.body, n => n.type === 'IfStatement' &&
    n.test.object?.name === 'AD_GEO_STATE' && n.test.property?.name === 'country'));
  edit(one(body, n => n.type === 'ExpressionStatement' && n.expression.callee?.name === 'adGeoStart'));

  // The independent bidder-rule reader and its simulation must agree. Device
  // and position rules continue to use the original evaluator.
  const bidder = helper('createBidderRules').body.body;
  const state = helper('state', bidder).body.body;
  edit(one(state, n => n.type === 'TryStatement' &&
    n.block.body[0]?.declarations?.[0]?.init?.property?.name === '__AD_GEO'));
  const simulation = one(helper('simulate', bidder).body.body, n => n.type === 'ReturnStatement');
  const context = simulation.argument.arguments[1];
  edit(one(context.properties, n => field(n) === 'country').value, 'null');
  const options = read('_adBidderRules').arguments[2].properties;
  const normalize = one(options, n => field(n) === 'normalizeCountry');
  const next = options[options.indexOf(normalize) + 1];
  check(next && field(next) === 'request');
  edit({start:normalize.start, end:next.start});

  const prebid = read('HAS_PREBID').value;
  check(typeof prebid === 'boolean');
  if (prebid) {
    check(read('ENABLE_CURRENCY_CONVERSION').value === true && read('CURRENCY_CONVERSION_URL').value.startsWith('https://'));
  } else {
    edit(read('ID5_PARTNER_ID'), '0');
    edit(read('ENABLE_CURRENCY_CONVERSION'), 'false');
    edit(read('CURRENCY_CONVERSION_URL'), '""');
  }

  // Start at the main IIFE, dropping the entire preceding country bootstrap.
  let cursor = main.start;
  const parts = [';'];
  for (const {start, end, text} of edits.sort((a, b) => a.start - b.start)) {
    check(start >= cursor && end <= main.end);
    parts.push(source.slice(cursor, start), text);
    cursor = end;
  }
  parts.push(source.slice(cursor));
  const result = parts.join('');
  parse(result, {ecmaVersion:2015});
  return result;
}

export function compileRuntime3301(input) {
  if (input.core?.generatorProfileId !== 'ad-runtime-3.30.1') throw Error('Select the explicit HTML runtime 3.30.1.');
  const inherited = {...input, core:{...input.core, generatorProfileId:'ad-runtime-3.30.0'}};
  const {safeInput, identity} = compilationInput(input);
  // The frozen compiler requires an endpoint placeholder even though its
  // complete country initializer is omitted from the new program.
  rememberInput(inherited, {...safeInput, countrySignal:{endpoint:''}}, identity);
  const previous = compileRuntime330(inherited);
  const adsJs = htmlProgram(previous.adsJs);
  const patches = previous.patches.filter(note => !/country|geo_country/i.test(note));
  patches.push('3.30.1: HTML delivery without country lookup or country targeting. Prebid requires currency conversion. GAM-only omits the currency service.');
  return {...previous, adsJs, adsMinJs:adsJs, patches};
}
