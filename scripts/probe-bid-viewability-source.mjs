/** MBA-401 readiness-only probes. No application, native build or publisher imports this file.
 * Exact Apache-2.0 Prebid source fixtures below preserve the audited upstream bytes.
 * Offline by default. --verify-upstream additionally reads only the six hash-pinned GitHub source files.
 */
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const PINS = {
  "11.11.0": {
    "commit": "0f6ba177203d5f63e0a11453ed0c887fcf5efe33",
    "files": {
      "module": {
        "path": "modules/bidViewability.js",
        "sha256": "b0b74ab09fa4f6db3d8962cdb3f20b08b7235773cbb4ff172038f0929a52482a",
        "lines": [
          "// This module, when included, will trigger a BID_VIEWABLE event which can be consumed by Bidders and Analytics adapters",
          "// GPT API is used to find when a bid is viewable, https://developers.google.com/publisher-tag/reference#googletag.events.impressionviewableevent",
          "// Does not work with other than GPT integration",
          "",
          "import { config } from '../src/config.js';",
          "import { isAdUnitCodeMatchingSlot, logWarn } from '../src/utils.js';",
          "import { getGlobal } from '../src/prebidGlobal.js';",
          "import { triggerBidViewable } from '../libraries/bidViewabilityPixels/index.js';",
          "",
          "const MODULE_NAME = 'bidViewability';",
          "const CONFIG_ENABLED = 'enabled';",
          "const GPT_IMPRESSION_VIEWABLE_EVENT = 'impressionViewable';",
          "",
          "export const getMatchingWinningBidForGPTSlot = (slot) => {",
          "  const match = isAdUnitCodeMatchingSlot(slot);",
          "  return getGlobal().getAllWinningBids().find(",
          "    // supports custom match function from config",
          "    ({ adUnitCode }) => match(adUnitCode)",
          "  ) || null;",
          "};",
          "",
          "export const logWinningBidNotFound = (slot) => {",
          "  logWarn(`bid details could not be found for ${slot.getSlotElementId()}, probable reasons: a non-prebid bid is served OR check the prebid.AdUnit.code to GPT.AdSlot relation.`);",
          "};",
          "",
          "export const impressionViewableHandler = (globalModuleConfig, event) => {",
          "  const slot = event.slot;",
          "  const respectiveBid = getMatchingWinningBidForGPTSlot(slot);",
          "",
          "  if (respectiveBid === null) {",
          "    logWinningBidNotFound(slot);",
          "  } else {",
          "    triggerBidViewable(respectiveBid);",
          "  }",
          "};",
          "",
          "const handleSetConfig = (config) => {",
          "  const globalModuleConfig = config || {};",
          "  window.googletag = window.googletag || {};",
          "  window.googletag.cmd = window.googletag.cmd || [];",
          "",
          "  // do nothing if module-config.enabled is not set to true",
          "  // this way we are adding a way for bidders to know (using pbjs.getConfig('bidViewability').enabled === true) whether this module is added in build and is enabled",
          "  const impressionViewableHandlerWrapper = (event) => {",
          "    impressionViewableHandler(globalModuleConfig, event);",
          "  };",
          "",
          "  if (globalModuleConfig[CONFIG_ENABLED] !== true) {",
          "    window.googletag.cmd.push(() => {",
          "      window.googletag.pubads().removeEventListener(GPT_IMPRESSION_VIEWABLE_EVENT, impressionViewableHandlerWrapper);",
          "    });",
          "    return;",
          "  }",
          "  // add the GPT event listener",
          "  window.googletag.cmd.push(() => {",
          "    window.googletag.pubads().removeEventListener(GPT_IMPRESSION_VIEWABLE_EVENT, impressionViewableHandlerWrapper);",
          "    window.googletag.pubads().addEventListener(GPT_IMPRESSION_VIEWABLE_EVENT, impressionViewableHandlerWrapper);",
          "  });",
          "}",
          "",
          "config.getConfig(MODULE_NAME, config => handleSetConfig(config[MODULE_NAME]));",
          ""
        ]
      },
      "pixels": {
        "path": "libraries/bidViewabilityPixels/index.js",
        "sha256": "6d33350989435d895e7d99dffcea9670321ab5900f0e1b2bbf6b05ca68569322",
        "lines": [
          "import { EVENT_TYPE_VIEWABLE, parseEventTrackers, TRACKER_METHOD_IMG, TRACKER_METHOD_JS } from '../../src/eventTrackers.js';",
          "import { filterEventTrackers, legacyPropertiesToOrtbNative } from '../../src/native.js';",
          "import { triggerPixel, insertHtmlIntoIframe } from '../../src/utils.js';",
          "import * as events from '../../src/events.js';",
          "import { EVENTS } from '../../src/constants.js';",
          "import adapterManager from '../../src/adapterManager.js';",
          "",
          "/**",
          " * Collects viewable tracking URLs from bid.eventtrackers for EVENT_TYPE_VIEWABLE (IMG and JS methods).",
          " * @param {Object} bid - bid object that may have eventtrackers array",
          " * @returns {{ img: string[], js: string[] }} img and js URLs to fire",
          " */",
          "export function getViewabilityTrackersFromBid(bid) {",
          "  const eventTrackers = bid?.eventtrackers;",
          "  if (!eventTrackers || !Array.isArray(eventTrackers)) return { img: [], js: [] };",
          "  const parsed = parseEventTrackers(eventTrackers);",
          "  const viewableTrackers = parsed[EVENT_TYPE_VIEWABLE];",
          "  if (!viewableTrackers || typeof viewableTrackers !== 'object') return { img: [], js: [] };",
          "  const img = viewableTrackers[TRACKER_METHOD_IMG];",
          "  const js = viewableTrackers[TRACKER_METHOD_JS];",
          "  return {",
          "    img: Array.isArray(img) ? img : [],",
          "    js: Array.isArray(js) ? js : []",
          "  };",
          "}",
          "",
          "/**",
          " * Fires viewability trackers for a bid. IMG URLs via triggerPixel, JS URLs via insertHtmlIntoIframe (script tag).",
          " * Uses EVENT_TYPE_VIEWABLE trackers only (both TRACKER_METHOD_IMG and TRACKER_METHOD_JS).",
          " * @param {Object} bid - bid with eventtrackers",
          " */",
          "export function fireViewabilityPixels(bid) {",
          "  let { img, js } = getViewabilityTrackersFromBid(bid);",
          "",
          "  const nativeResponse = bid.native && (bid?.native?.ortb || legacyPropertiesToOrtbNative(bid.native));",
          "  if (nativeResponse && nativeResponse.eventtrackers) {",
          "    const filteredEventTrackers = filterEventTrackers(nativeResponse, bid);",
          "    const { [TRACKER_METHOD_IMG]: nativeImg = [], [TRACKER_METHOD_JS]: nativeJs = [] } = parseEventTrackers(",
          "      filteredEventTrackers || []",
          "    )[EVENT_TYPE_VIEWABLE] || {};",
          "    img = img.concat(Array.isArray(nativeImg) ? nativeImg : []);",
          "    js = js.concat(Array.isArray(nativeJs) ? nativeJs : []);",
          "  }",
          "",
          "  img.forEach(triggerPixel);",
          "  if (js.length > 0) {",
          "    const markup = js.map(url => `<script async src=\"${url}\"></script>`).join('\\n');",
          "    insertHtmlIntoIframe(markup);",
          "  }",
          "}",
          "",
          "export function triggerBidViewable(bid) {",
          "  fireViewabilityPixels(bid);",
          "  // trigger respective bidder's onBidViewable handler",
          "  adapterManager.callBidViewableBidder(bid.adapterCode || bid.bidder, bid);",
          "  if (bid.deferBilling) {",
          "    adapterManager.triggerBilling(bid);",
          "  }",
          "  events.emit(EVENTS.BID_VIEWABLE, bid);",
          "}",
          ""
        ]
      },
      "eventTrackers": {
        "path": "src/eventTrackers.js",
        "sha256": "f678f2e9854102238dc02a8ceab918acf49c680aa1951715a160b29a27684995",
        "lines": [
          "export const TRACKER_METHOD_IMG = 1;",
          "export const TRACKER_METHOD_JS = 2;",
          "export const EVENT_TYPE_IMPRESSION = 1;",
          "export const EVENT_TYPE_WIN = 500;",
          "export const EVENT_TYPE_VIEWABLE = 2;",
          "",
          "/**",
          " * Returns a map from event type (EVENT_TYPE_*)",
          " * to a map from tracker method (TRACKER_METHOD_*)",
          " * to an array of tracking URLs",
          " *",
          " * @param {{}[]} eventTrackers an array of \"Event Tracker Response Object\" as defined",
          " *  in the ORTB native 1.2 spec (https://www.iab.com/wp-content/uploads/2018/03/OpenRTB-Native-Ads-Specification-Final-1.2.pdf, section 5.8)",
          " * @returns {{[type: string]: {[method: string]: string[]}}}",
          " */",
          "export function parseEventTrackers(eventTrackers) {",
          "  return (eventTrackers ?? []).reduce((tally, { event, method, url }) => {",
          "    const trackersForType = tally[event] = tally[event] ?? {};",
          "    const trackersForMethod = trackersForType[method] = trackersForType[method] ?? [];",
          "    trackersForMethod.push(url);",
          "    return tally;",
          "  }, {})",
          "}",
          ""
        ]
      }
    }
  },
  "11.34.0": {
    "commit": "195e0c6069928ed906bde550cb4e4183d1dc8474",
    "files": {
      "module": {
        "path": "modules/bidViewability.js",
        "sha256": "9625f3d156b46072fe6b7068e7b4cd179f2a742fe6245720b14d25a4bbb91603",
        "lines": [
          "// This module, when included, will trigger a BID_VIEWABLE event which can be consumed by Bidders and Analytics adapters",
          "// GPT API is used to find when a bid is viewable, https://developers.google.com/publisher-tag/reference#googletag.events.impressionviewableevent",
          "// Does not work with other than GPT integration",
          "",
          "import { config } from '../src/config.js';",
          "import { isAdUnitCodeMatchingSlot, logWarn } from '../src/utils.js';",
          "import { getGlobal } from '../src/prebidGlobal.js';",
          "import { triggerBidViewable } from '../libraries/bidViewabilityPixels/index.js';",
          "",
          "const MODULE_NAME = 'bidViewability';",
          "const CONFIG_ENABLED = 'enabled';",
          "const GPT_IMPRESSION_VIEWABLE_EVENT = 'impressionViewable';",
          "",
          "export const getMatchingWinningBidForGPTSlot = (slot) => {",
          "  const match = isAdUnitCodeMatchingSlot(slot);",
          "  return getGlobal().getAllWinningBids().find(",
          "    // supports custom match function from config",
          "    ({ adUnitCode }) => match(adUnitCode)",
          "  ) || null;",
          "};",
          "",
          "export const logWinningBidNotFound = (slot) => {",
          "  logWarn(`bid details could not be found for ${slot.getSlotElementId()}, probable reasons: a non-prebid bid is served OR check the prebid.AdUnit.code to GPT.AdSlot relation.`);",
          "};",
          "",
          "export const impressionViewableHandler = (globalModuleConfig, event) => {",
          "  const slot = event.slot;",
          "  const respectiveBid = getMatchingWinningBidForGPTSlot(slot);",
          "",
          "  if (respectiveBid === null) {",
          "    logWinningBidNotFound(slot);",
          "  } else {",
          "    triggerBidViewable(respectiveBid);",
          "  }",
          "};",
          "",
          "const handleSetConfig = (config) => {",
          "  const globalModuleConfig = config || {};",
          "  window.googletag = window.googletag || {};",
          "  window.googletag.cmd = window.googletag.cmd || [];",
          "",
          "  // do nothing if module-config.enabled is not set to true",
          "  // this way we are adding a way for bidders to know (using pbjs.getConfig('bidViewability').enabled === true) whether this module is added in build and is enabled",
          "  const impressionViewableHandlerWrapper = (event) => {",
          "    impressionViewableHandler(globalModuleConfig, event);",
          "  };",
          "",
          "  if (globalModuleConfig[CONFIG_ENABLED] !== true) {",
          "    window.googletag.cmd.push(() => {",
          "      window.googletag.pubads().removeEventListener(GPT_IMPRESSION_VIEWABLE_EVENT, impressionViewableHandlerWrapper);",
          "    });",
          "    return;",
          "  }",
          "  // add the GPT event listener",
          "  window.googletag.cmd.push(() => {",
          "    window.googletag.pubads().removeEventListener(GPT_IMPRESSION_VIEWABLE_EVENT, impressionViewableHandlerWrapper);",
          "    window.googletag.pubads().addEventListener(GPT_IMPRESSION_VIEWABLE_EVENT, impressionViewableHandlerWrapper);",
          "  });",
          "};",
          "",
          "config.getConfig(MODULE_NAME, config => handleSetConfig(config[MODULE_NAME]));",
          ""
        ]
      },
      "pixels": {
        "path": "libraries/bidViewabilityPixels/index.js",
        "sha256": "c15794bb6344d548a0346c82836309d563e5266dfe97200ba5660f4f7e9e7d88",
        "lines": [
          "import { EVENT_TYPE_VIEWABLE, parseEventTrackers, TRACKER_METHOD_IMG, TRACKER_METHOD_JS } from '../../src/eventTrackers.js';",
          "import { filterEventTrackers, legacyPropertiesToOrtbNative } from '../../src/native.js';",
          "import { triggerPixel, insertHtmlIntoIframe } from '../../src/utils.js';",
          "import { attributeValue } from '../../src/utils/xml.js';",
          "import * as events from '../../src/events.js';",
          "import { EVENTS } from '../../src/constants.js';",
          "import adapterManager from '../../src/adapterManager.js';",
          "",
          "/**",
          " * Collects viewable tracking URLs from bid.eventtrackers for EVENT_TYPE_VIEWABLE (IMG and JS methods).",
          " * @param {Object} bid - bid object that may have eventtrackers array",
          " * @returns {{ img: string[], js: string[] }} img and js URLs to fire",
          " */",
          "export function getViewabilityTrackersFromBid(bid) {",
          "  const eventTrackers = bid?.eventtrackers;",
          "  if (!eventTrackers || !Array.isArray(eventTrackers)) return { img: [], js: [] };",
          "  const parsed = parseEventTrackers(eventTrackers);",
          "  const viewableTrackers = parsed[EVENT_TYPE_VIEWABLE];",
          "  if (!viewableTrackers || typeof viewableTrackers !== 'object') return { img: [], js: [] };",
          "  const img = viewableTrackers[TRACKER_METHOD_IMG];",
          "  const js = viewableTrackers[TRACKER_METHOD_JS];",
          "  return {",
          "    img: Array.isArray(img) ? img : [],",
          "    js: Array.isArray(js) ? js : []",
          "  };",
          "}",
          "",
          "/**",
          " * Fires viewability trackers for a bid. IMG URLs via triggerPixel, JS URLs via insertHtmlIntoIframe (script tag).",
          " * Uses EVENT_TYPE_VIEWABLE trackers only (both TRACKER_METHOD_IMG and TRACKER_METHOD_JS).",
          " * @param {Object} bid - bid with eventtrackers",
          " */",
          "export function fireViewabilityPixels(bid) {",
          "  let { img, js } = getViewabilityTrackersFromBid(bid);",
          "",
          "  const nativeResponse = bid.native && (bid?.native?.ortb || legacyPropertiesToOrtbNative(bid.native));",
          "  if (nativeResponse && nativeResponse.eventtrackers) {",
          "    const filteredEventTrackers = filterEventTrackers(nativeResponse, bid);",
          "    const { [TRACKER_METHOD_IMG]: nativeImg = [], [TRACKER_METHOD_JS]: nativeJs = [] } = parseEventTrackers(",
          "      filteredEventTrackers || []",
          "    )[EVENT_TYPE_VIEWABLE] || {};",
          "    img = img.concat(Array.isArray(nativeImg) ? nativeImg : []);",
          "    js = js.concat(Array.isArray(nativeJs) ? nativeJs : []);",
          "  }",
          "",
          "  img.forEach(triggerPixel);",
          "  const safeJs = js.filter(url => /^https?:\\/\\//i.test(url));",
          "  if (safeJs.length > 0) {",
          "    const markup = safeJs.map(url => `<script async src=\"${attributeValue(url)}\"></script>`).join('\\n');",
          "    insertHtmlIntoIframe(markup);",
          "  }",
          "}",
          "",
          "export function triggerBidViewable(bid) {",
          "  fireViewabilityPixels(bid);",
          "  // trigger respective bidder's onBidViewable handler",
          "  adapterManager.callBidViewableBidder(bid.adapterCode || bid.bidder, bid);",
          "  if (bid.deferBilling) {",
          "    adapterManager.triggerBilling(bid);",
          "  }",
          "  events.emit(EVENTS.BID_VIEWABLE, bid);",
          "}",
          ""
        ]
      },
      "eventTrackers": {
        "path": "src/eventTrackers.js",
        "sha256": "29c1b21b90fed6ee1c7974cc03ae0530e8b87f729b5369a3c6856808f610febb",
        "lines": [
          "export const TRACKER_METHOD_IMG = 1;",
          "export const TRACKER_METHOD_JS = 2;",
          "export const EVENT_TYPE_IMPRESSION = 1;",
          "export const EVENT_TYPE_WIN = 500;",
          "export const EVENT_TYPE_VIEWABLE = 2;",
          "",
          "/**",
          " * Returns a map from event type (EVENT_TYPE_*)",
          " * to a map from tracker method (TRACKER_METHOD_*)",
          " * to an array of tracking URLs",
          " *",
          " * @param {{}[]} eventTrackers an array of \"Event Tracker Response Object\" as defined",
          " *  in the ORTB native 1.2 spec (https://www.iab.com/wp-content/uploads/2018/03/OpenRTB-Native-Ads-Specification-Final-1.2.pdf, section 5.8)",
          " * @returns {{[type: string]: {[method: string]: string[]}}}",
          " */",
          "export function parseEventTrackers(eventTrackers) {",
          "  return (eventTrackers ?? []).reduce((tally, { event, method, url }) => {",
          "    const trackersForType = tally[event] = tally[event] ?? {};",
          "    const trackersForMethod = trackersForType[method] = trackersForType[method] ?? [];",
          "    trackersForMethod.push(url);",
          "    return tally;",
          "  }, {});",
          "}",
          ""
        ]
      }
    }
  }
};
const sha = source => createHash('sha256').update(source).digest('hex');
export const sourcePinVersions = Object.freeze(Object.keys(PINS));
export function pinnedSources(version) {
  assert(Object.hasOwn(PINS,version),'Unknown audited Prebid source pin.');
  return Object.fromEntries(Object.entries(PINS[version].files).map(([name,file])=>[name,file.lines.join('\n')]));
}
export function verifySourcePins(version,sources) {
  assert(Object.hasOwn(PINS,version),'Unknown audited Prebid source pin.');
  for(const [name,file] of Object.entries(PINS[version].files)) {
    assert.equal(typeof sources?.[name],'string',`Missing pinned source: ${name}`);
    assert.equal(sha(sources[name]),file.sha256,`Pinned source hash mismatch: ${version}/${file.path}`);
  }
  return {version,commit:PINS[version].commit,files:Object.fromEntries(Object.entries(PINS[version].files).map(([name,file])=>[name,{path:file.path,sha256:file.sha256}]))};
}
export async function verifyUpstreamPins() {
  const receipts=[];
  for(const version of sourcePinVersions) {
    const sources={};
    for(const [name,file] of Object.entries(PINS[version].files)) {
      const url=`https://raw.githubusercontent.com/prebid/Prebid.js/${PINS[version].commit}/${file.path}`;
      const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000)});
      assert.equal(response.status,200,`Unable to read exact pinned source: ${url}`);
      const bytes=await response.arrayBuffer();assert(bytes.byteLength<=100000,'Oversized upstream source.');
      sources[name]=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    }
    receipts.push(verifySourcePins(version,sources));
  }
  return receipts;
}

