import {parse} from 'acorn';
import {createReadiness3412} from './browser-readiness.mjs';
import {createAdBidCache3412} from './browser-bid-cache.mjs';
import {createConsentLifecycle} from '../runtime-338/browser-readiness.mjs';
import {walk3412,rewrite3412,changeFunction3412,literal3412,once3412} from './publisher.mjs';

function callOptions(source,name,index,fields){
  const calls=[];walk3412(parse(source,{ecmaVersion:2015}),node=>{if(node.type==='CallExpression'&&node.callee.name===name)calls.push(node);});
  if(calls.length!==1)throw Error('HTML3412 expected one '+name+' setup.');
  const object=calls[0].arguments[index];if(object?.type!=='ObjectExpression')throw Error('HTML3412 setup options changed.');
  const edits=[];
  for(const[key,text]of Object.entries(fields)){
    const existing=object.properties.filter(property=>(property.key.name??property.key.value)===key);
    if(existing.length>1)throw Error('HTML3412 setup property is ambiguous: '+key);
    if(existing.length)edits.push({start:existing[0].value.start,end:existing[0].value.end,text});
    else edits.push({start:object.end-1,end:object.end-1,text:','+key+':'+text});
  }
  let cursor=0,result='';for(const edit of edits.sort((a,b)=>a.start-b.start||a.end-b.end)){if(edit.start<cursor)throw Error('HTML3412 setup edits overlap.');result+=source.slice(cursor,edit.start)+edit.text;cursor=edit.end;}return result+source.slice(cursor);
}

