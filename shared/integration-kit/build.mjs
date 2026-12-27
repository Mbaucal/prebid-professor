/** Integration examples for the explicitly selected managed display runtime. */
export const INTEGRATION_KIT_FORMATS = Object.freeze(['html', 'react', 'both']);
export function normalizeIntegrationKitFormat(value) {
  if (value === undefined) return 'both';
  if (!INTEGRATION_KIT_FORMATS.includes(value)) throw new TypeError('Choose HTML, React or both for the integration kit.');
  return value;
}
export function isManagedIntegrationRuntime(pin) {
  return pin?.runtimeId === 'ad-runtime-3.34.0' && pin.runtimeVersion === '3.34.0';
}
export function expectedIntegrationKitFiles(value) {
  const format = normalizeIntegrationKitFormat(value);
  return ['integration/README.txt', 'integration/manifest.json',
    'integration/shared/ad-runtime-loader.js', 'integration/shared/ad-runtime-loader.d.ts',
    ...(format === 'html' || format === 'both' ? ['integration/html/index.html'] : []),
    ...(format === 'react' || format === 'both' ? ['integration/react/AdRuntime.tsx', 'integration/react/Example.tsx', 'integration/react/README.txt'] : [])].sort();
}

/** Literal source stays byte-identical when the production Worker is bundled. */
export const adRuntimeLoaderSource = String.raw`export function createAdRuntimeLoader(win) {
  return function loadAdRuntime(options) {
    if (!win || !win.document) return Promise.reject(new Error('Load the ad runtime in a browser effect, after hydration.'));
    options = options || {};
    var doc = win.document, registryKey = Symbol.for('ad.runtime.integration-loader.v1'), registry;
    function address(value) {
      if (typeof value !== 'string' || !value) throw new TypeError('Provide the hosted ad script URL.');
      var url = new win.URL(value, registry && registry.baseURI || doc.baseURI);
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.origin === win.location.origin)) throw new TypeError('Use HTTPS for hosted ad libraries.');
      return url.href;
    }
    try {
      registry = win[registryKey];
      if (!registry) {
        registry = {schemaVersion: 1, baseURI: doc.baseURI, scripts: new Map(), runtimeUrl: null, runtimePromise: null};
        Object.defineProperty(win, registryKey, {value: registry, configurable: false, writable: false});
      }
      if (registry.schemaVersion !== 1 || !(registry.scripts instanceof Map)) throw new Error('Another ad loader owns this document.');
      var runtimeUrl = address(options.runtimeUrl);
      var gptUrl = address(options.gptUrl || 'https://securepubads.g.doubleclick.net/tag/js/gpt.js');
      var nonce = options.nonce === undefined ? '' : options.nonce;
      if (typeof nonce !== 'string') throw new TypeError('The CSP nonce must be a string.');
      var timeoutMs = options.timeoutMs === undefined ? 15000 : options.timeoutMs;
      if (!Number.isFinite(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000) throw new TypeError('Use a library load deadline between 100 and 60000 milliseconds.');
      if (registry.runtimeUrl && registry.runtimeUrl !== runtimeUrl) throw new Error('One ad runtime URL is allowed per document.');
    } catch (error) { return Promise.reject(error); }
    function runtime() {
      var api = win.adRuntime;
      if (!api) return null;
      if (api.protocol !== 'managed-display-v1' || typeof api.beginPage !== 'function' || typeof api.setSignals !== 'function' || typeof api.registerSlot !== 'function' || typeof api.disposeSlot !== 'function' || typeof api.disposePage !== 'function') throw new Error('The loaded script does not support managed display integration.');
      return api;
    }
    function gptReady() { return !!(win.googletag && win.googletag.apiReady); }
    function scriptOnce(url, isReady) {
      if (isReady && isReady()) return Promise.resolve();
      if (registry.scripts.has(url)) return registry.scripts.get(url);
      var promise = new Promise(function(resolve, reject) {
        var owned = false, settled = false, timer = null;
        var script = Array.prototype.slice.call(doc.scripts || []).find(function(item) { return item.src === url; });
        if (!script) {
          script = doc.createElement('script'); owned = true; script.async = true; script.src = url;
          if (nonce) { script.nonce = nonce; script.setAttribute('nonce', nonce); }
          script.setAttribute('data-ad-runtime-kit', '1');
        }
        function finish(error) {
          if (settled) return; settled = true;
          if (timer !== null) win.clearTimeout(timer);
          script.removeEventListener('load', loaded); script.removeEventListener('error', failed);
          if (error) {
            if (owned && script.parentNode) script.parentNode.removeChild(script);
            reject(error);
          } else resolve();
        }
        function loaded() { finish(); }
        function failed() { finish(new Error('An ad library could not be loaded. Check its URL, CSP and network access.')); }
        script.addEventListener('load', loaded); script.addEventListener('error', failed);
        // A deadline reports a library load failure. It never grants ad consent.
        timer = win.setTimeout(function() { finish(new Error('An ad library did not finish loading. Retry after checking its URL and CSP.')); }, timeoutMs);
        if (isReady && isReady()) { finish(); return; }
        if (owned) (doc.head || doc.documentElement).appendChild(script);
      });
      registry.scripts.set(url, promise);
      promise.catch(function() { if (registry.scripts.get(url) === promise) registry.scripts.delete(url); });
      return promise;
    }
    try {
      var existing = runtime();
      if (existing) { registry.runtimeUrl = runtimeUrl; return Promise.resolve(existing); }
    } catch (error) { return Promise.reject(error); }
    if (registry.runtimePromise) return registry.runtimePromise;
    registry.runtimeUrl = runtimeUrl;
    var loading = scriptOnce(gptUrl, gptReady).then(function() { return scriptOnce(runtimeUrl, function() { return !!runtime(); }); }).then(function() {
      var api = runtime();
      if (!api) throw new Error('The hosted ad script did not expose the managed display API. Select the managed display package.');
      return api;
    });
    registry.runtimePromise = loading;
    loading.catch(function() {
      if (registry.runtimePromise === loading) { registry.runtimePromise = null; registry.runtimeUrl = null; }
    });
    return loading;
  };
}

export function loadAdRuntime(options) {
  return createAdRuntimeLoader(typeof window === 'undefined' ? null : window)(options);
}
`;

