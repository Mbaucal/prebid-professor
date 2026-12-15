// TakeOver includes its own codeless Interstitial guard and no-fill fallback.
// The compiled flag covers both legacy settings and mapped overlay positions.
// A zero close interval is valid. Neither a unit name nor a timer is a switch.
export function specializeTakeover({body, source, edit, walk, read, helper, check, one}, input) {
  const enabled = read('TAKEOVER_ENABLED');
  check(typeof enabled.value === 'boolean');
  if (input) check(enabled.value === !!input.options.takeOver?.enabled);
  if (enabled.value) return;
  check(read('AD_OVERLAY').value === null);

  const removed = new Set([helper('adGeoFallbackAllowed')]);
  const ownsVariable = name => /^(?:TAKEOVER_|_takeOver)/.test(name) ||
    name === 'AD_INTERSTITIAL_RULES' || name === 'AD_OVERLAY';
  for (const node of body) {
    if (node.type === 'VariableDeclaration' && ownsVariable(node.declarations[0].id.name)) {
      check(node.declarations.length === 1);
      removed.add(node);
    }
    if (node.type === 'FunctionDeclaration' && /takeOver/i.test(node.id.name)) removed.add(node);
  }
  for (const name of ['TAKEOVER_ACTIVE_FOR_PAGE', 'takeOverDebug']) {
    removed.add(one(body, n => n.expression?.left?.object?.name === 'window' &&
      n.expression.left.property.name === name));
  }
  removed.add(one(body, n => n.expression?.callee?.name === 'applyTakeOverCodelessLinkBlock'));
  for (const node of removed) edit(node);

  const geo = read('AD_GEO_STATE').properties;
  const first = geo.findIndex(n => n.key.name === 'fallbackReason');
  check(first >= 0 && geo[first + 1].key.name === 'fallbackAllowed' && geo[first + 2].key.name === 'stickyCheck');
  edit({start:geo[first].start, end:geo[first + 2].start});

  const calls = new Map([['takeOverEnsureCodelessGuard', 1], ['takeOverDisplayCodelessGuard', 1],
    ['takeOverScheduleCodelessSweep', 1], ['initTakeOver', 2]]);
  const fragment = n => '(' + source.slice(n.start, n.end) + ')';
  const matchesSlot = (n, name) => n?.operator === '===' && n.left.name === 'slot' && n.right.name === name;
  walk(body, (node, parent) => {
    if (removed.has(node)) return false;
    if (node.type === 'TryStatement') {
      const call = node.block.body[0]?.expression?.callee?.name;
      if (calls.has(call)) {
        check(node.block.body.length === 1 && !node.finalizer);
        calls.set(call, calls.get(call) - 1);
        edit(node);
        return false;
      }
    }
    if (node.type === 'IfStatement' && (node.test.left?.property?.name === '__TAKEOVER_CODELESS_GUARD_SLOT' ||
      node.test.left?.name === 'AD_OVERLAY')) {
      check(!node.alternate);
      edit(node);
      return false;
    }
    // Keep ordinary slot lookup, ownership, GAM reporting and refresh accounting.
    if (node.type === 'ConditionalExpression' && (node.consequent.object?.name === 'AD_OVERLAY' ||
      node.consequent.name === '_takeOverSlot')) {
      edit(node, fragment(node.alternate));
      return false;
    }
    if (node.operator === '||' && matchesSlot(node.right, '_takeOverCodelessGuardSlot')) {
      if (matchesSlot(node.left, '_takeOverSlot')) edit(node, 'slot === null');
      else {
        check(node.left.operator === '||' && matchesSlot(node.left.right, '_takeOverSlot'));
        edit(node, fragment(node.left.left));
      }
      return false;
    }
    if (node.operator === '&&' && node.right.left?.argument?.name === 'AD_OVERLAY') {
      check(node.left.right?.value === 'Interstitial');
      edit(node, fragment(node.left));
      return false;
    }
    if (node.operator === '&&' && node.left.left?.name === 'HAS_PREBID' &&
      node.left.right?.right?.name === '_takeOverCodelessGuardSlot') {
      edit(node, 'HAS_PREBID && slot !== null');
      return false;
    }
    if (node.type === 'AssignmentExpression' && node.left.object?.name === 'adRuleStyle' &&
      node.left.property.name === 'textContent' && typeof node.right.value === 'string') {
      // Drop only the fixed header comment. Preserve all generated CSS escapes.
      const header = '/* Responsive reserved height from fixed Sizes; not a creative height limit. Sticky and TakeOver are excluded. */';
      const start = node.right.start + 1;
      if (source.startsWith(header, start)) edit({start, end:start + header.length});
    }
    // Fail compilation if new executable references escape specialization.
    // A publisher-supplied map or targeting key may have the same spelling.
    if (node.type === 'Identifier' && !(parent.type === 'Property' && parent.key === node && !parent.computed)) {
      check(!ownsVariable(node.name) && !/takeOver/i.test(node.name));
    }
  });
  check([...calls.values()].every(count => count === 0));
}
