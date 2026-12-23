import {descriptor as gamDescriptor} from '../../.generated/runtime-3401-manifest.mjs';
import {descriptor as nativeDescriptor} from '../../.generated/runtime-333-manifest.mjs';
import {previewInput as gamInput} from '../runtime-3401/snapshot.mjs';
import {previewInput as nativeInput} from '../runtime-333/snapshot.mjs';
import {normalizeKeywordGate} from '../../shared/keyword-gate/settings.mjs';
import {normalizeBidViewability} from '../../shared/bid-viewability/settings.mjs';
import {normalizeDynamicFloors} from '../../shared/dynamic-floors/settings.mjs';
import {normalizeConsentLifecycleSettings} from '../../shared/consent-lifecycle/settings.mjs';
import {normalizeContainerLayoutSettings} from '../../shared/container-layout/settings-v2.mjs';
import {normalizePublisherCompatibility} from '../../shared/publisher-compatibility/settings-v2.mjs';
import {normalizeRevenue,resolveRevenue} from '../../shared/revenue-optimization/settings.mjs';
import {normalizeAdaptiveTimeout} from '../../shared/auction-timeout/settings.mjs';
import {parentSnapshot as revenueParentSnapshot} from '../runtime-340/snapshot.mjs';
import {prepareInactive3412,normalizeInactiveOutstream3412} from './inactive.mjs';
import {normalizeBidderRules} from '../../shared/bidder-rules/settings.mjs';
import {normalizeContextualSignals} from '../../shared/contextual-signals/settings.mjs';
import {savedBidCache} from '../runtime-323/snapshot.mjs';