const encode = new TextEncoder();
const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
const literal = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const loaderTypes = `export type Keywords = Readonly<Record<string, string | readonly string[]>>;
export interface PageHandle { readonly __pageHandle: unique symbol }
export interface SlotHandle { readonly __slotHandle: unique symbol }
export interface ManagedDisplayRuntime {
  readonly protocol: 'managed-display-v1';
  beginPage(context: {key: string; keywords?: Keywords; signalsReady?: boolean}): PageHandle;
  setSignals(page: PageHandle, signals: {keywords: Keywords; signalsReady: boolean}): boolean;
  registerSlot(page: PageHandle, position: {id: string; element: HTMLElement}): SlotHandle;
  disposeSlot(slot: SlotHandle): boolean;
  disposePage(page: PageHandle): boolean;
  inspect(): Readonly<Record<string, unknown>>;
}
export function loadAdRuntime(options: {runtimeUrl: string; nonce?: string; gptUrl?: string; timeoutMs?: number}): Promise<ManagedDisplayRuntime>;
`;

const reactProvider = String.raw`'use client';

import {createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {CSSProperties, ReactNode} from 'react';
import {loadAdRuntime} from '../shared/ad-runtime-loader.js';
import type {Keywords, ManagedDisplayRuntime, PageHandle, SlotHandle} from '../shared/ad-runtime-loader.js';

type Lease = {api: ManagedDisplayRuntime; page: PageHandle; pageKey: string; runtimeUrl: string; isActive: () => boolean};
type RuntimeContext = {lease: Lease | null; reportError: (error: unknown) => void};
const Context = createContext<RuntimeContext | null>(null);
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export type AdRuntimeProviderProps = {
  runtimeUrl: string;
  pageKey: string;
  keywords: Keywords;
  signalsReady: boolean;
  nonce?: string;
  retryKey?: string | number;
  onError?: (error: Error) => void;
  children: ReactNode;
};

/** One provider above the routed content. Status updates do not create a page. */
export function AdRuntimeProvider({runtimeUrl, pageKey, keywords, signalsReady, nonce, retryKey, onError, children}: AdRuntimeProviderProps) {
  const [lease, setLease] = useState<Lease | null>(null);
  const current = useRef({keywords, signalsReady, nonce, onError});
  // Async callbacks may read committed props only; a concurrent render can abort.
  useBrowserLayoutEffect(() => { current.current = {keywords, signalsReady, nonce, onError}; }, [keywords, signalsReady, nonce, onError]);
  const reportError = useCallback((error: unknown) => {
    const detail = error instanceof Error ? error : new Error('Ad integration failed.');
    try { current.current.onError?.(detail); } catch { /* Keep publisher content usable. */ }
  }, []);

  useBrowserLayoutEffect(() => {
    let cancelled = false;
    let owned: Lease | null = null;
    loadAdRuntime({runtimeUrl, nonce: current.current.nonce}).then(api => {
      if (cancelled) return;
      const page = api.beginPage({key: pageKey, keywords: current.current.keywords, signalsReady: current.current.signalsReady});
      if (cancelled) { api.disposePage(page); return; }
      owned = {api, page, pageKey, runtimeUrl, isActive: () => !cancelled};
      setLease(owned);
    }).catch(error => { if (!cancelled) reportError(error); });
    return () => {
      cancelled = true;
      if (owned) { try { owned.api.disposePage(owned.page); } catch (error) { reportError(error); } }
    };
  }, [runtimeUrl, pageKey, retryKey, reportError]);

  // Never expose the previous route's lease during a new route render.
  const active = lease?.pageKey === pageKey && lease.runtimeUrl === runtimeUrl && lease.isActive() ? lease : null;
  useBrowserLayoutEffect(() => {
    if (!active || !active.isActive()) return;
    try { active.api.setSignals(active.page, {keywords, signalsReady}); } catch (error) { reportError(error); }
  }, [active, keywords, signalsReady, reportError]);
  const context = useMemo(() => ({lease: active, reportError}), [active, reportError]);
  return <Context.Provider value={context}>{children}</Context.Provider>;
}

export function AdSlot({id, className, style}: {id: string; className?: string; style?: CSSProperties}) {
  const context = useContext(Context);
  const element = useRef<HTMLDivElement>(null);
  const lease = context?.lease;
  const reportError = context?.reportError;
  useBrowserLayoutEffect(() => {
    if (!lease || !lease.isActive() || !element.current) return;
    let slot: SlotHandle;
    try { slot = lease.api.registerSlot(lease.page, {id, element: element.current}); }
    catch (error) { reportError?.(error); return; }
    return () => { try { lease.api.disposeSlot(slot); } catch (error) { reportError?.(error); } };
  }, [lease, id, reportError]);
  return <div id={id} ref={element} className={className ?? 'wrapperAd'} style={style}/>;
}
`;

