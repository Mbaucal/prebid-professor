// Sticky is selected by the validated target IDs, never by a placement name.
// Keep the inherited code for each enabled side, including its retry timers.
const bottomHelpers = [
  'getStickyHost', 'ensureStickyCss', 'ensureStickyClose', 'mountBottomClosePortal',
  'updateBottomClosePortalPosition', 'showSticky', 'hideSticky', 'adStickyDelay',
  'clearStickyTimer', 'scheduleStickyTimerDelay', 'scheduleStickyTimer', 'pauseStickyTimer',
  'resumeStickyTimer', 'clearStickyEmptyRetryTimer', 'scheduleStickyEmptyRetryDelay',
  'adDeferStickyEmptyRetry', 'scheduleStickyEmptyRetry', 'pauseStickyEmptyRetryTimer',
  'resumeStickyEmptyRetryTimer'
];
const topHelpers = [
  'getStickyTopHost', 'ensureStickyTopCss', 'ensureStickyTopClose', 'showStickyTop',
  'hideStickyTop', 'clearStickyTopTimer', 'scheduleStickyTopTimer', 'scheduleStickyTopEmptyRetry',
  'pauseStickyTopTimer', 'resumeStickyTopTimer', 'pauseStickyTopEmptyRetryTimer', 'resumeStickyTopEmptyRetryTimer'
];
const sharedHelpers = ['ensureStickyHostsExist', 'waitForHostAndButton', 'sizesMaxH',
  'computeTargetH', 'requestInitialSticky', 'setupStickyLazy'];

