import {installManualTestConsent, manualTestConsentReport} from './test-page-consent.mjs';

// Only this verified Preview's opaque document may simulate unavailable cookies.
// The native denied read is the prerequisite; no publisher/prototype/storage API
// is modified and no cookie value is retained by the discard-only surface.
const unavailablePreviewCookies341 = new WeakMap();
export function installUnavailablePreviewCookies341(win,model) {
  if(!model.html341||!model.nativeBootstrap||model.inactive)return false;
  const doc=win.document;
  if(win.origin!=='null'||!doc||doc.nodeType!==9||doc.defaultView!==win||Object.getOwnPropertyDescriptor(doc,'cookie'))return false;
  try{void doc.cookie;return false;}catch(error){if(error?.name!=='SecurityError')return false;}
  const get=()=>'',set=()=>{};
  Object.defineProperty(doc,'cookie',{get,set,enumerable:false,configurable:false});
  unavailablePreviewCookies341.set(win,{document:doc,get,set});
  return true;
}

// The server emits the exact canonical factory outside the bundled client.
// Construction reserves ownership; only the saved wrapper may call ensure().
export function installHtml341TestContext(win,model) {
  if(!model.html341||!model.nativeBootstrap)return null;
  const successor=['ad-runtime-3.41.1','ad-runtime-3.41.2','ad-runtime-3.41.3','ad-runtime-3.41.4'].includes(model.runtimeId),suffix=model.runtimeId==='ad-runtime-3.41.4'?'3414':model.runtimeId==='ad-runtime-3.41.3'?'3413':model.runtimeId==='ad-runtime-3.41.2'?'3412':successor?'3411':'341';
  if(Object.getOwnPropertyDescriptor(win,'__AD_AB_SDK_'+suffix))throw Error('An HTML 3.41 SDK context already exists. Restart this test.');
  const installed=Object.getOwnPropertyDescriptor(win,'__AD_PREVIEW_SDK_FACTORY_'+suffix);
  if(!installed||installed.writable||installed.configurable||typeof installed.value!=='function')throw Error('The saved SDK factory is unavailable.');
  const namespace=Object.getOwnPropertyDescriptor(win,'pbjs');
  if((namespace&&!Object.hasOwn(namespace,'value'))||(!namespace&&'pbjs' in win))throw Error('A foreign Prebid namespace is present. Restart this test.');
  let stub=namespace?.value;
  if(stub!==undefined&&stub!==null){
    if(typeof stub!=='object'||Array.isArray(stub))throw Error('A foreign Prebid namespace is present. Restart this test.');
    for(const name of ['libLoaded','requestBids','setConfig','onEvent','getConfig']){
      const field=Object.getOwnPropertyDescriptor(stub,name);
      if((field&&(!Object.hasOwn(field,'value')||field.value!==undefined&&field.value!==false))||(!field&&name in stub))throw Error('A foreign Prebid SDK is present. Restart this test.');
    }
    const queue=Object.getOwnPropertyDescriptor(stub,'que');
    if(!queue||!Object.hasOwn(queue,'value')||!Array.isArray(queue.value))throw Error('The Prebid startup queue is unavailable. Restart this test.');
  }
  installUnavailablePreviewCookies341(win,model);
  const descriptor=Object.freeze({...model.nativeBootstrap,requiredModules:Object.freeze(model.nativeBootstrap.requiredModules.slice())});
  const decoded=win.atob(model.assets.prebid),bytes=new Uint8Array(decoded.length);
  for(let index=0;index<decoded.length;index++)bytes[index]=decoded.charCodeAt(index);
  const owner={},baseUrl=win.location.href,rootLease=installed.value(win,descriptor,{owner,baseUrl,assetBytes:bytes.buffer});
  if(rootLease.snapshot().status!=='idle')throw Error('The saved SDK ownership could not be initialized.');
  if(stub===undefined||stub===null){stub={que:[]};win.pbjs=stub;}
  if(Object.getOwnPropertyDescriptor(win,'pbjs')?.value!==stub)throw Error('The Prebid startup queue could not be reserved.');
  // The opaque sandbox cannot access publisher cookies or IDs. Tell the real
  // SDK that device storage is unavailable before its first auction; no native
  // method, saved package byte, CMP result or browser permission is replaced.
  // Native command processing may yield before onload. Capability policy must
  // precede pre-existing diagnostic commands and any early Sticky setup.
  Array.prototype.unshift.call(stub.que,()=>{
    if(Object.getOwnPropertyDescriptor(win,'pbjs')?.value!==stub)return;
    const health=rootLease.snapshot(),status=health.status;
    // Corrected HTML releases a slow request after three seconds but retains its one
    // owned SDK load. Native queue processing still precedes onload, so apply
    // this sandbox capability policy during that exact recoverable interval.
    const lateOwnedLoad=successor&&status==='unavailable'&&health.reason==='load-timeout'&&
      Object.getOwnPropertyDescriptor(win,'pbjs')?.value===stub;
    const configure=Object.getOwnPropertyDescriptor(stub,'setConfig');
    if((status!=='loading'&&status!=='ready'&&!lateOwnedLoad)||!configure||!Object.hasOwn(configure,'value')||typeof configure.value!=='function')return;
    configure.value.call(stub,{deviceAccess:false});
  });
  const context=Object.freeze({schemaVersion:1,runtimeId:model.runtimeId,descriptor,owner,rootLease,baseUrl,nonce:''});
  Object.defineProperty(win,'__AD_AB_SDK_'+suffix,{value:context,writable:false,configurable:false});
  return rootLease;
}

