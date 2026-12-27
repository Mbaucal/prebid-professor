import {normalizeKeywordGate} from '../../shared/keyword-gate/settings.mjs';
import {validateAdUnitCode} from '../../shared/gam/ad-unit-code.mjs';
import {normalizeLazy} from '../runtime-next/position-settings.mjs';

const record=value=>value&&typeof value==='object'&&!Array.isArray(value);
const blocked=new Set(['__proto__','prototype','constructor']);
const finite=(value,fallback,min,max,label)=>{
  const result=value===undefined||value===null?fallback:Number(value);
  if(!Number.isFinite(result)||result<min||result>max)throw Error(`${label} must be between ${min} and ${max}.`);
  return result;
};
function merge(...values){const result={};for(const value of values)if(record(value))for(const [key,item]of Object.entries(value)){if(blocked.has(key))throw Error('Unsafe configuration key.');result[key]=record(item)?merge(result[key],item):item;}return result;}
function bool(value,fallback,label){if(value===undefined||value===null)return fallback;if(typeof value!=='boolean')throw Error(`${label} must be boolean.`);return value;}

/** Explicit pilot boundary. Dormant partner/account data is retained in the saved snapshot. */
export function validateManagedDisplayConfig(config,takeOver={enabled:false},units){
  if(!record(config))throw Error('Managed display needs a saved site configuration.');
  if(config.enablePrebid!==false)throw Error('Managed display 3.34.0 supports GAM/AdX only. Turn Prebid off explicitly before generating.');
  const runtime=config.runtimeControls??{};
  if(!record(runtime))throw Error('Invalid runtime controls.');
  if(takeOver?.enabled||runtime.takeOver?.enabled||Object.keys(runtime.adPositions??{}).length)throw Error('Managed display 3.34.0 does not support TakeOver or special ad positions.');
  if(runtime.sticky?.bottomAdUnitId||runtime.sticky?.topAdUnitId||runtime.sticky?.allowClosePortal)throw Error('Managed display 3.34.0 supports ordinary in-page display positions, not Sticky.');
  for(const [id,setting]of Object.entries(runtime.outstream?.units??{})){
    if(setting?.format&&setting.format!=='banner'&&(!units||units.some(unit=>unit.code===id&&unit.enabled===1&&unit.type!=='DRAFT')))throw Error('Managed display 3.34.0 does not support saved Outstream or video positions.');
  }
  for(const key of ['bidCache','bidViewability','dynamicFloors','bidderRules','contextualSignals','interstitialRules']){
    if(runtime[key]?.enabled===true)throw Error(`Managed display 3.34.0 does not support active ${key} settings.`);
  }
  for(const key of ['contextualSignals','interstitialRules'])if(config[key]?.enabled===true)throw Error(`Managed display 3.34.0 does not support active ${key} settings.`);
  if(config.adaptiveAuctionTimeout?.enabled===true)throw Error('Managed display 3.34.0 does not support adaptive Prebid auction timeouts.');
  if(runtime.deals?.entries?.some(row=>row.enabled===true))throw Error('Managed display 3.34.0 does not support active Prebid Deals.');
  for(const value of Object.values(runtime.placementSignals?.units??{})){
    if(value&&(value.pos&&value.pos!==0||value.gpid||Object.keys(value.devices??{}).length))throw Error('Managed display 3.34.0 does not support active OpenRTB placement signals.');
  }
  if(runtime.consent?.mode&&runtime.consent.mode!=='cmp')throw Error('Managed display preserves CMP authority; another consent mode is unsupported.');
  normalizeKeywordGate(runtime.keywordGate);
  const format=runtime.integrationKitFormat??'both';
  if(!['html','react','both'].includes(format))throw Error('Choose HTML, React or Both for the integration kit.');
  return format;
}