function reactExample(ids) {
  return `'use client';

import {useMemo} from 'react';
import {AdRuntimeProvider, AdSlot} from './AdRuntime';

const positions = ${literal(ids)};

export type PublisherAdPolicy = {
  loaded: boolean;
  mode: 'promo' | 'normal';
  category: string;
  pageType: string;
};

/** Connect policy to your existing account/business state; no endpoint is assumed. */
export function PublisherAds({runtimeUrl, pageKey, policy}: {runtimeUrl: string; pageKey: string; policy: PublisherAdPolicy}) {
  const keywords = useMemo(() => ({
    category: policy.category,
    pageType: policy.pageType,
    ad_mode: policy.mode,
  }), [policy.category, policy.pageType, policy.mode]);
  return <AdRuntimeProvider runtimeUrl={runtimeUrl} pageKey={pageKey}
    keywords={keywords} signalsReady={policy.loaded}
    onError={error => console.warn('[Ad runtime]', error.message)}>
    {positions.map(id => <AdSlot key={id} id={id}/>)}
  </AdRuntimeProvider>;
}
`;
}

function htmlExample(ids, siteName) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HTML integration — ${escapeHtml(siteName)}</title>
<!-- Keep the approved CMP before ad libraries. Use this method OR the React provider. -->
<link rel="stylesheet" href="../../min-height.css">
</head><body>
${ids.map(id => `<div id="${escapeHtml(id)}" class="wrapperAd"></div>`).join('\n')}
<script type="module">
import {loadAdRuntime} from '../shared/ad-runtime-loader.js';
const api = await loadAdRuntime({runtimeUrl: new URL('../../ads.js', import.meta.url).href});
const page = api.beginPage({key: 'initial', keywords: {}, signalsReady: false});
const slots = ${literal(ids)}.map(id => api.registerSlot(page, {id, element: document.getElementById(id)}));
// Call this only when the publisher's business status is known. It is not CMP consent.
window.updatePublisherAdSignals = ({keywords, signalsReady}) => api.setSignals(page, {keywords, signalsReady});
window.addEventListener('pagehide', event => {
  // Back/forward cache restores this same document. The runtime parks and resumes it.
  if (event.persisted) return;
  slots.forEach(slot => api.disposeSlot(slot));
  api.disposePage(page);
});
</script>
</body></html>
`;
}

const reactReadme = `React managed display integration

Copy react/ and shared/ together into your application's source tree. React is supplied by the host application; no React copy is loaded by ads.js. Import AdRuntimeProvider and AdSlot from AdRuntime.tsx. Use one provider above routed content, one AdSlot for each configured unique ID, and include the package's min-height.css through your app's CSS workflow.

runtimeUrl is the existing public hosted ads.js URL. Host the compact ads.min.js under that public name as described in the package README. Keep the site's approved CMP before ad libraries. Do not also include implementation.html's script tags, another ad loader or a second provider. The helper loads GPT and the ad runtime once per document, including React StrictMode; component cleanup releases only the matching page/slot handles.