export function specializeSticky({body, source, edit, walk, read, helper, check, one}, input) {
  const {bottomAdUnitId, topAdUnitId} = input.options.sticky;
  const bottom = 'STICKY_TARGET_ID', top = 'STICKY_TOP_TARGET_ID';
  check(read(bottom).value === bottomAdUnitId && read(top).value === topAdUnitId);
  const absent = new Set();
  if (!bottomAdUnitId) absent.add(bottom);
  if (!topAdUnitId) absent.add(top);
  if (!absent.size) return;
  const none = absent.size === 2;
  const remove = new Set();
  const omittedNames = new Set();
  const replaced = new Set();
  const text = node => source.slice(node.start, node.end);
  const constants = new Map();
  function omit(helpers, variables) {
    for (const name of [...helpers, ...variables]) omittedNames.add(name);
    for (const name of helpers) remove.add(helper(name));
    for (const name of variables) {
      const init = read(name);
      remove.add(one(body, node => node.type === 'VariableDeclaration' &&
        node.declarations.length === 1 && node.declarations[0].init === init));
    }
  }
  if (!bottomAdUnitId) {
    omit(bottomHelpers, [bottom, '_sticky', 'STICKY_REFRESH_SEC', 'STICKY_EMPTY_RETRY_DELAYS',
      'STICKY_LAZY_ENABLED', 'STICKY_LAZY_SCROLL_PX', 'ALLOW_CLOSE_PORTAL']);
    constants.set('STICKY_LAZY_ENABLED', false).set('bottom', false).set('bottomFired', true);
    const start = body.some(n => n.type === 'FunctionDeclaration' && n.id.name === 'initAfterTakeOverCap')
      ? 'initAfterTakeOverCap' : 'init';
    remove.add(one(helper(start).body.body, node => node.type === 'TryStatement' &&
      node.block.body.length === 1 && node.block.body[0].expression?.callee?.name === 'ensureStickyCss'));
  }
  if (!topAdUnitId) {
    omit(topHelpers, [top, '_stickyTop', 'STICKY_TOP_REFRESH_SEC', 'STICKY_TOP_EMPTY_RETRY_DELAYS',
      'STICKY_TOP_LAZY_ENABLED', 'STICKY_TOP_LAZY_SCROLL_PX']);
    constants.set('STICKY_TOP_LAZY_ENABLED', false).set('topFired', true);
  }
  if (none) {
    omit(sharedHelpers, ['PREBID_TIMEOUT_STICKY']);
    constants.set('emptySticky', false);
    const fields = read('AD_GEO_STATE').properties;
    check(fields.length > 1 && fields.at(-1).key.name === 'stickyCheck');
    edit({start:fields.at(-2).end, end:fields.at(-1).end});
  }

  // Fold only the known Sticky predicates in shared paths. In particular,
  // the ordinary slot still uses the viewport check, dwell guard and batch queue.
  const nameOf = node => node.type === 'Identifier' ? node.name :
    node.type === 'MemberExpression' && !node.computed && node.object.name === 'window' ? node.property.name : undefined;
  function fold(node) {
    if (absent.has(nameOf(node))) return false;
    if (node.type === 'Identifier') return constants.get(node.name);
    if (node.type === 'BinaryExpression' && absent.has(nameOf(node.right))) {
      check(['id', 'code'].includes(node.left.name) && ['===', '!=='].includes(node.operator));
      return node.operator === '!==';
    }
    if (node.type === 'UnaryExpression' && node.operator === '!') {
      const argument = fold(node.argument);
      if (typeof argument === 'boolean') return !argument;
    }
    if (node.type !== 'LogicalExpression') return;
    const left = fold(node.left), right = fold(node.right);
    if (left === undefined && right === undefined) return;
    const identity = node.operator === '&&';
    if (typeof left === 'boolean') return left === identity ? (right ?? text(node.right)) : left;
    if (right === identity) return left ?? text(node.left);
    return '(' + (left ?? text(node.left)) + ')' + node.operator + '(' + (right ?? text(node.right)) + ')';
  }
  walk(body, (node, parent) => {
    if (replaced.has(node)) return false;
    if (remove.has(node)) {
      edit(node);
      return false;
    }
    if (node.type === 'VariableDeclaration') {
      const [first, second] = node.declarations;
      if (!bottomAdUnitId && second?.id.name === 'bottom') {
        check(first.id.name === 'id' && second.init.right.name === bottom);
        edit({start:first.end, end:second.end});
        replaced.add(second);
      }
      if ((!bottomAdUnitId && first.id.name === 'bottomFired') || (!topAdUnitId && first.id.name === 'topFired') ||
          (none && ['stickyHost','emptySticky'].includes(first.id.name))) {
        check(node.declarations.length === 1);
        edit(node);
        return false;
      }
      if (first.id.name === 'emptySticky') {
        const test = fold(first.init);
        check(typeof test === 'string');
        edit(first.init, test);
        replaced.add(first.init);
      }
    }
    if (node.type === 'ExpressionStatement') {
      const expr = node.expression;
      if (expr.type === 'AssignmentExpression' && (absent.has(nameOf(expr.left)) ||
          (!bottomAdUnitId && nameOf(expr.left) === 'getStickyHost'))) {
        edit(node);
        return false;
      }
      if (expr.type === 'CallExpression' && (
        (expr.callee.name === 'waitForHostAndButton' && absent.has(expr.arguments[0].name)) ||
        (!bottomAdUnitId && ['pauseStickyTimer','resumeStickyTimer','pauseStickyEmptyRetryTimer','resumeStickyEmptyRetryTimer'].includes(expr.callee.name)) ||
        (none && ['ensureStickyHostsExist','setupStickyLazy'].includes(expr.callee.name)))) {
        edit(node);
        return false;
      }
    }
    if (node.type === 'ArrayExpression' && node.elements[0]?.name === top) {
      check(node.elements.length === 2 && node.elements[1].name === bottom);
      edit(node, '[' + (bottomAdUnitId ? bottom : top) + ']');
      return false;
    }
    if (node.type === 'IfStatement') {
      const test = fold(node.test);
      if (typeof test === 'boolean') {
        check(parent.type === 'BlockStatement');
        const kept = test ? node.consequent : node.alternate;
        edit(node, kept ? text(kept) : '');
        return false;
      }
      if (test !== undefined) {
        edit(node.test, test);
        replaced.add(node.test);
      }
    }
    // New references in shared execution paths need explicit review. Leave
    // keys in user-provided rule and bidder objects untouched.
    if (node.type === 'Identifier' && !(parent.type === 'Property' && parent.key === node && !parent.computed))
      check(!omittedNames.has(node.name));
    if (none && node.type === 'Identifier' && node.name === 'hasNonStickyWrapper' &&
        (node === parent.id || node === parent.callee)) edit(node, 'hasIdentifiedWrapper');
    if (none && node.type === 'Literal' && node.value === 'only sticky wrappers' &&
        parent.callee?.name === 'scheduleDefineSlotsRetry') edit(node, '"no wrapper IDs"');
  });
}
