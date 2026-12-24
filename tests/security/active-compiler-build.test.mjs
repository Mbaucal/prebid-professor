import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {recordWranglerCompilerBuild,verifyActiveCompilerBuild,clearWranglerCompilerEvidence,clearViteCompilerEvidence,ACTIVE_COMPILER_RECEIPT} from '../../scripts/active-compiler-build.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function fixture(){
 const root=await mkdtemp(resolve(tmpdir(),'active-compiler-graph-'));const fork='vendor/terser-compatible-security/index.mjs';
 await mkdir(resolve(root,'vendor/terser-compatible-security'),{recursive:true});await mkdir(resolve(root,'build'));
 await writeFile(resolve(root,fork),'synthetic attested fork');await writeFile(resolve(root,'vendor/terser-compatible-security/manifest.json'),JSON.stringify({bundleSha256:sha('synthetic attested fork'),executor:{name:'synthetic compiler fixture'}}));
 await writeFile(resolve(root,'source.mjs'),'synthetic Worker input');await writeFile(resolve(root,'build/worker.js'),'synthetic compiled entrypoint');await writeFile(resolve(root,'build/shared.js'),'synthetic shared executable chunk');
 const meta={inputs:{[fork]:{imports:[]},'source.mjs':{imports:[]}},outputs:{'build/worker.js':{entryPoint:'source.mjs'},'build/shared.js':{}}};
 const target={metafilePath:'build/meta.json',cwd:root,outputDir:'build',receiptPath:'build/receipt.json',label:'synthetic module graph'};
 const save=()=>writeFile(resolve(root,'build/meta.json'),JSON.stringify(meta));await save();
 return {root,meta,target,save,close:()=>rm(root,{recursive:true,force:true})};
}
test('Wrangler receipt binds all executable chunks, actual module bytes and its exact metafile',async()=>{
 for(const changed of ['build/shared.js','build/worker.js','source.mjs','build/meta.json']){
  const f=await fixture();try{
   const recorded=await recordWranglerCompilerBuild(f.root,f.target);assert.equal(recorded.outputs.length,2);
   await verifyActiveCompilerBuild(f.root,f.target.receiptPath);
   await writeFile(resolve(f.root,changed),(await readFile(resolve(f.root,changed),'utf8'))+' changed');
   await assert.rejects(verifyActiveCompilerBuild(f.root,f.target.receiptPath),/changed since|module graph changed/);
  }finally{await f.close();}
 }
});
test('wrong compiler, legacy inputs, external Terser and graph paths outside checkout fail closed',async()=>{
 for(const mode of ['missing','legacy','external','escape','bootstrap']){
  const f=await fixture();try{
   if(mode==='missing')delete f.meta.inputs['vendor/terser-compatible-security/index.mjs'];
   if(mode==='legacy')f.meta.inputs['node_modules/terser/lib/minify.js']={imports:[]};
   if(mode==='external')f.meta.inputs['source.mjs'].imports=[{path:'terser',external:true}];
   if(mode==='escape')f.meta.inputs['../escaped-module.js']={imports:[]};
   if(mode==='bootstrap')f.target.requireCompiler=false;
   await f.save();await assert.rejects(recordWranglerCompilerBuild(f.root,f.target));
  }finally{await f.close();}
 }
});

