/* Offline page that runs one whole generated ads.js in node:vm while the
 * publisher HTML is still being parsed.
 *
 * ads.js runs in <head> with document.readyState "loading" and no <body>.
 * The test then appends the body in chunks (as synchronous body scripts would
 * delay parsing), loads GPT asynchronously by draining googletag.cmd, fires
 * DOMContentLoaded and finally answers the TCF listeners. Every
 * pubads().refresh() and googletag.display() call is recorded as one entry,
 * so a test can tell one batched GAM request from per-slot requests.
 *
 * Layout is deliberately simple: block boxes stacked vertically at their
 * declared width. MutationObserver records are delivered asynchronously,
 * ResizeObserver reports each newly observed node once on the next frame and
 * IntersectionObserver reports a node as intersecting when its top is within
 * the viewport plus rootMargin. No network, storage or real ad library is used.
 *
 * Opt-in options for refresh checks: creatives renders a 300x250 GPT-style
 * iframe into the slot host before slotRenderEnded; liveIntersections makes
 * every IntersectionObserver report again whenever layout changes a target's
 * intersecting state (as a browser does after a collapse and restore). The
 * page's hide() and show() switch document visibility like a tab change.
 */
import vm from 'node:vm';
import {fakeClock} from '../runtime/bid-cache323-page.mjs';

const STYLE_ATTRIBUTE = 'style';

function parseSelector(selector) {
  // Compound selectors joined by descendant whitespace; enough for the runtime's own queries.
  return selector.trim().split(/\s+/).map(part => {
    const out = {tag: null, id: null, classes: [], attrs: []};
    const re = /([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:([\^*$]?=)"?([^"\]]*)"?)?\]/g;
    let match, consumed = 0;
    while ((match = re.exec(part))) {
      if (match.index !== consumed) throw Error('Unsupported selector ' + selector);
      consumed = re.lastIndex;
      if (match[1]) out.tag = match[1].toUpperCase();
      else if (match[2]) out.id = match[2];
      else if (match[3]) out.classes.push(match[3]);
      else out.attrs.push({name: match[4], op: match[5] || null, value: match[6]});
    }
    if (consumed !== part.length) throw Error('Unsupported selector ' + selector);
    return out;
  });
}
function matchesCompound(node, c) {
  if (!node || node.nodeType !== 1) return false;
  if (c.tag && node.tagName !== c.tag) return false;
  if (c.id && node.id !== c.id) return false;
  for (const name of c.classes) if (!node.classList.contains(name)) return false;
  for (const a of c.attrs) {
    const value = node.getAttribute(a.name);
    if (value === null) return false;
    if (a.op === '=' && value !== a.value) return false;
    if (a.op === '^=' && !value.startsWith(a.value)) return false;
    if (a.op === '*=' && !value.includes(a.value)) return false;
    if (a.op === '$=' && !value.endsWith(a.value)) return false;
  }
  return true;
}
function matchesSelector(node, selector) {
  return selector.split(',').some(group => {
    const chain = parseSelector(group);
    if (!matchesCompound(node, chain[chain.length - 1])) return false;
    let ancestor = node.parentNode;
    for (let i = chain.length - 2; i >= 0; i--) {
      while (ancestor && !matchesCompound(ancestor, chain[i])) ancestor = ancestor.parentNode;
      if (!ancestor) return false;
      ancestor = ancestor.parentNode;
    }
    return true;
  });
}

