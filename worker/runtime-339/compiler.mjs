import {parse} from 'acorn';
import {compileRuntime338} from '../runtime-338/compiler.mjs';
import {compilationInput339,hasReservationStyles} from './snapshot.mjs';
import {createContainerRecovery} from './browser-container.mjs';
import {createLayoutReadiness} from './browser-layout.mjs';
import {readPublisherKeywords} from './browser-publisher.mjs';
import {publisherStickyStyles} from '../runtime-3371/snapshot.mjs';
const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
function walk(node,visit){if(!node||typeof node!=='object')return;if(node.type&&visit(node)===false)return;for(const child of Object.values(node))if(Array.isArray(child))child.forEach(value=>walk(value,visit));else if(child&&typeof child==='object')walk(child,visit);}
export function stickyStylesForInput(input){
  const id=input.options.sticky.bottomAdUnitId,binding=input.publisherBindings[id],base=publisherStickyStyles(id);
  return binding&&input.layoutPolicies[binding.code]?.centering==='publisher-css'?base.replace('display:flex;justify-content:center;align-items:flex-start','display:flex;align-items:flex-start'):base;
}
/** Replace only the three versioned presentation helpers; CMP gates stay inherited. */
export function patchRuntime339(source,input){
  const edits=[],counts={recovery:0,layout:0,publisher:0,recoverySettings:0,layoutSettings:0,keywordSettings:0,metadata:0,reservations:0,reservationOrder:0,duplicateCss:0};
  const strip=value=>value.replace(/\/\*[\s\S]*?\*\//g,'').trim(),oldCss=strip(compilationInput339(input).input.conditionalCss);
  const reservations=hasReservationStyles(input);
  const stickyBase=publisherStickyStyles(input.options.sticky.bottomAdUnitId),stickyCss=stickyStylesForInput(input);let stickyEdits=0;
  const replace=(node,text)=>edits.push({start:node.start,end:node.end,text});
  walk(parse(source,{ecmaVersion:2015}),node=>{
    if(node.type==='CallExpression'&&node.callee.name==='createPublisherIntegration'){
      const css=node.arguments[3];if(css?.type!=='Literal'||typeof css.value!=='string'||strip(css.value)!==oldCss)throw Error('Runtime 3.39 publisher reservation CSS boundary changed.');
      if(reservations)replace(css,literal(input.conditionalCss));counts.reservations++;
    }
    if(node.type==='AssignmentExpression'&&node.left.object?.name==='adRuleStyle'&&node.left.property?.name==='textContent'){
      const css=node.right;if(css.type!=='Literal'||typeof css.value!=='string'||strip(css.value)!==oldCss)throw Error('Runtime 3.39 reservation stylesheet boundary changed.');
      if(reservations)replace(css,literal(input.conditionalCss));counts.reservations++;
    }
    if(node.type==='CallExpression'&&node.callee.property?.name==='appendChild'&&node.arguments[0]?.name==='adRuleStyle'){
      if(reservations)replace(node,'(document.head||document.documentElement).insertBefore(adRuleStyle,(document.head||document.documentElement).firstChild)');counts.reservationOrder++;
    }
    if(stickyBase!==stickyCss&&node.type==='Literal'&&node.value===stickyBase){replace(node,literal(stickyCss));stickyEdits++;}
    if(node.type==='FunctionDeclaration'&&node.id.name==='createContainerRecovery'){replace(node,createContainerRecovery.toString());counts.recovery++;return false;}
    if(node.type==='FunctionDeclaration'&&node.id.name==='createLayoutReadiness'){replace(node,createLayoutReadiness.toString());counts.layout++;return false;}
    if(node.type==='FunctionDeclaration'&&node.id.name==='createPublisherIntegration'){
      const keyword=node.body.body.filter(n=>n.type==='FunctionDeclaration'&&n.id.name==='keywords');
      if(keyword.length!==1)throw Error('Runtime 3.39 publisher keyword boundary changed.');
      edits.push({start:node.start,end:node.start,text:readPublisherKeywords.toString()+'\n'});
      replace(keyword[0],'function keywords(){return readPublisherKeywords(win,settings);}');counts.publisher++;
      const inner=node.body.body.filter(n=>n.type==='FunctionDeclaration'&&n.id.name==='innerHost');if(inner.length!==1)throw Error('Runtime 3.39 duplicate host boundary changed.');
      walk(inner[0],child=>{
        const pattern=child.arguments?.[0];
        if(child.type==='NewExpression'&&child.callee.name==='RegExp'&&pattern?.type==='BinaryExpression'&&pattern.operator==='+'&&pattern.left.type==='BinaryExpression'&&pattern.left.operator==='+'&&pattern.left.left.value==='#'&&pattern.left.right.name==='escaped'&&pattern.right.value==='(?=[\\[{: .#>+~\\s]|$)'){
          if(reservations)replace(pattern.right,literal('(?=[\\[{: .#>+~\\s)]|$)'));counts.duplicateCss++;
        }
      });
    }
    if(node.type==='VariableDeclarator'&&node.id.name==='AD_PUBLISHER_SETTINGS'){replace(node.init,literal(input.publisherCompatibility));counts.keywordSettings++;}
    if(node.type==='CallExpression'&&node.callee.name==='createContainerRecovery'){
      replace(node.arguments[1],literal({...input.containerRecovery,duplicateDomIds:input.publisherCompatibility.duplicateDomIds,legacySelector:input.options.adContainerSelector,policies:input.layoutPolicies}));counts.recoverySettings++;
    }
    if(node.type==='CallExpression'&&node.callee.name==='createLayoutReadiness'){
      replace(node.arguments[1],literal({bindings:Object.values(input.publisherBindings),policies:input.layoutPolicies,centeringManaged:Object.values(input.layoutPolicies).some(policy=>policy.centering!=='inherit')}));
      const hooks=node.arguments[2];edits.push({start:hooks.start+1,end:hooks.start+1,text:'provisionalParent:function(id,parent){return _adContainerRecovery.provisionalParent(id,parent);},'});counts.layoutSettings++;
    }
    if(node.type==='CallExpression'&&node.callee.name==='initializeAdRuntimeMetadata'){
      const profile=node.arguments[1]?.elements?.[3];if(profile?.value!=='ad-runtime-3.38.0')throw Error('Runtime 3.39 metadata boundary changed.');replace(profile,'"ad-runtime-3.39.0"');counts.metadata++;
    }
  });
  for(const[name,count]of Object.entries(counts))if(count!==(name==='reservations'?2:1))throw Error('Runtime 3.39 '+name+' boundary changed ('+count+').');
  if(stickyBase!==stickyCss&&stickyEdits!==2)throw Error('Runtime 3.39 Sticky centering boundary changed ('+stickyEdits+').');
  let cursor=0,out='';for(const edit of edits.sort((a,b)=>a.start-b.start||a.end-b.end)){if(edit.start<cursor)throw Error('Runtime 3.39 compiler edits overlap.');out+=source.slice(cursor,edit.start)+edit.text;cursor=edit.end;}out+=source.slice(cursor);parse(out,{ecmaVersion:2015});return out;
}
export function compileRuntime339(input){
  const parent=compileRuntime338(compilationInput339(input).input),adsJs=patchRuntime339(parent.adsJs,input);
  return {...parent,adsJs,adsMinJs:adsJs,patches:[...parent.patches,'3.39.0: opt-in per-unit centering and fixed empty parent measurement; site articleTags values preserve CMP lifecycle authority']};
}
