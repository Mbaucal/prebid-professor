import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {createHash,webcrypto} from 'node:crypto';
import {mintVerifiedBootstrap3411, verifiedBootstrapMetadata3411} from '../../worker/runtime-3411/native-bootstrap.mjs';
import {createSdkLease3411} from '../../worker/runtime-3411/browser-sdk-lease.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {descriptor as nativeDescriptor} from '../../.generated/runtime-333-manifest.mjs';
import {previewInput} from '../../worker/runtime-3411/snapshot.mjs';
import {prebidRequirements} from '../../worker/runtime-3411/prebid-requirements.mjs';
import {inspectPrebidArtifact, parsePrebidHeader} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {installHtml341TestContext,readHtml341PreviewCapabilities} from '../../worker/site-runtime/test-page-client.mjs';

const sdk = await readFile(new URL('../../vendor/prebid/tanjug-11.34.0/prebid.js', import.meta.url));
const sdkHash = createHash('sha256').update(sdk).digest('hex');
const sdkHeader = parsePrebidHeader(sdk.toString('utf8'));
const fixtureSnapshot=()=>{const snapshot=bidCacheSite();snapshot.site.id='test-site';return snapshot;};
const input = () => previewInput(fixtureSnapshot(),{...nativeDescriptor,id:'ad-runtime-3.41.1',version:'3.41.1'},'20261221_120000');
const required=prebidRequirements(input(),undefined,sdkHeader.version).modules;
async function checked() {
  const bytes = Uint8Array.from(sdk).buffer;
  const requirements = {required: true, modules: required.slice(), issues: []};
  const build = {id: 'native-original', publisher_id: 'test-site', status: 'current', version: sdkHeader.version,
    file_key: 'publishers/test-site/prebid-builds/native-original/prebid.js', modules_json: JSON.stringify(sdkHeader.modules)};
  const report = await inspectPrebidArtifact({siteId: 'test-site', builds: [build], requirements}, {
    async get(key) {
      assert.equal(key, build.file_key);
      return {size: bytes.byteLength, customMetadata: {version: build.version, sha256: sdkHash}, async arrayBuffer() { return bytes.slice(0); }};
    }
  });
  assert.equal(report.status, 'checked');
  return {prebid: {bytes, report}, requirements};
}
async function descriptor() {
  const value = input(), f = await checked(), token = await mintVerifiedBootstrap3411(value, f.prebid, f.requirements);
  return verifiedBootstrapMetadata3411(value, token);
}

test('checked native bytes produce an opaque, exact-input-bound immutable descriptor', async () => {
  const value = input(), f = await checked(), token = await mintVerifiedBootstrap3411(value, f.prebid, f.requirements);
  const d = verifiedBootstrapMetadata3411(value, token);
  assert.deepEqual(d, {schemaVersion: 1, protocol: 'ad-sdk-bootstrap-1', namespace: 'pbjs', asset: 'prebid.js', version: sdkHeader.version,
    sha256: sdkHash, byteSize: sdk.byteLength, integrity: 'sha384-' + createHash('sha384').update(sdk).digest('base64'), requiredModules: required});
  assert(Object.isFrozen(d)); assert(Object.isFrozen(d.requiredModules));
  assert.throws(() => verifiedBootstrapMetadata3411(value, {...d, trusted: true}), /opaque checked SDK token/);
  assert.throws(() => verifiedBootstrapMetadata3411(structuredClone(value), token), /validated snapshot|exact 3.41.1 input/);
  value.options.changed = true;
  assert.throws(() => verifiedBootstrapMetadata3411(value, token), /validated snapshot|exact 3.41.1 input/);
});

test('mint snapshots bytes and metadata before asynchronous hashing', async () => {
  const value = input(), f = await checked();
  const minted = mintVerifiedBootstrap3411(value, f.prebid, f.requirements);
  new Uint8Array(f.prebid.bytes).fill(0); f.prebid.report.build.version = '1.0.0'; f.requirements.modules.length = 0;
  assert.equal(verifiedBootstrapMetadata3411(value, await minted).sha256, sdkHash);
});

