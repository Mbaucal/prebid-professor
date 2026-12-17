import {readFileSync} from 'node:fs';
import {NOVOSTI_UNITS,NOVOSTI_MAPS,NOVOSTI_STAMP} from './novosti-compatibility-fixture.mjs';

export const ZERO_WIDTH_WIDTHS=Object.freeze([390,991,992,993,1024,1366,1599,1600,1920]);
export {NOVOSTI_UNITS,NOVOSTI_MAPS,NOVOSTI_STAMP};
export function zeroWidthSnapshot({siteId='novosti-zero-width-fixture',domain='novosti.rs',compatibility=true,units=null}={}){
  const snapshot=JSON.parse(readFileSync(new URL('./novosti-zero-width-reference3372/tessera-snapshot.json',import.meta.url),'utf8'));
  snapshot.site.id=siteId;snapshot.site.domain=domain;
  if(units){const names=new Set(units);snapshot.units=snapshot.units.filter(unit=>names.has(unit.code));
    snapshot.rules=snapshot.rules.filter(rule=>rule.rule_key.startsWith('__')||names.has(rule.rule_key));}
  const config=JSON.parse(snapshot.config.config_json);
  if(!compatibility)config.runtimeControls.publisherCompatibility.enabled=false;
  if(units){config.runtimeControls.publisherCompatibility.units=Object.fromEntries(Object.entries(config.runtimeControls.publisherCompatibility.units).filter(([code])=>units.includes(code)));
    if(!units.includes('Sticky'))config.runtimeControls.sticky.bottomAdUnitId='';}
  snapshot.config.config_json=JSON.stringify(config);return snapshot;
}
