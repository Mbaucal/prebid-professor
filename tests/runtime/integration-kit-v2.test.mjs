import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';
import {adRuntimeLoaderSource, buildHtmlIntegration, buildIntegrationKit, expectedIntegrationKitFiles, isManagedIntegrationRuntime, normalizeIntegrationKitFormat} from '../../shared/integration-kit-v2/build.mjs';

const text = bytes => new TextDecoder().decode(bytes);
const loader = await import('data:text/javascript;base64,' + Buffer.from(adRuntimeLoaderSource).toString('base64'));
const sample = {units: [{id: 'Billboard'}, {id: 'P1'}], siteName: 'Example publisher'};

test('kit format is explicit, defaults to both, and accepts only the exact managed runtime', () => {
  assert.equal(normalizeIntegrationKitFormat(), 'both');
  for (const format of ['html', 'react', 'both']) assert.equal(normalizeIntegrationKitFormat(format), format);
  for (const value of ['HTML', '', null, true, {}, ' react ']) assert.throws(() => normalizeIntegrationKitFormat(value), /Choose HTML/);
  assert.equal(isManagedIntegrationRuntime({runtimeId: 'ad-runtime-3.34.1', runtimeVersion: '3.34.1'}), true);
  assert.equal(isManagedIntegrationRuntime({runtimeId: 'ad-runtime-3.35.0', runtimeVersion: '3.35.0'}), true);
  for (const pin of [null, {}, {runtimeVersion: '3.34.0'}, {runtimeId: 'ad-runtime-3.34.0', runtimeVersion: '3.34.0'}, {runtimeId: 'ad-runtime-3.33.0', runtimeVersion: '3.33.0'}]) assert.equal(isManagedIntegrationRuntime(pin), false);
});

test('HTML, React and both produce deterministic selected examples without changing shared loader bytes', () => {
  const html = buildIntegrationKit({...sample, format: 'html'});
  const react = buildIntegrationKit({...sample, format: 'react'});
  const both = buildIntegrationKit({...sample, format: 'both'});
  assert(html['integration/html/index.html']);
  assert(!html['integration/react/AdRuntime.tsx']);
  assert(react['integration/react/AdRuntime.tsx']);
  assert(!react['integration/html/index.html']);
  assert.deepEqual(both['integration/html/index.html'], html['integration/html/index.html']);
  assert.deepEqual(both['integration/react/AdRuntime.tsx'], react['integration/react/AdRuntime.tsx']);
  assert.deepEqual(html['integration/shared/ad-runtime-loader.js'], react['integration/shared/ad-runtime-loader.js']);
  assert.deepEqual(buildIntegrationKit({...sample, format: 'both'}), both);
  assert.deepEqual(sample.units, [{id: 'Billboard'}, {id: 'P1'}]);
  for (const [format, files] of [['html', html], ['react', react], ['both', both]]) {
    assert.deepEqual(Object.keys(files).sort(), expectedIntegrationKitFiles(format));
    const manifest = JSON.parse(text(files['integration/manifest.json']));
    assert.equal(manifest.format, format);
    assert.deepEqual(manifest.positions, ['Billboard', 'P1']);
    assert.deepEqual(manifest.files, Object.keys(files).filter(name => name !== 'integration/manifest.json').sort());
    for (const bytes of Object.values(files)) assert.doesNotMatch(text(bytes), /tessera|Member\s*[:=]|localStorage|sessionStorage/i);
  }
  const mutated = expectedIntegrationKitFiles('react'); mutated.push('../unexpected.js');
  assert(!expectedIntegrationKitFiles('react').includes('../unexpected.js'));
});

