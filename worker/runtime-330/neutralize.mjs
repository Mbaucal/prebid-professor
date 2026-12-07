import {parse} from 'acorn';
import {PUBLIC_RUNTIME_GLOBALS, PUBLIC_RUNTIME_ELEMENT_PROPERTIES, PUBLIC_STARTUP_FLAG, PUBLIC_CACHE_OWNER, PUBLIC_TAKEOVER_STORAGE_PREFIX, PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE} from '../../shared/runtime-branding/public-contract-v1.mjs';

const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
const properties=Object.freeze({
 __TESSERA_RUNTIME_STARTED:PUBLIC_RUNTIME_GLOBALS.runtimeStarted,
 __tesseraReadiness:PUBLIC_RUNTIME_GLOBALS.readiness,
 __tesseraBidCache:PUBLIC_RUNTIME_GLOBALS.bidCache,
 __tesseraOverlayAuction:PUBLIC_RUNTIME_GLOBALS.overlayAuction,
 __tesseraLazyWired:PUBLIC_RUNTIME_ELEMENT_PROPERTIES.lazyWired,
 __tesseraInitialAtf:PUBLIC_RUNTIME_ELEMENT_PROPERTIES.initialAtf,
});
function neutralIdentifier(name){
 if(Object.hasOwn(properties,name))return properties[name];
 if(/^createTessera[A-Z]/.test(name))return name.replace(/^createTessera/,'createAd');
 if(/^TESSERA_/.test(name))return name.replace(/^TESSERA_/,'AD_');
 if(/^_tessera[A-Z]/.test(name))return name.replace(/^_tessera/,'_ad');
 if(/^tessera[A-Z]/.test(name))return name.replace(/^tessera/,'ad');
 return name;
}
const metadataSource=`function initializeAdRuntimeMetadata(root, values) {
  try {
    if(existingAdRuntime(root))return false;
    var names=['ADS_BUILD_TS','ADOPS_RELEASE','ADOPS_SITE_ID','ADOPS_GENERATOR_PROFILE'], descriptors={};
    for(var i=0;i<names.length;i++){
      var property=Object.getOwnPropertyDescriptor(root,names[i]);
      if(property&&!property.configurable&&(!Object.prototype.hasOwnProperty.call(property,'value')||!property.writable&&property.value!==values[i]))return false;
      descriptors[names[i]]={value:values[i],writable:property?property.writable!==false:true,enumerable:property?!!property.enumerable:true,configurable:property?!!property.configurable:true};
    }
    Object.defineProperties(root,descriptors);
    for(var j=0;j<names.length;j++){
      var written=Object.getOwnPropertyDescriptor(root,names[j]);
      if(!written||!Object.prototype.hasOwnProperty.call(written,'value')||written.value!==values[j])return false;
    }
    return true;
  }catch(_){return false;}
}`;
const key=node=>node?.computed?node.property?.value:node?.property?.name;
const propertyKey=node=>node?.computed?node.key?.value:node.key?.name??node.key?.value;
function walk(node,fn,ancestors=[]){
 if(!node||typeof node!=='object')return;
 if(fn(node,ancestors)===false)return;
 for(const value of Object.values(node))if(Array.isArray(value))value.forEach(child=>walk(child,fn,[...ancestors,node]));else if(value&&typeof value==='object')walk(value,fn,[...ancestors,node]);
}

