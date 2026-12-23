import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {assertRuntime341CatalogHistory} from '../../scripts/prepare-runtime341-qa.mjs';

const previous=[{id:'older',version:'3.40.1',codeSha256:'untouched'}];
const old={id:'ad-runtime-3.41.0',version:'3.41.0',codeSha256:'frozen'};
const successor={id:'ad-runtime-3.41.1',version:'3.41.1',codeSha256:'985fef623422468eedefe4fced6a322b4555b2485678a5fac6d18f85311eabfa',sourceCommit:'0771ee8664eea69c2b82f29c2545f3c95a090150'};
const reviewed=[successor,old,...previous];
const current={id:'ad-runtime-3.41.2',version:'3.41.2',codeSha256:'a37c7575f64472ab5ad9bc1cf8efd5b3610415ce42a0ade68b704024d78155ef',sourceCommit:'30c0e8bce9f7663974da62c2c9ecf1d5ceb3d697'};
const reviewed3412=[current,...reviewed];

test('frozen 3410 generation accepts its old catalog and the exact separately reviewed later catalog',()=>{
  assertRuntime341CatalogHistory([old,...previous],previous);
  assertRuntime341CatalogHistory(structuredClone(reviewed),previous,reviewed);
});
test('old producer rejects changed, omitted, reordered, duplicated or unknown release records',()=>{
  for(const edit of [
    rows=>rows[2].codeSha256='changed',rows=>rows.pop(),rows=>rows.reverse(),
    rows=>rows.push({id:'ad-runtime-3.41.2'}),rows=>rows.push({...successor}),
    rows=>rows[0].codeSha256='changed',rows=>rows[0].sourceCommit='0'.repeat(40),
    rows=>rows[1].version='changed',
  ]){const rows=structuredClone(reviewed);edit(rows);assert.throws(()=>assertRuntime341CatalogHistory(rows,previous,reviewed));}
  const coherent=structuredClone(reviewed);coherent[2].codeSha256='changed';
  assert.throws(()=>assertRuntime341CatalogHistory(coherent,previous,coherent));
});
test('old producer admits only the exact separately reviewed3412 catalog without qualifying it',()=>{
  assert.equal(assertRuntime341CatalogHistory(structuredClone(reviewed3412),previous,reviewed,reviewed3412),undefined);
  assert.throws(()=>assertRuntime341CatalogHistory(reviewed3412,previous,reviewed));
  for(const edit of [
    rows=>rows[0].codeSha256='0'.repeat(64),rows=>rows[0].sourceCommit='13f9e52442b647bcd8a5401cf3454b68e638889f',
    rows=>rows[0].version='3.41.3',rows=>rows[0].channel='stable',rows=>rows[0].extra='unreviewed',
    rows=>rows.push({...current}),rows=>rows.push({id:'ad-runtime-3.41.3'}),rows=>rows.reverse(),rows=>rows.pop(),
    rows=>rows[1].codeSha256='changed',rows=>rows[2].version='changed',rows=>rows[3].codeSha256='changed',
  ]){const rows=structuredClone(reviewed3412);edit(rows);assert.throws(()=>assertRuntime341CatalogHistory(rows,previous,reviewed,reviewed3412));}
});
test('even a coherent supplied catalog cannot rewrite successor identities or prior history',()=>{
  for(const edit of [rows=>rows[0].codeSha256='0'.repeat(64),rows=>rows[0].sourceCommit='0'.repeat(40),
    rows=>rows[0].version='3.41.3',rows=>rows[1].codeSha256='changed',rows=>rows[3].codeSha256='changed']){
    const rows=structuredClone(reviewed3412);edit(rows);
    assert.throws(()=>assertRuntime341CatalogHistory(rows,previous,reviewed,rows));
  }
});
test('actual immutable3412 C30 catalog preserves all59 complete reviewed records',()=>{
  const read=commit=>JSON.parse(execFileSync('git',['show',commit+':worker/runtime/runtime-releases.json'],{encoding:'utf8'}));
  const baseline=read('02cd8ff2b30057441a5e7ca7a6f005edcbd946a8');
  const prior=read('81f616899ed015639683b95596334d5d0bdce14e');
  const final=read('c4feba09ade3f656b69a290ad0ccbf182390e903');
  assert.equal(prior.length,59);assert.equal(final.length,60);
  assert.deepEqual(final.filter(row=>row.id!=='ad-runtime-3.41.2'),prior);
  assertRuntime341CatalogHistory(final,baseline,prior,final);
  for(let i=1;i<final.length;i++){
    const changed=structuredClone(final);changed[i].sourceCommit='0'.repeat(40);
    assert.throws(()=>assertRuntime341CatalogHistory(changed,baseline,prior,final));
  }
});
