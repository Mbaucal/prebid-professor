/** TEST keeps its own catalogue/history while sharing the exact new source. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parse} from 'acorn';
import {testRuntimeIdentities} from '../../worker/test-workspace/runtime-availability.mjs';
import {runtime3413Source} from '../../scripts/prepare-runtime3413.mjs';

const baseline='9724f724';
const sha=body=>createHash('sha256').update(body).digest('hex');
const saved=path=>execFileSync('git',['show',baseline+':'+path]);
const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?
  Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);

test('TEST prepends only the exact 3.41.3 release and preserves all62 complete old records and their raw suffix',async()=>{
  const path='worker/runtime/runtime-releases.json',prior=saved(path),current=await readFile(path),registered=JSON.parse(current),rows=registered.filter(row=>!['ad-runtime-3.41.4','ad-runtime-3.41.4-preview.2'].includes(row.id));
  const privateRows=registered.filter(row=>row.id==='ad-runtime-3.41.4-preview.2');assert.equal(privateRows.length,1);
  assert.equal(sha(canonical(privateRows[0])),'5f5d97ce093edb5bb34626dbf382b63460135bcaecda9c2f52ad4d7dd803024b');
  assert.equal(JSON.parse(prior).length,62);assert.equal(rows.length,63);
  assert.equal(rows[0].id,'ad-runtime-3.41.3');assert.deepEqual(rows.slice(1),JSON.parse(prior));
  assert(current.subarray(-prior.length+1).equals(prior.subarray(1)));
  assert.equal(sha(canonical(rows[0])),'c1c2449032c83777e98304162391f76d5d5fde7ba7c2796e884437f11f9381dc');
});

test('TEST registers only one new offered descriptor beside its existing creative/demand and frozen choices',async()=>{
  const path='worker/test-workspace/runtime-catalog.mjs';
  function choices(source){
    const declarations=parse(source,{ecmaVersion:'latest',sourceType:'module'}).body.flatMap(node=>node.declaration?.declarations??[]);
    const array=declarations.find(node=>node.id.name==='runtimeCatalog')?.init;assert.equal(array.type,'ArrayExpression');
    return array.elements.map(node=>node.type==='Identifier'?node.name:node.arguments[0].name);
  }
  const old=choices(saved(path).toString()),current=choices(await readFile(path,'utf8'));
  assert.deepEqual(current.filter(name=>name!=='html3414'),[...old,'html3413']);assert(old.includes('creative'));assert(old.includes('demand'));
});

test('TEST compiles the identical registered515-file universal3.41.3 source without editing frozen parents',async()=>{
  const value=await runtime3413Source(process.cwd());assert.equal(value.components.length,516);
  assert.equal(value.codeSha256,'777ffc882dfc5c96c376a650ab804105879193a6f42a4d400537beda90f35bb5');
});

test('TEST availability preserves every prior identity and adds only the explicit 3.41.3 choice',async()=>{
  const prior=saved('worker/test-workspace/runtime-availability.mjs').toString();
  const expected=JSON.parse(prior.slice(prior.indexOf('['),prior.indexOf('].map')+1));
  assert.deepEqual(testRuntimeIdentities.filter(([id])=>id!=='ad-runtime-3.41.4'),[["ad-runtime-3.41.3","3.41.3"],...expected]);
});
