import {parse} from 'acorn';
import {compileRuntime3371} from '../runtime-3371/compiler.mjs';
import {compilationInput3372} from './snapshot.mjs';
export {idempotentStickyStyles} from '../runtime-3211/compiler.mjs';

function walk(node,visit,parent=null){
  if(!node||typeof node!=='object')return;
  if(node.type&&visit(node,parent)===false)return;
  for(const child of Object.values(node)){
    if(Array.isArray(child))child.forEach(item=>walk(item,visit,node));
    else if(child&&typeof child==='object')walk(child,visit,node);
  }
}
const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');

export function compileRuntime3372(input){
  if(input.core?.generatorProfileId!=='ad-runtime-3.37.2')throw Error('Select Publisher integration 3.37.2.');
  const previous=compileRuntime3371(compilationInput3372(input)),source=previous.adsJs,edits=[];
  let metadata=0,inspect=0,factory=0,scan=0;
  const enabled=input.novostiLayout.enabled&&input.novostiLayout.css.length>0;
  walk(parse(source,{ecmaVersion:2015}),(node,parent)=>{
    if(node.type==='CallExpression'&&node.callee.name==='initializeAdRuntimeMetadata'){
      const profile=node.arguments[1]?.elements?.[3];
      if(profile?.value!=='ad-runtime-3.37.1')throw Error('Publisher integration 3.37.2 metadata boundary changed.');
      edits.push({start:profile.start,end:profile.end,text:'"ad-runtime-3.37.2"'});metadata++;
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='createPublisherIntegration'){
      factory++;
      if(enabled){
        // Runs before any candidate/geometry search, even with scripts in head.
        // A later scan restores a removed style without adding duplicate copies.
        const install=`
    function adNovostiEnsureWidth(){
      var widthDoc=win.document,widthParent=widthDoc.head||widthDoc.documentElement;
      if(!widthParent)return;
      var widthStyles=widthDoc.querySelectorAll('style[data-ad-novosti-zero-width="3.37.2"]'),widthStyle=widthStyles[0];
      if(!widthStyle){widthStyle=widthDoc.createElement('style');widthStyle.setAttribute('data-ad-novosti-zero-width','3.37.2');widthStyle.textContent=${literal(input.novostiLayout.css)};widthParent.appendChild(widthStyle);}
      else if(widthStyle.textContent!==${literal(input.novostiLayout.css)})widthStyle.textContent=${literal(input.novostiLayout.css)};
    }
    adNovostiEnsureWidth();
`;
        edits.push({start:node.body.start+1,end:node.body.start+1,text:install});
      }
      walk(node,child=>{
        if(child.type==='Property'&&(child.key.name??child.key.value)==='version'&&child.value.value==='3.37.1'){
          edits.push({start:child.value.start,end:child.value.end,text:'"3.37.2"'});inspect++;
        }
        if(child.type==='FunctionDeclaration'&&child.id.name==='scan'){
          if(enabled)edits.push({start:child.body.start+1,end:child.body.start+1,text:'\n    adNovostiEnsureWidth();\n'});
          scan++;
        }
      });return false;
    }
  });
  if(metadata!==1||inspect!==1||factory!==1||scan!==1)throw Error('Publisher integration 3.37.2 inherited boundary changed.');
  let end=0,adsJs='';
  for(const edit of edits.sort((a,b)=>a.start-b.start)){
    if(edit.start<end)throw Error('Publisher integration 3.37.2 compiler edits overlap.');
    adsJs+=source.slice(end,edit.start)+edit.text;end=edit.end;
  }
  adsJs+=source.slice(end);parse(adsJs,{ecmaVersion:2015});
  return {...previous,adsJs,adsMinJs:adsJs,patches:[...previous.patches,
    '3.37.2: Novosti opt-in zero-width flex container minimums are installed before detection and retained for late containers',
    '3.37.2: preserve strict visibility, hidden copies, original desktop P widths, Sticky, heights and other publishers']};
}
