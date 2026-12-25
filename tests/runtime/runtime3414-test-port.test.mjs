/** TEST keeps its own catalogue/history while sharing the exact new source. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parse} from 'acorn';
import {testRuntimeIdentities} from '../../worker/test-workspace/runtime-availability.mjs';
import {runtime3414Source} from '../../scripts/prepare-runtime3414.mjs';

const baseline='cf1a644d499e9ba28bc0afaef30cdf1d420f9119';
const sha=body=>createHash('sha256').update(body).digest('hex');
const saved=path=>execFileSync('git',['show',baseline+':'+path]);
const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?
  Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);

test('TEST retains exact3.41.4 below private Preview2 and preserves all63 earlier complete records and raw suffix',async()=>{
  const path='worker/runtime/runtime-releases.json',prior=saved(path),current=await readFile(path),rows=JSON.parse(current);
  assert.equal(JSON.parse(prior).length,63);assert.equal(rows.length,65);
  assert.equal(rows[0].id,'ad-runtime-3.41.4-preview.2');assert.equal(rows[1].id,'ad-runtime-3.41.4');assert.deepEqual(rows.slice(2),JSON.parse(prior));
  assert(current.subarray(-prior.length+1).equals(prior.subarray(1)));
  assert.equal(sha(canonical(rows[1])),'a62664eca952f87ea4dc4040bca196d7f750eb7b2d52c208dca05d5200031120');
});

test('TEST retains its offered3.41.4 descriptor and adds one private generator beside existing creative/demand choices',async()=>{
  const path='worker/test-workspace/runtime-catalog.mjs';
  function choices(source){
    const declarations=parse(source,{ecmaVersion:'latest',sourceType:'module'}).body.flatMap(node=>node.declaration?.declarations??[]);
    const array=declarations.find(node=>node.id.name==='runtimeCatalog')?.init;assert.equal(array.type,'ArrayExpression');
    return array.elements.map(node=>node.type==='Identifier'?node.name:node.arguments[0].name);
  }
  const old=choices(saved(path).toString()),current=choices(await readFile(path,'utf8'));
  assert.deepEqual(current,[...old,'html3414']);assert(old.includes('creative'));assert(old.includes('demand'));
});

test('TEST compiles the identical registered527-file universal3.41.4 source without editing frozen parents',async()=>{
  const value=await runtime3414Source(process.cwd());assert.equal(value.components.length,528);
  assert.equal(value.codeSha256,'443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8');
});

test('TEST availability preserves every prior identity and adds only the explicit 3.41.4 choice',async()=>{
  const prior=saved('worker/test-workspace/runtime-availability.mjs').toString();
  const expected=JSON.parse(prior.slice(prior.indexOf('['),prior.indexOf('].map')+1));
  assert.deepEqual(testRuntimeIdentities,[["ad-runtime-3.41.4","3.41.4"],...expected]);
});
