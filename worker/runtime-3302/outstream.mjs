// Only the optional Outstream adapter owns these paths. Native video media
// types, video bidders, deals and normal responsive banners are independent.
export function specializeOutstream({body, source, edit, walk, read, helper, check, one}, input) {
  if (!input.options.enablePrebid) return;
  const {units, disabledRefreshCodes, cacheUrl} = input.outstream;
  if (disabledRefreshCodes.length || Object.keys(units).length || cacheUrl) return;

  const field = (object, name) => one(object.properties, p => (p.key.name ?? p.key.value) === name).value;
  const settings = read('AD_OUTSTREAM');
  const codes = field(settings, 'disabledRefreshCodes');
  const configured = field(settings, 'units');
  check(codes.type === 'ArrayExpression' && !codes.elements.length && field(settings, 'cacheUrl').value === null &&
    configured.callee?.property?.name === 'assign' && configured.arguments.length === 2 &&
    configured.arguments[1].type === 'ObjectExpression' && !configured.arguments[1].properties.length);
  const names = ['applyOutstreamUnit', 'outstreamPlayerSize', 'installOutstreamRenderGuard'];
  const removed = new Set(names.map(name => helper(name)));
  removed.add(one(body, n => n.declarations?.length === 1 && n.declarations[0].init === settings));
  for (const name of ['getAdUnitRefreshRule', 'tryRefresh']) {
    removed.add(one(helper(name).body.body, n => {
      const list = n.test?.left?.callee?.object;
      return n.type === 'IfStatement' && !n.alternate && list?.object?.name === 'AD_OUTSTREAM' &&
        list.property.name === 'disabledRefreshCodes' && n.consequent.type === 'ReturnStatement';
    }));
  }
  removed.add(one(helper('configurePrebidReady').body.body, n => n.type === 'IfStatement' &&
    !n.alternate && n.consequent.expression?.callee?.name === 'installOutstreamRenderGuard'));
  const result = one(helper('adUnitFromCode').body.body, n => n.argument?.callee?.name === 'applyOutstreamUnit');
  check(result.type === 'ReturnStatement' && result.argument.arguments[0].name === 'unit');
  edit(result.argument, 'unit');

  // Without size-map video there is no late player-size decision. Keep the
  // existing copies, empty-request completion and contextual reporting hooks.
  const handoffs = read('_adContext').arguments[2];
  const request = field(handoffs, 'request').body.body;
  const filter = one(request, n => n.expression?.left?.property?.name === 'adUnits').expression.right;
  const map = filter.callee.object;
  check(filter.callee.property.name === 'filter' && filter.arguments[0].name === 'Boolean' &&
    map.callee.property.name === 'map' && map.callee.object.left.property.name === 'adUnits');
  edit(map, '(' + source.slice(map.callee.object.start, map.callee.object.end) + ')');
  const dispatch = field(handoffs, 'dispatch').body.body;
  const active = one(dispatch, n => n.declarations?.[0]?.id.name === 'active').declarations[0].init;
  check(active.callee.property.name === 'filter' && active.callee.object.left.name === 'slots');
  edit(active, '(slots || []).slice()');

  for (const node of removed) edit(node);
  walk(body, (node, parent) => {
    if (removed.has(node) || node === result.argument || node === map || node === active) return false;
    if (node.type === 'Identifier' && !(parent.type === 'Property' && parent.key === node && !parent.computed))
      check(node.name !== 'AD_OUTSTREAM' && !names.includes(node.name));
  });
}