test('stale proof cleanup rejects redirected parents and proof files before deleting anything',async()=>{
 for(const mode of ['generated-parent','target-directory','receipt-file']){
  const root=await mkdtemp(resolve(tmpdir(),'compiler-cleanup-root-')),external=await mkdtemp(resolve(tmpdir(),'compiler-cleanup-external-'));
  const target={outputDir:'.generated/toolchain-dry-run',metafilePath:'.generated/toolchain-dry-run/metafile.json',receiptPath:'.generated/toolchain-dry-run/active-compiler-receipt.json'};
  try{
   await writeFile(resolve(external,'metafile.json'),'external module proof');await writeFile(resolve(external,'active-compiler-receipt.json'),'external receipt');
   if(mode==='generated-parent')await symlink(external,resolve(root,'.generated'));
   else {
    await mkdir(resolve(root,'.generated'));
    if(mode==='target-directory')await symlink(external,resolve(root,target.outputDir));
    else {
     await mkdir(resolve(root,target.outputDir));await writeFile(resolve(root,target.metafilePath),'local module proof');
     await symlink(resolve(external,'active-compiler-receipt.json'),resolve(root,target.receiptPath));
    }
   }
   await assert.rejects(clearWranglerCompilerEvidence(root,target),/symlink/);
   assert.equal(await readFile(resolve(external,'metafile.json'),'utf8'),'external module proof');
   assert.equal(await readFile(resolve(external,'active-compiler-receipt.json'),'utf8'),'external receipt');
   if(mode==='receipt-file')assert.equal(await readFile(resolve(root,target.metafilePath),'utf8'),'local module proof');
  }finally{await rm(root,{recursive:true,force:true});await rm(external,{recursive:true,force:true});}
 }
});
test('Vite cleanup removes only its fixed previous receipt and an empty retry cannot reuse it',async()=>{
 const root=await mkdtemp(resolve(tmpdir(),'compiler-vite-cleanup-'));
 try{
  await mkdir(resolve(root,'.generated/active-compiler-evidence'),{recursive:true});
  await writeFile(resolve(root,ACTIVE_COMPILER_RECEIPT),'previous synthetic Vite proof');
  const retained=resolve(root,'.generated/active-compiler-evidence/code-parity.json');await writeFile(retained,'unrelated evidence');
  await clearViteCompilerEvidence(root);await clearViteCompilerEvidence(root);
  await assert.rejects(verifyActiveCompilerBuild(root),{code:'ENOENT'});
  assert.equal(await readFile(retained,'utf8'),'unrelated evidence');
 }finally{await rm(root,{recursive:true,force:true});}
});
test('Vite proof cleanup refuses a redirected evidence directory',async()=>{
 const root=await mkdtemp(resolve(tmpdir(),'compiler-vite-symlink-')),external=await mkdtemp(resolve(tmpdir(),'compiler-vite-external-'));
 try{
  await mkdir(resolve(root,'.generated'));await writeFile(resolve(external,'vite-worker.json'),'external proof');
  await symlink(external,resolve(root,'.generated/active-compiler-evidence'));
  await assert.rejects(clearViteCompilerEvidence(root),/symlink/);
  assert.equal(await readFile(resolve(external,'vite-worker.json'),'utf8'),'external proof');
 }finally{await rm(root,{recursive:true,force:true});await rm(external,{recursive:true,force:true});}
});
test('a Wrangler retry without a fresh metafile cannot reuse previously valid proof',async()=>{
 for(const outputDir of ['.generated/test-workspace-dry-run','.generated/test-workspace-active-dry-run']){
  const f=await fixture();
  try{
   await mkdir(resolve(f.root,outputDir),{recursive:true});await writeFile(resolve(f.root,outputDir,'index.js'),'previous compiled Worker');
   f.meta.outputs={[outputDir+'/index.js']:{entryPoint:'source.mjs'}};
   const target={...f.target,outputDir,metafilePath:outputDir+'/metafile.json',receiptPath:outputDir+'/active-compiler-receipt.json'};
   await writeFile(resolve(f.root,target.metafilePath),JSON.stringify(f.meta));
   await recordWranglerCompilerBuild(f.root,target);await verifyActiveCompilerBuild(f.root,target.receiptPath);
   await clearWranglerCompilerEvidence(f.root,target);
   await assert.rejects(recordWranglerCompilerBuild(f.root,target),{code:'ENOENT'});
   await assert.rejects(verifyActiveCompilerBuild(f.root,target.receiptPath),{code:'ENOENT'});
  }finally{await f.close();}
 }
});
