import {rewrite3412,runtimeBody3412} from '../runtime-3412/publisher.mjs';

// Compiler-owned adapters only. Do not patch GPT, PubAdsService, the selected
// Prebid SDK or publisher objects. Keep this ES2015 text stable in Worker builds.
export const GPT_CONFIG_SOURCE = `function adGpt534(receiver,scope){
  var api=scope==="page"||scope==="both"&&receiver===googletag.pubads()?googletag:receiver;
  function values(){
    var config=api.getConfig("targeting");
    return config&&config.targeting||{};
  }
  function write(key,value){
    var delta=Object.create(null);
    delta[key]=value;
    api.setConfig({targeting:delta});
  }
  var readable=api&&typeof api.getConfig==="function",writable=api&&typeof api.setConfig==="function";
  return {
    read:readable?function(key){
      var map=values(),v=Object.prototype.hasOwnProperty.call(map,key)?map[key]:null;
      return v==null?[]:Array.isArray(v)?v.slice():[v];
    }:undefined,
    keys:readable?function(){return Object.keys(values());}:undefined,
    put:writable?write:undefined,
    remove:writable?function(key){write(key,null);}:undefined
  };
}`;

export const GPT_METHODS=Object.freeze({
  setTargeting:'put',clearTargeting:'remove',getTargeting:'read',getTargetingKeys:'keys'
});
const arity={put:2,remove:1,read:1,keys:0};
const pageSettings={enableSingleRequest:'singleRequest',disableInitialLoad:'disableInitialLoad',setCentering:'centering',collapseEmptyDivs:'collapseDiv'};
const member=n=>n?.type==='MemberExpression'?(n.computed?n.property.value:n.property.name):null;
function receiverKind(node,gate){
  if(node.type==='Identifier'){
    if(['slot','s'].includes(node.name))return 'slot';
    if(node.name==='service')return 'page';
    if(node.name==='target'&&gate)return 'both';
  }
  if(member(node)==='slot'&&node.object.name==='query')return 'slot';
  if(node.type==='CallExpression'&&member(node.callee)==='pubads'&&node.callee.object.name==='googletag'&&!node.arguments.length)return 'page';
  throw Error('HTML Preview4: unreviewed GPT receiver.');
}

/** Only accept calls and feature checks in the frozen compiler's known shapes.
 * A changed assignment, unexpected receiver or unkeyed clear must fail the
 * build instead of silently dropping a publisher signal. */
export function migrateGpt534(source,projection){
  const body=runtimeBody3412(source),start=body[0],end=body[body.length-1].end;
  if(start.directive!=='use strict')throw Error('HTML Preview4: expected strict runtime.');
  const owner=projection==='gam-only'?'createPublisherIntegration':'createPublisher3412';
  const field=projection==='gam-only'?'binding':'b';
  let publisher,gate,position=0,centering=0,sra=0,reads=0;
  const inside=(fn,node)=>fn&&node.start>=fn.start&&node.end<=fn.end;
  const code=n=>source.slice(n.start,n.end);
  const transformed=rewrite3412(source,(node,parent,edit)=>{
    if(node.type==='FunctionDeclaration'){
      if(node.id.name===owner)publisher=node;
      if(node.id.name==='createKeywordPrebidGate')gate=node;
    }
    if(node.type==='Identifier'&&node.name==='adGpt534')throw Error('HTML Preview4: GPT helper name collision.');
    const name=member(node);
    if(!name||(!Object.hasOwn(GPT_METHODS,name)&&!Object.hasOwn(pageSettings,name)))return;
    if(node.start<start.end||node.end>end)throw Error('HTML Preview4: GPT outside the display runtime.');
    const call=parent.type==='CallExpression'&&parent.callee===node;
    const args=call?parent.arguments:[];
    const kind=receiverKind(node.object,inside(gate,node));
    if(Object.hasOwn(pageSettings,name)){
      const needsArgument=name==='setCentering'||name==='collapseEmptyDivs';
      if(!call||kind!=='page'||args.length!==Number(needsArgument)||needsArgument&&typeof args[0].value!=='boolean')
        throw Error('HTML Preview4: unsupported GPT page configuration.');
      if(name==='setCentering')centering++;
      if(name==='enableSingleRequest')sra++;
      const value=name==='collapseEmptyDivs'?(args[0].value?'"BEFORE_FETCH"':'"ON_NO_FILL"'):needsArgument?code(args[0]):'true';
      edit(parent,'googletag.setConfig({'+pageSettings[name]+':'+value+'})');
      return false;
    }
    const op=GPT_METHODS[name];
    if(call){
      if(args.length!==arity[op]||args.some(a=>a.type==='SpreadElement'))throw Error('HTML Preview4: unsupported targeting arguments.');
      if(op==='read')reads++;
      if(op==='put'&&args[0].value==='position'){
        if(!inside(publisher,node)||node.object.name!=='slot'||member(args[1])!=='position'||args[1].object.name!==field)
          throw Error('HTML Preview4: position ownership changed.');
        edit(parent,'slot.setConfig({targeting:{position:'+field+'.position}})');
        position++;return false;
      }
    }else if(!(parent.type==='UnaryExpression'&&parent.operator==='typeof'||parent.type==='LogicalExpression'||parent.type==='ConditionalExpression'&&parent.test===node||parent.type==='IfStatement'&&parent.test===node)){
      throw Error('HTML Preview4: unreviewed GPT method reference.');
    }
    edit(node,'adGpt534('+code(node.object)+',"'+kind+'").'+op);
    return false;
  });
  if(position!==1||centering!==1||!sra||!reads)throw Error('HTML Preview4: missing required GPT boundaries.');
  return transformed.slice(0,start.end)+'\n'+GPT_CONFIG_SOURCE+'\n'+transformed.slice(start.end);
}
