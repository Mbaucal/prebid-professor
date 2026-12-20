/** Integration examples for the explicitly selected managed display runtime. */
export const INTEGRATION_KIT_FORMATS = Object.freeze(['html', 'react', 'both']);
export function normalizeIntegrationKitFormat(value) {
  if (value === undefined) return 'both';
  if (!INTEGRATION_KIT_FORMATS.includes(value)) throw new TypeError('Choose HTML, React or both for the integration kit.');
  return value;
}
export function isManagedIntegrationRuntime(pin) {
  return pin?.runtimeId === 'ad-runtime-3.34.1' && pin.runtimeVersion === '3.34.1'
    || pin?.runtimeId === 'ad-runtime-3.35.0' && pin.runtimeVersion === '3.35.0';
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
      var hasPrebid = options.prebidUrl !== undefined || options.prebidVersion !== undefined;
      if (hasPrebid && (typeof options.prebidUrl !== 'string' || typeof options.prebidVersion !== 'string' || !/^v?[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$/.test(options.prebidVersion))) throw new TypeError('Provide the pinned Prebid URL and version together.');
      var prebidUrl = hasPrebid ? address(options.prebidUrl) : null;
      var prebidVersion = hasPrebid ? options.prebidVersion.replace(/^v/, '') : null;
      var nonce = options.nonce === undefined ? '' : options.nonce;
      if (typeof nonce !== 'string') throw new TypeError('The CSP nonce must be a string.');
      var timeoutMs = options.timeoutMs === undefined ? 15000 : options.timeoutMs;
      if (!Number.isFinite(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000) throw new TypeError('Use a library load deadline between 100 and 60000 milliseconds.');
      if (registry.runtimeUrl && registry.runtimeUrl !== runtimeUrl) throw new Error('One ad runtime URL is allowed per document.');
      if (registry.prebidConfigured !== undefined && (registry.prebidConfigured !== hasPrebid || registry.prebidUrl !== prebidUrl || registry.prebidVersion !== prebidVersion)) throw new Error('One pinned Prebid URL and version are allowed per document.');
    } catch (error) { return Promise.reject(error); }
    function runtime() {
      var api = win.adRuntime;
      if (!api) return null;
      if (api.protocol !== 'managed-display-v1' || typeof api.beginPage !== 'function' || typeof api.setSignals !== 'function' || typeof api.registerSlot !== 'function' || typeof api.disposeSlot !== 'function' || typeof api.disposePage !== 'function' || typeof api.subscribeStatus !== 'function') throw new Error('The loaded script does not support managed display integration.');
      return api;
    }
    function gptReady() { return !!(win.googletag && win.googletag.apiReady); }
    function prebidReady() {
      var sdk = win.pbjs;
      if (!sdk) return false;
      // A publisher may create the standard queue before its pinned SDK loads.
      if (sdk.version === undefined && Array.isArray(sdk.que) && sdk.requestBids === undefined && sdk.setConfig === undefined && sdk.onEvent === undefined) return false;
      if (typeof sdk.version !== 'string' || sdk.version.replace(/^v/, '') !== prebidVersion || typeof sdk.requestBids !== 'function' || typeof sdk.setConfig !== 'function' || typeof sdk.onEvent !== 'function') throw new Error('The existing Prebid SDK does not match the selected package version or API.');
      if (!registry.scripts.has(prebidUrl) && !Array.prototype.slice.call(doc.scripts || []).some(function(item) { return item.src === prebidUrl; })) throw new Error('The existing Prebid SDK URL cannot be verified against the selected package.');
      return true;
    }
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
      if (hasPrebid && win.pbjs) prebidReady();
      if (existing) {
        if (hasPrebid && !prebidReady()) throw new Error('The existing ad runtime is missing its selected Prebid SDK.');
        registry.runtimeUrl = runtimeUrl; registry.prebidConfigured = hasPrebid; registry.prebidUrl = prebidUrl; registry.prebidVersion = prebidVersion;
        return Promise.resolve(existing);
      }
    } catch (error) { return Promise.reject(error); }
    if (registry.runtimePromise) return registry.runtimePromise;
    registry.runtimeUrl = runtimeUrl;
    registry.prebidConfigured = hasPrebid; registry.prebidUrl = prebidUrl; registry.prebidVersion = prebidVersion;
    function waitForRuntime() {
      return new Promise(function(resolve, reject) {
        var poll = null, deadline = null, settled = false;
        function finish(error, api) {
          if (settled) return; settled = true;
          if (poll !== null) win.clearTimeout(poll);
          if (deadline !== null) win.clearTimeout(deadline);
          if (error) reject(error); else resolve(api);
        }
        function probe() {
          poll = null;
          try { var api = runtime(); if (api) { finish(null, api); return; } }
          catch (error) { finish(error); return; }
          if (!settled) poll = win.setTimeout(probe, 25);
        }
        // An outer A/B script may load before its selected variant exposes the
        // API. Wait for that verified public contract, never start another arm.
        deadline = win.setTimeout(function() { finish(new Error('The hosted ad script did not expose the managed display API before its deadline. Check the selected package and loader.')); }, timeoutMs);
        probe();
      });
    }
    var loading = scriptOnce(gptUrl, gptReady).then(function() {
      if (!hasPrebid) return;
      return scriptOnce(prebidUrl, prebidReady).then(function() { if (!prebidReady()) throw new Error('The pinned Prebid script did not expose the selected SDK.'); });
    }).then(function() { return scriptOnce(runtimeUrl, function() { return !!runtime(); }); }).then(waitForRuntime);
    registry.runtimePromise = loading;
    loading.catch(function() {
      if (registry.runtimePromise === loading) { registry.runtimePromise = null; registry.runtimeUrl = null; }
    });
    return loading;
  };
}