export function readHtml341PreviewCapabilities(win,lease) {
  if(!lease)return null;
  let applied=false;
  try{const pb=Object.getOwnPropertyDescriptor(win,'pbjs')?.value;if(lease.owns(pb))applied=pb.getConfig('deviceAccess')===false;}catch{}
  const simulation=unavailablePreviewCookies341.get(win),cookie=simulation&&Object.getOwnPropertyDescriptor(win.document,'cookie');
  const storageSimulation=simulation&&simulation.document===win.document&&cookie?.get===simulation?.get&&cookie?.set===simulation?.set?'unavailable-cookie':'none';
  return {scope:'isolated-preview',deviceStorage:false,userIdSync:false,storageSimulation,policy:applied?'applied':'pending-or-unavailable'};
}

// Read the real GPT identity and its unique DOM ancestry. L is a saved row;
// D is the authored outer DIV, while N remains the genuine native getter.
export function testPageUnitForSlot(slot,units,doc,modern=false) {
  const native=slot.getSlotElementId();
  if(!modern)return units.find(unit=>unit.id===native)?.id||null;
  const elements=[...doc.querySelectorAll('[id]')],hosts=elements.filter(node=>node.id===native);
  if(hosts.length!==1||hosts[0].isConnected!==true)return null;
  const matches=units.filter(unit=>{
    const outer=elements.filter(node=>node.id===(unit.domId||unit.id));
    return outer.length===1&&outer[0].isConnected===true&&(outer[0]===hosts[0]||outer[0].contains(hosts[0]));
  });
  return matches.length===1?matches[0].id:null;
}

// Only copy known diagnostics. Never serialize arbitrary runtime/CMP data.
export function readTestPageConsent(runtime, {started, ads, prebid}) {
  const prerequisiteFailed = prebid === 'failed';
  const state = {status:!started ? 'not-started' : prerequisiteFailed ? 'unavailable' : ads === 'not started' || ads === 'loading' ? 'loading' : 'unavailable', phase:null, ready:null, epoch:null};
  if (!started || prerequisiteFailed || ads !== 'ready') return state;
  try {
    if (typeof runtime?.snapshot !== 'function') return state;
    const consent = runtime.snapshot()?.consent;
    const phases = ['cmp-missing','cmp-loading','cmp-error','scope-unknown','user-decision','decision-ready','cmp-api-changed','reload-required','cmp-no-response','startup-verifying'];
    if (!consent || !phases.includes(consent.phase) || typeof consent.ready !== 'boolean' || consent.ready !== (consent.phase === 'decision-ready')) return state;
    return {status:'available',phase:consent.phase,ready:consent.ready,epoch:Number.isSafeInteger(consent.epoch) && consent.epoch >= 0 ? consent.epoch : null};
  } catch { return state; }
}

// Passive observation only: elapsed time starts when this page first sees a phase.
// A repeated snapshot or callback is not progress. No CMP calls or serving timers.
export function createConsentWaitObserver(now = () => performance.now()) {
  let phase = null, since = null;
  return consent => {
    const pending = consent.status === 'available' && consent.ready === false;
    if (!pending) {
      if (consent.ready === true || consent.status === 'not-started') { phase = null; since = null; }
      return null;
    }
    const time = now();
    if (phase !== consent.phase || since === null) { phase = consent.phase; since = time; }
    const observedSeconds = Math.max(0, Math.floor((time - since) / 1000));
    const prolonged = observedSeconds >= 30 && ['cmp-loading','cmp-error','scope-unknown'].includes(phase);
    return {phase, observedSeconds, prolonged};
  };
}

// NEW334 diagnostics copy only bounded public state, never arbitrary keywords or CMP data.
export function readManagedTestPageState(runtime, model) {
  try {
    if (runtime?.protocol !== 'managed-display-v1' || typeof runtime.inspect !== 'function') return null;
    const state = runtime.inspect();
    const phases = ['failed','idle','signals-pending','cmp-missing','cmp-loading','cmp-error','scope-unknown','user-decision','decision-ready','cmp-api-changed','reload-required','cmp-no-response','startup-verifying','gpt-pending','ready'];
    if (state?.protocol !== runtime.protocol || state.runtimeVersion !== model.runtimeVersion || state.siteId !== model.siteId || !phases.includes(state.phase) || !Number.isSafeInteger(state.pageEpoch) || state.pageEpoch < 0) return null;
    const resources = {};
    for (const key of ['activePages','activeSlots','activeTimers','observedElements','pendingGptCallbacks','pendingConsentCallbacks']) {
      const value = state.resources?.[key];
      if (!Number.isSafeInteger(value) || value < 0 || value > 1000000) return null;
      resources[key] = value;
    }
    return {phase:state.phase,pageEpoch:state.pageEpoch,resources};
  } catch { return null; }
}

