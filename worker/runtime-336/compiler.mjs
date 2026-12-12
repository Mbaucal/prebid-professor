import {parse} from 'acorn';
import {compileRuntime3354} from '../runtime-3354/compiler.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
export {idempotentStickyStyles} from '../runtime-3354/compiler.mjs';
import {applyContainerWidth} from './container-width.mjs';

function nodes(root, predicate) {
  const result = [];
  (function walk(node, parents) {
    if (!node || typeof node !== 'object') return;
    if (predicate(node, parents)) result.push(node);
    parents.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(child => walk(child, parents));
      else if (value && typeof value === 'object') walk(value, parents);
    }
    parents.pop();
  })(root, []);
  return result;
}

function once(source, before, after) {
  if (source.split(before).length !== 2) throw Error('3.36.0 expected one lifecycle boundary: ' + before.trim());
  return source.replace(before, () => after);
}

function changeFunction(source, name, transform) {
  const found = nodes(parse(source, {ecmaVersion:2015}), node =>
    node.type === 'FunctionDeclaration' && node.id?.name === name);
  if (found.length !== 1) throw Error('3.36.0 expected one ' + name);
  const [node] = found;
  return source.slice(0, node.start) + transform(source.slice(node.start, node.end)) + source.slice(node.end);
}

// Only rewrite known runtime metadata. Publisher data can also contain version strings.
function reprofile(source) {
  const edits = nodes(parse(source, {ecmaVersion:2015}), (node, parents) => {
    if (node.type !== 'Literal') return false;
    if (node.value === 'ad-runtime-3.35.4') return parents.some(parent =>
      parent.type === 'CallExpression' && parent.callee?.name === 'initializeAdRuntimeMetadata');
    const field = parents.at(-1);
    if (node.value !== '3.35.4' || field?.type !== 'Property' ||
        !['version','runtimeVersion'].includes(field.key?.name ?? field.key?.value)) return false;
    return parents.some(parent =>
      parent.type === 'VariableDeclarator' && parent.id?.name === 'AD_BID_CACHE' ||
      parent.type === 'FunctionDeclaration' && parent.id?.name === 'createAdLifecycle' ||
      parent.type === 'CallExpression' && parent.callee?.property?.name === 'defineProperty' &&
        ['__AD_VIEWABILITY','__AD_FLOORS'].includes(parent.arguments[1]?.value));
  });
  for (const edit of edits.reverse()) {
    const value = edit.value === '3.35.4' ? '3.36.0' : 'ad-runtime-3.36.0';
    source = source.slice(0, edit.start) + JSON.stringify(value) + source.slice(edit.end);
  }
  return source;
}

// A lease covers a specific set of offered sizes, not every individual pixel.
// A late auction must still match at dispatch, even before ResizeObserver fires.
const layoutHelpers = String.raw`function sizeKey(record){
    return record && record.scope !== 'document' && engine.containerSignature ? engine.containerSignature(record.id) : '';
  }
  function hasSizes(record){
    var allowed=engine.sizes(record.id);
    record.widthBlocked=!!(!allowed && engine.containerBlocked && engine.containerBlocked(record.id));
    return allowed;
  }
  function pauseDwell(record){
    record.lastDwell=null;
    record.inView=false;
    if(record.dwell && !engine.refreshRule(record.id).accumulateViewTime)record.dwell=0;
  }
  function validLayout(record){
    var layout=view(record);
    if(!layout.requestable)return false;
    // The page may have scrolled during an automatic refresh auction.
    if(record.pending && record.refreshInView && !record.nativeSubmitted){
      if(record.pendingToken.layoutExpired)return false;
      if(!record.inView || layout.pct<engine.refreshRule(record.id).exitViewPct){
        record.pendingToken.layoutExpired=true;
        pauseDwell(record);
        return false;
      }
    }
    return true;
  }
  function retireLayout(record){
    if(!view(record).requestable)return true;
    // GPT already owns a submitted request, even before slotRequested arrives.
    // Resizing the host must not create a second opportunity in that interval.
    if(record.nativeSubmitted)return false;
    var changed=record.widthKey!==sizeKey(record);
    if(!record.requests)return changed;
    // Keep the displayed creative while a pending refresh becomes obsolete.
    // Mark the attempt so a transient change cannot revive an older auction.
    if(changed && record.pendingToken)record.pendingToken.layoutExpired=true;
    if(record.refreshInView)validLayout(record);
    if(changed && !hasSizes(record))pauseDwell(record);
    return false;
  }
  function cancelDelivery(token){
    // An aborted SRA group may contain siblings whose own geometry still fits.
    // Release only this group's undispatched attempts, never a replacement.
    token.leases.forEach(function(lease){
      var record=lease.record;
      if(!alive(record)||record.slot!==lease.slot||!lease.attempt||
         record.pendingToken!==lease.attempt||record.nativeSubmitted)return;
      record.pending=false;record.pendingToken=null;record.prefetched=false;
      record.failedUntil=Date.now()+250;
    });
    schedule(250);
  }
  function observePosition(record){
    if(typeof win.ResizeObserver!=='function')return;
    try{
      if(!sizeObserver)sizeObserver=new win.ResizeObserver(geometryChanged);
      sizeObserver.observe(record.element);
    }catch(_){ /* The existing geometry checks also run on the timer. */ }
  }
  function stopObserving(record){
    if(!sizeObserver)return;
    sizeObserver.unobserve(record.element);
    if(!records.size){sizeObserver.disconnect();sizeObserver=null;}
  }
  `;