for (const [name, mutate] of [
  ['OFF input', (v, f) => { v.options.enablePrebid = false; }],
  ['wrong profile', (v, f) => { v.core.generatorProfileId = 'ad-runtime-3.40.1'; }],
  ['wrong site', (v, f) => { f.prebid.report.siteId = 'other-site'; }],
  ['unchecked report', (v, f) => { f.prebid.report.status = 'blocked'; }],
  ['wrong checksum', (v, f) => { f.prebid.report.build.sha256 = '0'.repeat(64); }],
  ['wrong length', (v, f) => { f.prebid.report.build.byteSize--; }],
  ['wrong native version', (v, f) => { f.prebid.report.build.version = '10.14.0'; }],
  ['requirements issues', (v, f) => { f.requirements.issues.push({code: 'missing', message: 'Incomplete'}); }],
  ['different required modules', (v, f) => { f.requirements.modules.push('pubmaticBidAdapter'); }],
  ['module header mismatch', (v, f) => { f.prebid.report.declaredModules.pop(); }],
  ['missing TCF requirement', (v, f) => { f.requirements.modules = []; f.prebid.report.requiredModules = []; }],
  ['unapproved optional feedback bytes', (v, f) => { v.bidViewability.enabled = true; }],
]) test('mint refuses ' + name, async () => {
  const value = input(), f = await checked(); mutate(value, f);
  await assert.rejects(mintVerifiedBootstrap3411(value, f.prebid, f.requirements));
});

test('mutation of the input while verification waits never authorizes a stale token', async () => {
  const value = input(), f = await checked(), promise = mintVerifiedBootstrap3411(value, f.prebid, f.requirements);
  value.core.siteId = 'other-site';
  await assert.rejects(promise, /validated snapshot|changed during/);
});

