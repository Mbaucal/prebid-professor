import {parse} from 'acorn';
import {compileRuntime327} from '../runtime-327/compiler.mjs';
import {browserSources} from '../../.generated/runtime-328-browser-source.mjs';
export {idempotentStickyStyles} from '../runtime-327/compiler.mjs';

/** Replace reporting/diagnostics only; inherited delivery remains owned by3.27. */
export function compileRuntime328(input) {
  const previous=compileRuntime327(input),names=new Set(['createTesseraRequestMetrics','createTesseraBidCache']);
  let source=previous.adsJs;
  const replacements=[];
  (function walk(node){
    if(!node||typeof node!=='object')return;
    if(node.type==='FunctionDeclaration'&&names.has(node.id?.name))replacements.push(node);
    for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);
  })(parse(source,{ecmaVersion:2015}));
  if(replacements.filter(node=>node.id.name==='createTesseraRequestMetrics').length!==1||
      replacements.filter(node=>node.id.name==='createTesseraBidCache').length>1)throw Error('3.28 expected one reporter and at most one active cache helper.');
  for(const node of replacements.sort((a,b)=>b.start-a.start)){
    const replacement=browserSources[node.id.name];
    if(typeof replacement!=='string')throw Error('3.28 canonical browser helper is missing.');
    source=source.slice(0,node.start)+replacement+source.slice(node.end);
  }
  if(replacements.some(node=>node.id.name==='createTesseraBidCache')){
    const anchor='var TESSERA_BID_CACHE={"version":"3.25.1"';
    if(source.split(anchor).length!==2)throw Error('3.28 expected one inherited cache settings version.');
    source=source.replace(anchor,'var TESSERA_BID_CACHE={"version":"3.28.0"');
  }
  parse(source,{ecmaVersion:2015});
  return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,
    '3.28.0: final primary reporting uses bounded immutable owned-object evidence and one coalesced weak-handle pass; unknown, mutated, ambiguous or incomplete evidence omits origin without changing delivery',
    '3.28.0: native filter admission remains independent of unique retained-bid rejection reasons and bounded explicit diagnostic omissions']};
}
