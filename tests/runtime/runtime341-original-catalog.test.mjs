import test from 'node:test';
import assert from 'node:assert/strict';
import {assertRuntime341CatalogHistory} from '../../scripts/prepare-runtime341-qa.mjs';

const previous=[{id:'older',version:'3.40.1',codeSha256:'untouched'}];
const old={id:'ad-runtime-3.41.0',version:'3.41.0',codeSha256:'frozen'};
const successor={id:'ad-runtime-3.41.1',version:'3.41.1',codeSha256:'1f5583b7f1d1d75488da44f31b060bf4073ffda8fd7c0b3a6b59e0490a70e769',sourceCommit:'c0464ccbeec935d007d38c5083ae32b2364fabdd'};
const reviewed=[successor,old,...previous];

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
