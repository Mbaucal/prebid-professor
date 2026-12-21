import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {createPlacement341, patchNativeAdapters341} from '../../worker/runtime-341/native-adapters.mjs';
import {createTesseraPlacementSignals} from '../../worker/runtime-329/browser-placement-signals.mjs';

const unit = code => ({code, mediaTypes: {banner: {sizes: [[300, 250]]}}, bids: [{bidder: 'openx', params: {unit: 'exact-ssp-id'}}]});
function fixture({config, positions = [], plans, factory = createPlacement341} = {}) {
  const bindings = Object.create(null), nodes = new Map(), native = new Map(), rows = Object.create(null);
  const win = {innerWidth: 1440, document: {getElementById: id => nodes.get(id) || null}, pbjs: {getConfig: () => config}};
  const identity = {forNative: code => native.get(code) || null,
    current: row => !!(row && !row.retired && rows[row.logicalId] === row && native.get(row.nativeId) === row)};
  function add(logical, domId, nativeId, path) {
    const outer = {id: domId, isConnected: true}, host = {id: nativeId, isConnected: true, parentNode: outer};
    const slot = {getSlotElementId: () => nativeId, getAdUnitPath: () => path};
    const row = {logicalId: logical, nativeId, slot, host, outer, retired: false};
    bindings[logical] = {domId, gamPath: path}; nodes.set(nativeId, host); nodes.set(domId, outer); native.set(nativeId, row); rows[logical] = row;
    return row;
  }
  add('LA', 'DB', 'native-1', '/567,890/custom/article');
  add('LB', 'DC', 'native-2', '/567,890/custom/article');
  const settings = {positions, placements: plans || ['LA', 'LB'].map(code => ({code, physicalId: code, path: '/111/old/' + code, suffix: false}))};
  const api = factory(win, settings, {}, identity, bindings);
  return {api, win, bindings, nodes, native, rows, identity, settings, add};
}

test('logical policy decorates actual native units with original custom GAM paths and stable logical suffixes', () => {
  const h = fixture({positions: [{code: 'LA', pos: 1, devices: {mobile: 3}}]});
  const before = unit('native-1'), after = h.api.decorate(before), stamp = h.api.ownedContext('native-1');
  assert.equal(after.code, 'native-1'); assert.equal(after.mediaTypes.banner.pos, 1);
  assert.equal(after.ortb2Imp.ext.gpid, '/567,890/custom/article#LA');
  assert.deepEqual(after.ortb2Imp.ext.data.adserver, {name: 'gam', adslot: '/567,890/custom/article'});
  assert.equal(stamp.slot, h.rows.LA.slot); assert.equal(stamp.id, 'native-1'); assert.equal(stamp.path, h.bindings.LA.gamPath);
  assert.equal(h.rows.LA.slot.getSlotElementId(), 'native-1'); assert.equal(h.rows.LA.outer.id, 'DB');
  assert.equal(after.bids, before.bids); assert.equal(before.ortb2Imp, undefined);
  h.win.innerWidth = 390; assert.equal(h.api.decorate(unit('native-1')).mediaTypes.banner.pos, 3);
  assert.equal(h.api.decorate(unit('native-2')).ortb2Imp.ext.gpid, '/567,890/custom/article#LB');
  assert.equal(h.api.decorate(unit('LA')).ortb2Imp, undefined, 'logical input is not a native unit');
});

test('native host generations never become a GPID suffix and retired callbacks receive no decoration', () => {
  const h = fixture({positions: [{code: 'LA', pos: 1, devices: {}, gpid: 'manual-gpid'}]});
  const old = h.rows.LA; old.retired = true;
  const stale = unit(old.nativeId); assert.equal(h.api.decorate(stale), stale); assert.equal(h.api.ownedContext(old.nativeId), null);
  const next = h.add('LA', 'DB', 'native-999', '/567,890/custom/article');
  assert.equal(h.api.decorate(unit(next.nativeId)).ortb2Imp.ext.gpid, 'manual-gpid');
  const automatic = fixture(); const first = automatic.api.decorate(unit('native-1')).ortb2Imp.ext.gpid;
  automatic.rows.LA.retired = true; automatic.add('LA', 'DB', 'native-1000', '/567,890/custom/article');
  assert.equal(automatic.api.decorate(unit('native-1000')).ortb2Imp.ext.gpid, first);
});

