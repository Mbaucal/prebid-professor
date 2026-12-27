/** Reproducible security backport. Canonical installed compiler is read-only. */
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir, readdir} from 'node:fs/promises';
import {resolve, dirname, relative} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const here=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const sha=value=>createHash('sha256').update(value).digest('hex');
export const PATCH='bab93bde6e2156cdd2fdd27eadc4dffd7362dee3';
const changes={
 'lib/minify.js':{before:'7da656126e4e608a0f606deb9d2a60fb51cca349425cbe01782f9cf062b2cc5c',after:'c3499bb2d8eb5487b9fa22701c6bc16f7cb8d02641b6627845dc737667a7b3c9'},
 'lib/sourcemap.js':{before:'89c2326255fbcecb8dc831b52cc09dc5fee71579135f0b6a7bc5d155786330eb',after:'51933b1e8b9d0a23c3933a3a5731069dc43cab2c7901d3efd59ea36f427ea178'}
};
function patch(path, source){
 const spec=changes[path];if(!spec)return source;
 assert.equal(sha(source),spec.before,'Unexpected canonical source '+path);
 let fixed;
 if(path==='lib/minify.js')fixed=source.replace('files: options.sourceMap.includeSources ? files : null,','files: options.sourceMap.includeSources ? files : null,\n                includeSources: options.sourceMap.includeSources,');
 else fixed=source.replace('    let files = options.files;\n    for (var name in files) if (HOP(files, name)) {\n        sourcesContent[name] = files[name];\n    }','    if (options.includeSources) {\n        let files = options.files;\n        for (var name in files) if (HOP(files, name)) {\n            sourcesContent[name] = files[name];\n        }\n    }').replace('if (orig_map.sourcesContent) {','if (orig_map.sourcesContent && options.includeSources) {');
 assert.equal(sha(fixed),spec.after,'Patch must be exact reviewed upstream delta '+path);return fixed;
}
async function walk(base, sub=''){
 const result=[];for(const entry of await readdir(resolve(base,sub),{withFileTypes:true})){
  const name=sub?sub+'/'+entry.name:entry.name;assert(!entry.isSymbolicLink(),'Symlink in compiler input '+name);
  if(entry.isDirectory()){if(entry.name!=='node_modules')result.push(...await walk(base,name));}else {assert(entry.isFile());result.push(name);}
 }return result.sort();
}
export async function buildActiveCompiler(sourceRoot=here){
 assert.equal(process.env.ESBUILD_BINARY_PATH,undefined,'External esbuild binary overrides are not attested');
 const receipt=JSON.parse(await readFile(resolve(sourceRoot,'tools/historical-inputs.json'),'utf8'));
 const lockBytes=await readFile(resolve(sourceRoot,'package-lock.json'));assert.equal(sha(lockBytes),receipt.lockSha256);
 const lock=JSON.parse(lockBytes), packageName='node_modules/terser';
 assert.equal(lock.packages[packageName].version,'5.44.0');
 // Validate every canonical package file, including unused files, not merely the patched modules.
 const canonical={};
 async function verifyPackage(name){
  if(canonical[name])return;
  const inventory=receipt.productionPackages[name];assert(inventory,'No immutable source inventory for '+name);
  assert.deepEqual(await walk(resolve(sourceRoot,name)),Object.keys(inventory).sort(),'Compiler input tree changed '+name);
  for(const [file,digest]of Object.entries(inventory))assert.equal(sha(await readFile(resolve(sourceRoot,name,file))),digest,'Compiler input changed '+name+'/'+file);
  canonical[name]=inventory;
 }
 await verifyPackage(packageName);
 for(const [name,inventory]of Object.entries(receipt.esbuildPackages)){
  assert.deepEqual(await walk(resolve(sourceRoot,'tools',name)),Object.keys(inventory).sort(),'Compiler builder tree changed '+name);
  for(const [file,digest]of Object.entries(inventory))assert.equal(sha(await readFile(resolve(sourceRoot,'tools',name,file))),digest,'Compiler builder bytes changed '+name+'/'+file);
 }
 const {build}=await import(pathToFileURL(resolve(sourceRoot,'tools/node_modules/esbuild/lib/main.js')).href);
 const esbuildVersion=JSON.parse(await readFile(resolve(sourceRoot,'tools/node_modules/esbuild/package.json'))).version;
 assert.equal(esbuildVersion,'0.28.1');
 const normalizedInputs={};
 const recipeOptions={bundle:true,write:false,format:'esm',platform:'neutral',target:'es2018',legalComments:'inline',metafile:true,minify:false,logLevel:'silent'};
 const options={absWorkingDir:sourceRoot,...recipeOptions};
 const makeEntry=executor=>`import './lib/transform.js';\nimport './lib/mozilla-ast.js';\nimport {minify,minify_sync} from './lib/minify.js';\nconst executor = Object.freeze({...${JSON.stringify(executor)}, base: Object.freeze(${JSON.stringify(executor.base??{})})});\nObject.defineProperty(minify,'__activeCompilerExecutor',{value:executor});\nObject.defineProperty(minify_sync,'__activeCompilerExecutor',{value:executor});\nexport {minify,minify_sync};\n`;
 const plugin={name:'exact-upstream-backport',setup(build){build.onLoad({filter:/\.(m?js)$/},async args=>{
   const name=relative(sourceRoot,args.path).split('\\').join('/');assert(name.startsWith('node_modules/'),'Unexpected compiler source '+name);
   const source=await readFile(args.path,'utf8');const edited=name.startsWith(packageName+'/')?patch(name.slice(packageName.length+1),source):source;
   normalizedInputs[name]={originalSha256:sha(source),compiledSha256:sha(edited)};
   return {contents:edited,loader:'js'};
 });}};
 const run=executor=>build({...options,stdin:{contents:makeEntry(executor),resolveDir:resolve(sourceRoot,packageName),sourcefile:'active-compiler-entry.mjs',loader:'js'},plugins:[plugin]});
 await run({});
 const inputs=Object.fromEntries(Object.entries(normalizedInputs).sort(([a],[b])=>a.localeCompare(b)));
 const packages={};
 for(const name of Object.keys(inputs)){
  const pkg=Object.keys(receipt.productionPackages).filter(key=>name.startsWith(key+'/')).sort((a,b)=>b.length-a.length)[0];assert(pkg,'Untracked compiler dependency '+name);await verifyPackage(pkg);
  const metadata=JSON.parse(await readFile(resolve(sourceRoot,pkg,'package.json'))),entry=lock.packages[pkg];assert(entry&&entry.version===metadata.version);
  packages[pkg]={name:metadata.name,version:metadata.version,integrity:entry.integrity,resolved:entry.resolved,license:metadata.license,files:canonical[pkg]};
 }
 const orderedPackages=Object.fromEntries(Object.entries(packages).sort(([a],[b])=>a.localeCompare(b)));
 const recipe={builderScriptSha256:sha(await readFile(fileURLToPath(import.meta.url))),esbuildPackages:receipt.esbuildPackages,entryTemplateSha256:sha(makeEntry({})),options:recipeOptions};
 const sourceIdentitySha256=sha(JSON.stringify({inputs,packages:orderedPackages,patch:PATCH,recipe}));
 const executor={schemaVersion:1,name:'terser-compatible-security',version:'5.44.0-security.1',base:{name:'terser',version:'5.44.0'},upstreamPatch:PATCH,sourceIdentitySha256};
 const result=await run(executor);assert.equal(result.outputFiles.length,1);
 const bundle=result.outputFiles[0].contents;
 const licenses=[];for(const [name,pkg]of Object.entries(orderedPackages)){const licenseFile=Object.keys(pkg.files).find(file=>/^licen[sc]e(?:\.|$)/i.test(file));assert(licenseFile,'Missing license '+name);licenses.push(`${pkg.name}@${pkg.version}\n${await readFile(resolve(sourceRoot,name,licenseFile),'utf8')}`);}
 const licensesText=licenses.join('\n\n---\n\n');
 const provenance={};for(const file of ['advisory.json','npm-advisory.json','upstream-patch.json'])provenance[file]=sha(await readFile(resolve(here,'vendor/terser-compatible-security',file)));
 const manifest={schemaVersion:1,executor,rootLockSha256:receipt.lockSha256,builder:{name:'esbuild',version:esbuildVersion,recipe},patch:{source:'https://github.com/terser/terser/commit/'+PATCH,files:changes},entrySha256:sha(makeEntry(executor)),inputs,packages:orderedPackages,bundleSha256:sha(bundle),licensesSha256:sha(licensesText),provenance};
 return {bundle,manifest,licensesText,sourceRoot};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const sourceRoot=resolve(process.argv[2]??here),out=resolve(here,'vendor/terser-compatible-security');
 const {bundle,manifest,licensesText}=await buildActiveCompiler(sourceRoot);await mkdir(out,{recursive:true});
 await writeFile(resolve(out,'index.mjs'),bundle);await writeFile(resolve(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
 await writeFile(resolve(out,'LICENSES.txt'),licensesText);
 console.log(JSON.stringify({executor:manifest.executor,bytes:bundle.length,bundleSha256:manifest.bundleSha256,inputs:Object.keys(manifest.inputs).length,packages:Object.keys(manifest.packages).length}));
}
