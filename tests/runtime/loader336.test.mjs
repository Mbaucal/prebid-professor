import test from 'node:test';
import assert from 'node:assert/strict';
import {adRuntimeLoaderSource, buildIntegrationKit, expectedIntegrationKitFiles, isManagedIntegrationRuntime} from '../../shared/integration-kit-v3/build.mjs';
import {adRuntimeLoaderSource as oldLoader, buildIntegrationKit as buildV2} from '../../shared/integration-kit-v2/build.mjs';

const {createAdRuntimeLoader} = await import('data:text/javascript;base64,' + Buffer.from(adRuntimeLoaderSource).toString('base64'));
const text = bytes => new TextDecoder().decode(bytes);
const origin = 'https://publisher.invalid';
const options = {runtimeUrl:'../ads.js?v=2&arm=A', prebidUrl:'/pb.js?v=1', prebidVersion:'11.34.0', nonce:'abc'};
const urls = [origin + '/pb.js?v=1', origin + '/ads.js?v=2&arm=A'];
const api = {protocol:'managed-display-v1', beginPage(){}, setSignals(){}, registerSlot(){}, disposeSlot(){}, disposePage(){}, subscribeStatus(){}};
const sdk = {version:'11.34.0', requestBids(){}, setConfig(){}, onEvent(){}};
const flush = () => new Promise(resolve => setImmediate(resolve));

function browser() {
  const links = [], scripts = [], timers = new Set();
  const collection = node => node.tag === 'script' ? scripts : links;
  const head = {
    appendChild(node) { collection(node).push(node); node.parentNode = head; },
    removeChild(node) { const nodes = collection(node); nodes.splice(nodes.indexOf(node), 1); node.parentNode = null; },
  };
  const doc = {head, scripts, baseURI:origin + '/app/', querySelectorAll: () => links,
    createElement(tag) {
      const events = new Map();
      return {tag, relList:{supports:key=>key === 'preload'}, setAttribute(){},
        addEventListener(name, fn) { events.set(name, fn); }, removeEventListener(name) { events.delete(name); },
        emit(name) { events.get(name)(); }};
    },
  };
  const win = {document:doc, origin, location:{origin}, URL, navigator:{connection:{}},
    setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); }};
  return {load:createAdRuntimeLoader(win), win, doc, scripts, links, timers};
}

test('only 3.36.0 receives the new loader and optional switch, with unchanged manifest and HTML signal handling', () => {
  for (const version of ['3.35.4','3.36.0','3.36.1']) {
    assert.equal(isManagedIntegrationRuntime({runtimeId:'ad-runtime-' + version, runtimeVersion:version}), version === '3.36.0');
  }
  assert.doesNotMatch(oldLoader, /preloadScripts/);
  for (const format of ['html','react','both']) {
    const input = {format, units:[{id:'P1'}], siteName:'Example'};
    const files = buildIntegrationKit(input), previous = buildV2(input);
    assert.deepEqual(Object.keys(files).sort(), expectedIntegrationKitFiles(format));
    assert.deepEqual(files, buildIntegrationKit(input));
    assert.deepEqual(files['integration/manifest.json'], previous['integration/manifest.json']);
    assert.deepEqual(files['integration/html/index.html'], previous['integration/html/index.html']);
    assert.equal(text(files['integration/shared/ad-runtime-loader.js']), adRuntimeLoaderSource);
    assert.match(text(files['integration/shared/ad-runtime-loader.d.ts']), /preloadScripts\?: boolean/);
    assert.match(text(files['integration/README.txt']), /preloadScripts: false/);
    if (format !== 'html') {
      const react = text(files['integration/react/AdRuntime.tsx']);
      assert.match(react, /preloadScripts\?: boolean/);
      assert.match(react, /preloadScripts: current.current.preloadScripts/);
      // No change to effect lifetimes, stale-page guards, errors or status callbacks.
      assert.equal(react.replace('  preloadScripts?: boolean;\n','').replaceAll('nonce, preloadScripts,','nonce,')
        .replace(', preloadScripts: current.current.preloadScripts',''), text(previous['integration/react/AdRuntime.tsx']));
    }
  }
});