for (const [name, change] of [
  ['different actual slot', h => { h.rows.LA.slot = {getSlotElementId: () => 'native-1', getAdUnitPath: () => h.bindings.LA.gamPath}; }],
  ['wrong native getter', h => { h.rows.LA.slot.getSlotElementId = () => 'LA'; }],
  ['wrong actual GAM path', h => { h.rows.LA.slot.getAdUnitPath = () => '/111/wrong'; }],
  ['substituted native host', h => { h.nodes.set('native-1', {id: 'native-1'}); }],
  ['detached native host', h => { h.rows.LA.host.isConnected = false; }],
  ['different outer DOM', h => { h.rows.LA.outer.id = 'DC'; }],
  ['reparented host', h => { h.rows.LA.host.parentNode = h.rows.LB.outer; }],
]) test('placement refuses ' + name + ' without rewriting native identity', () => {
  const h = fixture({positions: [{code: 'LA', pos: 1, devices: {}, gpid: 'manual'}]});
  const supplied = h.rows.LA.slot;
  change(h); const before = unit('native-1');
  assert.equal(h.api.decorate(before, supplied), before); assert.equal(h.api.ownedContext('native-1', supplied), null);
});

test('MCM normalization and duplicate-path accounting use saved paths and stable logical codes', () => {
  const h = fixture({config: {mcmEnabled: true}});
  h.bindings.LB.gamPath = '/567,777/custom/article';
  h.rows.LB.slot.getAdUnitPath = () => h.bindings.LB.gamPath;
  const api = createPlacement341(h.win, h.settings, {}, h.identity, h.bindings);
  assert.equal(api.decorate(unit('native-1')).ortb2Imp.ext.gpid, '/567/custom/article#LA');
  assert.equal(api.decorate(unit('native-2')).ortb2Imp.ext.gpid, '/567/custom/article#LB');
  assert.equal(api.ownedContext('native-2').path, '/567,777/custom/article');
});

test('publisher FPD and manual GPID win without changing bidders or calling custom native callbacks', () => {
  let calls = 0; const custom = value => { calls++; return 'native-result:' + value.code; };
  const h = fixture({config: {customPreAuction: custom}}), before = unit('native-1'), after = h.api.decorate(before);
  assert.equal(after.ortb2Imp.ext.gpid, undefined); assert.equal(h.api.ownedContext('native-1').custom, custom); assert.equal(calls, 0);
  assert.equal(custom(after), 'native-result:native-1'); assert.equal(calls, 1, 'adapter leaves invocation to the native callback boundary');
  const configured = fixture({positions: [{code: 'LA', pos: 6, devices: {}, gpid: 'manual'}]});
  const publisher = unit('native-1'); publisher.mediaTypes.banner.pos = 3;
  publisher.ortb2Imp = {banner: {pos: 1}, ext: {gpid: 'publisher', data: {adserver: {name: 'custom', adslot: 'saved'}, marker: {kept: true}}}};
  assert.equal(configured.api.decorate(publisher), publisher);
  assert.equal(configured.api.decorate(unit('native-1')).ortb2Imp.ext.gpid, 'manual');
});

test('disabled and no-default native policies keep their original meaning', () => {
  const off = fixture({config: {enabled: false}, positions: [{code: 'LA', pos: 5, devices: {}}]}), decorated = off.api.decorate(unit('native-1'));
  assert.equal(decorated.mediaTypes.banner.pos, 5); assert.equal(decorated.ortb2Imp, undefined);
  const automaticOff = fixture({config: {useDefaultPreAuction: false}});
  const after = automaticOff.api.decorate(unit('native-1'));
  assert.equal(after.ortb2Imp.ext.gpid, undefined); assert.equal(after.ortb2Imp.ext.data.adserver.adslot, '/567,890/custom/article');
  assert.equal(automaticOff.api.ownedContext('native-1').mode, 'no-default');
});

