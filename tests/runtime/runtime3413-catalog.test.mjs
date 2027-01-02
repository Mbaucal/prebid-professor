import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {assertRuntime341CatalogHistory} from '../../scripts/prepare-runtime341-qa.mjs';

const read=commit=>JSON.parse(execFileSync('git',['show',commit+':worker/runtime/runtime-releases.json'],{encoding:'utf8'}));
const baseline=read('02cd8ff2b30057441a5e7ca7a6f005edcbd946a8');
const prior=read('81f616899ed015639683b95596334d5d0bdce14e');
const reviewed3412=read('c4feba09ade3f656b69a290ad0ccbf182390e903');
const registered=JSON.parse(readFileSync('worker/runtime/runtime-releases.json','utf8'));
assertRuntime341CatalogHistory(registered,baseline,prior,reviewed3412);
assert.equal(registered[0].version,'3.41.4-preview.4');
assert.equal(registered[1].version,'3.41.4-preview.3');
assert.equal(registered[2].version,'3.41.4-preview.2');
assert.equal(registered[3].version,'3.41.4');
const current=registered.slice(4);

test('exact 3413 catalogue coexistence retains all60 historical complete records',()=>{
  assert.equal(current.length,61);
  assert.deepEqual(current.slice(1),reviewed3412);
  assert.equal(current[0].sourceCommit,'a7f7552be625999de056c47ac685625f1d6a9266');
  assert.equal(current[0].codeSha256,'777ffc882dfc5c96c376a650ab804105879193a6f42a4d400537beda90f35bb5');
  assertRuntime341CatalogHistory(current,baseline,prior,reviewed3412);
});

test('coherent successor rewrites, unknown additions, reorder and every old record change remain rejected',()=>{
  for(const edit of [
    rows=>rows[0].sourceCommit='0'.repeat(40),rows=>rows[0].codeSha256='0'.repeat(64),
    rows=>rows[0].version='3.41.4',rows=>rows[0].channel='stable',rows=>rows[0].changes.push('unreviewed'),
    rows=>rows.push({...rows[0]}),rows=>rows.push({id:'ad-runtime-3.41.4'}),rows=>rows.reverse(),rows=>rows.pop(),
  ]){const changed=structuredClone(current);edit(changed);assert.throws(()=>assertRuntime341CatalogHistory(changed,baseline,prior,reviewed3412));}
  for(let index=1;index<current.length;index++){
    const changed=structuredClone(current);changed[index].sourceCommit='0'.repeat(40);
    assert.throws(()=>assertRuntime341CatalogHistory(changed,baseline,prior,reviewed3412));
  }
});
