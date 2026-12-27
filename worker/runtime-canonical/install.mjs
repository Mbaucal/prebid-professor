import * as container3414Preview2 from '../runtime-3414-preview2/browser-container.mjs';
import * as legacyPublisher3414Preview2 from '../runtime-3414-preview2/browser-publisher-legacy.mjs';
import * as publisher3414Preview2 from '../runtime-3414-preview2/browser-publisher.mjs';
import * as gamAutomaticLazy3414Preview2 from '../runtime-3414-preview2/browser-gam-lazy.mjs';
import * as consentLifecycle3414 from '../runtime-3414/browser-consent-lifecycle.mjs';
import * as gamAutomaticLazy3413 from '../runtime-3413/browser-gam-lazy.mjs';
import * as sdk3412 from '../runtime-3412/browser-sdk-lease.mjs';
import * as identity3412 from '../runtime-3412/browser-identity.mjs';
import * as publisher3412 from '../runtime-3412/browser-publisher.mjs';
import * as operations3412 from '../runtime-3412/browser-operations.mjs';
import * as readiness3412 from '../runtime-3412/browser-readiness.mjs';
import * as cache3412 from '../runtime-3412/browser-bid-cache.mjs';
import * as placement3412 from '../runtime-3412/native-adapters.mjs';
import * as automaticLazy3412 from '../runtime-3412/browser-legacy-lazy.mjs';
import * as sdk3411 from '../runtime-3411/browser-sdk-lease.mjs';
import * as identity3411 from '../runtime-3411/browser-identity.mjs';
import * as publisher3411 from '../runtime-3411/browser-publisher.mjs';
import * as operations3411 from '../runtime-3411/browser-operations.mjs';
import * as readiness3411 from '../runtime-3411/browser-readiness.mjs';
import * as cache3411 from '../runtime-3411/browser-bid-cache.mjs';
import * as placement3411 from '../runtime-3411/native-adapters.mjs';
import * as sdk341 from '../runtime-341/browser-sdk-lease.mjs';
import * as identity341 from '../runtime-341/browser-identity.mjs';
import * as publisher341 from '../runtime-341/browser-publisher.mjs';
import * as operations341 from '../runtime-341/browser-operations.mjs';
import * as readiness341 from '../runtime-341/browser-readiness.mjs';
import * as cache341 from '../runtime-341/browser-bid-cache.mjs';
import * as placement341 from '../runtime-341/native-adapters.mjs';
import * as container339 from '../runtime-339/browser-container.mjs';
import * as layout339 from '../runtime-339/browser-layout.mjs';
import * as publisher339 from '../runtime-339/browser-publisher.mjs';
/** Canonical source text for functions that compilers embed in generated code.
 * Imported first by every Worker entry; see ./functions.mjs for why.
 * Only toString changes: the functions still run unchanged in the Worker.
 */
import * as cmp338 from '../runtime-338/browser-readiness.mjs';
import {canonicalSources} from '../../.generated/browser-canonical-source.mjs';
import {runtimeFunctions} from './functions.mjs';
import * as container3374 from '../runtime-3374/browser-container.mjs';
import * as layout3374 from '../runtime-3374/browser-layout.mjs';
import * as novosti3373 from '../runtime-3373/browser-layout.mjs';
import * as publisher337 from '../runtime-337/browser-publisher.mjs';
import * as publisher3371 from '../runtime-3371/snapshot.mjs';
import * as managed335 from '../runtime-335/browser-lifecycle.mjs';
import * as nextBrowser from '../runtime-next/browser-functions.mjs';
import * as storage3211 from '../runtime-3211/browser-storage.mjs';
import * as geoCountry from '../../shared/geo-country.mjs';

const stale = 'Run scripts/prepare-builtin-runtime.mjs before building the Worker.';