test('library reentry that retires the row invalidates all explicit and automatic metadata', () => {
  const h = fixture({positions: [{code: 'LA', pos: 1, devices: {}, gpid: 'manual'}]});
  h.win.pbjs.getConfig = () => { h.rows.LA.retired = true; return {}; };
  const before = unit('native-1'); assert.equal(h.api.decorate(before), before); assert.equal(h.api.ownedContext('native-1'), null);
});

test('publisher accessors are never called and diagnostic records contain only logical metadata', () => {
  const h = fixture({positions: [{code: 'LA', pos: 1, devices: {}}]}), before = unit('native-1'); let reads = 0;
  before.ortb2Imp = {ext: {}}; Object.defineProperty(before.ortb2Imp.ext, 'gpid', {enumerable: true, get() { reads++; return 'private'; }});
  assert.equal(h.api.decorate(before), before); assert.equal(reads, 0);
  h.api.decorate(unit('native-1')); const snap = h.api.snapshot();
  assert.equal(snap.positions[0].code, 'LA'); assert(!JSON.stringify(snap).includes('native-1'));
  assert.deepEqual(Object.keys(snap.positions[0]).sort(), ['adslot', 'code', 'gpid', 'mode', 'pos', 'status']);
  assert(!JSON.stringify(snap).includes('userId'));
  snap.positions[0].gpid = 'changed'; assert.equal(h.api.snapshot().positions[0].gpid, '/567,890/custom/article#LA');
});

test('static TakeOver uses its captured actual N slot and saved L policy without a logical-ID fallback', () => {
  const h = fixture(), code = 'Overlay', path = '/123,456/custom/TakeOver';
  const row = h.add(code,'tessera-takeover-overlay','adsx-takeover-slot',path);
  h.bindings[code] = {domId: 'authored-overlay', gamPath: path};
  row.static = true;
  row.host.parentNode = {parentNode:{parentNode:row.outer}};
  const slot = row.slot;
  const settings = {positions: [{code, pos: 7, devices: {}}], placements: [{code, physicalId: 'adsx-takeover-slot', path, suffix: false}]};
  const options = {staticCodes:[code],slot:value => value === code ? slot : null};
  const api = createPlacement341(h.win, settings, options, h.identity, h.bindings);
  const before = unit(row.nativeId), after=api.decorate(before);
  assert.equal(after.code,row.nativeId);assert.equal(after.mediaTypes.banner.pos,7);assert.equal(after.ortb2Imp.ext.gpid,path);assert.equal(after.bids,before.bids);
  assert.equal(api.ownedContext(row.nativeId).slot, slot);assert.equal(api.ownedContext(row.nativeId).id,row.nativeId);
  assert.equal(api.logicalCode(row.nativeId),code);assert.equal(slot.getSlotElementId(),row.nativeId);
  for (const unknown of ['Overlay', 'foreign-N', 'LA', 'native-1']) {
    const before = unit(unknown); assert.equal(api.decorate(before), before); assert.equal(api.ownedContext(unknown), null);
  }
  const noExplicit = createPlacement341(h.win, settings, {slot:options.slot}, h.identity, h.bindings);
  assert.equal(noExplicit.ownedContext(row.nativeId), null); assert.equal(noExplicit.decorate(unit(row.nativeId)).ortb2Imp, undefined);
  row.retired=true;assert.equal(api.logicalCode(row.nativeId),null);assert.equal(api.ownedContext(row.nativeId),null);assert.equal(api.decorate(before),before);
});