function guardLifecycle(text) {
  const edit = (before, after) => { text = once(text, before, after); };
  edit('geometryObserver=null,geometryListening=false', 'geometryObserver=null,sizeObserver=null,geometryListening=false');
  edit('function capture(codes)', layoutHelpers + 'function capture(codes)');
  edit('slot:record&&record.slot}', 'slot:record&&record.slot,sizes:sizeKey(record),attempt:record&&record.pendingToken}');
  edit('lease.record.slot===lease.slot&&', 'lease.record.slot===lease.slot&&lease.sizes===sizeKey(lease.record)&&');
  edit('view(lease.record).requestable', 'validLayout(lease.record)');
  edit('api:api,submissionFailed:', 'api:api,cancelDelivery:cancelDelivery,submissionFailed:');
  edit('record.pending=true;record.pendingToken=token;', 'record.widthKey=sizeKey(record);record.refreshInView=automatic&&record.inView;record.pending=true;record.pendingToken=token;');
  edit('record.pending=true;record.pendingToken=prefetchLease;', 'record.widthKey=prefetchLease.leases[0].sizes;record.pending=true;record.pendingToken=prefetchLease;');
  edit('(record.pending||record.prefetched)&&!view(record).requestable',
       '(record.pending||record.prefetched)&&retireLayout(record)');
  edit('record.prefetched=false;record.lastDwell=null;record.inView=false;', 'record.prefetched=false;pauseDwell(record);');
  edit("note('hidden-work-retired')", "note('layout-work-retired')");
  edit('totals.registered++;watchGeometry();', 'totals.registered++;observePosition(record);watchGeometry();');
  edit('records.delete(record.id);handles.delete(record.handle);','records.delete(record.id);stopObserving(record);handles.delete(record.handle);');
  edit('record.failedUntil>at||!engine.sizes(record.id))return;', 'record.failedUntil>at)return;\n      if(!hasSizes(record)){pauseDwell(record);return;}');
  edit('!record.slot&&view(record).requestable&&engine.sizes(record.id);','!record.slot&&hasSizes(record)&&view(record).requestable;');
  edit('if(!visibility.requestable){record.lastDwell=null;record.inView=false;return;}', 'if(!visibility.requestable){pauseDwell(record);return;}');
  // Both background and consent pauses interrupt continuous viewing.
  const idle = 'records.forEach(function(record){record.lastDwell=null;});';
  if (text.split(idle).length !== 4) throw Error('Unexpected visibility pause boundaries.');
  text = text.replaceAll(idle, 'records.forEach(pauseDwell);');
  edit('record.prefetched=false;record.lastDwell=null;});note', 'record.prefetched=false;pauseDwell(record);});note');
  edit('resources:{activePages:', 'widthBlockedPositions:Array.from(records.values()).filter(function(record){return record.widthBlocked;}).map(function(record){return record.id;}),\n    resources:{activePages:');
  edit('state.failure,state.resources,', 'state.failure,state.widthBlockedPositions,state.resources,');
  edit('observedElements:geometryObserver?1:0', 'observedElements:(geometryObserver?1:0)+(sizeObserver?records.size:0)');
  return text;
}

function guardDelivery(text) {
  // Delivery waits on the CMP after the auction callback has handed off the
  // group. Its initial caller may therefore believe the group has already sent.
  text = once(text, 'whenConsent(function(){', `function cancelGroup(){
      pending.forEach(function(slot){pendingSlots.delete(slot);});
      _adLifecycle.cancelDelivery(managedDelivery);
    }
    whenConsent(function(){`);
  text = once(text, 'if(!_adLifecycle.valid(managedDelivery)){pending.forEach(function(slot){pendingSlots.delete(slot);});return;}',
    'if(!_adLifecycle.valid(managedDelivery)){cancelGroup();return;}');
  text = once(text, 'if(!_adLifecycle.valid(managedDelivery))return;', 'if(!_adLifecycle.valid(managedDelivery)){cancelGroup();return;}');
  return once(text, 'bidsBackHandler:function(){deliver(service, pending, settings, true);}',
    'onManagedCancel:cancelGroup,bidsBackHandler:function(){if(_adLifecycle.valid(managedDelivery))deliver(service,pending,settings,true);else cancelGroup();}');
}

export function compileRuntime336(input) {
  if (input.core?.generatorProfileId !== 'ad-runtime-3.36.0') throw Error('Select managed runtime 3.36.0.');
  const inherited = {...input, core: {...input.core, generatorProfileId:'ad-runtime-3.35.4'}};
  const identity = compilationInput(input);
  rememberInput(inherited, identity.safeInput, identity.identity);
  const previous = compileRuntime3354(inherited);
  let source = reprofile(applyContainerWidth(previous.adsJs));
  source = changeFunction(source, 'createAdLifecycle', guardLifecycle);
  source = changeFunction(source, 'deliver', guardDelivery);
  parse(source, {ecmaVersion:2015});
  return {...previous, adsJs:source, adsMinJs:source, patches:[...previous.patches,
    '3.36.0 checks available banner width before requests, invalidates stale size selections and interrupts continuous refresh timers on visibility loss']};
}
