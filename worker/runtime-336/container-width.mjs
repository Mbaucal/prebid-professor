// 3.36.0 only. Keep the 3.35.4 compiler and its archived releases byte-stable.
function replaceOnce(source, before, after) {
  const offset = source.indexOf(before);
  if (offset < 0 || source.indexOf(before, offset + before.length) >= 0) {
    throw new Error('Unexpected managed runtime boundary for container widths: ' + before.slice(0, 64));
  }
  return source.slice(0, offset) + after + source.slice(offset + before.length);
}

const helpers = String.raw`
  var adContainerMappings = new WeakMap(), adContainerRetry = new WeakMap();
  function adContainerWidth(id){
    var el = document.getElementById(id);
    if (!el || !el.getBoundingClientRect) return 0;
    var style = window.getComputedStyle ? window.getComputedStyle(el) : {};
    var padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    var border = (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.borderRightWidth) || 0);
    // clientWidth excludes scrollbar and borders but rounds to an integer.
    var width = el.getBoundingClientRect().width - border;
    if (typeof el.clientWidth === 'number') width = Math.min(width, el.clientWidth);
    return width > padding ? Math.floor(width - padding) : 0;
  }

  function adFittingSizes(sizes, width){
    if (width <= 0) return [];
    if (sizes === 'fluid') return ['fluid'];
    if (!Array.isArray(sizes)) return [];
    if (typeof sizes[0] === 'number') sizes = [sizes];
    return sizes.filter(function(size){
      return size === 'fluid' || Array.isArray(size) &&
        (size.length === 1 && size[0] === 'fluid' || size.length === 2 && size[0] > 0 && size[0] <= width);
    });
  }

  function adContainerFit(id, cfg){
    if (!cfg || !_adManagedRegistrationUnits[id] || id === STICKY_TARGET_ID || id === STICKY_TOP_TARGET_ID ||
        (typeof AD_OUTSTREAM !== 'undefined' && AD_OUTSTREAM.units[id]) || cfg.formats && cfg.formats.some(function(format){return format !== 'banner';})) return null;
    var width = adContainerWidth(id);
    var sizes = cfg.sizeMapName ? sizesFromSizeMapName(cfg.sizeMapName) : (cfg.sizes || ['fluid']);
    return {gam:adFittingSizes(sizes,width),width:width,viewportEnabled:!!(sizes && sizes.length)};
  }

  function adContainerBlocked(id){
    if (!_adManagedRegistrationUnits[id]) return false;
    var fit = adContainerFit(id,getUnitConfigById(id));
    return !!fit && fit.viewportEnabled && !fit.gam.length;
  }

  function adContainerSignature(id){
    if (!_adManagedRegistrationUnits[id]) return '';
    var cfg = getUnitConfigById(id), fit = adContainerFit(id,cfg);
    if (!fit) return '';
    var banner = HAS_PREBID && fit.gam.length && cfg.formats && cfg.formats.indexOf('banner') !== -1
      ? adBannerSizes(id,cfg,fit) : [];
    return JSON.stringify([fit.gam,banner]);
  }

  function adApplyContainerMapping(slot,fit){
    if (!fit.gam.length) return false;
    var key = JSON.stringify(fit.gam);
    if (adContainerMappings.get(slot) === key) return true;
    adContainerMappings.delete(slot);
    // The active viewport row has already been resolved. Use a private catch-all
    // row so GPT cannot fall back to the wider union on a narrow host.
    try {
      var mapping = googletag.sizeMapping().addSize([0,0],fit.gam).build();
      if (!mapping || !mapping.length || !slot.defineSizeMapping(mapping)) return false;
      adContainerMappings.set(slot,key);
      return true;
    } catch (_) {
      return false;
    }
  }

  function adContainerEligible(id){
    var cfg = getUnitConfigById(id), slot = window.adSlots[id];
    if (!cfg || !slot && typeof _adDiscovery !== 'undefined' && _adDiscovery.failed[id]) return false;
    var fit = adContainerFit(id,cfg);
    if (fit) {
      if (!fit.gam.length) return false;
      if (slot) return adApplyContainerMapping(slot,fit);
      // Avoid an immediate define/destroy loop on a failed GPT mapping.
      var retryAt = adContainerRetry.get(document.getElementById(id));
      return !retryAt || Date.now() >= retryAt;
    }
    if (slot && cfg.sizeMapName && window.__adsSizeMaps && window.__adsSizeMaps[cfg.sizeMapName]) {
      slot.defineSizeMapping(window.__adsSizeMaps[cfg.sizeMapName]);
    }
    return slotHasCurrentViewportSizes(id);
  }
`;

