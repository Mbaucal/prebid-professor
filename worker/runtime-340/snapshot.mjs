import {descriptor as parent} from '../../.generated/runtime-339-manifest.mjs';
import {previewInput as parentInput} from '../runtime-339/snapshot.mjs';
import {normalizeRevenue,resolveRevenue} from '../../shared/revenue-optimization/settings.mjs';
const prepared=new WeakMap();
export function parentSnapshot(snapshot){
  const config=JSON.parse(snapshot.config.config_json);
  const settings=config.runtimeControls?.revenueOptimization;
  const deviceRules=Object.values(settings?.scopes||{}).some(row=>row.all||row.desktop||row.mobile);
  const rules=snapshot.rules.map(row=>({...row}));
  // The parent compiler drops configurable lazy loading if no rules exist.
  // Enable its hooks only for opted-in sites, without changing the saved snapshot.
  if(deviceRules&&!rules.some(r=>JSON.parse(r.rule_json).lazy)&&
    !Object.values(config.advancedUnitRules||{}).some(r=>r.lazy)){
    const entry=rules.find(r=>r.rule_key==='__ATF__')||{rule_key:'__ATF__',rule_json:'{}'};
    entry.rule_json=JSON.stringify({...JSON.parse(entry.rule_json),lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0}});
    if(!rules.includes(entry))rules.push(entry);
  }
  if(config.runtimeControls) delete config.runtimeControls.revenueOptimization;
  return {...snapshot,rules,config:{...snapshot.config,config_json:JSON.stringify(config)}};
}
function validateRefresh(input,unit){
  const rules=input.core.adUnitRules, keys=['__DEFAULT__',unit.type==='ATF'?'__ATF__':'__BTF__',unit.id];
  const r={}, schedule={};
  for (const key of keys) {
    const v=rules[key]?.refresh;
    if(v){Object.assign(r,v);Object.assign(schedule,v.schedule);}
  }
  if (r.enabled===false || input.core.globalRefresh?.enabled===false) return;
  const base=r.minSeconds??30;
  const intervals=schedule.mode==='sequence'?schedule.sequenceSeconds:
    schedule.mode==='percentage'?[schedule.firstSeconds??base,schedule.maxSeconds??7200]:
    schedule.mode==='firstThenFixed'?[schedule.firstSeconds??base,schedule.nextSeconds??base]:[schedule.fixedSeconds??base];
  const fail=msg=>{throw Object.assign(Error('Revenue settings for '+unit.id+': '+msg),{status:422});};
  for (const [i,seconds] of (intervals||[base]).entries()) if(seconds<30) fail('refresh step '+(i+1)+' must be at least 30 seconds.');
  if (input.options.sticky.bottomAdUnitId===unit.id && (input.options.sticky.refreshSeconds??30)<30) fail('Sticky refresh must be at least 30 seconds.');
  if(r.exitViewPct!=null && r.minViewPct!=null && r.exitViewPct>=r.minViewPct) fail('Exit at must be below Enter at.');
}
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main'){
  if(descriptor?.version!=='3.40.0'||descriptor.id!=='ad-runtime-3.40.0')throw Error('Select GAM / AdX revenue optimization 3.40.0.');
  const config=JSON.parse(snapshot.config.config_json);
  if(config.enablePrebid!==false)throw Error('GAM / AdX 3.40.0 does not support Prebid.');
  const settings=normalizeRevenue(config.runtimeControls?.revenueOptimization,snapshot.units);
  const original=parentInput(parentSnapshot(snapshot),parent,timestamp,takeOver,countryTarget);
  const entries=original.core.explicitUnits.map(u=>{
    validateRefresh(original,u);
    const logical=original.publisherBindings[u.id]?.code??u.id;
    const policy=resolveRevenue(settings,logical,u.type);
    const base={};
    for (const key of ['__DEFAULT__',u.type==='ATF'?'__ATF__':'__BTF__',u.id])
      Object.assign(base,original.lazyRules?.[key]);
    for(const device of ['desktop','mobile']){
      const d=policy[device];
      if(u.id===original.options.sticky.bottomAdUnitId) policy[device]={};
      else if(d.adaptive && u.type==='BTF' && (d.maxPx??1000)<(d.distancePx??base.renderMarginPx??350))
        throw Object.assign(Error('Revenue settings for '+logical+': adaptive maximum must cover the base distance.'),{status:422});
    }
    return [u.id,policy];
  });
  const input={...original,core:{...original.core,generatorProfileId:descriptor.id},revenueOptimization:{...settings,units:Object.fromEntries(entries)}};
  prepared.set(input,{input:original,parent,descriptor});
  return input;
}
export function compilationInput340(input){
  const value=prepared.get(input);
  if(!value)throw Error('Revenue optimization 3.40.0 requires its validated snapshot.');
  return value;
}
