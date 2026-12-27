/** Exact stored-package families; capabilities alone never admit extra files. */
import {isHtml341Runtime} from '../runtime-341/artifact-profile.mjs';
export function hasPublisherIntegration(runtime){
  return (isHtml341Runtime(runtime)||[['ad-runtime-3.40.1','3.40.1'],['ad-runtime-3.40.0','3.40.0'],['ad-runtime-3.39.0','3.39.0'],['ad-runtime-3.38.0','3.38.0'],['ad-runtime-3.37.0','3.37.0'],['ad-runtime-3.37.1','3.37.1'],['ad-runtime-3.37.2','3.37.2'],['ad-runtime-3.37.3','3.37.3'],['ad-runtime-3.37.4','3.37.4']]
    .some(([id,version])=>runtime?.runtimeId===id&&runtime?.runtimeVersion===version))
    && Array.isArray(runtime?.capabilities)&&runtime.capabilities.includes('publisher-compatibility');
}

/** Bind the exported mapping bytes to the public JSON used by the generator. */
export function publisherIntegrationCsv(bindings){
  if(!bindings||typeof bindings!=='object'||Array.isArray(bindings))throw Error('Invalid publisher mapping contract.');
  const quote=value=>'"'+String(value??'').replace(/"/g,'""')+'"';
  const rows=Object.entries(bindings).map(([id,row])=>{
    if(!row||typeof row!=='object'||Array.isArray(row)||row.domId!==id||
      !['code','domId','gamPath'].every(key=>typeof row[key]==='string'&&row[key].length>0)||
      !(row.position===null||typeof row.position==='string'))throw Error('Invalid publisher mapping contract.');
    return [row.code,row.domId,row.gamPath,row.position].map(quote).join(',');
  });
  return ['ad_unit,div_id,gam_path,position',...rows].join('\n')+'\n';
}
