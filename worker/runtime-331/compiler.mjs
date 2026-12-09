import {parse} from 'acorn';
import {compileRuntime330} from '../runtime-330/compiler.mjs';
import {browserSources} from '../../.generated/runtime-331-browser-source.mjs';
import {normalizeBidViewability} from '../../shared/bid-viewability/settings.mjs';
import {compilationInput, rememberInput} from '../runtime-3191/identity.mjs';
export {idempotentStickyStyles} from '../runtime-330/compiler.mjs';

const literal = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
function once(source, before, after) {
  if (source.split(before).length !== 2) throw Error('3.31 expected one insertion boundary: ' + before.trim());
  return source.replace(before, () => after);
}
function walk(node, visitor, ancestors = []) {
  if (!node || typeof node !== 'object') return;
  visitor(node, ancestors);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(child => walk(child, visitor, [...ancestors, node]));
    else if (value && typeof value === 'object') walk(value, visitor, [...ancestors, node]);
  }
}

/** Only owned metadata changes in the inherited program when feedback is OFF. */
function reprofile(source) {
  const edits = [], tree = parse(source, {ecmaVersion: 2015});
  let metadata = 0, cache = 0;
  walk(tree, (node, ancestors) => {
    if (node.type === 'CallExpression' && node.callee?.name === 'initializeAdRuntimeMetadata') {
      const profile = node.arguments[1]?.type === 'ArrayExpression' && node.arguments[1].elements[3];
      if (profile?.type !== 'Literal' || profile.value !== 'ad-runtime-3.30.0') throw Error('3.31 inherited metadata boundary changed.');
      edits.push({start: profile.start, end: profile.end, text: literal('ad-runtime-3.31.0')}); metadata++;
    }
    if (node.type === 'Property' && !node.computed && (node.key?.name ?? node.key?.value) === 'version' &&
        node.value?.type === 'Literal' && node.value.value === '3.30.0' &&
        ancestors.some(parent => parent.type === 'VariableDeclarator' && parent.id?.name === 'AD_BID_CACHE')) {
      edits.push({start: node.value.start, end: node.value.end, text: literal('3.31.0')}); cache++;
    }
  });
  if (metadata !== 1 || cache > 1) throw Error('3.31 expected one owned metadata and at most one cache version.');
  for (const edit of edits.sort((a, b) => b.start - a.start)) source = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
  return source;
}

export function compileRuntime331(input) {
  if (input.core?.generatorProfileId !== 'ad-runtime-3.31.0') throw Error('Bid viewability requires the explicit 3.31 snapshot.');
  const settings = normalizeBidViewability(input.bidViewability);
  const inherited = {...input, core: {...input.core, generatorProfileId: 'ad-runtime-3.30.0'}};
  const validated = compilationInput(input);
  rememberInput(inherited, validated.safeInput, validated.identity);
  const previous = compileRuntime330(inherited);
  let source = reprofile(previous.adsJs);
  if (settings.enabled) {
    if (input.options.enablePrebid !== true) throw Error('Bid viewability requires Prebid to be enabled.');
    const factory = browserSources.createAdViewabilityController;
    if (typeof factory !== 'string') throw Error('Bid viewability canonical controller is unavailable.');
    const setup = factory + '\n  var _adViewability=createAdViewabilityController(window,' +
      literal({...settings, siteId: input.core.siteId}) + `,function(nativeConsent){
    if(!_adReady||typeof _adReady.viewabilityConsent!=='function')return {ready:false,epoch:-1};
    return arguments.length?_adReady.viewabilityConsent(nativeConsent):_adReady.viewabilityConsent();
  });
  try{
    if(Object.prototype.hasOwnProperty.call(window,'__AD_VIEWABILITY'))_adViewability.stop();
    else Object.defineProperty(window,'__AD_VIEWABILITY',{value:Object.freeze({protocol:'ad-viewability-runtime-1',runtimeVersion:'3.31.0',snapshot:_adViewability.snapshot}),writable:false,configurable:false});
  }catch(_){_adViewability.stop();}
`;
    source = once(source, '  var _gamReporting=createGamReporting({\n', setup + '  var _gamReporting=createGamReporting({\n    bidViewability:_adViewability,\n');
    source = once(source, '  var _adReady=createAdReadiness(window,{\n', '  var _adReady=createAdReadiness(window,{\n    bidViewability:_adViewability,\n');
    source = once(source, '    _adConfiguredPb=pbjs;\n', '    _adConfiguredPb=pbjs;\n    try{_adViewability.configure(pbjs);}catch(_){}\n');
    source = once(source, '        window.adSlots[id] = slot;\n', '        window.adSlots[id] = slot;\n        try{_adViewability.defined(slot,id);}catch(_){}\n');
    source = once(source, '      var result = pageRequestMarker ? pageRequestMarker.dispatch(original,service,list,options) : original.call(service, list, options);',
      '      try{if(config.bidViewability)config.bidViewability.before(service,list);}catch(_){}\n      var result = pageRequestMarker ? pageRequestMarker.dispatch(original,service,list,options) : original.call(service, list, options);');
    const accepted = '    consent = {ready:!!ready, phase:phase, epoch:consent.epoch + (changed ? 1 : 0)};\n';
    source = once(source, accepted, accepted + '    try{if(changed&&options.bidViewability)options.bidViewability.consentChanged();}catch(_){}\n');
    const getter = `    viewabilityConsent:function(nativeData){
      var result={ready:consent.ready===true,epoch:consent.epoch};
      if(!arguments.length||!result.ready)return result;
      try{
        var unsafe=false,own=function(key){var property=nativeData&&Object.getOwnPropertyDescriptor(nativeData,key);if(property&&!Object.prototype.hasOwnProperty.call(property,'value')){unsafe=true;return undefined;}return property?property.value:undefined;};
        var scope=own('gdprApplies'),token=own('consentString'),additional=own('addtlConsent');
        var current=JSON.parse(consentKey);
        if(unsafe||typeof scope!=='boolean'||current[0]!==scope)result.ready=false;
        else if(scope===true){
          if(typeof token!=='string'||!token||token.length>65536||additional!=null&&typeof additional!=='string')result.ready=false;
          else result.ready=JSON.stringify([scope,token,additional||''])===consentKey;
        }
      }catch(_){result.ready=false;}
      return result;
    },
`;
    source = once(source, '    whenConsent:whenConsent, prebid:prebid, request:request, targeting:targeting,\n', getter + '    whenConsent:whenConsent, prebid:prebid, request:request, targeting:targeting,\n');
  }
  parse(source, {ecmaVersion: 2015});
  return {...previous, adsJs: source, adsMinJs: source, patches: [...previous.patches,
    settings.enabled ? '3.31.0: opt-in verified native display viewability uses exact owned dispatch and render-instance evidence with current consent/activity checks; ambiguous cases omit feedback without changing ad delivery' :
      '3.31.0: bid viewability is OFF; inherited delivery adds no feedback observers or senders',
    '3.31.0: viewability tracking pixels require a separate explicit option; native bidder callbacks and deferred billing remain separately identified, never proof of SSP acceptance or revenue']};
}
