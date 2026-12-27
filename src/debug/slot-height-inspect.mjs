/** Standalone, read-only DOM/GPT snapshot. Keep dependencies inside this function. */
export function inspectSlotHeights(options) {
  'use strict';
  options = options || {};
  var limits = { slots: 100, elements: 200, instancesPerId: 20, framesPerElement: 12, ancestors: 4 };
  var selected = typeof options.adUnit === 'string' ? options.adUnit : '';
  var configured = Array.isArray(options.adUnitCodes) ? options.adUnitCodes : [];
  var api;

  function read(fn, fallback) { try { return fn(); } catch (_) { return fallback; } }
  function number(value) { return typeof value === 'number' && isFinite(value) ? value : null; }
  function text(value) { return typeof value === 'string' ? value : ''; }
  function px(value) {
    return typeof value === 'string' && /^-?(?:\d+(?:\.\d*)?|\.\d+)px$/i.test(value.trim())
      ? number(Number(value.trim().slice(0, -2))) : null;
  }
  function styleValue(style, property, camel) {
    return read(function () { return text(style.getPropertyValue(property)); }, '')
      || read(function () { return text(style[camel]); }, '');
  }
  function metric(value) { return { raw: value || null, px: value ? px(value) : null }; }
  function rectOf(element) {
    return read(function () {
      var rect = element.getBoundingClientRect();
      return { width: number(rect.width), height: number(rect.height), top: number(rect.top),
        right: number(rect.right), bottom: number(rect.bottom), left: number(rect.left) };
    }, null);
  }
  function stylesOf(element) {
    var style = read(function () { return window.getComputedStyle(element); }, null);
    if (!style) return null;
    var value = function (property, camel) { return styleValue(style, property, camel); };
    return {
      minHeight: metric(value('min-height', 'minHeight')),
      height: metric(value('height', 'height')),
      maxHeight: metric(value('max-height', 'maxHeight')),
      boxSizing: value('box-sizing', 'boxSizing') || null,
      display: value('display', 'display') || null,
      visibility: value('visibility', 'visibility') || null,
      position: value('position', 'position') || null,
      padding: { top: value('padding-top', 'paddingTop') || null, right: value('padding-right', 'paddingRight') || null,
        bottom: value('padding-bottom', 'paddingBottom') || null, left: value('padding-left', 'paddingLeft') || null },
      border: { top: value('border-top-width', 'borderTopWidth') || null, right: value('border-right-width', 'borderRightWidth') || null,
        bottom: value('border-bottom-width', 'borderBottomWidth') || null, left: value('border-left-width', 'borderLeftWidth') || null },
      margin: { top: value('margin-top', 'marginTop') || null, bottom: value('margin-bottom', 'marginBottom') || null }
    };
  }
  function identify(element) {
    return { id: text(read(function () { return element.id; }, '')) || null,
      tag: text(read(function () { return element.tagName; }, '')) || null,
      className: text(read(function () { return element.className; }, '')) || null };
  }
  function boxOf(element) {
    var computed = stylesOf(element);
    var inline = read(function () { return element.style; }, null);
    var inlineMinHeight = inline ? styleValue(inline, 'min-height', 'minHeight') : '';
    var rect = rectOf(element);
    var hasClientRects = read(function () { return element.getClientRects().length > 0; }, null);
    return {
      element: identify(element), rect: rect,
      offsetHeight: read(function () { return number(element.offsetHeight); }, null),
      clientHeight: read(function () { return number(element.clientHeight); }, null),
      computed: computed,
      inline: { minHeight: { raw: inlineMinHeight || null, px: inlineMinHeight ? px(inlineMinHeight) : null,
        priority: inline ? read(function () { return text(inline.getPropertyPriority('min-height')) || null; }, null) : null } },
      layout: { hasClientRects: hasClientRects,
        hiddenAttribute: read(function () { return Boolean(element.hidden); }, null),
        zeroArea: rect ? rect.width === 0 || rect.height === 0 : null }
    };
  }
  function sizeOf(value) {
    if (value === 'fluid') return 'fluid';
    var width = read(function () { return Array.isArray(value) ? value[0] : value.getWidth(); }, null);
    var height = read(function () { return Array.isArray(value) ? value[1] : value.getHeight(); }, null);
    return number(width) !== null && number(height) !== null ? [width, height] : null;
  }
  function recordedCreative(id) {
    var unknown = { source: null, recordedAt: null, size: null, isEmpty: null, isBackfill: null };
    var debug = read(function () { return window.adopsDebug; }, null);
    if (!debug || typeof debug.slot !== 'function') return unknown;
    // The existing runtime accessor only reads its saved slot state. It may print its own diagnostics.
    var saved = read(function () { return debug.slot(id); }, null);
    if (!saved || typeof saved !== 'object') return unknown;
    var history = Array.isArray(saved.renderHistory) ? saved.renderHistory : [];
    var last = history.length ? history[history.length - 1] : null;
    var source = 'adopsDebug.slot().renderHistory';
    var time = last && last.time;
    if (!last || !time) {
      var state = saved.state;
      if (!state || !state.lastRenderAt) return unknown;
      last = { size: state.lastRenderSize, time: state.lastRenderAt, isEmpty: state.lastRenderEmpty };
      time = last.time;
      source = 'adopsDebug.slot().state';
    }
    var recordedAt = read(function () { return new Date(time).toISOString(); }, null);
    if (!recordedAt) return unknown;
    return { source: source, recordedAt: recordedAt,
      size: last.isEmpty === true ? null : sizeOf(last.size),
      isEmpty: typeof last.isEmpty === 'boolean' ? last.isEmpty : null,
      isBackfill: typeof last.isBackfill === 'boolean' ? last.isBackfill : null };
  }
  function makeReport() {
    var warnings = [];
    var frame = read(function () { return window.top === window ? 'top' : 'iframe'; }, 'unknown');
    var report = {
      schemaVersion: 1, generatedAt: new Date().toISOString(), status: 'snapshot',
      scope: { siteId: text(options.siteId) || null, siteName: text(options.siteName) || null,
        domain: text(options.domain) || null, adUnit: selected || 'all', bidder: 'not-applicable' },
      page: { origin: read(function () { return location.origin; }, null),
        pathname: read(function () { return location.pathname; }, null), frame: frame,
        viewport: { width: read(function () { return number(window.innerWidth); }, null),
          height: read(function () { return number(window.innerHeight); }, null) } },
      gpt: { status: 'unavailable' }, limits: limits, truncated: { slots: 0, elements: 0, frames: 0 },
      notes: [
        'CSS min-height reserves space; it is not a maximum creative size. A 400px reservation may be intentional for a direct campaign.',
        'DOM rectangles are current border-box measurements. Iframe bounds do not prove the creative size.',
        'hiddenByAncestor checks display:none in the inspected parents. Hidden attributes and visibility are reported separately because CSS can override them.',
        'Configured GPT sizes at this viewport do not prove the sizes in a previous outgoing GAM request.',
        'Recorded render sizes are historical GPT runtime data when available; they may predate the current viewport.',
        'This snapshot does not inspect GAM protections, trigger requests or refresh ads.'
      ], warnings: warnings, slots: []
    };
    if (frame !== 'top') {
      report.status = 'wrong-console-context';
      warnings.push('Choose top in the DevTools Console context menu and rerun. No slot was inspected.');
      return report;
    }
    var readiness = read(function () {
      var runtime = window.__AD_CONTAINER_READINESS;
      return runtime && typeof runtime.inspect === 'function' ? runtime.inspect() : null;
    }, null);
    var containerCandidates = readiness && Array.isArray(readiness.candidates) ? readiness.candidates : [];
    report.containerReadiness = readiness ? { version: text(readiness.version) || null,
      evidence: 'cached-runtime-detection', enabled: typeof readiness.enabled === 'boolean' ? readiness.enabled : null } : null;
    var gptSlots = [];
    var gt = read(function () { return window.googletag; }, null);
    if (gt && typeof gt.pubads === 'function') {
      if (gt.pubadsReady !== true && gt.apiReady !== true) report.gpt.status = 'not-ready';
      else {
        var service = read(function () { return gt.pubads(); }, null);
        var found = service && read(function () { return service.getSlots(); }, null);
        if (Array.isArray(found)) { gptSlots = found; report.gpt.status = 'ready'; }
        else { report.gpt.status = 'unreadable'; warnings.push('GPT slots could not be read. DOM measurements are still included.'); }
      }
    }
    var nodes = read(function () { return Array.prototype.slice.call(document.querySelectorAll('[id]')); }, []);
    var ids = [];
    function addId(value) { if (typeof value === 'string' && value && ids.indexOf(value) < 0) ids.push(value); }
    if (selected) addId(selected);
    else {
      configured.forEach(addId);
      gptSlots.forEach(function (slot) { addId(read(function () { return slot.getSlotElementId(); }, '')); });
      nodes.forEach(function (element) {
        var candidate = read(function () { return element.matches('.wrapperAd,[data-ad-size-map],[data-ad-rule-map]'); }, false);
        if (candidate) addId(read(function () { return element.id; }, ''));
      });
      if (!ids.length) {
        nodes.forEach(function (element) {
          var id = text(read(function () { return element.id; }, ''));
          var tag = text(read(function () { return element.tagName; }, '')).toUpperCase();
          if (tag !== 'IFRAME' && !/^google_ads_iframe_/i.test(id) && /billboard|sticky|branding|infeed|intext|(?:^|[-_])(?:ad|banner)(?:[-_]|$)|^P\d+$/i.test(id)) addId(id);
        });
        if (ids.length) warnings.push('Slot IDs were inferred from DOM names because no configured/GPT wrapper IDs were available.');
      }
    }
    report.truncated.slots = Math.max(0, ids.length - limits.slots);
    ids = ids.slice(0, limits.slots);
    var inspected = 0;
    ids.forEach(function (id) {
      var matches = nodes.filter(function (node) { return read(function () { return node.id; }, null) === id; });
      var ownedGpt = gptSlots.filter(function (slot) { return read(function () { return slot.getSlotElementId(); }, null) === id; });
      var slotReport = { id: id, present: matches.length > 0, domMatchCount: matches.length,
        duplicateId: matches.length > 1, elements: [], gpt: [], renderedCreative: recordedCreative(id), notes: [] };
      slotReport.containerDetection = containerCandidates.filter(function (candidate) {
        return candidate && (candidate.domId === id || candidate.code === id);
      }).slice(0, limits.instancesPerId).map(function (candidate) {
        return { domId: text(candidate.domId) || null, code: text(candidate.code) || null,
          index: number(candidate.index), state: text(candidate.state) || null, reason: text(candidate.reason) || null,
          ownedMinWidth: typeof candidate.ownedMinWidth === 'boolean' ? candidate.ownedMinWidth : null,
          width: number(candidate.width), current: typeof candidate.current === 'boolean' ? candidate.current : null };
      });
      if (slotReport.containerDetection.length) slotReport.notes.push('Container detection is cached runtime evidence; DOM measurements in this report are current. Logical GAM codes and physical DOM IDs may differ.');
      if (matches.length > 1) slotReport.notes.push('Duplicate DOM ID: saved GPT render evidence belongs to the slot ID and cannot identify which duplicate element was used.');
      ownedGpt.forEach(function (slot) {
        var sizes = read(function () { return slot.getSizes(report.page.viewport.width, report.page.viewport.height); }, null);
        slotReport.gpt.push({ path: read(function () { return slot.getAdUnitPath(); }, null),
          configuredSizesCurrentViewport: Array.isArray(sizes) ? sizes.map(sizeOf) : null });
      });
      matches.forEach(function (element, index) {
        if (index >= limits.instancesPerId || inspected >= limits.elements) { report.truncated.elements++; return; }
        inspected++;
        var box = boxOf(element);
        box.instance = index + 1;
        box.ancestors = [];
        var parent = read(function () { return element.parentElement; }, null);
        while (parent && box.ancestors.length < limits.ancestors) {
          box.ancestors.push(boxOf(parent));
          parent = read(function () { return parent.parentElement; }, null);
        }
        var observedHiddenAncestor = box.ancestors.some(function (ancestor) {
          return ancestor.computed && ancestor.computed.display === 'none';
        });
        box.layout.ancestorInspectionComplete = !parent;
        box.layout.hiddenByAncestor = observedHiddenAncestor ? true : parent ? null : false;
        var frames = read(function () { return Array.prototype.slice.call(element.querySelectorAll('iframe')); }, []);
        report.truncated.frames += Math.max(0, frames.length - limits.framesPerElement);
        box.iframeCount = frames.length;
        box.iframes = frames.slice(0, limits.framesPerElement).map(function (iframe) {
          var value = boxOf(iframe);
          value.evidence = 'iframe-element-bounds-only';
          return value;
        });
        slotReport.elements.push(box);
      });
      report.slots.push(slotReport);
    });
    if (!report.slots.length) warnings.push('No matching slot IDs were found. Choose a specific ad unit or supply its exact div ID.');
    if (report.truncated.slots || report.truncated.elements || report.truncated.frames) warnings.push('Some measurements exceeded the snapshot limits; see truncated counts.');
    return report;
  }
  function show(report) {
    var rows = [];
    report.slots.forEach(function (slot) {
      if (!slot.elements.length) rows.push({ slot: slot.id, instance: null, present: false,
        computedMinHeight: null, inlineMinHeight: null, slotHeight: null, iframeHeights: null, recordedCreative: null,
        containerState: slot.containerDetection.map(function (candidate) { return candidate.state; }).join(', ') || null,
        containerReason: slot.containerDetection.map(function (candidate) { return candidate.reason; }).join(', ') || null });
      slot.elements.forEach(function (element) {
        rows.push({ slot: slot.id, instance: element.instance + '/' + slot.domMatchCount, present: true,
          computedMinHeight: element.computed && element.computed.minHeight.raw,
          inlineMinHeight: element.inline.minHeight.raw,
          slotHeight: element.rect && element.rect.height,
          iframeHeights: element.iframes.map(function (iframe) { return iframe.rect && iframe.rect.height; }).join(', '),
          recordedCreative: Array.isArray(slot.renderedCreative.size) ? slot.renderedCreative.size.join('x') : null,
          hasLayout: element.layout.hasClientRects, hiddenByAncestor: element.layout.hiddenByAncestor,
          display: element.computed && element.computed.display, visibility: element.computed && element.computed.visibility,
          duplicateId: slot.duplicateId,
          containerState: slot.containerDetection.map(function (candidate) { return candidate.state; }).join(', ') || null,
          containerReason: slot.containerDetection.map(function (candidate) { return candidate.reason; }).join(', ') || null });
      });
    });
    console.group('[PP Debug] Slot height and CSS reservation');
    console.table(rows);
    console.log(report);
    report.warnings.forEach(function (warning) { console.info(warning); });
    console.info('Saved as __PP_DEBUG_SLOT_HEIGHT.report. Rerun .snapshot() after a viewport change. CSS min-height is a reservation, not a creative maximum.');
    console.groupEnd();
    return report;
  }
  function snapshot() { var report = makeReport(); api.report = report; return show(report); }
  api = {
    version: '1.0.0', report: null, snapshot: snapshot,
    copy: function () {
      var report = makeReport(); api.report = report;
      var json = JSON.stringify(report, null, 2);
      function manualCopy() {
        console.info('Clipboard unavailable. Copy JSON.stringify(__PP_DEBUG_SLOT_HEIGHT.report, null, 2) manually.');
        return report;
      }
      try {
        if (typeof copy === 'function') { copy(json); return report; }
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          return Promise.resolve(navigator.clipboard.writeText(json)).then(function () { return report; }, manualCopy);
        }
      } catch (_) { return manualCopy(); }
      return manualCopy();
    },
    download: function () {
      var report = makeReport(); api.report = report;
      var url = null;
      var link = null;
      try {
        url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
        link = document.createElement('a');
        link.href = url; link.download = 'slot-height-report.json';
        document.body.appendChild(link);
        link.click();
      } catch (_) { console.info('Download unavailable. Copy JSON.stringify(__PP_DEBUG_SLOT_HEIGHT.report, null, 2) manually.'); }
      finally {
        if (link) read(function () { link.remove(); }, null);
        if (url) read(function () { URL.revokeObjectURL(url); }, null);
      }
      return report;
    }
  };
  window.__PP_DEBUG_SLOT_HEIGHT = api;
  return snapshot();
}

export function slotHeightInspectCommand(scope) {
  scope = scope || {};
  var options = {
    adUnit: typeof scope.adUnit === 'string' ? scope.adUnit : '',
    adUnitCodes: Array.isArray(scope.adUnitCodes) ? scope.adUnitCodes.filter(function (id) { return typeof id === 'string'; }).slice(0, 500) : [],
    siteId: typeof scope.siteId === 'string' ? scope.siteId : '',
    siteName: typeof scope.siteName === 'string' ? scope.siteName : '',
    domain: typeof scope.domain === 'string' ? scope.domain : ''
  };
  return '/* Slot height and CSS reservation */\n(' + inspectSlotHeights.toString() + ')(' + JSON.stringify(options).replace(/</g, '\\u003c') + ');\n';
}
