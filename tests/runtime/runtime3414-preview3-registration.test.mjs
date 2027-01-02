import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parse} from 'acorn';
import {verifyRuntimeReleaseProvenance} from '../../scripts/check-runtime-release-history.mjs';

const sourceManifest='scripts/prepare-runtime3414-preview3.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const declarations=source=>parse(source,{ecmaVersion:'latest',sourceType:'module'}).body
  .filter(node=>node.type==='ExportNamedDeclaration'&&node.declaration?.type==='VariableDeclaration')
  .flatMap(node=>node.declaration.declarations);
const fileList=source=>{
  const lists=declarations(source).filter(node=>node.id.name==='sourceFiles');
  assert.equal(lists.length,1);assert.equal(lists[0].init.type,'ArrayExpression');
  return lists[0].init.elements.map(node=>{assert.equal(node.type,'Literal');return node.value;});
};
const moduleHash=source=>{
  const module=declarations(source).filter(node=>node.id.name==='MODULE_SHA256');
  assert.equal(module.length,1);assert.equal(module[0].init.type,'Literal');
  return module[0].init.value;
};

test('Preview3 owns a literal source closure retaining every frozen Preview2 component',async()=>{
  const parentSource=await readFile(new URL('../../scripts/prepare-runtime3414-preview2.mjs',import.meta.url),'utf8');
  const source=await readFile(new URL('../../'+sourceManifest,import.meta.url),'utf8');
  const parent=fileList(parentSource),current=fileList(source);
  assert.equal(parent.length,541);assert.equal(current.length,552);
  assert.deepEqual(current.slice(0,parent.length),parent);
  assert.equal(new Set(current).size,current.length);
  assert(current.includes(sourceManifest));
  assert.deepEqual(current.slice(parent.length).filter(path=>path!==sourceManifest).map(path=>path.split('/').slice(0,2).join('/')).filter((value,index,all)=>all.indexOf(value)===index),
    ['worker/runtime-3414-preview3','shared/runtime-3414-preview3']);
  assert(current.includes('worker/runtime-3414-preview3/sticky-refresh.mjs'));
  assert.equal(moduleHash(source),moduleHash(parentSource),'Preview3 keeps the reviewed reference module');
});

test('Preview3 provenance keeps an exact bounded manifest without widening Preview2 or earlier releases',()=>{
  const moduleValue='d'.repeat(64),body='export const value=42;';
  const paths=Array.from({length:552},(_,index)=>'worker/new-source-'+index+'.mjs');
  const components=[{path:'reference391.mjs',sha256:moduleValue},...paths.map(path=>({path,sha256:sha(body)}))]
    .sort((a,b)=>a.path.localeCompare(b.path,'en'));
  const release={id:'ad-runtime-3.41.4-preview.3',version:'3.41.4-preview.3',sourceCommit:'a'.repeat(40),sourceManifest,codeSha256:sha(JSON.stringify(components))};
  const manifest=files=>`export const MODULE_SHA256='${moduleValue}';export const sourceFiles=${JSON.stringify(files)};`;
  const read=files=>(_commit,path)=>path.startsWith('scripts/')?manifest(files):body;
  assert.doesNotThrow(()=>verifyRuntimeReleaseProvenance([release],read(paths)));
  assert.throws(()=>verifyRuntimeReleaseProvenance([release],read([...paths,'worker/extra.mjs'])),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([release],read([...paths.slice(1),paths[1]])),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([release],(_commit,path)=>path.startsWith('scripts/')?manifest(paths):body+' '),/does not match/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,codeSha256:'0'.repeat(64)}],read(paths)),/does not match/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,sourceManifest:'scripts/prepare-runtime3414-preview2.mjs'}],read(paths)),/own exact source manifest/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,sourceManifest:'scripts/prepare-runtime3414-preview4.mjs'}],read(paths)),/own exact source manifest/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,sourceManifest:'scripts/prepare-runtime3414-preview5.mjs'}],read(paths)),/Known source manifest/);
  // The Preview3 bound never widens Preview2: 552 files exceed its reviewed 541.
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,id:'ad-runtime-3.41.4-preview.2',version:'3.41.4-preview.2',sourceManifest:'scripts/prepare-runtime3414-preview2.mjs'}],read(paths)),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,id:'ad-runtime-3.41.4',version:'3.41.4',sourceManifest:'scripts/prepare-runtime3414.mjs'}],read(paths)),/bounded and unique/);
});
