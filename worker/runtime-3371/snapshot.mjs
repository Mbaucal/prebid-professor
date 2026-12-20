import {descriptor as parent} from '../../.generated/runtime-3303-manifest.mjs';
import {previewInput as parentInput} from '../runtime-3303/snapshot.mjs';
import {encodeSnapshot,decodeValue} from '../runtime-3191/identity.mjs';
import {stickyStyles} from '../runtime-3191/styles.mjs';
import {normalizePublisherCompatibility} from '../../shared/publisher-compatibility/settings.mjs';

const compiledInputs=new WeakMap();

/** DOM IDs have their own validated schema. They are not GAM inventory codes.
 * Self-contained ES2015: this same canonical helper is emitted for duplicate CSS.
 */
export function escapePublisherDomId(value) {
  var escaped='';
  for(var i=0;i<value.length;i++){
    var c=value[i],n=value.charCodeAt(i);
    if((i===0&&n>=48&&n<=57)||(i===1&&n>=48&&n<=57&&value[0]==='-'))escaped+='\\'+n.toString(16)+' ';
    else if(i===0&&c==='-'&&value.length===1)escaped+='\\-';
    else if(n>=128||/[A-Za-z0-9_-]/.test(c))escaped+=c;
    else escaped+='\\'+c;
  }
  return '#'+escaped;
}

export function publisherStickyStyles(domId) {
  if(!domId)return '';
  // This compiler-owned template never contains publisher text. Escape the DOM
  // selector independently instead of sending a DOM ID through GAM validation.
  return stickyStyles('AdPublisherStickyTemplate').replaceAll('#AdPublisherStickyTemplate',()=>escapePublisherDomId(domId));
}

function placeholderStyles(input) {
  const blocks=['/* Responsive reserved height from fixed Sizes; not a creative height limit. Sticky and TakeOver are excluded. */'];
  function rows(selector,map){
    blocks.push(`${selector}{min-height:0;}`);
    for(const row of [...map].sort((a,b)=>a.viewport[0]-b.viewport[0]||a.viewport[1]-b.viewport[1])){
      const [width,height]=row.viewport,reserved=Math.max(0,...row.sizes.filter(Array.isArray).map(size=>size[1]));
      const rule=`${selector}{min-height:${reserved}px;}`;
      const query=[width?`(min-width:${width}px)`:'',height?`(min-height:${height}px)`:''].filter(Boolean).join(' and ');
      blocks.push(query?`@media${query}{${rule}}`:rule);
    }
  }
  for(const unit of input.core.explicitUnits){
    if([input.options.sticky.bottomAdUnitId,input.overlay?.code].includes(unit.id))continue;
    const selector=escapePublisherDomId(unit.id),base=unit.sizeMapName;
    rows(selector,input.core.sizeMapsRaw[base]);
    const conditional=input.conditionalUnits[unit.id];
    for(const name of new Set([base,...(conditional?.maps||[]),...input.viewportMapNames.filter(name=>name.endsWith('_'+base))])){
      rows(`${selector}[data-ad-size-map="${input.viewportMapNames.indexOf(name)}"]`,input.core.sizeMapsRaw[name]);
    }
    blocks.push(`${selector}[data-ad-rule-map="disabled"]{min-height:0;}`);
  }
  return blocks.join('\n')+'\n';
}

/** Only a private WeakMap contains compiler sentinels; public files keep exact
 * logical GAM inventory and physical DOM identities in their respective fields.
 */
export function compilationInput3371(input) {
  const value=compiledInputs.get(input);
  if(!value)throw Error('Publisher integration compiler requires its validated 3.37.1 snapshot.');
  return value;
}

export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main') {
  if(descriptor?.id!=='ad-runtime-3.37.1'||descriptor.version!=='3.37.1')throw Error('Select Publisher integration 3.37.1.');
  const config=JSON.parse(snapshot.config.config_json);
  if(config.enablePrebid!==false)throw Error('Publisher integration 3.37.1 requires GAM / AdX only. Disable Prebid explicitly.');
  const compatibility=normalizePublisherCompatibility(config.runtimeControls?.publisherCompatibility,snapshot.units);
  // Validate the saved GAM codes before any physical DOM mapping. The temporary
  // aliases are collision-free against every publisher value in this snapshot.
  const encoded=encodeSnapshot(snapshot,takeOver),aliasedConfig=JSON.parse(encoded.snapshot.config.config_json);
  if(aliasedConfig.runtimeControls?.placementSignals?.units){
    aliasedConfig.runtimeControls.placementSignals.units=Object.fromEntries(Object.entries(aliasedConfig.runtimeControls.placementSignals.units)
      .map(([code,value])=>[encoded.forward.get(code)??code,value]));
    encoded.snapshot.config.config_json=JSON.stringify(aliasedConfig);
  }
  let aliased;
  try{aliased=parentInput(encoded.snapshot,parent,timestamp,encoded.takeOver,countryTarget);}
  catch(error){for(const [alias,code]of encoded.reverse)error.message=error.message.split(alias).join(code);throw error;}
  if(aliased.overlay||aliased.options.takeOver?.enabled||aliased.outstream.disabledRefreshCodes.length)throw Error('Publisher integration 3.37.1 supports Banner, Branding and Sticky. Disable TakeOver and Outstream for this profile.');
  const reverse=new Map([...encoded.reverse].map(([alias,code])=>[alias,compatibility.enabled?compatibility.units[code]?.domId||code:code]));
  const input=decodeValue(aliased,reverse);
  input.core.generatorProfileId=descriptor.id;
  input.publisherCompatibility=compatibility;
  input.publisherBindings=Object.fromEntries(snapshot.units.filter(unit=>unit.enabled===1&&unit.type!=='DRAFT').map(unit=>{
    const mapping=compatibility.enabled?compatibility.units[unit.code]??{}:{},domId=mapping.domId||unit.code;
    return [domId,{code:unit.code,domId,gamPath:mapping.gamPath||snapshot.site.gam_path.replace(/\/?$/,'/')+(mapping.gamCode||unit.code),
      position:Object.hasOwn(mapping,'position')?mapping.position:compatibility.enabled&&compatibility.sendPosition?unit.code:null}];
  }));
  // Placement paths are composed data, not identifier literals. Set this owned
  // field explicitly so no alias path or physical DOM ID becomes GAM inventory.
  if(input.placementSignals)for(const placement of input.placementSignals.placements){
    const binding=input.publisherBindings[placement.code];if(binding)placement.path=binding.gamPath;
  }
  if(aliased.placementSignals)for(const placement of aliased.placementSignals.placements){
    const binding=input.publisherBindings[reverse.get(placement.code)??placement.code];if(binding)placement.path=binding.gamPath;
  }
  input.conditionalCss=placeholderStyles(input);
  if(JSON.stringify(input).includes(encoded.prefix))throw Error('Private publisher compiler identifier escaped the public snapshot.');
  compiledInputs.set(input,{aliased,reverse,prefix:encoded.prefix});
  return input;
}
