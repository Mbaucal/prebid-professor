import {parse} from 'acorn';
import {compileRuntime331} from '../runtime-331/compiler.mjs';
import {browserSources} from '../../.generated/runtime-332-browser-source.mjs';
import {normalizeDynamicFloors} from '../../shared/dynamic-floors/settings.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
export {idempotentStickyStyles} from '../runtime-331/compiler.mjs';

const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
function once(source,before,after){if(source.split(before).length!==2)throw Error('3.32 expected one insertion boundary: '+before.trim());return source.replace(before,()=>after);}
function walk(node,visitor,ancestors=[]){
  if(!node||typeof node!=='object')return;
  visitor(node,ancestors);
  for(const value of Object.values(node))if(Array.isArray(value))value.forEach(child=>walk(child,visitor,[...ancestors,node]));else if(value&&typeof value==='object')walk(value,visitor,[...ancestors,node]);
}
const key=node=>node?.key?.name??node?.key?.value;
/** Reprofile only owned declarations; publisher data containing old versions is literal. */
function reprofile(source){
  const edits=[];let metadata=0,cache=0,viewability=0;
  walk(parse(source,{ecmaVersion:2015}),(node,parents)=>{
    if(node.type==='CallExpression'&&node.callee?.name==='initializeAdRuntimeMetadata'){
      const profile=node.arguments[1]?.elements?.[3];
      if(profile?.value!=='ad-runtime-3.31.0')throw Error('3.32 inherited metadata changed.');
      edits.push({start:profile.start,end:profile.end,text:literal('ad-runtime-3.32.0')});metadata++;
    }
    if(node.type==='Property'&&!node.computed&&key(node)==='version'&&node.value?.value==='3.31.0'&&parents.some(parent=>parent.type==='VariableDeclarator'&&parent.id?.name==='AD_BID_CACHE')){
      edits.push({start:node.value.start,end:node.value.end,text:literal('3.32.0')});cache++;
    }
    if(node.type==='Property'&&!node.computed&&key(node)==='runtimeVersion'&&node.value?.value==='3.31.0'&&parents.some(parent=>parent.type==='CallExpression'&&parent.callee?.property?.name==='defineProperty'&&parent.arguments[1]?.value==='__AD_VIEWABILITY')){
      edits.push({start:node.value.start,end:node.value.end,text:literal('3.32.0')});viewability++;
    }
  });
  if(metadata!==1||cache>1||viewability>1)throw Error('3.32 owned metadata is ambiguous.');
  for(const edit of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,edit.start)+edit.text+source.slice(edit.end);
  return source;
}
/** A single initial native configuration keeps global data empty. Every owned
 * request carries its immutable per-ad-unit floor model through native hooks. */
function configureFloors(source){
  const calls=[];
  walk(parse(source,{ecmaVersion:2015}),node=>{
    if(node.type!=='CallExpression'||node.callee?.object?.name!=='pbjs'||node.callee?.property?.name!=='setConfig'||node.arguments.length!==1)return;
    const config=node.arguments[0];
    if(config.type!=='ObjectExpression')return;
    const floors=config.properties.find(property=>key(property)==='floors');
    if(floors?.value?.type!=='ObjectExpression')return;
    const data=floors.value.properties.find(property=>key(property)==='data');
    const schema=data?.value?.properties?.find(property=>key(property)==='schema');
    const fields=schema?.value?.properties?.find(property=>key(property)==='fields')?.value?.elements?.map(item=>item.value);
    if(JSON.stringify(fields)===JSON.stringify(['mediaType','size','deviceType','dayType','timeOfDay']))calls.push(config);
  });
  if(calls.length!==1)throw Error('3.32 expected one owned manual floor configuration.');
  const config=calls[0];
  return source.slice(0,config.start)+'_adDynamicFloors.configuration(pbjs,'+source.slice(config.start,config.end)+')'+source.slice(config.end);
}