export function stagedParsePage(source, {width = 1280, height = 900, consentData, creatives = false, liveIntersections = false} = {}) {
  const clock = fakeClock(), errors = [], gamCalls = [], gptSlots = [], log = [];
  const observers = new Set(), intersectionObservers = new Set();
  let resizeObservers = [], reflowScheduled = false;
  const doc = {readyState: 'loading', visibilityState: 'visible', hidden: false, referrer: '', cookie: '', title: 'Staged parse', listeners: new Map(), body: null, currentScript: null,
    addEventListener(name, fn) { if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(fn); },
    removeEventListener(name, fn) { const list = this.listeners.get(name) || []; const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); },
    dispatch(name) { for (const fn of [...(this.listeners.get(name) || [])]) fn({type: name, target: doc}); },
    hasFocus: () => true};

  function reflow() {
    reflowScheduled = false;
    for (const io of [...intersectionObservers]) io.reflow();
  }
  function notify(record) {
    if (liveIntersections && !reflowScheduled) { reflowScheduled = true; clock.setTimeout(reflow, 0); }
    for (const observer of observers) {
      if (!observer.active) continue;
      if (!observer.root.contains(record.target)) continue;
      if (record.type === 'attributes' && observer.options.attributeFilter && !observer.options.attributeFilter.includes(record.attributeName)) continue;
      if (record.type === 'attributes' && !observer.options.attributes && !observer.options.attributeFilter) continue;
      if (record.type === 'childList' && !observer.options.childList) continue;
      observer.queue.push(record);
      if (!observer.scheduled) {
        observer.scheduled = true;
        clock.setTimeout(() => { observer.scheduled = false; const records = observer.queue.splice(0); if (observer.active && records.length) observer.callback(records, observer); }, 0);
      }
    }
  }

  function declaration(owner) {
    const values = new Map();
    const api = {
      getPropertyValue: key => (values.get(key) || {value: ''}).value,
      getPropertyPriority: key => (values.get(key) || {priority: ''}).priority,
      setProperty(key, value, priority = '') { if (value === '' || value == null) values.delete(key); else values.set(key, {value: String(value), priority: priority || ''}); owner.styleChanged(); },
      removeProperty(key) { const old = api.getPropertyValue(key); values.delete(key); owner.styleChanged(); return old; },
      get cssText() { return [...values].map(([k, v]) => k + ':' + v.value + (v.priority ? ' !' + v.priority : '')).join(';'); },
      set cssText(text) { values.clear(); for (const row of String(text).split(';')) { const i = row.indexOf(':'); if (i > 0) values.set(row.slice(0, i).trim(), {value: row.slice(i + 1).trim(), priority: ''}); } owner.styleChanged(); },
    };
    const camel = key => key.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
    return new Proxy(api, {
      get(target, key) { if (key in target) return target[key]; if (typeof key === 'string') return target.getPropertyValue(camel(key)); return undefined; },
      set(target, key, value) { if (key === 'cssText') { target.cssText = value; return true; } target.setProperty(camel(String(key)), value); return true; },
    });
  }

  class Element {
    constructor(tag, {id = '', className = '', width: boxWidth = null, height: boxHeight = 0} = {}) {
      this.tagName = tag.toUpperCase(); this.nodeName = this.tagName; this.nodeType = 1; this.ownerDocument = doc;
      this.attrs = new Map(); this.children = []; this.parentNode = null; this.listeners = new Map(); this.hidden = false;
      this.boxWidth = boxWidth; this.boxHeight = boxHeight; this.textContent = ''; this.dataset = {};
      this.style = declaration(this);
      if (id) this.attrs.set('id', id);
      if (className) this.attrs.set('class', className);
      const element = this;
      this.classList = {
        contains: name => element.className.split(/\s+/).includes(name),
        add: (...names) => { const set = new Set(element.className.split(/\s+/).filter(Boolean)); names.forEach(n => set.add(n)); element.setAttribute('class', [...set].join(' ')); },
        remove: (...names) => element.setAttribute('class', element.className.split(/\s+/).filter(n => n && !names.includes(n)).join(' ')),
        toggle: (name, force) => { const on = force ?? !element.classList.contains(name); if (on) element.classList.add(name); else element.classList.remove(name); return on; },
      };
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(value) { this.setAttribute('id', value); }
    get className() { return this.attrs.get('class') || ''; }
    set className(value) { this.setAttribute('class', value); }
    get innerHTML() { return ''; }
    set innerHTML(value) { for (const child of [...this.children]) this.removeChild(child); this.textContent = String(value); }
    get childNodes() { return this.children; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children.find(child => child.nodeType === 1) || null; }
    get nextSibling() { const siblings = this.parentNode ? this.parentNode.children : []; return siblings[siblings.indexOf(this) + 1] || null; }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    get isConnected() { let node = this; while (node.parentNode) node = node.parentNode; return node === doc.documentElement; }
    styleChanged() { notify({type: 'attributes', target: this, attributeName: STYLE_ATTRIBUTE}); }
    setAttribute(key, value) { this.attrs.set(key, String(value)); notify({type: 'attributes', target: this, attributeName: key}); }
    getAttribute(key) { return this.attrs.has(key) ? this.attrs.get(key) : null; }
    hasAttribute(key) { return this.attrs.has(key); }
    removeAttribute(key) { if (this.attrs.delete(key)) notify({type: 'attributes', target: this, attributeName: key}); }
    appendChild(child) { return this.insertBefore(child, null); }
    insertBefore(child, ref) {
      if (child.parentNode) child.parentNode.removeChild(child);
      const i = ref ? this.children.indexOf(ref) : -1;
      this.children.splice(i < 0 ? this.children.length : i, 0, child); child.parentNode = this;
      notify({type: 'childList', target: this, addedNodes: [child], removedNodes: []});
      return child;
    }
    removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); child.parentNode = null; notify({type: 'childList', target: this, addedNodes: [], removedNodes: [child]}); return child; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    addEventListener(name, fn) { if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(fn); }
    removeEventListener(name, fn) { const list = this.listeners.get(name) || []; const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); }
    dispatchEvent() { return true; }
    descendants() { return this.children.flatMap(child => [child, ...child.descendants()]); }
    matches(selector) { return matchesSelector(this, selector); }
    querySelectorAll(selector) { return this.descendants().filter(node => node.matches(selector)); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    closest(selector) { let node = this; while (node && node.nodeType === 1) { if (node.matches(selector)) return node; node = node.parentNode; } return null; }
    contains(other) { let node = other; while (node) { if (node === this) return true; node = node.parentNode; } return false; }
    displayed() { for (let node = this; node && node.nodeType === 1; node = node.parentNode) if (node.hidden || node.style.getPropertyValue('display') === 'none') return false; return this.isConnected; }
    layoutWidth() {
      if (!this.displayed()) return 0;
      if (this.boxWidth !== null) return Math.max(this.boxWidth, parseFloat(this.style.getPropertyValue('min-width')) || 0);
      return this.parentElement ? this.parentElement.layoutWidth() : width;
    }
    layoutHeight() { if (!this.displayed()) return 0; return Math.max(this.boxHeight, parseFloat(this.style.getPropertyValue('min-height')) || 0); }
    layoutTop() {
      if (!this.parentElement) return 0;
      let top = this.parentElement.layoutTop();
      for (const sibling of this.parentElement.children) { if (sibling === this) break; top += sibling.layoutHeight(); }
      return top;
    }
    getBoundingClientRect() { const w = this.layoutWidth(), h = this.layoutHeight(), top = this.displayed() ? this.layoutTop() : 0; return {left: 0, right: w, top, bottom: top + h, width: w, height: h, x: 0, y: top}; }
    getClientRects() { return this.displayed() ? [this.getBoundingClientRect()] : []; }
    get clientWidth() { return this.layoutWidth(); }
    get clientHeight() { return this.layoutHeight(); }
    get offsetWidth() { return this.layoutWidth(); }
    get offsetHeight() { return this.layoutHeight(); }
    get clientLeft() { return 0; }
    get scrollHeight() { return this.layoutHeight(); }
  }

  doc.createElement = tag => new Element(tag);
  doc.createTextNode = text => ({nodeType: 3, nodeValue: text, textContent: text, parentNode: null, descendants: () => [], matches: () => false, layoutHeight: () => 0, isConnected: false});
  doc.documentElement = new Element('html', {width});
  doc.head = doc.documentElement.appendChild(new Element('head', {width}));
  doc.getElementById = id => doc.documentElement.descendants().find(node => node.id === id) || null;
  doc.querySelectorAll = selector => doc.documentElement.querySelectorAll(selector);
  doc.querySelector = selector => doc.documentElement.querySelector(selector);
  doc.getElementsByTagName = tag => doc.documentElement.querySelectorAll(tag);
  doc.getElementsByClassName = name => doc.documentElement.querySelectorAll('.' + name);
  const script = doc.head.appendChild(new Element('script'));
  script.setAttribute('src', 'https://cdn.staged.example.invalid/ads.js');
  doc.currentScript = script;

  // GPT is only a command queue until gpt() runs; then it drains and executes commands directly.
  const gptListeners = new Map(), pageTargeting = new Map();
  const gptEmit = (name, event) => { for (const fn of [...(gptListeners.get(name) || [])]) fn(event); };
  function slot(path, sizes, id) {
    const targeting = new Map();
    const value = {path, sizes, id,
      addService() { return this; }, defineSizeMapping() { return this; }, setCollapseEmptyDiv() { return this; }, setForceSafeFrame() { return this; },
      setConfig(config) { for (const [key, item] of Object.entries((config && config.targeting) || {})) if (item === null) targeting.delete(key); else targeting.set(key, [].concat(item).map(String)); return this; },
      setTargeting(key, item) { targeting.set(key, [].concat(item).map(String)); return this; },
      updateTargetingFromMap(map) { for (const [key, item] of Object.entries(map)) targeting.set(key, [].concat(item).map(String)); return this; },
      getTargeting: key => [...(targeting.get(key) || [])], getTargetingKeys: () => [...targeting.keys()],
      clearTargeting(key) { if (key === undefined) targeting.clear(); else targeting.delete(key); return this; },
      getSlotElementId: () => id, getAdUnitPath: () => path, getSizes: () => sizes, getResponseInformation: () => null, getHtml: () => '', getDomId: () => id};
    gptSlots.push(value);
    return value;
  }
  const service = {
    addEventListener(name, fn) { if (!gptListeners.has(name)) gptListeners.set(name, []); gptListeners.get(name).push(fn); return this; },
    removeEventListener() { return true; }, enableSingleRequest() { return true; }, collapseEmptyDivs() {}, setCentering() {}, disableInitialLoad() {}, enableLazyLoad() {},
    setPrivacySettings() {}, setPublisherProvidedId() {}, getSlots: () => gptSlots.slice(), updateCorrelator() {}, set() { return this; }, get: () => null,
    getTargeting: key => [...(pageTargeting.get(key) || [])], getTargetingKeys: () => [...pageTargeting.keys()],
    setTargeting(key, item) { pageTargeting.set(key, [].concat(item).map(String)); return this; }, clearTargeting(key) { if (key === undefined) pageTargeting.clear(); else pageTargeting.delete(key); return this; },
    refresh(list) {
      const slots = list ? [...list] : gptSlots.slice();
      gamCalls.push({kind: 'refresh', at: clock.now(), ids: slots.map(item => item.getSlotElementId())});
      for (const item of slots) {
        gptEmit('slotRequested', {slot: item});
        clock.setTimeout(() => {
          const host = creatives && doc.getElementById(item.getSlotElementId());
          if (host && !host.querySelector('iframe')) host.appendChild(new Element('iframe', {id: 'google_ads_iframe_' + item.getAdUnitPath() + '_0', width: 300, height: 250}));
          gptEmit('slotResponseReceived', {slot: item});
          gptEmit('slotRenderEnded', {slot: item, isEmpty: false, size: [300, 250], lineItemId: 1, creativeId: 2, advertiserId: 3});
          gptEmit('slotOnload', {slot: item});
        }, 30);
      }
    },
  };
  const commands = [];
  const googletag = {cmd: commands};
  function installGpt() {
    Object.assign(googletag, {apiReady: true, pubadsReady: true, pubads: () => service, companionAds: () => service,
      enableServices() {}, setConfig() {}, destroySlots(list) { for (const item of list || gptSlots.slice()) { const i = gptSlots.indexOf(item); if (i >= 0) gptSlots.splice(i, 1); } return true; },
      enums: {OutOfPageFormat: {INTERSTITIAL: 5, BOTTOM_ANCHOR: 3, TOP_ANCHOR: 2}},
      sizeMapping() { const rows = []; return {addSize(v, s) { rows.push([v, s]); return this; }, build: () => rows}; },
      defineSlot: (path, sizes, id) => slot(path, sizes, id), defineOutOfPageSlot: (path, format) => slot(path, [1, 1], typeof format === 'string' ? format : 'gpt_out_of_page_' + gptSlots.length),
      display(target) { const id = target && target.getSlotElementId ? target.getSlotElementId() : String(target); gamCalls.push({kind: 'display', at: clock.now(), ids: [id]}); },
      getVersion: () => 'staged'});
    const queued = (win.googletag && win.googletag.cmd) || commands;
    googletag.cmd = {push(...fns) { for (const fn of fns) try { fn(); } catch (error) { errors.push('gpt-cmd ' + String(error && error.stack || error)); } return 1; }};
    for (const fn of [...queued]) googletag.cmd.push(fn);
  }

  // A loaded CMP that decides only when the test calls decide(): the returning visitor case.
  let tcData = null;
  const listeners = [];
  const tcfapi = (command, version, callback) => {
    if (command === 'ping') callback({gdprApplies: tcData ? tcData.gdprApplies : undefined, cmpLoaded: true, cmpStatus: 'loaded', apiVersion: '2.0'}, true);
    else if (command === 'addEventListener') { listeners.push(callback); const listenerId = listeners.length; if (tcData) callback({...tcData, listenerId}, true); }
    else if (command === 'removeEventListener') callback(true);
    else if (command === 'getTCData') callback(tcData ? {...tcData} : {cmpStatus: 'loaded'}, !!tcData);
    else if (typeof callback === 'function') callback(null, false);
  };

  class MutationObserver {
    constructor(callback) { this.callback = callback; this.queue = []; this.active = false; this.scheduled = false; }
    observe(root, options = {}) { this.root = root; this.options = options; this.active = true; observers.add(this); }
    disconnect() { this.active = false; this.queue = []; observers.delete(this); }
    takeRecords() { return this.queue.splice(0); }
  }
  class ResizeObserver {
    constructor(callback) { this.callback = callback; this.targets = new Set(); resizeObservers.push(this); }
    observe(target) {
      if (this.targets.has(target)) return;
      this.targets.add(target);
      clock.setTimeout(() => { if (this.targets.has(target)) this.callback([{target, contentRect: target.getBoundingClientRect()}], this); }, 16);
    }
    unobserve(target) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); resizeObservers = resizeObservers.filter(item => item !== this); }
  }
  class IntersectionObserver {
    constructor(callback, options = {}) { this.callback = callback; this.options = options; this.targets = []; this.last = new Map(); this.margin = parseFloat(String(options.rootMargin || '0').split(/\s+/)[0]) || 0; intersectionObservers.add(this); }
    entry(target) {
      const rect = target.getBoundingClientRect(), visible = rect.top < height + this.margin && rect.bottom > -this.margin && rect.width > 0;
      return {target, isIntersecting: visible, intersectionRatio: visible ? 1 : 0, boundingClientRect: rect, intersectionRect: visible ? rect : {top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0},
        rootBounds: {top: 0, bottom: height, left: 0, right: width, width, height}, time: clock.now()};
    }
    observe(target) {
      this.targets.push(target);
      clock.setTimeout(() => {
        if (!this.targets.includes(target)) return;
        const entry = this.entry(target);
        this.last.set(target, entry.isIntersecting);
        this.callback([entry], this);
      }, 0);
    }
    reflow() {
      const entries = [];
      for (const target of this.targets) {
        if (!this.last.has(target)) continue;
        const entry = this.entry(target);
        if (entry.isIntersecting !== this.last.get(target)) { this.last.set(target, entry.isIntersecting); entries.push(entry); }
      }
      if (entries.length) this.callback(entries, this);
    }
    unobserve(target) { this.targets = this.targets.filter(item => item !== target); this.last.delete(target); }
    disconnect() { this.targets = []; this.last.clear(); intersectionObservers.delete(this); }
    takeRecords() { return []; }
  }
  function computed(node, pseudo) {
    if (pseudo) return {display: 'none', content: 'none', getPropertyValue: () => ''};
    const s = node.style, value = key => s.getPropertyValue(key);
    const result = {display: value('display') || 'block', visibility: value('visibility') || 'visible', opacity: value('opacity') || '1', contentVisibility: 'visible',
      position: value('position') || 'static', overflowX: 'visible', overflowY: 'visible', transform: 'none', clipPath: 'none', clip: 'auto', contain: 'none',
      animationName: 'none', transitionDuration: '0s', paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px', borderLeftWidth: '0px', borderRightWidth: '0px',
      maxWidth: 'none', maxInlineSize: 'none', maxHeight: 'none', maxBlockSize: 'none', minWidth: value('min-width') || 'auto', minHeight: value('min-height') || 'auto',
      boxSizing: 'content-box', width: node.layoutWidth() + 'px', height: node.layoutHeight() + 'px', float: 'none', marginLeft: '0px', marginRight: '0px', textAlign: 'start'};
    result.getPropertyValue = key => result[key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] ?? '';
    return result;
  }
  function media(query) {
    let matches = true;
    for (const [, kind, px] of String(query).matchAll(/\((min|max)-width:\s*(\d+)px\)/g)) matches = matches && (kind === 'min' ? width >= Number(px) : width <= Number(px));
    return {matches, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}};
  }

  const win = {innerWidth: width, innerHeight: height, outerWidth: width, outerHeight: height, devicePixelRatio: 1, scrollX: 0, scrollY: 0, pageXOffset: 0, pageYOffset: 0,
    location: {href: 'https://www.staged.example.invalid/', hostname: 'www.staged.example.invalid', host: 'www.staged.example.invalid', protocol: 'https:', search: '', pathname: '/', hash: '', origin: 'https://www.staged.example.invalid'},
    navigator: {userAgent: 'node-vm staged parse', language: 'en', languages: ['en'], sendBeacon: () => true, cookieEnabled: false, webdriver: false},
    screen: {width, height}, document: doc, googletag, __tcfapi: tcfapi, adsKeywords: {category: 'News'},
    console: {log() {}, info() {}, debug() {}, warn() {}, error: (...args) => errors.push(args.map(String).join(' '))},
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    requestAnimationFrame: fn => clock.setTimeout(() => fn(clock.now()), 16), cancelAnimationFrame: id => clock.clearTimeout(id),
    requestIdleCallback: fn => clock.setTimeout(() => fn({timeRemaining: () => 10, didTimeout: false}), 1), cancelIdleCallback: id => clock.clearTimeout(id),
    matchMedia: media, getComputedStyle: computed, MutationObserver, ResizeObserver, IntersectionObserver,
    fetch: () => new Promise(() => {}), localStorage: undefined, sessionStorage: undefined,
    performance: {now: () => clock.now() - 1_700_000_000_000, mark() {}, measure() {}, getEntriesByName: () => [], getEntriesByType: () => [], timeOrigin: 1_700_000_000_000},
    listeners: new Map(),
    addEventListener(name, fn) { if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(fn); },
    removeEventListener(name, fn) { const list = this.listeners.get(name) || []; const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); },
    dispatchEvent() { return true; }, postMessage() {}, CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    Event: class { constructor(type) { this.type = type; } }, DOMMatrixReadOnly: undefined};
  win.window = win; win.self = win; win.top = win; win.parent = win; win.globalThis = win;
  doc.defaultView = win;
  const FakeDate = class extends Date { constructor(...args) { super(...(args.length ? args : [clock.now()])); } static now() { return clock.now(); } };
  const context = vm.createContext(win);
  Object.assign(context, {Date: FakeDate});

  const page = {clock, errors, gamCalls, log, context, document: doc, googletag, service, gptSlots: () => gptSlots.slice(),
    /** Runs ads.js synchronously in <head>, as a parser-blocking script. */
    run() { vm.runInContext(source, context, {filename: 'ads.js'}); return page; },
    /** Opens <body>; later chunks append to it. */
    openBody() { doc.body = doc.documentElement.appendChild(new Element('body', {width})); doc.activeElement = doc.body; return page; },
    /** Appends one parsed chunk: [{id, className, width, height, wrapper}] in document order. */
    parse(nodes) {
      for (const spec of nodes) {
        let parent = doc.body;
        if (spec.wrapper) parent = parent.appendChild(new Element('div', {className: spec.wrapper, width: spec.width, height: 0}));
        const node = new Element('div', {id: spec.id, className: spec.className || '', width: spec.width, height: spec.height ?? 0});
        parent.appendChild(node);
        if (spec.after) parent.appendChild(new Element('div', {className: 'content', height: spec.after}));
      }
      return page;
    },
    gpt() { installGpt(); return page; },
    contentLoaded() { doc.readyState = 'interactive'; doc.dispatch('DOMContentLoaded'); return page; },
    load() { doc.readyState = 'complete'; for (const fn of [...(win.listeners.get('load') || [])]) fn({type: 'load'}); return page; },
    decide(data = consentData) { tcData = data; listeners.forEach((fn, i) => fn({...data, listenerId: i + 1}, true)); return page; },
    /** Switches the tab away (blur, then a hidden visibilitychange) or back (visible, then focus). */
    hide() {
      for (const fn of [...(win.listeners.get('blur') || [])]) fn({type: 'blur'});
      doc.visibilityState = 'hidden'; doc.hidden = true; doc.dispatch('visibilitychange'); return page;
    },
    show() {
      doc.visibilityState = 'visible'; doc.hidden = false; doc.dispatch('visibilitychange');
      for (const fn of [...(win.listeners.get('focus') || [])]) fn({type: 'focus'}); return page;
    },
    tick: ms => clock.tick(ms),
    refreshes: () => gamCalls.filter(call => call.kind === 'refresh'),
  };
  return page;
}

export const returningVisitor = (tcString = 'synthetic-staged-tc') => ({gdprApplies: true, cmpStatus: 'loaded', eventStatus: 'tcloaded', tcString, addtlConsent: '1~',
  purpose: {consents: {1: true, 2: true, 3: true, 4: true, 7: true, 9: true, 10: true}, legitimateInterests: {2: true, 7: true, 9: true, 10: true}},
  vendor: {consents: {755: true}, legitimateInterests: {755: true}}});
