import {parse} from 'acorn';
import {compileRuntime336} from '../runtime-336/compiler.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
export {idempotentStickyStyles} from '../runtime-336/compiler.mjs';

function nodes(root, predicate) {
  const result = [];
  (function walk(node, parents) {
    if (!node || typeof node !== 'object') return;
    if (predicate(node, parents)) result.push(node);
    parents.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(child => walk(child, parents));
      else if (value && typeof value === 'object') walk(value, parents);
    }
    parents.pop();
  })(root, []);
  return result;
}

function once(source, before, after) {
  if (source.split(before).length !== 2) throw Error('3.36.1 expected one lifecycle boundary: ' + before.trim());
  return source.replace(before, () => after);
}

function changeFunction(source, name, transform) {
  const found = nodes(parse(source, {ecmaVersion:2015}), node =>
    node.type === 'FunctionDeclaration' && node.id?.name === name);
  if (found.length !== 1) throw Error('3.36.1 expected one ' + name);
  const [node] = found;
  return source.slice(0, node.start) + transform(source.slice(node.start, node.end)) + source.slice(node.end);
}

// Only rewrite known runtime metadata. Publisher data can also contain version strings.
function reprofile(source) {
  const edits = nodes(parse(source, {ecmaVersion:2015}), (node, parents) => {
    if (node.type !== 'Literal') return false;
    if (node.value === 'ad-runtime-3.36.0') return parents.some(parent =>
      parent.type === 'CallExpression' && parent.callee?.name === 'initializeAdRuntimeMetadata');
    const field = parents.at(-1);
    if (node.value !== '3.36.0' || field?.type !== 'Property' ||
        !['version','runtimeVersion'].includes(field.key?.name ?? field.key?.value)) return false;
    return parents.some(parent =>
      parent.type === 'VariableDeclarator' && parent.id?.name === 'AD_BID_CACHE' ||
      parent.type === 'FunctionDeclaration' && parent.id?.name === 'createAdLifecycle' ||
      parent.type === 'CallExpression' && parent.callee?.property?.name === 'defineProperty' &&
        ['__AD_VIEWABILITY','__AD_FLOORS'].includes(parent.arguments[1]?.value));
  });
  for (const edit of edits.reverse()) {
    const value = edit.value === '3.36.0' ? '3.36.1' : 'ad-runtime-3.36.1';
    source = source.slice(0, edit.start) + JSON.stringify(value) + source.slice(edit.end);
  }
  return source;
}

// The viewport alone overstates the visible area of a banner inside a clipped
// column. Use the scrollport's client box, with a bounding-box fallback for
// non-HTML ancestors. Do not change Sticky's own hidden prefill behavior.
const clipBox = `if(ordinary && style){
        if(parseFloat(style.opacity)===0)return absent;
        var clipX=clips(style.overflowX||style.overflow),clipY=clips(style.overflowY||style.overflow);
        if(parent!==node && parent!==doc.body && parent!==doc.documentElement &&
           (clipX||clipY) && typeof parent.getBoundingClientRect==='function'){
          var bounds=parent.getBoundingClientRect();
          if(clipX){
            var left=bounds.left+(parent.clientLeft||0);
            clipLeft=Math.max(clipLeft,left);
            clipRight=Math.min(clipRight,bounds.right,typeof parent.clientWidth==='number'?left+parent.clientWidth:bounds.right);
          }
          if(clipY){
            var top=bounds.top+(parent.clientTop||0);
            clipTop=Math.max(clipTop,top);
            clipBottom=Math.min(clipBottom,bounds.bottom,typeof parent.clientHeight==='number'?top+parent.clientHeight:bounds.bottom);
          }
        }
      }`;

const ownershipCheck = `function conflictingSlot(pending){
    if(typeof service.getSlots!=='function')return false;
    var ids=new Set(pending.map(function(record){return record.id;}));
    return service.getSlots().some(function(slot){
      return slot && !bySlot.has(slot) && typeof slot.getSlotElementId==='function' && ids.has(slot.getSlotElementId());
    });
  }
  `;

function perCreative(text) {
  const edit = (before, after) => { text = once(text, before, after); };
  // A refresh reuses a GPT slot. The acknowledgment ends the previous cycle,
  // including its viewability, empty-response flag and entry threshold. Only
  // slotRenderEnded for this slot can make the next cycle eligible.
  edit('record.requests++;record.lastSent=Date.now();',
    'record.requests++;record.lastSent=Date.now();record.rendered=false;record.viewable=false;record.empty=false;record.inView=false;');
  edit('if(!alive(record))return;record.viewable=true;', 'if(!alive(record)||!record.rendered)return;record.viewable=true;');

  edit('function view(record){', `function clips(value){
    return value==='hidden'||value==='clip'||value==='scroll'||value==='auto'||value==='overlay';
  }
  function view(record){`);
  edit('var prefill=!!(special', `var ordinary=record.scope!=='document'&&!(special&&special.sticky);
    var clipLeft=-Infinity,clipRight=Infinity,clipTop=-Infinity,clipBottom=Infinity;
    var prefill=!!(special`);
  edit('if(parent.hidden===true', clipBox+'\n      if(parent.hidden===true');
  edit('var visible=Math.max(0,Math.min(rect.right,width)-Math.max(rect.left,0))*Math.max(0,Math.min(rect.bottom,height)-Math.max(rect.top,0));',
    `if(rect.right<=clipLeft||rect.left>=clipRight||rect.bottom<=clipTop||rect.top>=clipBottom||clipLeft>=clipRight||clipTop>=clipBottom)return absent;
    var visible=Math.max(0,Math.min(rect.right,width,clipRight)-Math.max(rect.left,0,clipLeft))*
      Math.max(0,Math.min(rect.bottom,height,clipBottom)-Math.max(rect.top,0,clipTop));`);

  // Never destroy, reuse, or enable a publisher slot owned by a second loader.
  edit('function pump(){', ownershipCheck+'function pump(){');
  edit('if(pending.length&&!defining){defining=true;', `if(pending.length&&!defining){
      if(conflictingSlot(pending)){
        failed=true;
        failure={code:'gpt-ownership-error',reason:'gpt-slot-conflict',message:'A different integration already defined a managed GPT slot. Remove the earlier slot setup and reload the page.'};
        totals.errors++;note(failure.code);return;
      }
      defining=true;`);
  edit('function valid(token){return !!token', 'function valid(token){return !failed&&!!token');
  return text;
}

export function compileRuntime3361(input) {
  if (input.core?.generatorProfileId !== 'ad-runtime-3.36.1') throw Error('Select managed runtime 3.36.1.');
  const inherited = {...input, core: {...input.core, generatorProfileId:'ad-runtime-3.36.0'}};
  const identity = compilationInput(input);
  rememberInput(inherited, identity.safeInput, identity.identity);
  const previous = compileRuntime336(inherited);
  const source = changeFunction(reprofile(previous.adsJs), 'createAdLifecycle', perCreative);
  parse(source, {ecmaVersion:2015});
  return {...previous, adsJs:source, adsMinJs:source, patches:[...previous.patches,
    '3.36.1 restarts visibility measurement for each render, accounts for clipped banners and reports conflicting GPT slots']};
}
