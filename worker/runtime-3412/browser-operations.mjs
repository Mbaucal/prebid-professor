/** Closure-only reservations. Native request/bid objects are never annotated. */
export function createAuctionOperations3412(win,hooks){
  var sequence=0,locks=new WeakMap(),operations=new Set(),auctions=new Map(),requests=new Map(),events=[],responses=[];
  var counters={reserved:0,cancelled:0,handed:0};
  function note(op,row,phase,reason){
    events.push({operationSeq:op.id,kind:op.kind,phase:phase,consentEpoch:op.epoch,logicalId:row.logicalId,nativeId:row.nativeId,generation:row.generation,reason:reason||null});
    if(events.length>300)events.shift();
  }
  function authority(){var c=hooks.consent();return c&&c.ready===true&&Number.isSafeInteger(c.epoch)&&c.epoch>=0?c.epoch:null;}
  function facts(value,depth){
    if(value===null||typeof value==='string'||typeof value==='boolean')return value;
    if(typeof value==='number'&&Number.isFinite(value))return value;
    if(!value||typeof value!=='object'||depth>16)throw Error('Invalid immutable auction facts.');
    if(!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw Error('Invalid immutable auction facts.');
    var result=Array.isArray(value)?[]:{};if(Object.keys(value).length>2000)throw Error('Auction facts are too large.');
    Object.keys(value).forEach(function(key){var p=Object.getOwnPropertyDescriptor(value,key);if(!p||!Object.prototype.hasOwnProperty.call(p,'value')||['__proto__','constructor','prototype'].indexOf(key)>=0)throw Error('Invalid immutable auction facts.');result[key]=facts(p.value,depth+1);});
    return Object.freeze(result);
  }
  function policy(unit,row){return hooks.context?facts(hooks.context(unit,row),0):null;}
  function reason(op,row,phase){
    if(!operations.has(op)||row.cancelled||row.handed)return 'settled';
    if(locks.get(row.slot)!==op)return 'ownership';
    if(!hooks.identity.current(row.identity)||hooks.identity.forSlot(row.slot)!==row.identity)return 'retired';
    if(authority()===null||authority()!==op.epoch)return 'consent';
    var refusal=op.automatic&&hooks.eligible?hooks.eligible(row.slot,phase)||'':'';
    if(refusal)return refusal;
    // Eligibility/geometry integrations can reenter CMP or retire the host.
    if(!operations.has(op)||row.cancelled||row.handed||locks.get(row.slot)!==op)return 'settled';
    if(!hooks.identity.current(row.identity)||hooks.identity.forSlot(row.slot)!==row.identity)return 'retired';
    if(authority()===null||authority()!==op.epoch)return 'consent';
    return '';
  }
  function cancel(op,row,why){
    if(row.handed||row.cancelled)return;
    row.cancelled=true;row.staged=null;if(locks.get(row.slot)===op)locks.delete(row.slot);
    counters.cancelled++;note(op,row,'cancelled',why);
    if(hooks.cancel)hooks.cancel(row.slot,why,op);
  }
  function reserve(slots,kind,automatic){
    var epoch=authority();if(epoch===null)return null;
    var op={id:++sequence,kind:kind||'refresh',automatic:automatic!==false,epoch:epoch,rows:new Map(),phase:'reserved'};
    operations.add(op);
    (slots||[]).forEach(function(slot){
      var identity=hooks.identity.forSlot(slot);if(!identity||!hooks.identity.current(identity)||locks.has(slot))return;
      var row={slot:slot,identity:identity,logicalId:identity.logicalId,nativeId:identity.nativeId,generation:identity.generation,cancelled:false,handed:false,staged:null};
      op.rows.set(identity.nativeId,row);locks.set(slot,op);counters.reserved++;note(op,row,'reserved');
    });
    if(!op.rows.size){operations.delete(op);return null;}
    return op;
  }
  function eligible(op,phase){
    if(!op)return [];
    var rows=[];op.rows.forEach(function(row){if(row.handed||row.cancelled)return;var why=reason(op,row,phase);if(why)cancel(op,row,why);else rows.push(row);});
    op.phase=phase;return rows;
  }
  function filter(op,input,phase){
    var rows=eligible(op,phase),codes=new Set(rows.map(function(row){return row.nativeId;}));
    var next=Object.assign({},input);
    if(Object.prototype.hasOwnProperty.call(input,'adUnits'))next.adUnits=(input.adUnits||[]).filter(function(unit){return unit&&codes.has(unit.code);});
    if(Object.prototype.hasOwnProperty.call(input,'adUnitCodes'))next.adUnitCodes=(input.adUnitCodes||[]).filter(function(code){return codes.has(code);});
    return next;
  }
  function auction(op,id,units){
    var rows=eligible(op,'auction-started'),allowed=new Set(rows.map(function(row){return row.nativeId;})),context=new Map();
    (units||[]).forEach(function(unit){if(!unit||!allowed.has(unit.code))return;var row=op.rows.get(unit.code);context.set(unit.code,{op:op,row:row,epoch:op.epoch,auctionId:id,nativeId:unit.code,policy:policy(unit,row)});note(op,row,'auction-started');});
    if(typeof id==='string'&&id){auctions.set(id,context);while(auctions.size>256)auctions.delete(auctions.keys().next().value);}
    var finalRows=eligible(op,'auction-captured'),finalCodes=new Set(finalRows.map(function(row){return row.nativeId;}));
    context.forEach(function(value,code){if(!finalCodes.has(code))context.delete(code);});
    return (units||[]).filter(function(unit){return unit&&context.has(unit.code);});
  }
  function capture(id,units,epoch){
    var context=new Map();
    (units||[]).forEach(function(unit){var identity=unit&&hooks.identity.forNative&&hooks.identity.forNative(unit.code);if(!identity||!hooks.identity.current(identity))return;var row={logicalId:identity.logicalId,nativeId:identity.nativeId,generation:identity.generation,identity:identity,slot:identity.slot};context.set(unit.code,{op:null,row:row,epoch:epoch,auctionId:id,nativeId:unit.code,policy:policy(unit,row)});});
    if(typeof id==='string'&&id){auctions.set(id,context);while(auctions.size>256)auctions.delete(auctions.keys().next().value);}
  }
  function bidderRequest(value){
    var context=value&&auctions.get(value.auctionId);if(!context||!Array.isArray(value.bids))return;
    value.bids.forEach(function(bid){var captured=bid&&context.get(bid.adUnitCode),id=bid&&bid.bidId;if(!captured||typeof id!=='string'||!id||id.length>256)return;var old=requests.get(id);if(old){if(old.context!==captured||old.bidder!==value.bidderCode)old.ambiguous=true;return;}requests.set(id,{context:captured,bidder:value.bidderCode,bid:bid,ambiguous:false});});
    while(requests.size>4096)requests.delete(requests.keys().next().value);
  }
  function contextForBid(bid){
    if(!bid||typeof bid.requestId!=='string')return null;
    var requested=requests.get(bid.requestId),value=requested&&requested.context;
    var refusal=!value?'unbound-request':requested.ambiguous?'ambiguous-request':bid.auctionId!==value.auctionId||bid.adUnitCode!==value.nativeId||bid.bidderCode!==requested.bidder?'binding-mismatch':!hooks.identity.current(value.row.identity)?'retired':authority()!==value.epoch?'consent':null;
    if(value){var evidence={requestId:bid.requestId,auctionId:value.auctionId,nativeId:value.nativeId,logicalId:value.row.logicalId,consentEpoch:value.epoch,current:!refusal,reason:refusal};
    var last=responses[responses.length-1];if(!last||JSON.stringify(last)!==JSON.stringify(evidence)){responses.push(evidence);if(responses.length>100)responses.shift();}}
    if(!value||requested.ambiguous||refusal==='binding-mismatch')return null;
    // The captured epoch is never replaced by the latest epoch for the same N.
    return {epoch:value.epoch,auctionId:value.auctionId,nativeId:value.nativeId,logicalId:value.row.logicalId,generation:value.row.generation,current:!refusal,policy:value.policy};
  }
  function stage(op,slot,value){
    var row=hooks.identity.forSlot(slot),entry=row&&op.rows.get(row.nativeId);
    if(!entry||reason(op,entry,'targeting-staged'))return false;
    entry.staged=value;note(op,entry,'targeting-staged');return true;
  }
  function handoff(op,slots,send){
    var allowed=new Set(eligible(op,'native-handoff').map(function(row){return row.slot;})),ready=(slots||[]).filter(function(slot){return allowed.has(slot);});
    if(!ready.length)return undefined;
    // send is the actual native call boundary; targeting may have reentered CMP.
    var result;
    try{result=send(ready);}catch(error){op.rows.forEach(function(row){if(ready.indexOf(row.slot)>=0)cancel(op,row,'native-error');});throw error;}
    commit(op,ready);
    return result;
  }
  function commit(op,slots){(slots||[]).forEach(function(slot){var identity=hooks.identity.forSlot(slot),row=identity&&op.rows.get(identity.nativeId);if(!row||row.handed||row.cancelled)return;row.handed=true;if(locks.get(slot)===op)locks.delete(slot);counters.handed++;note(op,row,'handed');if(hooks.commit)hooks.commit(slot,row.staged,op);row.staged=null;});}
  function finish(op,why){if(!op)return;op.rows.forEach(function(row){if(!row.handed&&!row.cancelled)cancel(op,row,why||'finished');});operations.delete(op);}
  function retire(slot){operations.forEach(function(op){op.rows.forEach(function(row){if(row.slot===slot)cancel(op,row,'retired');});if(Array.from(op.rows.values()).every(function(row){return row.handed||row.cancelled;}))operations.delete(op);});}
  return {reserve:reserve,eligible:eligible,filter:filter,auction:auction,capture:capture,commit:commit,bidderRequest:bidderRequest,contextForBid:contextForBid,stage:stage,handoff:handoff,finish:finish,retire:retire,
    snapshot:function(){return {version:'3.41.2',counters:Object.assign({},counters),operations:Array.from(operations).map(function(op){return {operationSeq:op.id,kind:op.kind,consentEpoch:op.epoch,phase:op.phase,positions:Array.from(op.rows.values()).map(function(row){return {logicalId:row.logicalId,nativeId:row.nativeId,generation:row.generation,status:row.handed?'handed':row.cancelled?'cancelled':'reserved'};})};}),events:events.map(function(row){return Object.assign({},row);}),requests:Array.from(requests).slice(-100).map(function(entry){var value=entry[1].context;return {requestId:entry[0],auctionId:value.auctionId,nativeId:value.nativeId,logicalId:value.row.logicalId,consentEpoch:value.epoch,generation:value.row.generation,ambiguous:entry[1].ambiguous};}),responses:responses.map(function(row){return Object.assign({},row);})};}};
}
