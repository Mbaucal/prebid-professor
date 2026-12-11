import {parse} from 'acorn';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {runtimeReleaseHistory,assertRuntimeReleaseSource} from '../worker/runtime/runtime-release-history.mjs';

/** New standalone managed program, not a rewrite of the frozen legacy scanner. */
export const sourceFiles=[
  'worker/runtime-334/browser-runtime.mjs',
  'worker/runtime-334/configuration.mjs',
  'worker/runtime-334/snapshot.mjs',
  'worker/runtime-334/compiler.mjs',
  'worker/runtime-334/artifact-candidate.mjs',
  'worker/runtime-334/readme.mjs',
  'scripts/prepare-runtime334.mjs',
  'worker/runtime-3161/browser-readiness.mjs',
  'worker/runtime-325/browser-request-metrics.mjs',
  'worker/runtime-327/browser-page-request.mjs',
  'worker/runtime-327/contract.mjs',
  'worker/runtime/preview-snapshot.mjs',
  'worker/runtime/version-pin.mjs',
  'worker/runtime/artifact-minifier.mjs',
  'worker/runtime/prebid-artifact-check.mjs',
  'worker/runtime-next/position-settings.mjs',
  'worker/runtime-3191/identity.mjs',
  'shared/gam/ad-unit-code.mjs',
  'shared/keyword-gate/settings.mjs',
  'shared/runtime-branding/public-contract-v1.mjs',
  'shared/integration-kit/build.mjs',
  'shared/integration-kit/build.d.mts',
  'package-lock.json',
];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function runtime334Source(root){
  const components=[];
  for(const path of sourceFiles)components.push({path,sha256:hash(await readFile(resolve(root,path)))});
  components.sort((a,b)=>a.path.localeCompare(b.path,'en'));
  return {codeSha256:hash(JSON.stringify(components)),components};
}
function canonical(source,name,replacement=name){
  const body=parse(source,{ecmaVersion:'latest',sourceType:'module'}).body;
  const found=body.filter(node=>node.type==='ExportNamedDeclaration'&&node.declaration?.type==='FunctionDeclaration'&&node.declaration.id?.name===name);
  if(found.length!==1)throw Error(`Expected one canonical browser function ${name}.`);
  const node=found[0].declaration;
  let text=source.slice(node.start,node.id.start)+replacement+source.slice(node.id.end,node.end);
  if(name==='createTesseraReadiness'){
    // Retain the exact frozen TCF authority, discovery and delivery-of-listeners
    // deferral. Unused Prebid auction methods are outside this GAM-only pilot.
    const cutoff=node.body.body.find(item=>item.type==='FunctionDeclaration'&&item.id.name==='prebid');
    const returned=node.body.body.find(item=>item.type==='ReturnStatement');
    const snapshot=returned?.argument?.properties?.find(item=>item.key.name==='snapshot')?.value;
    if(!cutoff||!snapshot)throw Error('Frozen CMP authority boundaries changed.');
    text=`function ${replacement}(win, options) {${source.slice(node.body.start+1,cutoff.start)}\n discover();\n return {whenConsent:whenConsent,snapshot:${source.slice(snapshot.start,snapshot.end)}};\n}`;
  }
  parse(text,{ecmaVersion:2015});
  if(/tessera/i.test(text))throw Error('Managed public browser sources must use neutral names.');
  return text;
}
export async function prepareRuntime334(root,{browserOnly=false}={}){
  const browserSources={};
  for(const [name,path,original]of [
    ['createManagedDisplayRuntime','worker/runtime-334/browser-runtime.mjs','createManagedDisplayRuntime'],
    ['createManagedConsentAuthority','worker/runtime-3161/browser-readiness.mjs','createTesseraReadiness'],
    ['createManagedRequestMetrics','worker/runtime-325/browser-request-metrics.mjs','createTesseraRequestMetrics'],
    ['createGamPageRequestMarker','worker/runtime-327/browser-page-request.mjs','createGamPageRequestMarker'],
  ])browserSources[name]=canonical(await readFile(resolve(root,path),'utf8'),original,name);
  await mkdir(resolve(root,'.generated'),{recursive:true});
  await writeFile(resolve(root,'.generated/runtime-334-browser-source.mjs'),`export const browserSources=${JSON.stringify(browserSources)};\n`);
  if(browserOnly)return {browserOnly:true,functions:Object.keys(browserSources)};
  const {codeSha256,components}=await runtime334Source(root);
  const release=runtimeReleaseHistory.find(row=>row.id==='ad-runtime-3.34.0'&&row.version==='3.34.0');
  if(!release)throw Error('Register managed display 3.34.0 before building.');
  if(release.configSchemaVersion!==1||!release.capabilities?.includes('managed-display')||!release.capabilities.includes('keyword-gam-control'))throw Error('Managed display needs its explicit schema and capabilities.');
  assertRuntimeReleaseSource(codeSha256,release);
  const {id,version,configSchemaVersion,channel,capabilities}=release;
  await writeFile(resolve(root,'.generated/runtime-334-manifest.mjs'),`// Generated from verified versioned managed sources.\nexport const descriptor=${JSON.stringify({id,version,configSchemaVersion,channel,capabilities,codeSha256})};\nexport const sourceComponents=${JSON.stringify(components)};\n`);
  return {id,version,codeSha256,components:components.length};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  console.log(JSON.stringify(await prepareRuntime334(resolve('.'),{browserOnly:process.argv.includes('--browser-only')})));
}