test('examples preserve configured IDs and escape HTML and inline JavaScript boundaries', () => {
  const id = 'm"quoted</script>\u2028';
  const files = buildIntegrationKit({format: 'both', units: [{id}], siteName: '<img src=x onerror=alert(1)>'});
  const html = text(files['integration/html/index.html']);
  assert(html.includes('id="m&quot;quoted&lt;/script&gt;'));
  assert(!html.includes('<img src=x'));
  assert(!html.includes('"m\\"quoted</script>'));
  assert(html.includes('\\u003c/script>\\u2028'));
  const example = text(files['integration/react/Example.tsx']);
  assert(example.includes('\\u003c/script>\\u2028'));
  assert.deepEqual(JSON.parse(text(files['integration/manifest.json'])).positions, [id]);
  assert.throws(() => buildIntegrationKit({...sample, units: [{id: 'P1'}, {id: 'P1'}]}), /unique/);
  assert.throws(() => buildIntegrationKit({...sample, units: [{id: ''}]}), /configured/);
});

function htmlParts(html) {
  return {bridge: html.match(/<script>([\s\S]*?)<\/script>/)[1], module: html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
    .replace(/^import .*;$/m, '').replaceAll('import.meta.url', JSON.stringify('https://publisher.invalid/integration/html/index.html'))};
}
function htmlHost(api, elements, load = async () => api) {
  const events = new Map(), warnings = [];
  const window = {addEventListener: (name, listener) => events.set(name, listener), console: {warn: (...values) => warnings.push(values)}};
  const context = vm.createContext({window, document: {getElementById: id => elements[id] ?? null}, URL, loadAdRuntime: load, describeAdRuntimeStatus: loader.describeAdRuntimeStatus});
  return {context, window, events, warnings};
}

test('HTML installs its signal bridge before libraries and retains the last valid full snapshot', async () => {
  const parts = htmlParts(text(buildIntegrationKit({...sample, format: 'html'})['integration/html/index.html']));
  let resolveLoad; const starts = [], updates = [], disposed = [];
  const api = {beginPage: next => { starts.push(next); return {}; }, registerSlot: (_, {id}) => ({id}),
    disposeSlot: slot => disposed.push(slot.id), disposePage: () => disposed.push('page'),
    setSignals: (_, value) => { updates.push(value); return true; }, subscribeStatus: () => () => disposed.push('status')};
  const host = htmlHost(api, {Billboard: {}, P1: {}}, () => new Promise(resolve => { resolveLoad = resolve; }));
  vm.runInContext(parts.bridge, host.context);
  const pending = vm.runInContext(`(async()=>{${parts.module}})()`, host.context);
  assert.equal(typeof host.window.updatePublisherAdSignals, 'function'); assert.equal(starts.length, 0);
  vm.runInContext('window.updatePublisherAdSignals({keywords:{ad_mode:"normal"},signalsReady:false})', host.context);
  vm.runInContext('window.updatePublisherAdSignals({keywords:{ad_mode:"promo",number:1},signalsReady:true})', host.context);
  assert.throws(() => vm.runInContext('window.updatePublisherAdSignals({keywords:{aq_page_request:"first"},signalsReady:true})', host.context), /reserved/);
  resolveLoad(api); await pending;
  assert.equal(starts.length, 1); assert.equal(starts[0].signalsReady, true);
  assert.deepEqual(JSON.parse(JSON.stringify(starts[0].keywords)), {ad_mode:['promo'],number:['1']});
  assert.equal(updates.length, 0, 'The queued snapshot is the initial page context, not a second forced request.');
  host.events.get('pagehide')({persisted: true}); assert.deepEqual(disposed, []);
  assert.equal(vm.runInContext('window.updatePublisherAdSignals({keywords:{ad_mode:"normal"},signalsReady:true})', host.context), true);
  host.events.get('pagehide')({persisted: false}); assert.deepEqual(disposed, ['status','Billboard','P1','page']);
  assert.equal(vm.runInContext('window.updatePublisherAdSignals({keywords:{},signalsReady:true})', host.context), false);
});

