import {parse} from 'acorn';
import {compileRuntime337} from '../runtime-337/compiler.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
import {restoreCodeLiterals} from '../runtime-3191/compiler.mjs';
import {stickyStyles} from '../runtime-3191/styles.mjs';
import {compilationInput3371,escapePublisherDomId,publisherStickyStyles} from './snapshot.mjs';
export {idempotentStickyStyles} from '../runtime-3211/compiler.mjs';

function walk(node,visit,parent=null){
  if(!node||typeof node!=='object')return;
  if(node.type&&visit(node,parent)===false)return;
  for(const child of Object.values(node)){
    if(Array.isArray(child))child.forEach(item=>walk(item,visit,node));
    else if(child&&typeof child==='object')walk(child,visit,node);
  }
}
function rewrite(source,visit){
  const edits=[];
  walk(parse(source,{ecmaVersion:2015}),(node,parent)=>visit(node,parent,(target,text)=>edits.push({start:target.start,end:target.end,text})));
  let end=0,result='';
  for(const edit of edits.sort((a,b)=>a.start-b.start)){
    if(edit.start<end)throw Error('Publisher integration 3.37.1 compiler edits overlap.');
    result+=source.slice(end,edit.start)+edit.text;end=edit.end;
  }
  return result+source.slice(end);
}
const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');

export function compileRuntime3371(input){
  if(input.core?.generatorProfileId!=='ad-runtime-3.37.1')throw Error('Select Publisher integration 3.37.1.');
  const {aliased,reverse,prefix}=compilationInput3371(input);
  const inherited={...aliased,core:{...aliased.core,generatorProfileId:'ad-runtime-3.37.0'},
    conditionalCss:input.conditionalCss,publisherCompatibility:input.publisherCompatibility,
    publisherBindings:Object.fromEntries([...reverse].filter(([,domId])=>Object.hasOwn(input.publisherBindings,domId))
      .map(([alias,domId])=>[alias,input.publisherBindings[domId]]))};
  const identity=compilationInput(aliased);rememberInput(inherited,identity.safeInput,identity.identity);
  const previous=compileRuntime337(inherited);
  // Restore only the fresh private identifier sentinels. An arbitrary publisher
  // literal matching a saved code is never part of this replacement map.
  let source=restoreCodeLiterals(previous.adsJs,reverse),metadata=0,targeting=0,duplicateCss=0,inspect=0;
  source=rewrite(source,(node,parent,edit)=>{
    if(node.type==='CallExpression'&&node.callee.name==='initializeAdRuntimeMetadata'){
      const profile=node.arguments[1]?.elements?.[3];
      if(profile?.value!=='ad-runtime-3.37.0')throw Error('Publisher integration metadata boundary changed.');
      edit(profile,'"ad-runtime-3.37.1"');metadata++;
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='applyImmediateTargeting'){
      const brace=source.indexOf('{',node.start);
      edit({start:brace+1,end:brace+1},`\n    try{var prefixes=computePageTypePrefixes();if(prefixes.length){PAGE_TYPE_PREFIXES=prefixes;PAGE_TYPE=prefixes[prefixes.length-1];}}catch(ignored){}\n`);targeting++;
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='createPublisherIntegration'){
      let escaped=0;
      walk(node,(child)=>{
        if(child.type==='FunctionDeclaration'&&child.id.name==='innerHost'){
          walk(child,(inner)=>{
            if(inner.type==='VariableDeclarator'&&inner.id.name==='escaped'){
              edit(inner.init,`escapePublisherDomId(code).slice(1).replace(/[.*+?^\x24{}()|[\\]\\\\]/g,'\\\\\x24&')`);escaped++;
            }
          });return false;
        }
        if(child.type==='Property'&&(child.key.name??child.key.value)==='version'&&child.value.value==='3.37.0'){
          edit(child.value,'"3.37.1"');inspect++;
        }
      });
      if(escaped!==1)throw Error('Publisher duplicate CSS boundary changed.');duplicateCss++;
    }
  });
  if(metadata!==1||targeting!==1||duplicateCss!==1||inspect!==1)throw Error('Publisher integration 3.37.1 inherited boundary changed.');
  // The helper is captured canonically by the compiled Worker, just like the
  // inherited publisher factory. Both emitted CSS paths use the same escaping.
  source=rewrite(source,(node,parent,edit)=>{
    if(node.type==='FunctionDeclaration'&&node.id.name==='createPublisherIntegration')edit({start:node.start,end:node.start},escapePublisherDomId.toString()+'\n');
  });
  if(input.options.sticky.bottomAdUnitId){
    const before=stickyStyles(aliased.options.sticky.bottomAdUnitId),after=publisherStickyStyles(input.options.sticky.bottomAdUnitId);
    let styles=0;
    source=rewrite(source,(node,parent,edit)=>{
      if(node.type==='FunctionDeclaration'&&node.id.name==='ensureStickyCss'){
        walk(node,child=>{if(child.type==='Literal'&&child.value===before){edit(child,literal(after));styles++;}});
      }
    });
    if(styles!==2)throw Error('Publisher integration idempotent Sticky CSS boundary changed.');
  }
  if(source.includes(prefix))throw Error('Private publisher compiler identifier escaped the runtime.');
  parse(source,{ecmaVersion:2015});
  return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,
    '3.37.1: validate logical GAM inventory separately from escaped physical publisher DOM IDs',
    '3.37.1: recompute derived page type during keyword polling and every actual native send']};
}
