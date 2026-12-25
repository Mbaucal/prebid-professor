/** Additive recovery owner: admission measures retain a deferred wake. */
export function createContainerRecovery3414Preview2(win, settings, bindings, hooks) {
    var doc = win.document, rows = [], closed = Object.create(null), nextId = 0, timer = null, observer = null, ro = null, watched = [], started = false, stopped = false, preparing = false, signature = '', forceWake = false, pendingWake = false;
    var ids = Object.keys(bindings), enabled = settings.enabled === true, assignmentBlocked = new WeakSet();
    function style(node) {
        try {
            return win.getComputedStyle(node);
        }
        catch (_) {
            return null;
        }
    }
    function rect(node) {
        try {
            return node.getBoundingClientRect();
        }
        catch (_) {
            return null;
        }
    }
    function numeric(value) { var n = parseFloat(value); return isFinite(n) ? n : 0; }
    function contentWidth(node, computed) {
        var padding = numeric(computed.paddingLeft) + numeric(computed.paddingRight);
        if (/^[\d.]+px$/.test(computed.width || ''))
            return numeric(computed.width) - (computed.boxSizing === 'border-box' ? padding + numeric(computed.borderLeftWidth) + numeric(computed.borderRightWidth) : 0);
        return node.clientWidth - padding;
    }
    function width(node) { var measured = rect(node); return measured ? measured.width : null; }
    function record(node, id) {
        for (var i = 0; i < rows.length; i++)
            if (rows[i].node === node && rows[i].id === id)
                return rows[i];
        var row = { node: node, id: id, token: ++nextId, owned: null, assignedId: null, state: 'waiting', reason: 'unmeasured', width: 0, index: 0, current: false };
        rows.push(row);
        return row;
    }
    function release(row) {
        var owned = row.owned;
        if (owned && row.node.style.getPropertyValue('min-width') === owned.value && row.node.style.getPropertyPriority('min-width') === owned.priority) {
            if (owned.original)
                row.node.style.setProperty('min-width', owned.original, owned.originalPriority);
            else
                row.node.style.removeProperty('min-width');
        }
        row.owned = null;
    }
    function releaseIdentity(row) {
        if (row.assignedId && row.node.id === row.assignedId)
            row.node.removeAttribute('id');
        row.assignedId = null;
    }
    function retainOwnership(row) {
        if (row.owned && (row.node.style.getPropertyValue('min-width') !== row.owned.value || row.node.style.getPropertyPriority('min-width') !== row.owned.priority))
            row.owned = null;
    }
    // This only defers the degenerate immediate fixed parent's X clip during
    // the preflight. The final measurement calls reason without this exception.
    function fixedParentProbe(node, id) {
        var binding = bindings[id], policy = binding && settings.policies && settings.policies[binding.code];
        if (!enabled || !policy || !policy.recoverEmptyFixedParent || hooks.sticky(id) || !node || !empty(node, id)) return null;
        var parent = node.parentElement, s = parent && style(parent), r = parent && rect(parent), own = rect(node);
        if (!s || !r || !own || own.width !== 0 || r.width !== 0 || parent.clientWidth !== 0 || s.position !== 'fixed' || s.overflowX !== 'hidden') return null;
        try {
            for (var pseudo = 0; pseudo < 2; pseudo++) {
                var generated = win.getComputedStyle(parent, pseudo ? '::after' : '::before');
                if (generated && generated.display !== 'none' && generated.content && !/^(?:none|normal|""|'')$/.test(generated.content)) return null;
            }
        } catch (_) { return null; }
        for (var child = parent.firstChild; child; child = child.nextSibling)
            if (child !== node && (child.nodeType === 3 && child.nodeValue.trim() || child.nodeType === 1 && child.tagName !== 'STYLE')) return null;
        if (!proof(node).ok || !proof(parent).ok) return null;
        if (r.height === 0 && !proof(parent, ['height', 'block-size', 'max-height', 'max-block-size']).ok) return null;
        return parent;
    }
    function reason(node, id, positive, probe) {
        if (!node || node.isConnected === false)
            return 'disconnected';
        if (node.id !== id) return 'identity-changed';
        if (closed[id] || hooks.closed && hooks.closed(id))
            return 'closed';
        if (!hooks.eligible(id))
            return 'no-current-sizes';
        var r = rect(node);
        if (!r)
            return 'unmeasured';
        if (node.getClientRects && !node.getClientRects().length)
            return 'no-layout';
        var ownStyle = style(node);
        if (ownStyle && r.width > 0 && node.clientWidth - numeric(ownStyle.paddingLeft) - numeric(ownStyle.paddingRight) <= 0) {
            var ownLimit = proof(node);
            if (!ownLimit.ok)
                return ownLimit.reason;
            var effectiveLimit = seedLimit(node, false);
            if (effectiveLimit)
                return effectiveLimit;
            var parentSpace = space(node);
            if (!parentSpace.ok)
                return parentSpace.reason;
        }
        var clipLeft = r.left, clipRight = r.right, clipTop = r.top, clipBottom = r.bottom;
        for (var parent = node; parent && parent.nodeType === 1; parent = parent.parentElement) {
            var s = style(parent), stickySelf = parent === node && hooks.sticky(id);
            if (!s)
                return 'ambiguous-style';
            if (parent.hidden || s.display === 'none' || s.contentVisibility === 'hidden')
                return parent === node ? 'hidden-self' : 'hidden-parent';
            if (!stickySelf && (s.visibility === 'hidden' || s.visibility === 'collapse' || Number(s.opacity) === 0))
                return parent === node ? 'hidden-self' : 'hidden-parent';
            if (stickySelf && (node.style.visibility === 'hidden' || node.style.visibility === 'collapse'))
                return 'hidden-self';
            if (s.transform && s.transform !== 'none' && typeof win.DOMMatrixReadOnly === 'function') {
                try {
                    var matrix = new win.DOMMatrixReadOnly(s.transform);
                    if (matrix.is2D && matrix.a * matrix.d - matrix.b * matrix.c === 0)
                        return 'transform-collapsed';
                }
                catch (_) {
                    return 'ambiguous-transform';
                }
            }
            if (s.clipPath && s.clipPath !== 'none' || s.clip && s.clip !== 'auto' && s.clip !== 'rect(auto, auto, auto, auto)')
                return 'clipped-or-ambiguous';
            if (!stickySelf && /^(hidden|clip|scroll|auto)$/.test(s.overflowY)) {
                var blockIntent = zeroBlockIntent(parent, s);
                if (blockIntent) return blockIntent;
            }
            if (parent !== node) {
                var p = rect(parent);
                if (!p)
                    return 'unmeasured';
                if (parent.clientWidth - numeric(s.paddingLeft) - numeric(s.paddingRight) <= 0 && s.display !== 'contents') {
                    var limit = proof(parent);
                    if (!limit.ok)
                        return limit.reason;
                }
                var rootBox = parent === doc.body || parent === doc.documentElement;
                if (!rootBox && /^(hidden|clip|scroll|auto)$/.test(s.overflowX) && !(parent === probe && p.width === 0 && r.width === 0)) {
                    var left = p.left + (parent.clientLeft || 0), right = left + parent.clientWidth;
                    clipLeft = Math.max(clipLeft, left);
                    clipRight = Math.min(clipRight, right);
                    if (right <= left || clipRight < clipLeft || r.width > 0 && clipRight <= clipLeft)
                        return 'clipped';
                }
                if (!rootBox && /^(hidden|clip|scroll|auto)$/.test(s.overflowY)) {
                    var top = p.top + (parent.clientTop || 0), bottom = top + parent.clientHeight;
                    if (bottom <= top && !r.height) {
                        var blockProof = proof(parent, ['height', 'block-size', 'max-height', 'max-block-size']);
                        if (!blockProof.ok)
                            return 'clipped';
                    }
                    clipTop = Math.max(clipTop, top);
                    clipBottom = Math.min(clipBottom, bottom);
                    if (clipBottom < clipTop || r.height > 0 && clipBottom <= clipTop)
                        return 'clipped';
                }
            }
        }
        if (positive && !(r.width > 0 && r.height >= 0))
            return 'zero-width';
        return null;
    }
    function text(value) { return value == null ? '' : String(value).trim().toLowerCase(); }
    function typedProof(node, dimensions) {
        if (typeof node.computedStyleMap !== 'function')
            return null;
        try {
            var properties = dimensions || ['width', 'inline-size', 'max-width', 'max-inline-size'];
            var map = node.computedStyleMap(), width = map.get(properties[0]), inline = map.get(properties[1]);
            if (text(width) !== 'auto' || inline && text(inline) !== 'auto')
                return { ok: false, reason: 'authored-size' };
            for (var i = 0; i < 2; i++) {
                var value = map.get(properties[i + 2]), v = text(value);
                if (!v || v === 'none')
                    continue;
                if (!(typeof value.value === 'number' && value.value > 0))
                    return { ok: false, reason: 'authored-limit' };
            }
            return { ok: true, reason: 'typed-auto' };
        }
        catch (_) {
            return null;
        }
    }
    function cssProof(node, dimensions, zeroOnly) {
        var failure = null, seen = [], winners = Object.create(null), order = 0;
        var properties = dimensions || ['width', 'inline-size', 'max-width', 'max-inline-size'];
        // Firefox has no computedStyleMap. Resolve only structural author rules;
        // unsupported selectors or layered dimensional intent remain uncertain.
        function specificity(selector) {
            var score = [0, 0, 0], i = 0, type = true;
            function identifier() {
                var start = i;
                while (i < selector.length) {
                    var c = selector[i];
                    if (c === '\\') {
                        i++;
                        var escaped = selector.slice(i).match(/^[0-9a-fA-F]{1,6}\s?/);
                        i += escaped ? escaped[0].length : 1;
                    } else if (/[-_A-Za-z0-9\u0080-\uffff]/.test(c)) i++;
                    else break;
                }
                return i > start;
            }
            while (i < selector.length) {
                var c = selector[i];
                if (/\s|[>+~]/.test(c)) { type = true; i++; continue; }
                if (c === '*') { type = false; i++; continue; }
                if (c === '#' || c === '.') { score[c === '#' ? 0 : 1]++; i++; if (!identifier()) return null; type = false; continue; }
                if (c === '[') {
                    score[1]++; i++; var quote = null, closed = false;
                    for (; i < selector.length; i++) {
                        if (selector[i] === '\\') { i++; continue; }
                        if (quote) { if (selector[i] === quote) quote = null; continue; }
                        if (selector[i] === '"' || selector[i] === "'") { quote = selector[i]; continue; }
                        if (selector[i] === ']') { i++; closed = true; break; }
                    }
                    if (!closed) return null;
                    type = false; continue;
                }
                if (!type || !identifier()) return null;
                score[2]++; type = false;
            }
            return score;
        }
        function selectors(value) {
            var result = [], start = 0, bracket = 0, quote = null;
            for (var i = 0; i < value.length; i++) {
                var c = value[i];
                if (c === '\\') { i++; continue; }
                if (quote) { if (c === quote) quote = null; continue; }
                if (c === '"' || c === "'") quote = c;
                else if (c === '[') bracket++;
                else if (c === ']') bracket--;
                else if (c === ',' && !bracket) { result.push(value.slice(start, i).trim()); start = i + 1; }
            }
            result.push(value.slice(start).trim()); return result;
        }
        function greater(a, b) { for (var i = 0; i < a.length; i++) { if (a[i] !== b[i]) return a[i] > b[i]; } return false; }
        function relevant(decl) { return !!decl.getPropertyValue('all') || properties.some(function (key) { return !!decl.getPropertyValue(key); }); }
        function declaration(decl, score, inline, layered) {
            if (!relevant(decl)) return;
            if (!score || layered || decl.getPropertyValue('all')) { failure = 'ambiguous-css'; return; }
            for (var p = 0; p < properties.length; p++) {
                var key = properties[p], value = text(decl.getPropertyValue(key));
                if (!value) continue;
                var rank = [decl.getPropertyPriority(key) === 'important' ? 1 : 0, inline ? 1 : 0].concat(score, [++order]);
                if (!winners[key] || greater(rank, winners[key].rank)) winners[key] = { rank: rank, value: value };
            }
        }
        function evaluate() {
            for (var i = 0; i < 4; i++) {
                var value = winners[properties[i]] && winners[properties[i]].value;
                if (!value || value === 'auto' || i > 1 && value === 'none')
                    continue;
                if (zeroOnly) {
                    if (/^[+-]?0(?:\.0+)?(?:px|em|rem|vw|vh|%)?$/.test(value)) { failure = 'authored-zero-height'; return; }
                    if (/^(?:[1-9]\d*(?:\.\d+)?|0?\.\d*[1-9]\d*)(?:px|em|rem|vw|vh|%)$/.test(value)) continue;
                    failure = 'ambiguous-height'; return;
                }
                if (i < 2) {
                    failure = 'authored-size';
                    return;
                }
                if (!/^(?:[1-9]\d*(?:\.\d+)?|0?\.\d*[1-9]\d*)(?:px|em|rem|vw|vh|%)$/.test(value)) {
                    failure = 'authored-limit';
                    return;
                }
            }
        }
        function active(media) { return !media || !media.mediaText || win.matchMedia && win.matchMedia(media.mediaText).matches; }
        function sheet(value, layered) {
            if (!value || value.disabled || seen.indexOf(value) !== -1 || !active(value.media))
                return;
            seen.push(value);
            try {
                rules(value.cssRules, layered);
            }
            catch (_) {
                failure = 'ambiguous-css';
            }
        }
        function rules(list, layered) {
            for (var i = 0; i < list.length; i++) {
                var rule = list[i];
                if (rule.type === 1) {
                    try {
                        if (relevant(rule.style)) selectors(rule.selectorText).forEach(function (selector) { if (node.matches(selector)) declaration(rule.style, specificity(selector), false, layered); });
                    }
                    catch (_) {
                        failure = 'ambiguous-css';
                    }
                    if (rule.cssRules && rule.cssRules.length)
                        failure = 'ambiguous-css';
                }
                else if (rule.type === 3) {
                    if (active(rule.media))
                        // CSSOM uses an empty string for an anonymous layer;
                        // only null/undefined mean an unlayered import.
                        sheet(rule.styleSheet, layered || rule.layerName !== undefined && rule.layerName !== null);
                }
                else if (rule.cssRules) {
                    if (rule.type === 4) {
                        if (active(rule.media))
                            rules(rule.cssRules, layered);
                    }
                    else if (rule.type === 12) {
                        if (win.CSS && win.CSS.supports && win.CSS.supports(rule.conditionText))
                            rules(rule.cssRules, layered);
                        else if (!win.CSS || !win.CSS.supports)
                            failure = 'ambiguous-css';
                    }
                    else if (rule.type === 7 || rule.type === 8)
                        continue;
                    else if (rule.constructor && rule.constructor.name === 'CSSLayerBlockRule')
                        rules(rule.cssRules, true);
                    else
                        failure = 'ambiguous-css';
                }
            }
        }
        for (var i = 0; i < doc.styleSheets.length; i++)
            sheet(doc.styleSheets[i]);
        var adopted = doc.adoptedStyleSheets || [];
        for (var j = 0; j < adopted.length; j++)
            sheet(adopted[j]);
        declaration(node.style, [0, 0, 0], true, false);
        if (!failure) evaluate();
        return { ok: !failure, reason: failure || 'css-auto' };
    }
    // A reservation can make used height positive while authored height is zero.
    // Inspect the underlying block-axis intent without changing that reservation.
    function zeroBlockIntent(node, computed) {
        var dimensions = ['height', 'block-size', 'max-height', 'max-block-size'];
        if (typeof node.computedStyleMap === 'function') {
            try {
                var map = node.computedStyleMap();
                for (var i = 0; i < dimensions.length; i++) {
                    var value = map.get(dimensions[i]), keyword = text(value);
                    if (!keyword || keyword === 'auto' || keyword === 'none') continue;
                    if (typeof value.value !== 'number') return 'ambiguous-height';
                    if (value.value <= 0) return 'authored-zero-height';
                }
                return null;
            } catch (_) {}
        }
        if (computed.animationName && !/^none(?:,\s*none)*$/.test(computed.animationName)) return 'ambiguous-animation';
        var transitions = (computed.transitionDuration || '').split(',').some(function(value) { return numeric(value) > 0; });
        if (transitions && /(?:^|,\s*)(?:all|height|block-size|max-height|max-block-size)(?:,|$)/.test(computed.transitionProperty || '')) {
            if (typeof node.getAnimations !== 'function' || node.getAnimations().length) return 'ambiguous-transition';
        }
        var contentHeight = node.clientHeight - numeric(computed.paddingTop) - numeric(computed.paddingBottom);
        var canMaskZero = numeric(computed.minHeight) > 0 || computed.minHeight === 'auto' || contentHeight <= 0;
        if (!canMaskZero) return null;
        var fallback = cssProof(node, dimensions, true);
        return fallback.ok ? null : fallback.reason;
    }
    function proof(node, dimensions) {
        var s = style(node);
        if (!s)
            return { ok: false, reason: 'ambiguous-style' };
        if (/(?:^|\s)(?:size|inline-size|strict)(?:\s|$)/.test(s.contain || ''))
            return { ok: false, reason: 'size-contained' };
        var limit = !dimensions && seedLimit(node, true);
        if (limit)
            return { ok: false, reason: limit };
        var typed = typedProof(node, dimensions);
        if (typed)
            return typed;
        if (s.animationName && !/^none(?:,\s*none)*$/.test(s.animationName))
            return { ok: false, reason: 'ambiguous-animation' };
        var transitions = (s.transitionDuration || '').split(',').some(function (value) { return numeric(value) > 0; });
        var transitionPattern = dimensions ? /(?:^|,\s*)(?:all|height|block-size|max-height|max-block-size|flex-basis)(?:,|$)/ : /(?:^|,\s*)(?:all|width|inline-size|max-width|max-inline-size|flex-basis)(?:,|$)/;
        if (transitions && transitionPattern.test(s.transitionProperty || ''))
            return { ok: false, reason: 'ambiguous-transition' };
        return cssProof(node, dimensions);
    }
    // Validate the one CSS pixel seed against author limits, not ad sizes.
    // A relative limit with an intrinsic empty parent is checked again after
    // the provisional seed has made that parent's capacity measurable.
    function seedLimit(node, provisional) {
        var computed = style(node);
        if (!computed)
            return 'ambiguous-style';
        var values = [computed.maxWidth, computed.maxInlineSize];
        for (var i = 0; i < values.length; i++) {
            var value = text(values[i]);
            if (!value || value === 'none')
                continue;
            if (/^[\d.]+px$/.test(value)) {
                if (numeric(value) < 1)
                    return 'authored-limit';
                continue;
            }
            if (/^[\d.]+%$/.test(value) && numeric(value) > 0 && computed.position !== 'absolute' && computed.position !== 'fixed' && (!computed.writingMode || computed.writingMode === 'horizontal-tb')) {
                var parent = node.parentElement, parentStyle = null;
                while (parent) {
                    parentStyle = style(parent);
                    if (!parentStyle || parentStyle.display !== 'contents')
                        break;
                    parent = parent.parentElement;
                }
                var fragmented = parentStyle && ((parentStyle.columnCount && parentStyle.columnCount !== 'auto' && Number(parentStyle.columnCount) !== 1) || (parentStyle.columnWidth && parentStyle.columnWidth !== 'auto'));
                if (parentStyle && !fragmented && /^(block|flow-root|flex|inline-flex|list-item)$/.test(parentStyle.display)) {
                    var capacity = contentWidth(parent, parentStyle);
                    if (capacity > 0) {
                        if (capacity * numeric(value) / 100 < 1)
                            return 'authored-limit';
                        continue;
                    }
                    if (provisional)
                        continue;
                }
            }
            return 'ambiguous-limit';
        }
        return null;
    }
    function empty(node, id) {
        for (var child = node.firstChild; child; child = child.nextSibling) {
            if (child.nodeType === 3 && child.nodeValue.trim())
                return false;
            if (child.nodeType === 1 && child.tagName !== 'STYLE') {
                if ((child.getAttribute('data-ad-publisher-code') || /^google_ads_/.test(child.id || '') && hooks.registered(id)) && empty(child, id))
                    continue;
                return false;
            }
        }
        return true;
    }
    function space(node) {
        for (var parent = node.parentElement; parent; parent = parent.parentElement) {
            var r = rect(parent), s = style(parent);
            if (!r || !s)
                return { ok: false, reason: 'unmeasured' };
            var content = contentWidth(parent, s);
            if (content > 0 && content < 1)
                return { ok: false, reason: 'waiting-space' };
            if (content >= 1) {
                if (s.display === 'grid' || s.display === 'inline-grid') {
                    var tracks = (s.gridTemplateColumns || '').replace(/\[[^\]]*\]/g, '').trim().split(/\s+/), total = 0;
                    for (var track = 0; track < tracks.length; track++) {
                        if (!/^\d+(?:\.\d+)?px$/.test(tracks[track]) || numeric(tracks[track]) < 1)
                            return { ok: false, reason: 'ambiguous-grid-track' };
                        total += numeric(tracks[track]);
                    }
                    if (total + Math.max(0, tracks.length - 1) * numeric(s.columnGap) > content + 0.5)
                        return { ok: false, reason: 'ambiguous-grid-track' };
                }
                if ((s.display === 'flex' || s.display === 'inline-flex') && s.flexDirection.indexOf('column') !== 0) {
                    var occupied = 0, count = 0;
                    for (var sibling = parent.firstElementChild; sibling; sibling = sibling.nextElementSibling)
                        if (sibling !== node) {
                            var sr = rect(sibling), ss = style(sibling);
                            if (!sr)
                                return { ok: false, reason: 'unmeasured' };
                            if (ss && ss.position !== 'absolute' && ss.position !== 'fixed' && ss.display !== 'none') {
                                occupied += sr.width + numeric(ss.marginLeft) + numeric(ss.marginRight);
                                count++;
                            }
                        }
                    if (content - occupied - count * numeric(s.columnGap) < 1)
                        return { ok: false, reason: 'waiting-space' };
                }
                return { ok: true };
            }
            var p = proof(parent);
            if (!p.ok)
                return p;
        }
        return { ok: false, reason: 'waiting-space' };
    }
    function assess(row, mayRecover) {
        retainOwnership(row);
        var probe = fixedParentProbe(row.node, row.id);
        var issue = reason(row.node, row.id, false, probe), r = rect(row.node);
        row.width = r ? r.width : 0;
        if (issue) {
            release(row);
            row.width = width(row.node);
            row.state = 'waiting';
            row.reason = issue;
            return;
        }
        if (row.owned) {
            var retained = proof(row.node);
            var retainedLimit = seedLimit(row.node, false);
            if (retained.ok && retainedLimit)
                retained = { ok: false, reason: retainedLimit };
            if (retained.ok)
                retained = space(row.node);
            if (!retained.ok) {
                release(row);
                row.width = width(row.node);
                row.state = 'waiting';
                row.reason = retained.reason;
                return;
            }
        }
        if (r.width > 0) {
            row.state = row.owned ? 'recovered' : 'measured';
            row.reason = 'positive-width';
            return;
        }
        if (!enabled || !mayRecover || hooks.sticky(row.id)) {
            release(row);
            row.state = 'waiting';
            row.reason = !enabled ? 'recovery-disabled' : 'zero-width';
            return;
        }
        if (!row.owned && !empty(row.node, row.id)) {
            row.state = 'waiting';
            row.reason = 'not-empty';
            return;
        }
        var p = proof(row.node);
        if (p.ok)
            p = space(row.node);
        if (!p.ok) {
            release(row);
            row.state = 'waiting';
            row.reason = p.reason;
            return;
        }
        var owned = { original: row.node.style.getPropertyValue('min-width'), originalPriority: row.node.style.getPropertyPriority('min-width'), value: '1px', priority: '' };
        if (probe) row.fixedParentMeasurement = { phase: 'measuring', beforeWidth: r.width, parentBeforeWidth: width(probe), afterWidth: null, reason: 'empty-fixed-auto-parent' };
        row.node.style.setProperty('min-width', '1px');
        row.owned = owned;
        issue = seedLimit(row.node, false) || reason(row.node, row.id, true);
        if (issue) {
            if (probe) row.fixedParentMeasurement = { phase: 'blocked', beforeWidth: r.width, parentBeforeWidth: 0, afterWidth: width(row.node), reason: issue };
            release(row);
            row.state = 'waiting';
            row.reason = issue;
            return;
        }
        row.width = width(row.node);
        row.state = 'recovered';
        row.reason = probe ? 'empty-fixed-parent' : 'empty-auto-width';
        if (probe) row.fixedParentMeasurement = { phase: 'remeasured', beforeWidth: r.width, parentBeforeWidth: 0, afterWidth: row.width, reason: 'positive-width' };
    }
    function prepare() {
        if (stopped || preparing)
            return false;
        preparing = true;
        var live = [], groups = Object.create(null), changed = false;
        try {
            rows.forEach(function (row) {
                if (row.assignedId && row.node.id !== row.assignedId) {
                    assignmentBlocked.add(row.node);
                    row.assignedId = null;
                }
            });
            var legacy = [];
            if (settings.legacySelector)
                try { legacy = doc.querySelectorAll(settings.legacySelector); } catch (_) { }
            for (var candidate = 0; candidate < legacy.length; candidate++) {
                var host = legacy[candidate];
                if (host.id || assignmentBlocked.has(host))
                    continue;
                var candidateId = host.getAttribute('data-slot') || host.getAttribute('data-ad') || host.getAttribute('data-gpt');
                if (ids.indexOf(candidateId) === -1 || closed[candidateId] || hooks.closed && hooks.closed(candidateId))
                    continue;
                host.id = candidateId;
                record(host, candidateId).assignedId = candidateId;
            }
            var nodes = doc.querySelectorAll('[id]');
            for (var i = 0; i < nodes.length; i++)
                if (ids.indexOf(nodes[i].id) !== -1) {
                    var row = record(nodes[i], nodes[i].id);
                    live.push(row);
                    (groups[row.id] || (groups[row.id] = [])).push(row);
                }
            rows.forEach(function (row) {
                if (live.indexOf(row) === -1) {
                    release(row);
                    releaseIdentity(row);
                }
            });
            rows = live;
            Object.keys(groups).forEach(function (id) {
                var group = groups[id];
                group.forEach(function (row, index) { row.index = index + 1; assess(row, false); });
                var visibleOnly = settings.duplicateDomIds === 'visible-only';
                var chosen = visibleOnly ? group.filter(function (row) { return row.state === 'measured'; })[0] : group[0];
                if (!chosen && visibleOnly)
                    chosen = group.filter(function (row) { return row.owned && row.current && row.state === 'recovered'; })[0];
                if (chosen)
                    assess(chosen, true);
                if ((!chosen || chosen.state === 'waiting') && visibleOnly) {
                    chosen = null;
                    for (var index = 0; index < group.length; index++) {
                        assess(group[index], true);
                        if (group[index].state === 'recovered' || group[index].state === 'measured') {
                            chosen = group[index];
                            break;
                        }
                    }
                }
                group.forEach(function (row) {
                    if (row !== chosen && row.owned) {
                        release(row);
                        row.width = width(row.node);
                        row.state = 'waiting';
                        row.reason = 'inactive-copy';
                    }
                });
            });
            var next = rows.map(function (row) { return row.token + ':' + row.state + ':' + row.reason + ':' + !!row.owned; }).join('|');
            changed = signature !== next;
            signature = next;
            var nextWatched = [];
            rows.forEach(function (row) {
                if (row.reason === 'closed')
                    return;
                for (var node = row.node; node; node = node.parentElement)
                    if (nextWatched.indexOf(node) === -1)
                        nextWatched.push(node);
            });
            if (ro) {
                watched.forEach(function (node) {
                    if (nextWatched.indexOf(node) === -1)
                        ro.unobserve(node);
                });
                nextWatched.forEach(function (node) {
                    if (watched.indexOf(node) === -1)
                        ro.observe(node);
                });
            }
            watched = nextWatched;
        }
        finally {
            preparing = false;
        }
        // Admission can measure before the observer callback. Preserve that
        // transition until its deferred owner has notified slot discovery.
        if (changed && started) {
            pendingWake = true;
            schedule();
        }
        return changed;
    }
    function prefer(list) { return list.slice().sort(function (a, b) { var ar = rows.filter(function (r) { return r.node === a; })[0], br = rows.filter(function (r) { return r.node === b; })[0]; return (ar && ar.owned ? 1 : 0) - (br && br.owned ? 1 : 0); }); }
    function visible(node, id) { return !stopped && !reason(node, id, true); }
    function schedule() {
        if (stopped || timer !== null)
            return;
        timer = win.setTimeout(function () {
            // Keep the timer owned while prepare coalesces this checkpoint.
            // A change found here must not queue a redundant timer itself.
            prepare();
            timer = null;
            if (pendingWake || forceWake) {
                pendingWake = false;
                forceWake = false;
                hooks.wake();
            }
        }, 40);
    }
    function wake() { forceWake = true; schedule(); }
    function select(id, node) {
        rows.forEach(function (row) {
            if (row.id === id)
                row.current = row.node === node;
        });
    }
    function hold(node, id) { return node && node.id === id && node.isConnected !== false && !closed[id] && !(hooks.closed && hooks.closed(id)) && hooks.eligible(id); }
    function close(id) {
        closed[id] = true;
        rows.forEach(function (row) {
            if (row.id === id) {
                release(row);
                releaseIdentity(row);
                row.current = false;
                row.state = 'waiting';
                row.reason = 'closed';
            }
        });
        schedule();
    }
    function start() {
        if (started || stopped)
            return;
        started = true;
        if (typeof win.ResizeObserver === 'function')
            ro = new win.ResizeObserver(schedule);
        if (typeof win.MutationObserver === 'function' && doc.documentElement) {
            observer = new win.MutationObserver(schedule);
            observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['id', 'class', 'style', 'hidden', 'media', 'disabled', 'href', 'data-slot', 'data-ad', 'data-gpt'] });
        }
        win.addEventListener('resize', schedule);
        win.addEventListener('orientationchange', schedule);
        doc.addEventListener('scroll', schedule, true);
        win.addEventListener('pagehide', pagehide);
        prepare();
    }
    function pagehide(event) {
        if (!event.persisted)
            stop();
    }
    function stop() {
        stopped = true;
        if (timer !== null)
            win.clearTimeout(timer);
        timer = null;
        pendingWake = false;
        if (observer)
            observer.disconnect();
        if (ro)
            ro.disconnect();
        win.removeEventListener('resize', schedule);
        win.removeEventListener('orientationchange', schedule);
        doc.removeEventListener('scroll', schedule, true);
        win.removeEventListener('pagehide', pagehide);
        rows.forEach(function (row) { release(row); releaseIdentity(row); });
        rows = [];
        watched = [];
    }
    function provisionalParent(id, parent) {
        return rows.some(function (row) { return row.id === id && row.owned && row.fixedParentMeasurement && row.fixedParentMeasurement.phase === 'remeasured' && row.node.parentElement === parent && width(parent) <= 1 && empty(row.node, id) && !reason(row.node, id, true); });
    }
    return { prepare: prepare, prefer: prefer, visible: visible, wake: wake, close: close, select: select, hold: hold, start: start, stop: stop, provisionalParent: provisionalParent, inspect: function (id) { var physical = ids.indexOf(id) !== -1; return { version: '3.41.4-preview.2', enabled: enabled, candidates: rows.filter(function (row) { return !id || (physical ? row.id === id : bindings[row.id].code === id); }).map(function (row) { return { domId: row.id, code: bindings[row.id].code, index: row.index, state: row.state, reason: row.reason, ownedMinWidth: !!row.owned, width: row.width, current: row.current, fixedParentMeasurement: row.fixedParentMeasurement || null }; }) }; } };
}
