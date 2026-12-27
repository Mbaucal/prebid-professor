import {parse} from 'acorn';
import {compileRuntime3372} from '../runtime-3372/compiler.mjs';
import {compilationInput3373} from './snapshot.mjs';
import {createNovostiReadiness} from './browser-layout.mjs';
export {idempotentStickyStyles} from '../runtime-3372/compiler.mjs';
function walk(node,visit,parent=null){
  if(!node||typeof node!=='object')return;
  if(node.type&&visit(node,parent)===false)return;
  for(const child of Object.values(node)){
    if(Array.isArray(child))child.forEach(item=>walk(item,visit,node));
    else if(child&&typeof child==='object')walk(child,visit,node);
  }
}
const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
export function compileRuntime3373(input){
  if(input.core?.generatorProfileId!=='ad-runtime-3.37.3')throw Error('Select Publisher integration 3.37.3.');
  const previous=compileRuntime3372(compilationInput3373(input)),source=previous.adsJs,edits=[];
  const configuredLazy=Object.keys(input.lazyRules||{}).length>0;
  const enabled=input.novostiReadiness.enabled,counts={metadata:0,inspect:0,stop:0,factory:0,publisher:0,init:0,defaults:0,mapping:0,sizes:0,reporting:0,dispatch:0,lazyDispatch:0,render:0};
  const insert=(at,text)=>edits.push({start:at,end:at,text});
  walk(parse(source,{ecmaVersion:2015}),(node,parent)=>{
    if(node.type==='CallExpression'&&node.callee.name==='initializeAdRuntimeMetadata'){
      const profile=node.arguments[1]?.elements?.[3];
      if(profile?.value!=='ad-runtime-3.37.2')throw Error('Publisher integration 3.37.3 metadata boundary changed.');
      edits.push({start:profile.start,end:profile.end,text:'"ad-runtime-3.37.3"'});counts.metadata++;
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='createPublisherIntegration'){
      counts.factory++;
      if(enabled)insert(node.start,createNovostiReadiness.toString()+'\n');
      walk(node,child=>{
        if(child.type==='Property'&&(child.key.name??child.key.value)==='version'&&child.value.value==='3.37.2'){
          edits.push({start:child.value.start,end:child.value.end,text:'"3.37.3"'});counts.inspect++;
        }
        if(child.type==='Property'&&(child.key.name??child.key.value)==='stop'&&child.value.type==='FunctionExpression'){
          counts.stop++;
          if(enabled)insert(child.value.body.start+1,'\nif(typeof _adNovostiReadiness!=="undefined")_adNovostiReadiness.stop();\n');
        }
      });return false;
    }
    if(node.type==='VariableDeclaration'&&node.declarations.some(item=>item.id.name==='_adPublisher')){
      counts.publisher++;
      if(enabled)insert(node.end,`
    var _adNovostiReadiness=createNovostiReadiness(window,${literal(input.novostiReadiness)},{
      outer:function(code){return _adPublisher.presentation(code);},
      element:function(code){return _adPublisher.element(code);},
      code:function(slot){return _adPublisher.slotCode(slot);},
      current:function(slot){return _adPublisher.current(slot);},
      publisherRequestable:function(slot){return _adPublisher.requestable(slot);},
      config:function(code){return getUnitConfigById(code);},
      currentSizes:function(name){return sizesFromSizeMapName(name);},
      rows:function(name){return SIZE_MAPS_RAW&&SIZE_MAPS_RAW[name];},
      defer:function(slot){
        var code=_adPublisher.slotCode(slot);
        if(!_adPublisher.current(slot)||_adLastRefreshSentAt[code]!=null)return;
        _adInitialStarted.delete(slot);
        if(slot.__AD_PUBLISHER_LAZY_STOP)slot.__AD_PUBLISHER_LAZY_STOP();
        delete slot.__AD_PUBLISHER_LAZY_STOP;
        delete slot.__AD_LAZY_WIRED;
        delete slot.__AD_INITIAL_ATF;
      },
      wake:function(codes){
        if(!_adInitialScanDone)return;
        defineAllSlots();
        ${configuredLazy?'if(AD_LAZY_STARTED)adWireConfiguredLazy();':''}
        if(AD_VIEWPORT_INITIAL_LISTENER&&AD_VIEWPORT_INITIAL_LISTENER.resume)AD_VIEWPORT_INITIAL_LISTENER.resume();
      }
    });
    window.__AD_NOVOSTI_READINESS={inspect:_adNovostiReadiness.inspect};
`);
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='init'){
      counts.init++;if(enabled)insert(node.body.start+1,'\n_adNovostiReadiness.start();\n');
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='adViewportInstallInitialResume'&&enabled){
      insert(node.body.end-1,'\nstate.resume=schedule;\n');
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='slotHasCurrentViewportSizes'){
      counts.sizes++;if(enabled)insert(node.body.start+1,'\nif(!_adNovostiReadiness.has(code))return false;\n');
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='adWireConfiguredLazy'){
      walk(node,child=>{
        if(child.type==='IfStatement'&&!child.alternate&&child.consequent.type==='ExpressionStatement'&&child.consequent.expression.type==='CallExpression'&&child.consequent.expression.callee.type==='MemberExpression'&&child.consequent.expression.callee.object.name==='_adReady'&&child.consequent.expression.callee.property.name==='dispatch'){
          counts.lazyDispatch++;
          if(enabled)insert(child.consequent.end,' else if(window.adSlots[code]===slot)_adNovostiReadiness.defer(slot);');
        }
      });return false;
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='defineAllSlots'){
      walk(node,child=>{
        if(child.type==='IfStatement'&&source.slice(child.test.start,child.test.end).replace(/\s/g,'')==='Array.isArray(gptSizes)&&!gptSizes.length'){
          counts.defaults++;if(enabled)insert(child.start,'gptSizes=_adNovostiReadiness.filter(id,gptSizes);\n');
        }
        if(child.type==='CallExpression'&&child.callee.type==='MemberExpression'&&child.callee.property.name==='defineSizeMapping'){
          const arg=child.arguments[0];counts.mapping++;
          if(enabled)edits.push({start:arg.start,end:arg.end,text:'_adNovostiReadiness.mapping(id,cfg.sizeMapName,'+source.slice(arg.start,arg.end)+')'});
        }
      });return false;
    }
    if(node.type==='AssignmentExpression'&&node.right.type==='CallExpression'&&node.right.callee.type==='MemberExpression'&&node.right.callee.property.name==='filter'&&node.right.arguments[0]?.type==='MemberExpression'&&node.right.arguments[0].object.name==='_adPublisher'&&node.right.arguments[0].property.name==='requestable'){
      if(node.left.name==='list')counts.reporting++;
      else if(node.left.name==='allow')counts.dispatch++;
      else throw Error('Publisher integration 3.37.3 native request boundary changed.');
      if(enabled){const predicate=node.right.arguments[0];edits.push({start:predicate.start,end:predicate.end,text:'_adNovostiReadiness.requestable'});}
    }
    if(node.type==='CallExpression'&&node.callee.type==='MemberExpression'&&node.callee.property.name==='addEventListener'&&node.arguments[0]?.value==='slotRenderEnded'&&node.arguments[1]?.callee?.type==='MemberExpression'&&node.arguments[1].callee.object.name==='_adPublisher'){
      const callback=node.arguments[1].arguments[0];
      if(callback?.type==='FunctionExpression'&&callback.params[0]?.name==='ev'){
        counts.render++;if(enabled)insert(callback.body.start+1,'\n_adNovostiReadiness.rendered(ev);\n');
      }
    }
  });
  // The inherited compiler emits configured lazy dispatch only when saved lazy
  // rules exist. ATF-only and legacy BTF profiles legitimately omit that helper.
  for(const [boundary,count]of Object.entries(counts)){
    const expected=boundary==='lazyDispatch'&&!configuredLazy?0:1;
    if(count!==expected)throw Error('Publisher integration 3.37.3 '+boundary+' boundary changed ('+count+').');
  }
  let end=0,adsJs='';
  for(const edit of edits.sort((a,b)=>a.start-b.start)){
    if(edit.start<end)throw Error('Publisher integration 3.37.3 compiler edits overlap.');
    adsJs+=source.slice(end,edit.start)+edit.text;end=edit.end;
  }
  adsJs+=source.slice(end);parse(adsJs,{ecmaVersion:2015});
  return {...previous,adsJs,adsMinJs:adsJs,patches:[...previous.patches,
    '3.37.3: Novosti narrow left Branding retains the original right edge and six-pixel gap without changing publisher transforms',
    '3.37.3: Novosti available-space admission filters native GPT sizes and mappings before requests; non-fitting containers wait for actual space']};
}
