/** Isolated diagnostic driver. The selected AdRuntime component is compiled from saved, verified bytes. */
import React,{Activity,StrictMode,startTransition,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {createRoot,hydrateRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {renderToString} from 'react-dom/server.browser';
// Resolved by the preview build to the exact selected, verified adapter bundle.
import {AdRuntimeProvider,AdSlot} from '@saved-react-adapter';
import {installManualTestConsent,manualTestConsentReport} from '../../worker/site-runtime/test-page-consent.mjs';
import type {ManualTestConsentReceipt} from '../../worker/site-runtime/test-page-consent.mjs';

type Keywords=Record<string,string|readonly string[]>;
type Unit={id:string;type:string;sizes:unknown[];sizeMapName:string;sticky?:boolean};
type PreviewModel={siteId:string;releaseId:string;runtimeVersion:string;deliveryMode:'simulation'|'gam';prebidVersion:string|null;prebidAsset?:{version:string;sha256:string|null;byteSize:number};previewPolicy?:{keywordGate:{enabled:boolean;key:string;values:string[];pauseRefresh:boolean}};units:Unit[];maps:Record<string,{viewport:number[];sizes:unknown[]}[]>;assets:{ads:string;css:string;prebid:string|null};reactPreview:{profile:string;reactVersion:string;sourceSetSha256:string;sources:Record<string,{name:string;sha256:string}>}};
type RuntimeState={phase?:string;resources?:Record<string,number>;totals?:Record<string,number>;pageEpoch?:number;events?:unknown[];[key:string]:unknown};
type Runtime={protocol:string;inspect():RuntimeState};
type Targets=Record<string,string[]>;
type SimSlot={id:string;instance:number;path:string;dead:boolean;element:HTMLElement|null;sizes:unknown[];mapping:{viewport:number[];sizes:unknown[]}[];targeting:Targets;response:Record<string,number>|null;getSlotElementId():string;getAdUnitPath():string;getSizes():unknown[];getTargeting(key:string):string[];getTargetingKeys():string[];setTargeting(key:string,value:unknown):SimSlot;clearTargeting(key?:string):SimSlot;setConfig(value:Record<string,unknown>):SimSlot;getConfig(...keys:string[]):Record<string,unknown>;addService():SimSlot;defineSizeMapping(value:SimSlot['mapping']):SimSlot;getResponseInformation():Record<string,number>|null};
type RequestRow={sequence:number;atMs:number;correlator:number;slots:{id:string;instance:number;targeting:Targets;sizesAtCall:unknown[]}[];response:string;requestedAtMs?:number;requestedSlots:number;canceledSlots:number};
type PreviewWindow=Window&typeof globalThis&{adRuntime?:Runtime;googletag?:Record<string,unknown>;pbjs?:Record<string,unknown>;__tcfapi?:unknown;__REACT_PACKAGE_PREVIEW_REPORT?:()=>unknown};
const win=window as PreviewWindow;
const model=JSON.parse(document.querySelector('[data-react-test-model]')!.textContent!) as PreviewModel;
const simulation=model.deliveryMode==='simulation';
let manualConsentRequested=false,manualConsentReceipt:ManualTestConsentReceipt|null=null,manualStartAttempted=false,manualRestartRequired=false;
const manualConsentWarning='CMP CHECK OFF — TEST ONLY';
const hydrationPath=new URL(location.href).searchParams.get('hydrate')==='1';
const cap=<T,>(values:T[],item:T,max=100)=>{values.push(item);if(values.length>max)values.splice(0,values.length-max);};
const requests:RequestRow[]=[],events:{atMs:number;type:string;detail:string}[]=[],integrationErrors:string[]=[];
type ProviderStatus={phase?:string;waitingFor?:string;waitingMs?:number;stalled?:boolean};
type StatusObservation={atMs:number;phase:string;waitingFor:string|null;waitingMs:number|null;stalled:boolean};
let statusCallbackCount=0;
const statusObservations:StatusObservation[]=[];
const requestStats={calls:0,slots:0,requestEvents:0,canceledRequestSlots:0,firstMarkers:0};
let responseMode:'filled'|'empty'='filled',responseDelay=80,gptRequestDelay=0;
type SimBid=Record<string,unknown>&{adUnitCode:string;auctionId:string;adId:string;cpm:number;bidderCode:string;responseTimestamp:number;width:number;height:number};
type AuctionRow={auctionId:string;codes:string[];startedAtMs:number;delayMs:number;mode:string;completed:boolean;completedAtMs?:number;bidAdIds?:string[]};
const auctions:AuctionRow[]=[];
let auctionDelay=80,auctionMode:'no-bid'|'fresh-bid'|'timeout'='fresh-bid';
const archivedPrebidUrl='https://saved-package.invalid/prebid.js';
const now=()=>Math.round(performance.now());
function event(type:string,detail:string){cap(events,{atMs:now(),type,detail:detail.slice(0,300)});}
function error(value:unknown){const message=(value instanceof Error?value.message:String(value)).slice(0,600);if(!integrationErrors.includes(message))cap(integrationErrors,message,30);event('error',message);}
window.addEventListener('error',e=>error(e.message));
window.addEventListener('unhandledrejection',e=>error(e.reason));
document.addEventListener('visibilitychange',()=>event('document-visibility',document.visibilityState));
window.addEventListener('pageshow',e=>event('pageshow',e.persisted?'Browser reported persisted restoration':'New document / ordinary pageshow'));
window.addEventListener('pagehide',e=>event('pagehide',e.persisted?'Browser reported persisted departure':'Ordinary departure'));
window.addEventListener('securitypolicyviolation',e=>{let origin='blocked resource';try{origin=new URL(e.blockedURI).origin;}catch{}event('network-blocked',e.violatedDirective+' · '+origin);});

function normalized(value:unknown):string[]{return(Array.isArray(value)?value:[value]).map(String);}
function changeTarget(target:Targets,key:string,value:unknown){if(value===null||value===undefined)delete target[key];else target[key]=normalized(value);}
function applyConfig(target:Targets,value:unknown){if(value===null){Object.keys(target).forEach(key=>delete target[key]);return;}if(value&&typeof value==='object')for(const[key,item]of Object.entries(value))changeTarget(target,key,item);}
function installSyntheticGpt(){
 const pageTargets:Targets={},slots:SimSlot[]=[],listeners=new Map<string,Set<(e:Record<string,unknown>)=>void>>(),config:Record<string,unknown>={disableInitialLoad:false};
 type PendingRequest={row:RequestRow;timer:ReturnType<typeof setTimeout>|null;active:boolean};
 const pendingBySlot=new Map<SimSlot,Set<PendingRequest>>();
 function finishPending(slot:SimSlot,pending:PendingRequest,cancel:boolean){if(!pending.active)return false;pending.active=false;if(cancel&&pending.timer!==null)clearTimeout(pending.timer);pending.timer=null;const owned=pendingBySlot.get(slot);owned?.delete(pending);if(!owned?.size)pendingBySlot.delete(slot);return true;}
 let serial=0,correlator=1000;
 const emit=(name:string,value:Record<string,unknown>)=>{for(const listener of listeners.get(name)||[])listener(value);};
 const service={
  getSlots:()=>slots.slice(),
  addEventListener(name:string,listener:(e:Record<string,unknown>)=>void){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name)!.add(listener);return service;},
  removeEventListener(name:string,listener:(e:Record<string,unknown>)=>void){listeners.get(name)?.delete(listener);return service;},
  setTargeting(key:string,value:unknown){changeTarget(pageTargets,key,value);return service;},clearTargeting(key?:string){if(key)delete pageTargets[key];else Object.keys(pageTargets).forEach(name=>delete pageTargets[name]);return service;},
  getTargeting:(key:string)=>(pageTargets[key]||[]).slice(),getTargetingKeys:()=>Object.keys(pageTargets),
  enableSingleRequest(){config.singleRequest=true;return true;},disableInitialLoad(){config.disableInitialLoad=true;},
  collapseEmptyDivs(value:boolean){config.collapseEmptyDivs=value;return service;},setCentering(value:boolean){config.centering=value;return service;},setPrivacySettings(value:Record<string,unknown>){config.privacySettings=value;return service;},setPublisherProvidedId(){event('synthetic-ppid','Publisher ID method was called; its value is not recorded.');return service;},
  refresh(selected:SimSlot[]=slots.slice(),options:{changeCorrelator?:boolean}={}){
   if(options.changeCorrelator!==false)correlator++;
   const active=selected.filter(slot=>!slot.dead),empty=responseMode==='empty',delay=responseDelay,requestDelay=gptRequestDelay;
   const slotsAtCall=active.map(slot=>{
    const mapping=slot.mapping.slice().sort((a,b)=>b.viewport[0]-a.viewport[0]||b.viewport[1]-a.viewport[1]).find(value=>innerWidth>=value.viewport[0]&&innerHeight>=value.viewport[1]);
    return {id:slot.id,instance:slot.instance,targeting:structuredClone({...pageTargets,...slot.targeting}),sizesAtCall:structuredClone(mapping?.sizes||slot.sizes)};
   });
   const row:RequestRow={sequence:requests.length?requests[requests.length-1].sequence+1:1,atMs:now(),correlator,slots:slotsAtCall,response:'Waiting for synthetic SDK request',requestedSlots:0,canceledSlots:0};
   requestStats.calls++;requestStats.slots+=active.length;requestStats.firstMarkers+=row.slots.filter(slot=>slot.targeting.aq_page_request?.includes('first')).length;
   cap(requests,row);event('simulated-request',active.map(slot=>slot.id+'#'+slot.instance).join(', '));
   for(const [index,slot] of active.entries()){
    const size=slotsAtCall[index].sizesAtCall.find(value=>Array.isArray(value)&&value.length===2) as number[]|undefined;
    const pending:PendingRequest={row,timer:null,active:true};if(!pendingBySlot.has(slot))pendingBySlot.set(slot,new Set());pendingBySlot.get(slot)!.add(pending);
    pending.timer=setTimeout(()=>{
     if(!finishPending(slot,pending,false))return;
     row.requestedAtMs??=now();row.requestedSlots++;requestStats.requestEvents++;
     event('simulated-request-event',slot.id+'#'+slot.instance);emit('slotRequested',{slot});
     row.response='Waiting for synthetic response';
     setTimeout(()=>{
     const connected=!slot.dead&&slot.element?.isConnected&&document.getElementById(slot.id)===slot.element;
     slot.response=empty?null:{advertiserId:900001,campaignId:900002,lineItemId:900003,creativeId:900004};
     if(connected&&!empty&&size){
      const creative=document.createElement('div');creative.dataset.simulatedCreative='';creative.setAttribute('role','img');creative.setAttribute('aria-label','Simulated creative for '+slot.id);creative.style.cssText=`box-sizing:border-box;width:${size[0]}px;max-width:100%;height:${size[1]}px;display:grid;place-content:center;border:2px solid #08795f;background:#e3f5ef;color:#16493f;text-align:center;font:15px/1.4 system-ui;`;
      creative.textContent='SIMULATED CREATIVE · '+slot.id+' · '+size.join(' × ');slot.element!.replaceChildren(creative);
     }
     row.response=slot.dead?'Late response to disposed instance':empty?'Synthetic empty response':'Synthetic creative rendered';
     event(slot.dead?'stale-render':'simulated-render',slot.id+'#'+slot.instance+' · '+row.response);
     // Real render callbacks are asynchronous and keep the original slot identity,
     // including when the old instance was disposed during the pending response.
     emit('slotRenderEnded',{slot,isEmpty:empty,size:size||null,advertiserId:900001,campaignId:900002,lineItemId:900003,creativeId:900004});
     if(connected&&!empty)setTimeout(()=>{
      const rect=slot.element?.getBoundingClientRect();if(slot.dead||!rect||document.visibilityState!=='visible')return;
      const area=Math.max(0,Math.min(rect.right,innerWidth)-Math.max(rect.left,0))*Math.max(0,Math.min(rect.bottom,innerHeight)-Math.max(rect.top,0));
      if(rect.width*rect.height>0&&area/(rect.width*rect.height)>=.5){event('simulated-viewable',slot.id+'#'+slot.instance);emit('impressionViewable',{slot});}
     },1000);
     },delay);
    },requestDelay);
   }
  },
 };
 const gt={
  apiReady:true,pubadsReady:false,cmd:{push:(callback:()=>void)=>callback()},pubads:()=>service,
  enums:{OutOfPageFormat:{INTERSTITIAL:1,TOP_ANCHOR:2,BOTTOM_ANCHOR:3}},defineOutOfPageSlot(){event('native-format-required','Synthetic GPT does not qualify out-of-page formats; the SDK returned no out-of-page slot.');return null;},
  getConfig(...keys:string[]){const result={...config,targeting:structuredClone(pageTargets)};return keys.length?Object.fromEntries(keys.map(key=>[key,result[key as keyof typeof result]])):result;},
  setConfig(value:Record<string,unknown>){if(Object.hasOwn(value,'targeting'))applyConfig(pageTargets,value.targeting);for(const[key,item]of Object.entries(value))if(key!=='targeting')config[key]=structuredClone(item);},
  enableServices(){gt.pubadsReady=true;},display(id:string){event('simulated-display',id);},openConsole(){event('console-unavailable','Simulation has no Google Publisher Console.');},
  sizeMapping(){const rows:SimSlot['mapping']=[];const builder={addSize(viewport:number[],sizes:unknown[]){rows.push({viewport,sizes});return builder;},build:()=>rows};return builder;},
  defineSlot(path:string,sizes:unknown[],id:string){
   const slot:SimSlot={id,path,instance:++serial,dead:false,element:document.getElementById(id),sizes,mapping:[],targeting:{},response:null,
    getSlotElementId:()=>id,getAdUnitPath:()=>path,getSizes:()=>sizes,
    getTargeting:key=>(slot.targeting[key]||[]).slice(),getTargetingKeys:()=>Object.keys(slot.targeting),
    setTargeting(key,value){changeTarget(slot.targeting,key,value);return slot;},clearTargeting(key){if(key)delete slot.targeting[key];else Object.keys(slot.targeting).forEach(name=>delete slot.targeting[name]);return slot;},
    setConfig(value){if(Object.hasOwn(value,'targeting'))applyConfig(slot.targeting,value.targeting);return slot;},getConfig:()=>({targeting:structuredClone(slot.targeting)}),
    addService:()=>slot,defineSizeMapping(value){slot.mapping=value;return slot;},getResponseInformation:()=>slot.response};
   slots.push(slot);return slot;
  },
  destroySlots(selected:SimSlot[]=slots.slice()){for(const slot of selected){slot.dead=true;for(const pending of Array.from(pendingBySlot.get(slot)||[]))if(finishPending(slot,pending,true)){pending.row.canceledSlots++;pending.row.response='Canceled before synthetic SDK request';requestStats.canceledRequestSlots++;event('simulated-queued-request-canceled',slot.id+'#'+slot.instance);}slot.element?.querySelector('[data-simulated-creative]')?.remove();const at=slots.indexOf(slot);if(at>=0)slots.splice(at,1);event('simulated-destroy',slot.id+'#'+slot.instance);}return true;},
 };
 win.googletag=gt;return{snapshot:()=>({config:gt.getConfig(),requestDelayMs:gptRequestDelay,pendingRequestEvents:Math.max(0,requestStats.slots-requestStats.requestEvents-requestStats.canceledRequestSlots),slots:slots.map(slot=>({id:slot.id,instance:slot.instance,targeting:{...pageTargets,...slot.targeting}}))})};
}

/** Synthetic SDK surface exercises saved wrapper lifecycle only. It is not a
 * bidder adapter, native Prebid/cache implementation or demand-quality proof. */
function installSyntheticPrebid(version:string){
 const listeners=new Map<string,Set<(data:unknown)=>void>>(),configuration:Record<string,unknown>={},responses:Record<string,{bids:SimBid[]}>=Object.create(null),targeting:Record<string,Record<string,string>>=Object.create(null),units=new Map<string,Record<string,unknown>>(),history:{eventType:string;args:unknown}[]=[];
 let serial=0;
 function emit(type:string,value:unknown){cap(history,{eventType:type,args:value});for(const callback of listeners.get(type)||[])callback(value);}
 function merge(target:Record<string,unknown>,source:Record<string,unknown>){for(const[key,value]of Object.entries(source)){if(value&&typeof value==='object'&&!Array.isArray(value)&&typeof target[key]==='object'&&target[key]!==null&&!Array.isArray(target[key]))merge(target[key] as Record<string,unknown>,value as Record<string,unknown>);else target[key]=value;}}
 const sdk={version,installedModules:['synthetic-sdk-no-network'],que:{push:(callback:()=>void)=>callback()},bidderSettings:{},aliasRegistry:{},
  onEvent(type:string,callback:(data:unknown)=>void){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type)!.add(callback);},offEvent(type:string,callback:(data:unknown)=>void){listeners.get(type)?.delete(callback);},
  setConfig(value:Record<string,unknown>){merge(configuration,value);},getConfig(key?:string){return key?key.split('.').reduce<unknown>((value,part)=>value&&typeof value==='object'?(value as Record<string,unknown>)[part]:undefined,configuration):configuration;},
  setBidderConfig(){},aliasBidder(){},addAdUnits(values:Record<string,unknown>|Record<string,unknown>[]){for(const unit of Array.isArray(values)?values:[values])units.set(String(unit.code),unit);},removeAdUnit(code:string){units.delete(code);delete responses[code];delete targeting[code];},
  getBidResponses:()=>responses,getNoBids:()=>[],getEvents:()=>history.slice(),getHighestCpmBids:(code?:string)=>Object.entries(responses).filter(([key])=>!code||key===code).flatMap(([,row])=>row.bids).sort((a,b)=>b.cpm-a.cpm),getAdserverTargetingForAdUnitCode:(code:string)=>({...targeting[code]}),getAdserverTargeting:()=>structuredClone(targeting),getAllWinningBids:()=>[],getUserIdsAsEids:()=>[],getUserIdsAsync:()=>Promise.resolve({}),convertCurrency:(cpm:number)=>cpm,
  requestBids(options:{auctionId?:string;timeout?:number;adUnits?:Record<string,unknown>[];adUnitCodes?:string[];bidsBackHandler?:(bids:Record<string,{bids:SimBid[]}>,timedOut:boolean,id:string)=>void}){
   const selected=options.adUnits||options.adUnitCodes?.map(code=>units.get(code)||{code})||Array.from(units.values()),id=options.auctionId||'sim-auction-'+(++serial),mode=auctionMode,delay=mode==='timeout'?Math.max(20,Number(options.timeout)||1000):auctionDelay;
   const row:AuctionRow={auctionId:id,codes:selected.map(unit=>String(unit.code)),startedAtMs:now(),delayMs:delay,mode,completed:false};cap(auctions,row);event('simulated-auction-start',id);emit('auctionInit',{auctionId:id,timestamp:Date.now(),timeout:options.timeout||1000,adUnitCodes:row.codes,adUnits:selected});
   for(const unit of selected){const bids=Array.isArray(unit.bids)?unit.bids as Record<string,unknown>[]:[];emit('bidRequested',{auctionId:id,bidderCode:String(bids[0]?.bidder||'preview'),bids:[{...unit,auctionId:id,adUnitCode:unit.code,bidder:String(bids[0]?.bidder||'preview')}],gdprConsent:{gdprApplies:false}});}
   return new Promise<void>(resolve=>setTimeout(()=>{
    const bidsBack:Record<string,{bids:SimBid[]}>=Object.create(null);
    for(const unit of selected){const code=String(unit.code),media=unit.mediaTypes as {banner?:{sizes?:unknown[]}}|undefined,size=(media?.banner?.sizes||unit.sizes as unknown[]||[[300,250]]).find(value=>Array.isArray(value)&&value.length===2) as number[]|undefined,bidders=Array.isArray(unit.bids)?unit.bids as Record<string,unknown>[]:[],bidder=String(bidders[0]?.bidder||'preview');
     const bid:SimBid={adUnitCode:code,auctionId:id,adId:'sim-bid-'+(++serial),requestId:'sim-request-'+serial,bidderCode:bidder,bidder,cpm:1.23,originalCpm:1.23,currency:'EUR',originalCurrency:'EUR',ttl:60,responseTimestamp:Date.now(),requestTimestamp:Date.now()-delay,mediaType:'banner',width:size?.[0]||300,height:size?.[1]||250,status:'good',source:'client',ad:'<div>SIMULATED PREBID CREATIVE</div>'};
     bidsBack[code]={bids:mode==='fresh-bid'?[bid]:[]};responses[code]=bidsBack[code];targeting[code]=mode==='fresh-bid'?{hb_bidder:bidder,hb_pb:'1.23',hb_adid:bid.adId,hb_size:bid.width+'x'+bid.height,hb_format:'banner',hb_source:'client'}:{};if(mode==='fresh-bid')emit('bidResponse',bid);
    }
    row.completed=true;row.completedAtMs=now();row.bidAdIds=Object.values(bidsBack).flatMap(row=>row.bids.map(bid=>bid.adId));if(mode==='timeout')emit('bidTimeout',[]);emit('auctionEnd',{auctionId:id,timestamp:Date.now(),adUnitCodes:row.codes,bidsReceived:Object.values(bidsBack).flatMap(row=>row.bids)});event('simulated-auction-end',id+' · '+mode);options.bidsBackHandler?.(bidsBack,mode==='timeout',id);resolve();
   },delay));
  },
 };
 win.pbjs=sdk;event('synthetic-prebid','Synthetic API reports saved version '+version+'; native SDK and adapter transport are not executing.');
}
function markArchivedPrebidMapping(){const marker=document.createElement('script');marker.type='application/x-ad-preview-archive';marker.src=archivedPrebidUrl;marker.dataset.archivedSdkMapping=simulation?'synthetic-sdk':'saved-byte-execution';if(model.prebidAsset?.sha256)marker.dataset.sha256=model.prebidAsset.sha256;document.head.appendChild(marker);}

