import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {runtimeReleaseHistory,assertRuntimeReleaseSource} from '../worker/runtime/runtime-release-history.mjs';
import {exportedBrowserFunction} from './prepare-runtime3251.mjs';
import {MODULE_SHA256,sourceFiles as inheritedFiles} from './prepare-runtime328.mjs';
export {MODULE_SHA256};
export const sourceFiles=[...inheritedFiles,
  'shared/placement-signals/settings-v1.mjs',
  'shared/placement-signals/settings-v1.d.mts',
  'worker/runtime-329/browser-placement-signals.mjs',
  'worker/runtime-329/browser-bid-cache.mjs',
  'worker/runtime-329/snapshot.mjs',
  'worker/runtime-329/compiler.mjs',
  'worker/runtime-329/compatibility.mjs',
  'worker/runtime-329/settings-guard.mjs',
  'worker/runtime-329/artifact-candidate.mjs',
  'worker/runtime-329/readme.mjs',
  'scripts/prepare-runtime329.mjs',
];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function runtime329Source(root){
  const components=[{path:'reference391.mjs',sha256:MODULE_SHA256}];
  for(const path of sourceFiles)components.push({path,sha256:hash(await readFile(resolve(root,path)))});
  components.sort((a,b)=>a.path.localeCompare(b.path,'en'));
  return {codeSha256:hash(JSON.stringify(components)),components};
}
export async function prepareRuntime329(root){
  const {codeSha256,components}=await runtime329Source(root);
  const release=runtimeReleaseHistory.find(row=>row.id==='tessera-3.29.0'&&row.version==='3.29.0');
  if(!release)throw Error('Register Tessera 3.29.0 before building.');
  assertRuntimeReleaseSource(codeSha256,release);
  const browserSources={};
  for(const [path,name] of [['browser-placement-signals.mjs','createTesseraPlacementSignals'],['browser-bid-cache.mjs','createTesseraBidCache']])browserSources[name]=exportedBrowserFunction(await readFile(resolve(root,'worker/runtime-329',path),'utf8'),name);
  await writeFile(resolve(root,'.generated/runtime-329-browser-source.mjs'),`export const browserSources=${JSON.stringify(browserSources)};\n`);
  const {id,version,configSchemaVersion,channel,capabilities}=release;
  await writeFile(resolve(root,'.generated/runtime-329-manifest.mjs'),`// Generated from verified versioned sources.\nexport const descriptor=${JSON.stringify({id,version,configSchemaVersion,channel,capabilities,codeSha256})};\nexport const sourceComponents=${JSON.stringify(components)};\n`);
}