for (const [name,change] of [
  ['missing static marker',h=>{h.rows.Overlay.static=false;}],
  ['different captured pointer',h=>{h.options.slot=()=>h.rows.LA.slot;}],
  ['outside captured overlay',h=>{h.rows.Overlay.host.parentNode=h.rows.LA.outer;}],
  ['wrong actual native getter',h=>{h.rows.Overlay.slot.getSlotElementId=()=> 'Overlay';}],
  ['wrong native GAM path',h=>{h.rows.Overlay.slot.getAdUnitPath=()=> '/123/incorrect';}],
  ['host substitution',h=>{h.nodes.set('adsx-takeover-slot',{id:'adsx-takeover-slot'});}],
  ['retirement during native getter',h=>{h.rows.Overlay.slot.getAdUnitPath=()=>{h.rows.Overlay.retired=true;return h.bindings.Overlay.gamPath;};}],
]) test('static TakeOver rejects '+name,()=>{
  const h=fixture(), row=h.add('Overlay','runtime-overlay','adsx-takeover-slot','/123/custom/takeover');row.static=true;
  const settings={positions:[{code:'Overlay',pos:7,devices:{}}],placements:[{code:'Overlay',physicalId:row.nativeId,path:h.bindings.Overlay.gamPath,suffix:false}]};
  h.options={staticCodes:['Overlay'],slot:()=>row.slot};
  const api=createPlacement341(h.win,settings,h.options,h.identity,h.bindings),before=unit(row.nativeId);
  change(h);assert.equal(api.logicalCode(row.nativeId),null);assert.equal(api.ownedContext(row.nativeId),null);assert.equal(api.decorate(before),before);
});

test('serialized factory is self-contained ES2015 and accepts prototype-shaped logical codes', () => {
  parse('(' + createPlacement341.toString() + ')', {ecmaVersion: 2015});
  const factory = vm.runInNewContext('(' + createPlacement341.toString() + ')', {Object, Array, Number, Set});
  const h = fixture({factory}), row = h.add('__proto__', 'authored-proto', 'native-proto', '/123/prototype');
  const settings = {positions: [{code: '__proto__', pos: 3, devices: {}}], placements: [{code: '__proto__', physicalId: 'old-proto', path: '/old/proto', suffix: false}]};
  const api = factory(h.win, settings, {}, h.identity, h.bindings), after = api.decorate(unit(row.nativeId));
  assert.equal(after.code, 'native-proto'); assert.equal(after.mediaTypes.banner.pos, 3); assert.equal(after.ortb2Imp.ext.gpid, '/123/prototype');
});

test('compiler hook modifies only the owned call and inserts one factory while preserving static source and publisher strings', () => {
  const originalFactory = createTesseraPlacementSignals.toString().replace('createTesseraPlacementSignals', 'createAdPlacementSignals');
  const source = 'function runtime(){\n' + originalFactory + '\nvar AD_PUBLISHER_BINDINGS={},_adOperationIdentity341={};\n' +
    'var publisherString="createAdPlacementSignals <unaltered>";\nvar _adPlacement=createAdPlacementSignals(window,{positions:[],placements:[]},{slot:function(code){return code;}});\n}';
  const input = {core: {generatorProfileId: 'ad-runtime-3.41.0'}, placementSignals: {positions: [], placements: []}, overlay: {code: 'Overlay'}};
  const result = patchNativeAdapters341(source, input);
  parse(result, {ecmaVersion: 2015}); assert(result.includes(originalFactory)); assert(result.includes('publisherString="createAdPlacementSignals <unaltered>"'));
  assert(result.includes('staticCodes:["Overlay"]')); assert(result.includes(',_adOperationIdentity341,AD_PUBLISHER_BINDINGS)'));
  assert.equal(result.split('function createPlacement341(').length, 2);
  assert.throws(() => patchNativeAdapters341(result, input), /already installed/);
  assert.throws(() => patchNativeAdapters341(source + source, input), /one original/);
  assert.throws(() => patchNativeAdapters341(source, {...input, core: {generatorProfileId: 'ad-runtime-3.40.1'}}), /explicit 3.41.0/);
});

test('logical policy resolution never accepts retired hosts, altered saved paths or getter reentry', () => {
  const h = fixture();
  assert.equal(h.api.logicalCode('native-1'), 'LA');
  assert.equal(h.api.logicalCode('LA'), null);
  assert.equal(h.api.logicalCode('DB'), null);
  h.rows.LA.slot.getAdUnitPath = () => { h.rows.LA.retired = true; return h.bindings.LA.gamPath; };
  assert.equal(h.api.logicalCode('native-1'), null, 'retirement during the last getter is observed');
  const changed = fixture();
  changed.bindings.LA.gamPath = '/changed/path';
  changed.rows.LA.slot.getAdUnitPath = () => '/changed/path';
  assert.equal(changed.api.logicalCode('native-1'), null, 'a new path cannot replace captured source authority');
  const throwing=fixture();throwing.rows.LA.slot.getAdUnitPath=()=>{throw Error('publisher getter failed');};
  assert.equal(throwing.api.logicalCode('native-1'),null);assert.equal(throwing.api.logicalCode('native-2'),'LB');
});

