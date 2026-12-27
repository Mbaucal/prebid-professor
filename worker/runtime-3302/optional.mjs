export function specializeOptional({body, source, edit, read, helper, check, walk, one}, input) {
  if (!input.contextualSignals.enabled) {
    // Preserve both handoffs verbatim. They also own the late Outstream
    // size check and the reporting path for a TakeOver fallback.
    const context = read('_adContext');
    check(context.callee.name === 'createContextualSignals' &&
      one(context.arguments[1].properties, p => (p.key.name ?? p.key.value) === 'enabled').value.value === false);
    edit(helper('createContextualSignals'));
    const handoffs = context.arguments[2];
    check(handoffs.type === 'ObjectExpression');
    edit(context, source.slice(handoffs.start, handoffs.end));
    walk(body, (node, parent) => {
      if (node.type !== 'MemberExpression' || node.object.name !== '_adContext') return;
      const method = node.property.name;
      if (method === 'configurePrebid') {
        check(parent.type === 'CallExpression');
        edit(parent, 'void 0');
      } else if (method === 'finished') {
        check(parent.type === 'Property' && parent.key.name === 'contextFinished');
        edit(node, 'null');
      } else {
        check(method === 'dispatch' || method === 'request');
      }
    });
  }
}

// The generator always emits the effective refresh switch, including any
// position overrides. Sticky retries have their own schedule and share the
// request guard. Initial requests still need the common dispatch bookkeeping.
export function specializeScheduling({body, source, edit, read, helper, check, walk, one}, input) {
  const omit = name => edit(one(body, n => n.declarations?.length === 1 && n.declarations[0].id.name === name));
  const start = helper('startAfterGptAndConsent');
  function removeTimer(name) {
    const timers = [];
    walk(start, n => {
      if (n.expression?.callee?.name === 'setTimeout' && n.expression.arguments[0]?.name === name) timers.push(n);
    });
    check(timers.length === 1);
    edit(timers[0]);
    edit(helper(name));
  }
  const sticky = input.options.sticky;
  if (read('REFRESH_ENABLED').value === false) {
    removeTimer('setupAutoRefresh');
    omit('REFRESH_ENABLED');
    if (!sticky.bottomAdUnitId && !sticky.topAdUnitId) {
      for (const name of ['scheduleRefreshGuardRetry','canRefreshSlotNow','tryRefresh','enqueueRefresh','flushRefreshQueue',
        'pauseAllRefreshTimers','resumeAllRefreshTimers']) edit(helper(name));
      for (const name of ['_batchTimer','_refreshQueue','REFRESH_BATCH_WINDOW_MS','REFRESH_EXCLUDE_IDS','GAM_NOREFRESH_ADVERTISER_IDS']) omit(name);
      const listeners = body.filter(n => {
        const call = n.expression;
        if (call?.callee?.property?.name !== 'addEventListener') return false;
        const [event, callback] = call.arguments;
        if (event.value === 'visibilitychange') return callback.body?.body[0]?.consequent?.expression?.callee?.name === 'pauseAllRefreshTimers';
        return ['pauseAllRefreshTimers','resumeAllRefreshTimers'].includes(callback.name);
      });
      check(listeners.length === 3);
      for (const listener of listeners) edit(listener);
    }
  }

  // A missing BTF rule means legacy lazy display. It is safe to drop that
  // observer only when every possible BTF position is covered by a saved rule.
  const rules = input.lazyRules;
  const covered = rules.__DEFAULT__ || rules.__BTF__ ||
    (read('UNIT_RANGE').value === null && input.core.explicitUnits.every(unit =>
      unit.type === 'ATF' || Object.hasOwn(rules, unit.id)));
  if (covered) removeTimer('wireLazyBtf');
  if (!Object.keys(rules).length) {
    // No configured observer. Keep the native late/resize ATF and BTF paths.
    omit('AD_LAZY');
    omit('AD_LAZY_STARTED');
    edit(helper('adWireConfiguredLazy'));
    edit(helper('adLazyRule'));
    for (const scope of ['adViewportInstallInitialResume', 'adHandleLateSlots', ...(covered ? [] : ['wireLazyBtf'])]) {
      walk(helper(scope), n => {
        if (n.type === 'VariableDeclaration' && n.declarations[1]?.init?.callee?.name === 'adLazyRule') {
          check(n.declarations.length === 2 && n.declarations[1].id.name === 'lazy');
          edit({start:n.declarations[0].end, end:n.declarations[1].end});
        }
        if (n.type === 'IfStatement' && (['lazy','AD_LAZY_STARTED'].includes(n.test.name) || n.test.callee?.name === 'adLazyRule')) {
          check(!n.alternate);
          edit(n);
          return false;
        }
      });
    }
  } else if (Object.values(rules).every(rule => !rule.enabled)) {
    // Disabled BTF rules actively dispatch once. Retain that dispatch, including
    // the auction when enabled, but omit the unreachable per-slot observers.
    const callback = one(helper('adWireConfiguredLazy').body.body, n =>
      n.expression?.callee?.property?.name === 'forEach').expression.arguments[0].body.body;
    const immediate = one(callback, n => n.type === 'IfStatement' &&
      n.test.operator === '||' && n.test.left?.argument?.object?.name === 'rule' && n.test.left.argument.property.name === 'enabled');
    check(callback.at(-1).expression?.callee?.object?.name === 'renderIO');
    edit({start:immediate.start, end:callback.at(-1).end}, source.slice(immediate.consequent.start, immediate.consequent.end));
  }
}
