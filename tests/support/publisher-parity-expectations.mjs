import assert from 'node:assert/strict';

/** Expectations for the compiled/direct publisher parity fixture, from its normalized
 * public configuration. The HTML example deliberately preserves publisher
 * classes; a missing lazyAd class does not change a saved BTF/lazy policy.
 */
export function publisherParityExpectations(config, {width=1440,height=900,runtimeVersion='3.37.0'}={}) {
  assert(['3.37.0','3.37.1','3.37.2','3.37.3','3.37.4','3.38.0','3.39.0','3.40.0','3.40.1'].includes(runtimeVersion),'Unknown publisher parity runtime');
  assert.equal(config.core.generatorProfileId,`ad-runtime-${runtimeVersion}`);
  assert.equal(config.options.enablePrebid,false);
  const novostiLayout=['3.37.2','3.37.3'].includes(runtimeVersion)&&config.novostiLayout?.enabled===true;
  const rules=config.lazyRules??{},maps=config.core.sizeMapsRaw??{};
  const units=config.core.explicitUnits.map(unit=>{
    const type=String(unit.type).toUpperCase(),binding=config.publisherBindings[unit.id];
    assert(binding,`Missing public publisher binding ${unit.id}`);
    const rows=unit.sizeMapName?maps[unit.sizeMapName]:null;
    if(unit.sizeMapName)assert(Array.isArray(rows),`Missing publisher size map ${unit.sizeMapName}`);
    const row=rows&&[...rows].sort((a,b)=>b.viewport[0]-a.viewport[0]||b.viewport[1]-a.viewport[1])
      .find(row=>width>=row.viewport[0]&&height>=row.viewport[1]);
    const sizes=structuredClone(rows?row?.sizes??[]:unit.sizes??[]);
    const layers=[rules.__DEFAULT__,rules[type==='ATF'?'__ATF__':'__BTF__'],rules[unit.id]].filter(Boolean);
    const lazy=layers.length?Object.assign({},...layers).enabled!==false:type!=='ATF';
    return {id:unit.id,type,lazy,sizes,gamPath:binding.gamPath,position:binding.position,
      ...(novostiLayout?{logicalCode:binding.code}:{})};
  });
  const domIds=units.map(unit=>unit.id);
  assert.equal(new Set(domIds).size,domIds.length);
  const hiddenDomIds=novostiLayout&&width<1600?units.filter(unit=>['Branding_Left','Branding_Right'].includes(unit.logicalCode)).map(unit=>unit.id):[];
  const genericContainer=['3.37.4','3.38.0','3.39.0','3.40.0','3.40.1'].includes(runtimeVersion);
  const inactiveDomIds=genericContainer?units.filter(unit=>!unit.sizes.length).map(unit=>unit.id):[];
  return {schemaVersion:1,width,height,domIds,enabled:units.filter(unit=>unit.sizes.length&&!hiddenDomIds.includes(unit.id)).map(unit=>unit.id),
    eager:units.filter(unit=>unit.sizes.length&&!unit.lazy&&!hiddenDomIds.includes(unit.id)).map(unit=>unit.id),units,
    ...(genericContainer?{containerLayout:{inactiveDomIds,definedDomIds:domIds.filter(id=>!inactiveDomIds.includes(id))}}:{}),
    ...(novostiLayout?{novostiLayout:{hiddenDomIds,definedDomIds:domIds.filter(id=>!hiddenDomIds.includes(id))}}:{})};
}