/** Bounded diagnostics only: no keywords, private page keys or response objects. */
export function describeAdRuntimeStatus(snapshot, signalsReady) {
  var value = snapshot && typeof snapshot === 'object' ? snapshot : {};
  function own(object, key) {
    if (!object || typeof object !== 'object') return undefined;
    var field = Object.getOwnPropertyDescriptor(object, key);
    return field && Object.prototype.hasOwnProperty.call(field, 'value') ? field.value : undefined;
  }
  function count(object, key) {
    var value = own(object, key);
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(value, 1000000000) : 0;
  }
  var rawPhase = own(value, 'phase');
  var phase = typeof rawPhase === 'string' && /^[a-z0-9-]{1,80}$/.test(rawPhase) ? rawPhase : 'unknown';
  var waitingFor = phase === 'signals-pending' ? 'business-signals' : /^cmp-|^consent-/.test(phase) || ['scope-unknown','user-decision','decision-ready'].indexOf(phase) >= 0 ? 'cmp'
    : phase === 'gpt-pending' ? 'gpt' : phase === 'libraries-loading' ? 'libraries' : phase === 'failed' ? 'failed' : 'none';
  var output = {phase: phase, waitingFor: waitingFor, signalsReady: signalsReady === true,
    pageEpoch: count(value, 'pageEpoch'), waitingMs: count(value, 'waitingMs'), stalled: own(value, 'stalled') === true};
  var resources = own(value, 'resources'), totals = own(value, 'totals');
  output.resources = {}; output.totals = {};
  ['activePages','activeSlots','activeTimers','cmpTimers','observedElements','pendingGptCallbacks','pendingConsentCallbacks','statusSubscribers'].forEach(function(key) { output.resources[key] = count(resources, key); });
  ['registered','disposed','requests','canceled','errors'].forEach(function(key) { output.totals[key] = count(totals, key); });
  var failure = own(value, 'failure');
  output.failure = own(failure, 'code') === 'gpt-ownership-error' ? {code: 'gpt-ownership-error', message: 'Another GPT controller already owns initial ad requests. Use one controller for these positions.'} : null;
  return output;
}