async function makeNativeHarness(sources) {
  let configHandler;
  const listeners = new Set(), reports = [], pixels = [], scripts = [];
  const pubads = {addEventListener(type, handler) {if(type === 'impressionViewable') listeners.add(handler);}, removeEventListener(type, handler) {if(type === 'impressionViewable') listeners.delete(handler);}};
  const root = {winning:[], googletag:{pubads:()=>pubads}};
  root.googletag.cmd = {push(fn){fn();}};
  const context=vm.createContext({window:root,console});
  const mk=(exports)=>new vm.SyntheticModule(Object.keys(exports),function(){for(const [name,value] of Object.entries(exports))this.setExport(name,value);},{context});
  const modules = {
    config: mk({config:{getConfig(name,fn){if(typeof fn ==='function')configHandler=fn; return {enabled:true,firePixels:false};}}}),
    utils: mk({isAdUnitCodeMatchingSlot:slot=>adUnitCode=>slot.getSlotElementId()===adUnitCode||slot.getAdUnitPath()===adUnitCode,logWarn(){},triggerPixel:url=>pixels.push(url),insertHtmlIntoIframe:html=>scripts.push(html)}),
    global:mk({getGlobal:()=>({getAllWinningBids:()=>root.winning})}),
    events:mk({emit:(type,bid)=>reports.push({type,adId:bid.adId})}),
    constants:mk({EVENTS:{BID_VIEWABLE:'bidViewable'}}),
    eventTrackers:new vm.SourceTextModule(sources.eventTrackers,{context,identifier:'eventTrackers'}),
    native:mk({filterEventTrackers:()=>[],legacyPropertiesToOrtbNative:()=>null}),
    xml:mk({attributeValue:x=>x}),
    adapterManager:mk({default:{callBidViewableBidder:(bidder,bid)=>reports.push({type:'adapter',adId:bid.adId}),triggerBilling:bid=>reports.push({type:'billing',adId:bid.adId})}})
  };
  const pixelModule = new vm.SourceTextModule(sources.pixels,{context,identifier:'pixels'});
  const module = new vm.SourceTextModule(sources.module,{context,identifier:'module'});
  function link(spec) {
    if(spec.includes('bidViewabilityPixels'))return pixelModule;
    if(spec.includes('prebidGlobal'))return modules.global;
    if(spec.endsWith('/utils/xml.js'))return modules.xml;
    const name=spec.split('/').at(-1).replace(/\.js$/,'');
    if(!modules[name])throw new Error(`Unknown stub ${spec}`);
    return modules[name];
  }
  await module.link(link); await module.evaluate();
  const slot={getSlotElementId:()=> 'P1',getAdUnitPath:()=>'/999/example/P1'};
  const set=value=>configHandler({bidViewability:value});
  const view=()=>{for(const listener of [...listeners])listener({slot});};
  return {root,listeners,reports,pixels,scripts,set,view};
}
export async function probeStockVersion(version,sources=pinnedSources(version)) {
  verifySourcePins(version,sources);
const result={scope:'Offline actual pinned upstream source with synthetic import/public-API stubs. This is not a compiled native build, live GPT, bidder or revenue test.', sourceCommit:PINS[version].commit, moduleSha256:sha(sources.module), librarySha256:sha(sources.pixels), eventTrackersSha256:sha(sources.eventTrackers), cases:[]};
{
 const h=await makeNativeHarness(sources);h.root.winning=[{adUnitCode:'P1',adId:'old-A',bidder:'synthetic'},{adUnitCode:'P1',adId:'current-B',bidder:'synthetic'}];h.set({enabled:true,firePixels:false});h.view();
 assert.equal(h.reports.find(x=>x.type==='bidViewable').adId,'old-A');
 result.cases.push({name:'refresh chooses first retained historical matching winner',observed:h.reports});
}
{
 const h=await makeNativeHarness(sources);h.root.winning=[{adUnitCode:'P1',adId:'past-prebid',bidder:'synthetic'}];h.set({enabled:true,firePixels:false});h.view();
 assert.equal(h.reports.find(x=>x.type==='bidViewable').adId,'past-prebid');
 result.cases.push({name:'same slot with no current-render evidence still reports prior Prebid winner',observed:h.reports});
}
{
 const h=await makeNativeHarness(sources);h.set({enabled:true,firePixels:false});h.set({enabled:true,firePixels:false});const afterEnable=h.listeners.size;h.set({enabled:false,firePixels:false});
 assert.equal(afterEnable,2);assert.equal(h.listeners.size,2);
 result.cases.push({name:'repeated config retains multiple listeners and disable cannot remove previous identities',afterTwoEnables:afterEnable,afterDisable:h.listeners.size});
}
{
 const h=await makeNativeHarness(sources);h.root.winning=[{adUnitCode:'P1',adId:'tracking-A',bidder:'synthetic',deferBilling:true,eventtrackers:[{event:2,method:1,url:'https://invalid.example/view.png'},{event:2,method:2,url:'https://invalid.example/view.js'}]}];h.set({enabled:true,firePixels:false});h.view();
 assert.equal(h.pixels.length,1);assert.equal(h.scripts.length,1);assert(h.reports.some(x=>x.type==='billing'));
 result.cases.push({name:'documented firePixels false does not suppress shared IMG/JS trackers or deferred-billing trigger',images:h.pixels.length,scriptInsertions:h.scripts.length,observed:h.reports});
}
return result;
}