test('HTML omits absent positions and isolates one bad registration from other positions', async () => {
  const parts = htmlParts(buildHtmlIntegration({units:[{id:'Bad'},{id:'Missing'},{id:'P1'}],siteName:'Subset'}));
  const registrations = [];
  const api = {beginPage: () => ({}), registerSlot: (_, {id}) => {registrations.push(id);if(id==='Bad')throw Error('Synthetic invalid position');return {id};},
    disposeSlot: () => {}, disposePage: () => {}, setSignals: () => true, subscribeStatus: () => () => {}};
  const host = htmlHost(api, {Bad:{},P1:{}});vm.runInContext(parts.bridge, host.context);
  vm.runInContext('window.updatePublisherAdSignals({keywords:{ad_mode:"promo"},signalsReady:true})', host.context);
  await vm.runInContext(`(async()=>{${parts.module}})()`, host.context);
  assert.deepEqual(registrations, ['Bad','P1']);assert.equal(host.warnings.length,1);
  assert.equal(vm.runInContext('window.updatePublisherAdSignals({keywords:{},signalsReady:false})', host.context),true);
});

test('HTML page exit during a library wait cannot start a new ad page later', async () => {
  const parts = htmlParts(buildHtmlIntegration({...sample}));let resolveLoad, starts=0;
  const api = {beginPage: () => {starts++;return {};}};
  const host=htmlHost(api,{},()=>new Promise(resolve=>{resolveLoad=resolve;}));vm.runInContext(parts.bridge,host.context);
  const pending=vm.runInContext(`(async()=>{${parts.module}})()`,host.context);
  host.events.get('pagehide')({persisted:false});resolveLoad(api);await pending;assert.equal(starts,0);
});

test('bounded public status diagnostics do not reflect keywords, page keys or unknown resource fields', () => {
  const status=loader.describeAdRuntimeStatus({phase:'cmp-missing',pageEpoch:4,waitingMs:10001,stalled:true,
    keywords:{secret:'hidden'},pageKey:'private',resources:{activeSlots:2,privateUser:123},totals:{requests:1,privateCounter:99}},false);
  assert.equal(status.waitingFor,'cmp');assert.equal(status.stalled,true);assert.equal(status.signalsReady,false);
  assert.equal(status.resources.activeSlots,2);assert.equal(status.totals.requests,1);
  assert.doesNotMatch(JSON.stringify(status),/private|hidden|keywords|pageKey/);
});

function browser() {
  const scripts = [], timers = new Map(), timerDelays = new Map(); let timerId = 0;
  const doc = {baseURI: 'https://publisher.invalid/start/', scripts};
  const head = {
    appendChild(script) { scripts.push(script); script.parentNode = head; },
    removeChild(script) { const index = scripts.indexOf(script); if (index >= 0) scripts.splice(index, 1); script.parentNode = null; },
  };
  doc.head = head;
  doc.createElement = () => {
    const listeners = new Map();
    return {src: '', nonce: '', parentNode: null, attributes: {},
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
      removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
      emit(name) { for (const fn of [...listeners.get(name) ?? []]) fn(); },
    };
  };
  const win = {document: doc, URL, location: {origin: 'https://publisher.invalid'},
    setTimeout(fn, delay) { const id = ++timerId; timers.set(id, fn); timerDelays.set(id, delay); return id; },
    clearTimeout(id) { timers.delete(id); timerDelays.delete(id); },
  };
  return {win, doc, scripts, timers, timerDelays};
}
const api = () => ({protocol: 'managed-display-v1', beginPage() {}, setSignals() {}, registerSlot() {}, disposeSlot() {}, disposePage() {}, subscribeStatus() {return () => {};}});
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

