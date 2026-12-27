/** Security-patched executor vs immutable canonical compiler, code-only compatibility. */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {minify as fixed} from '../../vendor/terser-compatible-security/index.mjs';
const checkout=resolve(import.meta.dirname,'../..'),sourceRoot=resolve(process.argv[2]??checkout);
const {minify:legacy}=await import(pathToFileURL(resolve(sourceRoot,'node_modules/terser/main.js')));
assert.equal(legacy.__activeCompilerExecutor,undefined,'Canonical compiler must remain untouched');
const sha=value=>createHash('sha256').update(value).digest('hex');
const historical=JSON.parse(await readFile(resolve(sourceRoot,'tools/historical-inputs.json')));
assert.equal(sha(await readFile(resolve(sourceRoot,'package-lock.json'))),historical.lockSha256);
const sources=new Map(),receipts=[];
for(const [file,digest]of Object.entries(historical.outputs)){
 const bytes=await readFile(resolve(sourceRoot,'.generated',file));assert.equal(sha(bytes),digest,'Historical output changed '+file);receipts.push(file);
 if(/\.(?:mjs|js)$/.test(file)&&!sources.has(digest))sources.set(digest,{file,source:bytes.toString()});
}
const parity=[];
for(const {file,source}of sources.values())for(const beautify of [false,true]){
 const options={ecma:2015,compress:false,mangle:false,module:false,format:{comments:false,inline_script:true,semicolons:true,ascii_only:true,...(beautify?{beautify:true}:{})}};
 const before=await legacy(source,options),after=await fixed(source,options);assert.equal(after.code,before.code,'Code generation changed '+file);
 parity.push({file,beautify,sha256:sha(after.code)});
}
for(const source of ['function {','const a = ;','/* unterminated']){
 let before,after;try{await legacy(source);}catch(error){before=error;}try{await fixed(source);}catch(error){after=error;}
 assert(before&&after);assert.equal(after.name,before.name);assert.equal(after.message,before.message);assert.equal(after.line,before.line);assert.equal(after.col,before.col);
}
const marker='SYNTHETIC_INPUT_MAP_SECRET',content={version:3,sources:['source.js'],names:[],mappings:'AAAA',sourcesContent:[marker]};
assert((await legacy('console.log(1)',{sourceMap:{content,includeSources:false}})).map.includes(marker),'Raw exploit must reproduce on the unchanged canonical compiler');
for(const includeSources of [false,true])assert.equal((await fixed('console.log(1)',{sourceMap:{content,includeSources}})).map.includes(marker),includeSources);
const result={historicalOutputsExact:receipts.length,uniqueCodeInputs:sources.size,codeComparisons:parity.length,parity,malformedInputErrorsEquivalent:3,rawLegacyExploitReproduced:true,fixedInputMapPolicyVerified:true,rootLockSha256:historical.lockSha256,scope:'Canonical historical inputs and identical code options; saved artifact IDs/manifests/ZIPs are unchanged. Compiled Worker full-package parity is a separate integration check.'};
await mkdir(resolve(checkout,'.generated/active-compiler-evidence'),{recursive:true});await writeFile(resolve(checkout,'.generated/active-compiler-evidence/code-parity.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({...result,parity:undefined},null,2));