let compiledPolicies;
async function nativePolicyProgram() {
  if (compiledPolicies) return compiledPolicies;
  const [{positionFixture}, {previewInput}, {compileRuntime333}, {descriptor}] = await Promise.all([
    import('../support/position-runtime-fixture.mjs'), import('../../worker/runtime-333/snapshot.mjs'),
    import('../../worker/runtime-333/compiler.mjs'), import('../../.generated/runtime-333-manifest.mjs'),
  ]);
  const snapshot = positionFixture(true), config = JSON.parse(snapshot.config.config_json);
  config.prebidBidCache = {enabled:true,maxBidAgeSeconds:60};
  config.runtimeControls.floors = {enabled:true, currency:'USD', hardFloor:0.2, bidderFloors:{}, rules:{}};
  config.runtimeControls.dynamicFloors = {enabled:true, endpoint:'https://models.example.invalid/model.json'};
  config.runtimeControls.bidViewability = {enabled:true, firePixels:false};
  config.runtimeControls.bidderRules = {schemaVersion:1, enabled:true, rules:[{id:'country',name:'Country',enabled:true,
    bidder:'pubmatic',positions:['Billboard'],countries:{mode:'include',values:['DE'],unknown:'skip'},devices:['desktop','tablet','mobile']}]};
  config.runtimeControls.deals = {schemaVersion:1, entries:[{id:'deal-1',name:'Scoped deal',bidder:'pubmatic',dealId:'12345',positions:['Billboard'],
    startsAt:'2026-12-01T00:00:00.000Z',endsAt:'2027-01-01T00:00:00.000Z',enabled:true,mode:'price'}]};
  snapshot.config.config_json = JSON.stringify(config);
  const input = previewInput(snapshot, descriptor, '20261221_210000'), source = compileRuntime333(input).adsJs;
  const overlayPath='/888,999/saved/custom/TakeOver';
  const adapterInput={...input, core:{...input.core,generatorProfileId:'ad-runtime-3.41.0'},
    publisherBindings:{[input.overlay.code]:{domId:'authored-overlay',gamPath:overlayPath}}};
  const next = patchNativeAdapters341(source, adapterInput);
  const parsed = parse(next, {ecmaVersion:2015}), functions = new Map(), calls = new Map();
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration') {
      const rows = functions.get(node.id.name) || []; rows.push(next.slice(node.start,node.end)); functions.set(node.id.name,rows);
    }
    if(node.type==='CallExpression'&&node.callee.type==='Identifier'){
      const rows=calls.get(node.callee.name)||[];rows.push(node);calls.set(node.callee.name,rows);
    }
    for (const child of Object.values(node)) if (Array.isArray(child)) child.forEach(visit); else if (child && typeof child === 'object') visit(child);
  }
  visit(parsed);
  const text = name => { const rows=functions.get(name)||[];assert.equal(rows.length,1,name);return rows[0]; };
  const factory = name => vm.runInThisContext('('+text(name)+')');
  const optionsText=(name,index)=>{const rows=calls.get(name)||[];assert.equal(rows.length,1,name);const node=rows[0].arguments[index];return next.slice(node.start,node.end);};
  const callsText=name=>(calls.get(name)||[]).map(node=>next.slice(node.start,node.end));
  return compiledPolicies = {source,next,input,text,factory,optionsText,callsText,adapterInput,overlayPath};
}

