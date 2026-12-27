import {escapeCssId} from '../../shared/gam/ad-unit-code.mjs';

// A quoted CSS string must not reinterpret a publisher's literal ID as CSS.
const attributeValue=value=>String(value).replace(/[\\"\u0000-\u001f\u007f\u2028\u2029]/g,char=>`\\${char.charCodeAt(0).toString(16)} `);

/** The data selector also reserves layout before React's active-only ID lease. */
export function managedMinHeightCss(units){
  const rules=[];
  for(const unit of units){
    const selector=`${escapeCssId(unit.id)},[data-ad-position="${attributeValue(unit.id)}"]`;
    for(const row of unit.sizeMap){
      const heights=row.sizes.map(size=>size[1]);
      rules.push(`@media (min-width:${row.viewport[0]}px) and (min-height:${row.viewport[1]}px){${selector}{min-height:${heights.length?Math.max(...heights):0}px;}}`);
    }
  }
  return rules.join('\n')+'\n';
}
