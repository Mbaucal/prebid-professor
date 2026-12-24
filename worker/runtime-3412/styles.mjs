import {placeholderStylesForInput} from '../runtime-339/snapshot.mjs';
import {publisherStickyStyles} from '../runtime-3371/snapshot.mjs';

/** Presentation selectors use authored D, independently of policy L/native N. */
export function reservationStyles3412(input){
 const dom=code=>input.publisherBindings[code]?.domId||code;
 return placeholderStylesForInput({...input,core:{...input.core,explicitUnits:input.core.explicitUnits.map(unit=>({...unit,id:dom(unit.id)}))},
  options:{...input.options,sticky:{...input.options.sticky,bottomAdUnitId:dom(input.options.sticky.bottomAdUnitId)}},overlay:input.overlay?{...input.overlay,code:dom(input.overlay.code)}:null,
  conditionalUnits:Object.fromEntries(Object.entries(input.conditionalUnits).map(([code,settings])=>[dom(code),settings]))});
}
export function stickyStyles3412(input){
 const code=input.options.sticky.bottomAdUnitId,dom=input.publisherBindings[code]?.domId||code;
 const css=publisherStickyStyles(dom);
 return input.layoutPolicies[code]?.centering==='publisher-css'?css.replace('display:flex;justify-content:center;align-items:flex-start','display:flex;align-items:flex-start'):css;
}
