import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { slotHeightInspectCommand } from '../../src/debug/slot-height-inspect.mjs';

const plain = value => JSON.parse(JSON.stringify(value));
function style(values = {}, priorities = {}) {
  return { getPropertyValue: name => values[name] ?? '', getPropertyPriority: name => priorities[name] ?? '' };
}
function element(id, { min = '250px', inline = '', priority = '', height = 250, width = 970,
  parent = null, display = 'block', visibility = 'visible', hasLayout = true, frames = [], wrapper = true,
  hidden = false, tag = 'DIV', padding = '0px', border = '0px', boxSizing = 'content-box' } = {}) {
  const node = { id, tagName: tag, className: wrapper ? 'wrapperAd' : '', hidden,
    style: style({ 'min-height': inline }, { 'min-height': priority }),
    computed: style({ 'min-height': min, height: height + 'px', 'max-height': 'none', display, visibility,
      'box-sizing': boxSizing, 'padding-top': padding, 'padding-right': padding, 'padding-bottom': padding,
      'padding-left': padding, 'border-top-width': border, 'border-right-width': border,
      'border-bottom-width': border, 'border-left-width': border, 'margin-top': '0px', 'margin-bottom': '0px' }),
    parentElement: parent, offsetHeight: height, clientHeight: height,
    getBoundingClientRect: () => ({ width, height, top: 10, left: 5, right: 5 + width, bottom: 10 + height }),
    getClientRects: () => hasLayout ? [{}] : [], matches: () => wrapper,
    querySelectorAll: selector => { assert.equal(selector, 'iframe'); return frames; } };
  Object.defineProperty(node, 'contentDocument', { get() { throw Error('Cross-origin contents forbidden'); } });
  Object.defineProperty(node, 'contentWindow', { get() { throw Error('Cross-origin contents forbidden'); } });
  return node;
}
function fixture({ nodes = [], gpt, debug, iframe = false } = {}) {
  const writes = [], logs = [], urls = [];
  const forbidden = () => { writes.push('forbidden'); throw Error('Publisher mutation or network forbidden'); };
  const window = { innerWidth: 1440, innerHeight: 900, getComputedStyle: node => node.computed,
    googletag: gpt, adopsDebug: debug, fetch: forbidden, setTimeout: forbidden, setInterval: forbidden,
    addEventListener: forbidden, localStorage: new Proxy({}, { get: forbidden }) };
  window.top = iframe ? {} : window;
  const document = { querySelectorAll(selector) { assert.equal(selector, '[id]'); return nodes; },
    createElement(tag) { writes.push('create:' + tag); return { click() { writes.push('click'); }, remove() { writes.push('remove'); } }; },
    body: { appendChild() { writes.push('append'); } } };
  const context = vm.createContext({ window, document,
    location: { origin: 'https://publisher.invalid', pathname: '/article', href: 'https://publisher.invalid/article?private=excluded' },
    console: Object.fromEntries(['group', 'table', 'log', 'info', 'groupEnd'].map(key => [key, (...args) => logs.push([key, ...args])])),
    copy: value => writes.push({ copy: value }),
    navigator: {}, Blob,
    URL: { createObjectURL(blob) { urls.push(blob); return 'blob:fixture'; }, revokeObjectURL(value) { writes.push('revoke:' + value); } },
    fetch: forbidden, setTimeout: forbidden, setInterval: forbidden });
  return { window, context, document, writes, logs, urls,
    run: scope => vm.runInContext(slotHeightInspectCommand(scope), context),
    invoke: code => vm.runInContext(code, context) };
}

test('selected missing slot remains missing/null without GPT or any publisher mutations', () => {
  const f = fixture();
  const report = plain(f.run({ adUnit: 'Billboard' }));
  assert.equal(report.status, 'snapshot');
  assert.equal(report.gpt.status, 'unavailable');
  assert.equal(report.slots[0].id, 'Billboard');
  assert.equal(report.slots[0].present, false);
  assert.equal(report.slots[0].domMatchCount, 0);
  assert.deepEqual(report.slots[0].elements, []);
  assert.equal(report.slots[0].renderedCreative.size, null);
  assert.equal(report.slots[0].renderedCreative.source, null);
  assert.deepEqual(f.writes, []);
  assert.doesNotMatch(JSON.stringify(report), /private=excluded/);
});