type CmpMode='pending'|'not-applicable'|'eu-allow'|'eu-reject'|'missing'|'error';
function syntheticConsent(initial:CmpMode){
 let mode=initial,serial=0;const listeners=new Map<number,(value:unknown,success:boolean)=>void>();
 const decision=()=>({gdprApplies:mode!=='not-applicable',cmpStatus:mode==='pending'?'loading':'loaded',eventStatus:mode==='pending'?'cmpuishown':'tcloaded',
  // A synthetic gate fixture, not publisher consent and never sent to a network.
  tcString:mode==='pending'?'':'SIMULATION-NOT-FOR-NETWORK',purpose:{consents:{1:mode==='eu-allow'}},vendor:{consents:{}}});
 const install=()=>{if(mode==='missing'){delete win.__tcfapi;return;}win.__tcfapi=(command:string,_version:number,callback:(data:unknown,success:boolean)=>void,parameter?:number)=>{
  if(command==='addEventListener'){const id=++serial;listeners.set(id,callback);queueMicrotask(()=>mode==='error'?callback(null,false):callback({...decision(),listenerId:id},true));}
  else if(command==='removeEventListener'){callback(listeners.delete(parameter||0),true);}
  else if(command==='ping')callback({cmpLoaded:mode!=='pending',cmpStatus:mode==='pending'?'loading':'loaded',apiVersion:'2.2'},true);
 };};
 install();return(next:CmpMode)=>{mode=next;install();for(const[id,callback]of listeners)mode==='error'||mode==='missing'?callback(null,false):callback({...decision(),listenerId:id},true);event('simulated-cmp',mode);};
}

