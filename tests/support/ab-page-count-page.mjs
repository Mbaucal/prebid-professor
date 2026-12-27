import vm from 'node:vm';
import {createHash} from 'node:crypto';
import * as measured from '../../worker/experiments/ab-loader-1.4.0.mjs';

export const PAGE_COUNT_STAMP=Date.parse('2026-11-29T10:00:00.000Z');
export const pageCountingConfig=overrides=>({schemaVersion:1,id:'apc-'+'d'.repeat(64),endpoint:'https://tessera.example/api/ab-page-counts/collect',
  capability:'e'.repeat(64),origins:['https://publisher.example'],timeZone:'Europe/Belgrade',startsAt:'2026-11-29T00:00:00.000Z',endsAt:'2026-11-30T00:00:00.000Z',
  population:'all-assigned-v1',retention:{pageHours:24,dailyDays:90},...overrides});
const arm=side=>({release:'builtin-release-'+side.toLowerCase().repeat(64),name:side,runtimeVersion:'3.25.1',
  path:'r/builtin-release-'+side.toLowerCase().repeat(64)+'/ads.js',sha256:'a'.repeat(64),integrity:'sha384-'+'A'.repeat(64)});

/** Independent browser model: public startup guard, fetch boundary, real Promise queue and virtual clock. */
export function pageCountPage({L=measured,ready=true,search='',random=0xffffffff,crypto=true,origin='https://publisher.example',stamp=PAGE_COUNT_STAMP,
  existing={},keywords,preexisting=false,transport='ack',counting=pageCountingConfig()}={}){
  let now=0,serial=0;const timers=new Map(),scripts=[],starts=[],requests=[],order=[],listeners=new Map(),values=new Map(Object.entries(existing));
  const service={setTargeting(k,v){values.set(k,[].concat(v));return this;},clearTargeting(k){if(arguments.length)values.delete(k);else values.clear();return this;},getTargeting(k){return values.get(k)?.slice()??[];},getSlots(){return [];},refresh(){return this;}};
  const commands=[],googletag={cmd:ready?{push(fn){fn();}}:commands,pubads(){return service;},display(){},setConfig(){}};
  const entry={src:'https://cdn.example/ads.js',nonce:'qa'},head={appendChild(script){scripts.push(script);order.push('arm-requested');script.parentNode=head;return script;},removeChild(script){script.parentNode=null;script.removed=true;}};
  const document={currentScript:entry,head,createElement(){return {setAttribute(k,v){this[k]=v;}};}};
  class ClockDate extends Date{constructor(...a){super(...(a.length?a:[stamp+now]));}static now(){return stamp+now;}}
  const sandbox={window:null,document,googletag,URL,Date:ClockDate,location:{origin,search},console:{},AbortController,Uint32Array,
    setTimeout(fn,delay){const id=++serial;timers.set(id,{fn,due:now+delay});return id;},clearTimeout(id){timers.delete(id);},
    addEventListener(type,listener){const set=listeners.get(type)??[];set.push(listener);listeners.set(type,set);},
    fetch(url,options){const row={url,options,payload:JSON.parse(options.body)};requests.push(row);order.push('count-requested');
      if(transport==='hang')return new Promise(()=>{});
      if(transport==='reject')return Promise.reject(Error('blocked transport'));
      if(transport==='throw')throw Error('synchronous transport failure');
      if(transport==='html')return Promise.resolve({ok:true,status:200,json(){throw Error('not JSON');}});
      if(transport==='403')return Promise.resolve({ok:false,status:403});
      if(typeof transport==='function')return transport(row);
      return Promise.resolve({ok:true,status:200,json:async()=>({accepted:true,collectionId:row.payload.collectionId,pageId:row.payload.pageId,sequence:row.payload.sequence})});
    }};
  if(crypto)sandbox.crypto={getRandomValues(array){array.fill(0);array[0]=random;return array;}};
  if(keywords)sandbox.adsKeywords=keywords;
  if(preexisting)sandbox.__TESSERA_RUNTIME_STARTED={existing:true};
  for(const name of ['localStorage','sessionStorage'])Object.defineProperty(sandbox,name,{get(){throw Error('persistent storage touched');}});
  Object.defineProperty(document,'cookie',{get(){throw Error('cookie read');},set(){throw Error('cookie write');}});
  sandbox.window=sandbox;vm.createContext(sandbox);
  const config={schema:L.AB_LOADER_CONFIG_SCHEMA,site:'count-site',id:'abx-'+'c'.repeat(64),testId:'count_1',name:'Received counts',trafficBPercent:50,
    arms:{A:arm('A'),B:arm('B')},loader:{version:L.AB_LOADER_VERSION,sha256:createHash('sha256').update(L.AB_LOADER_TEMPLATE).digest('hex')},...(['1.4.0','1.4.1'].includes(L.AB_LOADER_VERSION)?{pageCounting:counting}:{})};
  const program=L.renderAbLoader(config);vm.runInContext(program,sandbox);
  const result={sandbox,document,service,scripts,starts,requests,order,timers,listeners,program,config,
    state(){return JSON.parse(JSON.stringify(sandbox.__tesseraAbLoader.snapshot()));},
    counting(){return JSON.parse(JSON.stringify(sandbox.__tesseraAbLoader.pageCounting()));},
    measurement(){return JSON.parse(JSON.stringify(sandbox.__tesseraAbLoader.measurement()));},
    advance(ms){const end=now+ms;let budget=1000;for(;;){const next=[...timers].filter(([,t])=>t.due<=end).sort((a,b)=>a[1].due-b[1].due||a[0]-b[0])[0];if(!next)break;if(!--budget)throw Error('timer loop');now=next[1].due;timers.delete(next[0]);next[1].fn();}now=end;},
    async settle(){for(let i=0;i<12;i++){await Promise.resolve();this.advance(0);}},
    runtime(script=scripts.at(-1)){document.currentScript=script;return vm.runInContext('(function(){if(window.__TESSERA_RUNTIME_STARTED)return false;window.__TESSERA_RUNTIME_STARTED={};return true;})()',sandbox);},
    load(script=scripts.at(-1)){const accepted=this.runtime(script);document.currentScript=null;script.onload?.();return accepted;},
    error(script=scripts.at(-1)){document.currentScript=null;script.onerror?.();},
    flush(){googletag.cmd={push(fn){fn();}};while(commands.length)commands.shift()();},
    duplicate(){document.currentScript=entry;vm.runInContext(program,sandbox);document.currentScript=null;},
    pagehide(persisted=false){for(const fn of listeners.get('pagehide')??[])fn({persisted});},
  };
  return result;
}
