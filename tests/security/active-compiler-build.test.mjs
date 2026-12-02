import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {recordWranglerCompilerBuild,verifyActiveCompilerBuild} from '../../scripts/active-compiler-build.mjs';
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