/** Controlled DOM/clock, with exact native SDK execution; no auctions or network. */
function browser() {
  let next = 0;
  const timers = new Map(), scripts = [], outbound = [];
  const doc = {cookie: '', referrer: '', readyState: 'complete', visibilityState: 'visible', addEventListener() {}, removeEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, getElementById() { return null; }, getElementsByTagName() { return []; }};
  function element(tag) {
    return {tagName: tag.toUpperCase(), style: {}, children: [], setAttribute(k, v) { this[k] = String(v); }, getAttribute(k) { return this[k] ?? null; },
      appendChild(node) { this.children.push(node); node.parentNode = this; if (node.tagName === 'SCRIPT') { scripts.push(node); h.onAppend?.(node); } return node; },
      removeChild(node) { this.children = this.children.filter(value => value !== node); node.parentNode = null; },
      addEventListener() {}, removeEventListener() {}, getElementsByTagName() { return []; }, querySelectorAll() { return []; },
      play() { return Promise.resolve(); }, pause() {}, load() {}, canPlayType() { return ''; }};
  }
  doc.createElement = tag => {
    const node = element(tag);
    if (tag === 'a') Object.defineProperty(node, 'href', {set(value) { const u = new URL(value, 'https://page.invalid/'); for (const name of ['protocol', 'hostname', 'host', 'pathname', 'search', 'hash', 'port', 'origin']) node[name] = u[name]; node._href = u.href; }, get() { return node._href; }});
    return node;
  };
  doc.documentElement = element('html'); doc.head = element('head'); doc.body = element('body');
  const storage = {getItem() { return null; }, setItem() {}, removeItem() {}};
  const win = {document: doc, URL, Promise, location: new URL('https://page.invalid/'), screen: {width: 1440, height: 900},
    navigator: {userAgent: 'Mozilla/5.0', cookieEnabled: true, language: 'en', vendor: ''},
    addEventListener() {}, removeEventListener() {}, console: {log() {}, warn() {}, error() {}},
    setTimeout(fn, ms) { const id = ++next; timers.set(id, {fn, ms}); return id; }, clearTimeout(id) { timers.delete(id); }, setInterval() { return ++next; }, clearInterval() {},
    performance: {now: () => 0, timeOrigin: 0}, localStorage: storage, sessionStorage: storage,
    XMLHttpRequest: function () { this.open = (...args) => { outbound.push(args); throw Error('No external XHR'); }; },
    fetch(...args) { outbound.push(args); throw Error('No external fetch'); }, Image: function () { Object.defineProperty(this, 'src', {set(value) { outbound.push(value); throw Error('No external image'); }}); }};
  win.window = win; win.self = win; win.top = win; win.parent = win; win.frames = [];
  const context = vm.createContext(win);
  const h = {win, scripts, timers, outbound, context,
    factory: () => vm.runInContext('(' + createSdkLease3411.toString() + ')', context),
    executeSDK(script) {
      if (script) assert.equal(script.integrity, 'sha384-' + createHash('sha384').update(sdk).digest('base64'));
      vm.runInContext(sdk.toString('utf8'), context, {timeout: 8000, filename: 'exact-vendored-prebid.js'});
      if (script?.onload) script.onload();
      assert.equal(outbound.length, 0, 'Native bootstrap must not request external resources');
    },
    timeout() { const value = [...timers.entries()].find(([, row]) => row.ms === 3000); assert(value); timers.delete(value[0]); value[1].fn(); }
  };
  return h;
}
const setup = (h, d, owner = {}) => ({owner, baseUrl: 'https://cdn.invalid/assets/ads.js?old=1#tag', nonce: 'csp3411'});
function embeddedBrowser(){
 const h=browser(),blobs=new Map(),revoked=[],digests=[];let sequence=0;
 class PreviewURL extends URL{static createObjectURL(blob){const url='blob:https://page.invalid/sdk-'+(++sequence);blobs.set(url,blob);return url;}static revokeObjectURL(url){revoked.push(url);blobs.delete(url);}}
 h.win.URL=PreviewURL;h.win.Blob=Blob;h.win.crypto={subtle:{digest(algorithm,bytes){digests.push(algorithm);return webcrypto.subtle.digest(algorithm,bytes);}},getRandomValues:webcrypto.getRandomValues.bind(webcrypto),randomUUID:webcrypto.randomUUID.bind(webcrypto)};
 return {...h,blobs,revoked,digests,async verified(){for(let turn=0;turn<200&&!h.scripts.length&&!h.win.__AD_SDK_LEASE_3411.snapshot().reason;turn++)await new Promise(resolve=>setTimeout(resolve,2));}};
}
test('byte-backed preview stays idle until ensure, verifies original copied bytes, and shares the canonical native lease',async()=>{
 const h=embeddedBrowser(),d=await descriptor(),owner={},bytes=Uint8Array.from(sdk).buffer,options={...setup(h,d,owner),owner,assetBytes:bytes};
 const root=h.factory()(h.win,d,options);new Uint8Array(bytes).fill(0);assert.equal(h.blobs.size,0);assert.equal(h.digests.length,0);assert.equal(h.scripts.length,0);
 const nested=h.factory()(h.win,structuredClone(d),{owner,rootLease:root,baseUrl:options.baseUrl,nonce:options.nonce});assert.equal(nested,root);
 const promise=nested.ensure();assert.equal(promise,root.ensure());await h.verified();assert.deepEqual(h.digests.sort(),['SHA-256','SHA-384']);assert.equal(h.blobs.size,1);assert.equal(h.scripts.length,1);assert(h.scripts[0].src.startsWith('blob:'));assert.equal(createHash('sha256').update(new Uint8Array(await h.blobs.get(h.scripts[0].src).arrayBuffer())).digest('hex'),sdkHash);
 h.executeSDK(h.scripts[0]);assert.equal((await promise).status,'ready');assert.equal(root.owns(h.win.pbjs),true);assert.equal(root.snapshot().transport,'verified-embedded-bytes');assert.equal(h.outbound.length,0);
});
test('byte-backed preview refuses changed bytes before a Blob or SDK script exists',async()=>{
 const h=embeddedBrowser(),d=await descriptor(),bytes=Uint8Array.from(sdk).buffer;new Uint8Array(bytes)[0]^=1;const lease=h.factory()(h.win,d,{...setup(h,d),assetBytes:bytes}),promise=lease.ensure();await h.verified();const value=await promise;assert.equal(value.status,'unavailable');assert.equal(value.reason,'embedded-integrity-mismatch');assert.equal(h.blobs.size,0);assert.equal(h.scripts.length,0);assert.equal(h.outbound.length,0);
});
test('byte-backed preview independently enforces SRI and revokes a failed script Blob',async()=>{
 const d=await descriptor(),wrong=embeddedBrowser(),rejected=wrong.factory()(wrong.win,{...d,integrity:'sha384-'+'A'.repeat(64)},{...setup(wrong,d),assetBytes:Uint8Array.from(sdk).buffer}),wait=rejected.ensure();await wrong.verified();assert.equal((await wait).reason,'embedded-integrity-mismatch');assert.equal(wrong.scripts.length,0);assert.equal(wrong.blobs.size,0);
 const h=embeddedBrowser(),lease=h.factory()(h.win,d,{...setup(h,d),assetBytes:Uint8Array.from(sdk).buffer}),promise=lease.ensure();await h.verified();assert.equal(h.blobs.size,1);h.scripts[0].onerror();assert.equal((await promise).reason,'load-error');assert.equal(h.revoked.length,1);assert.equal(h.blobs.size,0);assert.equal(lease.ensure(),promise);
});
test('byte-backed preview refuses malformed buffers, unavailable verification and timeout without SDK execution',async()=>{
 const d=await descriptor();
 for(const mode of ['wrong-length','spoof','unavailable','timeout']){
  const h=embeddedBrowser(),bytes=mode==='wrong-length'?new ArrayBuffer(4):mode==='spoof'?{byteLength:sdk.length}:Uint8Array.from(sdk).buffer;
  if(mode==='unavailable')delete h.win.crypto;if(mode==='timeout')h.win.crypto.subtle.digest=()=>new Promise(()=>{});
  const lease=h.factory()(h.win,d,{...setup(h,d),assetBytes:bytes}),promise=lease.ensure();if(mode==='timeout')h.timeout();assert.equal((await promise).status,'unavailable',mode);assert.equal(h.blobs.size,0,mode);assert.equal(h.scripts.length,0,mode);
 }
});