test('actual 333 policy factories compile with scoped logical hooks and native ownership keys intact', async () => {
  const program = await nativePolicyProgram();
  assert(program.next.includes('logicalCode:function(code){return _adPlacement.logicalCode(code);}'));
  const h=fixture();
  for(const [name,index]of [['createBidderRules',2],['createDynamicFloorsController',1]]){
    const actualOptions=vm.runInThisContext('(function(_adPlacement,_adContext){return ('+program.optionsText(name,index)+');})')(h.api,{request(){}});
    assert.equal(actualOptions.logicalCode('native-1'),'LA', 'actual emitted '+name+' closure reaches its owned placement variable');
    assert.equal(actualOptions.logicalCode('LA'),null);
  }
  assert(program.next.includes('_adViewability.defined(slot,slot.getSlotElementId())'));
  const rules = program.text('createBidderRules');
  assert(rules.includes('controlled[unit.code]'));
  assert(rules.includes('allowed[unit.code]'));
  assert(rules.includes('bids[code].bids.filter'));
  assert(!/unit\.code\s*=(?!=)/.test(rules));
  assert.equal(program.text('takeOverMainAdUnitPath'), 'function takeOverMainAdUnitPath(){return "'+program.overlayPath+'";}');
  assert(program.next.includes('"path":"'+program.overlayPath+'"'), 'captured placement path and actual static GAM definition share publisher binding authority');
  assert.equal(program.text('createAdBidCache'), (() => {
    const ast=parse(program.source,{ecmaVersion:2015});let result;
    const walk=node=>{if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id.name==='createAdBidCache')result=program.source.slice(node.start,node.end);for(const child of Object.values(node))if(Array.isArray(child))child.forEach(walk);else if(child&&typeof child==='object')walk(child);};
    walk(ast);return result;
  })(), 'native cache identity and native bid objects are outside this adapter rewrite');
});

test('native bidder rules use L while public simulation, native code maps and healthy peers keep their namespaces', async () => {
  const program=await nativePolicyProgram(), h=fixture(), requests=[];
  const {evaluateBidderRule}=await import('../../shared/bidder-rules/settings.mjs');
  h.win.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'known',source:'cloudflare',country:'RS'})};
  const rule=(id,positions,countries)=>({id,name:id,enabled:true,bidder:'openx',positions,countries,devices:['desktop','tablet','mobile']});
  const settings={schemaVersion:1,enabled:true,rules:[
    rule('logical-LA',['LA'],{mode:'include',values:['DE'],unknown:'skip'}),
    rule('logical-collision',['native-1'],{mode:'all',values:[],unknown:'allow'}),
  ]};
  const rules=program.factory('createBidderRules')(h.win,settings,{evaluate:evaluateBidderRule,normalizeCountry:value=>value,
    logicalCode:h.api.logicalCode,cachePolicy:'tessera-3.24.0',request:(pb,input)=>pb.requestBids(input)});
  const pb={requestBids:value=>requests.push(value)}, a=unit('native-1'), b=unit('native-2'), original=structuredClone([a,b]);
  rules.request(pb,{auctionId:'a1',adUnits:[a,b],adUnitCodes:['native-1','native-2']});
  assert.equal(requests.length,1);assert.deepEqual(requests[0].adUnitCodes,['native-2']);assert.equal(requests[0].adUnits[0].code,'native-2');
  assert.equal(requests[0].adUnits[0].bids[0].params,b.bids[0].params);assert.deepEqual([a,b],original);
  assert.equal(rules.simulate({bidder:'openx',code:'LA'}).ruleId,'logical-LA');
  assert.equal(rules.simulate({bidder:'openx',code:'native-1'}).ruleId,'logical-collision', 'public logical input is not remapped a second time');
  h.rows.LB.retired=true;
  rules.request(pb,{auctionId:'a2',adUnits:[b],adUnitCodes:['native-2'],bidsBackHandler(){}});
  assert.equal(requests.length,1, 'retired native placement cannot use a no-rule fallback to reach native requestBids');
});

