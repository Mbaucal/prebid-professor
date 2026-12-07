/** 3.29 placement metadata only. It never requests ads or grants consent. */
export function createTesseraPlacementSignals(win, settings, options) {
  var own = Object.prototype.hasOwnProperty, positions = Object.create(null), plans = Object.create(null), last = Object.create(null);
  var allowed = [0, 1, 3, 4, 5, 6, 7], attempts = 0, changed = 0, unavailable = 0;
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
      plans[code] = {code:code,physicalId:id,path:path,suffix:data(row,'suffix') === true};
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
    var plan=plans[code];
    if (!plan) return null;
    var config=configuration(), slot=supplied;
    if (slot === undefined) slot=options && typeof options.slot === 'function' ? options.slot(code) : null;
    if (!slot || typeof slot.getSlotElementId !== 'function' || typeof slot.getAdUnitPath !== 'function') return null;
    var id=slot.getSlotElementId(), raw=slot.getAdUnitPath(), pos=position(code);
    if (id !== plan.physicalId || raw !== plan.path || !string(raw,1024) || pos === null) return null;
    var path=normalizePath(raw,config), duplicates=0;
    Object.keys(plans).forEach(function(key) {
      if (plans[key] && normalizePath(plans[key].path,config) === path) duplicates++;
    });
    var saved=positions[code];
    return {pos:pos,slot:slot,path:raw,physicalId:id,mode:config.mode,custom:config.custom,mcm:config.mcm,
      savedGpid:saved && saved.gpid !== undefined ? saved.gpid : null,
      autoGpid:path + (plan.suffix || duplicates > 1 ? '#'+id : ''),adslot:path};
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
      if (typeof code !== 'string' || !plans[code]) return unit;
      // All callback-capable platform/library reads happen before cloning FPD.
      var stamp=context(code,supplied), pos=stamp ? stamp.pos : position(code);
      var media=data(unit,'mediaTypes'), banner=data(media,'banner'), imp=data(unit,'ortb2Imp'), impBanner=data(imp,'banner');
      var ext=data(imp,'ext'), nested=data(ext,'data'), server=data(nested,'adserver');
      var existingGpid=data(ext,'gpid'), existingPos=data(banner,'pos'), ortbPos=data(impBanner,'pos');
      var existingName=data(server,'name'), existingAdslot=data(server,'adslot');
      var addPos=object(banner) && pos !== null && pos !== 0 && existingPos === undefined && ortbPos === undefined;
      var manual=positions[code] && positions[code].gpid;
      var addGpid=existingGpid === undefined && (manual !== undefined || stamp && stamp.mode !== 'disabled' && stamp.mode !== 'custom' && stamp.mode !== 'no-default');
      var gpid=existingGpid !== undefined ? existingGpid : manual !== undefined ? manual : stamp ? stamp.autoGpid : undefined;
      var canMetadata=stamp && stamp.mode !== 'disabled';
      var addName=canMetadata && existingName === undefined, addAdslot=canMetadata && existingAdslot === undefined;
      if (!addPos && !addGpid && !addName && !addAdslot) {
        observed(code,stamp,stamp ? stamp.mode === 'custom' ? 'custom-delegated' : stamp.mode === 'disabled' ? 'disabled' : 'preserved' : 'unavailable',existingGpid,existingAdslot);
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
      changed=increment(changed);
      observed(code,stamp,stamp ? stamp.mode === 'custom' ? 'custom-delegated' : stamp.mode === 'disabled' ? 'explicit-only' : 'decorated' : 'explicit-only',gpid,existingAdslot === undefined && stamp ? stamp.adslot : existingAdslot);
      return result;
    } catch (_) {
      unavailable=increment(unavailable);
      if (typeof code === 'string') observed(code,null,'unavailable',null,null);
      return unit;
    }
  }
  return {decorate:decorate,ownedContext:ownedContext,snapshot:function() {
    return {schemaVersion:1,attempts:attempts,decorated:changed,unavailable:unavailable,
      positions:Object.keys(last).map(function(code){return Object.assign({},last[code]);})};
  }};
}