function loadScript(source:string,label:string){return new Promise<void>((resolve,reject)=>{const tag=document.createElement('script');tag.src=source;tag.onload=()=>resolve();tag.onerror=()=>reject(Error(label+' could not load.'));document.head.appendChild(tag);});}
function runtimeMatches(value:RuntimeState|undefined):value is RuntimeState&{protocol:'managed-display-v1';runtimeVersion:string;siteId:string}{return!!value&&value.protocol==='managed-display-v1'&&value.runtimeVersion===model.runtimeVersion&&value.siteId===model.siteId;}
function readRuntime(){
 try{
  const value=win.adRuntime?.inspect();
  if(!runtimeMatches(value))return null;
  const blocked=Array.isArray(value.widthBlockedPositions)?new Set(value.widthBlockedPositions):null;
  const widthBlockedPositions=blocked?model.units.filter(unit=>blocked.has(unit.id)).map(unit=>unit.id):undefined;
  return {protocol:value.protocol,runtimeVersion:value.runtimeVersion,siteId:value.siteId,phase:value.phase,pageEpoch:value.pageEpoch,resources:value.resources,totals:value.totals,waitingMs:value.waitingMs,stalled:value.stalled,widthBlockedPositions};
 }catch{return null;}
}
function formatSizes(sizes:unknown){
 if(!Array.isArray(sizes))return typeof sizes==='string'?sizes:'—';
 if(sizes.length===2&&sizes.every(size=>typeof size==='number'))return sizes.join(' × ');
 return sizes.map(size=>Array.isArray(size)?size.join(' × '):String(size)).join(', ')||'Disabled';
}
function readPositions(widthBlockedPositions?:string[]){
 const identified=Array.from(document.querySelectorAll<HTMLElement>('[id]'));let gptIds:string[]=[];
 try{const getter=win.googletag?.pubads;if(typeof getter==='function'){const service=getter() as {getSlots?:()=>{getSlotElementId?:()=>string}[]};gptIds=(service.getSlots?.()||[]).map(slot=>slot.getSlotElementId?.()||'');}}catch{}
 return model.units.map(unit=>{const nodes=identified.filter(node=>node.id===unit.id),node=nodes[0],rect=node?.getBoundingClientRect(),style=node?getComputedStyle(node):null,mapping=model.maps[unit.sizeMapName]?.slice().sort((a,b)=>b.viewport[0]-a.viewport[0]||b.viewport[1]-a.viewport[1]).find(row=>innerWidth>=row.viewport[0]&&innerHeight>=row.viewport[1]);return{id:unit.id,domCount:nodes.length,gptCount:gptIds.filter(id=>id===unit.id).length,renderedWidth:rect?Math.floor(rect.width):null,containerWidthBlocked:widthBlockedPositions?.includes(unit.id),renderedHeight:rect?Math.round(rect.height):null,minHeight:style?.minHeight||null,sizesAtViewport:mapping?.sizes||unit.sizes};});
}
function report(){const runtime=readRuntime();return{schemaVersion:1,scope:simulation?'SIMULATION: synthetic GPT/TCF/Prebid APIs and creatives; no native GAM/Prebid wire or publisher consent proof':'Manual saved GAM preview; publisher CMP and real campaign delivery require staging acceptance',siteId:model.siteId,releaseId:model.releaseId,runtimeVersion:model.runtimeVersion,
 manualTestConsent:manualTestConsentReport(!simulation&&manualConsentRequested,manualConsentReceipt),startAttempted:manualStartAttempted,restartRequired:manualRestartRequired,provenance:model.reactPreview,prebidAsset:model.prebidAsset||null,syntheticSDK:simulation&&!!model.assets.prebid,nativeTransportVerified:false,archivedSdkMapping:model.assets.prebid?'Inert HTTPS source marker maps this isolated adapter check to '+(simulation?'synthetic SDK API. The archived Prebid bytes are not executed.':'original saved bytes executed from an embedded data URL. Native helper transport must be tested separately.'):null,documentVisibility:document.visibilityState,viewport:{width:innerWidth,height:innerHeight},runtime,providerStatus:{callbackCount:statusCallbackCount,last:statusObservations.at(-1)||null,events:statusObservations.slice()},positions:readPositions(runtime?.widthBlockedPositions),requestStats:{...requestStats},requests:requests.slice(),auctions:auctions.slice(),events:events.slice(),errors:integrationErrors.slice(),physicalBfCacheQualified:false,nativeDemandQualified:false};}
