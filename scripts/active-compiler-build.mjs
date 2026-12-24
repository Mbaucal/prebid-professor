/** Bind the active compiler's actual build inputs to the exact emitted Worker bytes. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,realpath,lstat,rm} from 'node:fs/promises';
import {resolve,relative,dirname,isAbsolute} from 'node:path';
import {verifyActiveCompiler} from './verify-active-compiler.mjs';

const VENDOR='vendor/terser-compatible-security';
export const ACTIVE_COMPILER_RECEIPT='.generated/active-compiler-evidence/vite-worker.json';
const hash=value=>createHash('sha256').update(value).digest('hex');
const normalize=value=>value.replaceAll('\\','/');
const legacy=id=>/(?:^|\/)node_modules\/terser(?:\/|$)/.test(normalize(id));
function within(root,path){const rel=relative(root,path);assert(rel&&!rel.startsWith('..')&&!isAbsolute(rel),'Compiler evidence path escaped checkout');return normalize(rel);}
async function checkedFile(root,path){
 const full=resolve(root,path);within(root,full);
 let cursor=root;for(const part of relative(root,full).split('/')){cursor=resolve(cursor,part);assert(!(await lstat(cursor)).isSymbolicLink(),'Compiler evidence path is a symlink: '+path);}
 assert.equal(await realpath(full),full,'Compiler evidence path escaped checkout');return readFile(full);
}
async function vendor(root){
 const manifestBytes=await checkedFile(root,VENDOR+'/manifest.json');const manifest=JSON.parse(manifestBytes);
 const bundle=await checkedFile(root,VENDOR+'/index.mjs');assert.equal(hash(bundle),manifest.bundleSha256,'Active compiler bundle differs from its attestation');
 assert(manifest.executor&&typeof manifest.executor==='object','Active compiler executor attestation missing');
 return {path:VENDOR+'/index.mjs',bundleSha256:hash(bundle),manifestSha256:hash(manifestBytes),executor:manifest.executor};
}
export async function activeCompilerFingerprint(root){return vendor(root);}
async function clearProofs(root,paths){
 // Validate every complete path before deleting any previous proof file.
 for(const path of paths){
  let cursor=resolve(root);assert.equal(await realpath(cursor),cursor,'Compiler output checkout is redirected');
  const parts=within(cursor,path).split('/');
  for(const [index,part] of parts.entries()){
   cursor=resolve(cursor,part);let entry;
   try{entry=await lstat(cursor);}catch(error){if(error.code==='ENOENT')break;throw error;}
   assert(!entry.isSymbolicLink(),'Compiler proof path is a symlink: '+cursor);
   assert(index===parts.length-1?entry.isFile():entry.isDirectory(),'Compiler proof path has an unexpected file type: '+cursor);
  }
 }
 for(const path of paths)await rm(path,{force:true});
}
/** An interrupted/empty Vite build must not leave a previous Worker proof valid. */
export async function clearViteCompilerEvidence(root){await clearProofs(root,[resolve(root,ACTIVE_COMPILER_RECEIPT)]);}
/** Remove only the fixed target's previous proof, so a successful no_bundle run cannot reuse it. */
export async function clearWranglerCompilerEvidence(root,target){
 const outputs=['.generated/toolchain-dry-run','.generated/test-workspace-dry-run','.generated/test-workspace-active-dry-run','.generated/test-worker-dry-run'];
 assert(outputs.includes(target.outputDir),'Unknown fixed compiler output target');
 const metafile=resolve(root,target.outputDir,'metafile.json'),receipt=resolve(root,target.outputDir,'active-compiler-receipt.json');
 assert.equal(resolve(root,target.metafilePath),metafile,'Unexpected compiler metafile path');
 assert.equal(resolve(root,target.receiptPath),receipt,'Unexpected compiler receipt path');
 await clearProofs(root,[metafile,receipt]);
}

