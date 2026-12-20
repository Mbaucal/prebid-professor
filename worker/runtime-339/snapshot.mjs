import {descriptor as parent} from '../../.generated/runtime-338-manifest.mjs';
import {previewInput as parentInput} from '../runtime-338/snapshot.mjs';
import {normalizeContainerLayoutSettings,legacyContainerLayoutControls} from '../../shared/container-layout/settings-v2.mjs';
import {normalizePublisherCompatibility,legacyPublisherCompatibility} from '../../shared/publisher-compatibility/settings-v2.mjs';
import {escapePublisherDomId} from '../runtime-3371/snapshot.mjs';
const prepared=new WeakMap();
export function hasReservationStyles(input){return input.core.explicitUnits.some(unit=>![input.options.sticky.bottomAdUnitId,input.overlay?.code].includes(unit.id));}
/** Reservations are a lowest-priority layer, never an override of authored CSS. */
export function placeholderStylesForInput(input){
  if(!hasReservationStyles(input))return input.conditionalCss;
  const blocks=['/* Responsive reservation fallback; authored publisher minimum heights take priority. */','@layer ad-runtime-reservations{'];
  function rows(selector,map){
    const scoped=':where('+selector+')';blocks.push(scoped+'{min-height:0;}');
    for(const row of [...map].sort((a,b)=>a.viewport[0]-b.viewport[0]||a.viewport[1]-b.viewport[1])){
      const [width,height]=row.viewport,reserved=Math.max(0,...row.sizes.filter(Array.isArray).map(size=>size[1]));
      const rule=scoped+'{min-height:'+reserved+'px;}',query=[width?'(min-width:'+width+'px)':'',height?'(min-height:'+height+'px)':''].filter(Boolean).join(' and ');
      blocks.push(query?'@media'+query+'{'+rule+'}':rule);
    }
  }
  for(const unit of input.core.explicitUnits){
    if([input.options.sticky.bottomAdUnitId,input.overlay?.code].includes(unit.id))continue;
    const selector=escapePublisherDomId(unit.id),base=unit.sizeMapName;rows(selector,input.core.sizeMapsRaw[base]);
    const conditional=input.conditionalUnits[unit.id];
    for(const name of new Set([base,...(conditional?.maps||[]),...input.viewportMapNames.filter(name=>name.endsWith('_'+base))]))rows(selector+'[data-ad-size-map="'+input.viewportMapNames.indexOf(name)+'"]',input.core.sizeMapsRaw[name]);
    blocks.push(':where('+selector+'[data-ad-rule-map="disabled"]){min-height:0;}');
  }
  return blocks.join('\n')+'\n}\n';
}
export function parentSnapshot(snapshot){
  const config=JSON.parse(snapshot.config.config_json);
  if(config.runtimeControls){
    config.runtimeControls=legacyContainerLayoutControls(config.runtimeControls);
    if(config.runtimeControls.publisherCompatibility)config.runtimeControls.publisherCompatibility=legacyPublisherCompatibility(config.runtimeControls.publisherCompatibility);
  }
  return {...snapshot,config:{...snapshot.config,config_json:JSON.stringify(config)}};
}
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main'){
  if(descriptor?.version!=='3.39.0'||descriptor.id!=='ad-runtime-3.39.0')throw Error('Select GAM / AdX layout and tags 3.39.0.');
  const config=JSON.parse(snapshot.config.config_json);
  if(config.enablePrebid!==false)throw Error('GAM / AdX layout and tags 3.39.0 does not support Prebid.');
  const layout=normalizeContainerLayoutSettings(config.runtimeControls,snapshot.units),publisher=normalizePublisherCompatibility(config.runtimeControls?.publisherCompatibility,snapshot.units);
  const original=parentInput(parentSnapshot(snapshot),parent,timestamp,takeOver,countryTarget);
  const input={...original,core:{...original.core,generatorProfileId:descriptor.id},...layout,publisherCompatibility:publisher};
  input.conditionalCss=placeholderStylesForInput(input);
  prepared.set(input,{input:original,parent,descriptor});return input;
}
export function compilationInput339(input){const value=prepared.get(input);if(!value)throw Error('Runtime 3.39.0 requires its validated snapshot.');return value;}