win.__REACT_PACKAGE_PREVIEW_REPORT=report;

type RouteProps={name:'A'|'B';epoch:number;keywords:Keywords;ready:boolean;positions:Unit[];onError:(value:unknown)=>void;onStatus:(value:ProviderStatus)=>void};
function PreviewRoute({name,epoch,keywords,ready,positions,onError,onStatus}:RouteProps){
 const values=useMemo(()=>({...keywords,route_name:name}),[keywords,name]);
 return <AdRuntimeProvider runtimeUrl="https://saved-package.invalid/ads.js"{...(model.assets.prebid&&model.prebidVersion?{prebidUrl:archivedPrebidUrl,prebidVersion:model.prebidVersion}:{})}pageKey={name+':'+epoch}keywords={values}signalsReady={ready}onError={onError}onStatus={onStatus}>
  <section data-react-route={name}><h2>Route {name}</h2>{positions.filter(unit=>!unit.sticky).map(unit=><article className="slot-card"key={unit.id}><div className="slot-title"><strong>{unit.id}</strong><small>{unit.type}</small></div><AdSlot id={unit.id}/></article>)}{positions.some(unit=>unit.sticky)?<p className="panel">Sticky positions are mounted through the same archived React adapter and retain their saved fixed positioning. They are not placed in diagnostic cards.</p>:null}{positions.filter(unit=>unit.sticky).map(unit=><AdSlot key={unit.id}id={unit.id}/>)}</section>
 </AdRuntimeProvider>;
}
function HydrationCommit({ready}:{ready:()=>void}){useLayoutEffect(ready,[ready]);return null;}
function PrerenderedAdTree({children}:{children:ReactNode}){
 const host=useRef<HTMLDivElement>(null),current=useRef(children),owned=useRef<ReturnType<typeof hydrateRoot>|null>(null),committed=useRef(false);
 useLayoutEffect(()=>{current.current=children;});
 const ready=useCallback(()=>{committed.current=true;event('hydration','Archived adapter prerender/hydration committed');},[]);
 const tree=useCallback((value:ReactNode)=><StrictMode><HydrationCommit ready={ready}/>{value}</StrictMode>,[ready]);
 useLayoutEffect(()=>{
  let canceled=false,instance:ReturnType<typeof hydrateRoot>|null=null;
  // StrictMode's discarded probe never creates a second root or request.
  queueMicrotask(()=>{if(canceled||!host.current)return;const first=tree(current.current);host.current.innerHTML=renderToString(first);instance=hydrateRoot(host.current,first,{onRecoverableError:error});owned.current=instance;});
  return()=>{canceled=true;committed.current=false;if(owned.current===instance)owned.current=null;if(instance)queueMicrotask(()=>instance?.unmount());};
 },[tree]);
 useLayoutEffect(()=>{if(owned.current&&committed.current)owned.current.render(tree(children));},[children,tree]);
 return <div ref={host}data-react-hydration-host/>;
}

