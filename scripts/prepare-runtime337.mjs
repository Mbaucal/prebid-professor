import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {sourceFiles as parentFiles,MODULE_SHA256} from './prepare-runtime3303.mjs';
import {runtimeReleaseHistory,assertRuntimeReleaseSource} from '../worker/runtime/runtime-release-history.mjs';
export const sourceFiles=[...parentFiles,
  'shared/publisher-compatibility/settings.mjs','shared/publisher-compatibility/settings.d.mts',
  'worker/runtime-337/snapshot.mjs','worker/runtime-337/compiler.mjs','worker/runtime-337/browser-publisher.mjs',
  'worker/runtime-337/artifact-candidate.mjs','worker/runtime-337/settings-guard.mjs','worker/runtime-337/prebid-requirements.mjs',
  'scripts/prepare-runtime337.mjs'];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function runtime337Source(root){
  const components=[{path:'reference391.mjs',sha256:MODULE_SHA256}];
  for(const path of sourceFiles)components.push({path,sha256:hash(await readFile(resolve(root,path)))});
  components.sort((a,b)=>a.path.localeCompare(b.path,'en'));
  return {codeSha256:hash(JSON.stringify(components)),components};
}
export async function prepareRuntime337(root){
  const {codeSha256,components}=await runtime337Source(root);
  const release=runtimeReleaseHistory.find(row=>row.id==='ad-runtime-3.37.0'&&row.version==='3.37.0');
  if(!release)throw Error('Register Publisher integration 3.37.0 before building.');
  assertRuntimeReleaseSource(codeSha256,release);
  const {id,version,configSchemaVersion,channel,capabilities}=release;
  await writeFile(resolve(root,'.generated/runtime-337-manifest.mjs'),`// Generated from verified versioned sources.\nexport const descriptor=${JSON.stringify({id,version,configSchemaVersion,channel,capabilities,codeSha256})};\nexport const sourceComponents=${JSON.stringify(components)};\n`);
}