export function loadAdRuntime(options) {
  return createAdRuntimeLoader(typeof window === 'undefined' ? null : window)(options);
}
`;

const encode = new TextEncoder();
const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
const literal = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const loaderTypes = `export type KeywordScalar = string | number | boolean;
export type Keywords = Readonly<Record<string, KeywordScalar | readonly KeywordScalar[]>>;
export interface PageHandle { readonly __pageHandle: unique symbol }
export interface SlotHandle { readonly __slotHandle: unique symbol }
export interface AdRuntimeStatus {
  readonly phase: string;
  readonly waitingFor: 'libraries' | 'business-signals' | 'cmp' | 'gpt' | 'none' | 'failed';
  readonly signalsReady: boolean;
  readonly pageEpoch: number;
  readonly waitingMs: number;
  readonly stalled: boolean;
  readonly resources: Readonly<Record<string, number>>;
  readonly totals: Readonly<Record<string, number>>;
  readonly failure: {readonly code: 'gpt-ownership-error'; readonly message: string} | null;
}
export interface ManagedDisplayRuntime {
  readonly protocol: 'managed-display-v1';
  beginPage(context: {key: string; keywords?: Keywords; signalsReady?: boolean}): PageHandle;
  setSignals(page: PageHandle, signals: {keywords: Keywords; signalsReady: boolean}): boolean;
  registerSlot(page: PageHandle, position: {id: string; element: HTMLElement}): SlotHandle | null;
  disposeSlot(slot: SlotHandle): boolean;
  disposePage(page: PageHandle): boolean;
  subscribeStatus(listener: (status: Readonly<Record<string, unknown>>) => void): () => void;
  inspect(): Readonly<Record<string, unknown>>;
}
export function describeAdRuntimeStatus(snapshot: unknown, signalsReady: boolean): AdRuntimeStatus;
export function loadAdRuntime(options: {runtimeUrl: string; prebidUrl?: string; prebidVersion?: string; nonce?: string; gptUrl?: string; timeoutMs?: number}): Promise<ManagedDisplayRuntime>;
`;

const reactProvider = String.raw`'use client';