test('container detection reads cached runtime evidence once and preserves physical/logical identity', () => {
  const f = fixture({ nodes: [element('physical-rail', { width: 1 })] });
  let reads = 0;
  f.window.__AD_CONTAINER_READINESS = { inspect() {
    reads++;
    return { version:'3.37.4', enabled:true, candidates:[
      {code:'Rail',domId:'physical-rail',index:1,state:'Zero width recovered',reason:'intrinsic-collapse',ownedMinWidth:true,width:1,current:true},
      {code:'Other',domId:'unrelated',index:1,state:'Hidden parent',reason:'display-none',width:0,current:false},
    ] };
  } };
  const report = plain(f.run({ adUnit:'physical-rail' }));
  assert.equal(reads,1);
  assert.equal(report.containerReadiness.evidence,'cached-runtime-detection');
  assert.deepEqual(report.slots[0].containerDetection,[{code:'Rail',domId:'physical-rail',index:1,state:'Zero width recovered',reason:'intrinsic-collapse',ownedMinWidth:true,width:1,current:true}]);
  assert.equal(report.slots[0].elements[0].rect.width,1);
  assert.ok(report.slots[0].notes.some(note=>note.includes('cached runtime evidence')));
  const row=f.logs.find(([kind])=>kind==='table')[1][0];
  assert.equal(row.containerState,'Zero width recovered');
  assert.deepEqual(f.writes,[]);
});

test('unavailable runtime detection cannot block the independent DOM snapshot', () => {
  const f=fixture({nodes:[element('P1')]});
  f.window.__AD_CONTAINER_READINESS={inspect(){throw Error('Runtime unavailable');}};
  const report=plain(f.run({adUnit:'P1'}));
  assert.equal(report.containerReadiness,null);
  assert.deepEqual(report.slots[0].containerDetection,[]);
  assert.equal(report.slots[0].present,true);
  assert.deepEqual(f.writes,[]);
});

test('inline 250px reservation, real border box, parent spacing and iframe bounds remain separate', () => {
  const parent = element('outer', { min: '400px', height: 422, padding: '10px', border: '1px', boxSizing: 'border-box' });
  const frame = element('creative-frame', { min: '0px', width: 600, height: 400, tag: 'IFRAME' });
  const billboard = element('Billboard', { min: '250px', inline: '250px', priority: 'important', height: 400, parent, frames: [frame] });
  const f = fixture({ nodes: [billboard] });
  const report = plain(f.run({ adUnit: 'Billboard' }));
  const value = report.slots[0].elements[0];
  assert.deepEqual(value.computed.minHeight, { raw: '250px', px: 250 });
  assert.deepEqual(value.inline.minHeight, { raw: '250px', px: 250, priority: 'important' });
  assert.equal(value.rect.height, 400);
  assert.equal(value.ancestors[0].computed.minHeight.px, 400);
  assert.equal(value.ancestors[0].computed.padding.top, '10px');
  assert.equal(value.ancestors[0].computed.border.top, '1px');
  assert.equal(value.iframes[0].rect.height, 400);
  assert.equal(value.iframes[0].evidence, 'iframe-element-bounds-only');
  assert.equal(report.slots[0].renderedCreative.size, null, 'iframe bounds must not invent a creative size');
  assert.ok(report.notes.some(note => note.includes('not a maximum')));
  assert.deepEqual(f.writes, []);
});

test('duplicate IDs retain every measured instance and distinguish hidden ancestor from a missing slot', () => {
  const hiddenParent = element('mobile-wrapper', { display: 'none', height: 0, hasLayout: false });
  const desktop = element('Billboard', { min: '400px', height: 400 });
  const mobile = element('Billboard', { min: '100px', height: 0, width: 0, hasLayout: false, parent: hiddenParent });
  const f = fixture({ nodes: [desktop, mobile] });
  const slot = plain(f.run({ adUnit: 'Billboard' })).slots[0];
  assert.equal(slot.domMatchCount, 2);
  assert.equal(slot.duplicateId, true);
  assert.deepEqual(slot.elements.map(value => value.instance), [1, 2]);
  assert.equal(slot.elements[0].layout.hiddenByAncestor, false);
  assert.equal(slot.elements[1].layout.hiddenByAncestor, true);
  assert.equal(slot.elements[1].layout.hasClientRects, false);
  assert.equal(slot.elements[1].rect.height, 0);
  assert.ok(slot.notes.some(note => note.includes('cannot identify which duplicate')));
});

