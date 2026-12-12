/** The saved v2 kit stays byte-identical. Only v3 adds non-executing download hints. */
import {adRuntimeLoaderSource as loaderV2, buildIntegrationKit as buildV2} from '../integration-kit-v2/build.mjs';
export {
  INTEGRATION_KIT_FORMATS, normalizeIntegrationKitFormat, expectedIntegrationKitFiles,
  htmlSignalBridgeSource, buildHtmlIntegration,
} from '../integration-kit-v2/build.mjs';

export function isManagedIntegrationRuntime(pin) {
  return pin?.runtimeId === 'ad-runtime-3.36.0' && pin.runtimeVersion === '3.36.0';
}

// Guard each edit to the frozen template. Preserve the exact validation, promise,
// load order, deadline, retry, readiness and cancellation paths in v2.
function replace(source, from, to, count = 1) {
  const parts = source.split(from);
  if (parts.length !== count + 1) throw Error('Unexpected integration kit template: ' + from);
  return parts.join(to);
}

// Run only after validating the library set, starting GPT and publishing the
// shared promise. A hint does not grant permission to execute or request ads.
const hints = String.raw`
    function hint(url) {
      if (url === gptUrl || registry.scripts.has(url)) return;
      var target = new win.URL(url);
      if (target.origin !== win.location.origin || target.username || target.password) return;
      if (Array.prototype.some.call(doc.scripts, function(script) { return script.src === url; })) return;
      if (Array.prototype.some.call(doc.querySelectorAll('link[rel~="preload" i]'), function(link) { return link.href === url; })) return;
      var link = doc.createElement('link');
      if (!link.relList || !link.relList.supports || !link.relList.supports('preload')) return;
      // Match scriptOnce's classic script credentials, URL and CSP nonce.
      link.rel = 'preload';
      link.as = 'script';
      link.href = url;
      if (nonce) link.nonce = nonce;
      doc.head.appendChild(link);
      function cleanup() {
        try { if (link.parentNode) link.parentNode.removeChild(link); }
        catch (_) { /* A host may have taken ownership of the element. */ }
      }
      loading.then(cleanup, cleanup);
    }
    try {
      if (options.preloadScripts !== false && win.origin !== 'null' && doc.head &&
          !(win.navigator && win.navigator.connection && win.navigator.connection.saveData)) {
        var waitingForGpt = !gptReady();
        var waitingForPrebid = hasPrebid && !prebidReady();
        if (waitingForGpt && waitingForPrebid) hint(prebidUrl);
        if (waitingForGpt || waitingForPrebid) hint(runtimeUrl);
      }
    } catch (_) { /* Unsupported hints never interfere with the ordered loader. */ }`;

const anchor = '    registry.runtimePromise = loading;';
export const adRuntimeLoaderSource = replace(loaderV2, anchor, anchor + hints);

const guidance = `
Script downloads
When the selected integration starts, compatible browsers can download same-origin ads.js and the selected Prebid file while earlier libraries load. Execution remains ordered. The loader skips hints for external hosts and browsers reporting data saver mode. Use direct, cacheable script URLs with no redirects. Browser caching and network conditions affect reuse and timing.
To disable hints, pass preloadScripts: false to loadAdRuntime in the HTML example or preloadScripts={false} to AdRuntimeProvider in React. Choose before the first load in the document.
For site-rendered offers and ad-free accounts, the site can keep the whole HTML startup or React provider unmounted until it confirms eligibility. The signalsReady flag controls ad readiness independently of library loading. The approved CMP still governs consent.
`;

export function buildIntegrationKit(input) {
  const files = buildV2(input);
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  function edit(name, update) {
    files[name] = encoder.encode(update(decoder.decode(files[name])));
  }
  files['integration/shared/ad-runtime-loader.js'] = encoder.encode(adRuntimeLoaderSource);
  edit('integration/shared/ad-runtime-loader.d.ts', types =>
    replace(types, 'timeoutMs?: number', 'timeoutMs?: number; preloadScripts?: boolean'));
  edit('integration/README.txt', text => text + guidance);
  if (files['integration/react/AdRuntime.tsx']) {
    edit('integration/react/AdRuntime.tsx', source => {
      source = replace(source, '  nonce?: string;', '  nonce?: string;\n  preloadScripts?: boolean;');
      source = replace(source, 'nonce, retryKey,', 'nonce, preloadScripts, retryKey,');
      source = replace(source, 'nonce, onError, onStatus', 'nonce, preloadScripts, onError, onStatus', 3);
      return replace(source, 'nonce: current.current.nonce}', 'nonce: current.current.nonce, preloadScripts: current.current.preloadScripts}');
    });
    edit('integration/react/README.txt', text => text + guidance);
  }
  return files;
}
