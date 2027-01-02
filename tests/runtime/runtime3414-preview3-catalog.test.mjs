import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {assertRuntime341CatalogHistory} from '../../scripts/prepare-runtime341-qa.mjs';

const read=commit=>JSON.parse(execFileSync('git',['show',commit+':worker/runtime/runtime-releases.json'],{encoding:'utf8'}));
const baseline=read('02cd8ff2b30057441a5e7ca7a6f005edcbd946a8'),prior=read('81f616899ed015639683b95596334d5d0bdce14e');
const reviewed3412=read('c4feba09ade3f656b69a290ad0ccbf182390e903'),frozen344=read('12d96bf875c6f7c29bb903127bbb572a5547e0dd');
// The catalog that registered the re-frozen Preview2 (main before Preview3).
const preview2Catalog=read('332c239f563b8a8711e002bac7ccf246beee27cd');
const registry=JSON.parse(readFileSync('worker/runtime/runtime-releases.json','utf8'));
assert.equal(registry.length,65);assert.equal(registry[0].version,'3.41.4-preview.4');
const current=registry.slice(1);
const canonical=value=>JSON.stringify(value,(_key,item)=>!item||typeof item!=='object'||Array.isArray(item)?item:Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])));

test('Preview3 is one exact additive row before the unchanged Preview2 catalog',()=>{
  assert.equal(current.length,64);assert.deepEqual(current.slice(1),preview2Catalog);assert.deepEqual(current.slice(2),frozen344);
  assert.equal(current[0].id,'ad-runtime-3.41.4-preview.3');assert.equal(current[0].version,'3.41.4-preview.3');
  assert.equal(current[0].channel,'preview');
  assert.equal(current[0].sourceCommit,'f2cf41469a16f248d5a96d66dfa05c61a7b78481');
  assert.equal(current[0].codeSha256,'baf7b1723f8b736c0f5dacd7357975b4204eb0c218e0cbfdb8397b1ed2420c8a');
  assert.equal(current[0].sourceManifest,'scripts/prepare-runtime3414-preview3.mjs');
  assert.deepEqual(current[0].capabilities,current[1].capabilities,'Preview3 keeps the exact Preview2 capabilities');
  assert.equal(createHash('sha256').update(canonical(current[0])).digest('hex'),'206f69944d0d36bb96f2b144567d973efeaa191e938d2077a4a3b27af5b4f4c5');
  assert.equal(createHash('sha256').update(canonical(current[1])).digest('hex'),'3fe346b1f4ed8854cdddc1f9bdcb3ea16a5392ac648205abbe970f474f196d7c');
  assertRuntime341CatalogHistory(current,baseline,prior,reviewed3412);
  assertRuntime341CatalogHistory(current.slice(1),baseline,prior,reviewed3412);
});
test('Preview3 admission rejects altered source, metadata, Preview2 history or unreviewed additional releases',()=>{
  for(const edit of [rows=>rows[0].sourceCommit='0'.repeat(40),rows=>rows[0].codeSha256='0'.repeat(64),
    rows=>rows[0].channel='stable',rows=>rows[0].changes.push('unreviewed'),rows=>rows[0].title='Universal HTML 3.41.4 Preview3',
    rows=>rows.push({...rows[0]}),rows=>rows.unshift({...rows[0],id:'ad-runtime-3.42.0',version:'3.42.0'}),
    rows=>rows.splice(1,1),rows=>rows.splice(0,2,rows[1],rows[0]),rows=>rows.reverse()]){
    const changed=structuredClone(current);edit(changed);assert.throws(()=>assertRuntime341CatalogHistory(changed,baseline,prior,reviewed3412));
  }
  for(let index=1;index<current.length;index++){
    const changed=structuredClone(current);changed[index].sourceCommit='0'.repeat(40);
    assert.throws(()=>assertRuntime341CatalogHistory(changed,baseline,prior,reviewed3412));
  }
});