// OFFLINE feasibility prototype. Not imported by the dashboard or any publisher package.
// The runtime admission function and native activity/sender are injected for synthetic verification.
export function createStrictViewability({gpt, prebid, getSlots, getElement, consentEpoch, admit, activity, notify, firePixels = false}) {
  const states = new WeakMap(), touched = new Set(), diagnostics = [];
  let enabled = false, terminal = false;
  const record = (reason, slot, bid) => {
    diagnostics.push({reason, position: slot?.getSlotElementId?.() ?? null, adId: bid?.adId ?? null});
    if (diagnostics.length > 50) diagnostics.shift();
  };
  const isCurrent = slot => getSlots().filter(item => item === slot).length === 1;
  function liveDocument(slot, doc) {
    try {
      const host = getElement(slot.getSlotElementId()), frame = doc?.defaultView?.frameElement;
      return !!(host && frame && frame.isConnected === true && host.contains(frame) && frame.contentDocument === doc);
    } catch {return false;}
  }
  function state(slot) {
    let row = states.get(slot);
    if (!row) {
      for(const known of touched)if(!isCurrent(known)){states.delete(known);touched.delete(known);}
      if(touched.size >= 128){record('slot-limit',slot);return null;}
      row = {requests:0, blocked:false}; states.set(slot,row); touched.add(slot);
    }
    return row;
  }
  function request({slot}) {
    if (!enabled || !isCurrent(slot)) return;
    const row = state(slot);
    if(!row)return;
    if (row.requests > 0 && !row.viewed && !row.empty) row.blocked = true;
    Object.assign(row,{requests:row.requests+1, epoch:consentEpoch(), rendered:false, empty:false, viewable:false, viewed:false, candidate:null});
    record(row.blocked ? 'ambiguous-prior-unviewed-cycle' : 'request',slot);
  }
  function rendered({slot,isEmpty,isBackfill}) {
    const row=states.get(slot);
    if (!enabled || !isCurrent(slot) || !row?.requests || row.blocked) return;
    row.rendered = true; row.empty = isEmpty === true; row.backfill = isBackfill === true;
    if(row.empty || row.backfill) row.candidate = null;
    record(row.empty ? 'empty' : row.backfill ? 'backfill' : 'render',slot);
  }
  function nativeRendered({doc,bid,adId}) {
    if(!enabled || !bid || adId !== bid.adId) return;
    const slots=getSlots().filter(slot => slot.getSlotElementId() === bid.adUnitCode && liveDocument(slot,doc));
    if(slots.length !== 1) {record('native-render-unproven',null,bid);return;}
    const slot=slots[0],row=states.get(slot);
    if(!row?.requests || row.blocked || row.epoch !== consentEpoch() || row.empty || row.backfill) return;
    if(row.candidate && row.candidate.bid !== bid) {row.blocked=true;row.candidate=null;record('ambiguous-native-renders',slot);return;}
    row.candidate={doc,bid,generation:row.requests,identity:{adId:bid.adId,auctionId:bid.auctionId,bidder:bid.bidder,adUnitCode:bid.adUnitCode}};
    record('native-render',slot,bid);
  }
  function viewable({slot}) {
    const row=states.get(slot), candidate=row?.candidate;
    if(!enabled || !isCurrent(slot) || !row || row.blocked || row.viewed || !row.rendered || row.empty) return;
    row.viewed=true; // consume this natural GPT event even if demand is direct/AdX or signalling is denied
    if(row.backfill || !candidate)return;
    if(candidate.generation !== row.requests || row.epoch !== consentEpoch() || !liveDocument(slot,candidate.doc)) {record('stale-render',slot);return;}
    if(Object.keys(candidate.identity).some(key=>candidate.identity[key]!==candidate.bid[key])){record('render-identity-mutated',slot);return;}
    let allowed=false;
    try {allowed=admit(candidate.bid,slot,row.epoch) === true && activity('reportAnalytics',candidate.bid.bidder,candidate.bid.adapterCode || candidate.bid.bidder) === true;}catch {}
    if(!allowed) {record('reporting-not-permitted',slot,candidate.bid);return;}
    row.signalled=true;
    notify(candidate.bid,{firePixels:firePixels === true});
    record('signalled',slot,candidate.bid);
  }
  const handlers = {slotRequested:request,slotRenderEnded:rendered,impressionViewable:viewable};
  function configure(value) {
    if(value?.enabled !== true) {
      if(enabled) {for(const [event,handler] of Object.entries(handlers))gpt.removeEventListener(event,handler);prebid.offEvent('adRenderSucceeded',nativeRendered);enabled=false;terminal=true;for(const slot of touched){const row=states.get(slot);if(row)row.candidate=null;}touched.clear();}
      return;
    }
    if(enabled) return;
    if(terminal) {record('reenable-requires-document-reload');return;}
    // Startup contract: install before the owned first GPT request. Existing slots with history cannot be reconstructed.
    for(const slot of getSlots()) {const row=state(slot);if(row)row.blocked=true;record('existing-slot-history-unknown',slot);}
    for(const [event,handler] of Object.entries(handlers))gpt.addEventListener(event,handler);
    prebid.onEvent('adRenderSucceeded',nativeRendered);enabled=true;
  }
  return Object.freeze({configure,stop:()=>configure({enabled:false}),snapshot:()=>({enabled,terminal,diagnostics:diagnostics.slice()})});
}

