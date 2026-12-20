/** Optional structural policies; logical inventory and physical DOM identities stay separate. */
export function createLayoutReadiness(win, settings, hooks) {
    var doc = win.document, bindings = settings.bindings || [], policies = settings.policies || {}, timer = null, observer = null, resizeObserver = null, stopped = false, started = false;
    var signatures = Object.create(null), filled = Object.create(null), alignments = [], observed = [], renders = [], snapshots = Object.create(null);
    var centerings = [], centeringBlocked = new WeakSet();
    function codeOf(id) {
        for (var i = 0; i < bindings.length; i++)
            if (bindings[i].domId === id)
                return bindings[i].code;
        return null;
    }
    function domId(code) {
        for (var i = 0; i < bindings.length; i++)
            if (bindings[i].code === code)
                return bindings[i].domId;
        return code;
    }
    function owns(id) { return codeOf(id) !== null; }
    function policy(id) { return policies[codeOf(id)] || null; }
    function spacePolicy(id) { var p = policy(id); return p && p.availableSpace.enabled && !hooks.sticky(id) ? p.availableSpace : null; }
    function number(value) { var n = parseFloat(value); return isFinite(n) ? n : 0; }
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
    function closest(node, selector) { return node && selector && node.closest ? node.closest(selector) : null; }
    function budget(id) {
        var p = spacePolicy(id);
        if (!p)
            return null;
        var element = hooks.outer(id), r = rect(element);
        if (!element || !r || !element.isConnected)
            return 0;
        var left = 0, right = doc.documentElement.clientWidth || win.innerWidth || 0, carrier = closest(element, p.carrierSelector), cr = rect(carrier);
        if (p.anchor === 'carrier-left' && !cr)
            return 0;
        var leftAnchored = p.anchor === 'carrier-left' && !!cr, anchor = leftAnchored ? cr.left : cr ? (cr.left + cr.right) / 2 : (r.left + r.right) / 2;
        for (var parent = element.parentElement; parent; parent = parent.parentElement) {
            var ps = style(parent), pr = rect(parent);
            if (!ps || !pr)
                continue;
            if (ps.display === 'none' || ps.visibility === 'hidden' || ps.visibility === 'collapse' || number(ps.opacity) === 0)
                return 0;
            if (/^(hidden|clip|auto|scroll)$/.test(ps.overflowX) && !(hooks.provisionalParent && hooks.provisionalParent(id, parent))) {
                var clipLeft = pr.left + (parent.clientLeft || 0);
                left = Math.max(left, clipLeft);
                right = Math.min(right, clipLeft + parent.clientWidth);
            }
        }
        var available = leftAnchored ? Math.min(right - anchor, anchor >= left ? Infinity : 0) : 2 * Math.min(anchor - left, right - anchor);
        if (leftAnchored && !(hooks.provisionalParent && hooks.provisionalParent(id, carrier)))
            available = Math.min(available, carrier.clientWidth);
        var cap = closest(element, p.intrinsicCapSelector);
        if (cap && !(hooks.provisionalParent && hooks.provisionalParent(id, cap))) {
            var cs = style(cap);
            available = Math.min(available, cap.clientWidth - number(cs && cs.paddingLeft) - number(cs && cs.paddingRight));
        }
        return Math.max(0, Math.floor(available + 0.01));
    }
    function filter(id, sizes) {
        if (!spacePolicy(id))
            return sizes;
        var available = budget(id), list = sizes === 'fluid' ? ['fluid'] : Array.isArray(sizes) ? sizes : [];
        return list.filter(function (size) {
            if (size === 'fluid' || Array.isArray(size) && size.length === 1 && String(size[0]).toLowerCase() === 'fluid')
                return available > 0;
            return Array.isArray(size) && size.length >= 2 && number(size[0]) > 0 && number(size[1]) > 0 && number(size[0]) <= available;
        });
    }
    function currentSizes(id) { var cfg = hooks.config(id); return cfg ? (cfg.sizeMapName ? hooks.currentSizes(cfg.sizeMapName) : cfg.sizes || ['fluid']) : []; }
    function has(id) { return !spacePolicy(id) || filter(id, currentSizes(id)).length > 0; }
    function mapping(id, name, fallback) {
        if (!spacePolicy(id))
            return fallback;
        var rows = hooks.rows(name);
        if (!rows)
            return fallback;
        var builder = win.googletag.sizeMapping();
        rows.slice().sort(function (a, b) { return b.viewport[0] - a.viewport[0] || b.viewport[1] - a.viewport[1]; }).forEach(function (row) { builder = builder.addSize(row.viewport, filter(id, row.sizes)); });
        return builder.build();
    }
    function defer(slot) {
        var id = hooks.code(slot);
        if (owns(id) && !hooks.sticky(id) && hooks.current(slot))
            hooks.defer(slot);
    }
    function requestable(slot) {
        if (stopped)
            return false;
        var id = hooks.code(slot);
        if (!hooks.publisherRequestable(slot)) {
            defer(slot);
            return false;
        }
        if (!spacePolicy(id))
            return true;
        if (!hooks.current(slot) || !has(id)) {
            defer(slot);
            return false;
        }
        var cfg = hooks.config(id);
        try {
            if (cfg && cfg.sizeMapName)
                slot.defineSizeMapping(mapping(id, cfg.sizeMapName, null));
        }
        catch (_) {
            defer(slot);
            return false;
        }
        return true;
    }
    function creativeRoot(host) {
        if (!host)
            return null;
        var frame = host.querySelector('iframe[id^="google_ads_iframe_"]') || host.querySelector('[id^="google_ads_"] iframe'), root = frame;
        for (var node = frame && frame.parentElement; node && node !== host; node = node.parentElement)
            if (/^google_ads_/.test(node.id || ''))
                root = node;
        return root;
    }
    function restore(owned, property) {
        if (owned.node.style.getPropertyValue(property) === owned.value && owned.node.style.getPropertyPriority(property) === owned.ownedPriority) {
            if (owned.original)
                owned.node.style.setProperty(property, owned.original, owned.priority);
            else
                owned.node.style.removeProperty(property);
        }
    }
    function releaseAlignment(a) { restore(a, a.property); }
    // Only a current owned render can change GPT's generated native child.
    // Inherit leaves it alone; center is local even if native global config changes.
    function centerCreatives(renderedId) {
        var next = [];
        if (settings.centeringManaged) bindings.forEach(function (binding) {
            var p = policy(binding.domId), mode = p && p.centering || 'inherit';
            if (mode === 'inherit' || !filled[binding.domId] || !hooks.current(filled[binding.domId])) return;
            var outer = hooks.outer(binding.domId), host = hooks.element(binding.domId), slot = filled[binding.domId], node = creativeRoot(host);
            if (!outer || !outer.isConnected || !node || node === host || node.tagName === 'IFRAME' || centeringBlocked.has(node)) return;
            var frame = host.querySelector('iframe[id^="google_ads_iframe_"]');
            if (!frame || node.id !== frame.id + '__container__' || !slot.getSlotElementId || slot.getSlotElementId() !== host.id) return;
            var previous = centerings.filter(function (record) { return record.node === node; });
            var changed = previous.filter(function (record) { return node.style.getPropertyValue(record.property) !== record.value || node.style.getPropertyPriority(record.property) !== record.ownedPriority; });
            var nativeReset = changed.length && changed.every(function (record) { return node.style.getPropertyValue(record.property) === record.original && node.style.getPropertyPriority(record.property) === record.priority; });
            if (changed.length && renderedId !== binding.domId) {
                previous.forEach(function (record) { restore(record, record.property); });
                if (!nativeReset) centeringBlocked.add(node);
                return;
            }
            if (changed.length && !nativeReset) {
                previous.forEach(function (record) { restore(record, record.property); });
                centeringBlocked.add(node);
                return;
            }
            ['margin-left', 'margin-right', 'text-align'].forEach(function (property) {
                var record = previous.filter(function (row) { return row.property === property; })[0];
                if (!record) {
                    if (renderedId !== binding.domId) return;
                    var nativeValue = property === 'text-align' ? 'center' : 'auto';
                    var original = node.style.getPropertyValue(property), desired = mode === 'center' ? nativeValue : '';
                    if (node.style.getPropertyPriority(property) || original !== nativeValue && original !== '' || original === desired) return;
                    record = { node: node, property: property, original: original, priority: '', ownedPriority: '', value: desired };
                }
                if (record.value) node.style.setProperty(property, record.value, record.ownedPriority);
                else node.style.removeProperty(property);
                next.push(record);
            });
        });
        centerings.forEach(function (record) { if (next.indexOf(record) === -1) restore(record, record.property); });
        centerings = next;
    }
    function align() {
        var next = [];
        bindings.forEach(function (binding) {
            var id = binding.domId, p = policy(id), rule = p && p.contentAlignment, outer = hooks.outer(id), host = hooks.element(id), node = rule && closest(outer, rule.containerSelector);
            if (filled[id] && (!hooks.current(filled[id]) || !outer || !outer.isConnected))
                delete filled[id];
            var previous = alignments.filter(function (a) { return a.id === id; })[0];
            if (!rule || !rule.enabled || hooks.sticky(id) || (win.innerWidth || 0) < rule.minViewportWidth || !filled[id] || !hooks.current(filled[id]) || !outer || !outer.isConnected || !node || !creativeRoot(host)) {
                if (previous)
                    releaseAlignment(previous);
                return;
            }
            var property = rule.side === 'left' ? 'margin-left' : 'margin-right';
            if (previous && (previous.node !== node || previous.property !== property)) {
                releaseAlignment(previous);
                previous = null;
            }
            if (previous && (node.style.getPropertyValue(property) !== previous.value || node.style.getPropertyPriority(property) !== previous.ownedPriority))
                previous = null;
            if (next.some(function (a) { return a.node === node && a.property === property; }))
                return;
            var a = previous || { id: id, node: node, property: property, original: node.style.getPropertyValue(property), priority: node.style.getPropertyPriority(property), ownedPriority: node.style.getPropertyPriority(property), base: number(style(node).getPropertyValue(property)), value: null };
            var measured = node.offsetWidth;
            if (measured <= 0) {
                if (previous)
                    releaseAlignment(previous);
                return;
            }
            var value = (a.base + rule.referenceOuterWidth - measured + rule.gapPx) + 'px';
            if (node.style.getPropertyValue(property) !== value || node.style.getPropertyPriority(property) !== a.ownedPriority)
                node.style.setProperty(property, value, a.ownedPriority);
            a.value = node.style.getPropertyValue(property);
            next.push(a);
        });
        alignments = next;
    }
    function releaseCreative(record) {
        if (record.hidden) {
            restore(record.hidden, 'display');
            record.hidden = null;
        }
    }
    function presentCreatives() {
        renders = renders.filter(function (record) {
            var outer = hooks.outer(record.id);
            if (!hooks.current(record.slot) || !outer || !outer.isConnected) {
                releaseCreative(record);
                return false;
            }
            var root = creativeRoot(hooks.element(record.id));
            if (record.hidden && record.hidden.node !== root)
                releaseCreative(record);
            if (!root || record.width <= budget(record.id)) {
                releaseCreative(record);
                return true;
            }
            if (record.hidden && (root.style.getPropertyValue('display') !== 'none' || root.style.getPropertyPriority('display') !== record.hidden.ownedPriority))
                record.hidden = null;
            if (!record.hidden)
                record.hidden = { node: root, original: root.style.getPropertyValue('display'), priority: root.style.getPropertyPriority('display'), ownedPriority: root.style.getPropertyPriority('display'), value: 'none' };
            if (root.style.getPropertyValue('display') !== 'none' || root.style.getPropertyPriority('display') !== record.hidden.ownedPriority)
                root.style.setProperty('display', 'none', record.hidden.ownedPriority);
            return true;
        });
    }
    function update() {
        if (stopped)
            return;
        centerCreatives();
        align();
        presentCreatives();
        var changed = [], nextObserved = [];
        function watch(node) {
            if (node && node.isConnected && nextObserved.indexOf(node) === -1)
                nextObserved.push(node);
        }
        bindings.forEach(function (binding) {
            var id = binding.domId, p = policy(id);
            if (!p)
                return;
            for (var parent = hooks.outer(id); parent; parent = parent.parentElement)
                watch(parent);
            var admitted = filter(id, currentSizes(id)), signature = JSON.stringify(admitted);
            var missingCarrier = p.availableSpace.enabled && p.availableSpace.anchor === 'carrier-left' && !closest(hooks.outer(id), p.availableSpace.carrierSelector);
            snapshots[id] = { enabled: !!(p.availableSpace.enabled || p.contentAlignment.enabled || p.centering !== 'inherit'), code: binding.code, domId: id, centering: p.centering || 'inherit', effectiveCentering: p.centering === 'publisher-css' ? 'publisher-css' : 'center', budget: budget(id), admitted: admitted, reason: missingCarrier ? 'missing-carrier' : spacePolicy(id) && !admitted.length ? 'no-size-fits' : spacePolicy(id) ? 'eligible' : 'exempt' };
            if (signatures[id] !== signature) {
                signatures[id] = signature;
                changed.push(id);
            }
        });
        alignments.forEach(function (a) { watch(a.node); });
        renders.forEach(function (record) { watch(creativeRoot(hooks.element(record.id))); });
        if (resizeObserver) {
            observed.forEach(function (node) {
                if (nextObserved.indexOf(node) === -1)
                    resizeObserver.unobserve(node);
            });
            nextObserved.forEach(function (node) {
                if (observed.indexOf(node) === -1)
                    resizeObserver.observe(node);
            });
        }
        observed = nextObserved;
        if (changed.length)
            hooks.wake(changed);
    }
    function schedule() {
        if (stopped || timer !== null)
            return;
        timer = win.setTimeout(function () { timer = null; update(); }, 40);
    }
    function rendered(event) {
        if (!event || !hooks.current(event.slot))
            return;
        var id = hooks.code(event.slot);
        if (!owns(id))
            return;
        var active = policy(id);
        if (!active || !active.availableSpace.enabled && !active.contentAlignment.enabled && (!active.centering || active.centering === 'inherit'))
            return;
        filled[id] = event.isEmpty ? null : event.slot;
        centerCreatives(id);
        if (spacePolicy(id)) {
            renders = renders.filter(function (record) {
                if (record.slot === event.slot) {
                    releaseCreative(record);
                    return false;
                }
                return true;
            });
            if (!event.isEmpty && Array.isArray(event.size) && number(event.size[0]) > 0)
                renders.push({ slot: event.slot, id: id, width: number(event.size[0]), hidden: null });
        }
        schedule();
    }
    function pagehide(event) {
        if (!event.persisted)
            stop();
    }
    function start() {
        if (started || stopped)
            return;
        started = true;
        if (!settings.centeringManaged && !bindings.some(function (binding) { var p = policy(binding.domId); return p && (p.availableSpace.enabled || p.contentAlignment.enabled); }))
            return;
        if (typeof win.ResizeObserver === 'function')
            resizeObserver = new win.ResizeObserver(schedule);
        if (typeof win.MutationObserver === 'function' && doc.documentElement) {
            observer = new win.MutationObserver(schedule);
            observer.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
        }
        win.addEventListener('resize', schedule);
        win.addEventListener('orientationchange', schedule);
        doc.addEventListener('scroll', schedule, true);
        win.addEventListener('pagehide', pagehide);
        update();
    }
    function stop() {
        stopped = true;
        if (timer !== null)
            win.clearTimeout(timer);
        timer = null;
        if (observer)
            observer.disconnect();
        if (resizeObserver)
            resizeObserver.disconnect();
        win.removeEventListener('resize', schedule);
        win.removeEventListener('orientationchange', schedule);
        doc.removeEventListener('scroll', schedule, true);
        win.removeEventListener('pagehide', pagehide);
        observed = [];
        alignments.forEach(releaseAlignment);
        alignments = [];
        centerings.forEach(function (record) { restore(record, record.property); });
        centerings = [];
        renders.forEach(releaseCreative);
        renders = [];
        filled = Object.create(null);
    }
    return { budget: budget, filter: filter, mapping: mapping, has: has, requestable: requestable, defer: defer, rendered: rendered, start: start, stop: stop, update: update, inspect: function (code) { var id = domId(code); return JSON.parse(JSON.stringify(snapshots[id] || { enabled: false, code: codeOf(id) || code, domId: id, budget: null, admitted: [], reason: 'no-policy' })); } };
}