import {createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {CSSProperties, ReactNode} from 'react';
import {loadAdRuntime, describeAdRuntimeStatus} from '../shared/ad-runtime-loader.js';
import type {AdRuntimeStatus, Keywords, ManagedDisplayRuntime, PageHandle, SlotHandle} from '../shared/ad-runtime-loader.js';
export type {AdRuntimeStatus} from '../shared/ad-runtime-loader.js';

type Lease = {api: ManagedDisplayRuntime; page: PageHandle; pageKey: string; runtimeUrl: string; prebidUrl?: string; prebidVersion?: string; isActive: () => boolean};
type RuntimeContext = {lease: Lease | null; reportError: (error: unknown) => void};
const Context = createContext<RuntimeContext | null>(null);
const elementOwners = new WeakMap<HTMLElement, object>();
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export type AdRuntimeProviderProps = {
  runtimeUrl: string;
  prebidUrl?: string;
  prebidVersion?: string;
  pageKey: string;
  keywords: Keywords;
  signalsReady: boolean;
  nonce?: string;
  retryKey?: string | number;
  onError?: (error: Error) => void;
  onStatus?: (status: AdRuntimeStatus) => void;
  children: ReactNode;
};

/** One provider above routed content. Business updates do not create a page. */
export function AdRuntimeProvider({runtimeUrl, prebidUrl, prebidVersion, pageKey, keywords, signalsReady, nonce, retryKey, onError, onStatus, children}: AdRuntimeProviderProps) {
  const [lease, setLease] = useState<Lease | null>(null);
  const current = useRef({keywords, signalsReady, nonce, onError, onStatus});
  // Async callbacks may read committed props only; a concurrent render can abort.
  useBrowserLayoutEffect(() => { current.current = {keywords, signalsReady, nonce, onError, onStatus}; }, [keywords, signalsReady, nonce, onError, onStatus]);
  const reportError = useCallback((error: unknown) => {
    const detail = error instanceof Error ? error : new Error('Ad integration failed.');
    try { current.current.onError?.(detail); } catch { /* Keep publisher content usable. */ }
  }, []);
  const reportStatus = useCallback((snapshot: unknown) => {
    const status = describeAdRuntimeStatus(snapshot, current.current.signalsReady);
    try { current.current.onStatus?.(status); } catch { /* Diagnostics never change delivery policy. */ }
  }, []);

  useBrowserLayoutEffect(() => {
    let cancelled = false;
    let owned: Lease | null = null;
    let unsubscribe: (() => void) | null = null;
    reportStatus({phase: 'libraries-loading'});
    loadAdRuntime({runtimeUrl, prebidUrl, prebidVersion, nonce: current.current.nonce}).then(api => {
      if (cancelled) return;
      const page = api.beginPage({key: pageKey, keywords: current.current.keywords, signalsReady: current.current.signalsReady});
      if (cancelled) { api.disposePage(page); return; }
      owned = {api, page, pageKey, runtimeUrl, prebidUrl, prebidVersion, isActive: () => !cancelled};
      unsubscribe = api.subscribeStatus(status => { if (!cancelled) reportStatus(status); });
      setLease(owned);
    }).catch(error => { if (!cancelled) { reportStatus({phase: 'failed'}); reportError(error); } });
    return () => {
      cancelled = true;
      if (unsubscribe) { try { unsubscribe(); } catch (error) { reportError(error); } }
      if (owned) { try { owned.api.disposePage(owned.page); } catch (error) { reportError(error); } }
    };
  }, [runtimeUrl, prebidUrl, prebidVersion, pageKey, retryKey, reportError, reportStatus]);

  // Never expose the previous route's lease during a new route render.
  const active = lease?.pageKey === pageKey && lease.runtimeUrl === runtimeUrl && lease.prebidUrl === prebidUrl && lease.prebidVersion === prebidVersion && lease.isActive() ? lease : null;
  useBrowserLayoutEffect(() => {
    if (!active || !active.isActive()) return;
    try { active.api.setSignals(active.page, {keywords, signalsReady}); } catch (error) { reportError(error); }
  }, [active, keywords, signalsReady, reportError]);
  const context = useMemo(() => ({lease: active, reportError}), [active, reportError]);
  return <Context.Provider value={context}>{children}</Context.Provider>;
}

export function AdSlot({id, className, style}: {id: string; className?: string; style?: CSSProperties}) {
  const context = useContext(Context);
  if (!context) throw new Error('AdSlot must be rendered inside AdRuntimeProvider.');
  const element = useRef<HTMLDivElement>(null);
  const {lease, reportError} = context;
  useBrowserLayoutEffect(() => {
    if (!lease || !lease.isActive() || !element.current) return;
    const node = element.current, owner = {};
    if (node.id) { reportError(new Error('AdSlot IDs are assigned by its registration effect. Remove the manually assigned ID.')); return; }
    elementOwners.set(node, owner);
    node.id = id;
    let slot: SlotHandle | null = null;
    function clearOwnedId() {
      if (elementOwners.get(node) !== owner) return;
      if (node.id === id) node.removeAttribute('id');
      elementOwners.delete(node);
    }
    try { slot = lease.api.registerSlot(lease.page, {id, element: node}); }
    catch (error) { clearOwnedId(); reportError(error); return; }
    if (!slot || !lease.isActive()) {
      if (slot) { try { lease.api.disposeSlot(slot); } catch (error) { reportError(error); } }
      clearOwnedId();
      if (!slot) reportError(new Error('The current ad page is no longer active.'));
      return;
    }
    const registeredSlot = slot;
    return () => {
      try { lease.api.disposeSlot(registeredSlot); } catch (error) { reportError(error); }
      finally { clearOwnedId(); }
    };
  }, [lease, id, reportError]);
  // Hidden Activity routes retain this element. The ID exists only while its
  // layout effect is connected; this stable marker can reserve SSR layout.
  return <div data-ad-position={id} ref={element} className={className ?? 'wrapperAd'} style={style}/>;
}
`;

function reactExample(ids, prebidVersion) {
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
export function PublisherAds({runtimeUrl, ${prebidVersion ? 'prebidUrl, ' : ''}pageKey, policy}: {runtimeUrl: string; ${prebidVersion ? 'prebidUrl: string; ' : ''}pageKey: string; policy: PublisherAdPolicy}) {
  const keywords = useMemo(() => ({
    category: policy.category,
    pageType: policy.pageType,
    ad_mode: policy.mode,
  }), [policy.category, policy.pageType, policy.mode]);
  return <AdRuntimeProvider runtimeUrl={runtimeUrl}${prebidVersion ? ` prebidUrl={prebidUrl} prebidVersion=${literal(prebidVersion)}` : ''} pageKey={pageKey}
    keywords={keywords} signalsReady={policy.loaded}
    onError={error => console.warn('[Ad runtime]', error.message)}
    onStatus={status => { if (status.stalled) console.warn('[Ad runtime]', status.waitingFor + ' is still pending.'); }}>
    {positions.map(id => <AdSlot key={id} id={id}/>)}
  </AdRuntimeProvider>;
}
`;
}

