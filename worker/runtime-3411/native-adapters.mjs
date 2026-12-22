import {parse} from 'acorn';

/** 3.41 native placement proof. L policy and N native identity remain distinct.
 * Serialized verbatim, with no imported browser closure. */
export function createPlacement3411(win, settings, options, identity, bindings) {
  var own = Object.prototype.hasOwnProperty, positions = Object.create(null), plans = Object.create(null), last = Object.create(null);
  var allowed = [0, 1, 3, 4, 5, 6, 7], attempts = 0, changed = 0, unavailable = 0;
  options = options || {};
  bindings = bindings || Object.create(null);
  var staticCodes = Array.isArray(options.staticCodes) ? options.staticCodes.slice() : [];
  function staticCode(code) { return typeof code === 'string' && staticCodes.indexOf(code) !== -1; }
  function rowFor(code) { return identity && typeof identity.forNative === 'function' ? identity.forNative(code) : null; }
  function contains(outer, host) {
    for (var node = host, depth = 0; node && depth < 32; node = node.parentNode, depth++) if (node === outer) return true;
    return false;
  }
  function current(row, code, slot) {
    var binding = row && own.call(bindings, row.logicalId) ? bindings[row.logicalId] : null;
    var plan = row && plans[row.logicalId];
    var fixed = !!(row && row.static === true && staticCode(row.logicalId) && plan && plan.physicalId === code);
    return !!(binding && plan && binding.gamPath === plan.path && row.nativeId === code && row.slot === slot && row.host && row.outer &&
      typeof identity.current === 'function' && identity.current(row) && row.host.id === code &&
      (fixed ? typeof options.slot === 'function' && options.slot(row.logicalId) === slot && contains(row.outer,row.host) :
        row.static !== true && !staticCode(row.logicalId) && row.host.parentNode === row.outer && row.outer.id === binding.domId) &&
      row.host.isConnected !== false && row.outer.isConnected !== false &&
      win.document.getElementById(code) === row.host && slot &&
      typeof slot.getSlotElementId === 'function' && slot.getSlotElementId() === code &&
      typeof slot.getAdUnitPath === 'function' && slot.getAdUnitPath() === plan.path && identity.current(row));
  }
  function logicalCode(code) {
    try {
      var row = rowFor(code);
      return row && current(row, code, row.slot) ? row.logicalId : null;
    } catch (_) { return null; }
  }
  function object(value) { return value && typeof value === 'object' && !Array.isArray(value); }
  function data(value, key) {
    if (value === undefined || value === null) return undefined;
    if (!object(value)) throw Error('Unproved placement object');
    var descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor) return undefined;
    if (!own.call(descriptor, 'value')) throw Error('Unproved placement accessor');
    return descriptor.value;
  }
  function copy(value) {
    if (!object(value)) throw Error('Unproved placement branch');
    var prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw Error('Unproved placement prototype');
    var result = Object.create(prototype), keys = Object.getOwnPropertyNames(value);
    if (typeof Object.getOwnPropertySymbols === 'function') keys = keys.concat(Object.getOwnPropertySymbols(value));
    keys.forEach(function(key) {
      var descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !own.call(descriptor, 'value')) throw Error('Unproved placement accessor');
      Object.defineProperty(result, key, {value:descriptor.value, enumerable:descriptor.enumerable, configurable:true, writable:true});
    });
    return result;
  }
  function branch(value) { return value === undefined ? {} : copy(value); }
  function validPosition(value) { return typeof value === 'number' && allowed.indexOf(value) >= 0; }
  function string(value, max) { return typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value); }
  function increment(value) { return Math.min(9007199254740991, value + 1); }
  try {
    (settings.positions || []).slice(0,1000).forEach(function(row) {
      var code = data(row,'code'), pos = data(row,'pos'), devices = data(row,'devices'), gpid = data(row,'gpid');
      if (!string(code,256) || !validPosition(pos)) return;
      var values = {};
      ['desktop','tablet','mobile'].forEach(function(device) {
        var value = data(devices,device);
        if (value !== undefined) { if (!validPosition(value)) throw Error('Invalid placement override'); values[device] = value; }
      });
      if (gpid !== undefined && !string(gpid,512)) return;
      positions[code] = {pos:pos,devices:values,gpid:gpid};
    });
    (settings.placements || []).slice(0,1000).forEach(function(row) {
      var code=data(row,'code'), id=data(row,'physicalId'), path=data(row,'path');
      if (!string(code,256) || !string(id,256) || !string(path,1024)) return;
      if (own.call(plans,code)) { plans[code] = null; return; }
      var binding = own.call(bindings, code) ? bindings[code] : null;
      if (binding && !string(binding.gamPath,1024)) return;
      plans[code] = {code:code,physicalId:id,path:binding ? binding.gamPath : path,suffix:data(row,'suffix') === true};
    });
  } catch (_) { positions = Object.create(null); plans = Object.create(null); }
  function position(code) {
    var saved = positions[code], value = saved ? saved.pos : 0, width;
    // Browser viewport APIs are trusted platform reads; publisher FPD is read
    // only through data descriptors above. No numeric object coercion occurs.
    try { width = win.innerWidth; } catch (_) { return null; }
    if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0) return saved && Object.keys(saved.devices).length ? null : value;
    var device = width < 768 ? 'mobile' : width < 1024 ? 'tablet' : 'desktop';
    return saved && own.call(saved.devices,device) ? saved.devices[device] : value;
  }
  function configuration() {
    var result={mode:'missing',custom:null,mcm:false};
    var pb = win.pbjs;
    if (!pb || typeof pb.getConfig !== 'function') return result;
    var config=pb.getConfig('gptPreAuction');
    if (config === undefined || config === null) return result;
    if (!object(config)) throw Error('Unproved GPT configuration');
    var enabled=data(config,'enabled'), custom=data(config,'customPreAuction'), mcm=data(config,'mcmEnabled'), useDefault=data(config,'useDefaultPreAuction');
    if (mcm !== undefined && typeof mcm !== 'boolean') throw Error('Unproved MCM setting');
    result.mcm=mcm === true;
    result.custom=typeof custom === 'function' ? custom : null;
    result.mode=enabled === false ? 'disabled' : result.custom ? 'custom' : useDefault === false ? 'no-default' : 'default';
    return result;
  }
  function normalizePath(path, config) { return config.mcm ? path.replace(/(^\/\d*),\d*\//,'$1/') : path; }
  function context(code, supplied) {
    var row = rowFor(code), logical = row && row.logicalId, plan = logical && plans[logical];
    if (!plan) return null;
    var slot = supplied === undefined ? row.slot : supplied;
    if (!current(row, code, slot)) return null;
    // Library/configuration and viewport reads may reenter publisher code.
    var config = configuration(), pos = position(logical), raw = slot.getAdUnitPath();
    if (pos === null || !current(row, code, slot) || raw !== plan.path) return null;
    var path = normalizePath(raw, config), duplicates = 0;
    Object.keys(plans).forEach(function(key) {
      if (plans[key] && normalizePath(plans[key].path, config) === path) duplicates++;
    });
    var saved = positions[logical];
    return {logicalId:logical,row:row,pos:pos,slot:slot,path:raw,physicalId:code,mode:config.mode,
      custom:config.custom,mcm:config.mcm,savedGpid:saved && saved.gpid !== undefined ? saved.gpid : null,
      autoGpid:path + (plan.suffix || duplicates > 1 ? '#' + logical : ''),adslot:path};
  }
  function ownedContext(code, supplied) {
    try {
      var value=context(code,supplied);
      return value ? {pos:value.pos,slot:value.slot,path:value.path,id:value.physicalId,
        mode:value.mode === 'missing' || value.mode === 'default' ? 'auto' : value.mode,
        custom:value.custom,gpid:value.savedGpid,mcm:value.mcm} : null;
    } catch (_) { return null; }
  }
  function observed(code, stamp, status, gpid, adslot) {
    // At most one bounded record per compiled placement. No native objects,
    // callbacks, transaction/user IDs or arbitrary request data are exposed.
    if (!plans[code]) return;
    last[code] = {code:code,pos:stamp ? stamp.pos : null,mode:stamp ? stamp.mode : 'unavailable',status:status,
      gpid:string(gpid,1281) ? gpid : null,adslot:string(adslot,1024) ? adslot : null};
  }
  function decorate(unit, supplied) {
    attempts=increment(attempts);
    var code;
    try {
      code=data(unit,'code');
      var row=rowFor(code), logical=row && row.logicalId;
      if (typeof code !== 'string' || !logical || !plans[logical]) return unit;
      // All callback-capable platform/library reads happen before cloning FPD.
      var stamp=context(code,supplied);
      if (!stamp) { unavailable=increment(unavailable); observed(logical,null,'unavailable',null,null); return unit; }
      var pos=stamp.pos;
      var media=data(unit,'mediaTypes'), banner=data(media,'banner'), imp=data(unit,'ortb2Imp'), impBanner=data(imp,'banner');
      var ext=data(imp,'ext'), nested=data(ext,'data'), server=data(nested,'adserver');
      var existingGpid=data(ext,'gpid'), existingPos=data(banner,'pos'), ortbPos=data(impBanner,'pos');
      var existingName=data(server,'name'), existingAdslot=data(server,'adslot');
      var addPos=object(banner) && pos !== null && pos !== 0 && existingPos === undefined && ortbPos === undefined;
      var manual=positions[logical] && positions[logical].gpid;
      var addGpid=existingGpid === undefined && (manual !== undefined || stamp && stamp.mode !== 'disabled' && stamp.mode !== 'custom' && stamp.mode !== 'no-default');
      var gpid=existingGpid !== undefined ? existingGpid : manual !== undefined ? manual : stamp ? stamp.autoGpid : undefined;
      var canMetadata=stamp && stamp.mode !== 'disabled';
      var addName=canMetadata && existingName === undefined, addAdslot=canMetadata && existingAdslot === undefined;
      if (!addPos && !addGpid && !addName && !addAdslot) {
        observed(logical,stamp,stamp ? stamp.mode === 'custom' ? 'custom-delegated' : stamp.mode === 'disabled' ? 'disabled' : 'preserved' : 'unavailable',existingGpid,existingAdslot);
        if (!stamp) unavailable=increment(unavailable);
        return unit;
      }
      var result=copy(unit);
      if (addPos) { result.mediaTypes=copy(media); result.mediaTypes.banner=copy(banner); result.mediaTypes.banner.pos=pos; }
      if (addGpid || addName || addAdslot) {
        result.ortb2Imp=branch(imp); result.ortb2Imp.ext=branch(ext);
        if (addGpid) result.ortb2Imp.ext.gpid=gpid;
        if (addName || addAdslot) {
          result.ortb2Imp.ext.data=branch(nested); result.ortb2Imp.ext.data.adserver=branch(server);
          if (addName) result.ortb2Imp.ext.data.adserver.name='gam';
          if (addAdslot) result.ortb2Imp.ext.data.adserver.adslot=stamp.adslot;
        }
      }
      if (!current(stamp.row,code,stamp.slot)) {
        unavailable=increment(unavailable); observed(logical,null,'unavailable',null,null); return unit;
      }
      changed=increment(changed);
      observed(logical,stamp,stamp ? stamp.mode === 'custom' ? 'custom-delegated' : stamp.mode === 'disabled' ? 'explicit-only' : 'decorated' : 'explicit-only',gpid,existingAdslot === undefined && stamp ? stamp.adslot : existingAdslot);
      return result;
    } catch (_) {
      unavailable=increment(unavailable);
      if (typeof logical === 'string') observed(logical,null,'unavailable',null,null);
      return unit;
    }
  }
  return {decorate:decorate,ownedContext:ownedContext,logicalCode:logicalCode,snapshot:function() {
    return {schemaVersion:1,attempts:attempts,decorated:changed,unavailable:unavailable,
      positions:Object.keys(last).map(function(code){return Object.assign({},last[code]);})};
  }};
}

/** Patch owned placement and policy seams, preserving original native identities
 * and the frozen parent factory source. */
export function patchNativeAdapters3411(source, input) {
  if (typeof source !== 'string' || input?.core?.generatorProfileId !== 'ad-runtime-3.41.1' ||
      !Array.isArray(input.placementSignals?.positions) || !Array.isArray(input.placementSignals?.placements)) {
    throw Error('Native placement adapters require the explicit 3.41.1 input.');
  }
  const declarations = [], calls = [], placementNames = [], functions = new Map(), namedCalls = new Map();
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration' && node.id?.name === 'createPlacement3411') throw Error('3.41 placement adapter is already installed.');
    if (node.type === 'FunctionDeclaration' && node.id?.name === 'createAdPlacementSignals') declarations.push(node);
    if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' && node.callee.name === 'createAdPlacementSignals') calls.push(node);
    if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier' && node.init?.type === 'CallExpression' && node.init.callee?.name === 'createAdPlacementSignals') placementNames.push(node.id.name);
    if (node.type === 'FunctionDeclaration') {
      const group = functions.get(node.id.name) || []; group.push(node); functions.set(node.id.name, group);
    }
    if (node.type === 'CallExpression' && node.callee?.type === 'Identifier') {
      const group = namedCalls.get(node.callee.name) || []; group.push(node); namedCalls.set(node.callee.name, group);
    }
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(walk); else if (value && typeof value === 'object') walk(value);
  }
  walk(parse(source, {ecmaVersion: 2015}));
  if (declarations.length !== 1 || calls.length !== 1 || placementNames.length !== 1 || calls[0].arguments.length !== 3 ||
      calls[0].arguments[0].type !== 'Identifier' || calls[0].arguments[0].name !== 'window' ||
      calls[0].arguments[2].type !== 'ObjectExpression') {
    throw Error('3.41 expected one original owned placement factory and call.');
  }
  const call = calls[0], placementName = placementNames[0], args = call.arguments.map(value => source.slice(value.start, value.end));
  const staticCodes = typeof input.overlay?.code === 'string' ? [input.overlay.code] : [];
  const projected = {...input.placementSignals, placements:input.placementSignals.placements.map(row => {
    const binding = input.publisherBindings?.[row.code];
    return {...row, path:binding?.gamPath ?? row.path};
  })};
  projected.placements = projected.placements.map(row => ({...row,
    suffix:projected.placements.filter(other => other.path === row.path).length > 1}));
  const literal = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  args[1] = literal(projected);
  const codes = JSON.stringify(staticCodes).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const options = 'Object.assign({},' + args[2] + ',{staticCodes:' + codes + '})';
  const edits = [
    {start: call.start, end: call.end, text: 'createPlacement3411(' + args[0] + ',' + args[1] + ',' + options + ',_adOperationIdentity3411,AD_PUBLISHER_BINDINGS)'},
    {start: declarations[0].start, end: declarations[0].start, text: createPlacement3411.toString() + '\n'}
  ];
  const sourceOf = node => source.slice(node.start, node.end);
  const key = property => property?.key?.name ?? property?.key?.value;
  function visit(node, callback, parents = []) {
    if (!node || typeof node !== 'object') return;
    if (node.type && callback(node, parents) === false) return;
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(child => visit(child, callback, [...parents, node]));
    else if (value && typeof value === 'object') visit(value, callback, [...parents, node]);
  }
  function optionalFactory(name) {
    const declared = functions.get(name) || [], invoked = namedCalls.get(name) || [];
    if (!declared.length && !invoked.length) return null;
    if (declared.length !== 1 || invoked.length !== 1) throw Error('3.41 expected one owned ' + name + ' factory and call.');
    return {declaration:declared[0], call:invoked[0]};
  }
  function logicalOption(call, index) {
    const object = call.arguments[index];
    if (object?.type !== 'ObjectExpression' || object.properties.some(property => key(property) === 'logicalCode')) {
      throw Error('3.41 native policy options changed.');
    }
    edits.push({start:object.start + 1, end:object.start + 1,
      text:'logicalCode:function(code){return ' + placementName + '.logicalCode(code);},'});
  }
  const overlayBinding = input.overlay && input.publisherBindings?.[input.overlay.code];
  if (overlayBinding) {
    const helpers = functions.get('takeOverMainAdUnitPath') || [];
    if (helpers.length !== 1 || helpers[0].params.length || helpers[0].body.body.length !== 1 ||
        helpers[0].body.body[0].type !== 'ReturnStatement' ||
        helpers[0].body.body[0].argument?.callee?.name !== 'takeOverResolveAdUnitPath' ||
        typeof overlayBinding.gamPath !== 'string' || !overlayBinding.gamPath || overlayBinding.gamPath.length > 2048) {
      throw Error('3.41 owned TakeOver path boundary changed.');
    }
    edits.push({start:helpers[0].body.start, end:helpers[0].body.end, text:'{return ' + literal(overlayBinding.gamPath) + ';}'});
  }
  // Only native request policy lookup uses L. Public simulate({code:L}), native
  // cache/event keys, callback response maps and unit.code all remain unchanged.
  const rules = optionalFactory('createBidderRules');
  if (rules) {
    logicalOption(rules.call, 2);
    let changed = 0;
    visit(rules.declaration, (node, parents) => {
      if (node.type !== 'CallExpression' || node.callee.object?.name !== 'options' || node.callee.property?.name !== 'evaluate' ||
          !parents.some(parent => parent.type === 'FunctionDeclaration' && parent.id?.name === 'request')) return;
      const context = node.arguments[1], code = context?.type === 'ObjectExpression' && context.properties.find(property => key(property) === 'code');
      if (code?.value?.type !== 'MemberExpression' || sourceOf(code.value) !== 'unit.code') throw Error('3.41 native bidder policy context changed.');
      const value = sourceOf(context), relativeStart = code.value.start - context.start, relativeEnd = code.value.end - context.start;
      const mapped = value.slice(0, relativeStart) + 'logicalCode' + value.slice(relativeEnd);
      edits.push({start:node.start, end:node.end,
        text:"(function(logicalCode){return typeof logicalCode==='string'?options.evaluate(settings," + mapped +
          "):{allowed:false,reason:'native-placement-unavailable',ruleId:null,ruleName:null,device:'unknown',country:current.country};})(options.logicalCode(unit.code))"}); changed++;
    });
    if (changed !== 1) throw Error('3.41 expected one native bidder-rule context.');
  }
  const floors = optionalFactory('createDynamicFloorsController');
  if (floors) {
    logicalOption(floors.call, 1);
    const prepares = [];
    visit(floors.declaration, node => { if (node.type === 'FunctionDeclaration' && node.id?.name === 'prepare') prepares.push(node); });
    if (prepares.length !== 1) throw Error('3.41 dynamic floor preparation changed.');
    let collision = 0, model = 0, ambiguity = 0;
    visit(prepares[0], node => {
      if (node.type === 'VariableDeclarator' && node.id?.name === 'code') {
        if (sourceOf(node.init) === "unit && typeof unit.code === 'string' ? unit.code.toLowerCase() : ''") {
          edits.push({start:node.init.start, end:node.init.end,
            text:"(function(code){return typeof code==='string'?code.toLowerCase():'';})(unit&&typeof unit.code==='string'?options.logicalCode(unit.code):null)"}); collision++;
        } else if (sourceOf(node.init) === 'unit.code') {
          edits.push({start:node.init.start, end:node.init.end, text:'options.logicalCode(unit.code)'}); model++;
        }
      }
      if (node.type === 'IfStatement' && sourceOf(node.test) === '!code || own.call(codes, code)') {
        // An already retired peer will be removed by final request eligibility;
        // it must not force healthy current positions onto the manual fallback.
        edits.push({start:node.test.start, end:node.test.end, text:'code && own.call(codes, code)'}); ambiguity++;
      }
    });
    if (collision !== 1 || model !== 1 || ambiguity !== 1) throw Error('3.41 expected exact logical floor lookup boundaries.');
  }
  const dealFunctions = functions.get('applyDealParams') || [], dealCalls = namedCalls.get('applyDealParams') || [];
  if (dealFunctions.length || dealCalls.length) {
    if (dealFunctions.length !== 1 || dealFunctions[0].params.length !== 3 || !dealCalls.length || dealCalls.length > 8) throw Error('3.41 deal policy boundary changed.');
    const declaration = dealFunctions[0];
    edits.push({start:declaration.params[2].end, end:declaration.params[2].end, text:',logicalCode'});
    let positions = 0;
    visit(declaration, node => {
      if (node.type === 'CallExpression' && node.callee.property?.name === 'indexOf' && node.arguments.length === 1 && sourceOf(node.arguments[0]) === 'unit.code') {
        edits.push({start:node.arguments[0].start, end:node.arguments[0].end, text:'logicalCode'}); positions++;
      }
    });
    if (positions !== 1) throw Error('3.41 expected one logical deal position lookup.');
    dealCalls.forEach(call => {
      if (call.arguments.length !== 3 || call.arguments[0].type !== 'Identifier') throw Error('3.41 expected an owned deal unit variable.');
      const builders = ['adLogicalUnit3411','adUnitFromCode'].flatMap(name => functions.get(name) || [])
        .filter(node => node.start < call.start && call.end < node.end);
      if (builders.length > 1 || builders.length && (builders[0].params.length !== 1 || builders[0].params[0].type !== 'Identifier' || builders[0].params[0].name !== 'code')) {
        throw Error('3.41 logical deal builder boundary changed.');
      }
      // The saved logical builder applies deals before the unit is admitted to
      // a native host. Its known L is distinct from a later native-stage N.
      const logical = builders.length ? 'code' : placementName + '.logicalCode(' + sourceOf(call.arguments[0]) + '.code)';
      edits.push({start:call.arguments[2].end, end:call.arguments[2].end,
        text:',' + logical});
    });
  }
  let viewability = 0;
  visit(parse(source, {ecmaVersion:2015}), node => {
    if (node.type !== 'CallExpression' || node.callee.object?.name !== '_adViewability' || node.callee.property?.name !== 'defined') return;
    if (node.arguments.length !== 2 || node.arguments[0].name !== 'slot' || node.arguments[1].name !== 'id') throw Error('3.41 native feedback definition changed.');
    edits.push({start:node.arguments[1].start, end:node.arguments[1].end, text:'slot.getSlotElementId()'}); viewability++;
  });
  if (input.bidViewability?.enabled === true && viewability !== 1 || viewability > 1) throw Error('3.41 expected one current native feedback definition.');
  for (const edit of edits.sort((a, b) => b.start - a.start)) source = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
  parse(source, {ecmaVersion: 2015});
  return source;
}
