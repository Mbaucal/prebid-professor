import {makeLoader3401} from './ab-loader-cmp3401.mjs';
import {createSdkLease3412} from '../runtime-3412/browser-sdk-lease.mjs';
import {validatePageCountingConfig} from './ab-page-count-contracts.mjs';
import registry from './ab-loader-registry.json' with {type:'json'};
import {PUBLIC_AB_CONFIG_PLACEHOLDER} from '../../shared/runtime-branding/public-contract-v1.mjs';

const check=(ok,message)=>{if(!ok)throw Object.assign(new Error(message),{status:400});};
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v))&&Object.getOwnPropertySymbols(v).length===0&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'));
const string=v=>typeof v==='string'?v:'';
const named=(v,n)=>string(v).trim().length>0&&v.length<=n;
const BOOTSTRAP_KEYS=['schemaVersion','protocol','namespace','asset','version','sha256','byteSize','integrity','requiredModules'];
const modules=value=>Array.isArray(value)&&Object.getPrototypeOf(value)===Array.prototype&&Object.getOwnPropertySymbols(value).length===0&&value.length<=1000&&Object.keys(value).length===value.length&&Array.from({length:value.length},(_,index)=>Object.getOwnPropertyDescriptor(value,index)).every(field=>field&&Object.hasOwn(field,'value')&&/^[A-Za-z0-9][A-Za-z0-9_]{0,119}$/.test(string(field.value)));
/** Public, static descriptor only. It is never a native-SDK readiness token. */
export function normalizeAbBootstrap3414Preview2(value){
  if(value===null)return null;
  check(exact(value,BOOTSTRAP_KEYS)&&value.schemaVersion===1&&value.protocol==='ad-sdk-bootstrap-1'&&value.namespace==='pbjs'&&value.asset==='prebid.js'&&
    /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?$/.test(string(value.version))&&/^[a-f0-9]{64}$/.test(string(value.sha256))&&
    Number.isSafeInteger(value.byteSize)&&value.byteSize>0&&value.byteSize<=8*1024*1024&&/^sha384-[A-Za-z0-9+/]{64}$/.test(string(value.integrity))&&
    modules(value.requiredModules)&&new Set(value.requiredModules).size===value.requiredModules.length&&['consentManagementTcf','tcfControl'].every(module=>value.requiredModules.includes(module)),
    'Use the exact verified HTML 3.41 native bootstrap descriptor.');
  return Object.fromEntries(BOOTSTRAP_KEYS.map(key=>[key,key==='requiredModules'?[...value[key]]:value[key]]));
}
function arm(value){
  const keys=['release','name','runtimeVersion','path','sha256','integrity','noRequests'];
  check(exact(value,keys)&&value.runtimeVersion==='3.41.4-preview.2'&&named(value.name,160)&&typeof value.noRequests==='boolean','Choose a named HTML 3.41.4 Preview2 source with its explicit request mode.');
  check(/^builtin-(draft|release)-[a-f0-9]{64}$/.test(string(value.release))&&value.path==='r/'+value.release+'/ads.js','Use a saved HTML 3.41 release path.');
  check(/^[a-f0-9]{64}$/.test(string(value.sha256))&&/^sha384-[A-Za-z0-9+/]{64}$/.test(string(value.integrity)),'Use verified release bytes.');
  return Object.fromEntries(keys.map(key=>[key,value[key]]));
}
function replace(source,token,value){const parts=source.split(token);if(parts.length!==2)throw Error('HTML 3.41 loader source boundary changed.');return parts.join(value);}
export function makeLoader3414Preview2(version,counted){
  check(version===(counted?'1.7.11':'1.7.10'),'Use the matching HTML 3.41 loader.');
  const previous=counted?'1.6.3':'1.6.2',schema=counted?'ad-ab-loader-config-5':'ad-ab-loader-config-4';
  let text=makeLoader3401(previous,counted).AB_LOADER_TEMPLATE;
  text=replace(text,'/* ad-ab-loader '+previous+' */','/* ad-ab-loader '+version+' */');
  // The root captures its own adjacent SDK URL before an arm changes currentScript.
  // It creates ownership only: ensure() is called by the wrapper behind real CMP.
  // A foreign context/registry holds launch and is never adopted or overwritten.
  const root=`${createSdkLease3412.toString()}
  function prepareNativeRoot3414Preview2() {
    if (config.nativeBootstrap === null) return true;
    try {
      if (Object.getOwnPropertyDescriptor(w, '__AD_AB_SDK_3414_PREVIEW2') || '__AD_AB_SDK_3414_PREVIEW2' in w) throw Error('foreign-context');
      var owner = Object.freeze({}), descriptor = config.nativeBootstrap;
      descriptor.requiredModules = Object.freeze(descriptor.requiredModules.slice()); Object.freeze(descriptor);
      var rootLease = createSdkLease3412(w, descriptor, {owner: owner, baseUrl: base.href, nonce: nonce});
      if (rootLease.snapshot().status !== 'idle') throw Error('foreign-registry');
      var context = Object.freeze({schemaVersion: 1, runtimeId: 'ad-runtime-3.41.4-preview.2', descriptor: descriptor,
        owner: owner, rootLease: rootLease, baseUrl: base.href, nonce: nonce});
      Object.defineProperty(w, '__AD_AB_SDK_3414_PREVIEW2', {value: context, enumerable: false, writable: false, configurable: false});
      return true;
    } catch (_) { status = 'sdk-ownership-conflict'; exclude('sdk-ownership-conflict'); return false; }
  }
`;
  text=replace(text,'  function launch() {',root+'  function launch() {');
  text=replace(text,"attempt.state = 'loaded'; armStatus = 'loaded'; startGpt();","attempt.state = 'loaded'; armStatus = 'loaded'; if (!attempt.arm.noRequests) startGpt();");
  text=replace(text,'    launched = true; clearGateTimer(); insert(config.arms[assigned || forced || \'A\']);',
    '    launched = true; clearGateTimer(); if (!prepareNativeRoot3414Preview2()) return; insert(config.arms[assigned || forced || \'A\']);');
  const parts=text.split(PUBLIC_AB_CONFIG_PLACEHOLDER);check(parts.length===2,'Invalid HTML 3.41 loader template.');
  function render(config){
    const keys=['schema','id','site','testId','name','trafficBPercent','arms','loader','nativeBootstrap',...(counted?['pageCounting']:[])];
    check(exact(config,keys)&&config.schema===schema,'Use the matching HTML 3.41 loader configuration.');
    check(/^abx-[a-f0-9]{64}$/.test(string(config.id))&&/^[a-z0-9][a-z0-9-]{0,97}$/.test(string(config.site)),'Choose the saved test and site.');
    check(/^[a-z0-9_]{1,24}$/.test(string(config.testId))&&named(config.name,60),'Use a valid Version ID and test name.');
    check(Number.isInteger(config.trafficBPercent)&&config.trafficBPercent>=0&&config.trafficBPercent<=100,'Choose a B share from 0 to 100.');
    check(exact(config.arms,['A','B']),'Choose two compatible saved scripts.');
    const A=arm(config.arms.A),B=arm(config.arms.B),nativeBootstrap=normalizeAbBootstrap3414Preview2(config.nativeBootstrap);
    check(nativeBootstrap===null||!A.noRequests&&!B.noRequests,'An inactive HTML arm must not load a native SDK.');
    check(A.release!==B.release||JSON.stringify(A)===JSON.stringify(B),'A saved release can identify only one script.');
    const entry=registry[version];
    check(entry&&exact(config.loader,['version','sha256'])&&config.loader.version===version&&config.loader.sha256===entry.sha256,'Choose a registered HTML 3.41 A/B loader.');
    const normalized={schema,id:config.id,site:config.site,testId:config.testId,name:config.name,trafficBPercent:config.trafficBPercent,arms:{A,B},loader:{version,sha256:entry.sha256},nativeBootstrap};
    if(counted){const c=validatePageCountingConfig(config.pageCounting);normalized.pageCounting={schemaVersion:1,id:c.id,endpoint:c.endpoint,capability:c.capability,origins:c.origins,timeZone:c.timeZone,startsAt:c.startsAt,endsAt:c.endsAt,population:c.population,retention:{pageHours:24,dailyDays:90}};}
    return parts[0]+JSON.stringify(normalized).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))+parts[1];
  }
  return {AB_LOADER_TEMPLATE:text,AB_LOADER_CONFIG_SCHEMA:schema,renderAbLoader:render};
}