/** Installed by a classic script before imports or asynchronous libraries. */
export const htmlSignalBridgeSource = String.raw`(function(win) {
  var key = Symbol.for('ad.runtime.html-signals.v2');
  if (win[key]) return;
  var bridge = {latest: {keywords: {}, signalsReady: false}, apply: null, dispose: null, closed: false, started: false,
    status: {phase: 'libraries-loading', waitingFor: 'libraries', signalsReady: false, pageEpoch: 0, waitingMs: 0, stalled: false, resources: {}, totals: {}}};
  Object.defineProperty(win, key, {value: bridge, configurable: false, writable: false});
  function data(object, name, fallback) {
    var value = Object.getOwnPropertyDescriptor(object, name);
    if (!value) return fallback;
    if (!Object.prototype.hasOwnProperty.call(value, 'value')) throw new TypeError('Signals must be plain data.');
    return value.value;
  }
  function plain(value) { return !!value && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null); }
  function copySignals(options) {
    if (!plain(options)) throw new TypeError('Signal options must be plain data.');
    var ready = data(options, 'signalsReady', false), input = data(options, 'keywords', {}), output = Object.create(null);
    if (typeof ready !== 'boolean') throw new TypeError('signalsReady must be boolean.');
    if (!plain(input)) throw new TypeError('Keywords must be plain data.');
    var keys = Reflect.ownKeys(input);
    if (keys.length > 128) throw new TypeError('Too many keyword keys.');
    keys.forEach(function(name) {
      if (typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,20}$/.test(name) || /^(?:__proto__|prototype|constructor|refresh_count|refresh_bucket|refresh_interval|refresh_policy)$/i.test(name) || /^(?:hb_|aq_)/i.test(name)) throw new TypeError('Unsupported or reserved keyword key.');
      var raw = data(input, name), values = Array.isArray(raw) ? raw : [raw], copy = [];
      if (!values.length || values.length > 32) throw new TypeError('Keyword values need 1–32 entries.');
      for (var index = 0; index < values.length; index++) {
        var value = Array.isArray(raw) ? data(raw, String(index)) : raw;
        if ((typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') || typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('Keyword values must be strings or finite scalar values.');
        value = String(value);
        if (!value || value.length > 40 || /[\u0000-\u001f\u007f]/.test(value)) throw new TypeError('Invalid keyword value.');
        if (copy.indexOf(value) < 0) copy.push(value);
      }
      output[name] = copy;
    });
    return {keywords: output, signalsReady: ready};
  }
  bridge.publish = function(status) {
    bridge.status = status;
    if (typeof win.CustomEvent === 'function') win.dispatchEvent(new win.CustomEvent('ad-runtime-status', {detail: status}));
  };
  bridge.reportError = function(error) {
    var message = error instanceof Error ? error.message : 'Ad integration failed.';
    if (typeof win.CustomEvent === 'function') win.dispatchEvent(new win.CustomEvent('ad-runtime-error', {detail: {message: message}}));
    if (win.console && typeof win.console.warn === 'function') win.console.warn('[Ad runtime]', message);
  };
  // A true result means the latest valid full snapshot was accepted or queued;
  // it does not assert consent, a GAM request, or a displayed ad.
  win.updatePublisherAdSignals = function(options) {
    var next;
    try { next = copySignals(options); }
    catch (error) { bridge.reportError(error); throw error; }
    if (bridge.closed) return false;
    if (bridge.apply && !bridge.apply(next)) {
      bridge.reportError(new Error('The current ad page is no longer active.'));
      return false;
    }
    bridge.latest = next;
    bridge.publish(Object.assign({}, bridge.status, {signalsReady: next.signalsReady}));
    return true;
  };
  win.getPublisherAdStatus = function() {
    return Object.assign({}, bridge.status, {resources: Object.assign({}, bridge.status.resources), totals: Object.assign({}, bridge.status.totals)});
  };
  win.addEventListener('pagehide', function(event) {
    // A persisted page keeps its own handles; the runtime suspends and resumes.
    if (event.persisted) return;
    bridge.closed = true;
    bridge.apply = null;
    if (bridge.dispose) bridge.dispose();
  });
})(window);`;

