/** Fail closed unless the complete fork is reproduced from immutable canonical inputs. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {buildActiveCompiler,sha} from './build-active-compiler.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export async function verifyActiveCompiler(checkout=root,sourceRoot=checkout){
 const path=resolve(checkout,'vendor/terser-compatible-security');
 const manifest=JSON.parse(await readFile(resolve(path,'manifest.json'),'utf8'));
 const {bundle,manifest:rebuilt,licensesText}=await buildActiveCompiler(sourceRoot);
 assert.equal(await readFile(resolve(path,'LICENSES.txt'),'utf8'),licensesText,'Embedded dependency licenses changed');
 assert.deepEqual(manifest,rebuilt,'Fork attestation does not match reviewed canonical inputs and exact upstream patch');
 assert.equal(sha(await readFile(resolve(path,'index.mjs'))),manifest.bundleSha256);
 assert.deepEqual(await readFile(resolve(path,'index.mjs')),Buffer.from(bundle),'Fork is not reproducible');
 const {minify,minify_sync}=await import(pathToFileURL(resolve(path,'index.mjs')).href);
 assert.deepEqual(minify.__activeCompilerExecutor,manifest.executor,'Actual minify executor differs from attestation');
 assert.deepEqual(minify_sync.__activeCompilerExecutor,manifest.executor);
 assert(Object.isFrozen(minify.__activeCompilerExecutor));assert(Object.isFrozen(minify.__activeCompilerExecutor.base));
 const marker='SYNTHETIC_NONPRODUCTION_INPUT_MAP_SECRET';
 const map={version:3,sources:['source.js'],names:[],mappings:'AAAA',sourcesContent:[marker]};
 for(const includeSources of [undefined,false,true]){
  const options={sourceMap:{content:map,...(includeSources===undefined?{}:{includeSources})}};
  for(const fn of [minify,minify_sync]){const output=await fn('console.log(1);',options);assert.equal(output.map.includes(marker),includeSources===true,'Input map sourcesContent policy failed');}
 }
 return {executor:manifest.executor,bundleSha256:manifest.bundleSha256,sourceIdentitySha256:manifest.executor.sourceIdentitySha256,patchProof:'default/false exclude input sources; true retains explicit opt-in; async and sync'};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await verifyActiveCompiler(root,resolve(process.argv[2]??root)),null,2));