export function runStrictFeasibilityProbes() {
const receipt={productionReady:false,scope:'Synthetic feasibility state machine, not a pinned compiled Prebid/GPT/browser/CMP implementation. Source/public-API import integration and actual browser frame lifetime still require proof.',cases:[]};
function makeStrictHarness(options={}) {
 const gptEvents=new Map(),pbEvents=new Map(),slots=[],hosts=new Map(),outputs=[],sideEffects=[],requestCounts=new Map(),requestIdentities=new Map();let epoch=1,allowed=true,active=true;
 const api=map=>({addEventListener:(e,fn)=>{if(!map.has(e))map.set(e,new Set());map.get(e).add(fn);},removeEventListener:(e,fn)=>map.get(e)?.delete(fn)});
 const gpt=api(gptEvents),pbApi=api(pbEvents),prebid={onEvent:pbApi.addEventListener,offEvent:pbApi.removeEventListener};
 const send=(map,event,data)=>{for(const fn of [...(map.get(event)||[])])fn(data);};
 const controller=createStrictViewability({gpt,prebid,getSlots:()=>slots,getElement:id=>hosts.get(id),consentEpoch:()=>epoch,admit:(bid,slot,e)=>allowed&&e===epoch&&(requestIdentities.get(slot)||[]).some(identity=>Object.keys(identity).every(key=>identity[key]===bid[key])),activity:()=>active,firePixels:options.firePixels,notify:(bid,{firePixels})=>{outputs.push(bid.adId);sideEffects.push({type:'adapter',id:bid.adId});if(firePixels)for(const item of bid.eventtrackers||[])sideEffects.push({type:item.method===2?'js':'img',id:bid.adId});if(bid.deferBilling)sideEffects.push({type:'billing',id:bid.adId});sideEffects.push({type:'event',id:bid.adId});}});
 if(options.start !== false)controller.configure({enabled:true});
 const add=(id='P1')=>{const slot={getSlotElementId:()=>id};slots.push(slot);const host={frame:null,contains:f=>f===host.frame};hosts.set(id,host);return slot;};
 const request=(slot,expected=['A'])=>{
  const count=(requestCounts.get(slot)||0)+1;requestCounts.set(slot,count);
  const identities=expected.map(item=>Object.freeze({adUnitCode:slot.getSlotElementId(),auctionId:`auction-${count}`,bidder:'synthetic',...(typeof item==='string'?{adId:item}:item)}));
  requestIdentities.set(slot,Object.freeze(identities)); // models an immutable owned dispatch identity snapshot, not native callback arrival
  send(gptEvents,'slotRequested',{slot});
 };
 const render=(slot,id,extra={})=>{const frame={isConnected:true},doc={defaultView:{frameElement:frame}};frame.contentDocument=doc;hosts.get(slot.getSlotElementId()).frame=frame;const bid={adId:id,adUnitCode:slot.getSlotElementId(),auctionId:`auction-${requestCounts.get(slot)}`,bidder:'synthetic',...extra};send(pbEvents,'adRenderSucceeded',{doc,bid,adId:id});send(gptEvents,'slotRenderEnded',{slot,isEmpty:false,isBackfill:false});return {frame,doc,bid};};
 return {controller,slots,outputs,sideEffects,gptEvents,pbEvents,add,request,render,mount:(slot,frame)=>{hosts.get(slot.getSlotElementId()).frame=frame;},view:slot=>send(gptEvents,'impressionViewable',{slot}),gptEmit:(event,data)=>send(gptEvents,event,data),pbEmit:(event,data)=>send(pbEvents,event,data),revoke:()=>{epoch++;allowed=false;},denyActivity:()=>{active=false;}};
}
function run(name,fn){fn();receipt.cases.push({name,result:'pass'});}
run('OFF-to-start installs no listeners until enabled; repeated enabled configuration has stable listener count',()=>{const h=makeStrictHarness({start:false});assert.equal(h.gptEvents.size,0);assert.equal(h.pbEvents.size,0);h.controller.configure({enabled:true});h.controller.configure({enabled:true});assert.deepEqual([...h.gptEvents.values()].map(s=>s.size),[1,1,1]);assert.equal(h.pbEvents.get('adRenderSucceeded').size,1);});
run('initial Prebid A then proved-viewed normal refresh Prebid B signals exact current identity once each',()=>{const h=makeStrictHarness(),slot=h.add();h.request(slot);h.render(slot,'A');h.view(slot);h.view(slot);h.request(slot,['B']);h.render(slot,'B');h.view(slot);assert.deepEqual(h.outputs,['A','B']);});
run('direct and AdX without current native render never reuse old Prebid winner',()=>{const h=makeStrictHarness(),s=h.add();h.request(s);h.render(s,'A');h.view(s);h.request(s);h.gptEmit('slotRenderEnded',{slot:s,isEmpty:false,isBackfill:false});h.view(s);assert.deepEqual(h.outputs,['A']);});
run('late old native render callback cannot borrow a newer owned request identity',()=>{
 const h=makeStrictHarness(),slot=h.add();h.request(slot);const old=h.render(slot,'A');h.view(slot);
 h.request(slot,['B']);h.pbEmit('adRenderSucceeded',{doc:old.doc,bid:old.bid,adId:'A'});h.gptEmit('slotRenderEnded',{slot,isEmpty:false,isBackfill:false});h.view(slot);
 assert.deepEqual(h.outputs,['A']);assert(h.controller.snapshot().diagnostics.some(x=>x.reason==='reporting-not-permitted'));
});
run('mutated adId auction or alias after native render cannot redirect a signal',()=>{
 for(const key of ['adId','auctionId','bidder']) {const h=makeStrictHarness(),slot=h.add();h.request(slot);const c=h.render(slot,'A');c.bid[key]='changed';h.view(slot);assert.deepEqual(h.outputs,[],key);}
});
run('backfill even with unrelated native render has no feedback',()=>{const h=makeStrictHarness(),s=h.add();h.request(s);h.render(s,'A');h.gptEmit('slotRenderEnded',{slot:s,isEmpty:false,isBackfill:true});h.view(s);assert.deepEqual(h.outputs,[]);});
run('unviewed prior generation or overlapping refresh becomes terminal ambiguous and cannot credit delayed events',()=>{const h=makeStrictHarness(),s=h.add();h.request(s);h.render(s,'A');h.request(s,['B']);h.render(s,'B');h.view(s);assert.deepEqual(h.outputs,[]);assert(h.controller.snapshot().diagnostics.some(x=>x.reason==='ambiguous-prior-unviewed-cycle'));});
run('null document and nonunique/mismatched render identity remain unknown',()=>{
 for(const kind of ['null-document','mismatched-id','nonunique-slot']) {
  const h=makeStrictHarness(),slot=h.add();h.request(slot,kind==='mismatched-id'?['B']:['A']);
  if(kind==='null-document')h.pbEmit('adRenderSucceeded',{doc:null,bid:{adId:'A',adUnitCode:'P1'},adId:'A'});
  else if(kind==='nonunique-slot'){h.add('P1');h.render(slot,'A');}
  else {const frame={isConnected:true},doc={defaultView:{frameElement:frame}};frame.contentDocument=doc;h.mount(slot,frame);h.pbEmit('adRenderSucceeded',{doc,bid:{adId:'B',adUnitCode:'P1',auctionId:'auction-1',bidder:'synthetic'},adId:'A'});}
  h.gptEmit('slotRenderEnded',{slot,isEmpty:false});h.view(slot);assert.deepEqual(h.outputs,[],kind);
 }
});
run('detached/navigated frame or replaced Slot object cannot signal old candidate',()=>{
 for(const kind of ['detached','navigated','slot-replaced']) {
  const h=makeStrictHarness(),slot=h.add();h.request(slot);const c=h.render(slot,'A');
  if(kind==='detached')c.frame.isConnected=false;
  else if(kind==='navigated')c.frame.contentDocument={};
  else {h.slots.splice(0,1);h.add('P1');}
  h.view(slot);assert.deepEqual(h.outputs,[],kind);
 }
});
run('current epoch and injected reporting-policy denial independently suppress signal',()=>{for(const block of ['revoke','denyActivity']){const h=makeStrictHarness(),s=h.add();h.request(s);h.render(s,'A');h[block]();h.view(s);assert.deepEqual(h.outputs,[]);}});
run('pixels truly OFF bypasses synthetic IMG/JS sender while retaining a separate synthetic deferred-billing counter once',()=>{const h=makeStrictHarness(),s=h.add();h.request(s);h.render(s,'A',{deferBilling:true,eventtrackers:[{method:1},{method:2}]});h.view(s);h.view(s);assert.equal(h.sideEffects.filter(x=>x.type==='img'||x.type==='js').length,0);assert.equal(h.sideEffects.filter(x=>x.type==='billing').length,1);});
run('explicit pixels ON permits separate IMG/JS sender only after exact proven signal',()=>{const h=makeStrictHarness({firePixels:true}),s=h.add();h.request(s);h.render(s,'A',{eventtrackers:[{method:1},{method:2}]});h.view(s);assert.equal(h.sideEffects.filter(x=>x.type==='img'||x.type==='js').length,2);});
run('cached bid retains original exact ad/auction/account identity',()=>{const h=makeStrictHarness(),s=h.add();h.request(s,[{adId:'cached-A',auctionId:'original-auction',bidder:'synthetic_alias'}]);const c=h.render(s,'cached-A',{auctionId:'original-auction',bidder:'synthetic_alias',adapterCode:'synthetic'});h.view(s);assert.deepEqual(h.outputs,['cached-A']);assert.equal(c.bid.auctionId,'original-auction');assert.equal(c.bid.bidder,'synthetic_alias');});
run('disable removes every owned listener; reenable refuses missed-history reconstruction until document reload',()=>{const h=makeStrictHarness(),s=h.add();h.request(s);h.render(s,'A');h.controller.stop();assert([...h.gptEvents.values(),...h.pbEvents.values()].every(set=>set.size===0));h.controller.configure({enabled:true});assert.equal(h.controller.snapshot().enabled,false);assert(h.controller.snapshot().diagnostics.some(x=>x.reason==='reenable-requires-document-reload'));h.view(s);assert.deepEqual(h.outputs,[]);});
return receipt;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2);
  assert(args.every(arg=>['--worker','--verify-upstream'].includes(arg)),'Usage: node scripts/probe-bid-viewability-source.mjs [--verify-upstream]');
  if(typeof vm.SourceTextModule!=='function') {
    assert(!args.includes('--worker'),'This Node runtime cannot execute the native-source VM probe.');
    const child=spawnSync(process.execPath,['--experimental-vm-modules',fileURLToPath(import.meta.url),'--worker',...args],{stdio:'inherit',shell:false});
    if(child.error)throw child.error;
    process.exitCode=child.status??1;
  } else {
    const native=[];for(const version of sourcePinVersions)native.push(await probeStockVersion(version));
    const result={status:'readiness-only',productionReady:false,runtimeChanged:false,stockSourceFindings:native,strictFeasibility:runStrictFeasibilityProbes()};
    if(args.includes('--verify-upstream'))result.upstreamPinVerification=await verifyUpstreamPins();
    console.log(JSON.stringify(result,null,2));
  }
}