function htmlExample(ids, siteName, {loaderImport, runtimeUrl, stylesheetUrl, prebidUrl, prebidVersion}) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HTML integration — ${escapeHtml(siteName)}</title>
<!-- Keep the approved CMP before ad libraries. Use this method OR the React provider. -->
<link rel="stylesheet" href="${escapeHtml(stylesheetUrl)}">
<script>${htmlSignalBridgeSource}</script>
</head><body>
${ids.map(id => `<div id="${escapeHtml(id)}" class="wrapperAd"></div>`).join('\n')}
<script type="module">
import {loadAdRuntime, describeAdRuntimeStatus} from ${literal(loaderImport)};
const bridge = window[Symbol.for('ad.runtime.html-signals.v2')];
try {
  if (bridge.started) throw new Error('Use only one HTML ad integration per document.');
  bridge.started = true;
  const api = await loadAdRuntime({runtimeUrl: new URL(${literal(runtimeUrl)}, import.meta.url).href${prebidUrl ? `, prebidUrl: new URL(${literal(prebidUrl)}, import.meta.url).href, prebidVersion: ${literal(prebidVersion)}` : ''}});
  if (!bridge.closed) {
    const page = api.beginPage({key: 'initial', keywords: bridge.latest.keywords, signalsReady: bridge.latest.signalsReady});
    const slots = [];
    bridge.apply = signals => api.setSignals(page, signals);
    const unsubscribe = api.subscribeStatus(status => {
      if (!bridge.closed) bridge.publish(describeAdRuntimeStatus(status, bridge.latest.signalsReady));
    });
    bridge.dispose = () => {
      unsubscribe();
      slots.forEach(slot => api.disposeSlot(slot));
      api.disposePage(page);
      bridge.dispose = null;
    };
    for (const id of ${literal(ids)}) {
      const element = document.getElementById(id);
      // Different page templates can legitimately omit configured positions.
      if (!element) continue;
      try {
        const slot = api.registerSlot(page, {id, element});
        if (slot) slots.push(slot);
      } catch (error) { bridge.reportError(error); }
    }
  }
} catch (error) {
  bridge.publish(describeAdRuntimeStatus({phase: 'failed'}, bridge.latest.signalsReady));
  bridge.reportError(error);
}
</script>
</body></html>
`;
}

/** The saved setup page and nested HTML kit share this exact driver. */
function pinnedPrebid(prebidUrl, prebidVersion) {
  if (prebidUrl === undefined && prebidVersion === undefined) return {};
  if (typeof prebidUrl !== 'string' || !prebidUrl || prebidUrl.length > 1000 || /[\u0000-\u001f\u007f]/.test(prebidUrl) || typeof prebidVersion !== 'string' || !/^v?[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$/.test(prebidVersion)) throw new TypeError('Provide the pinned Prebid URL and version together.');
  return {prebidUrl, prebidVersion: prebidVersion.replace(/^v/, '')};
}

export function buildHtmlIntegration({units, siteName, loaderImport = '../shared/ad-runtime-loader.js', runtimeUrl = '../../ads.js', stylesheetUrl = '../../min-height.css', prebidUrl, prebidVersion}) {
  if (!Array.isArray(units) || units.some(unit => !unit || typeof unit.id !== 'string' || !unit.id)) throw new TypeError('HTML integration requires configured position IDs.');
  const ids = units.map(unit => unit.id);
  if (new Set(ids).size !== ids.length) throw new TypeError('HTML integration requires unique position IDs.');
  for (const value of [loaderImport, runtimeUrl, stylesheetUrl]) if (typeof value !== 'string' || !value || value.length > 1000 || /[\u0000-\u001f\u007f]/.test(value)) throw new TypeError('Use the configured public integration asset paths.');
  return htmlExample(ids, siteName, {loaderImport, runtimeUrl, stylesheetUrl, ...pinnedPrebid(prebidUrl, prebidVersion)});
}

const reactReadme = `React managed display integration