test('generated loader is SSR-safe, rejects insecure/script URLs and refuses incompatible existing runtimes', async () => {
  await assert.rejects(loader.loadAdRuntime({runtimeUrl: '/ads.js'}), /browser effect/);
  const b = browser(), load = loader.createAdRuntimeLoader(b.win);
  for (const runtimeUrl of ['javascript:alert(1)', 'data:text/javascript,alert(1)', 'http://other.invalid/ads.js']) await assert.rejects(load({runtimeUrl}), /HTTPS/);
  await assert.rejects(load({runtimeUrl: '/ads.js', nonce: 42}), /nonce/);
  await assert.rejects(load({runtimeUrl: '/ads.js', timeoutMs: 0}), /deadline/);
  b.win.adRuntime = {protocol: 'old-runtime'};
  await assert.rejects(load({runtimeUrl: '/ads.js'}), /does not support/);
  assert.equal(b.scripts.length, 0);
});

test('concurrent provider loads share one GPT script, one runtime script and CSP nonce', async () => {
  const b = browser(), load = loader.createAdRuntimeLoader(b.win);
  const first = load({runtimeUrl: '/ads.js', nonce: 'approved-nonce'}), second = load({runtimeUrl: '/ads.js'});
  assert.equal(first, second);
  assert.equal(b.scripts.length, 1);
  assert.equal(b.scripts[0].src, 'https://securepubads.g.doubleclick.net/tag/js/gpt.js');
  assert.equal(b.scripts[0].attributes.nonce, 'approved-nonce');
  b.win.googletag = {apiReady: true}; b.scripts[0].emit('load'); await flush();
  assert.equal(b.scripts.length, 2);
  assert.equal(b.scripts[1].src, 'https://publisher.invalid/ads.js');
  assert.equal(b.scripts[1].nonce, 'approved-nonce');
  const ready = api(); b.win.adRuntime = ready; b.scripts[1].emit('load');
  assert.equal(await first, ready); assert.equal(await second, ready);
  assert.equal(await load({runtimeUrl: '/ads.js'}), ready);
  assert.equal(b.scripts.length, 2); assert.equal(b.timers.size, 0);
  await assert.rejects(load({runtimeUrl: '/different.js'}), /One ad runtime URL/);
});

const prebidApi = (version='11.34.0') => ({version,requestBids(){},setConfig(){},onEvent(){}});
const prebidOptions = {runtimeUrl:'/ads.js',prebidUrl:'/prebid.js',prebidVersion:'11.34.0'};

test('Prebid-enabled loading is pinned once and ordered GPT then SDK then ad runtime',async()=>{
  const b=browser(),load=loader.createAdRuntimeLoader(b.win);b.win.pbjs={que:[]};
  const first=load({...prebidOptions,nonce:'sdk-nonce'}),second=load(prebidOptions);assert.equal(first,second);
  assert.equal(b.scripts.length,1);b.win.googletag={apiReady:true};b.scripts[0].emit('load');await flush();
  assert.equal(b.scripts.length,2);assert.equal(b.scripts[1].src,'https://publisher.invalid/prebid.js');assert.equal(b.scripts[1].nonce,'sdk-nonce');
  b.win.pbjs=prebidApi('v11.34.0');b.scripts[1].emit('load');await flush();
  assert.equal(b.scripts.length,3);assert.equal(b.scripts[2].src,'https://publisher.invalid/ads.js');
  const ready=api();b.win.adRuntime=ready;b.scripts[2].emit('load');assert.equal(await first,ready);assert.equal(await second,ready);assert.equal(b.timers.size,0);
  assert.equal(await load(prebidOptions),ready);assert.equal(b.scripts.length,3);
  await assert.rejects(load({...prebidOptions,prebidUrl:'/other-prebid.js'}),/One pinned Prebid/);
  await assert.rejects(load({...prebidOptions,prebidVersion:'11.35.0'}),/One pinned Prebid/);
  await assert.rejects(load({runtimeUrl:'/ads.js'}),/One pinned Prebid/);
});