const engineSizes = 'sizes:function(id){var cfg=getUnitConfigById(id),slot=window.adSlots[id];if(!cfg)return false;if(slot&&cfg.sizeMapName&&window.__adsSizeMaps&&window.__adsSizeMaps[cfg.sizeMapName])slot.defineSizeMapping(window.__adsSizeMaps[cfg.sizeMapName]);return slotHasCurrentViewportSizes(id);},lazyRule:adLazyRule,';

export function applyContainerWidth(source) {
  const viewport = `  function slotHasCurrentViewportSizes(code){
    var cfg = getUnitConfigById(code);
    if (!cfg) return false;`;
  source = replaceOnce(source, viewport, helpers + viewport + `
    var fit = adContainerFit(code,cfg);
    if (fit) return fit.gam.length > 0;`);
  source = replaceOnce(source, engineSizes, 'containerSignature:adContainerSignature,containerBlocked:adContainerBlocked,sizes:adContainerEligible,lazyRule:adLazyRule,');

  // A failed GPT definition belongs to that mounted element, not the next route.
  source = replaceOnce(source, 'retire:function(id,slot){if(window.adSlots[id]!==slot)return;',
    'retire:function(id,slot){if(!slot&&!window.adSlots[id]){delete _adDiscovery.failed[id];return;}if(window.adSlots[id]!==slot)return;');
  const emptyGuard = '      if (Array.isArray(gptSizes) && !gptSizes.length){';
  source = replaceOnce(source, emptyGuard, `      var fit = adContainerFit(id,cfg);
      if (fit) gptSizes = fit.gam;
` + emptyGuard);
  const attach = `        if (cfg.sizeMapName && window.__adsSizeMaps && window.__adsSizeMaps[cfg.sizeMapName]){
          slot.defineSizeMapping(window.__adsSizeMaps[cfg.sizeMapName]);
        }`;
  source = replaceOnce(source, attach, `        if (fit) {
          if (!adApplyContainerMapping(slot,fit)) {
            adContainerRetry.set(el,Date.now()+1000);
            try { googletag.destroySlots([slot]); } catch (_) {}
            return;
          }
        } else ` + attach.trimStart());

  // Share Prebid's existing row selection between lease validation and unit
  // creation, including revalidation of cached bids via adUnitFromCode.
  const start = '\n    var allSizes = dedupeSizes(cfg.sizes);\n';
  const end = '\n  // Prebid banner mora imati bar 1 numeričku veličinu.';
  const from = source.indexOf(start), to = source.indexOf(end, from);
  if (from < 0 || to <= from || to - from > 1200) throw new Error('Unexpected Prebid banner selection');
  const selection = source.slice(from,to);
  source = replaceOnce(source, selection, `
    var fit = adContainerFit(code,cfg);
    if (fit && !fit.gam.length) return null;
    var useSizes = adBannerSizes(code,cfg,fit);
    if (fit && sc) sc = sc.map(function(row){
      return {minViewPort:row.minViewPort,sizes:adFittingSizes(row.sizes,fit.width)};
    });

`);
  const buildUnit = 'function adUnitFromCode(code){';
  return replaceOnce(source, buildUnit, `function adBannerSizes(code,cfg,fit){
${selection}  return fit ? adFittingSizes(useSizes,fit.width) : useSizes;
}

` + buildUnit);
}