test('canonical ES2015 browser factory loads genuine SDK once, preserves stub queue, nonce and exact SRI', async () => {
  const h = browser(), d = await descriptor();
  let queueRan = 0; const queue = [() => { queueRan++; }], stub = {que: queue}; h.win.pbjs = stub;
  const opts = setup(h, d), lease = h.factory()(h.win, d, opts), promise = lease.ensure();
  assert.equal(promise, lease.ensure()); assert.equal(h.scripts.length, 1);
  const script = h.scripts[0]; assert.equal(script.src, 'https://cdn.invalid/assets/prebid.js'); assert.equal(script.nonce, 'csp3411');
  assert.equal(script.crossOrigin, 'anonymous'); assert.equal(h.win.pbjs, stub); assert.equal(h.win.pbjs.que, queue);
  h.executeSDK(script);
  const value = await promise;
  assert.equal(value.status, 'ready'); assert.equal(value.pb, stub); assert.equal(queueRan, 1); assert.equal(lease.owns(stub), true);
  assert.equal(h.win.pbjs.version, 'v11.34.0'); assert.equal(typeof h.win.pbjs.requestBids, 'function');
  const view = lease.snapshot(); assert.equal(view.status, 'ready'); assert.equal(view.requests, 1);
  assert(!Object.keys(view).some(key => ['pb', 'owner', 'tcString', 'userIds', 'factory', 'qualify'].includes(key)));
  assert(Object.isFrozen(view)); assert(Object.isFrozen(value));
});

test('loading deduplicates across canonical factory objects and root/nested contexts', async () => {
  const h = browser(), d = await descriptor(), owner = {}, opts = setup(h, d, owner);
  const root = h.factory()(h.win, d, opts), promise = root.ensure();
  const nested = h.factory()(h.win, structuredClone(d), {...opts, rootLease: root});
  assert.equal(nested, root); assert.equal(nested.ensure(), promise); assert.equal(h.scripts.length, 1);
  h.executeSDK(h.scripts[0]); assert.equal((await promise).status, 'ready');
});

test('a reentrant append cannot create a second attempt or promise', async () => {
  const h = browser(), d = await descriptor(), lease = h.factory()(h.win, d, setup(h, d)); let reentered;
  h.onAppend = () => { reentered = lease.ensure(); };
  const promise = lease.ensure(); assert.equal(reentered, promise); assert.equal(h.scripts.length, 1);
  h.executeSDK(h.scripts[0]); assert.equal((await promise).status, 'ready');
});

