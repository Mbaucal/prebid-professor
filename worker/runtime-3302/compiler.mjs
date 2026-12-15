import {parse} from 'acorn';
import {compileRuntime3301, idempotentStickyStyles} from '../runtime-3301/compiler.mjs';
import {compilationInput, rememberInput} from '../runtime-3191/identity.mjs';
import {stickyStyles, installSharedStickyStyles} from '../runtime-3191/styles.mjs';
import {transform} from './program.mjs';
import {specializeTakeover} from './takeover.mjs';
import {specializeSticky} from './sticky.mjs';
import {specializeOutstream} from './outstream.mjs';
import {specializeDemand} from './demand.mjs';
import {specializeOptional, specializeScheduling} from './optional.mjs';

function version({body, read, check, edit, one}) {
  const metadata = one(body, n => n.type === 'IfStatement' &&
    n.test.argument?.callee?.name === 'initializeAdRuntimeMetadata');
  const profile = metadata.test.argument.arguments[1].elements[3];
  check(profile.value === 'ad-runtime-3.30.1');
  edit(profile, '"ad-runtime-3.30.2"');
  if (body.some(n => n.declarations?.some(d => d.id.name === 'AD_BID_CACHE'))) {
    const version = one(read('AD_BID_CACHE').properties, n => (n.key.name ?? n.key.value) === 'version').value;
    check(version.value === '3.30.1');
    edit(version, '"3.30.2"');
  }
}

export function compileRuntime3302(input) {
  if (input.core?.generatorProfileId !== 'ad-runtime-3.30.2') throw Error('Select the explicit HTML runtime 3.30.2.');
  const inherited = {...input, core:{...input.core, generatorProfileId:'ad-runtime-3.30.1'}};
  const {safeInput, identity} = compilationInput(input);
  rememberInput(inherited, safeInput, identity);
  const previous = compileRuntime3301(inherited);
  // Install styles before specialization. There is no injection point left
  // after removing an inactive Sticky implementation.
  const css = stickyStyles(input.options.sticky.bottomAdUnitId);
  let adsJs = idempotentStickyStyles(installSharedStickyStyles(previous.adsJs, css));
  adsJs = transform(adsJs, (api, site) => {
    version(api);
    specializeTakeover(api, site);
  }, input);
  adsJs = transform(adsJs, specializeSticky, input);
  adsJs = transform(adsJs, specializeDemand, input);
  adsJs = transform(adsJs, specializeOutstream, input);
  adsJs = transform(adsJs, (api, site) => {
    specializeOptional(api, site);
    specializeScheduling(api, site);
  }, input);
  // With source comments enabled, obsolete module headings can survive
  // outside the removed statements. Only touch actual comments, never strings.
  const comments = [];
  parse(adsJs, {ecmaVersion:2015, onComment:comments});
  const {sticky, takeOver, enablePrebid} = input.options;
  const stale = comments.filter(({value}) =>
    /Politika|Prebid Professor/i.test(value) ||
    (!takeOver?.enabled && /takeover|codeless|guard slot|guard se display/i.test(value)) ||
    (!sticky.bottomAdUnitId && !sticky.topAdUnitId && /sticky|portal-X|retry za Billboard/i.test(value)) ||
    (!enablePrebid && /prebid|id5|currency|HB (partneri|helper)|auction lock|floor za sve/i.test(value)));
  let cursor = 0;
  const parts = [];
  for (const {start, end} of stale) {
    parts.push(adsJs.slice(cursor, start), ' ');
    cursor = end;
  }
  adsJs = parts.join('') + adsJs.slice(cursor);
  const patches = [...previous.patches, '3.30.2: Include optional HTML modules according to the selected site configuration.'];
  return {...previous, adsJs, adsMinJs:adsJs, patches};
}