test('non-pixel computed and inline expressions retain raw CSS without fake pixel conversion', () => {
  for (const raw of ['50%', 'auto', 'calc(100% - 20px)', 'min(400px, 50vh)']) {
    const f = fixture({ nodes: [element('P1', { min: raw, inline: raw })] });
    const value = plain(f.run({ adUnit: 'P1' })).slots[0].elements[0];
    assert.deepEqual(value.computed.minHeight, { raw, px: null });
    assert.deepEqual(value.inline.minHeight, { raw, px: null, priority: null });
  }
});

test('overridden hidden attribute and ancestor visibility do not falsely prove lack of layout', () => {
  const parent = element('outer', { hidden: true, display: 'block', visibility: 'hidden' });
  const f = fixture({ nodes: [element('P1', { parent, visibility: 'visible' })] });
  const value = plain(f.run({ adUnit: 'P1' })).slots[0].elements[0];
  assert.equal(value.ancestors[0].layout.hiddenAttribute, true);
  assert.equal(value.ancestors[0].computed.visibility, 'hidden');
  assert.equal(value.computed.visibility, 'visible');
  assert.equal(value.layout.hiddenByAncestor, false);
  assert.equal(value.layout.hasClientRects, true);
});

test('configured viewport sizes and saved rendered size/timestamp are labelled independent evidence', () => {
  const calls = [];
  const gpt = { pubadsReady: true, pubads: () => ({ getSlots: () => [{
    getSlotElementId: () => 'Billboard', getAdUnitPath: () => '/123/site/Billboard',
    getSizes: (width, height) => { calls.push([width, height]); return [{ getWidth: () => 970, getHeight: () => 400 }, 'fluid']; }
  }] }) };
  const f = fixture({ nodes: [element('Billboard')], gpt,
    debug: { slot: id => ({ renderHistory: [{ size: [600, 400], time: '2026-11-30T09:56:38.639Z', isEmpty: false, isBackfill: true }] }) } });
  const slot = plain(f.run({})).slots[0];
  assert.deepEqual(calls, [[1440, 900]]);
  assert.deepEqual(slot.gpt[0].configuredSizesCurrentViewport, [[970, 400], 'fluid']);
  assert.deepEqual(slot.renderedCreative, { source: 'adopsDebug.slot().renderHistory',
    recordedAt: '2026-11-30T09:56:38.639Z', size: [600, 400], isEmpty: false, isBackfill: true });
  assert.deepEqual(f.writes, []);
});

test('state-only rendered evidence works; an empty render never reuses an older size', () => {
  const f = fixture({ nodes: [element('P1')], debug: { slot: () => ({ state: {
    lastRenderAt: 1796032598638, lastRenderSize: [600, 400], lastRenderEmpty: false
  } }) } });
  let value = plain(f.run({ adUnit: 'P1' })).slots[0].renderedCreative;
  assert.deepEqual(value.size, [600, 400]);
  assert.equal(value.recordedAt, '2026-11-30T09:56:38.638Z');
  assert.equal(value.source, 'adopsDebug.slot().state');
  f.window.adopsDebug.slot = () => ({ renderHistory: [{ time: '2026-11-30T10:00:00Z', size: null, isEmpty: true }],
    state: { lastRenderAt: 1796032598638, lastRenderSize: [600, 400] } });
  value = plain(f.window.__PP_DEBUG_SLOT_HEIGHT.snapshot()).slots[0].renderedCreative;
  assert.equal(value.size, null);
  assert.equal(value.isEmpty, true);
});

test('all scope discovers configured, GPT and actual wrapper IDs, preserving missing configured slots', () => {
  const f = fixture({ nodes: [element('P1'), element('other-wrapper')], gpt: { apiReady: true, pubads: () => ({ getSlots: () => [{
    getSlotElementId: () => 'gpt-only', getAdUnitPath: () => '/123/gpt-only', getSizes: () => [[300, 250]]
  }] }) } });
  const report = plain(f.run({ adUnitCodes: ['P1', 'saved-missing', 'P1'] }));
  assert.deepEqual(report.slots.map(slot => slot.id), ['P1', 'saved-missing', 'gpt-only', 'other-wrapper']);
  assert.equal(report.slots[1].present, false);
});

