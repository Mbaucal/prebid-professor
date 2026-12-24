import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {validateTestBuild} from '../../scripts/test-toolchain-seal.mjs';
import {verifyActiveCompilerBuild} from '../../scripts/active-compiler-build.mjs';
const root=resolve(import.meta.dirname,'../..');
async function changed(path){const target=resolve(root,path),old=await readFile(target);try{await writeFile(target,Buffer.concat([old,Buffer.from('\nchanged\n')]));await assert.rejects(validateTestBuild(root),error=>error instanceof SyntaxError||/stale|clean|different Worker bytes|changed since|module graph changed/.test(error.message));}finally{await writeFile(target,old);}}
test('exact committed TEST build seal remains valid',()=>validateTestBuild(root));
for(const path of ['.generated/site-workspace.mjs','.generated/test-page-client.mjs','.generated/test-workspace-active-dry-run/index.js','ops/runtime-test/wrangler.active.jsonc','scripts/local-miniflare.mjs'])test(`reject changed deployment input ${path}`,()=>changed(path));
for(const directory of ['test-workspace-dry-run','test-workspace-active-dry-run'])for(const name of ['metafile.json','active-compiler-receipt.json']){
 const path='.generated/'+directory+'/'+name;
 test('reject changed compiler graph '+path,()=>changed(path));
 test('reject missing compiler graph '+path,async()=>{const target=resolve(root,path),old=await readFile(target);try{await rm(target);await assert.rejects(validateTestBuild(root));}finally{await writeFile(target,old);}});
}
for(const directory of ['test-workspace-dry-run','test-workspace-active-dry-run'])test('seal binds otherwise valid compiler receipt '+directory,async()=>{
 const path='.generated/'+directory+'/active-compiler-receipt.json',target=resolve(root,path),old=await readFile(target);
 try{const receipt=JSON.parse(old);receipt.label+='-changed';await writeFile(target,JSON.stringify(receipt));await verifyActiveCompilerBuild(root,path);await assert.rejects(validateTestBuild(root),/stale/);}
 finally{await writeFile(target,old);}
});
test('audit and parity evidence does not invalidate deployment inputs',async()=>{
 const dir=resolve(root,'.generated/toolchain-evidence');await mkdir(dir,{recursive:true});
 const path=resolve(dir,'seal-test-transient.json');try{await writeFile(path,'{"synthetic":true}');await validateTestBuild(root);}finally{await rm(path);}
});