// Bundled as a complete browser program, then embedded as data in the Worker.
export function testPageClient() {
  'use strict';
  const model = JSON.parse(document.querySelector('[data-test-model]').textContent);
  const one = selector => document.querySelector(selector);
  const action = name => one('[data-action="' + name + '"]');
  const requests = Object.create(null), replies = Object.create(null), errors = [], rows = new Map();
  const assets = {ads:'not started', gpt:model.inactive?'inactive':'not started', prebid:model.prebidVersion ? 'not started' : 'disabled'};
  const ids = new Set(model.units.map(u => u.id));
  const domIds = new Set(model.units.map(u => u.domId||u.id));
  let started = false, scanning = false, scanToken = 0, readyAt = 0;
  let consoleSnapshot = null;
  let startedViewport = null, scanPosition = '', renderPending = false;
  let managed = null, departed = false, startEpoch = 0, renderTimer = null;
  let manualConsentRequested = false, manualConsentReceipt = null;
  let sdkLease = null;
  if(model.html341&&model.nativeBootstrap){
    const notice=document.createElement('p');notice.className='muted';notice.dataset.previewCapabilities='';
    notice.textContent='This isolated test treats device storage as unavailable and disables user ID synchronization. Denied cookie access is simulated as unavailable. This test does not verify publisher storage or ID synchronization.';
    one('[data-summary]').after(notice);
  }
  const manualConsentChoice = one('[data-manual-consent]');
  // Browsers can restore form state across navigation. Each document starts off.
  manualConsentChoice.checked = false;
  const stickyViews = new Map(), pendingScripts = new Set();
  const observeConsentWait = createConsentWaitObserver();
  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const scrollBehavior = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
  function scheduleRender() {
    if (renderPending) return;
    renderPending = true;
    requestAnimationFrame(() => { renderPending = false; if (!departed) render(); });
  }
  function record(message) {
    message = String(message).slice(0,600);
    const added = errors.length < 30 && !errors.includes(message);
    if (added) errors.push(message);
    setText(one('[data-errors]'), errors.join('\n') || 'No errors recorded.');
    if (added) scheduleRender();
  }
  window.addEventListener('error', e => { if (e.message) record(e.message); });
  window.addEventListener('unhandledrejection', e => record(e.reason?.message || e.reason));
  function sizesFor(unit) {
    const rules = model.maps[unit.sizeMapName];
    if (!Array.isArray(rules)) return unit.sizes;
    const match = rules.slice().sort((a,b) => b.viewport[0] - a.viewport[0] || b.viewport[1] - a.viewport[1])
      .find(row => innerWidth >= row.viewport[0] && innerHeight >= row.viewport[1]);
    return match?.sizes || [];
  }
  function collect() {
    const dom = new Map(), slots = new Map();
    if(sdkLease){const state=sdkLease.snapshot();assets.prebid=state.status==='ready'?'ready':state.status==='unavailable'?'failed':state.status==='idle'?'waiting for wrapper':'loading';if(state.status==='unavailable')record('Original Prebid startup: '+(state.reason||'unavailable'));}
    document.querySelectorAll('[id]').forEach(node => { if (domIds.has(node.id)) dom.set(node.id,[...(dom.get(node.id) || []),node]); });
    if (window.googletag?.apiReady) {
      try { googletag.pubads().getSlots().forEach(slot => { const id = testPageUnitForSlot(slot,model.units,document,model.html341)||slot.getSlotElementId(); slots.set(id,[...(slots.get(id) || []),slot]); }); }
      catch (e) { record(e.message); }
    }
    const consent = readTestPageConsent(window.__AD_READINESS||window.__tesseraReadiness,{started,ads:assets.ads,prebid:model.html341?'wrapper-owned':assets.prebid});
    return {
      testedAt:new Date().toISOString(), siteId:model.siteId, releaseId:model.releaseId, runtimeVersion:model.runtimeVersion,
      prebidVersion:model.prebidVersion, assets:{...assets}, viewport:{width:innerWidth,height:innerHeight}, startedViewport, gptReady:!!window.googletag?.apiReady,
      consent, consentWait:observeConsentWait(consent),
      manualTestConsent:manualTestConsentReport(manualConsentRequested,manualConsentReceipt),
      ...(model.html341&&model.nativeBootstrap?{previewCapabilities:readHtml341PreviewCapabilities(window,sdkLease)}:{}),
      ...(model.managedDisplay ? {managed:readManagedTestPageState(window.adRuntime,model)} : {}),
      consoleSnapshot, cssPreviews:[...stickyViews].filter(([,view]) => view.preview).map(([id]) => id),
      units:model.units.map(unit => {
        const nodes = dom.get(unit.domId||unit.id) || [], found = slots.get(unit.id) || [], path = found[0]?.getAdUnitPath() || null;
        const nativeIds=found.map(slot=>slot.getSlotElementId());
        const node = nodes[0], rect = node?.getBoundingClientRect(), style = node && getComputedStyle(node), sizes = sizesFor(unit);
        return {id:unit.id,...(model.html341?{logicalId:unit.logicalId,domId:unit.domId,nativeIds}:{}), type:unit.type, sticky:unit.sticky, lazy:unit.lazy, domCount:nodes.length, wrapper:!!node?.classList.contains('wrapperAd'),
          slotCount:found.length, path, expectedGamPath:unit.expectedGamPath, pathOk:path === unit.expectedGamPath, active:sizes.length > 0, sizes,
          requests:model.html341?nativeIds.reduce((sum,id)=>sum+(requests[id]||0),0):requests[unit.id]||0, response:model.html341?nativeIds.map(id=>replies[id]).filter(Boolean).at(-1)||null:replies[unit.id]||null, width:Math.round(rect?.width || 0),height:Math.round(rect?.height || 0),
          visible:!!(rect?.width && rect?.height && style.display !== 'none' && style.visibility === 'visible' && Number(style.opacity) > 0),
          ...(unit.sticky ? {layout:style ? {position:style.position,top:style.top,bottom:style.bottom,display:style.display,visibility:style.visibility,opacity:style.opacity,
            transform:style.transform,zIndex:style.zIndex,loaded:node.classList.contains('ad-loaded'),
            rect:{top:Math.round(rect.top),bottom:Math.round(rect.bottom),left:Math.round(rect.left),right:Math.round(rect.right)},
            viewportBottomGap:Math.round(innerHeight - rect.bottom)} : null} : {})};
      }),
      additionalSlots:[...slots].filter(([id]) => !ids.has(id)).map(([id, values]) => ({id,path:values[0].getAdUnitPath(),requests:requests[id] || 0,response:replies[id] || null})), errors:errors.slice(),
    };
  }
  function badge(cell, text, color) {
    if (cell.firstChild?.textContent === text && cell.firstChild.className === 'pill ' + color) return;
    const tag = document.createElement('span'); tag.className = 'pill ' + color; tag.textContent = text; cell.replaceChildren(tag);
  }
  const cards = new Map([...document.querySelectorAll('[data-slot-card]')].map(node => [node.dataset.slotCard,node]));
  const labels = new Map([...document.querySelectorAll('[data-slot-state]')].map(node => [node.dataset.slotState,node]));
  model.units.forEach(unit => {
    const row = document.createElement('tr'); for (let n = 0; n < 6; n++) row.appendChild(document.createElement('td'));
    const jump = document.createElement('button'); jump.className = 'jump'; jump.textContent = unit.id; jump.addEventListener('click',() => { stop(); cards.get(unit.id).scrollIntoView({block:'start',behavior:scrollBehavior()}); });
    row.children[0].append(jump,document.createElement('br'),document.createTextNode(unit.type + (unit.sticky ? ' · Sticky' : unit.lazy.enabled ? ' · lazy' : ' · immediate')));
    row.children[3].className = 'sizes'; one('[data-rows]').appendChild(row); rows.set(unit.id,row);
  });
  function closePreview(view) { view.preview?.remove(); view.preview = null; }
  function previewSize(unit) { return unit.sizes.find(size => Array.isArray(size) && size[0] <= innerWidth && size[1] <= innerHeight); }
  function openConsole(id) {
    for (const view of stickyViews.values()) closePreview(view);
    const state = collect();
    consoleSnapshot = {capturedAt:state.testedAt,viewport:state.viewport,units:state.units.filter(unit => unit.sticky)};
    try { const native=model.html341&&id?state.units.find(unit=>unit.id===id)?.nativeIds[0]:id;if (native) googletag.openConsole(native); else googletag.openConsole(); }
    catch(e) { record('Publisher Console: ' + e.message); }
    render();
  }
  function describeSticky(unit) {
    if (!unit?.layout) return 'Container missing';
    const l = unit.layout;
    return (unit.visible ? 'Visible' : 'Hidden') + ' · ' + (unit.response || 'Waiting for response') + '\n' +
      'position: ' + l.position + '; top: ' + l.top + '; bottom: ' + l.bottom + '; display: ' + l.display +
      '; visibility: ' + l.visibility + '; opacity: ' + l.opacity + '; z-index: ' + l.zIndex +
      '\nBox: ' + unit.width + ' × ' + unit.height + ' px; viewport top: ' + l.rect.top + ' px; bottom gap: ' + l.viewportBottomGap + ' px; ad-loaded: ' + l.loaded;
  }
  for (const unit of model.units.filter(unit => unit.sticky)) {
    const section = document.createElement('div'); section.className = 'sticky-state'; section.dataset.stickyState = unit.id;
    const title = document.createElement('strong'); title.textContent = unit.id;
    const live = document.createElement('pre'); live.dataset.stickyLive = unit.id;
    const before = document.createElement('pre'); before.dataset.stickyBefore = unit.id;
    const controls = document.createElement('div'); controls.className = 'actions';
    const previewButton = document.createElement('button'); previewButton.textContent = 'Show Sticky CSS preview'; previewButton.setAttribute('aria-pressed','false');
    const consoleButton = document.createElement('button'); consoleButton.textContent = 'Inspect ' + unit.id + ' in GAM';
    const note = document.createElement('p'); note.className = 'muted';
    const view = {live,before,previewButton,consoleButton,note,preview:null}; stickyViews.set(unit.id,view);
    previewButton.addEventListener('click',() => {
      if (view.preview) { closePreview(view); render(); return; }
      const current = collect().units.find(row => row.id === unit.id), size = previewSize(current);
      if (!model.assets.stickyCss || !size || current.visible) return;
      // The original archived selectors apply inside a separate shadow tree.
      // GPT and document ID queries only see the untouched real ad container.
      const host = document.createElement('div'); host.dataset.stickyCssPreview = unit.id;
      const root = host.attachShadow({mode:'open'}), css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = 'data:text/css;base64,' + model.assets.stickyCss;
      css.onload = render;
      css.onerror = () => { closePreview(view); record('Saved Sticky CSS could not load.'); render(); };
      const box = document.createElement('div'); box.id = unit.domId||unit.id; box.className = 'ad-loaded';
      box.style.minHeight = size[1] + 'px'; box.style.paddingBottom = '5px';
      const label = document.createElement('div'); label.dataset.previewLabel = '';
      label.style.cssText = 'box-sizing:border-box;display:grid;place-items:center;border:2px dashed #d85e1a;background:#fff3e9;color:#202a3b;text-align:center;font:12px/1.3 system-ui;';
      label.style.width = size[0] + 'px'; label.style.height = size[1] + 'px';
      label.textContent = unit.id + ' · CSS preview · ' + size.join('×') + ' · No ad';
      const close = document.createElement('button'); close.id = 'close_sticky_ad'; close.textContent = '×'; close.setAttribute('aria-label','Close Sticky CSS preview');
      close.addEventListener('click',() => { closePreview(view); render(); previewButton.focus({preventScroll:true}); });
      box.append(label,close); root.append(css,box); document.body.appendChild(host); view.preview = host; render();
    });
    consoleButton.addEventListener('click',() => openConsole(unit.id));
    controls.append(previewButton,consoleButton); section.append(title,live,before,controls,note); one('[data-sticky-inspection]').appendChild(section);
  }
  function render() {
    if (departed) return;
    const s = collect(), dom = s.units.filter(u => u.domCount === 1 && u.wrapper).length;
    const gpt = s.units.filter(u => u.slotCount === 1 && u.pathOk).length, active = s.units.filter(u => u.active);
    for (const [key,value] of Object.entries({dom:dom + ' / ' + s.units.length,gpt:gpt + ' / ' + s.units.length,active:active.length + ' / ' + s.units.length,requests:active.filter(u => u.requests).length + ' / ' + active.length})) setText(one('[data-metric="' + key + '"]'), value);
    for (const [key,value] of Object.entries(assets)) { const tag = one('[data-asset="' + key + '"]'); if(tag) { setText(tag, key + ': ' + value); tag.className = 'pill ' + (value === 'ready' ? 'ok' : value === 'failed' ? 'bad' : value === 'loading' ? 'wait' : ''); } }
    const consent = s.consent, consentTag = one('[data-consent]'), consentDetail = one('[data-consent-detail]');
    const manualConsent = s.manualTestConsent, manualWarning = one('[data-manual-consent-warning]');
    manualWarning.hidden = !manualConsent.requested;
    manualWarning.className = manualConsent.active ? 'manual-consent-warning wait' : 'manual-consent-warning bad';
    manualWarning.textContent = manualConsent.active
      ? 'CMP check skipped for this test. The test page supplies a synthetic scope response so saved scripts can request ads. This is not publisher consent and does not verify consent on the publisher website.'
      : 'The CMP test override could not start. No saved ad scripts were loaded. Check the recorded error and restart.';
    const waitingConsent = consent.status === 'available' && !consent.ready;
    const consentCopy = assets.prebid === 'failed' && !model.html341 ? ['Consent diagnostics unavailable','Prebid could not load, so the saved script has not started. Restart the test to try again.']
      : assets.ads === 'failed' ? ['Consent diagnostics unavailable','The saved script could not load. Restart the test to try again.']
      : consent.status === 'loading' ? ['Checking consent status','Waiting for the saved script to load.']
      : consent.status !== 'available' ? ['Consent diagnostics unavailable','This package does not provide a readable consent status. Script loading and slot registration do not verify consent.']
      : consent.phase === 'decision-ready' ? manualConsent.active
        ? ['Synthetic CMP test status','The saved script received the test-only scope response. Publisher consent has not been verified. Other saved request conditions still apply.']
        : ['CMP decision ready','A CMP decision is available. This can include rejection; GPT and Prebid still apply that decision. This is not a passed consent test.']
      : consent.phase === 'user-decision' ? ['Waiting for user decision','The CMP is waiting for a choice. Ad requests remain paused until a decision is available.']
      : consent.phase === 'reload-required' ? ['Reload required','The CMP API changed after native ad libraries had started. Restart this test in a fresh document; requests remain paused.']
      : consent.phase === 'cmp-api-changed' ? ['CMP API changed','Waiting for the current CMP API to complete its verified startup. Ad requests remain paused.']
      : consent.phase === 'cmp-no-response' ? ['Waiting for CMP response','The CMP API has not responded. Ad requests remain paused while the wrapper continues waiting.']
      : consent.phase === 'startup-verifying' ? ['Verifying CMP startup','The wrapper is checking the transferred and current CMP listeners. Ad requests remain paused until their real decisions agree.']
      : s.consentWait?.prolonged ? ['Consent wait is taking longer','The CMP has not supplied a complete decision for at least 30 seconds in the observed state. This may be a delay, not a failure. Requests remain paused; a later valid decision can resume the saved script. Check the publisher CMP and network on the publisher website.']
      : consent.phase === 'cmp-missing' ? ['Waiting for publisher consent','This isolated page does not load the publisher CMP. Test this package on the publisher website to check consent.']
      : ['Waiting for publisher consent','The CMP has not supplied a complete decision and scope. Ad requests remain paused.'];
    if (model.managedDisplay) {
      const phase = s.managed?.phase;
      const copy = assets.ads === 'failed' || phase === 'failed' ? ['Managed setup failed','Check the recorded errors and restart. No business readiness or consent is inferred.']
        : !s.managed || !managed ? ['Initializing managed display','Waiting for the saved managed API and position registration.']
        : phase === 'signals-pending' ? ['Waiting for business signals','Business signals are not ready. Enter the test JSON and apply readiness explicitly. CMP permission is checked separately.']
        : phase === 'reload-required' ? ['Reload required','The CMP API changed after native ad libraries had started. Restart this test in a fresh document; requests remain paused.']
        : phase === 'cmp-api-changed' ? ['CMP API changed','Waiting for the current CMP API to complete its verified startup. Ad requests remain paused.']
        : phase === 'cmp-no-response' ? ['Waiting for CMP response','The CMP API has not responded. Ad requests remain paused while the wrapper continues waiting.']
        : phase === 'startup-verifying' ? ['Verifying CMP startup','The wrapper is checking the transferred and current CMP listeners. Ad requests remain paused until their real decisions agree.']
        : ['cmp-missing','cmp-loading','cmp-error','scope-unknown','user-decision'].includes(phase) ? ['Waiting for publisher consent','Business signals are ready, but no complete CMP decision is available. This isolated page has no publisher CMP; verify delivery on publisher staging.']
        : phase === 'idle' ? ['Managed page inactive','This test page no longer owns an active managed page. Restart to initialize a fresh document.']
        : phase === 'gpt-pending' ? ['Waiting for GPT','The managed page is waiting for Google GPT.']
        : manualConsent.active ? ['Managed display test ready','Business signals are ready and the synthetic CMP test response is available. Publisher consent, delivery and demand have not been verified.']
        : ['Managed display ready','Business signals and a CMP decision are available. A decision can include rejection; this does not prove consent acceptance, delivery or demand.'];
      consentCopy[0] = copy[0]; consentCopy[1] = copy[1];
      one('[data-managed-state]').textContent = s.managed ? JSON.stringify(s.managed,null,2) : started ? 'Waiting for the matching managed API.' : 'Not started';
    }
    const waitTime = one('[data-consent-time]');
    waitTime.hidden = !s.consentWait;
    setText(waitTime, s.consentWait ? 'Current consent state observed for ' + s.consentWait.observedSeconds + 's on this page.' : '');
    consentTag.hidden = consentDetail.hidden = !started||model.inactive;
    setText(consentTag, consentCopy[0]); consentTag.className = 'pill' + (waitingConsent ? ' wait' : '');
    setText(consentDetail, consentCopy[1]);
    setText(one('[data-viewport]'), innerWidth + ' × ' + innerHeight + ' px');
    const resized = startedViewport && (startedViewport.width !== innerWidth || startedViewport.height !== innerHeight);
    one('[data-resize-notice]').hidden = !resized;
    if (resized) setText(one('[data-resize-notice]'), 'Viewport changed since Start (' + startedViewport.width + ' × ' + startedViewport.height + '). Sizes below use the current width; requests include the previous viewport. Restart test for a fresh check.');
    setText(one('[data-error-count]'), errors.length + (errors.length === 1 ? ' error' : ' errors'));
    one('[data-error-count]').className = 'pill' + (errors.length ? ' bad' : '');
    one('[data-scan-progress]').hidden = !scanning;
    if (scanning) setText(one('[data-scan-progress]'), scanPosition);
    action('console').disabled = !s.gptReady; action('scan').disabled = !s.gptReady || scanning;
    for (const unit of s.units) {
      const cells = rows.get(unit.id).children;
      badge(cells[1],unit.domCount === 1 && unit.wrapper ? 'Present' : unit.domCount > 1 ? 'Duplicate ID' : 'Missing / class',unit.domCount === 1 && unit.wrapper ? 'ok' : 'bad');
      badge(cells[2],unit.slotCount === 1 && unit.pathOk ? 'Registered' : unit.slotCount > 1 ? 'Duplicate slot' : unit.slotCount ? 'Wrong GAM path' : s.gptReady ? 'Waiting' : 'Waiting for GPT',unit.slotCount === 1 && unit.pathOk ? 'ok' : unit.slotCount ? 'bad' : 'wait');
      cells[2].title = 'Expected GAM path: ' + unit.expectedGamPath + '\nObserved GAM path: ' + (unit.path || 'Not registered'); setText(cells[3], unit.active ? unit.sizes.map(size => Array.isArray(size) ? size.join('×') : size).join(', ') : 'Disabled at this width');
      setText(cells[4], String(unit.requests)); setText(cells[5], unit.response || (!unit.active ? 'Not required' : !started ? 'Not started' : !s.gptReady ? 'Waiting for GPT' : unit.lazy.enabled ? 'Waiting for scroll' : 'Waiting for request'));
      labels.get(unit.id).textContent = (unit.active ? 'Active' : 'Disabled at this width') + ' · ' + unit.width + ' × ' + unit.height + ' px';
      const view = stickyViews.get(unit.id);
      if (view) {
        const size = previewSize(unit);
        if (unit.visible || !size) closePreview(view);
        setText(view.live, 'Live state\n' + describeSticky(unit));
        setText(view.before, consoleSnapshot ? 'Before console (' + consoleSnapshot.capturedAt + ')\n' + describeSticky(consoleSnapshot.units.find(row => row.id === unit.id)) : 'Before console: no snapshot yet. Use a console button on this page.');
        view.previewButton.disabled = !model.assets.stickyCss || !size || unit.visible;
        view.previewButton.textContent = view.preview ? 'Hide Sticky CSS preview' : 'Show Sticky CSS preview';
        view.previewButton.setAttribute('aria-pressed',String(!!view.preview)); view.consoleButton.disabled = !s.gptReady;
        view.note.textContent = !model.assets.stickyCss ? 'This older package has no separate sticky.css for preview.' : unit.visible ? 'The real Sticky is visible. CSS preview is off.' : !size ? 'No fixed preview size fits this viewport.' : view.preview ? 'CSS preview is visible. The real slot and its GAM response are unchanged.' : 'CSS preview uses a saved size at this width and the original sticky.css.';
      }
    }
    // Keep test controls clear of the actual fixed ad and its close button.
    // Only the test toolbar moves; saved Sticky placement stays untouched.
    let controlsBottom = 12;
    const reserve = rect => { if (rect && rect.bottom >= innerHeight - 1 && rect.top > 0) controlsBottom = Math.max(controlsBottom,innerHeight - rect.top + 20); };
    for (const unit of s.units) if (unit.sticky && unit.visible && unit.layout?.position === 'fixed') reserve(unit.layout.rect);
    for (const [id,view] of stickyViews) if (view.preview) reserve(view.preview.shadowRoot.getElementById(model.units.find(unit=>unit.id===id)?.domId||id)?.getBoundingClientRect());
    one('.float').style.bottom = controlsBottom + 'px';
    const extras = one('[data-extras]'); extras.textContent = s.additionalSlots.length ? 'Runtime-created / additional GPT slots: ' + s.additionalSlots.map(slot => slot.id + ' · ' + slot.path + ' · requests: ' + slot.requests).join('; ') : '';
    const summary = Object.values(assets).includes('failed') ? 'A required script failed to load or initialize. Check package details and errors, then restart.'
      : !started ? 'Ready. Click Start test to load this saved package.'
      : manualConsent.requested && !manualConsent.active ? 'The CMP test override could not start. Check the recorded error and restart.'
      : !s.gptReady ? 'Loading the saved scripts and Google GPT…'
      : dom !== s.units.length ? 'Container check failed: ' + dom + ' / ' + s.units.length + ' valid DIVs. Check missing or duplicate rows.'
      : s.units.some(u => u.slotCount > 1 || (u.slotCount && !u.pathOk)) ? 'GPT registration mismatch. Check the highlighted slots and GAM paths.'
      : waitingConsent ? 'Ad requests are waiting for a CMP decision. Registered positions do not confirm consent.'
      : gpt === s.units.length ? 'All ' + gpt + ' positions are present and registered. ' + active.length + ' active at this width. Empty ads are OK.'
      : 'Registered ' + gpt + ' / ' + s.units.length + ' positions. ' + (Date.now() - readyAt > 12000 ? 'Check waiting rows and recorded errors.' : 'Waiting for initialization…');
    setText(one('[data-summary]'), summary + (errors.length ? ' ' + errors.length + ' recorded error(s); see package details below.' : ''));
    if (model.managedDisplay && started && !Object.values(assets).includes('failed') && (!manualConsent.requested || manualConsent.active)) setText(one('[data-summary]'), consentCopy[0] + '. ' + (s.managed ? s.managed.resources.activeSlots + ' managed positions registered.' : 'Loading the saved managed API.'));
    if(model.inactive&&!Object.values(assets).includes('failed'))setText(one('[data-summary]'),started?'This saved package has no active positions. GPT and Prebid were not started.':'This saved package has no active positions. Start test checks the inactive saved script.');
  }
  if(!model.inactive){window.googletag = window.googletag || {cmd:[]};
  googletag.cmd.push(() => {
    if (departed) return;
    assets.gpt = 'ready'; readyAt = Date.now();
    googletag.pubads().addEventListener('slotRequested',event => { const id = event.slot.getSlotElementId(); requests[id] = (requests[id] || 0) + 1; replies[id] = 'Waiting for response'; scheduleRender(); });
    googletag.pubads().addEventListener('slotRenderEnded',event => { replies[event.slot.getSlotElementId()] = event.isEmpty ? 'Empty — OK for this test' : 'Ad ' + (Array.isArray(event.size) ? event.size.join('×') : 'rendered'); scheduleRender(); });
    render();
  });}
  function script(src, name, cors = false) {
    if (departed) return Promise.reject(new Error('The test page is no longer active.'));
    assets[name] = 'loading'; render();
    return new Promise((resolve,reject) => {
      const tag = document.createElement('script'); tag.async = true; if(cors) tag.crossOrigin = 'anonymous'; tag.src = src;
      let settled = false, poll;
      const finish = (error, cancelled = false) => {
        if (settled) return; settled = true; clearTimeout(timer); clearInterval(poll); pendingScripts.delete(cancel);
        if (error) { assets[name] = 'failed'; tag.remove(); if (!cancelled) record(error.message); reject(error); }
        else { assets[name] = 'ready'; resolve(); }
        if (!cancelled) render();
      };
      const cancel = () => finish(new Error('The test page is no longer active.'),true);
      const timer = setTimeout(() => finish(new Error(name + ' did not load or initialize within 20 seconds. Check network / ad blocker, then restart.')),20000);
      tag.onload = () => {
        if (settled) return;
        if (name !== 'gpt' || window.googletag?.apiReady) finish();
        else poll = setInterval(() => { if(window.googletag?.apiReady) finish(); },100);
      };
      tag.onerror = () => finish(new Error(name + ' could not load. Check network / ad blocker, then restart.'));
      pendingScripts.add(cancel);
      document.head.appendChild(tag);
    });
  }
  action('start').addEventListener('click',async () => {
    if(started || departed) return; started = true; startedViewport = {width:innerWidth,height:innerHeight}; action('start').disabled = true; action('start').textContent = 'Test started';
    manualConsentRequested = manualConsentChoice.checked === true;
    manualConsentChoice.disabled = true;
    const token = ++startEpoch;
    try {
      if (manualConsentRequested) manualConsentReceipt = installManualTestConsent(window,true);
      if(model.html341&&model.nativeBootstrap)sdkLease=installHtml341TestContext(window,model);
      if(!model.html341&&!model.cmpLifecycleStartup&&model.assets.prebid) await script('data:application/javascript;base64,' + model.assets.prebid,'prebid');
      if (departed || token !== startEpoch) return;
      await script('data:application/javascript;base64,' + model.assets.ads,'ads');
      if (departed || token !== startEpoch) return;
      if(!model.html341&&model.cmpLifecycleStartup&&model.assets.prebid) await script('data:application/javascript;base64,' + model.assets.prebid,'prebid');
      if (departed || token !== startEpoch) return;
      if (model.managedDisplay) {
        const api = window.adRuntime, state = readManagedTestPageState(api,model);
        if (!state || ['beginPage','registerSlot','setSignals','disposeSlot','disposePage'].some(key => typeof api[key] !== 'function')) throw Error('The saved script did not expose the matching managed display API.');
        const page = api.beginPage({key:'test-page',keywords:{},signalsReady:false});
        const lease = {api,page,slots:[],pageEpoch:null}; managed = lease;
        try {
          for (const unit of model.units) {
            if (departed || managed !== lease || token !== startEpoch) throw Error('The test page was replaced during initialization.');
            const slot = api.registerSlot(page,{id:unit.id,element:document.getElementById(unit.id)});
            if (!slot) throw Error('A managed position could not be registered.');
            lease.slots.push(slot);
          }
          lease.pageEpoch = readManagedTestPageState(api,model)?.pageEpoch;
          if (!Number.isSafeInteger(lease.pageEpoch)) throw Error('Managed page diagnostics are unavailable.');
        } catch (error) { lease.slots.forEach(slot => api.disposeSlot(slot)); api.disposePage(page); managed = null; throw error; }
        one('[data-managed-keywords]').disabled = one('[data-managed-ready]').disabled = action('signals').disabled = false;
        one('[data-managed-feedback]').textContent = 'Managed positions initialized. Business signals remain not ready; CMP permission is separate.';
      }
      if (departed || token !== startEpoch) return;
      if(!model.inactive)await script('https://securepubads.g.doubleclick.net/tag/js/gpt.js','gpt',true);
    } catch (e) { if (departed || token !== startEpoch) return; if(model.managedDisplay || model.html341 || (manualConsentRequested && !manualConsentReceipt))assets.ads='failed'; record(e.message); }
    render();
  });
  if (model.managedDisplay) {
    action('signals').addEventListener('click',() => {
      const feedback = one('[data-managed-feedback]');
      try {
        const lease = managed, state = lease && readManagedTestPageState(lease.api,model);
        if (departed || !lease || lease.api !== window.adRuntime || !state || state.pageEpoch !== lease.pageEpoch || state.phase === 'idle') throw Error('This test no longer owns the managed page. Restart before applying signals.');
        const source = one('[data-managed-keywords]').value;
        if (source.length > 16000) throw Error('Use at most 16,000 characters of test JSON.');
        let keywords; try { keywords=JSON.parse(source); } catch { throw Error('Enter valid JSON, for example {"category":"home","ad_mode":"promo"}.'); }
        if (!keywords || typeof keywords !== 'object' || Array.isArray(keywords)) throw Error('Test keywords must be a JSON object.');
        const ready = one('[data-managed-ready]').checked;
        if (!lease.api.setSignals(lease.page,{keywords,signalsReady:ready})) throw Error('The managed page is stale. Restart before applying signals.');
        feedback.textContent = ready ? 'Test signals applied and declared ready. CMP permission remains independent; applying does not force a refresh.' : 'Test signals applied; business readiness is off. New requests wait. Existing responses are not erased.';
        feedback.setAttribute('role','status');
      } catch (error) { feedback.textContent = error.message; feedback.setAttribute('role','alert'); }
      render();
    });
  }
  window.addEventListener('pagehide',event => {
    if(event.persisted)return;
    departed=true;startEpoch++;scanning=false;scanToken++;
    if(renderTimer!==null)clearInterval(renderTimer);
    for(const cancel of pendingScripts)cancel();
    for(const view of stickyViews.values())closePreview(view);
    const lease=managed;managed=null;
    if(lease){lease.slots.forEach(slot=>lease.api.disposeSlot(slot));lease.api.disposePage(lease.page);}
    if(model.managedDisplay)one('[data-managed-keywords]').disabled=one('[data-managed-ready]').disabled=action('signals').disabled=true;
  });
  action('console').addEventListener('click',() => openConsole());
  function stop() { scanning = false; scanToken++; action('stop').hidden = true; render(); }
  action('scan').addEventListener('click',async () => {
    scanning = true; const token = ++scanToken; action('stop').hidden = false;
    const targets = model.units.filter(unit => !unit.sticky && sizesFor(unit).length);
    for(const [index,unit] of targets.entries()) {
      if(!scanning || token !== scanToken) break;
      scanPosition = (index + 1) + ' / ' + targets.length + ' · ' + unit.id; render();
      const node = document.getElementById(unit.domId||unit.id), rect = node?.getBoundingClientRect();
      if(rect) scrollTo({top:Math.max(0,scrollY + rect.top - 40),behavior:'instant'});
      await new Promise(resolve => setTimeout(resolve,1300));
    }
    if(token === scanToken) { stop(); scrollTo({top:0,behavior:scrollBehavior()}); }
  });
  action('stop').addEventListener('click',stop);
  action('top').addEventListener('click',() => { stop(); scrollTo({top:0,behavior:scrollBehavior()}); });
  action('restart').addEventListener('click',() => location.reload());
  action('copy').addEventListener('click',async () => {
    const report = JSON.stringify(collect(),null,2);
    try { await navigator.clipboard.writeText(report); action('copy').textContent = 'Report copied'; }
    catch { const field = one('[data-report]'); field.hidden = false; field.value = report; field.focus(); field.select(); action('copy').textContent = 'Copy selected report (Ctrl/Cmd+C)'; }
  });
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'data:text/css;base64,' + model.assets.css;
  css.onerror = () => record('Saved placeholder CSS could not load.'); document.head.appendChild(css);
  window.addEventListener('resize',() => { for(const view of stickyViews.values()) closePreview(view); stop(); }); render(); renderTimer=setInterval(render,1000);
}