async function localModules(root,ids){
 const modules=[];
 for(const id of [...new Set(ids)].sort()){
  assert(!legacy(id),'Unpatched historical Terser is reachable in the active Worker: '+id);
  if(id.startsWith('\0')||id.startsWith('virtual:')||id.startsWith('cloudflare:')||id.startsWith('node:'))continue;
  const path=id.split('?')[0];if(!isAbsolute(path))continue;
  const rel=within(root,path);modules.push({path:rel,sha256:hash(await checkedFile(root,rel))});
 }
 return modules;
}
async function writeReceipt(root,{label,receiptPath,ids,files,external=[],requireCompiler=true,metafile=null,expectedCompiler=null}){
 const compiler=await vendor(root);const modules=await localModules(root,ids);
 if(expectedCompiler)assert.deepEqual(compiler,expectedCompiler,'Active compiler changed during Worker compilation');
 assert(!external.some(id=>id==='terser'||id.startsWith('terser/')||legacy(id)),'Active Worker externalizes historical Terser');
 const used=modules.some(item=>item.path===compiler.path);
 assert.equal(used,requireCompiler,requireCompiler?'Active Worker did not use the attested compiler fork':'Bootstrap Worker unexpectedly includes a compiler');
 const outputs=[];for(const path of [...new Set(files)].sort()){outputs.push({path:within(root,resolve(root,path)),sha256:hash(await checkedFile(root,path))});}
 assert(outputs.length,'Active compiler evidence has no emitted Worker');
 assert.deepEqual(await vendor(root),compiler,'Active compiler changed while recording Worker compilation');
 const receipt={schema:1,label,requireCompiler,compiler,modules,external:[...new Set(external)].sort(),outputs,...(metafile?{metafile}: {})};
 await mkdir(dirname(resolve(root,receiptPath)),{recursive:true});await writeFile(resolve(root,receiptPath),JSON.stringify(receipt,null,2)+'\n');
 return receipt;
}
export async function verifyActiveCompilerBuild(root,receiptPath=ACTIVE_COMPILER_RECEIPT,{requireCompiler=true}={}){
 const receipt=JSON.parse(await checkedFile(root,receiptPath));assert.equal(receipt.schema,1,'Unsupported active compiler evidence');
 assert.equal(receipt.requireCompiler,requireCompiler,'Compiler requirement differs from the selected build target');
 if(receiptPath===ACTIVE_COMPILER_RECEIPT)assert(receipt.outputs.some(item=>item.path==='dist/prebid_professor/index.js'),'Production compiler receipt does not bind the deployed Worker entrypoint');
 assert.deepEqual(receipt.compiler,await vendor(root),'Active compiler attestation changed after Worker compilation');
 assert(receipt.outputs.length&&receipt.modules.length,'Incomplete active compiler build evidence');
 assert(!receipt.external.some(id=>id==='terser'||id.startsWith('terser/')||legacy(id)),'Historical Terser external in Worker');
 assert.equal(receipt.modules.some(item=>item.path===VENDOR+'/index.mjs'),receipt.requireCompiler,'Wrong compiler implementation in Worker evidence');
 for(const item of [...receipt.modules,...receipt.outputs]){assert(!legacy(item.path),'Historical Terser module in Worker evidence');assert.equal(hash(await checkedFile(root,item.path)),item.sha256,'Worker input/output changed since compiler provenance was recorded: '+item.path);}
 if(receipt.metafile)assert.equal(hash(await checkedFile(root,receipt.metafile.path)),receipt.metafile.sha256,'Wrangler module graph changed after compilation');
 return receipt;
}
/** Vite calls this once per environment. Only the application Worker requires a compiler. */
export function activeCompilerBuildPlugin(root){
 const compilers=new Map();
 return {name:'attested-active-compiler',apply:'build',enforce:'post',async buildStart(){await verifyActiveCompiler(root);compilers.set(this.environment?.name??'default',await vendor(root));},async writeBundle(options,bundle){
  const chunks=Object.values(bundle).filter(item=>item.type==='chunk');const ids=chunks.flatMap(chunk=>Object.keys(chunk.modules));
  const isWorker=ids.some(id=>normalize(id).includes('/worker/app-builtin-runtime-preview.ts'));
  if(!isWorker){assert(!ids.some(legacy),'Historical Terser unexpectedly entered a non-Worker bundle');return;}
  assert(options.dir,'Worker output directory missing');
  const expectedCompiler=compilers.get(this.environment?.name??'default');assert(expectedCompiler,'Active compiler was not verified before Vite compilation');
  await writeReceipt(root,{label:'vite-production-worker',receiptPath:ACTIVE_COMPILER_RECEIPT,ids,files:chunks.map(chunk=>resolve(options.dir,chunk.fileName)),expectedCompiler,external:chunks.flatMap(chunk=>[...chunk.imports,...chunk.dynamicImports]).filter(id=>id==='terser'||id.startsWith('terser/'))});
 }};
}
/** Wrangler's metafile describes actual esbuild inputs, rather than inferred imports or version strings. */
export async function recordWranglerCompilerBuild(root,{metafilePath,cwd,outputDir,receiptPath,requireCompiler=true,label,expectedCompiler=null}){
 const bytes=await checkedFile(root,metafilePath);const meta=JSON.parse(bytes);assert(meta.inputs&&meta.outputs,'Wrangler did not emit a module graph');
 const ids=Object.keys(meta.inputs).map(path=>isAbsolute(path)||/^[^/]+:/.test(path)?path:resolve(cwd,path));
 const executable=Object.entries(meta.outputs).filter(([path])=>/\.(?:mjs|js)$/.test(path));
 assert(executable.some(([,item])=>item.entryPoint),'Wrangler module graph has no executable Worker entrypoint');
 const files=executable.map(([path])=>isAbsolute(path)?path:resolve(cwd,path));
 assert(files.every(file=>file.startsWith(resolve(root,outputDir)+'/')),'Wrangler output escaped its fixed directory');
 const external=Object.values(meta.inputs).flatMap(item=>(item.imports??[]).filter(entry=>entry.external).map(entry=>entry.path));
 return writeReceipt(root,{label,receiptPath,ids,files,external,requireCompiler,expectedCompiler,metafile:{path:within(root,resolve(root,metafilePath)),sha256:hash(bytes)}});
}
