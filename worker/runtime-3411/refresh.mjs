import {parse} from 'acorn';
import {refreshBrowser3411} from './refresh-browser.mjs';
import {runtimeBody3411} from './publisher.mjs';

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (node.type && visit(node) === false) return;
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) child.forEach(item => walk(item, visit));
    else if (child && typeof child === 'object') walk(child, visit);
  }
}

// Both the raw compiler and the artifact producer pass through this boundary.
// Locate only inherited program structure, never publisher strings or selectors.
export function patchRefresh3411(source, input) {
  const ast = parse(source, {ecmaVersion: 2015});
  const roots = ast.body.filter(n => n.expression?.callee?.type === 'FunctionExpression');
  const requireOne = (items, label) => {
    if (items.length !== 1) throw Error('3.40 refresh boundary changed: ' + label + ' (' + items.length + ').');
    return items[0];
  };
  const body = runtimeBody3411(source);
  const declarations = name => body.filter(n => n.type === 'FunctionDeclaration' && n.id.name === name);
  const helper = name => requireOne(declarations(name), name);
  const member = (fn, key) => {
    const obj = requireOne(helper(fn).body.body.filter(n => n.type === 'ReturnStatement'), fn+' return').argument;
    return requireOne(obj.properties.filter(p => p.key?.name === key), fn+' '+key).value;
  };
  const edits = [];
  function replace(node, text) { edits.push({start:node.start,end:node.end,text}); }
  function insert(pos, text) { edits.push({start:pos,end:pos,text}); }
  const gate = requireOne(body.filter(n => n.expression?.callee?.body?.body?.some?.(f =>
    f.type === 'FunctionDeclaration' && f.id.name === 'wrapGPT')), 'inherited GPT gate');
  const scheduling = declarations('tryRefresh').length > 0;
  const automatic = declarations('setupAutoRefresh').length > 0;
  const sticky = declarations('scheduleStickyTimerDelay').length > 0;
  if (scheduling !== (automatic || sticky)) throw Error('3.40 scheduling specialization changed.');
  if (scheduling) {
    for (const name of ['scheduleRefreshGuardRetry','canRefreshSlotNow','tryRefresh','enqueueRefresh','flushRefreshQueue'])
      replace(helper(name), '');
    for (const name of ['_batchTimer','_refreshQueue','REFRESH_BATCH_WINDOW_MS'])
      replace(requireOne(body.filter(n => n.declarations?.length === 1 && n.declarations[0].id.name === name),name),'');
  }
  if (automatic) replace(helper('setupAutoRefresh').body, '{ adRefresh340.start(); }');
  if (sticky) {
    // Filled Sticky uses the same dwell cycle but keeps its immediate handoff.
    // Only the inherited, bounded empty/1x1 timer may issue an empty retry.
    replace(helper('scheduleStickyTimerDelay').body, '{adRefresh340.sticky();}');
    const retries = [];
    walk(helper('scheduleStickyEmptyRetryDelay'), n => {
      if (n.callee?.name === 'tryRefresh') retries.push(n);
    });
    replace(requireOne(retries, 'empty Sticky retry'), 'adRefresh340.retry(slot)');
  }

  replace(gate, refreshBrowser3411(input.revenueOptimization?.units || {}, automatic));
  replace(member('createGamReporting','dispatch').body,
    '{return adRefresh340.dispatch(service,list,options,send,state);}');
  const retire = [], rendered = [];
  walk(ast, n => {
    if (n.type !== 'ExpressionStatement') return;
    const expr = n.expression;
    if (expr.operator === 'delete' && expr.argument.object?.name === '_adRefreshPending' && expr.argument.property?.name === 'code') retire.push(n);
    if (expr.callee?.object?.name === '_adLayoutReadiness' && expr.callee.property?.name === 'rendered') rendered.push(n);
    if (expr.type === 'AssignmentExpression' && expr.left.object?.name === '_sticky' && expr.left.property?.name === 'closed' && expr.right.value === true)
      insert(n.end, ';if(adRefresh340)adRefresh340.close();');
  });
  if(retire.length!==1)throw Error('HTML3411 expected one physical slot retirement.');
  const render=requireOne(rendered,'render');
  insert(render.end, ';adRefresh340.rendered('+source.slice(render.expression.arguments[0].start,render.expression.arguments[0].end)+');');
  // A mixed program can render Sticky before the inherited delayed startup.
  // Install the genuine visibility listener before that first event is lost;
  // each position still passes its own refresh-enabled policy in rendered().
  const controller=refreshBrowser3411(input.revenueOptimization?.units || {},automatic);
  const installed=edits.find(edit=>edit.start===gate.start&&edit.end===gate.end);
  const returned='return {cancel:function(slot,reason,operation)';
  if(controller.split(returned).length!==2)throw Error('HTML3411 refresh lifecycle boundary changed.');
  installed.text=controller.replace(returned,
    (sticky&&input.options.sticky.bottomAdUnitId?'start();':'window.__ADS_PAUSE_DWELL=pause;window.__ADS_RESUME_DWELL=resume;')+returned);
  let cursor = 0, out = '';
  for (const edit of edits.sort((a,b) => a.start-b.start || a.end-b.end)) {
    if (edit.start < cursor) throw Error('3.40 refresh compiler edits overlap.');
    out += source.slice(cursor,edit.start)+edit.text;
    cursor = edit.end;
  }
  out += source.slice(cursor);
  parse(out,{ecmaVersion:2015});
  return out;
}
