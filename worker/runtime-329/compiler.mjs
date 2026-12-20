import {parse} from 'acorn';
import {compileRuntime328} from '../runtime-328/compiler.mjs';
import {browserSources} from '../../.generated/runtime-329-browser-source.mjs';
export {idempotentStickyStyles} from '../runtime-328/compiler.mjs';
const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
function once(source,before,after){if(source.split(before).length!==2)throw Error('3.29 expected one insertion point: '+before.trim());return source.replace(before,()=>after);}
function browser(name){if(typeof browserSources[name]!=='string')throw Error('3.29 canonical helper missing: '+name);return browserSources[name];}
/** New explicit source; previous releases and native module choices stay frozen. */
export function compileRuntime329(input){
  if(!input.placementSignals||!Array.isArray(input.placementSignals.positions)||!Array.isArray(input.placementSignals.placements))throw Error('3.29 requires validated placement signals.');
  const previous=compileRuntime328(input);let source=previous.adsJs;
  if(input.placementCompilerPath){
    const {safe,raw}=input.placementCompilerPath,edits=[];
    (function restore(node,parent){
      if(!node||typeof node!=='object')return;
      if(node.type==='Literal'&&typeof node.value==='string'&&node.value.includes(safe)){
        if(parent?.type!=='VariableDeclarator'||!['adUnitPath','TAKEOVER_CODELESS_AD_UNIT_PATH'].includes(parent.id?.name)||!node.value.startsWith(safe))throw Error('3.29 private MCM path escaped its owned GAM declaration.');
        edits.push({start:node.start,end:node.end,text:literal(raw+node.value.slice(safe.length)),name:parent.id.name});
      }
      for(const value of Object.values(node))if(Array.isArray(value))value.forEach(child=>restore(child,node));else if(value&&typeof value==='object')restore(value,node);
    })(parse(source,{ecmaVersion:2015}));
    if(edits.filter(edit=>edit.name==='adUnitPath').length!==1||edits.filter(edit=>edit.name==='TAKEOVER_CODELESS_AD_UNIT_PATH').length>1)throw Error('3.29 expected unique owned GAM path declarations.');
    for(const edit of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,edit.start)+edit.text+source.slice(edit.end);
    if(source.includes(safe))throw Error('3.29 private MCM compiler prefix escaped.');
  }
  const matches=[];
  (function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id?.name==='createTesseraBidCache')matches.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(parse(source,{ecmaVersion:2015}));
  if(matches.length>1)throw Error('3.29 expected at most one active cache helper.');
  if(matches.length){const node=matches[0];source=source.slice(0,node.start)+browser('createTesseraBidCache')+source.slice(node.end);source=once(source,'var TESSERA_BID_CACHE={"version":"3.28.0"','var TESSERA_BID_CACHE={"version":"3.29.0"');}
  // This facade is private to an owned readiness request. The global native
  // pbjs.requestBids remains untouched; foreign calls never enter this path.
  const anchor='  var _tesseraReady=createTesseraReadiness(window,{\n';
  const helpers=browser('createTesseraPlacementSignals')+'\n'+
    '  var _tesseraPlacement=createTesseraPlacementSignals(window,'+literal(input.placementSignals)+',{slot:function(code){return TESSERA_OVERLAY&&code===TESSERA_OVERLAY.code?_takeOverSlot:(window.adSlots||{})[code];}});\n'+
    '  try{if(!Object.prototype.hasOwnProperty.call(window,"__AD_PLACEMENT"))Object.defineProperty(window,"__AD_PLACEMENT",{value:Object.freeze({snapshot:_tesseraPlacement.snapshot}),writable:false,configurable:false});}catch(_){}\n';
  // Cache options may refer to the initialized helper after construction; no
  // placement read occurs until an actual consent-gated request is prepared.
  const cacheAnchor='  var _tesseraBidCache=createTesseraBidCache(window,TESSERA_BID_CACHE,{sizes:function(code){\n';
  if(matches.length)source=once(source,cacheAnchor,helpers+cacheAnchor.replace('{sizes:','{placementContext:function(code){return _tesseraPlacement.ownedContext(code);},sizes:'));
  else source=once(source,anchor,helpers+anchor);
  source=once(source,anchor,anchor+
    '    placementUnits:function(units,ownedUnits){var codes=Object.create(null);(ownedUnits||[]).forEach(function(unit){if(unit&&typeof unit.code==="string")codes[unit.code]=true;});return (units||[]).map(function(unit){return unit&&Object.prototype.hasOwnProperty.call(codes,unit.code)?_tesseraPlacement.decorate(unit):unit;});},\n');
  const boundary=matches.length?'            if(options.cacheRequest)options.cacheRequest(next.adUnits,next.auctionId);\n':'            var callback=next.bidsBackHandler;\n';
  source=once(source,boundary,'            if(options.placementUnits)next=Object.assign({},next,{adUnits:options.placementUnits(next.adUnits,input.adUnits)});\n'+boundary);
  source=once(source,'            return pb.requestBids(Object.assign({},next,{bidsBackHandler:function(){\n',
    '            if(settled||!consent.ready||consent.epoch!==epoch){finish(null,null,null,\"consent-changed\");return;}\n'+
    '            return pb.requestBids(Object.assign({},next,{bidsBackHandler:function(){\n');
  source=once(source,'          enableTIDs: true,','          enableTIDs: true,\n          consistentTIDs: true,');
  parse(source,{ecmaVersion:2015});
  return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,
    '3.29.0: explicit position metadata and stable actual owned GAM placement identity preserve publisher first-party data and custom/disabled gptPreAuction controls',
    '3.29.0: native consistentTIDs shares each new auction transaction ID across bidders under native activity and consent enforcement',
    '3.29.0: immutable exact-bidder placement context rejects only incompatible earlier cached bids; fresh auctions and unchanged eligible cache remain active']};
}
