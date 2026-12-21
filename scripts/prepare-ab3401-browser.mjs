// Generate two real HTML releases, save their A/B packages and qualify the
// downloaded bytes. Every input, storage operation and collector is synthetic.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {unzipSync} from 'fflate';
import {buildArtifactCandidate} from '../worker/runtime-3401/artifact-candidate.mjs';
import {descriptor} from '../.generated/runtime-3401-manifest.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {describeCandidate} from '../worker/runtime/draft-release-store.mjs';
import {genericSnapshot,FIXTURE_STAMP} from '../tests/support/runtime3374-fixture.mjs';
import {memoryR2} from '../tests/support/memory-r2.mjs';
import {pageCountingConfig} from '../tests/support/ab-page-count-page.mjs';
import {createAbTest,readAbZip} from '../worker/experiments/ab-store.mjs';

const out=process.argv[2]?resolve(process.argv[2]):resolve(import.meta.dirname,'../.generated/ab3401-browser');
await mkdir(out,{recursive:true});

async function release(side) {
  const {snapshot}=genericSnapshot(), siteId=snapshot.site.id;
  const config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.publisherCompatibility.articleTagsMode='multiple';
  config.runtimeControls.revenueOptimization={schemaVersion:1,scopes:{__DEFAULT__:{refreshBatchWindowMs:side==='A'?2000:250}}};
  snapshot.config.config_json=JSON.stringify(config);
  const defaults=JSON.parse(snapshot.rules[0].rule_json);
  defaults.refresh.enabled=true;
  snapshot.rules[0].rule_json=JSON.stringify(defaults);
  const pin=pinRuntime(descriptor,{allowPreview:true});
  const candidate=await buildArtifactCandidate({snapshot,pin,buildTimestamp:FIXTURE_STAMP});
  const {descriptor:source}=await describeCandidate(siteId,candidate);
  return {files:candidate.files,release:{siteId,id:source.releaseId,note:side,runtime:pin}};
}
const a=await release('A'), b=await release('B'), site=a.release.siteId;
assert.notDeepEqual(a.files['ads.min.js'],b.files['ads.min.js']);
for (const counted of [false,true]) for (const side of ['A','B']) {
  const {bucket}=memoryR2(), testId='ab3401_'+side.toLowerCase()+(counted?'_counted':'');
  const {record}=await createAbTest(bucket,{site,actor:{email:'qa@example.invalid'},a,b,name:'Verify 3.40.1',testId,
    trafficBPercent:side==='B'?100:0,...(counted?{pageCounting:pageCountingConfig()}: {})});
  assert.equal(record.loader.version,counted?'1.6.3':'1.6.2');
  const {bytes}=await readAbZip(bucket,site,record.id), delivered=unzipSync(bytes);
  for (const [key,source] of Object.entries({A:a,B:b})) assert.deepEqual(delivered[record.arms[key].path],source.files['ads.min.js']);
  await writeFile(resolve(out,testId+'.zip'),bytes);
  await writeFile(resolve(out,testId+'.json'),JSON.stringify(record));
}
console.log('Saved and downloaded 4 synthetic A/B packages with unchanged 3.40.1 releases at '+descriptor.codeSha256);