test('pending GPT never queues callbacks or delays DOM measurement; accessor failure is isolated', () => {
  const f = fixture({ nodes: [element('Billboard')], gpt: { pubadsReady: false,
    cmd: { push() { throw Error('Do not queue work'); } }, pubads() { throw Error('Pending GPT must not be called'); } },
    debug: { slot() { throw Error('Unavailable saved state'); } } });
  const report = plain(f.run({ adUnit: 'Billboard' }));
  assert.equal(report.gpt.status, 'not-ready');
  assert.equal(report.slots[0].elements[0].computed.minHeight.px, 250);
  assert.equal(report.slots[0].renderedCreative.source, null);
  assert.deepEqual(f.writes, []);
});

test('exact unusual IDs and serialized strings cannot inject selectors or standalone source', () => {
  const id = 'Billboard\"] #other <script>\n\\';
  const f = fixture({ nodes: [element(id), element('Billboard')] });
  const report = plain(f.run({ adUnit: id, siteName: '</script>\\\n' }));
  assert.equal(report.slots.length, 1);
  assert.equal(report.slots[0].id, id);
  assert.equal(report.slots[0].domMatchCount, 1);
  assert.equal(report.scope.siteName, '</script>\\\n');
  assert.doesNotMatch(slotHeightInspectCommand({ adUnit: id }), /<script>/);
});

test('wrong Console frame refuses to inspect a creative iframe or access its parent document', () => {
  const f = fixture({ nodes: [element('Billboard')], iframe: true });
  f.document.querySelectorAll = () => { throw Error('Wrong context should not inspect DOM'); };
  const report = plain(f.run({ adUnit: 'Billboard' }));
  assert.equal(report.status, 'wrong-console-context');
  assert.deepEqual(report.slots, []);
  assert.ok(report.warnings[0].includes('Choose top'));
  assert.deepEqual(f.writes, []);
});

test('bounded truncation reports omitted duplicates and unknown deep ancestor visibility', () => {
  let parent = null;
  for (let i = 0; i < 6; i++) parent = element('parent-' + i, { parent });
  const nodes = Array.from({ length: 22 }, () => element('Billboard', { parent }));
  const f = fixture({ nodes });
  const report = plain(f.run({ adUnit: 'Billboard' }));
  assert.equal(report.slots[0].domMatchCount, 22);
  assert.equal(report.slots[0].elements.length, 20);
  assert.equal(report.truncated.elements, 2);
  assert.equal(report.slots[0].elements[0].layout.ancestorInspectionComplete, false);
  assert.equal(report.slots[0].elements[0].layout.hiddenByAncestor, null);
  assert.ok(report.warnings.some(warning => warning.includes('snapshot limits')));
});

test('copy/download export only on explicit calls; rerunning snapshots reflects current viewport', async () => {
  const f = fixture({ nodes: [element('Billboard')] });
  f.run({ adUnit: 'Billboard' });
  assert.deepEqual(f.writes, []);
  f.window.innerWidth = 390;
  assert.equal(f.window.__PP_DEBUG_SLOT_HEIGHT.snapshot().page.viewport.width, 390);
  f.window.__PP_DEBUG_SLOT_HEIGHT.copy();
  assert.equal(JSON.parse(f.writes[0].copy).page.viewport.width, 390);
  f.window.__PP_DEBUG_SLOT_HEIGHT.download();
  assert.deepEqual(f.writes.slice(1), ['create:a', 'append', 'click', 'remove', 'revoke:blob:fixture']);
  assert.equal(f.urls.length, 1);
  assert.equal(JSON.parse(await f.urls[0].text()).slots[0].id, 'Billboard');
});

test('blocked clipboard helpers return a manual fallback without an unhandled rejection', async () => {
  const f = fixture({ nodes: [element('P1')] });
  f.run({ adUnit: 'P1' });
  f.context.copy = () => { throw Error('DevTools helper denied'); };
  assert.equal(f.window.__PP_DEBUG_SLOT_HEIGHT.copy().slots[0].id, 'P1');
  delete f.context.copy;
  f.context.navigator = { clipboard: { writeText: () => Promise.reject(Error('Clipboard blocked')) } };
  assert.equal((await f.window.__PP_DEBUG_SLOT_HEIGHT.copy()).slots[0].id, 'P1');
  assert.ok(f.logs.filter(log => log[0] === 'info' && log[1].includes('Clipboard unavailable')).length >= 2);
});