test('exact same-origin hints are shared, carry the nonce and preserve GPT → pinned Prebid → runtime order', async () => {
  const b = browser();
  const pending = b.load(options);
  assert.equal(pending, createAdRuntimeLoader(b.win)(options));
  assert.equal(b.scripts.length, 1);
  assert.deepEqual(b.links.map(link=>link.href), urls);
  assert(b.links.every(link=>link.rel==='preload' && link.as==='script' && link.nonce===options.nonce && !link.crossOrigin));
  await assert.rejects(b.load({...options, runtimeUrl:'/other.js'}), /One ad runtime/);
  assert.equal(b.links.length, 2);
  b.doc.baseURI = 'https://third-party.invalid/';
  b.win.googletag = {apiReady:true};
  b.scripts[0].emit('load'); await flush();
  assert.equal(b.scripts.length, 2); assert.equal(b.scripts[1].src, urls[0]);
  b.win.pbjs = sdk;
  b.scripts[1].emit('load'); await flush();
  assert.equal(b.scripts.length, 3); assert.equal(b.scripts[2].src, urls[1]);
  b.win.adRuntime = api;
  b.scripts[2].emit('load');
  assert.equal(await pending, api);
  assert.equal(b.links.length, 0); assert.equal(b.timers.size, 0);
  assert.equal(await b.load(options), api); assert.equal(b.links.length, 0);
});

test('unsupported, blocked or disabled hints never block the normal loader or hint cross-origin files', async () => {
  for (const setup of [
    (_, opts) => { opts.preloadScripts = false; },
    (_, opts) => { opts.runtimeUrl = 'https://other.invalid/ads.js'; opts.prebidUrl = 'https://other.invalid/pb.js'; },
    b => { b.win.origin = 'null'; },
    b => { b.win.navigator.connection.saveData = true; },
    b => { b.doc.querySelectorAll = () => { throw Error('Selector unsupported'); }; },
    b => { const create = b.doc.createElement; b.doc.createElement = tag => tag==='link' ? {} : create(tag); },
  ]) {
    const b = browser(), opts = {...options};
    setup(b, opts);
    const pending = b.load(opts);
    assert.equal(b.links.length, 0);
    b.scripts[0].emit('error');
    await assert.rejects(pending, /could not be loaded/);
    assert.equal(b.scripts.length, 0); assert.equal(b.timers.size, 0);
  }
});

test('publisher-owned hints survive an error and retry without duplicates, ready libraries require no hints', async () => {
  const b = browser(), existing = {tag:'link', href:urls[0]};
  b.doc.head.appendChild(existing);
  const pending = b.load(options);
  assert.deepEqual(b.links.map(link=>link.href), urls);
  b.scripts[0].emit('error');
  await assert.rejects(pending, /could not be loaded/);
  assert.deepEqual(b.links, [existing]); assert.equal(b.scripts.length, 0);
  b.win.googletag = {apiReady:true};
  b.win.pbjs = sdk;
  b.doc.head.appendChild({tag:'script',src:urls[0]});
  const retry = b.load(options);
  await flush();
  assert.deepEqual(b.links, [existing]); assert.equal(b.scripts[1].src, urls[1]);
  b.win.adRuntime = api;
  b.scripts[1].emit('load'); assert.equal(await retry, api);
});

test('a bad Prebid pin or mismatched SDK cannot initiate hints or advance the runtime', async () => {
  const b = browser();
  await assert.rejects(b.load({...options,prebidVersion:undefined}), /pinned Prebid/);
  b.win.pbjs = {...sdk,version:'10.0.0'};
  await assert.rejects(b.load(options), /does not match/);
  assert.equal(b.links.length, 0); assert.equal(b.scripts.length, 0);
  b.win.pbjs = {que:[]};
  b.win.googletag = {apiReady:true};
  const pending = b.load(options);
  assert.deepEqual(b.links.map(link=>link.href), [urls[1]]);
  await flush();
  b.win.pbjs = {...sdk,version:'10.0.0'};
  b.scripts[0].emit('load');
  await assert.rejects(pending, /does not match/);
  assert.equal(b.links.length, 0); assert.equal(b.scripts.length, 1); assert.equal(b.timers.size, 0);
});
