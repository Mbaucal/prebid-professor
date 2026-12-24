import {descriptor as previous} from '../../.generated/runtime-3371-manifest.mjs';
import {previewInput as previousInput,escapePublisherDomId} from '../runtime-3371/snapshot.mjs';
export {escapePublisherDomId,publisherStickyStyles} from '../runtime-3371/snapshot.mjs';

const preparedInputs=new WeakMap();
const billboards=new Set(['Billboard','Billboard2_Homepage','Billboard_3','Billboard_4','Billboard_5','Billboard_6','Billboard_7']);
const inText=new Set(['InText_1','InText_2','InText_3','InText_4','InText_5']);
const boxes=new Set(Array.from({length:12},(_,index)=>'P'+(index+1)));
const branding=new Set(['Branding_Left','Branding_Right']);

/** The saved site identity scopes this compatibility policy. Local/staging
 * documents may use another hostname; unrelated publishers never inherit it.
 */
export function novostiLayoutEnabled(snapshot,input){
  const domain=String(snapshot.site.domain??'').trim().toLowerCase();
  return input.publisherCompatibility.enabled===true
    && (domain==='novosti.rs'||domain==='www.novosti.rs')
    && snapshot.site.gam_path==='/34670701/novosti.rs/';
}

/** Apply only QA-01's minimum width, using validated active logical bindings.
 * No publisher class, actual width, minimum height or centering rule is changed.
 */
export function novostiZeroWidthStyles(input){
  const common=[],mobile=[],hideBranding=[],wideBranding=[];
  for(const binding of Object.values(input.publisherBindings)){
    if(binding.domId===input.options.sticky.bottomAdUnitId)continue;
    const selector=escapePublisherDomId(binding.domId)+'.wrapperAd';
    if(billboards.has(binding.code)||inText.has(binding.code))common.push('.bnr '+selector);
    else if(binding.code==='Citulje_P1')common.push('.obituary-slider '+selector);
    else if(boxes.has(binding.code))mobile.push('.bnr '+selector);
    else if(branding.has(binding.code)){
      hideBranding.push(selector);wideBranding.push('.big-banner '+selector);
    }
  }
  const rules=[];
  if(common.length)rules.push(common.join(',')+'{min-width:1px;}');
  if(mobile.length)rules.push('@media(max-width:991.98px){'+mobile.join(',')+'{min-width:1px;}}');
  if(hideBranding.length)rules.push('@media(max-width:1599.98px){'+hideBranding.join(',')+'{display:none;}}');
  if(wideBranding.length)rules.push('@media(min-width:1600px){'+wideBranding.join(',')+'{min-width:1px;}}');
  return rules.length?rules.join('\n')+'\n':'';
}

export function compilationInput3372(input){
  const prepared=preparedInputs.get(input);
  if(!prepared)throw Error('Publisher integration compiler requires its validated 3.37.2 snapshot.');
  return prepared;
}

export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main'){
  if(descriptor?.id!=='ad-runtime-3.37.2'||descriptor.version!=='3.37.2')throw Error('Select Publisher integration 3.37.2.');
  let inherited;
  try{inherited=previousInput(snapshot,previous,timestamp,takeOver,countryTarget);}
  catch(error){
    // These exact configuration messages describe this newly selected profile.
    if(error instanceof Error&&[
      'Publisher integration 3.37.1 requires GAM / AdX only. Disable Prebid explicitly.',
      'Publisher integration 3.37.1 supports Banner, Branding and Sticky. Disable TakeOver and Outstream for this profile.',
    ].includes(error.message))error.message=error.message.replace('3.37.1','3.37.2');
    throw error;
  }
  const enabled=novostiLayoutEnabled(snapshot,inherited),css=enabled?novostiZeroWidthStyles(inherited):'';
  // The inherited compiler keeps its validated private alias identity. Its
  // duplicate child styles receive the same escaped rules as the public export.
  if(css)inherited.conditionalCss+='\n/* Novosti existing zero-width containers. */\n'+css;
  const input={...inherited,core:{...inherited.core,generatorProfileId:descriptor.id},novostiLayout:{enabled,css}};
  preparedInputs.set(input,inherited);
  return input;
}