for (const variation of ['nested-url', 'owner', 'descriptor', 'snapshot-root']) test('root lease rejects ' + variation + ' without nested SDK injection', async () => {
  const h = browser(), d = await descriptor(), owner = {}, opts = setup(h, d, owner);
  const root = h.factory()(h.win, d, opts); root.ensure();
  const next = {...opts, rootLease: root}; let selected = d;
  if (variation === 'nested-url') next.baseUrl = 'https://cdn.invalid/assets/r/id/ads.js';
  if (variation === 'owner') next.owner = {};
  if (variation === 'descriptor') selected = {...d, byteSize: d.byteSize + 1};
  if (variation === 'snapshot-root') next.rootLease = root.snapshot();
  const rejected = h.factory()(h.win, selected, next);
  assert.equal((await rejected.ensure()).status, 'unavailable'); assert.equal(h.scripts.length, 1);
  h.timeout();
});

test('a genuine foreign already-loaded SDK is preserved and never claimed from version/methods', async () => {
  const h = browser(), d = await descriptor(); h.win.pbjs = {que: []}; h.executeSDK();
  const foreign = h.win.pbjs, lease = h.factory()(h.win, d, setup(h, d));
  const value = await lease.ensure(); assert.equal(value.status, 'unavailable'); assert.equal(value.reason, 'foreign-sdk');
  assert.equal(h.win.pbjs, foreign); assert.equal(h.scripts.length, 0);
});

test('a loaded owned SDK replacement or method swap revokes the same resolved result', async () => {
  for (const kind of ['namespace', 'method']) {
    const h = browser(), d = await descriptor(), lease = h.factory()(h.win, d, setup(h, d)), promise = lease.ensure();
    h.executeSDK(h.scripts[0]); const value = await promise; const native = value.pb;
    if (kind === 'namespace') h.win.pbjs = {que: []}; else native.requestBids = () => {};
    assert.equal(value.status, 'unavailable'); assert.equal(value.reason, 'ownership-lost'); assert.equal(value.pb, undefined);
    assert.equal(lease.ensure(), promise); assert.equal(lease.owns(native), false); assert.equal(h.scripts.length, 1);
  }
});

for (const reason of ['load-error', 'load-timeout', 'ownership-lost']) test(reason + ' settles once and never reinjects', async () => {
  const h = browser(), d = await descriptor(), lease = h.factory()(h.win, d, setup(h, d)), promise = lease.ensure();
  if (reason === 'load-error') h.scripts[0].onerror();
  if (reason === 'load-timeout') h.timeout();
  if (reason === 'ownership-lost') { h.win.pbjs = {que: []}; lease.snapshot(); }
  const value = await promise; assert.equal(value.status, 'unavailable'); assert.equal(value.reason, reason);
  assert.equal(lease.ensure(), promise); assert.equal(h.scripts.length, 1);
});

test('plain foreign registry, missing root and malformed descriptors cannot authorize loading', async () => {
  const d = await descriptor();
  for (const variant of ['registry', 'root', 'descriptor', 'nonce', 'url']) {
    const h = browser(), opts = setup(h, d); let selected = d;
    if (variant === 'registry') Object.defineProperty(h.win, '__AD_SDK_LEASE_3411', {value: Object.freeze({trusted: true, version: d.version})});
    if (variant === 'root') opts.rootLease = {trusted: true};
    if (variant === 'descriptor') selected = {...d, trusted: true};
    if (variant === 'nonce') opts.nonce = 'bad nonce';
    if (variant === 'url') opts.baseUrl = 'javascript:alert(1)';
    const lease = h.factory()(h.win, selected, opts); assert.equal((await lease.ensure()).status, 'unavailable'); assert.equal(h.scripts.length, 0);
  }
});

test('a timed-out owned SDK can serve later ensure calls without replaying the resolved fallback or reinjection',async()=>{
 const h=browser(),d=await descriptor(),lease=h.factory()(h.win,d,setup(h,d)),promise=lease.ensure();let completions=0;
 promise.then(()=>completions++);h.timeout();const first=await promise;await Promise.resolve();
 assert.equal(first.status,'unavailable');assert.equal(first.reason,'load-timeout');assert.equal(completions,1);
 assert.equal(h.scripts[0].parentNode,h.win.document.head);assert.equal(typeof h.scripts[0].onload,'function');
 h.executeSDK(h.scripts[0]);assert.equal(lease.snapshot().status,'ready');assert.equal(lease.snapshot().reason,null);
 assert.equal((await lease.ensure()).pb,h.win.pbjs);assert.equal(lease.ensure(),promise);assert.equal(h.scripts.length,1);assert.equal(lease.snapshot().requests,1);assert.equal(completions,1);
});

