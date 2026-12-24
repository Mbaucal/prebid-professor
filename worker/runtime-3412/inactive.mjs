import {validateRuntimeDescriptor, assertPinnedRuntime} from '../runtime/version-pin.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
import {finalizeJavaScript} from '../runtime/artifact-minifier.mjs';
import {validateAdUnitCode} from '../../shared/gam/ad-unit-code.mjs';
import {normalizePublisherCompatibility} from '../../shared/publisher-compatibility/settings-v2.mjs';
import {normalizeContainerLayoutSettings} from '../../shared/container-layout/settings-v2.mjs';
import {normalizeConsentLifecycleSettings} from '../../shared/consent-lifecycle/settings.mjs';
import {normalizeRevenue} from '../../shared/revenue-optimization/settings.mjs';
import {normalizeKeywordGate} from '../../shared/keyword-gate/settings.mjs';
import {normalizeBidViewability} from '../../shared/bid-viewability/settings.mjs';
import {normalizeDynamicFloors} from '../../shared/dynamic-floors/settings.mjs';
import {PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE} from '../../shared/runtime-branding/public-contract-v1.mjs';

const prepared = new WeakMap(), blocked = new Set(['__proto__','constructor','prototype']);
const encode = value => new TextEncoder().encode(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = message => {throw Object.assign(Error(message), {status:422});};
const own = (value,key) => Object.hasOwn(value,key);
const literal = value => JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
const html = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const csv = value => '"' + String(value ?? '').replace(/"/g,'""') + '"';

function copyData(value, stack=new Set(), depth=0) {
  if (depth>48) fail('Inactive HTML configuration is too deeply nested.');
  if (value===undefined || value===null || ['string','boolean'].includes(typeof value)) return value;
  if (typeof value==='number') {if(!Number.isFinite(value))fail('Configuration numbers must be finite.');return value;}
  if (typeof value!=='object' || stack.has(value) || ![Object.prototype,Array.prototype,null].includes(Object.getPrototypeOf(value))) fail('Configuration must contain plain JSON data.');
  const array=Array.isArray(value), result=array?[]:{};stack.add(value);
  for (const key of Reflect.ownKeys(value)) {
    const property=Object.getOwnPropertyDescriptor(value,key);
    if (array && key==='length') continue;
    if (typeof key!=='string' || blocked.has(key) || !property.enumerable || !own(property,'value') || array && !/^(0|[1-9][0-9]*)$/.test(key)) fail('Configuration contains an unsupported property.');
    result[key]=copyData(property.value,stack,depth+1);
  }
  if (array && (result.length!==value.length || Object.keys(result).length!==value.length)) fail('Configuration arrays must not contain holes.');
  stack.delete(value);return result;
}
function object(value,label) {if(!record(value))fail(label+' must be an object.');return value;}
function text(value,label,max=512) {
  if(typeof value!=='string'||!value||value!==value.trim()||value.length>max||/[\u0000-\u001f\u007f]/.test(value))fail('Invalid '+label+'.');
  return value;
}
function size(value,label) {
  if(value==='fluid')return value;
  if(!Array.isArray(value)||value.length!==2||!value.every(number=>Number.isInteger(number)&&number>0&&number<=10000))fail('Invalid size in '+label+'.');
  return value.slice();
}
function sizeMaps(snapshot) {
  if(!Array.isArray(snapshot.maps))fail('Saved size maps are missing.');
  const maps={};
  for(const row of snapshot.maps){
    const name=text(row.name,'size map name',128);if(blocked.has(name)||own(maps,name))fail('Size map names must be unique and safe.');
    let rows;try{rows=typeof row.map_json==='string'?JSON.parse(row.map_json):row.map_json;}catch{fail('Invalid size map '+name+'.');}
    if(!Array.isArray(rows)||!rows.length)fail('Size map '+name+' is empty.');
    maps[name]=rows.map(row=>{
      object(row,'Size map row');const viewport=row.minViewPort??row.viewport;
      if(!Array.isArray(viewport)||viewport.length!==2||!viewport.every(value=>Number.isSafeInteger(value)&&value>=0)||!Array.isArray(row.sizes))fail('Invalid viewport or sizes in '+name+'.');
      return {viewport:viewport.slice(),sizes:row.sizes.map(value=>size(value,name))};
    }).sort((a,b)=>a.viewport[0]-b.viewport[0]||a.viewport[1]-b.viewport[1]);
  }
  return maps;
}
function videoIntent(row) {
  object(row,'Inactive video settings');
  const fields=['format','playerSize','playerSizing','playerSizes','minDuration','maxDuration','playbackMethod','placement','plcmt','partner','cacheUrl'];
  if(Object.keys(row).some(key=>!fields.includes(key))||!['banner','outstream','banner-outstream'].includes(row.format))fail('Invalid inactive video format.');
  const player=value=>Array.isArray(value)&&value.length===2&&value.every(number=>Number.isInteger(number)&&number>=144&&number<=1920);
  if(own(row,'playerSize')&&!player(row.playerSize))fail('Invalid inactive video player size.');
  if(own(row,'playerSizing')&&!['fixed','size-map'].includes(row.playerSizing))fail('Invalid video sizing mode.');
  if(own(row,'playerSizes')&&(!record(row.playerSizes)||Object.values(row.playerSizes).some(value=>!player(value))))fail('Invalid inactive video size choices.');
  for(const key of ['minDuration','maxDuration'])if(own(row,key)&&(!Number.isInteger(row[key])||row[key]<1||row[key]>120))fail('Invalid inactive video duration.');
  if(own(row,'minDuration')&&own(row,'maxDuration')&&row.minDuration>row.maxDuration)fail('Invalid inactive video duration range.');
  for(const[key,expected]of [['playbackMethod',2],['placement',3],['plcmt',4]])if(own(row,key)&&row[key]!==expected)fail('Unsupported inactive video '+key+'.');
  if(own(row,'partner')){
    object(row.partner,'Inactive video partner');
    if(Object.keys(row.partner).some(key=>!['bidder','adapter','outstreamAU','activationConfirmed'].includes(key)))fail('Invalid inactive video partner fields.');
    for(const key of ['bidder','adapter','outstreamAU'])if(own(row.partner,key))text(row.partner[key],'video partner '+key,200);
    if(own(row.partner,'activationConfirmed')&&typeof row.partner.activationConfirmed!=='boolean')fail('Invalid video activation choice.');
  }
  if(own(row,'cacheUrl')){
    let url;try{url=new URL(text(row.cacheUrl,'video cache URL',2048));}catch{fail('Invalid video cache URL.');}
    if(url.protocol!=='https:'||url.username||url.password)fail('Video cache URL must use HTTPS without credentials.');
  }
}
/** Validate dormant format intent without requiring an SDK, enabled SSP, or
 * activated renderer. Returned data is a private copy of saved preferences. */
export function normalizeInactiveOutstream3412(snapshot) {
  const original=copyData(snapshot);let config;
  try{config=JSON.parse(original.config.config_json);}catch{fail('Invalid saved site configuration.');}
  const value=config.runtimeControls?.outstream??{schemaVersion:1,units:{}};
  object(value,'Outstream settings');
  if(value.schemaVersion!==1||Object.keys(value).some(key=>!['schemaVersion','units'].includes(key)))fail('Invalid Outstream settings version.');
  object(value.units,'Outstream positions');
  if(!Array.isArray(original.units))fail('Saved ad units are missing.');
  for(const[code,row]of Object.entries(value.units)){
    if(blocked.has(code)||validateAdUnitCode(code).length||!original.units.some(unit=>unit.code===code))fail('Outstream refers to an unsaved position.');
    videoIntent(row);
  }
  return value;
}
function validateRules(snapshot,config) {
  for(const source of [...(snapshot.rules??[]).map(row=>row.rule_json),...Object.values(config.advancedUnitRules??{})]){
    let rule;try{rule=typeof source==='string'?JSON.parse(source):source;}catch{fail('Invalid saved ad unit rule.');}
    object(rule,'Ad unit rule');
    for(const[key,min,max]of [['timeout',100,30000],['cmpTimeout',100,30000]])if(rule[key]!==undefined&&rule[key]!==null){const value=Number(rule[key]);if(!Number.isFinite(value)||value<min||value>max)fail('Invalid '+key+' in ad unit rule.');}
  }
}

/** Own validation for zero effective inventory; never obtains a parent proof by
 * inserting a temporary/dummy banner or changing the requested Prebid mode. */
export function prepareInactive3412(snapshot,descriptor,timestamp,takeOver={enabled:false},_countryTarget='main') {
  const runtime=validateRuntimeDescriptor(descriptor),original=copyData(snapshot);
  if(runtime.id!=='ad-runtime-3.41.2'||runtime.version!=='3.41.2')fail('Choose the explicit HTML 3.41.2 runtime.');
  if(typeof timestamp!=='string'||!/^\d{8}_\d{6}$/.test(timestamp))fail('Invalid build timestamp.');
  const site=object(original.site,'Site');text(site.id,'site ID',128);
  const gamPath=text(site.gam_path,'GAM path');
  const segments=gamPath.replace(/\/$/,'').split('/');if(segments[0]!==''||!/^\d+(?:,\d+)?$/.test(segments[1])||segments.length<2||segments.slice(2).some(part=>validateAdUnitCode(part).length))fail('GAM path must be an absolute network path.');
  let config;try{config=copyData(JSON.parse(original.config.config_json));}catch{fail('Invalid saved site configuration.');}
  object(config,'Site configuration');if(config.enablePrebid!==false)fail('Inactive HTML requires Prebid to be explicitly disabled.');
  const controls=object(config.runtimeControls??{},'Runtime controls');
  if(!Array.isArray(original.units))fail('Saved ad units are missing.');
  const units=original.units.filter(unit=>unit.enabled===1&&unit.type!=='DRAFT');
  if(!units.length)fail('Inactive HTML needs saved enabled native-video inventory.');
  const codes=new Set();
  for(const unit of units){if(typeof unit.code!=='string'||validateAdUnitCode(unit.code).length||blocked.has(unit.code)||codes.has(unit.code)||!['ATF','BTF'].includes(unit.type)||unit.media_type&&unit.media_type!=='banner')fail('Invalid or duplicate native-video position.');codes.add(unit.code);}
  const outstream=normalizeInactiveOutstream3412(original);
  for(const unit of units)if(outstream.units[unit.code]?.format!=='outstream')fail('This inactive path requires pure Outstream positions only.');
  if(takeOver?.enabled===true||controls.takeOver?.enabled===true||Object.keys(controls.adPositions??{}).some(code=>codes.has(code)))fail('An active TakeOver needs its GAM delivery path.');
  const sticky=controls.sticky??{},bottom=own(sticky,'bottomAdUnitId')?sticky.bottomAdUnitId:codes.has('Sticky')?'Sticky':'';
  if(codes.has(bottom)||codes.has(sticky.topAdUnitId))fail('An active Sticky cannot be a pure video position.');
  const maps=sizeMaps(original);
  for(const unit of units)if(!own(maps,unit.size_map_key))fail(unit.code+' needs its saved size map.');
  validateRules(original,config);
  normalizeKeywordGate(controls.keywordGate);normalizeBidViewability(controls.bidViewability);normalizeDynamicFloors(controls.dynamicFloors);
  const publisher=normalizePublisherCompatibility(controls.publisherCompatibility,original.units);
  const layout=normalizeContainerLayoutSettings(controls,original.units);
  const consentLifecycle=normalizeConsentLifecycleSettings(controls.consentLifecycle);
  const revenueOptimization={...normalizeRevenue(controls.revenueOptimization,original.units),units:{}};
  if(controls.output?.cleanComments!==undefined&&typeof controls.output.cleanComments!=='boolean')fail('Output cleanComments must be a boolean.');
  const root=gamPath.endsWith('/')?gamPath:gamPath+'/';
  const bindings=Object.fromEntries(units.map(unit=>{
    const mapping=publisher.enabled?publisher.units[unit.code]??{}:{},domId=mapping.domId||unit.code;
    return [domId,{code:unit.code,domId,gamPath:mapping.gamPath||root+(mapping.gamCode||unit.code),position:own(mapping,'position')?mapping.position:publisher.enabled&&publisher.sendPosition?unit.code:null}];
  }));
  const inactiveFormats=[...codes].sort();
  const input={core:{engine:'html-3412-inactive',buildVersion:timestamp,siteId:site.id,generatorProfileId:runtime.id,gamPath,
    bidders:[],bidderSlotParams:{},bidderDeviceParams:{},bidderAdUnitParams:{},adUnitRules:{},explicitUnits:[],sizeMapsRaw:maps,prebidSizeConfigsRaw:{},
    userSync:{syncEnabled:false,aliasSyncEnabled:false,syncsPerBidder:0,syncDelay:0,auctionDelay:0,userIds:[]},
    defaultTimeout:2500,atfTimeout:2500,btfTimeout:2500,stickyTimeout:2500,globalRefresh:{enabled:false},maxCmpTimeout:1500},
    options:{buildTimestamp:timestamp,adContainerSelector:'.wrapperAd',enablePrebid:false,debug:false,sticky:{bottomAdUnitId:'',topAdUnitId:'',refreshSeconds:30},takeOver:{enabled:false},floors:{enabled:false},currencyConversion:{enabled:false,url:''}},
    ...layout,publisherCompatibility:publisher,publisherBindings:bindings,consentLifecycle,revenueOptimization,
    outstream:{units:{},disabledRefreshCodes:[],cacheUrl:null},overlay:null,conditionalUnits:{},conditionalRuleExclusions:[],lazyRules:{},viewportMapNames:Object.keys(maps),conditionalCss:'/* No active GAM reservation in this package. */\n',
    nativeBootstrap:null,inactiveFormats};
  const mode={schemaVersion:1,requestedPrebid:false,effectivePrebid:false,projection:'extended-gam',inactiveFormats};
  prepared.set(input,{runtime,original,mode,cleanComments:controls.output?.cleanComments??true,fingerprint:JSON.stringify(input)});
  return input;
}
function state(input){const value=prepared.get(input);if(!value||JSON.stringify(input)!==value.fingerprint)fail('Inactive HTML requires its unchanged validated input.');return value;}

export function compileInactive3412(input) {
  state(input);
  const values=[input.options.buildTimestamp,input.options.buildTimestamp,input.core.siteId,'ad-runtime-3.41.2'];
  const adsJs=`(function(){'use strict';
if(window.__AD_RUNTIME_STARTED||existingAdRuntime(window))return;
window.__AD_RUNTIME_STARTED=true;
if(existingAdRuntime(window))return;
${PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE}
function initializeAdRuntimeMetadata(root,values){try{if(existingAdRuntime(root))return false;var names=['ADS_BUILD_TS','ADOPS_RELEASE','ADOPS_SITE_ID','ADOPS_GENERATOR_PROFILE'],descriptors={};for(var i=0;i<names.length;i++){var property=Object.getOwnPropertyDescriptor(root,names[i]);if(property&&!property.configurable&&(!Object.prototype.hasOwnProperty.call(property,'value')||!property.writable&&property.value!==values[i]))return false;descriptors[names[i]]={value:values[i],writable:property?property.writable!==false:true,enumerable:property?!!property.enumerable:true,configurable:property?!!property.configurable:true};}Object.defineProperties(root,descriptors);for(var j=0;j<names.length;j++){var written=Object.getOwnPropertyDescriptor(root,names[j]);if(!written||!Object.prototype.hasOwnProperty.call(written,'value')||written.value!==values[j])return false;}return true;}catch(_){return false;}}
if(!initializeAdRuntimeMetadata(window,${literal(values)}))return;
var inactive=${literal(input.inactiveFormats)};
var snapshot=function(){return{runtimeVersion:'3.41.2',status:'inactive',reason:'prebid-disabled-native-video',configuredUnits:inactive.length,activeUnits:0,prebidEnabled:false,inactiveFormats:inactive.slice()};};
if(!Object.getOwnPropertyDescriptor(window,'__AD_RUNTIME_DIAGNOSTICS'))Object.defineProperty(window,'__AD_RUNTIME_DIAGNOSTICS',{value:Object.freeze({snapshot:snapshot}),writable:false,configurable:false});
})();\n`;
  return {adsJs,adsMinJs:adsJs,patches:['3.41.2: native-video-only OFF inventory is explicitly inactive without a replacement banner'],warnings:['Native-video positions are inactive while Prebid is disabled.']};
}

/** Complete standalone candidate. A caller may add shared metadata and rehash,
 * but cannot turn this private inactive input into a native serving proof. */
export async function createInactiveCandidate3412(args,input) {
  const value=state(input);
  const savedArgs=copyData({pin:args.pin,snapshot:args.snapshot,buildTimestamp:args.buildTimestamp});
  assertPinnedRuntime(savedArgs.pin,value.runtime,{configSchemaVersion:1,capabilities:['config-preview','dual-mode-html']});
  if(args.prebid!==undefined&&args.prebid!==null)fail('An inactive package cannot attach a Prebid file.');
  if(savedArgs.buildTimestamp!==input.options.buildTimestamp||await digest(savedArgs.snapshot)!==await digest(value.original))fail('Inactive configuration changed before generation.');
  const generated=compileInactive3412(input),js=await finalizeJavaScript(generated.adsJs,{cleanComments:value.cleanComments});
  const config={schemaVersion:1,siteId:input.core.siteId,runtime:savedArgs.pin,core:input.core,options:input.options,
    publisherCompatibility:input.publisherCompatibility,publisherBindings:input.publisherBindings,containerRecovery:input.containerRecovery,layoutPolicies:input.layoutPolicies,
    consentLifecycle:input.consentLifecycle,revenueOptimization:input.revenueOptimization,outstream:input.outstream,prebidBuild:null,nativeBootstrap:null,inactiveFormats:input.inactiveFormats};
  const explanation='Prebid is disabled. Every enabled position uses native video without a GAM banner fallback. This package makes no ad requests. The original inventory and requested settings stay saved in Tessera. Enable Prebid and generate a new package to resume those positions.';
  const files={
    'ads.js':encode(js.adsJs),'ads.min.js':encode(js.adsMinJs),
    'config.json':encode(JSON.stringify(config,null,2)+'\n'),
    'implementation.html':encode('<!doctype html>\n<html><head><meta charset="utf-8"><title>Inactive HTML 3.41.2</title></head><body>\n<!-- Keep your existing CMP before the wrapper. No Google or Prebid library is needed for this inactive package. -->\n<script src="./ads.min.js"></script>\n<p>'+html(explanation)+'</p>\n</body></html>\n'),
    'README.txt':encode('Universal HTML 3.41.2 — inactive native-video inventory\nRuntime: 3.41.2\nSource SHA-256: '+value.runtime.codeSha256+'\n\n'+explanation+'\nInstall only one wrapper. Existing publisher containers are not changed or filled.\n'),
    'sticky.css':encode('/* No active Sticky in this package. */\n'),
    'min-height.css':encode('/* No active ad reservation in this package. Existing publisher styles remain in control. */\n'),
    'div-export.csv':encode('ad_unit,type,html\n'),
    'publisher-integration.csv':encode('ad_unit,div_id,gam_path,position\n'+Object.values(input.publisherBindings).map(row=>[row.code,row.domId,row.gamPath,row.position].map(csv).join(',')).join('\n')+'\n'),
    'gam-reporting.json':encode(JSON.stringify({schemaVersion:1,scope:'slot',keys:{position:{meaning:'Saved publisher position; omitted when not configured.'},refresh_count:{meaning:'Actual dispatched refreshes, never attempted or cancelled operations.'},refresh_bucket:{values:['initial','r1_3','r4_plus']}},limitations:['This inactive package sends no GAM requests or measurement keys. These definitions do not represent impressions, revenue or page RPM.']},null,2)+'\n'),
  };
  const manifest={schemaVersion:1,kind:'builtin-runtime-candidate',completeRelease:false,siteId:input.core.siteId,buildTimestamp:input.options.buildTimestamp,runtime:savedArgs.pin,
    configHash:await digest(value.original),prebidBuild:null,mode:value.mode,nativeBootstrap:null,minifier:js.minifier,patches:generated.patches,warnings:generated.warnings,files:{}};
  for(const[name,bytes]of Object.entries(files))manifest.files[name]={byteSize:bytes.byteLength,sha256:await sha256(bytes)};
  files['manifest.json']=encode(JSON.stringify(manifest,null,2)+'\n');
  state(input);return {files,manifest};
}