function App(){
 const[skipCmp,setSkipCmp]=useState(false),[attempted,setAttempted]=useState(false),[restartRequired,setRestartRequired]=useState(false),[started,setStarted]=useState(false),[loading,setLoading]=useState(false),[mounted,setMounted]=useState(false),[route,setRoute]=useState<'A'|'B'>('A'),[epoch,setEpoch]=useState(0),[retained,setRetained]=useState(false),[transition,setTransition]=useState(true),[subset,setSubset]=useState(false);
 const[source,setSource]=useState('{"category":"home","ad_mode":"normal"}'),[keywords,setKeywords]=useState<Keywords>({category:'home',ad_mode:'normal'}),[ready,setReady]=useState(false),[appliedReady,setAppliedReady]=useState(false),[cmp,setCmp]=useState<CmpMode>('pending'),[response,setResponse]=useState<'filled'|'empty'>('filled'),[delay,setDelay]=useState(80),[status,setStatus]=useState('Not started'),[snapshot,setSnapshot]=useState(report),[hydration,setHydration]=useState(hydrationPath),[stress,setStress]=useState(''),[bidMode,setBidMode]=useState(auctionMode),[bidDelay,setBidDelay]=useState(auctionDelay),[sdkDelay,setSdkDelay]=useState(gptRequestDelay);
 const changeCmp=useRef<((mode:CmpMode)=>void)|null>(null),sim=useRef<ReturnType<typeof installSyntheticGpt>|null>(null),stressToken=useRef(0);
 const showError=useCallback((value:unknown)=>{error(value);setStatus('Integration error. See the report below.');setSnapshot(report());},[]);
 const onStatus=useCallback((value:ProviderStatus)=>{statusCallbackCount++;cap(statusObservations,{atMs:now(),phase:typeof value?.phase==='string'?value.phase.slice(0,80):'unknown',waitingFor:typeof value?.waitingFor==='string'?value.waitingFor.slice(0,80):null,waitingMs:typeof value?.waitingMs==='number'&&Number.isFinite(value.waitingMs)?value.waitingMs:null,stalled:value?.stalled===true},30);if(value?.phase)setStatus(value.phase);},[]);
 useEffect(()=>{const timer=setInterval(()=>setSnapshot(report()),500);return()=>{clearInterval(timer);stressToken.current++;};},[]);
 async function start(){
  if(started||loading||!simulation&&manualStartAttempted)return;
  if(!simulation){manualStartAttempted=true;setAttempted(true);}
  setLoading(true);setStatus('Loading the saved runtime…');
  try{
   if(simulation){sim.current=installSyntheticGpt();changeCmp.current=syntheticConsent(cmp);}
   else{
    if(manualConsentRequested){manualConsentReceipt=installManualTestConsent(window,true);event('manual-cmp-override',manualConsentWarning+' · artificial non-EEA decision; publisher consent is not verified.');setSnapshot(report());}
    await loadScript('https://securepubads.g.doubleclick.net/tag/js/gpt.js','Google GPT');
   }
   if(model.assets.prebid){
    if(simulation)installSyntheticPrebid(model.prebidVersion!);
    else await loadScript('data:application/javascript;base64,'+model.assets.prebid,'Saved Prebid');
    markArchivedPrebidMapping();
   }
   await loadScript('data:application/javascript;base64,'+model.assets.ads,'Saved ads.js');
   if(win.adRuntime?.protocol!=='managed-display-v1'||!runtimeMatches(win.adRuntime.inspect()))throw Error('The saved runtime API does not match this package version, site and integration protocol.');
   setStarted(true);setMounted(true);setStatus('Started. Business readiness and CMP are independent.');
  }catch(e){if(!simulation){manualRestartRequired=true;setRestartRequired(true);}showError(e);}finally{setLoading(false);setSnapshot(report());}
 }
 function apply(){try{if(source.length>16000)throw Error('Use at most 16,000 characters of test JSON.');const value=JSON.parse(source);if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Keywords must be a JSON object.');setKeywords(value);setAppliedReady(ready);setStatus('Test signals applied. This does not grant CMP consent.');}catch(e){showError(e);}}
 function prepareGate(match:boolean){try{const value=JSON.parse(source),gate=model.previewPolicy?.keywordGate;if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Keywords must be a JSON object.');if(!gate?.enabled||!gate.key||!gate.values.length)throw Error('This saved package has no keyword gate.');if(match)value[gate.key]=gate.values[0];else delete value[gate.key];setSource(JSON.stringify(value,null,2));setStatus('Signals prepared from the saved gate. Review and apply them explicitly.');}catch(e){showError(e);}}
 function navigate(next:'A'|'B'){if(transition)startTransition(()=>setRoute(next));else flushSync(()=>setRoute(next));event('react-route',next);}
 async function cycles(){if(!simulation)return;const token=++stressToken.current;for(let index=0;index<100&&token===stressToken.current;index++){navigate(index%2?'A':'B');setStress((index+1)+' / 100');await new Promise(resolve=>setTimeout(resolve,70));}if(token===stressToken.current)setStress('100 transitions completed; compare live resources below.');}
 const positions=subset?model.units.slice(0,1):model.units;
 const routeProps={epoch,keywords,ready:appliedReady,positions,onError:showError,onStatus};
 const adTree=retained?<><Activity mode={route==='A'?'visible':'hidden'}><PreviewRoute name="A"{...routeProps}/></Activity><Activity mode={route==='B'?'visible':'hidden'}><PreviewRoute name="B"{...routeProps}/></Activity></>:<PreviewRoute key={route}name={route}{...routeProps}/>;
 return <>
  <section className="panel"><h2>React integration exercise</h2><div className="pill-row"><span className={'pill '+(simulation?'simulation':'real')}>{simulation?'SIMULATION · no ad network':'MANUAL GAM MODE'}</span><span className="pill">React {model.reactPreview.reactVersion} development · StrictMode</span><span className="pill">Document: {document.visibilityState}</span></div>
   <p>{simulation?'The archived ads.js and archived React adapter run with a synthetic GPT/TCF. Creative and viewability events are simulated and asynchronous. This is a lifecycle check, not revenue or native Google delivery proof.':'Start loads Google GPT and the saved package. The CMP check stays on unless you explicitly skip it below. This opaque page may remain waiting for the publisher CMP; complete delivery verification on publisher staging.'}</p>
   <p className="muted">Ordinary display and Sticky containers use the archived React components. TakeOver, Interstitial and partner-specific video/native renderers require the separate native SDK format check; this page does not qualify those formats or native bidder transport.</p>
   {!simulation?<><label className="field"><input type="checkbox"checked={skipCmp}disabled={attempted||loading}onChange={e=>{if(manualStartAttempted)return;const requested=e.target.checked;manualConsentRequested=requested;setSkipCmp(requested);setSnapshot(report());}}/>Skip CMP check for this test</label><p className="muted">Test page only. This supplies an artificial non-EEA decision and does not verify publisher consent. Your choice locks when you start; restart the document to change it.</p></>:null}
   {manualConsentReceipt?<p className="real consent-warning"role="alert"data-react-manual-consent-warning><strong>{manualConsentWarning}</strong> · Artificial non-EEA decision. Publisher consent is not verified. Real ad requests can be sent when the saved business and lazy-loading gates allow them.</p>:null}
   <div className="actions"><button className="primary"onClick={start}disabled={started||loading||!simulation&&attempted}>{loading?'Loading…':restartRequired?'Restart required':started?'Test started':'Start React test'}</button><button onClick={()=>location.reload()}>Restart document</button><button disabled={!started}onClick={()=>setMounted(value=>!value)}>{mounted?'Unmount ads':'Mount ads'}</button><button disabled={!started}onClick={()=>setEpoch(value=>value+1)}>Remount current route</button></div><p role="status"data-react-status>{manualConsentReceipt?manualConsentWarning+' · ':''}{status}{restartRequired?' Restart this document before another attempt.':''}</p>
   <div className="actions"><label><input type="checkbox"checked={retained}onChange={e=>setRetained(e.target.checked)}/>Keep hidden routes with React Activity</label><label><input type="checkbox"checked={transition}onChange={e=>setTransition(e.target.checked)}/>Use startTransition</label><label><input type="checkbox"checked={subset}onChange={e=>setSubset(e.target.checked)}/>Render only the first configured position</label></div>
   <div className="actions"><button disabled={!started||!mounted}onClick={()=>navigate('A')}>Route A</button><button disabled={!started||!mounted}onClick={()=>navigate('B')}>Route B</button><button disabled={!simulation||!started||!mounted}onClick={cycles}>Exercise 100 transitions</button><button onClick={()=>{stressToken.current++;setStress('Stopped');}}>Stop transitions</button></div><p data-react-stress>{stress}</p>
   <p className="muted">{!simulation?'Manual GAM mode allows individual route actions; the automated transition exercise is disabled. ':''}Route controls exercise the saved provider and components, including retained DOM in Activity. They are not a complete Next.js or React Router application. Switch to another browser tab and return to test real document visibility.</p>
   <div className="actions"><button disabled={!mounted}onClick={()=>document.querySelector('[data-react-preview-containers]')?.scrollIntoView({behavior:'smooth',block:'start'})}>Show ad containers</button><button onClick={()=>window.open('about:blank','_blank','noopener')}>Open helper tab</button></div>
  </section>
  <section className="panel"><h2>Business signals and consent</h2><label htmlFor="react-keywords">Test keywords (JSON)</label><textarea id="react-keywords"value={source}onChange={e=>setSource(e.target.value)}spellCheck={false}/><div className="actions"><label><input type="checkbox"checked={ready}onChange={e=>setReady(e.target.checked)}/>Business signals are ready</label><button onClick={apply}>Apply signals</button></div>
   {model.previewPolicy?.keywordGate.enabled?<><p>The saved keyword rule matches <code>{model.previewPolicy.keywordGate.key}</code> with {model.previewPolicy.keywordGate.values.join(', ')}. Preparing values does not apply them or grant consent.</p><div className="actions"><button onClick={()=>prepareGate(true)}>Prepare matching promo signals</button><button onClick={()=>prepareGate(false)}>Prepare normal signals</button></div></>:<p className="muted">No keyword gate is enabled in this saved package. Editing an example value does not add a gate to the archived runtime.</p>}
   <label className="field">{simulation?'Synthetic CMP state':'Publisher CMP state'}<select aria-label="Synthetic CMP state"value={cmp}disabled={!simulation}onChange={e=>{const value=e.target.value as CmpMode;setCmp(value);changeCmp.current?.(value);}}><option value="pending">Waiting for a decision</option><option value="not-applicable">Synthetic non-EEA decision</option><option value="eu-allow">Synthetic EEA decision: allowed</option><option value="eu-reject">Synthetic EEA decision: rejected</option><option value="missing">CMP missing</option><option value="error">CMP error</option></select></label><p className="muted">A timeout never grants permission. The CMP selector applies only to network-blocked simulation. A manual GAM override is always labeled as an artificial test decision. An application status that never arrives remains blocked and appears in diagnostics.</p>
   {simulation?<div className="actions"><label>Next simulated response<select aria-label="Simulated response"value={response}onChange={e=>{const value=e.target.value as 'filled'|'empty';setResponse(value);responseMode=value;}}><option value="filled">Rendered creative</option><option value="empty">Empty response</option></select></label><label>Response delay (ms)<input type="number"min="20"max="10000"value={delay}onChange={e=>{const value=Math.max(20,Math.min(10000,Number(e.target.value)||20));setDelay(value);responseDelay=value;}}/></label></div>:null}
   {simulation?<><label>Synthetic GPT request delay (ms)<input aria-label="Synthetic GPT request delay (ms)"type="number"min="0"max="10000"value={sdkDelay}onChange={e=>{const value=Math.max(0,Math.min(10000,Number(e.target.value)||0));setSdkDelay(value);gptRequestDelay=value;}}/></label><p className="muted">Delay the synthetic SDK request acknowledgment after the wrapper calls refresh. Responses follow that acknowledgment. This models an SDK queue after wrapper readiness; it does not simulate a real Google CMP or prove native transport.</p></>:null}
   {simulation&&model.assets.prebid?<><h3>Synthetic Prebid lifecycle</h3><p>Original saved Prebid {model.prebidVersion} · {model.prebidAsset?.sha256||'saved hash unavailable'}. This simulation uses a synthetic API instead of executing the SDK. Partner adapters, bidder network calls, price-floor decisions and native cache selection need the separate native SDK check.</p><div className="actions"><label>Simulated auction result<select aria-label="Simulated auction result"value={bidMode}onChange={e=>{const value=e.target.value as typeof auctionMode;setBidMode(value);auctionMode=value;}}><option value="fresh-bid">Fresh synthetic bid</option><option value="no-bid">No bids</option><option value="timeout">Auction timeout</option></select></label><label>Auction response delay (ms)<input aria-label="Auction response delay (ms)"type="number"min="20"max="30000"value={bidDelay}onChange={e=>{const value=Math.max(20,Math.min(30000,Number(e.target.value)||20));setBidDelay(value);auctionDelay=value;}}/></label></div><p className="muted">Set a long auction delay, navigate or unmount while it runs, then inspect whether the retired response causes a request. Native transport verification is false in this page.</p><pre data-react-auctions>{JSON.stringify(snapshot.auctions,null,2)}</pre></>:null}
  </section>
  <section data-react-preview-containers><h2>React-owned ad containers</h2>{mounted?(hydrationPath?<PrerenderedAdTree>{adTree}</PrerenderedAdTree>:adTree):<p className="panel">The ad subtree is unmounted. Start or mount it to register positions.</p>}</section>
  <section className="panel"><h2>Runtime and request observations</h2><div className="metrics"><div><span>Runtime phase</span><strong data-react-phase>{String(snapshot.runtime?.phase||'Not started')}</strong></div><div><span>Live managed positions</span><strong data-react-slots>{snapshot.runtime?.resources?.activeSlots??0}</strong></div><div><span>{simulation?'Synthetic request calls':'Native managed position requests'}</span><strong data-react-requests>{simulation?requestStats.calls:snapshot.runtime?.totals?.requests??0}</strong></div></div>{snapshot.runtime?.stalled===true?<p role="status">A required signal is still missing. Waiting does not grant permission or start ads.</p>:null}<pre data-react-resources>{JSON.stringify({runtime:snapshot.runtime,providerStatus:snapshot.providerStatus,requestStats:simulation?snapshot.requestStats:undefined,syntheticGpt:sim.current?.snapshot()},null,2)}</pre>
   <h3>Configured positions at {snapshot.viewport.width} × {snapshot.viewport.height}</h3>
   <div className="table-scroll"><table><thead><tr>
    <th>Position</th><th>Slot width</th><th>Height / CSS minimum</th><th>DOM IDs</th><th>{simulation?'Synthetic GPT slots':'GPT slots'}</th><th>Viewport size map</th>
   </tr></thead><tbody>{snapshot.positions.map(row=><tr key={row.id} data-react-position={row.id}>
    <td>{row.id}</td>
    <td>{row.renderedWidth===null?'—':row.renderedWidth+' px'} {row.containerWidthBlocked?<strong className="pill simulation">Too narrow</strong>:null}</td>
    <td>{row.renderedHeight===null?'—':row.renderedHeight+' px'} / {row.minHeight||'—'}</td>
    <td>{row.domCount}</td><td>{row.gptCount}</td><td>{formatSizes(row.sizesAtViewport)}</td>
   </tr>)}</tbody></table></div>
   {snapshot.runtime?.widthBlockedPositions?<p className="muted">Slot width includes padding and borders. The viewport map lists candidate sizes. For standard banners, “Too narrow” means the wrapper found no size that fits the available space. {simulation?'See sizesAtCall in the request history for the sizes passed to synthetic GPT.':'Check the outgoing GAM request in browser Network tools to see the sizes requested.'}</p>:null}
   <p className="muted">An unmounted or retained hidden route should own no active IDs. An empty size-map breakpoint disables that position at this viewport. GPT definition and a GAM request are separate steps.</p>
   <h3>Recent request history</h3>
   {simulation?<p className="muted">Raw refresh calls: {snapshot.requestStats.calls}. Observed synthetic SDK request events: {snapshot.requestStats.requestEvents}. Canceled before SDK request: {snapshot.requestStats.canceledRequestSlots}. SDK slot acknowledgments still queued: {Math.max(0,snapshot.requestStats.slots-snapshot.requestStats.requestEvents-snapshot.requestStats.canceledRequestSlots)}.</p>:null}
   <div className="table-scroll"><table><thead><tr><th>Raw call</th><th>Called at</th><th>SDK acknowledgment</th><th>Correlator</th><th>Positions, sizes and targeting at call</th><th>Response</th></tr></thead><tbody>{snapshot.requests.map(row=><tr key={row.sequence}><td>{row.sequence}</td><td>{row.atMs}ms</td><td>{row.requestedAtMs===undefined?'Queued':row.requestedAtMs+'ms · '+row.requestedSlots+' slots'}{row.canceledSlots?' · '+row.canceledSlots+' canceled':''}</td><td>{row.correlator}</td><td><pre>{JSON.stringify(row.slots,null,2)}</pre></td><td>{row.response}</td></tr>)}</tbody></table></div>
   <p className="muted">{simulation?'Request rows are synthetic refresh-call snapshots, not decoded GAM HTTP requests.':'Real GAM traffic can be inspected in browser Network tools. This page does not claim synthetic records are native wire evidence.'} Reports retain at most 100 rows/events and 30 errors.</p>
   <button onClick={async()=>{const value=JSON.stringify(report(),null,2);try{await navigator.clipboard.writeText(value);setStatus('Report copied');}catch{const field=document.querySelector<HTMLTextAreaElement>('[data-react-copy]')!;field.hidden=false;field.value=value;field.focus();field.select();setStatus('Copy the selected report');}}}>Copy React report</button><textarea hidden readOnly data-react-copy aria-label="Report to copy"/>
  </section>
  <details className="panel"open={integrationErrors.length>0}><summary>Errors and lifecycle events</summary><pre data-react-errors>{integrationErrors.join('\n')||'No errors recorded.'}</pre><pre data-react-events>{JSON.stringify(snapshot.events,null,2)}</pre></details>
  <section className="panel"><h2>Prerender / hydration simulation</h2><p>Use this link to start a fresh document with browser-generated server-format markup and hydrateRoot. It checks the archived component hydration path; a real server/framework integration still needs its own staging test.</p><label><input type="checkbox"checked={hydration}onChange={e=>setHydration(e.target.checked)}/>Prerender markup before hydration on next restart</label><button onClick={()=>{const url=new URL(location.href);url.searchParams.set('hydrate',hydration?'1':'0');location.href=url.href;}}>Restart with selected hydration path</button></section>

 </>;
}
const root=document.getElementById('react-test-root')!;
const element=<StrictMode><App/></StrictMode>;
try{createRoot(root).render(element);}catch(e){error(e);root.textContent='React preview could not initialize: '+(e instanceof Error?e.message:'Unknown error');}