test('late SDK completion cannot recover a lost namespace or an SRI load failure',async()=>{
 for(const reason of ['ownership-lost','load-error']){
  const h=browser(),d=await descriptor(),lease=h.factory()(h.win,d,setup(h,d)),promise=lease.ensure();h.timeout();await promise;
  const late=h.scripts[0].onload;
  if(reason==='ownership-lost'){h.win.pbjs={que:[]};lease.snapshot();}else h.scripts[0].onerror();
  late();assert.equal(lease.snapshot().status,'unavailable');assert.equal(lease.snapshot().reason,reason);assert.equal(h.scripts.length,1);assert.equal(lease.snapshot().requests,1);assert.equal(lease.owns(h.win.pbjs),false);
 }
});

test('late 3.41.1 Preview SDK applies no-storage policy while its real startup queue precedes onload',async()=>{
 const h=embeddedBrowser(),d=await descriptor();h.win.atob=atob;
 Object.defineProperty(h.win,'__AD_PREVIEW_SDK_FACTORY_3411',{value:h.factory()});
 const model={html341:true,runtimeId:'ad-runtime-3.41.1',nativeBootstrap:d,assets:{prebid:sdk.toString('base64')}};
 const lease=installHtml341TestContext(h.win,model),waiting=lease.ensure();await h.verified();h.timeout();
 assert.equal((await waiting).status,'unavailable');assert.equal(lease.snapshot().reason,'load-timeout');
 let queueObserved=false;h.win.pbjs.que.push(()=>{queueObserved=true;assert.equal(lease.snapshot().status,'unavailable');assert.equal(h.win.pbjs.getConfig('deviceAccess'),false);});
 // Native command processing can yield. Hold the DOM load event until that
 // real queue has drained, rather than making the driver mark the lease ready.
 h.executeSDK();
 for(let turn=0;turn<12&&!queueObserved;turn++){
  await Promise.resolve();for(const [id,job]of [...h.timers])if(job.ms<=100){h.timers.delete(id);job.fn();}
 }
 assert.equal(queueObserved,true);assert.equal(lease.snapshot().status,'unavailable');
 h.scripts[0].onload();assert.equal(lease.snapshot().status,'ready');assert.equal(lease.snapshot().requests,1);
 assert.equal(readHtml341PreviewCapabilities(h.win,lease).policy,'applied');assert.equal(h.scripts.length,1);assert.equal(h.outbound.length,0);
});

test('Preview timeout exception is 3.41.1-only and terminal or replaced SDKs cannot apply it',async()=>{
 const d=await descriptor();
 for(const [runtimeId,reason,foreign,expected]of [
  ['ad-runtime-3.41.1','load-timeout',false,1],['ad-runtime-3.41.0','load-timeout',false,0],
  ['ad-runtime-3.41.1','load-error',false,0],['ad-runtime-3.41.1','ownership-lost',false,0],
  ['ad-runtime-3.41.1','sdk-not-ready',false,0],['ad-runtime-3.41.1','load-timeout',true,0],
 ]){
  let status='idle',currentReason=null,applied=0;const win={atob,location:{href:'https://preview.invalid/test'}};
  const lease={snapshot:()=>({status,reason:currentReason})},suffix=runtimeId==='ad-runtime-3.41.1'?'3411':'341';
  Object.defineProperty(win,'__AD_PREVIEW_SDK_FACTORY_'+suffix,{value:()=>lease});
  installHtml341TestContext(win,{html341:true,runtimeId,nativeBootstrap:d,assets:{prebid:sdk.toString('base64')}});
  const stub=win.pbjs,callback=stub.que[0];stub.setConfig=value=>{assert.deepEqual(value,{deviceAccess:false});applied++;};
  status='unavailable';currentReason=reason;if(foreign)win.pbjs={setConfig(){throw Error('Foreign SDK must stay untouched');}};
  callback();assert.equal(applied,expected,runtimeId+' '+reason+' foreign='+foreign);
 }
});