Copy react/ and shared/ together into your application's source tree. React is supplied by the host application; no React copy is loaded by ads.js. Import AdRuntimeProvider and AdSlot from AdRuntime.tsx. Use one provider above routed content, one AdSlot for each configured unique ID, and include the package's min-height.css through your app's CSS workflow.

runtimeUrl is the existing public hosted ads.js URL. Host the compact ads.min.js under that public name as described in the package README. Keep the site's approved CMP before ad libraries. Do not also include implementation.html's script tags, another ad loader or a second provider. The helper loads GPT and the ad runtime once per document, including React StrictMode; component cleanup releases only the matching page/slot handles.

Demand libraries
For a selected package with Prebid enabled, Example.tsx includes the package's pinned prebidVersion and accepts the matching hosted prebidUrl alongside runtimeUrl. Pass both through AdRuntimeProvider. The helper loads GPT, that exact Prebid SDK, then ads.js; the host must not load another Prebid copy. It verifies the SDK version and required API, and rejects an incompatible existing SDK or changed URL/version. A GAM-only package omits both fields and loads no Prebid SDK. A missing or failed SDK never switches demand or grants permission. The selected package README and manifest define the supported full wrapper features, partner configuration and pinned build; this integration kit does not replace them.

Signals
Example.tsx accepts the publisher's policy object. loaded=false keeps requests waiting. When the host account/business logic finishes, pass loaded=true and the current mode/category/pageType. This is NOT a sample network endpoint and does not detect a new visitor or count days. The host decides the policy. Do not pass email, account IDs or other personal identifiers as keywords.

ad_mode with promo/normal is an EXAMPLE. Select your exact key and values in the runtime's key-value rule, and configure GAM exclusions and self-promo targeting for the same pair. Keep loaded=false while that decision is unknown. signalsReady is separate from CMP permission; neither a React status nor a timeout grants consent. Changing keywords/readiness calls setSignals and does not begin a new page or force refresh. Pass onStatus to observe bounded phases, waitingMs and stalled diagnostics. A stalled business/CMP wait is diagnostic only: it never chooses a business policy or grants consent. onError reports integration/library/registration failures, not an ordinary pending decision. Missing values are not an instruction to wait once the host has explicitly declared readiness.

Routes
Pass a pageKey that changes only for a real routed content transition. In Next.js App Router, usePathname() from next/navigation can supply it in a client component; keep the provider in the layout. In React Router, useLocation().pathname can supply it above the route content. Decide explicitly whether a query change creates a new content page. Do not use random keys, Date.now(), React render counts, user IDs or private URL parameters. Browser back/forward must update the same router-derived prop. React 19 Activity and Next.js 16 Cache Components can retain hidden routes in the DOM: hidden AdSlot layout effects disconnect and remove their IDs, then reconnect on reveal. Keep the provider above the routed content, and derive pageKey from the currently active route. Do not add an id prop or manually duplicate configured IDs on retained routes.

