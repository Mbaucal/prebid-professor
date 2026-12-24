import {makeLoader} from './ab-loader-cmp.mjs';
import {validatePageCountingConfig} from './ab-page-count-contracts.mjs';
import registry from './ab-loader-registry.json' with {type:'json'};
import {PUBLIC_AB_CONFIG_PLACEHOLDER} from '../../shared/runtime-branding/public-contract-v1.mjs';

// Preserve the immutable 1.6.0/1.6.1 renderer and its 3.40.0 contract. The new
// protocol uses the same CMP-first arbitration, but validates real 3.40.1 arms.
// That frozen wrapper recognizes only the previous loader versions in setKV.
// Own the two reserved page labels at the native service instead: an unrelated
// setter cannot replace the assignment. Existing-key, clear and slot-conflict
// checks still exclude a document rather than report an incorrect identity.
export function makeLoader3401(version,counted) {
  check(version===(counted?'1.6.3':'1.6.2'),'Use the matching 3.40.1 loader.');
  const inherited=makeLoader(version,counted),schema=inherited.AB_LOADER_CONFIG_SCHEMA;
  function replace(source,token,value){
    const parts=source.split(token);
    if(parts.length!==2)throw Error('The inherited identity ownership boundary changed.');
    return parts.join(value);
  }
  const guard=`    var set = function (key) {
      if (everLabelled && reserved(key) && !writingOwn) { excludeKeys(); return this; }
      return nativeSet.apply(this, arguments);
    };`;
  let text=replace(inherited.AB_LOADER_TEMPLATE,guard,`    var identityWriting = false;
    var set = function (key, value) {
      if (reserved(key)) {
        if (!writingOwn || exclusion) return this;
        if (identityWriting || value !== (key === 'Variant' ? assigned : config.testId)) { excludeKeys(); return this; }
        identityWriting = true;
        try { return nativeSet.apply(this, arguments); } finally {
          identityWriting = false;
          // A native setter can invoke a callback before it commits the value.
          // Recheck after unwind so exclusion cannot leave its late write owned.
          if (exclusion) { owned[key] = value; clearOwned(); }
        }
      }
      return nativeSet.apply(this, arguments);
    };`);
  // Register both owned values before native setters can reenter a dispatch.
  // A failed label transaction cannot leave a partial measured assignment.
  text=replace(text,`          p.setTargeting('Variant', assigned); owned.Variant = assigned; everLabelled = true;
          p.setTargeting('VersionId', config.testId); owned.VersionId = config.testId;`,
    `          owned.Variant = assigned; owned.VersionId = config.testId; everLabelled = true;
          p.setTargeting('Variant', assigned);
          if (!exclusion) p.setTargeting('VersionId', config.testId);`);
  // Reserve slot keys before the wrapper creates its slots. A pre-existing
  // collision is unsupported startup, never a silently filtered refresh batch.
  text=replace(text,`        if (p.getTargeting('Variant').length || p.getTargeting('VersionId').length) { excludeKeys(); return; }
        if (!installGate(p)) { exclude('labels-unavailable'); return; }`,
    `        if (!installGate(p)) { exclude('labels-unavailable'); return; }
        if (exclusion) return;
        if (p.getTargeting('Variant').length || p.getTargeting('VersionId').length) { excludeKeys(); return; }`);
  const left=text.indexOf('    function verifyDispatch(slots) {'),right=text.indexOf('    var identityWriting = false;');
  if(left<0||right<=left||text.lastIndexOf('    function verifyDispatch(slots) {')!==left)throw Error('The inherited dispatch boundary changed.');
  text=text.slice(0,left)+`    var identityHeld = false, protectedSlots = [], defineGates = [];
    var nativeGet = p.getTargeting, nativeSlots = p.getSlots;
    function holdIdentity() { identityHeld = true; excludeKeys(); }
    function containsTest(values) {
      for (var i = 0; i < values.length; i++) if (values[i] === config.testId) return true;
      return false;
    }
    function checkSlotLabels(slot) {
      var variant = slot.getTargeting('Variant'), test = slot.getTargeting('VersionId');
      if (variant.length || test.length) {
        excludeKeys();
        if (containsTest(test)) identityHeld = true;
      }
    }
    function protectSlot(slot) {
      if (!slot) return slot;
      for (var i = 0; i < protectedSlots.length; i++) if (protectedSlots[i].slot === slot) {
        var known = protectedSlots[i];
        if (slot.setTargeting !== known.set || slot.getTargeting !== known.get || slot.setConfig !== known.config) holdIdentity();
        return slot;
      }
      if (typeof slot.getTargeting !== 'function' || typeof slot.setTargeting !== 'function') { holdIdentity(); return slot; }
      var nativeSlotSet = slot.setTargeting, nativeSlotConfig = slot.setConfig;
      checkSlotLabels(slot);
      var slotSet = function (key) {
        if (reserved(key)) return this;
        return nativeSlotSet.apply(this, arguments);
      };
      var slotConfig = nativeSlotConfig;
      if (typeof nativeSlotConfig === 'function') slotConfig = function (settings) {
        var args = arguments;
        if (settings && typeof settings === 'object' && settings.targeting && typeof settings.targeting === 'object' &&
            (own(settings.targeting, 'Variant') || own(settings.targeting, 'VersionId'))) {
          var clean = {}, targeting = {}, key;
          for (key in settings) if (own(settings, key) && key !== 'targeting') clean[key] = settings[key];
          for (key in settings.targeting) if (own(settings.targeting, key) && !reserved(key)) targeting[key] = settings.targeting[key];
          clean.targeting = targeting; args = Array.prototype.slice.call(arguments); args[0] = clean;
        }
        return nativeSlotConfig.apply(this, args);
      };
      try {
        slot.setTargeting = slotSet;
        if (typeof nativeSlotConfig === 'function') slot.setConfig = slotConfig;
        if (slot.setTargeting !== slotSet || slot.setConfig !== slotConfig) holdIdentity();
        protectedSlots.push({slot: slot, set: slotSet, config: slotConfig, get: slot.getTargeting});
      } catch (_) { holdIdentity(); }
      return slot;
    }
    function installSlots() {
      var g = w.googletag, names = ['defineSlot', 'defineOutOfPageSlot'];
      for (var i = 0; i < names.length; i++) (function (name) {
        var nativeDefine = g[name];
        if (typeof nativeDefine !== 'function') return;
        var define = function () { return protectSlot(nativeDefine.apply(this, arguments)); };
        g[name] = define;
        if (g[name] !== define) holdIdentity();
        defineGates.push({name: name, fn: define});
      })(names[i]);
      var slots = p.getSlots();
      if (!Array.isArray(slots)) { holdIdentity(); return; }
      for (var j = 0; j < slots.length; j++) protectSlot(slots[j]);
    }
    function verifyDispatch(requested) {
      try {
        if (p.setTargeting !== set || p.clearTargeting !== clear || p.getTargeting !== nativeGet || p.getSlots !== nativeSlots) holdIdentity();
        for (var i = 0; i < defineGates.length; i++) if (w.googletag[defineGates[i].name] !== defineGates[i].fn) holdIdentity();
        var slots = p.getSlots();
        if (!Array.isArray(slots)) holdIdentity();
        else for (var j = 0; j < slots.length; j++) {
          protectSlot(slots[j]);
          checkSlotLabels(slots[j]);
        }
        if (requested !== undefined && requested !== null) {
          if (!Array.isArray(requested)) holdIdentity();
          else for (var n = 0; n < requested.length; n++) {
            protectSlot(requested[n]);
            checkSlotLabels(requested[n]);
          }
        }
        var variant = p.getTargeting('Variant'), test = p.getTargeting('VersionId');
        if (everLabelled && !exclusion && assigned &&
            (variant.length !== 1 || variant[0] !== assigned || test.length !== 1 || test[0] !== config.testId)) holdIdentity();
        if (exclusion && containsTest(p.getTargeting('VersionId'))) holdIdentity();
      } catch (_) { identityHeld = true; exclude('labels-unavailable'); }
      if (identityHeld) throw Error('A/B startup held: reserved targeting or native ownership conflict. Remove the conflicting integration and reload.');
    }
`+text.slice(right);
  text=replace(text,`      p.setTargeting = set; p.clearTargeting = clear;
      if (p.setTargeting !== set || p.clearTargeting !== clear) return false;`,
    `      p.setTargeting = set; p.clearTargeting = clear;
      if (p.setTargeting !== set || p.clearTargeting !== clear) return false;
      try { installSlots(); } catch (_) { holdIdentity(); }`);
  const parts=text.split(PUBLIC_AB_CONFIG_PLACEHOLDER);
  if(parts.length!==2)throw Error('Invalid 3.40.1 CMP loader template.');
  function render(config) {
    const required=['schema','id','site','testId','name','trafficBPercent','arms','loader',...(counted?['pageCounting']:[])];
    check(exact(config,required)&&config.schema===schema,'Use the matching CMP-first A/B loader configuration.');
    check(/^abx-[a-f0-9]{64}$/.test(string(config.id))&&/^[a-z0-9][a-z0-9-]{0,97}$/.test(string(config.site)),'Choose the saved test and site.');
    check(/^[a-z0-9_]{1,24}$/.test(string(config.testId))&&named(config.name,60),'Use a valid Version ID and test name.');
    check(Number.isInteger(config.trafficBPercent)&&config.trafficBPercent>=0&&config.trafficBPercent<=100,'Choose a B share from 0 to 100.');
    check(exact(config.arms,['A','B']),'Choose two compatible saved scripts.');
    const A=arm(config.arms.A),B=arm(config.arms.B);
    check(A.release!==B.release||JSON.stringify(A)===JSON.stringify(B),'A saved release can identify only one script.');
    check(exact(config.loader,['version','sha256'])&&config.loader.version===version&&config.loader.sha256===registry[version].sha256,'Choose a verified CMP-first A/B loader.');
    const normalized={schema,id:config.id,site:config.site,testId:config.testId,name:config.name,
      trafficBPercent:config.trafficBPercent,arms:{A,B},loader:{version,sha256:registry[version].sha256}};
    if(counted){
      const c=validatePageCountingConfig(config.pageCounting);
      normalized.pageCounting={schemaVersion:1,id:c.id,endpoint:c.endpoint,capability:c.capability,
        origins:c.origins,timeZone:c.timeZone,startsAt:c.startsAt,endsAt:c.endsAt,population:c.population,retention:{pageHours:24,dailyDays:90}};
    }
    return parts[0]+JSON.stringify(normalized).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))+parts[1];
  }
  return {AB_LOADER_TEMPLATE:text,AB_LOADER_CONFIG_SCHEMA:schema,renderAbLoader:render};
}
const check=(ok,message)=>{if(!ok)throw Object.assign(new Error(message),{status:400});};
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const string=v=>typeof v==='string'?v:'';
const named=(v,n)=>string(v).trim().length>0&&v.length<=n;
function arm(value){
  const keys=['release','name','runtimeVersion','path','sha256','integrity'];
  check(exact(value,keys)&&value.runtimeVersion==='3.40.1'&&named(value.name,160),'Choose a named 3.40.1 source.');
  check(/^builtin-(draft|release)-[a-f0-9]{64}$/.test(string(value.release))&&value.path==='r/'+value.release+'/ads.js','Use a saved 3.40.1 release path.');
  check(/^[a-f0-9]{64}$/.test(string(value.sha256))&&/^sha384-[A-Za-z0-9+/]{64}$/.test(string(value.integrity)),'Use verified release bytes.');
  return Object.fromEntries(keys.map(k=>[k,value[k]]));
}