/** Native correlation uses N; wrapper/publisher policy continues to use L. */
export function patchReadiness3412(source,input){
  source=changeFunction3412(source,'createAdReadiness',()=>createConsentLifecycle.toString()+'\n'+createReadiness3412.toString());
  source=rewrite3412(source,(node,_parent,edit)=>{if(node.type==='CallExpression'&&node.callee.name==='createAdReadiness')edit(node.callee,'createReadiness3412');});
  const bidCurrent="function(bid,captured){var logical=adLogicalNative3412(bid.adUnitCode);if(!logical||!captured||captured.logicalId!==logical||!captured.current)return false;var unit=adUnitFromCode(logical),media=unit&&unit.mediaTypes;if(!media||!_adBidderRules.simulate({bidder:bid.bidderCode,code:logical}).allowed)return false;var width=Number(bid.width),height=Number(bid.height);if(bid.mediaType==='native')return !!media.native&&JSON.stringify(captured.policy.sizes.native)===JSON.stringify(media.native);if(bid.mediaType==='video'){var size=media.video&&media.video.playerSize;if(!size||JSON.stringify(captured.policy.sizes.video&&captured.policy.sizes.video.playerSize)!==JSON.stringify(size))return false;if(Array.isArray(size)&&Array.isArray(size[0]))size=size[0];return !(width>0&&height>0)||Number(size[0])===width&&Number(size[1])===height;}return !!(media.banner&&media.banner.sizes&&media.banner.sizes.some(function(size){return Array.isArray(size)&&Number(size[0])===width&&Number(size[1])===height;}));}";
  const nativeGetter='function(slot){return slot&&slot.getSlotElementId?slot.getSlotElementId():null;}';
  source=callOptions(source,'createReadiness3412',1,{
    sdk:input.options.enablePrebid===true?'_adSdk3412':'null',lifecycleFactory:'createConsentLifecycle',lifecycleSettings:literal3412(input.consentLifecycle),
    auctionId:'createAdAuctionId(window)',operations:'_adOperations3412',nativeCode:'adNativeLogical3412',nativeUnits:'adNativeUnits3412',refreshUnits:'adRefreshNativeUnits3412',unitEligible:'adNativeUnitEligible3412',
    code:nativeGetter,
    bidCurrent,
    unit:'function(native){var logical=adLogicalNative3412(native);return logical?adUnitFromCode(logical):null;}',
    timeout:'function(native){var logical=adLogicalNative3412(native);return logical?getAdUnitTimeoutMs(logical):1500;}',
    alive:'function(slot){return slot===_takeOverCodelessGuardSlot||_adPublisher.current(slot)&&(slot===_takeOverSlot||_adLayoutReadiness.requestable(slot));}',
    settled:'function(slots){if(_adAutomaticLazy3412)_adAutomaticLazy3412.settled(slots);}',
    discard:'function(codes){_gamReporting.discard(codes.map(function(code){return adSlotNative3412(code,true);}).filter(Boolean));}'
  });
  source=callOptions(source,'createGamReporting',0,{
    code:nativeGetter,
    readiness:'function(native){return _adReady&&_adReady.reportingNative(native);}',
    reportingPrebid:'function(native){var logical=adLogicalNative3412(native),unit=logical&&HAS_PREBID&&BIDDERS&&BIDDERS.length?adUnitFromCode(logical):null;return !!(unit&&Array.isArray(unit.bids)&&unit.bids.length);}',
    consentDeadline:'function(codes){var maximum=0;codes.forEach(function(native){var logical=adLogicalNative3412(native),rule=logical&&getAdUnitRuntimeRule(logical),value=Number(rule&&rule.cmpTimeout||0);if(value>maximum)maximum=value;});return maximum||8000;}'
  });
  source=callOptions(source,'createContextualSignals',2,{code:nativeGetter});
  if(input.options.enablePrebid===true){source=changeFunction3412(source,'installOutstreamRenderGuard',text=>{
    text=once3412(text,"options.codes.indexOf(bid.adUnitCode)<0","options.codes.indexOf(options.logicalCode(bid.adUnitCode))<0");
    text=once3412(text,"options.codes.indexOf(code)>=0","options.codes.indexOf(options.logicalCode(code))>=0");
    return once3412(text,'var scope=options.consent();\n    var record=records[bid.adId]={epoch:scope&&scope.ready?scope.epoch:-1,code:bid.adUnitCode,',
      'var captured=options.bidContext(bid),scope=options.consent();if(!captured||!captured.current||!scope||!scope.ready||captured.epoch!==scope.epoch)return;\n    var record=records[bid.adId]={epoch:captured.epoch,code:bid.adUnitCode,');
  });
  source=callOptions(source,'installOutstreamRenderGuard',1,{
    logicalCode:'adLogicalNative3412',bidContext:'function(bid){return _adOperations3412.contextForBid(bid);}',
    sizeMatches:'function(native,size){var logical=adLogicalNative3412(native),settings=logical&&AD_OUTSTREAM.units[logical];if(!settings)return false;if(settings.playerSizing!==\'size-map\')return true;var cfg=getUnitConfigById(logical),current=outstreamPlayerSize(settings,cfg&&cfg.sizeMapName);return !!current&&current[0]===size[0]&&current[1]===size[1];}',
    authorized:'function(native,id){var slot=adSlotNative3412(native);if(!slot||!_adPublisher.current(slot))return false;return slot.getTargetingKeys().some(function(key){return /^hb_adid(?:_|$)/.test(key)&&slot.getTargeting(key).map(String).indexOf(String(id))!==-1;});}'
  });}
  source=changeFunction3412(source,'createContextualSignals',text=>text);
  // Responsive Outstream is reconstructed before the native request; its
  // configuration lookup remains logical while its returned unit remains N.
  source=source.replace('var settings=AD_OUTSTREAM.units[unit.code];','var logical=adLogicalNative3412(unit.code),settings=logical&&AD_OUTSTREAM.units[logical];')
    .replace("settings&&settings.playerSizing==='size-map'?adUnitFromCode(unit.code):unit","settings&&settings.playerSizing==='size-map'?adUnitFromCode(logical):unit");
  const caches=[];walk3412(parse(source,{ecmaVersion:2015}),node=>{if(node.type==='FunctionDeclaration'&&node.id.name==='createAdBidCache')caches.push(node);});
  if(caches.length>1)throw Error('HTML3412 cache factory is ambiguous.');
  if(caches.length){
    source=changeFunction3412(source,'createAdBidCache',()=>createAdBidCache3412.toString());
    source=rewrite3412(source,(node,_parent,edit)=>{if(node.type==='CallExpression'&&node.callee.name==='createAdBidCache')edit(node.callee,'createAdBidCache3412');});
    source=callOptions(source,'createAdBidCache3412',2,{
      logicalCode:'adLogicalNative3412',bidContext:'function(bid){return _adOperations3412.contextForBid(bid);}',bidCurrent,
      sizes:'function(native){var logical=adLogicalNative3412(native),unit=logical&&adUnitFromCode(logical);return unit&&unit.mediaTypes&&unit.mediaTypes.banner&&unit.mediaTypes.banner.sizes||[];}',
      currentAllows:'function(bidder,native){var logical=adLogicalNative3412(native);return !!logical&&_adBidderRules.simulate({bidder:bidder,code:logical}).allowed&&'+(source.includes('function createBidderAccounts(')?'_adBidderAccounts.allows(bidder)':'true')+';}'
    });
  }
  parse(source,{ecmaVersion:2015});return source;
}