test('a failed or incompatible pinned SDK cannot start ads.js or fall back to GAM-only',async()=>{
  for(const result of ['error','version','api','missing']){
    const b=browser(),load=loader.createAdRuntimeLoader(b.win),waiting=load(prebidOptions);
    b.win.googletag={apiReady:true};b.scripts[0].emit('load');await flush();
    if(result==='error')b.scripts[1].emit('error');
    else{if(result==='version')b.win.pbjs=prebidApi('10.10.0');if(result==='api')b.win.pbjs={version:'11.34.0'};b.scripts[1].emit('load');}
    await assert.rejects(waiting,/could not be loaded|does not match|did not expose/);
    assert(!b.scripts.some(script=>script.src==='https://publisher.invalid/ads.js'));assert.equal(b.win.adRuntime,undefined);assert.equal(b.timers.size,0);
    await assert.rejects(load({runtimeUrl:'/ads.js'}),/One pinned Prebid/);
  }
});

test('existing SDK requires exact version, required API and matching script URL ownership',async()=>{
  for(const [sdk,scriptUrl,allowed]of [[prebidApi(),'/prebid.js',true],[prebidApi(),'/external.js',false],[prebidApi('10.10.0'),'/prebid.js',false],[{version:'11.34.0'},'/prebid.js',false]]){
    const b=browser(),load=loader.createAdRuntimeLoader(b.win);b.win.pbjs=sdk;b.win.adRuntime=api();
    const script=b.doc.createElement('script');script.src='https://publisher.invalid'+scriptUrl;b.doc.head.appendChild(script);
    if(allowed)assert.equal(await load(prebidOptions),b.win.adRuntime);
    else await assert.rejects(load(prebidOptions),/does not match|URL cannot be verified/);
    assert.equal(b.scripts.length,1);
  }
  const b=browser(),load=loader.createAdRuntimeLoader(b.win);
  for(const options of [{prebidUrl:'/prebid.js'},{prebidVersion:'11.34.0'},{prebidUrl:'/prebid.js',prebidVersion:'anything'}])await assert.rejects(load({runtimeUrl:'/ads.js',...options}),/URL and version together/);
  assert.equal(b.scripts.length,0);
});

test('generated SDK examples use only the supplied package path and pinned version',()=>{
  const files=buildIntegrationKit({...sample,format:'both',prebidUrl:'../../prebid.js',prebidVersion:'v11.34.0'});
  const html=text(files['integration/html/index.html']),example=text(files['integration/react/Example.tsx']);
  assert(html.includes('prebidUrl: new URL("../../prebid.js", import.meta.url).href, prebidVersion: "11.34.0"'));
  assert(example.includes('prebidUrl: string'));assert(example.includes('prebidUrl={prebidUrl} prebidVersion="11.34.0"'));
  assert.deepEqual(JSON.parse(text(files['integration/manifest.json'])).prebid,{prebidUrl:'../../prebid.js',prebidVersion:'11.34.0'});
  assert(!text(buildIntegrationKit({...sample,format:'html'})['integration/html/index.html']).includes('prebidUrl:'));
  assert.throws(()=>buildIntegrationKit({...sample,prebidVersion:'11.34.0'}),/URL and version together/);
});

test('failed library load is bounded, removes only its own tag and can retry without duplicating ready GPT', async () => {
  const b = browser(), load = loader.createAdRuntimeLoader(b.win);
  const first = load({runtimeUrl: '/ads.js'});
  b.win.googletag = {apiReady: true}; b.scripts[0].emit('load'); await flush();
  assert.equal(b.scripts.length, 2);
  b.scripts[1].emit('error'); await assert.rejects(first, /could not be loaded/); await flush();
  assert.equal(b.scripts.length, 1); assert.equal(b.timers.size, 0);
  const retry = load({runtimeUrl: '/ads.js'}); await flush();
  assert.equal(b.scripts.length, 2);
  const ready = api(); b.win.adRuntime = ready; b.scripts[1].emit('load');
  assert.equal(await retry, ready); assert.equal(b.timers.size, 0);
});

