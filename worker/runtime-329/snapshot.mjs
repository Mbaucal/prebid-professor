import {previewInput as previousInput} from '../runtime-328/snapshot.mjs';
import {normalizePlacementSignals,placementSignalsEntries} from '../../shared/placement-signals/settings-v1.mjs';

/** Read the new contract before handing a copy to the frozen older mapper. */
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main') {
  const config=JSON.parse(snapshot.config.config_json);
  const signals=normalizePlacementSignals(config.runtimeControls?.placementSignals,snapshot.units??[]);
  const inherited=structuredClone(snapshot),clean=JSON.parse(inherited.config.config_json);
  if(clean.runtimeControls)delete clean.runtimeControls.placementSignals;
  inherited.config.config_json=JSON.stringify(clean);
  const input=previousInput(inherited,descriptor,timestamp,takeOver,countryTarget);
  let path=String(input.core.gamPath??'').trim();
  if(path&&!path.startsWith('/'))path='/'+path;
  if(path&&!path.endsWith('/'))path+='/';
  const placements=input.core.explicitUnits.filter(unit=>unit.id!==input.overlay?.code).map(unit=>({code:unit.id,physicalId:unit.id,path:path+unit.id,suffix:false}));
  if(input.overlay){
    const code=String(input.options.takeover?.adUnitCode||input.overlay.code||'TakeOver').trim();
    placements.push({code:input.overlay.code,physicalId:'adsx-takeover-slot',path:code.startsWith('/')?code:path+code,suffix:false});
  }
  for(const placement of placements)placement.suffix=placements.filter(other=>other.path===placement.path).length>1;
  const reachable=new Set(placements.map(unit=>unit.code));
  input.placementSignals={schemaVersion:1,positions:placementSignalsEntries(signals).filter(row=>reachable.has(row.code)),placements};
  return input;
}
