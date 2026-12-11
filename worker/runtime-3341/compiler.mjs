import {parse} from 'acorn';
import {browserSources} from '../../.generated/runtime-3341-browser-source.mjs';
import {PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE} from '../../shared/runtime-branding/public-contract-v1.mjs';
import {validateManagedDisplayInput} from './configuration.mjs';
const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');

export function compileRuntime3341(input){
  const config=validateManagedDisplayInput(input);
  const code=`/* Managed display pilot 3.34.1: GAM/AdX, explicit lifecycle ownership. */\n(function(window){'use strict';\n${PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE}\n${Object.values(browserSources).join('\n')}\ncreateManagedDisplayRuntime(window,${literal(config)},{createConsent:createManagedConsentAuthority,createMetrics:createManagedRequestMetrics,createPageMarker:createGamPageRequestMarker,existingRuntime:existingAdRuntime});\n})(window);\n`;
  parse(code,{ecmaVersion:2015});
  // Canonical preparation verifies owned browser code. Publisher IDs and other
  // configured literal data must never be renamed or rejected as branding.
  return {adsJs:code,adsMinJs:code,warnings:['Managed GAM-only display pilot: connect the explicit lifecycle and business-signal API before publisher activation.'],patches:[
    '3.34.1 managed GAM-only ordinary-display pilot; explicit page and element handles replace automatic scanning',
    'CMP and explicit signal readiness guard every native request; document marker is not reset by a route',
    'Owned resources are disposed by page/instance identity; old cleanup cannot dispose a newer mount',
  ]};
}
