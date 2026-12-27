/** Serialized helper. Reads the selected publisher source without mutating it. */
export function readPublisherKeywords(win, settings) {
    var source = null, result = Object.create(null), advanced = settings.articleTagsMode === 'multiple' || settings.fallbackToTags === true;
    if ((settings.enabled || advanced) && settings.keywordSource === 'global-binding') try {
        if (typeof adsKeywords !== 'undefined') source = adsKeywords;
    } catch (_) {}
    if (!source) try { source = win.adsKeywords; } catch (_) {}
    if (!source || typeof source !== 'object' || Array.isArray(source)) return result;
    var fallback = false, primary, primaryReadable = true;
    if (advanced) {
        try { primary = Object.prototype.hasOwnProperty.call(source, 'articleTags') ? source.articleTags : undefined; } catch (_) { primaryReadable = false; }
        if (primaryReadable && primary == null && settings.fallbackToTags) {
            try { primary = source.tags; fallback = true; } catch (_) { primaryReadable = false; }
        }
    }
    function values(value) { return (Array.isArray(value) ? value : [value]).filter(function (item) { return typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'; }); }
    Object.keys(source).forEach(function (key) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype' || advanced && key === 'articleTags' || fallback && key === 'tags') return;
        var value; try { value = source[key]; } catch (_) { return; }
        var list = values(value); if (!list.length) return;
        result[key] = settings.enabled && (key === 'articleId' || key === 'articleTags') ? list.join(',') : Array.isArray(value) ? list.slice() : list[0];
    });
    if (advanced && primaryReadable) {
        if (settings.articleTagsMode === 'multiple') {
            // A null array member is the literal value "null", matching the
            // supplied publisher reference; a null field still selects fallback.
            var members = Array.isArray(primary) ? primary.filter(function (item) { return item === null || typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'; }) : values(primary);
            var tags = (typeof primary === 'string' ? primary.split(',') : members).map(function (item) { return String(item).trim(); }).filter(function (item) { return item.length > 0; });
            if (tags.length) result.articleTags = tags;
        } else {
            var list = values(primary);
            if (list.length) result.articleTags = settings.enabled ? list.join(',') : Array.isArray(primary) ? list.slice() : list[0];
        }
    }
    return result;
}