test('remote floor rows match L while every returned ad unit and SSP parameter retain N', async () => {
  const program=await nativePolicyProgram(), h=fixture(), time=Date.UTC(2026,11,21,10), timers=new Map();let nextTimer=0,current;
  class Clock extends Date {static now(){return time;}}
  Object.assign(h.win,{Date:Clock,performance:{now:()=>0},navigator:{userAgent:'Desktop'},URL,TextDecoder,AbortController,
    setTimeout(fn){const id=++nextTimer;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);},addEventListener(){},removeEventListener(){}});
  const model={schemaVersion:1,siteId:'test-site',modelVersion:'logical-prices',issuedAt:new Date(time-1000).toISOString(),expiresAt:new Date(time+3600000).toISOString(),currency:'USD',
    schema:{fields:['adUnitCode','mediaType','size'],delimiter:'|'},values:{'*|*|*':0.9,'LA|banner|300x250':3.1,'LB|banner|300x250':2.2}};
  h.win.fetch=async()=>new Response(JSON.stringify(model),{headers:{'content-type':'application/json'}});
  const controller=program.factory('createDynamicFloorsController')(h.win,{enabled:true,endpoint:'https://models.example.invalid/model.json',siteId:'test-site',allowedCodes:['LA','LB'],logicalCode:h.api.logicalCode},()=>({ready:true,epoch:1}));
  const manual={enabled:true,currency:'USD',floorMin:0.2,enforcement:{floorDeals:false},data:{currency:'USD',schema:{fields:['mediaType','size','deviceType','dayType','timeOfDay'],delimiter:'|'},values:{'*|*|*|*|*':0.6}}};
  const pb={version:'11.34.0',getConfig:()=>current};
  current=controller.configuration(pb,{floors:manual}).floors;
  const a=unit('native-1'), b=unit('native-2'), before=structuredClone([a,b]);
  controller.prepare([a,b],'load-model');await new Promise(resolve=>setImmediate(resolve));
  assert.equal(controller.snapshot().phase,'ready');
  const prepared=controller.prepare([a,b],'model-request');
  assert.equal(prepared[0].code,'native-1');assert.equal(prepared[1].code,'native-2');
  assert.equal(prepared[0].floors.values['banner|300x250'],3.1);assert.equal(prepared[1].floors.values['banner|300x250'],2.2);
  assert.equal(prepared[0].bids[0].params,a.bids[0].params);assert.deepEqual([a,b],before);
  h.rows.LA.retired=true;
  const next=controller.prepare([a,b],'one-retired');
  assert.equal(next[1].floors.values['banner|300x250'],2.2,'retired peer does not invalidate the healthy slot’s model');
  assert.equal(next[0].floors.modelVersion,'logical-prices');
  assert.equal(next[0].floors.values['*|*'],0.6,'unproved peer has only manual data before final operation filtering');
  assert(controller.snapshot().events.some(event=>event.code==='LB'&&event.reason==='model-selected'));
  assert(!controller.snapshot().events.some(event=>event.code==='native-1'||event.code==='native-2'));
});

test('per-position deals use a separate L argument without changing native unit or publisher parameters', async () => {
  const program=await nativePolicyProgram(), h=fixture(), apply=program.factory('applyDealParams');
  const settings={schemaVersion:1,entries:[{enabled:true,bidder:'pubmatic',dealId:'12345',positions:['LA'],startsAt:'2026-12-01T00:00:00.000Z',endsAt:'2027-01-01T00:00:00.000Z'}]};
  const a={code:'native-1',bids:[{bidder:'pubmatic',params:{publisherId:'exact',adSlot:'unchanged'}}]}, before=structuredClone(a);
  const result=apply(a,settings,Date.UTC(2026,11,21),h.api.logicalCode(a.code));
  assert.equal(result.code,'native-1');assert.deepEqual(result.bids[0].params,{publisherId:'exact',adSlot:'unchanged',deals:['12345']});assert.deepEqual(a,before);
  const b={...a,code:'native-2'};
  assert.equal(apply(b,settings,Date.UTC(2026,11,21),h.api.logicalCode(b.code)).bids[0],b.bids[0]);
  const logical={...a,code:'LA'}, expression=program.callsText('applyDealParams')[0];
  assert(expression.endsWith(',code)'),'the pre-native logical builder passes its known L');
  const invoke=vm.runInThisContext('(function(applyDealParams,unit,AD_DEALS,code,Date){return '+expression+';})');
  assert.deepEqual(invoke(apply,logical,settings,'LA',{now:()=>Date.UTC(2026,11,21)}).bids[0].params.deals,['12345']);
  const postPublisher=patchNativeAdapters341(program.source.replace('function adUnitFromCode(', 'function adLogicalUnit341('),program.adapterInput);
  assert(postPublisher.includes('applyDealParams(unit,AD_DEALS,Date.now(),code)'), 'post-publisher builder keeps the same logical namespace');
});
