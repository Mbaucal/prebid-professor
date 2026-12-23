/** Serialized verbatim. Loading is called only behind the caller's real CMP gate. */
export function createSdkLease3411(win, descriptor, options) {
  var key = '__AD_SDK_LEASE_3411', timeoutMs = 3000, expected, url, owner, nonce = '';
  var state = {phase: 'idle', reason: null, requests: 0}, lease, promise = null, result, recoverable = false;
  var script = null, timer = null, stub = null, native = null, methods = null, resolveWait = null, embeddedBytes = null, blobUrl = null;
  function data(object, name) {
    var field = object && Object.getOwnPropertyDescriptor(object, name);
    if (!field) return undefined;
    if (!Object.prototype.hasOwnProperty.call(field, 'value')) throw Error('accessor');
    return field.value;
  }
  function source(fn) { return typeof fn === 'function' ? Function.prototype.toString.call(fn) : ''; }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function normalize(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('descriptor');
    var names = ['schemaVersion', 'protocol', 'namespace', 'asset', 'version', 'sha256', 'byteSize', 'integrity', 'requiredModules'];
    if (Object.keys(value).sort().join(',') !== names.slice().sort().join(',')) throw Error('descriptor');
    var copy = {};
    names.forEach(function (name) { copy[name] = data(value, name); });
    var rows = copy.requiredModules;
    if (copy.schemaVersion !== 1 || copy.protocol !== 'ad-sdk-bootstrap-1' || copy.namespace !== 'pbjs' || copy.asset !== 'prebid.js' ||
        typeof copy.version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?$/.test(copy.version) ||
        typeof copy.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(copy.sha256) ||
        typeof copy.integrity !== 'string' || !/^sha384-[A-Za-z0-9+/]{64}$/.test(copy.integrity) ||
        typeof copy.byteSize !== 'number' || !Number.isSafeInteger(copy.byteSize) || copy.byteSize < 1 || copy.byteSize > 8388608 ||
        !Array.isArray(rows) || rows.length > 1000 || rows.some(function (name) { return typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_]{0,119}$/.test(name); }) ||
        new Set(rows).size !== rows.length || ['consentManagementTcf', 'tcfControl'].some(function (name) { return rows.indexOf(name) === -1; })) throw Error('descriptor');
    copy.requiredModules = Object.freeze(rows.slice());
    return Object.freeze(copy);
  }
  function qualified(base) {
    if (typeof base !== 'string' || !base || base.length > 8192) throw Error('url');
    var parsed = new win.URL(base);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) throw Error('url');
    return new win.URL('prebid.js', parsed.href).href;
  }
  function namespace() {
    var field = Object.getOwnPropertyDescriptor(win, 'pbjs');
    if (!field) {
      if ('pbjs' in win) throw Error('inherited-namespace');
      return undefined;
    }
    if (!Object.prototype.hasOwnProperty.call(field, 'value')) throw Error('namespace-accessor');
    return field.value;
  }
  function cleanup() {
    if (timer !== null) win.clearTimeout(timer);
    timer = null;
    if (script) { script.onload = null; script.onerror = null; }
  }
  function releaseBlob(){if(blobUrl){try{win.URL.revokeObjectURL(blobUrl);}catch(_){}blobUrl=null;}}
  function fail(reason) {
    if (state.phase === 'unavailable' && !recoverable) return;
    recoverable = false;
    state.phase = 'unavailable'; state.reason = reason; cleanup();
    if (script && script.parentNode) try { script.parentNode.removeChild(script); } catch (_) {}
    releaseBlob();
    if (resolveWait) resolveWait(result);
  }
  function refresh() {
    if (state.phase !== 'loading' && state.phase !== 'ready' && !recoverable) return;
    try {
      if (namespace() !== stub) { fail('ownership-lost'); return; }
      if (state.phase === 'ready' && (native !== stub || data(native, 'libLoaded') !== true ||
          !methods || data(native, 'requestBids') !== methods.request || data(native, 'setConfig') !== methods.configure ||
          data(native, 'onEvent') !== methods.event || data(native, 'version') !== methods.version)) fail('ownership-lost');
    } catch (_) { fail('ownership-lost'); }
  }
  function owns(value) { refresh(); return state.phase === 'ready' && value === native; }
  function snapshot() {
    refresh();
    return Object.freeze({schemaVersion: 1, protocol: 'ad-sdk-lease-3411', namespace: 'pbjs',
      version: expected ? expected.version : null, sha256: expected ? expected.sha256 : null,
      byteSize: expected ? expected.byteSize : null, integrity: expected ? expected.integrity : null,
      asset: 'prebid.js', url: blobUrl || url || null, transport:embeddedBytes?'verified-embedded-bytes':'adjacent-url',status: state.phase, reason: state.reason, requests: state.requests});
  }
  // This closure binds the registry object, window, exact descriptor, qualified
  // URL and opaque caller owner. A JSON snapshot cannot act as a root lease.
  function qualify(candidateWindow, candidate, target, candidateOwner, root) {
    if (candidateWindow !== win || candidateOwner !== owner || root && root !== lease ||
        !same(candidate, expected) || target !== url) return null;
    var installed = Object.getOwnPropertyDescriptor(win, key);
    if (!installed || installed.value !== lease || installed.writable || installed.configurable) return null;
    refresh(); return lease;
  }
  function outcome() {
    var value = {};
    Object.defineProperties(value, {
      status: {enumerable: true, get: function () { refresh(); return state.phase === 'ready' ? 'ready' : 'unavailable'; }},
      reason: {enumerable: true, get: function () { refresh(); return state.reason; }},
      pb: {enumerable: true, get: function () { refresh(); return state.phase === 'ready' ? native : undefined; }}
    });
    return Object.freeze(value);
  }
  function unavailable(reason) {
    state.phase = 'unavailable'; state.reason = reason; result = outcome();
    promise = Promise.resolve(result);
    return Object.freeze({schemaVersion: 1, protocol: 'ad-sdk-lease-3411', ensure: function () { return promise; }, snapshot: snapshot, owns: function () { return false; }});
  }
  try {
    expected = normalize(descriptor);
    options = options || {};
    owner = options.owner;
    if (!owner || typeof owner !== 'object' || Array.isArray(owner)) return unavailable('owner-required');
    url = qualified(options.baseUrl);
    if(Object.prototype.hasOwnProperty.call(options,'assetBytes')){
      var bytes=data(options,'assetBytes');
      try{var length=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get.call(bytes);if(length!==expected.byteSize)throw Error('bytes');embeddedBytes=new Uint8Array(length).buffer;new Uint8Array(embeddedBytes).set(new Uint8Array(bytes));}
      catch(_){return unavailable('embedded-bytes-invalid');}
    }
    if (options.nonce != null && (typeof options.nonce !== 'string' || options.nonce.length > 512 || /[\u0000-\u0020\u007f]/.test(options.nonce))) return unavailable('nonce-invalid');
    nonce = options.nonce || '';
    var installed = Object.getOwnPropertyDescriptor(win, key);
    if (installed) {
      var existing = data(installed, 'value');
      if (!existing || installed.writable || installed.configurable || !Object.isFrozen(existing) ||
          data(existing, 'schemaVersion') !== 1 || data(existing, 'protocol') !== 'ad-sdk-lease-3411' ||
          source(data(existing, 'factory')) !== source(createSdkLease3411) || source(data(existing, 'qualify')) !== source(qualify)) return unavailable('foreign-registry');
      var joined = existing.qualify(win, expected, url, owner, options.rootLease || null);
      return joined || unavailable(options.rootLease ? 'root-lease-mismatch' : 'lease-mismatch');
    }
    if (options.rootLease) return unavailable('root-lease-missing');
  } catch (_) { return unavailable('bootstrap-invalid'); }
  function ensure() {
    refresh();
    if (promise) return promise;
    result = outcome();
    // Publish the promise before any DOM setter/append can synchronously reenter.
    promise = new Promise(function (resolve) { resolveWait = resolve; });
    (function (resolve) {
      function finish(reason) { fail(reason); resolve(result); }
      try {
        var value = namespace();
        if (value === undefined || value === null) {
          stub = {que: []};
          win.pbjs = stub;
          if (namespace() !== stub) { finish('namespace-unavailable'); return; }
        } else {
          if (typeof value !== 'object' || Array.isArray(value) || data(value, 'libLoaded') === true ||
              ['requestBids', 'setConfig', 'onEvent', 'getConfig'].some(function (name) { return typeof data(value, name) === 'function'; }) ||
              !Array.isArray(data(value, 'que'))) { finish('foreign-sdk'); return; }
          stub = value;
        }
        state.phase = 'loading';
        timer = win.setTimeout(function () {
          if(state.phase!=='loading')return;
          // Release the current request to GAM after three seconds. The one
          // SRI-owned script may still finish: it can serve later natural
          // auctions, never replay this fallback or start an auction on load.
          if(script&&script.parentNode){recoverable=true;state.phase='unavailable';state.reason='load-timeout';timer=null;resolve(result);}
          else finish('load-timeout');
        }, timeoutMs);
        function append(assetUrl){
        if(state.phase!=='loading')return;
        if(namespace()!==stub||data(stub,'libLoaded')===true||['requestBids','setConfig','onEvent'].some(function(name){return typeof data(stub,name)==='function';})){finish('ownership-lost');return;}
        script = win.document.createElement('script');
        script.async = true; script.src = assetUrl; script.integrity = expected.integrity; script.crossOrigin = 'anonymous';
        if (nonce) script.nonce = nonce;
        script.onload = function () {
          if (state.phase !== 'loading' && !recoverable) return;
          try {
            refresh();
            if (state.phase !== 'loading' && !recoverable) { resolve(result); return; }
            native = namespace();
            var version = data(native, 'version');
            if (data(native, 'libLoaded') !== true || (version !== expected.version && version !== 'v' + expected.version) ||
                ['requestBids', 'setConfig', 'onEvent'].some(function (name) { return typeof data(native, name) !== 'function'; })) {
              finish('sdk-not-ready'); return;
            }
            methods = {request: data(native, 'requestBids'), configure: data(native, 'setConfig'), event: data(native, 'onEvent'), version: version};
            recoverable=false;state.phase = 'ready';state.reason=null; cleanup(); resolve(result);
          } catch (_) { finish('sdk-not-ready'); }
        };
        script.onerror = function () { if (state.phase === 'loading' || recoverable) finish('load-error'); };
        var parent = win.document.head || win.document.documentElement;
        if (!parent || typeof parent.appendChild !== 'function') { finish('document-unavailable'); return; }
        state.requests++;
        parent.appendChild(script);
        }
        if(!embeddedBytes){append(url);return;}
        var subtle=win.crypto&&win.crypto.subtle;
        if(!subtle||typeof subtle.digest!=='function'||typeof win.Blob!=='function'||typeof win.URL.createObjectURL!=='function'||typeof win.URL.revokeObjectURL!=='function'){finish('embedded-transport-unavailable');return;}
        Promise.all([subtle.digest('SHA-256',embeddedBytes),subtle.digest('SHA-384',embeddedBytes)]).then(function(digests){
          if(state.phase!=='loading')return;
          try{
            var sha=new Uint8Array(digests[0]),sri=new Uint8Array(digests[1]),hex='',encoded='',chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
            if(sha.length!==32||sri.length!==48)throw Error('digest');
            for(var i=0;i<sha.length;i++)hex+=('0'+sha[i].toString(16)).slice(-2);
            for(var at=0;at<sri.length;at+=3){var bits=(sri[at]<<16)|(sri[at+1]<<8)|sri[at+2];encoded+=chars[(bits>>>18)&63]+chars[(bits>>>12)&63]+chars[(bits>>>6)&63]+chars[bits&63];}
            if(hex!==expected.sha256||'sha384-'+encoded!==expected.integrity){finish('embedded-integrity-mismatch');return;}
            blobUrl=win.URL.createObjectURL(new win.Blob([embeddedBytes],{type:'application/javascript'}));
            if(new win.URL(blobUrl).protocol!=='blob:'){finish('embedded-transport-invalid');return;}
            if(typeof win.addEventListener==='function')win.addEventListener('pagehide',function(event){if(!event.persisted)releaseBlob();},{once:true});
            append(blobUrl);
          }catch(_){finish('embedded-transport-error');}
        },function(){finish('embedded-integrity-unavailable');});
      } catch (_) { finish('bootstrap-error'); }
    })(resolveWait);
    return promise;
  }
  lease = Object.freeze({schemaVersion: 1, protocol: 'ad-sdk-lease-3411', factory: createSdkLease3411, qualify: qualify,
    ensure: ensure, snapshot: snapshot, owns: owns});
  try { Object.defineProperty(win, key, {value: lease, enumerable: false, writable: false, configurable: false}); }
  catch (_) { return unavailable('registry-unavailable'); }
  return lease;
}