export function compileRuntime332(input){
  if(input.core?.generatorProfileId!=='ad-runtime-3.32.0')throw Error('Dynamic floors require the explicit 3.32 snapshot.');
  const settings=normalizeDynamicFloors(input.dynamicFloors);
  const inherited={...input,core:{...input.core,generatorProfileId:'ad-runtime-3.31.0'}};
  const validated=compilationInput(input);rememberInput(inherited,validated.safeInput,validated.identity);
  const previous=compileRuntime331(inherited);let source=reprofile(previous.adsJs);
  if(settings.enabled){
    if(input.options.enablePrebid!==true||input.options.floors.enabled!==true||!['EUR','USD'].includes(input.options.floors.currency))throw Error('Dynamic floors require Prebid and an enabled EUR or USD manual fallback.');
    const factory=browserSources.createDynamicFloorsController;
    if(typeof factory!=='string')throw Error('3.32 canonical dynamic floors controller is unavailable.');
    const allowedCodes=(input.core.explicitUnits||[]).filter(unit=>['ATF','BTF','Sticky'].includes(unit.type)&&unit.id!==input.overlay?.code&&!Object.hasOwn(input.outstream.units,unit.id)).map(unit=>unit.id);
    const setup=factory+'\n  var _adDynamicFloors=createDynamicFloorsController(window,'+literal({...settings,siteId:input.core.siteId,allowedCodes})+`,function(){
    if(!_adReady||typeof _adReady.snapshot!=='function')return {ready:false,epoch:-1};
    return _adReady.snapshot().consent;
  });
  try{if(Object.prototype.hasOwnProperty.call(window,'__AD_FLOORS'))_adDynamicFloors.stop();
    else Object.defineProperty(window,'__AD_FLOORS',{value:Object.freeze({protocol:'ad-dynamic-floors-1',runtimeVersion:'3.32.0',snapshot:_adDynamicFloors.snapshot}),writable:false,configurable:false});
  }catch(_){_adDynamicFloors.stop();}
`;
    source=once(source,'  var _gamReporting=createGamReporting({\n',setup+'  var _gamReporting=createGamReporting({\n');
    const cacheHelpers=[];
    walk(parse(source,{ecmaVersion:2015}),node=>{if(node.type==='FunctionDeclaration'&&node.id?.name==='createAdBidCache')cacheHelpers.push(node);});
    if(cacheHelpers.length>1)throw Error('3.32 expected at most one inherited cache helper.');
    if(cacheHelpers.length){
      const helper=cacheHelpers[0],factory=browserSources.createAdBidCache;
      if(typeof factory!=='string')throw Error('3.32 canonical currency-safe cache is unavailable.');
      source=source.slice(0,helper.start)+factory+source.slice(helper.end);
      source=once(source,'  var _adBidCache=createAdBidCache(window,AD_BID_CACHE,{placementContext:',
        '  var _adBidCache=createAdBidCache(window,AD_BID_CACHE,{floorContextOwned:_adDynamicFloors.owned,placementContext:');
    }
    source=once(source,'  var _adReady=createAdReadiness(window,{\n','  var _adReady=createAdReadiness(window,{\n    dynamicFloors:_adDynamicFloors,\n');
    const accepted='    consent = {ready:!!ready, phase:phase, epoch:consent.epoch + (changed ? 1 : 0)};\n';
    source=once(source,accepted,accepted+'    try{if(changed&&options.dynamicFloors)options.dynamicFloors.consentChanged();}catch(_){}\n');
    const boundary='            if(options.placementUnits)next=Object.assign({},next,{adUnits:options.placementUnits(next.adUnits,input.adUnits)});\n';
    source=once(source,boundary,boundary+'            if(options.dynamicFloors)next=Object.assign({},next,{adUnits:options.dynamicFloors.prepare(next.adUnits,next.auctionId)});\n');
    source=configureFloors(source);
    source=once(source,'      }catch(error){throw error;}\n\n\n    if(AD_OUTSTREAM.disabledRefreshCodes.length)',
      '        _adDynamicFloors.guardAdjustments(pbjs,[\'standard\'].concat(Object.keys(BIDDER_FLOORS)));\n      }catch(error){throw error;}\n\n\n    if(AD_OUTSTREAM.disabledRefreshCodes.length)');
  }
  parse(source,{ecmaVersion:2015});
  return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,settings.enabled?
    '3.32.0: an opt-in versioned floor model is fetched only after current consent without delaying an auction; validated per-request ad-unit data isolates overlapping native auctions and retains saved manual fallback, global minima, deal policy and cache admission':
    '3.32.0: dynamic floors are OFF; inherited delivery adds no model transport, timer or floor controller']};
}
