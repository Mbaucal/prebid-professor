import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {sourceFiles as inheritedSourceFiles,MODULE_SHA256} from './prepare-runtime333.mjs';
import {runtimeReleaseHistory,assertRuntimeReleaseSource} from '../worker/runtime/runtime-release-history.mjs';

/** The inherited full engine is included literally; old source hashes never change. */
export const sourceFiles=[...new Set([...inheritedSourceFiles,
  'worker/runtime-335/browser-lifecycle.mjs','worker/runtime-335/compiler.mjs',
  'worker/runtime-335/keyword-parent-compiler.mjs','worker/runtime-335/snapshot.mjs',
  'worker/runtime-335/artifact-candidate.mjs','worker/runtime-335/prebid-requirements.mjs',
  'worker/runtime-335/settings-guard.mjs','worker/runtime-335/readme.mjs',
  'scripts/prepare-runtime335.mjs',
  'shared/integration-kit-v2/build.mjs','shared/integration-kit-v2/build.d.mts',
])];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function runtime335Source(root){
  const components=[{path:'reference391.mjs',sha256:MODULE_SHA256}];
  for(const path of sourceFiles)components.push({path,sha256:hash(await readFile(resolve(root,path)))});
  components.sort((a,b)=>a.path.localeCompare(b.path,'en'));
  return {codeSha256:hash(JSON.stringify(components)),components};
}
export async function prepareRuntime335(root){
  const {codeSha256,components}=await runtime335Source(root);
  const release=runtimeReleaseHistory.find(row=>row.id==='ad-runtime-3.35.0'&&row.version==='3.35.0');
  if(!release)throw Error('Register the reviewed full managed runtime 3.35.0 before building.');
  if(!['config-preview','managed-display','bid-cache','keyword-prebid-gate','keyword-gam-control'].every(value=>release.capabilities.includes(value)))throw Error('Full managed runtime capabilities are incomplete.');
  assertRuntimeReleaseSource(codeSha256,release);
  const {id,version,configSchemaVersion,channel,capabilities}=release;
  await mkdir(resolve(root,'.generated'),{recursive:true});
  await writeFile(resolve(root,'.generated/runtime-335-manifest.mjs'),`// Generated from exact immutable full managed sources.\nexport const descriptor=${JSON.stringify({id,version,configSchemaVersion,channel,capabilities,codeSha256})};\nexport const sourceComponents=${JSON.stringify(components)};\n`);
  return {id,version,codeSha256,components:components.length};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))console.log(JSON.stringify(await prepareRuntime335(resolve('.'))));
