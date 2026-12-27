import {parse} from 'acorn';

function check(ok) {
  if (!ok) throw Error('3.30.2 inherited HTML runtime structure changed.');
}

function one(nodes, match) {
  const found = nodes.filter(match);
  check(found.length === 1);
  return found[0];
}

function walk(node, visit, parent = null) {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit, parent);
  } else if (node?.type && visit(node, parent) !== false) {
    for (const child of Object.values(node)) {
      if (child && typeof child === 'object') walk(child, visit, node);
    }
  }
}

// Each pass operates on compiler-owned nodes in the inherited wrapper. Never
// match or replace text inside publisher configuration, keywords or unit IDs.
export function transform(source, specialize, input) {
  const statements = parse(source, {ecmaVersion:2015}).body;
  const main = statements.at(-1);
  check(main.expression?.callee?.type === 'FunctionExpression');
  const body = main.expression.callee.body.body;
  const declarations = body.filter(n => n.type === 'VariableDeclaration').flatMap(n => n.declarations);
  const read = name => one(declarations, n => n.id.name === name).init;
  const helper = (name, scope = body) => one(scope, n => n.type === 'FunctionDeclaration' && n.id.name === name);
  const edits = [];
  const edit = (node, text = '') => edits.push({start:node.start, end:node.end, text});
  specialize({body, source, read, helper, check, one, walk, edit}, input);
  if (!edits.length) return source;
  let cursor = 0;
  const parts = [];
  for (const {start, end, text} of edits.sort((a, b) => a.start - b.start)) {
    check(start >= cursor && start <= end && end <= main.end);
    parts.push(source.slice(cursor, start), text);
    cursor = end;
  }
  parts.push(source.slice(cursor));
  return parts.join('');
}
