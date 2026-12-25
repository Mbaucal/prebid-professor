import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parse} from 'acorn';
import {verifyRuntimeReleaseProvenance} from '../../scripts/check-runtime-release-history.mjs';

const sourceManifest='scripts/prepare-runtime3414-preview2.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const declarations=source=>parse(source,{ecmaVersion:'latest',sourceType:'module'}).body
  .filter(node=>node.type==='ExportNamedDeclaration'&&node.declaration?.type==='VariableDeclaration')
  .flatMap(node=>node.declaration.declarations);
const fileList=source=>{
  const lists=declarations(source).filter(node=>node.id.name==='sourceFiles');
  assert.equal(lists.length,1);assert.equal(lists[0].init.type,'ArrayExpression');
  return lists[0].init.elements.map(node=>{assert.equal(node.type,'Literal');return node.value;});
};

test('3.41.4 owns a literal source closure retaining every frozen 3.41.4 component',async()=>{
  const parent=fileList(await readFile(new URL('../../scripts/prepare-runtime3414.mjs',import.meta.url),'utf8'));
  const source=await readFile(new URL('../../'+sourceManifest,import.meta.url),'utf8'),current=fileList(source);
  assert.equal(parent.length,527);assert.equal(current.length,540);
  assert.deepEqual(current.slice(0,parent.length),parent);
  assert.equal(new Set(current).size,current.length);
  assert(current.includes(sourceManifest));
  assert(current.slice(parent.length).every(path=>path===sourceManifest||path.startsWith('worker/runtime-3414-preview2/')||path.startsWith('shared/runtime-3414-preview2/')));
  const module=declarations(source).filter(node=>node.id.name==='MODULE_SHA256');
  assert.equal(module.length,1);assert.equal(module[0].init.type,'Literal');
  assert.match(module[0].init.value,/^[a-f0-9]{64}$/);
});

test('3.41.4 provenance keeps an exact bounded manifest without widening historical releases',()=>{
  const moduleHash='d'.repeat(64),body='export const value=42;';
  const paths=Array.from({length:540},(_,index)=>'worker/new-source-'+index+'.mjs');
  const components=[{path:'reference391.mjs',sha256:moduleHash},...paths.map(path=>({path,sha256:sha(body)}))]
    .sort((a,b)=>a.path.localeCompare(b.path,'en'));
  const release={id:'ad-runtime-3.41.4-preview.2',version:'3.41.4-preview.2',sourceCommit:'a'.repeat(40),sourceManifest,codeSha256:sha(JSON.stringify(components))};
  const manifest=files=>`export const MODULE_SHA256='${moduleHash}';export const sourceFiles=${JSON.stringify(files)};`;
  const read=files=>(_commit,path)=>path.startsWith('scripts/')?manifest(files):body;
  assert.doesNotThrow(()=>verifyRuntimeReleaseProvenance([release],read(paths)));
  assert.throws(()=>verifyRuntimeReleaseProvenance([release],read([...paths,'worker/extra.mjs'])),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([release],read([...paths.slice(1),paths[1]])),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([release],(_commit,path)=>path.startsWith('scripts/')?manifest(paths):body+' '),/does not match/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,codeSha256:'0'.repeat(64)}],read(paths)),/does not match/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,sourceManifest:'scripts/prepare-runtime3415.mjs'}],read(paths)),/Known source manifest/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,sourceManifest:'scripts/prepare-runtime3414.mjs'}],read(paths)),/own exact source manifest/);
  for(const version of ['3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.5']){
    const manifestPath=version==='3.41.0'?'scripts/prepare-runtime341.mjs':version==='3.41.1'?'scripts/prepare-runtime3411.mjs':version==='3.41.2'?'scripts/prepare-runtime3412.mjs':version==='3.41.4'?'scripts/prepare-runtime3414.mjs':'scripts/prepare-runtime3413.mjs';
    assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,id:'ad-runtime-'+version,version,sourceManifest:manifestPath}],read(paths)),/bounded and unique/);
  }
});