/** Transform only compiler-owned syntax. Publisher strings and JSON keys stay data. */
export function neutralizePublisherRuntime(source,auctionFactorySource){
 const comments=[],tree=parse(source,{ecmaVersion:2015,onComment:comments});
 const edits=new Map(),counts={identifiers:0,startup:0,auction:0,factory:0,storage:0,cacheOwner:0,cacheVersion:0};
 const identifiers=new Set();walk(tree,n=>{if(n.type==='Identifier')identifiers.add(n.name);});
 for(const name of identifiers){const next=neutralIdentifier(name);if(next!==name&&identifiers.has(next))throw Error('Neutral runtime identifier collision: '+next);}
 function edit(start,end,text){const id=start+':'+end,old=edits.get(id);if(old&&old.text!==text)throw Error('Conflicting neutral runtime edits.');edits.set(id,{start,end,text});}
 let readiness=null,startup=null;const metadata=[];
 walk(tree,(node,ancestors)=>{
  const parent=ancestors.at(-1);
  if(node.type==='FunctionDeclaration'&&node.id?.name==='createTesseraReadiness')readiness=node;
  if(node.type==='ExpressionStatement'&&node.expression?.type==='AssignmentExpression'&&node.expression.operator==='='&&node.expression.left?.object?.name==='window'&&['ADS_BUILD_TS','ADOPS_RELEASE','ADOPS_SITE_ID','ADOPS_GENERATOR_PROFILE'].includes(key(node.expression.left)))metadata.push({node,parent,name:key(node.expression.left),value:node.expression.right});
  if(node.type==='IfStatement'&&node.test?.type==='MemberExpression'&&node.test.object?.name==='window'&&key(node.test)==='__TESSERA_RUNTIME_STARTED'&&node.consequent?.type==='ReturnStatement'&&node.consequent.argument===null){
   if(parent?.type!=='BlockStatement'||parent.body.filter(item=>!item.directive)[0]!==node)throw Error('Neutral startup guard is not first in its runtime body.');
   startup={node,body:parent};counts.startup++;
   edit(node.test.start,node.test.end,'window.'+PUBLIC_STARTUP_FLAG+' || existingAdRuntime(window)');
   return false;
  }
  if(node.type==='VariableDeclarator'&&node.id?.name==='auctionId'&&node.init&&source.slice(node.init.start,node.init.end).includes("'tessera-'")){
   counts.auction++;edit(node.init.start,node.init.end,'_adNextAuctionId()');
   if(parent?.type!=='VariableDeclaration')throw Error('Auction-ID completion boundary changed.');
   edit(parent.end,parent.end,"\n      if(!auctionId){finish(null,null,null,'auction-id-unavailable');return;}");return false;
  }
  if(node.type==='Identifier'){
   // A non-computed property key in JSON data is not an identifier binding.
   if(parent?.type==='Property'&&parent.key===node&&!parent.computed&&!parent.shorthand)return;
   const next=neutralIdentifier(node.name);if(next!==node.name){counts.identifiers++;edit(node.start,node.end,next);}
  }
  if(node.type==='Literal'&&typeof node.value==='string'){
   const inFunction=name=>ancestors.some(n=>n.type==='FunctionDeclaration'&&n.id?.name===name);
   if(node.value==='tessera:takeover:'&&inFunction('createConsentStorage')){counts.storage++;edit(node.start,node.end,literal(PUBLIC_TAKEOVER_STORAGE_PREFIX));}
   if(node.value==='tessera-3.24.0'){
    const inPolicy=inFunction('createBidderRules')&&parent?.type==='BinaryExpression'&&key(parent.left)==='cachePolicy';
    const inInstall=parent?.type==='Property'&&propertyKey(parent)==='cachePolicy'&&ancestors.some(n=>n.type==='CallExpression'&&n.callee?.name==='createBidderRules');
    if(inPolicy||inInstall){counts.cacheOwner++;edit(node.start,node.end,literal(PUBLIC_CACHE_OWNER));}
   }
   if(node.value==='3.29.0'&&parent?.type==='Property'&&propertyKey(parent)==='version'&&ancestors.some(n=>n.type==='VariableDeclarator'&&n.id?.name==='TESSERA_BID_CACHE')){counts.cacheVersion++;edit(node.start,node.end,literal('3.30.0'));}
  }
 });
 if(counts.startup!==1||counts.auction!==1||!readiness)throw Error('Neutral runtime requires one startup and owned auction boundary.');
 const assignment=startup.body.body.filter(item=>!item.directive)[1];
 if(assignment?.type!=='ExpressionStatement'||assignment.expression?.type!=='AssignmentExpression'||assignment.expression.left?.object?.name!=='window'||key(assignment.expression.left)!=='__TESSERA_RUNTIME_STARTED')throw Error('Neutral runtime requires its exact startup claim after the guard.');
 edit(assignment.end,assignment.end,'\n  if(existingAdRuntime(window))return;\n'+PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE+'\n'+metadataSource+'\n'+auctionFactorySource+'\n');
 const names=['ADS_BUILD_TS','ADOPS_RELEASE','ADOPS_SITE_ID','ADOPS_GENERATOR_PROFILE'];
 if(metadata.length!==4||names.some(name=>metadata.filter(row=>row.name===name).length!==1)||metadata.some(row=>row.parent!==startup.body||row.value.type!=='Literal'||typeof row.value.value!=='string'))throw Error('Neutral runtime requires its four exact owned metadata literals.');
 const values=names.map(name=>metadata.find(row=>row.name===name).value.value);
 const first=metadata.slice().sort((a,b)=>a.node.start-b.node.start)[0];
 for(const row of metadata)edit(row.node.start,row.node.end,row===first?'if(!initializeAdRuntimeMetadata(window,'+literal(values)+'))return;':'');
 edit(readiness.body.start+1,readiness.body.start+1,'\n  var _adNextAuctionId=createAdAuctionId(win);\n');counts.factory++;
 for(const comment of comments)if(/tessera/i.test(comment.value))edit(comment.start,comment.end,(comment.type==='Line'?'//':'/*')+comment.value.replace(/tessera/gi,'ad')+(comment.type==='Line'?'':'*/'));
 const ranges=[...edits.values()].sort((a,b)=>b.start-a.start||b.end-a.end);
 for(let i=0;i<ranges.length-1;i++)if(ranges[i+1].end>ranges[i].start)throw Error('Overlapping neutral runtime edit.');
 for(const item of ranges)source=source.slice(0,item.start)+item.text+source.slice(item.end);
 parse(source,{ecmaVersion:2015});
 return {source,counts};
}