/** Fails at module load when a listed function or its prepared text is missing. */
export function installCanonicalText(listed, modules) {
  const paths = Object.keys(listed);
  if (paths.join('\n') !== Object.keys(modules).join('\n')) throw Error('Canonical browser text: the imported modules differ from the listed modules.');
  for (const path of paths) {
    const names = listed[path], texts = canonicalSources[path], namespace = modules[path];
    if (!texts || Object.keys(texts).join('\n') !== names.join('\n')) throw Error(`Canonical browser text for ${path} is missing or stale. ${stale}`);
    for (const name of names) {
      const fn = namespace[name], text = texts[name];
      if (typeof fn !== 'function') throw Error(`${path} no longer exports function ${name}, which generated code embeds.`);
      if (typeof text !== 'string') throw Error(`Canonical browser text for ${path} ${name} is missing. ${stale}`);
      if (Object.hasOwn(fn, 'toString')) throw Error(`${path} ${name} is listed twice or already has its own toString.`);
      Object.defineProperty(fn, 'toString', {value: function toString() { return text; }, enumerable: false, writable: false, configurable: false});
    }
  }
}

installCanonicalText(runtimeFunctions, {
  'worker/runtime-3414-preview2/browser-container.mjs': container3414Preview2,
  'worker/runtime-3414-preview2/browser-publisher-legacy.mjs': legacyPublisher3414Preview2,
  'worker/runtime-3414-preview2/browser-publisher.mjs': publisher3414Preview2,
  'worker/runtime-3414-preview2/browser-gam-lazy.mjs': gamAutomaticLazy3414Preview2,
  'worker/runtime-3414/browser-consent-lifecycle.mjs': consentLifecycle3414,
  'worker/runtime-3413/browser-gam-lazy.mjs': gamAutomaticLazy3413,
  'worker/runtime-3412/browser-sdk-lease.mjs': sdk3412,
  'worker/runtime-3412/browser-identity.mjs': identity3412,
  'worker/runtime-3412/browser-publisher.mjs': publisher3412,
  'worker/runtime-3412/browser-operations.mjs': operations3412,
  'worker/runtime-3412/browser-readiness.mjs': readiness3412,
  'worker/runtime-3412/browser-bid-cache.mjs': cache3412,
  'worker/runtime-3412/native-adapters.mjs': placement3412,
  'worker/runtime-3412/browser-legacy-lazy.mjs': automaticLazy3412,
  'worker/runtime-3411/browser-sdk-lease.mjs': sdk3411,
  'worker/runtime-3411/browser-identity.mjs': identity3411,
  'worker/runtime-3411/browser-publisher.mjs': publisher3411,
  'worker/runtime-3411/browser-operations.mjs': operations3411,
  'worker/runtime-3411/browser-readiness.mjs': readiness3411,
  'worker/runtime-3411/browser-bid-cache.mjs': cache3411,
  'worker/runtime-3411/native-adapters.mjs': placement3411,
  'worker/runtime-341/browser-sdk-lease.mjs': sdk341,
  'worker/runtime-341/browser-identity.mjs': identity341,
  'worker/runtime-341/browser-publisher.mjs': publisher341,
  'worker/runtime-341/browser-operations.mjs': operations341,
  'worker/runtime-341/browser-readiness.mjs': readiness341,
  'worker/runtime-341/browser-bid-cache.mjs': cache341,
  'worker/runtime-341/native-adapters.mjs': placement341,
  'worker/runtime-339/browser-container.mjs': container339,
  'worker/runtime-339/browser-layout.mjs': layout339,
  'worker/runtime-339/browser-publisher.mjs': publisher339,
  'worker/runtime-338/browser-readiness.mjs': cmp338,
  'worker/runtime-3374/browser-container.mjs': container3374,
  'worker/runtime-3374/browser-layout.mjs': layout3374,
  'worker/runtime-3373/browser-layout.mjs': novosti3373,
  'worker/runtime-337/browser-publisher.mjs': publisher337,
  'worker/runtime-3371/snapshot.mjs': publisher3371,
  'worker/runtime-335/browser-lifecycle.mjs': managed335,
  'worker/runtime-next/browser-functions.mjs': nextBrowser,
  'worker/runtime-3211/browser-storage.mjs': storage3211,
  'shared/geo-country.mjs': geoCountry,
});