export function normalizeRefresh(rules,unit){
  const rule=merge(rules.__DEFAULT__,rules[unit.type==='ATF'?'__ATF__':'__BTF__'],rules[unit.id]);
  const value=record(rule.refresh)?rule.refresh:{};
  const base=record(rules.__DEFAULT__?.refresh)?rules.__DEFAULT__.refresh:record(rules.__ATF__?.refresh)?rules.__ATF__.refresh:{};
  const schedule=record(value.schedule)?value.schedule:{};
  const mode=schedule.mode??'fixed';
  if(!['fixed','firstThenFixed','percentage','sequence'].includes(mode))throw Error('Unsupported refresh schedule.');
  const sequence=schedule.sequenceSeconds??[];
  if(!Array.isArray(sequence)||sequence.length>100||mode==='sequence'&&!sequence.length)throw Error('Refresh sequence needs 1–100 intervals.');
  const interval=finite(value.minSeconds,finite(base.minSeconds,30,1,7200,'Global refresh interval'),1,7200,'Refresh interval');
  return {
    enabled:bool(value.enabled,true,'Refresh enabled'),
    minSeconds:interval,minViewPct:finite(value.minViewPct,finite(base.minViewPct,50,0,100,'Global refresh visibility'),0,100,'Refresh visibility'),
    exitViewPct:finite(value.exitViewPct,finite(base.exitViewPct,10,0,100,'Global exit visibility'),0,100,'Exit visibility'),
    accumulateViewTime:bool(value.accumulateViewTime,true,'Accumulate view time'),
    minGapSeconds:finite(value.minGapSeconds,0,0,7200,'Refresh wall-clock gap'),
    maxRefreshes:finite(value.maxRefreshes,finite(base.maxRefreshes,20,0,1000,'Global refresh cap'),0,1000,'Refresh cap'),
    requirePreviousViewable:bool(value.requirePreviousViewable,false,'Previous-viewable requirement'),
    checkEveryMs:finite(value.checkEveryMs,5000,100,60000,'Refresh check interval'),
    schedule:{mode,fixedSeconds:finite(schedule.fixedSeconds,interval,1,7200,'Fixed refresh interval'),
      firstSeconds:finite(schedule.firstSeconds,interval,1,7200,'First refresh interval'),nextSeconds:finite(schedule.nextSeconds,interval,1,7200,'Next refresh interval'),
      growthPercent:finite(schedule.growthPercent,0,0,1000,'Refresh growth'),maxSeconds:finite(schedule.maxSeconds,120,1,7200,'Maximum refresh interval'),
      sequenceSeconds:sequence.map(n=>finite(n,30,1,7200,'Refresh sequence interval')),repeatLast:bool(schedule.repeatLast,true,'Repeat last refresh interval')},
  };
}

