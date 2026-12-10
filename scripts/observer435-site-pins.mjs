/** Explicit same-version source pins for site-specific observer lifecycle builds. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {OBSERVER435_UPSTREAM,OBSERVER435_BEFORE,OBSERVER435_REPORTING_SOURCE,observer435Sha,observer435BuildDate} from './observer435-patch.mjs';

const pins=Object.freeze({
  '11.11.0':Object.freeze({
    version:'11.11.0',
    commit:'0f6ba177203d5f63e0a11453ed0c887fcf5efe33',
    lockSha256:'8207a5e5551ec1d02125276b412e1cb18db5ff305c2babbb8c68fc361b109b7b',
    before:Object.freeze({
      'creative/reporting.js':'a1cb0023df943fd3339f931b4ff39054bda6fb144fdd5e66d8f9a1a47b719a56',
      'creative/renderers/display/renderer.js':'dd3d5ad15c83d88db10c73c6591ebbcd0f9b4f52efdfe8908713431737830fbe',
      'creative/renderers/native/renderer.js':'4cee5cbe74bd0490cde500cbf677b9bb9820e8ecb902e0e7940626b8933ad1e4',
    }),
  }),
  '11.34.0':Object.freeze({...OBSERVER435_UPSTREAM,before:OBSERVER435_BEFORE}),
});

export function observer435BuildPin(version){
  assert(Object.hasOwn(pins,version),'Explicit observer build version must be 11.11.0 or 11.34.0.');
  return pins[version];
}

export function observer435SiteModules(profile,version){
  const pin=observer435BuildPin(version);
  assert(profile&&typeof profile==='object'&&!Array.isArray(profile),'Use an explicit Prebid module profile.');
  assert.equal(profile.version,pin.version,'The site profile must match the explicitly selected Prebid version. No implicit upgrade.');
  assert(Array.isArray(profile.modules)&&profile.modules.length>0&&profile.modules.length<=1000&&profile.modules.every(name=>typeof name==='string'&&/^[A-Za-z0-9][A-Za-z0-9_]{0,119}$/.test(name)),'Invalid explicit module list.');
  const modules=[...new Set(profile.modules)].sort();
  assert(modules.includes('consentManagementTcf')&&modules.includes('tcfControl'),'Keep native TCF consent modules in the reviewed build.');
  assert(!modules.includes('contextualAuditRtdProvider'),'Synthetic audit providers are not production candidates.');
  return modules;
}

export function observer435SitePatchedSource(name,source,version){
  const pin=observer435BuildPin(version);
  assert(Object.hasOwn(pin.before,name),`Unreviewed observer source path: ${name}`);
  assert.equal(typeof source,'string','Observer patch input must be exact UTF-8 source.');
  assert.equal(observer435Sha(source),pin.before[name],`Unexpected ${version} upstream source: ${name}`);
  if(name==='creative/reporting.js')return OBSERVER435_REPORTING_SOURCE;
  const before="  }, ['intervention']);",after="  }, ['intervention'], win.document);";
  assert.equal(source.split(before).length,2,`Ambiguous reporting call: ${name}`);
  return source.replace(before,after);
}

/** All source files are validated before the first write. */
export async function applyObserver435SitePatch(upstream,version){
  const pin=observer435BuildPin(version),changes=[];
  for(const [name,beforeSha256]of Object.entries(pin.before)){
    const source=await readFile(resolve(upstream,name),'utf8');
    const after=observer435SitePatchedSource(name,source,version);
    changes.push({name,after,beforeSha256,afterSha256:observer435Sha(after)});
  }
  for(const {name,after}of changes)await writeFile(resolve(upstream,name),after);
  return changes.map(({name,beforeSha256,afterSha256})=>({name,beforeSha256,afterSha256}));
}

/** Normalize only the date comment for an explicitly selected native version. */
export function normalizeObserver435SiteBanner(input,date,version){
  const pin=observer435BuildPin(version),buildDate=observer435BuildDate(date);
  const source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input);
  const prefix=`/* prebid.js v${pin.version}\nUpdated: `;
  assert(source.startsWith(prefix),'Unexpected upstream build banner for the selected version.');
  const upstreamBannerDate=observer435BuildDate(source.slice(prefix.length,prefix.length+10));
  assert(source.slice(prefix.length+10).startsWith('\nModules: '),'Unexpected upstream banner date line.');
  const normalized=prefix+buildDate+source.slice(prefix.length+10),bodyStart=source.indexOf('*/')+2;
  assert(bodyStart>1&&normalized.slice(bodyStart)===source.slice(bodyStart),'Banner normalization changed executable bytes.');
  return{bytes:Buffer.from(normalized),buildDate,upstreamBannerDate,executableBodySha256:observer435Sha(source.slice(bodyStart))};
}