SSR/hydration
The supplied components are client components and access window/document only in effects or refs. Render the same AdSlot components on the server and client. They intentionally have no DOM ID during server rendering. The active layout effect assigns the configured ID immediately before registration and removes it when disconnected. Reserve server-rendered layout with the included CSS targeting data-ad-position, or with your stable class/style rules; do not manually assign the ID. Do not put scripts into every slot component. StrictMode's development probe mount is disposable; a genuine later remount creates a fresh slot instance.

Scope
The selected runtime package defines its supported demand, formats and controls. These examples register configured in-page display positions; they do not enable features that the selected runtime does not support. Follow the package instructions for special formats and popup inventory. Existing aq_page_request=first is at most once per document; a React route is not automatically a new counted page or a new A/B assignment. No paid page counter is included.

Verify on authorized staging with synthetic/test inventory: initial load, pending status/CMP, promo-to-normal, A-B-A navigation, same-ID remount, StrictMode and quick route changes. Confirm current targeting in the actual GAM request. The package does not create GAM entities or edit the publisher application.
`;

/** Pure deterministic files. Runtime bytes and publisher settings are not modified. */
export function buildIntegrationKit({format, units, siteName, prebidUrl, prebidVersion}) {
  format = normalizeIntegrationKitFormat(format);
  const prebid = pinnedPrebid(prebidUrl, prebidVersion);
  if (!Array.isArray(units) || units.some(unit => !unit || typeof unit.id !== 'string' || !unit.id)) throw new TypeError('Integration examples require configured position IDs.');
  const ids = units.map(unit => unit.id);
  if (new Set(ids).size !== ids.length) throw new TypeError('Integration examples require unique position IDs.');
  const files = Object.create(null);
  const add = (name, value) => { files[name] = encode.encode(value); };
  add('integration/shared/ad-runtime-loader.js', adRuntimeLoaderSource);
  add('integration/shared/ad-runtime-loader.d.ts', loaderTypes);
  if (format === 'html' || format === 'both') add('integration/html/index.html', buildHtmlIntegration({units, siteName, ...prebid}));
  if (format === 'react' || format === 'both') {
    add('integration/react/AdRuntime.tsx', reactProvider);
    add('integration/react/Example.tsx', reactExample(ids, prebid.prebidVersion));
    add('integration/react/README.txt', reactReadme);
  }
  add('integration/README.txt', `Managed display integration kit — ${String(siteName)}\n\nFormat: ${format}\nConfigured positions: ${ids.join(', ')}\n\nChoose ONE installation method per document. HTML and React use the same managed display runtime; do not load both examples together. The library helper does not create or change consent. Upload the approved compact script under your existing public ads.js URL. Static hosting and subsequent script management keep the existing workflow.\n\nThe HTML example installs updatePublisherAdSignals({keywords,signalsReady}) synchronously in its head before loading libraries, starts with signalsReady=false, and retains the latest valid full signal snapshot received during loading. It registers only configured elements present on that page. getPublisherAdStatus() and ad-runtime-status / ad-runtime-error DOM events expose bounded diagnostics; waiting never changes consent or the business policy. Connect this to the actual CMS decision, for example {keywords:{category:'Naslovna',pageType:'home',ad_mode:'promo'},signalsReady:true} AFTER the publisher knows its policy. These key names/values are examples, not fixed Member fields. Never mark readiness merely because a timer elapsed. In React, connect the same decision through Example.tsx's policy props.\n\nOn browser back/forward-cache restore, the same document and handles are retained. The runtime parks during pagehide and checks consent again when it resumes; the HTML driver does not destroy a persisted page. An ordinary page exit disposes the owned handles. Restore does not reset aq_page_request or reselect an A/B variant. The host must still provide any changed business signals.\n\nThe root implementation.html is the saved package preview/setup page. Use the selected integration files for production application wiring; do not combine its script tags with the React provider. No publisher code, live GAM inventory or saved configuration is changed by generating this kit.\n`);
  add('integration/manifest.json', JSON.stringify({schemaVersion: 1, protocol: 'managed-display-v1', format, positions: ids, ...(prebid.prebidUrl ? {prebid} : {}), files: Object.keys(files).sort()}, null, 2) + '\n');
  return files;
}