export function managedDisplayConfiguration(input){
  const core=input.core,options=input.options;
  if(!core||!options||core.generatorProfileId!=='ad-runtime-3.34.0'||options.enablePrebid!==false)throw Error('Select the explicit GAM-only managed display 3.34.0 runtime.');
  if(options.takeOver?.enabled||options.sticky?.bottomAdUnitId||options.sticky?.topAdUnitId||input.overlay||input.outstream?.disabledRefreshCodes?.length)throw Error('Managed display 3.34.0 supports ordinary display only.');
  if(Object.keys(input.conditionalUnits??{}).length)throw Error('Conditional size-map rules are not part of the managed display pilot.');
  if(typeof core.gamPath!=='string'||core.gamPath.length>1024||!/^\/[^\u0000-\u0020?#]+\/$/.test(core.gamPath)||core.gamPath.includes('//'))throw Error('A complete GAM path is required.');
  if(!Array.isArray(core.explicitUnits)||!core.explicitUnits.length||core.explicitUnits.length>200)throw Error('Managed display supports 1–200 configured positions.');
  const ids=new Set();
  const units=core.explicitUnits.map(unit=>{
    if(validateAdUnitCode(unit.id).length||ids.has(unit.id))throw Error('Configured position IDs must be unique GAM codes.');ids.add(unit.id);
    if(!['ATF','BTF'].includes(unit.type)||unit.formats?.some(format=>format!=='banner')||unit.video||unit.native)throw Error('Managed display supports banner DISPLAY positions only.');
    const sizeMap=core.sizeMapsRaw[unit.sizeMapName];
    if(!Array.isArray(sizeMap)||!sizeMap.length)throw Error(`${unit.id} needs a responsive size map.`);
    const effective=merge(core.adUnitRules?.__DEFAULT__,core.adUnitRules?.[unit.type==='ATF'?'__ATF__':'__BTF__'],core.adUnitRules?.[unit.id]);
    return {id:unit.id,type:unit.type,sizes:structuredClone(unit.sizes),sizeMap:structuredClone(sizeMap),
      cmpTimeoutMs:finite(effective.cmpTimeout,core.maxCmpTimeout??1500,100,30000,'Position CMP observation budget'),
      refresh:normalizeRefresh(core.adUnitRules??{},unit),lazy:structuredClone(input.lazyRules?.[unit.id]??{enabled:unit.type==='BTF',fetchMarginPx:500,renderMarginPx:200})};
  });
  return {schemaVersion:1,protocol:'managed-display-v1',runtimeVersion:'3.34.0',siteId:core.siteId,gamPath:core.gamPath,
    cmpTimeoutMs:core.maxCmpTimeout??1500,units,keywordGate:normalizeKeywordGate(input.keywordGate)};
}

export function validateManagedDisplayInput(input){
  const value=structuredClone(input?.managedDisplay);
  if(!record(value)||value.schemaVersion!==1||value.protocol!=='managed-display-v1'||value.runtimeVersion!=='3.34.0')throw Error('Invalid managed display configuration.');
  if(input.options?.enablePrebid===true)throw Error('Managed display 3.34.0 is GAM-only.');
  if(typeof value.gamPath!=='string'||!/^\/[^\u0000-\u0020?#]+\/$/.test(value.gamPath)||value.gamPath.includes('//'))throw Error('A complete GAM path is required.');
  if(!Array.isArray(value.units)||!value.units.length||value.units.length>200)throw Error('Managed display supports 1–200 configured positions.');
  value.cmpTimeoutMs=finite(value.cmpTimeoutMs,1500,100,30000,'CMP observation budget');
  const seen=new Set();
  for(const unit of value.units){
    if(!record(unit)||validateAdUnitCode(unit.id).length||seen.has(unit.id))throw Error('Managed position IDs must be unique GAM codes.');seen.add(unit.id);
    if(!['ATF','BTF'].includes(unit.type))throw Error('Managed display supports ordinary DISPLAY only.');
    if(!Array.isArray(unit.sizeMap)||!unit.sizeMap.length)throw Error('A responsive size map is required.');
    for(const row of unit.sizeMap){
      if(!Array.isArray(row.viewport)||row.viewport.length!==2||row.viewport.some(n=>!Number.isInteger(n)||n<0)||!Array.isArray(row.sizes))throw Error('Invalid responsive size-map row.');
      for(const size of row.sizes)if(size==='fluid'||!Array.isArray(size)||size.length!==2||size.some(n=>!Number.isInteger(n)||n<1||n>10000))throw Error('Managed display currently supports concrete numeric banner sizes.');
    }
    if(!Array.isArray(unit.sizes)||!unit.sizes.length||unit.sizes.some(size=>!Array.isArray(size)||size.length!==2||size.some(n=>!Number.isInteger(n)||n<1||n>10000)))throw Error('Configured numeric banner sizes are required.');
    if(!record(unit.refresh)||!record(unit.lazy))throw Error('Explicit refresh and lazy policies are required.');
    // Reuse the same validation for hand-built compiler fixtures, not only snapshots.
    unit.refresh=normalizeRefresh({[unit.id]:{refresh:unit.refresh}},unit);
    unit.lazy=normalizeLazy(unit.lazy);
    unit.cmpTimeoutMs=finite(unit.cmpTimeoutMs,value.cmpTimeoutMs,100,30000,'Position CMP observation budget');
  }
  normalizeKeywordGate(value.keywordGate);
  return value;
}
