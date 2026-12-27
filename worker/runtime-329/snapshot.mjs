import {previewInput as previousInput} from '../runtime-328/snapshot.mjs';
import {normalizePlacementSignals,placementSignalsEntries} from '../../shared/placement-signals/settings-v1.mjs';

/** Read the new contract before handing a copy to the frozen older mapper. */
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main') {
  const config=JSON.parse(snapshot.config.config_json);
  const signals=normalizePlacementSignals(config.runtimeControls?.placementSignals,snapshot.units??[]);
  const inherited=structuredClone(snapshot),clean=JSON.parse(inherited.config.config_json);
  if(clean.runtimeControls)delete clean.runtimeControls.placementSignals;
  inherited.config.config_json=JSON.stringify(clean);
  // Only this new runtime admits the standard parent,child MCM network prefix.
  // Older bridge validation remains frozen; its private copy sees a safe token.
  const rawPath=snapshot.site.gam_path;let compilerPath=null;
  if(typeof rawPath==='string'&&rawPath.includes(',')){
    if(rawPath.length>1024||!/^\/\d+,\d+\/[A-Za-z0-9_.:/-]*$/.test(rawPath)||!rawPath.endsWith('/')||rawPath.includes('//')||rawPath.includes('..'))throw Error('MCM GAM path must use /parentNetwork,childNetwork/ and a complete valid path ending with /.');
    let safe='/TesseraMcm329/';const original=JSON.stringify([snapshot,takeOver]);
    while(original.includes(safe))safe=safe.slice(0,-1)+'X/';
    compilerPath={safe,raw:rawPath};inherited.site.gam_path=safe;
  }
  let input;
  try{input=previousInput(inherited,descriptor,timestamp,takeOver,countryTarget);}
  catch(error){if(compilerPath)error.message=error.message.split(compilerPath.safe).join(compilerPath.raw);throw error;}
  if(compilerPath){
    input.core.gamPath=compilerPath.raw;
    if(input.options.takeOver?.codelessAdUnitPath?.startsWith(compilerPath.safe))input.options.takeOver.codelessAdUnitPath=compilerPath.raw+input.options.takeOver.codelessAdUnitPath.slice(compilerPath.safe.length);
    input.placementCompilerPath=compilerPath;
  }
  let path=String(input.core.gamPath??'').trim();
  if(path&&!path.startsWith('/'))path='/'+path;
  if(path&&!path.endsWith('/'))path+='/';
  const placements=input.core.explicitUnits.filter(unit=>unit.id!==input.overlay?.code).map(unit=>({code:unit.id,physicalId:unit.id,path:path+unit.id,suffix:false}));
  if(input.overlay){
    const code=String(input.options.takeOver?.adUnitCode||input.overlay.code||'TakeOver').trim();
    placements.push({code:input.overlay.code,physicalId:'adsx-takeover-slot',path:code.startsWith('/')?code:path+code,suffix:false});
  }
  for(const placement of placements)placement.suffix=placements.filter(other=>other.path===placement.path).length>1;
  const reachable=new Set(placements.map(unit=>unit.code));
  input.placementSignals={schemaVersion:1,positions:placementSignalsEntries(signals).filter(row=>reachable.has(row.code)),placements};
  return input;
}
