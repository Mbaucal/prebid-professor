import {parse} from 'acorn';
import {compileRuntime340} from '../runtime-340/compiler.mjs';
import {compilationInput3401} from './snapshot.mjs';

function one(nodes,label) {
  if (nodes.length!==1) throw Error('3.40.1 compiler boundary changed for '+label);
  return nodes[0];
}

// The inherited specializer can remove the standard display scheduler while
// retaining Sticky. Bind the actual dwell lifecycle before the first render,
// including empty creatives whose CMP-delayed retry may need to resume.
export function patchRuntime3401(source) {
  const tree=parse(source,{ecmaVersion:2015});
  const root=one(tree.body.filter(n=>n.expression?.callee?.type==='FunctionExpression'),'runtime');
  const body=root.expression.callee.body.body;
  const metadata=one(body.filter(n=>n.test?.argument?.callee?.name==='initializeAdRuntimeMetadata'),'metadata');
  const identity=metadata.test.argument.arguments[1]?.elements?.[3];
  if (identity?.value!=='ad-runtime-3.40.0') throw Error('Wrong inherited runtime for 3.40.1.');
  const has=name=>body.some(n=>n.type==='FunctionDeclaration' && n.id.name===name);
  if (has('scheduleStickyTimerDelay')) {
    const controller=one(body.filter(n=>n.declarations?.[0]?.id.name==='adRefresh340'),'refresh controller');
    const scope=controller.declarations[0].init?.callee?.body?.body;
    if (!scope || controller.start<=identity.end) throw Error('Unexpected refresh controller for 3.40.1.');
    const result=one(scope.filter(n=>n.type==='ReturnStatement'),'refresh API');
    for (const name of ['start','pause','resume'])
      one(scope.filter(n=>n.type==='FunctionDeclaration' && n.id.name===name),name);
    // Mixed profiles keep the existing delayed display scan and its one GPT
    // listener. A Sticky render may precede that scan, so arm the hooks now.
    if (has('setupAutoRefresh')) {
      source=source.slice(0,result.start)+'window.__ADS_PAUSE_DWELL=pause;window.__ADS_RESUME_DWELL=resume;'+source.slice(result.start);
    } else {
      source=source.slice(0,controller.end)+';adRefresh340.start();'+source.slice(controller.end);
    }
  }
  const result=source.slice(0,identity.start)+'"ad-runtime-3.40.1"'+source.slice(identity.end);
  parse(result,{ecmaVersion:2015});
  return result;
}

export function compileRuntime3401(input) {
  const original=compileRuntime340(compilationInput3401(input));
  const adsJs=patchRuntime3401(original.adsJs);
  return {...original,adsJs,adsMinJs:adsJs,patches:[...original.patches,'3.40.1: initialize the Sticky refresh lifecycle independently of display refresh']};
}
