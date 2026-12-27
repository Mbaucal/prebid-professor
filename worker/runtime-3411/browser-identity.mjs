/** Directional L(saved policy), D(authored DOM), N(real native host) ownership. */
export function createNativeIdentity3411(win,bindings){
  var doc=win.document,sequence=0,bySlot=new WeakMap(),byNative=new Map(),current=new Map(),retired=[];
  function owns(code){return Object.prototype.hasOwnProperty.call(bindings,code);}
  function create(code,outer){
    if(!owns(code)||!outer||outer.id!==bindings[code].domId||outer.isConnected===false)throw Error('Invalid native host owner.');
    var prior=current.get(code);if(prior&&!prior.retired)throw Error('Retire the previous native host first.');
    var host=doc.createElement('div'),id;
    do{id='ad-slot-3411-'+(++sequence);}while(doc.getElementById(id)||owns(id)||Object.keys(bindings).some(function(code){return bindings[code].domId===id;}));
    host.id=id;host.className='wrapperAd';host.setAttribute('data-ad-publisher-code',code);host.style.width='100%';outer.appendChild(host);
    var row={logicalId:code,domId:bindings[code].domId,nativeId:id,generation:sequence,outer:outer,host:host,slot:null,retired:false};
    current.set(code,row);byNative.set(id,row);return row;
  }
  function bind(slot,row){
    if(!row||row.retired||current.get(row.logicalId)!==row||row.slot||bySlot.has(slot)||!slot||typeof slot.getSlotElementId!=='function'||slot.getSlotElementId()!==row.nativeId||doc.getElementById(row.nativeId)!==row.host)throw Error('Native slot identity does not match its actual host.');
    row.slot=slot;bySlot.set(slot,row);return row;
  }
  function valid(row){
    return !!(row&&!row.retired&&current.get(row.logicalId)===row&&row.host.isConnected!==false&&row.outer.isConnected!==false&&row.outer.id===row.domId&&row.host.id===row.nativeId&&row.host.parentNode===row.outer&&doc.getElementById(row.nativeId)===row.host&&(!row.slot||row.slot.getSlotElementId()===row.nativeId));
  }
  function retire(row){
    if(!row||row.retired)return;
    row.retired=true;if(current.get(row.logicalId)===row)current.delete(row.logicalId);
    retired.push(row.nativeId);
    while(retired.length>256){var id=retired.shift(),old=byNative.get(id);if(old&&old.retired)byNative.delete(id);}
  }
  function forSlot(slot){return bySlot.get(slot)||null;}
  return {create:create,bind:bind,retire:retire,current:valid,forSlot:forSlot,
    forLogical:function(code){return current.get(code)||null;},forNative:function(code){return byNative.get(code)||null;},
    logicalForNative:function(code){var row=byNative.get(code);return row?row.logicalId:null;},
    codeForElement:function(node){var result=null;current.forEach(function(row){if(row.host===node&&valid(row))result=row.logicalId;});return result;},
    snapshot:function(){return Array.from(current.values()).map(function(row){return {logicalId:row.logicalId,domId:row.domId,nativeId:row.nativeId,generation:row.generation,current:valid(row)};});}};
}
