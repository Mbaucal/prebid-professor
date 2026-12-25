import {parse} from 'acorn';
import {createGamAutomaticLazy3413} from './browser-gam-lazy.mjs';
import {runtimeBody3412,rewrite3412,walk3412,changeFunction3412} from '../runtime-3412/publisher.mjs';

const wake = 'if(_adGamAutomaticLazy3413)_adGamAutomaticLazy3413.observeAll();';
/** Extend the qualified GAM program at its automatic BTF ownership boundaries. */
export function patchGamLazyRecovery3413(source) {
  const body = runtimeBody3412(source);
  const lazy = body.filter(node=>node.type==='FunctionDeclaration'&&node.id.name==='wireLazyBtf');
  if (!lazy.length) return source; // Explicit loading rules retain their owner.
  if (lazy.length!==1 || body.some(node=>node.declarations?.some(row=>row.id.name==='_adGamAutomaticLazy3413')))
    throw Error('HTML3413 automatic GAM owner is ambiguous.');
  const marker = body.find(node=>node.test?.argument?.callee?.name==='initializeAdRuntimeMetadata');
  source = source.slice(0,marker.end)+'\n'+createGamAutomaticLazy3413.toString()+'\nvar _adGamAutomaticLazy3413=null;\n'+source.slice(marker.end);
  source = changeFunction3412(source,'wireLazyBtf',()=>`function wireLazyBtf(){
    if(!_adGamAutomaticLazy3413)_adGamAutomaticLazy3413=createGamAutomaticLazy3413(window,{
      displayPct:Math.max(0.01,(LAZY_DISPLAY_IN_VIEW_PCT||50)/100)
    },{
      current:_adPublisher.current,element:_adPublisher.element,
      requestable:function(slot,code){return pageActive()&&_adLayoutReadiness.requestable(slot)&&slotHasCurrentViewportSizes(code);},
      rule:function(code){return typeof adLazyRule==='function'?adLazyRule(code):null;},
      config:getUnitConfigById,
      excluded:function(code){return typeof STICKY_TARGET_ID!=='undefined'&&code===STICKY_TARGET_ID||typeof STICKY_TOP_TARGET_ID!=='undefined'&&code===STICKY_TOP_TARGET_ID;},
      handed:function(code){return _adLastRefreshSentAt[code]!=null;},
      enqueue:function(callback){googletag.cmd.push(callback);},
      dispatch:function(slots){_adReady.dispatch(googletag.pubads(),slots);}
    });
    _adObserveLegacyLazy=_adGamAutomaticLazy3413.observe;
    _adGamAutomaticLazy3413.observeAll();
  }`);
  source = changeFunction3412(source,'adContainerWake',text=>text.slice(0,-1)+wake+text.slice(-1));
  let owner=0,retire=0,changed=0,stop=0,alive=0,handoff=0,settled=0;
  source = rewrite3412(source,(node,_parent,edit)=>{
    if(node.type==='CallExpression'&&node.callee.name==='createPublisherIntegration'){
      owner++;
      const hooks=node.arguments[4];
      if(hooks?.type!=='ObjectExpression')throw Error('HTML3413 publisher hooks changed.');
      for(const property of hooks.properties){
        const key=property.key.name??property.key.value,fn=property.value;
        if(key==='retire'){
          if(fn.type!=='FunctionExpression'||fn.params.length!==1||fn.params[0].name!=='code')throw Error('HTML3413 publisher retirement changed.');
          edit({start:fn.params[0].end,end:fn.params[0].end},',host');
          const saved=fn.body.body.find(row=>row.type==='VariableDeclaration'&&row.declarations[0]?.id.name==='slot');
          if(!saved)throw Error('HTML3413 retirement slot changed.');
          edit({start:saved.end,end:saved.end},'if(_adGamAutomaticLazy3413)_adGamAutomaticLazy3413.retire(code,host,slot);');
          retire++;
        }
        if(key==='changed'){
          if(fn.type!=='FunctionExpression')throw Error('HTML3413 publisher change callback changed.');
          edit({start:fn.body.end-1,end:fn.body.end-1},wake);changed++;
        }
      }
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='createPublisherIntegration'){
      walk3412(node,child=>{
        if(child.type==='Property'&&(child.key.name??child.key.value)==='stop'&&child.value.type==='FunctionExpression'){
          edit({start:child.value.body.start+1,end:child.value.body.start+1},'if(_adGamAutomaticLazy3413)_adGamAutomaticLazy3413.stop();');stop++;
        }
      });return false;
    }
    if(node.type==='CallExpression'&&node.callee.name==='createAdReadiness'){
      const hooks=node.arguments[1],property=hooks?.properties?.find(row=>(row.key.name??row.key.value)==='alive');
      if(property?.value.type!=='FunctionExpression')throw Error('HTML3413 readiness liveness changed.');
      edit({start:property.value.body.start+1,end:property.value.body.start+1},'if(_adGamAutomaticLazy3413&&!_adGamAutomaticLazy3413.requestable(slot))return false;');alive++;
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='createAdReadiness'){
      walk3412(node,child=>{
        if(child.type!=='ExpressionStatement'||child.expression.callee?.object?.name!=='pending'||child.expression.callee.property?.name!=='forEach')return;
        let releases=false;
        walk3412(child,part=>{if(part.type==='CallExpression'&&part.callee.object?.name==='pendingSlots'&&part.callee.property?.name==='delete')releases=true;});
        if(!releases)return;
        edit({start:child.end,end:child.end},'if(_adGamAutomaticLazy3413)_adGamAutomaticLazy3413.settled(pending);');settled++;
      });return false;
    }
    if(node.type==='FunctionDeclaration'&&node.id.name==='handoff'&&node.params[0]?.name==='slots'&&node.params[1]?.name==='nativeOptions'){
      const list=node.body.body.find(row=>row.type==='VariableDeclaration'&&row.declarations[0]?.id.name==='ready')?.declarations[0];
      if(list?.init?.name!=='slots')throw Error('HTML3413 final native handoff changed.');
      edit(list.init,'(slots||[]).filter(function(slot){return !_adGamAutomaticLazy3413||_adGamAutomaticLazy3413.requestable(slot);})');handoff++;
    }
  });
  if(owner!==1||retire!==1||changed!==1||stop!==1||alive!==1||handoff!==1||settled!==2)
    throw Error('HTML3413 automatic GAM boundaries changed: '+JSON.stringify({owner,retire,changed,stop,alive,handoff,settled}));
  parse(source,{ecmaVersion:2015});
  return source;
}
