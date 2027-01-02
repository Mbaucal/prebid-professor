import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {assertRuntime341CatalogHistory} from '../../scripts/prepare-runtime341-qa.mjs';

const read=commit=>JSON.parse(execFileSync('git',['show',commit+':worker/runtime/runtime-releases.json'],{encoding:'utf8'}));
const baseline=read('02cd8ff2b30057441a5e7ca7a6f005edcbd946a8'),prior=read('81f616899ed015639683b95596334d5d0bdce14e');
const reviewed3412=read('c4feba09ade3f656b69a290ad0ccbf182390e903'),frozen344=read('12d96bf875c6f7c29bb903127bbb572a5547e0dd');
// The Preview4 and Preview3 suites pin the two later registered releases independently.
const registry=JSON.parse(readFileSync('worker/runtime/runtime-releases.json','utf8'));
const later=registry.slice(0,2),current=registry.slice(2);
const canonical=value=>JSON.stringify(value,(_key,item)=>!item||typeof item!=='object'||Array.isArray(item)?item:Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])));

test('Preview2 is one exact additive row and retains every complete Source443 and earlier record',()=>{
  assert.equal(registry.length,65);assert.deepEqual(later.map(row=>row.id),['ad-runtime-3.41.4-preview.4','ad-runtime-3.41.4-preview.3']);
  assert.equal(current.length,63);assert.deepEqual(current.slice(1),frozen344);
  assert.equal(current[0].id,'ad-runtime-3.41.4-preview.2');assert.equal(current[0].version,'3.41.4-preview.2');
  assert.equal(current[0].sourceCommit,'7ad7144085731c3da3783cfaebf1884d9b697e30');
  assert.equal(current[0].codeSha256,'523d0a0d01a49df0679157499da773780fb17d416393e77b6ba6958db149169a');
  assert.equal(createHash('sha256').update(canonical(current[0])).digest('hex'),'3fe346b1f4ed8854cdddc1f9bdcb3ea16a5392ac648205abbe970f474f196d7c');
  assert.equal(current[1].codeSha256,'443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8');
  assertRuntime341CatalogHistory(current,baseline,prior,reviewed3412);
  assertRuntime341CatalogHistory(registry,baseline,prior,reviewed3412);
});
test('Preview2 admission rejects altered source, metadata, history or unreviewed additional releases',()=>{
  for(const edit of [rows=>rows[0].sourceCommit='0'.repeat(40),rows=>rows[0].codeSha256='0'.repeat(64),
    rows=>rows[0].channel='stable',rows=>rows[0].changes.push('unreviewed'),rows=>rows[0].version='3.41.4-preview.3',
    rows=>rows.push({...rows[0]}),rows=>rows.unshift({...rows[0],id:'ad-runtime-3.42.0',version:'3.42.0'}),
    rows=>rows.splice(1,1),rows=>rows.reverse()]){
    const changed=structuredClone(current);edit(changed);assert.throws(()=>assertRuntime341CatalogHistory(changed,baseline,prior,reviewed3412));
    assert.throws(()=>assertRuntime341CatalogHistory([...structuredClone(later),...changed],baseline,prior,reviewed3412));
  }
  for(let index=1;index<current.length;index++){
    const changed=structuredClone(current);changed[index].sourceCommit='0'.repeat(40);
    assert.throws(()=>assertRuntime341CatalogHistory(changed,baseline,prior,reviewed3412));
  }
});
