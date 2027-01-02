import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {assertRuntime341CatalogHistory} from '../../scripts/prepare-runtime341-qa.mjs';

const read=commit=>JSON.parse(execFileSync('git',['show',commit+':worker/runtime/runtime-releases.json'],{encoding:'utf8'}));
const baseline=read('02cd8ff2b30057441a5e7ca7a6f005edcbd946a8'),prior=read('81f616899ed015639683b95596334d5d0bdce14e');
const reviewed3412=read('c4feba09ade3f656b69a290ad0ccbf182390e903');
const preview3=read('e776880d388e391332dcfa0b9b50f29481b8517d');
const current=JSON.parse(readFileSync('worker/runtime/runtime-releases.json','utf8'));
const canonical=value=>JSON.stringify(value,(_key,item)=>!item||typeof item!=='object'||Array.isArray(item)?item:Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])));
const check=rows=>assertRuntime341CatalogHistory(rows,baseline,prior,reviewed3412);

test('Preview4 is the only new record and preserves the complete frozen Preview3 catalog',()=>{
  assert.equal(current.length,65);
  assert.deepEqual(current.slice(1),preview3);
  const row=current[0];
  assert.equal(row.id,'ad-runtime-3.41.4-preview.4');
  assert.equal(row.version,'3.41.4-preview.4');
  assert.equal(row.channel,'preview');
  assert.equal(row.sourceCommit,'367ecdee8fca6e35c45247ee786e19646b37c362');
  assert.equal(row.codeSha256,'2e797e772b4d5f0077119a91a0fa408a534dc956353baa81079ef11340a786ba');
  assert.equal(row.sourceManifest,'scripts/prepare-runtime3414-preview4.mjs');
  assert.deepEqual(row.capabilities,preview3[0].capabilities);
  assert.equal(row.title,'Universal HTML 3.41.4 Preview4: GPT targeting');
  for(const term of ['GPT Config API','Sticky','position','Preview3','Preview4'])assert(row.changes.join(' ').includes(term),term);
  assert.equal(createHash('sha256').update(canonical(row)).digest('hex'),'694b746930e1e9c504cae9911ae6d0597d6ae94c185278fbf31088e56f9c645d');
  check(current);
  check(preview3);
});

test('Preview4 admission rejects source, metadata, history, order and insertion changes',()=>{
  for(const edit of [rows=>rows[0].sourceCommit='0'.repeat(40),rows=>rows[0].codeSha256='0'.repeat(64),
    rows=>rows[0].channel='stable',rows=>rows[0].changes.push('unreviewed'),rows=>rows[0].title='Unreviewed Preview4',
    rows=>rows[0].sourceManifest='scripts/prepare-runtime3414-preview3.mjs',rows=>rows[0].capabilities.pop(),
    rows=>rows.push({...rows[0]}),rows=>rows.unshift({...rows[0],id:'ad-runtime-3.42.0',version:'3.42.0'}),
    rows=>rows.splice(1,1),rows=>rows.splice(0,2,rows[1],rows[0]),rows=>rows.reverse()]){
    const changed=structuredClone(current);edit(changed);assert.throws(()=>check(changed));
  }
  for(let index=1;index<current.length;index++){
    const changed=structuredClone(current);changed[index].sourceCommit='0'.repeat(40);
    assert.throws(()=>check(changed));
  }
});
