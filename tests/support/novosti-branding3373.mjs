import {readFileSync} from 'node:fs';
export {NOVOSTI_STAMP,NOVOSTI_UNITS,NOVOSTI_MAPS} from './novosti-compatibility-fixture.mjs';
export const BRANDING_WIDTHS=Object.freeze([320,336,360,390,991,992,993,1024,1059,1060,1061,1599,1600,1899,1900,1920]);
export function brandingSnapshot(path=new URL('./novosti-branding3373/tessera-snapshot.json',import.meta.url)){
  return JSON.parse(readFileSync(path,'utf8'));
}
export function changedSnapshot(change){const snapshot=brandingSnapshot();change(snapshot);return snapshot;}