const prepared=new WeakMap();
function hasCountryRule3412(snapshot,config){
 const mappings=new Map((snapshot.rules??[]).map(row=>[row.rule_key,JSON.parse(row.rule_json)?.conditionalMappings]));
 for(const [key,rule]of Object.entries(config.advancedUnitRules??{}))if(rule&&Object.hasOwn(rule,'conditionalMappings'))mappings.set(key,rule.conditionalMappings);
 return [...mappings.values()].some(rules=>Array.isArray(rules)&&rules.some(rule=>rule?.enabled!==false&&rule?.conditions?.some(condition=>typeof condition?.key==='string'&&condition.key.trim()==='geo_country')));
}
/** Saved intent is validated before an independent, private effective projection. */
function effectiveSnapshot(snapshot,enabled){
  const copy=structuredClone(snapshot),config=JSON.parse(copy.config.config_json),controls=config.runtimeControls??{};
  normalizeKeywordGate(controls.keywordGate);
  normalizeBidViewability(controls.bidViewability);
  normalizeDynamicFloors(controls.dynamicFloors);
  normalizeBidderRules(controls.bidderRules);normalizeContextualSignals(controls.contextualSignals);savedBidCache(config);
  const adaptiveTimeout=normalizeAdaptiveTimeout(config.adaptiveAuctionTimeout);
  const inactiveFormats=[];
  if(!enabled){
    normalizeInactiveOutstream3412(snapshot);
    if(config.adaptiveAuctionTimeout)config.adaptiveAuctionTimeout={...adaptiveTimeout,enabled:false};
    if(controls.keywordGate)controls.keywordGate={...controls.keywordGate,enabled:false};
    if(controls.bidViewability)controls.bidViewability={enabled:false,firePixels:false};
    if(controls.dynamicFloors)controls.dynamicFloors={...controls.dynamicFloors,enabled:false};
    // These saved values are still parsed by the inherited normalizers. Only
    // their effective demand switch changes, never the requested snapshot.
    for(const key of ['floors','currencyConversion','schain'])if(controls[key])controls[key]={...controls[key],enabled:false};
    if(controls.bidderRules)controls.bidderRules={...controls.bidderRules,enabled:false};
    // A pure native-video placement has no independent Google video path. A
    // mixed placement keeps its saved GAM banner inventory and size maps.
    for(const[code,row]of Object.entries(controls.outstream?.units??{}))if(row?.format==='outstream')inactiveFormats.push(code);
    if(controls.outstream)controls.outstream={schemaVersion:1,units:{}};
    copy.units=copy.units.map(unit=>inactiveFormats.includes(unit.code)?{...unit,enabled:0}:unit);
  }
  config.runtimeControls=controls;
  copy.config.config_json=JSON.stringify(config);
  return {snapshot:copy,config,inactiveFormats:inactiveFormats.sort()};
}
function nativeSnapshot(snapshot){
  const copy=revenueParentSnapshot(structuredClone(snapshot)),config=JSON.parse(copy.config.config_json);
  if(config.runtimeControls)for(const key of ['consentLifecycle','revenueOptimization','publisherCompatibility','containerRecovery','layoutPolicies'])delete config.runtimeControls[key];
  copy.config.config_json=JSON.stringify(config);
  return copy;
}
function revenueEntries3412(input,settings){
 return Object.fromEntries(input.core.explicitUnits.map(unit=>{
  const policy=resolveRevenue(settings,unit.id,unit.type),base={};
  for(const key of ['__DEFAULT__',unit.type==='ATF'?'__ATF__':'__BTF__',unit.id])Object.assign(base,input.lazyRules?.[key]);
  for(const device of ['desktop','mobile']){
   const rule=policy[device];
   if(unit.id===input.options.sticky.bottomAdUnitId)policy[device]={};
   else if(rule.adaptive&&unit.type==='BTF'&&(rule.maxPx??1000)<(rule.distancePx??base.renderMarginPx??350))throw Object.assign(Error('Revenue settings for '+unit.id+': adaptive maximum must cover the base distance.'),{status:422});
  }
  if(unit.id!==input.overlay?.code&&!input.outstream.disabledRefreshCodes.includes(unit.id)){
   const refresh={},schedule={};
   for(const key of ['__DEFAULT__',unit.type==='ATF'?'__ATF__':'__BTF__',unit.id]){const rule=input.core.adUnitRules[key]?.refresh;if(rule){Object.assign(refresh,rule);Object.assign(schedule,rule.schedule);}}
   if(refresh.enabled!==false&&input.core.globalRefresh?.enabled!==false){
    const baseSeconds=refresh.minSeconds??30,intervals=schedule.mode==='sequence'?schedule.sequenceSeconds:schedule.mode==='percentage'?[schedule.firstSeconds??baseSeconds,schedule.maxSeconds??7200]:schedule.mode==='firstThenFixed'?[schedule.firstSeconds??baseSeconds,schedule.nextSeconds??baseSeconds]:[schedule.fixedSeconds??baseSeconds];
    const fail=message=>{throw Object.assign(Error('Revenue settings for '+unit.id+': '+message),{status:422});};
    for(const [index,seconds]of(intervals||[baseSeconds]).entries())if(seconds<30)fail('refresh step '+(index+1)+' must be at least 30 seconds.');
    if(unit.id===input.options.sticky.bottomAdUnitId&&(input.options.sticky.refreshSeconds??30)<30)fail('Sticky refresh must be at least 30 seconds.');
    if(refresh.exitViewPct!=null&&refresh.minViewPct!=null&&refresh.exitViewPct>=refresh.minViewPct)fail('Exit at must be below Enter at.');
   }
  }
  return [unit.id,policy];
 }));
}
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main'){
  if(descriptor?.id!=='ad-runtime-3.41.2'||descriptor.version!=='3.41.2')throw Error('Select the explicit universal HTML runtime 3.41.2.');
  const requested=JSON.parse(snapshot.config.config_json);
  if(typeof requested.enablePrebid!=='boolean')throw Error('Select Prebid enabled or disabled explicitly.');
  const enabled=requested.enablePrebid,effective=effectiveSnapshot(snapshot,enabled),controls=requested.runtimeControls??{};
  const inactive=!enabled&&(snapshot.units??[]).some(unit=>unit.enabled===1&&unit.type!=='DRAFT')&&!effective.snapshot.units.some(unit=>unit.enabled===1&&unit.type!=='DRAFT');
  const extended=inactive||takeOver.enabled===true||Object.keys(controls.adPositions??{}).length>0||controls.takeOver?.enabled===true||hasCountryRule3412(snapshot,requested);
  const projection=enabled?'native':extended?'extended-gam':'gam-only';
  if(inactive){
    const input=prepareInactive3412(snapshot,descriptor,timestamp,takeOver,countryTarget);
    const mode=Object.freeze({schemaVersion:1,requestedPrebid:false,effectivePrebid:false,projection:'extended-gam',inactiveFormats:Object.freeze(input.inactiveFormats.slice())});
    prepared.set(input,{inactive:true,input:null,parent:null,snapshot:effective.snapshot,parentSnapshot:null,config:effective.config,mode,originalSnapshot:structuredClone(snapshot),descriptor,fingerprint:JSON.stringify(input)});
    return input;
  }
  const parent=projection==='gam-only'?gamDescriptor:nativeDescriptor;
  const parentSnapshot=projection==='gam-only'?effective.snapshot:nativeSnapshot(effective.snapshot);
  const original=(projection==='gam-only'?gamInput:nativeInput)(parentSnapshot,parent,timestamp,takeOver,countryTarget);
  const input={...original,core:{...original.core,generatorProfileId:descriptor.id}};
  if(projection!=='gam-only'){
    Object.assign(input,normalizeContainerLayoutSettings(controls,snapshot.units));
    input.publisherCompatibility=normalizePublisherCompatibility(controls.publisherCompatibility,snapshot.units);
    input.consentLifecycle=normalizeConsentLifecycleSettings(controls.consentLifecycle);
    const settings=normalizeRevenue(controls.revenueOptimization,snapshot.units);
    input.revenueOptimization={...settings,units:revenueEntries3412(input,settings)};
    input.publisherBindings=Object.fromEntries(input.core.explicitUnits.map(unit=>{
      const mapping=input.publisherCompatibility.enabled?input.publisherCompatibility.units[unit.id]??{}:{};
      const inheritedPath=unit.id===input.overlay?.code?input.placementSignals.placements.find(row=>row.code===unit.id)?.path:null;
      return [unit.id,{code:unit.id,domId:mapping.domId||unit.id,gamPath:mapping.gamPath||(mapping.gamCode?snapshot.site.gam_path.replace(/\/?$/,'/')+mapping.gamCode:inheritedPath||snapshot.site.gam_path.replace(/\/?$/,'/')+unit.id),position:Object.hasOwn(mapping,'position')?mapping.position:input.publisherCompatibility.enabled&&input.publisherCompatibility.sendPosition?unit.id:null}];
    }));
    if(!enabled&&!input.interstitialRules.usesGeo&&!Object.values(input.conditionalUnits).some(unit=>unit.usesGeo))input.countrySignal=null;
  }
  const mode=Object.freeze({schemaVersion:1,requestedPrebid:enabled,effectivePrebid:enabled,projection,inactiveFormats:Object.freeze(effective.inactiveFormats)});
  prepared.set(input,{input:original,parent,snapshot:effective.snapshot,parentSnapshot,config:effective.config,mode,originalSnapshot:structuredClone(snapshot),descriptor,fingerprint:JSON.stringify(input)});
  return input;
}
export function compilationInput3412(input){
  const value=prepared.get(input);
  if(!value||JSON.stringify(input)!==value.fingerprint)throw Error('Universal HTML 3.41.2 requires its unchanged validated snapshot.');
  return value;
}

/** Version affects only compiled contextual adapter compatibility; SDK proof stays separate. */
export function bindNativeVersion3412(input,version){
 const value=compilationInput3412(input);
 if(value.mode.effectivePrebid!==true||typeof version!=='string'||!/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?$/.test(version))throw Error('A native version is required for this projection.');
 input.contextualSignals.prebidVersion=version;value.input.contextualSignals.prebidVersion=version;value.fingerprint=JSON.stringify(input);
 return input;
}