Signals
Example.tsx accepts the publisher's policy object. loaded=false keeps requests waiting. When the host account/business logic finishes, pass loaded=true and the current mode/category/pageType. This is NOT a sample network endpoint and does not detect a new visitor or count days. The host decides the policy. Do not pass email, account IDs or other personal identifiers as keywords.

ad_mode with promo/normal is an EXAMPLE. Select your exact key and values in the runtime's key-value rule, and configure GAM exclusions and self-promo targeting for the same pair. Keep loaded=false while that decision is unknown. signalsReady is separate from CMP permission; neither a React status nor a timeout grants consent. Changing keywords/readiness calls setSignals and does not begin a new page or force refresh. Missing values are not an instruction to wait once the host has explicitly declared readiness.

Routes
Pass a pageKey that changes only for a real routed content transition. In Next.js App Router, usePathname() from next/navigation can supply it in a client component; keep the provider in the layout. In React Router, useLocation().pathname can supply it above the route content. Decide explicitly whether a query change creates a new content page. Do not use random keys, Date.now(), React render counts, user IDs or private URL parameters. Browser back/forward must update the same router-derived prop.

SSR/hydration
The supplied components are client components and access window/document only in effects or refs. Render the same AdSlot IDs on the server and client. Do not put scripts into every slot component. StrictMode's development probe mount is disposable; a genuine later remount creates a fresh slot instance.

Scope
This pilot supports configured ordinary GAM/AdX display positions. Prebid, Sticky, TakeOver, Interstitial, video and new popup inventory are not enabled by these examples. Existing aq_page_request=first is at most once per document; a React route is not automatically a new counted page or a new A/B assignment. No paid page counter is included.

Verify on authorized staging with synthetic/test inventory: initial load, pending status/CMP, promo-to-normal, A-B-A navigation, same-ID remount, StrictMode and quick route changes. Confirm current targeting in the actual GAM request. The package does not create GAM entities or edit the publisher application.
`;

/** Pure deterministic files. Runtime bytes and publisher settings are not modified. */
export function buildIntegrationKit({format, units, siteName}) {
  format = normalizeIntegrationKitFormat(format);
  if (!Array.isArray(units) || units.some(unit => !unit || typeof unit.id !== 'string' || !unit.id)) throw new TypeError('Integration examples require configured position IDs.');
  const ids = units.map(unit => unit.id);
  if (new Set(ids).size !== ids.length) throw new TypeError('Integration examples require unique position IDs.');
  const files = Object.create(null);
  const add = (name, value) => { files[name] = encode.encode(value); };
  add('integration/shared/ad-runtime-loader.js', adRuntimeLoaderSource);
  add('integration/shared/ad-runtime-loader.d.ts', loaderTypes);
  if (format === 'html' || format === 'both') add('integration/html/index.html', htmlExample(ids, siteName));
  if (format === 'react' || format === 'both') {
    add('integration/react/AdRuntime.tsx', reactProvider);
    add('integration/react/Example.tsx', reactExample(ids));
    add('integration/react/README.txt', reactReadme);
  }
  add('integration/README.txt', `Managed display integration kit — ${String(siteName)}\n\nFormat: ${format}\nConfigured positions: ${ids.join(', ')}\n\nChoose ONE installation method per document. HTML and React use the same managed display runtime; do not load both examples together. The library helper does not create or change consent. Upload the approved compact script under your existing public ads.js URL. Static hosting and subsequent script management keep the existing workflow.\n\nThe HTML example starts with signalsReady=false and exposes updatePublisherAdSignals({keywords,signalsReady}). Connect this to the actual CMS decision, for example {keywords:{category:'Naslovna',pageType:'home',ad_mode:'promo'},signalsReady:true} AFTER the publisher knows its policy. These key names/values are examples, not fixed Member fields. Never mark readiness merely because a timer elapsed. In React, connect the same decision through Example.tsx's policy props.\n\nOn browser back/forward-cache restore, the same document and handles are retained. The runtime parks during pagehide and checks consent again when it resumes; the HTML driver does not destroy a persisted page. An ordinary page exit disposes the owned handles. Restore does not reset aq_page_request or reselect an A/B variant. The host must still provide any changed business signals.\n\nThe root implementation.html is the saved package preview/setup page. Use the selected integration files for production application wiring; do not combine its script tags with the React provider. No publisher code, live GAM inventory or saved configuration is changed by generating this kit.\n`);
  add('integration/manifest.json', JSON.stringify({schemaVersion: 1, protocol: 'managed-display-v1', format, positions: ids, files: Object.keys(files).sort()}, null, 2) + '\n');
  return files;
}