test('library load deadline rejects without creating a runtime or treating time as readiness', async () => {
  const b = browser(), load = loader.createAdRuntimeLoader(b.win);
  const waiting = load({runtimeUrl: '/ads.js', timeoutMs: 100});
  for (const fn of [...b.timers.values()]) fn();
  await assert.rejects(waiting, /did not finish loading/);
  assert.equal(b.win.adRuntime, undefined);
  assert.equal(b.scripts.length, 0); assert.equal(b.timers.size, 0);
});

test('relative runtime URL remains anchored to the initial document across SPA URL changes', async () => {
  const b = browser(), load = loader.createAdRuntimeLoader(b.win);
  const first = load({runtimeUrl: './ads.js'});
  b.win.googletag = {apiReady: true}; b.scripts[0].emit('load'); await flush();
  b.doc.baseURI = 'https://publisher.invalid/other/route/';
  const second = load({runtimeUrl: './ads.js'}); assert.equal(first, second);
  b.win.adRuntime = api(); b.scripts[1].emit('load');
  await first; await second;
  assert.equal(b.scripts[1].src, 'https://publisher.invalid/start/ads.js');
});

test('generated React provider and example pass strict TypeScript against the locked real React declarations', () => {
  const directory = resolve('.generated/integration-kit-v2-typecheck');
  const files = buildIntegrationKit({...sample, format: 'react', prebidUrl:'../../prebid.js',prebidVersion:'11.34.0'});
  for (const [name, bytes] of Object.entries(files)) { const path = resolve(directory, name); mkdirSync(dirname(path), {recursive: true}); writeFileSync(path, bytes); }
  const config = {compilerOptions: {strict: true, noEmit: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'react-jsx', skipLibCheck: false,
    lib: ['ES2022', 'DOM', 'DOM.Iterable'], types: ['react'], typeRoots: [resolve('tools/node_modules/@types')], baseUrl: resolve('.'),
    paths: {'react': ['tools/node_modules/@types/react'], 'react/*': ['tools/node_modules/@types/react/*']}}, include: ['./integration/react/*.tsx', './integration/shared/*.d.ts']};
  const path = resolve(directory, 'tsconfig.json'); writeFileSync(path, JSON.stringify(config));
  const result = spawnSync(process.execPath, [resolve('tools/node_modules/typescript/bin/tsc'), '--project', path], {encoding: 'utf8'});
  assert.equal(result.status, 0, result.stdout + result.stderr);
});


test('an outer A/B script can finish before its single selected runtime exposes the API', async () => {
  const b=browser(),load=loader.createAdRuntimeLoader(b.win);
  const waiting=load({runtimeUrl:'/ads.js'});
  b.win.googletag={apiReady:true};b.scripts[0].emit('load');await flush();
  b.scripts[1].emit('load');await flush();
  assert.equal(b.scripts.length,2,'Never inject another variant or retry the outer script.');
  assert.equal(b.timers.size,2,'One API probe and one bounded deadline.');
  const ready=api();b.win.adRuntime=ready;
  const poll=[...b.timers].find(([id])=>b.timerDelays.get(id)===25);assert(poll);b.timers.delete(poll[0]);b.timerDelays.delete(poll[0]);poll[1]();
  assert.equal(await waiting,ready);assert.equal(b.timers.size,0);
});

test('a selected runtime that never exposes the API fails closed and clears readiness timers',async()=>{
  const b=browser(),load=loader.createAdRuntimeLoader(b.win);
  const waiting=load({runtimeUrl:'/ads.js',timeoutMs:100});
  b.win.googletag={apiReady:true};b.scripts[0].emit('load');await flush();
  b.scripts[1].emit('load');await flush();
  const deadline=[...b.timers].find(([id])=>b.timerDelays.get(id)===100);assert(deadline);deadline[1]();
  await assert.rejects(waiting,/API before its deadline/);assert.equal(b.timers.size,0);assert.equal(b.win.adRuntime,undefined);
});
