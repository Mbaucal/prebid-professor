/** Direct-generated reader controls only. Never compiled/native acceptance. */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {runtime341QaSnapshots} from '../../scripts/prepare-runtime341-qa.mjs';
import {captureHtml3413TestOriginal,writeHtml3413TestFixture} from '../../scripts/html3413-test-parity.mjs';
import {descriptor} from '../../.generated/runtime-3413-manifest.mjs';
import {createArtifactBuilder3413} from '../../worker/runtime-3413/artifact-candidate.mjs';
import {previewInput} from '../../worker/runtime-3413/snapshot.mjs';
import {prebidRequirements} from '../../worker/runtime-3413/prebid-requirements.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {inspectPrebidArtifact,parsePrebidHeader} from '../../worker/runtime/prebid-artifact-check-v2.mjs';

const root=resolve(import.meta.dirname,'../..'),output=resolve(process.argv[2]);
await mkdir(output,{recursive:false});
const sha=raw=>createHash('sha256').update(raw).digest('hex'),entries=[],artifacts=[];
const sdk=new Uint8Array(await readFile(resolve(root,'vendor/prebid/ad-viewability-11.34.0-1/prebid.js')));
const header=parsePrebidHeader(new TextDecoder().decode(sdk)),snapshots=runtime341QaSnapshots();
for(const demand of ['gam','prebid'])for(const[takeover,frequency]of [['none',null],['interval-0',0],['interval-5',5]]){
  const enabled=demand==='prebid',key=enabled?(frequency===null?'on-refresh':'on-takeover'):(frequency===null?'off-baseline':'off-takeover');
  const snapshot=structuredClone(snapshots.find(row=>row.key===key).snapshot);
  snapshot.site.id='test-site';
  const config=JSON.parse(snapshot.config.config_json);
  if(frequency===null){
    snapshot.units.find(unit=>unit.code==='Peer').type='BTF';
    for(const rule of snapshot.rules){const value=JSON.parse(rule.rule_json);delete value.lazy;rule.rule_json=JSON.stringify(value);}
  }
  if(frequency!==null)config.runtimeControls.adPositions.Overlay.frequencyMinutes=frequency;
  snapshot.config.config_json=JSON.stringify(config);
  let prebid=null;
  if(enabled){
    const input=previewInput(snapshot,descriptor,'20261224_120000'),requirements=prebidRequirements(input,undefined,header.version);
    const build={id:'reader-control',publisher_id:'test-site',status:'current',version:header.version,file_key:'publishers/test-site/prebid-builds/reader-control/prebid.js',modules_json:JSON.stringify(header.modules)};
    const bytes=sdk.buffer.slice(sdk.byteOffset,sdk.byteOffset+sdk.byteLength);
    const report=await inspectPrebidArtifact({siteId:'test-site',builds:[build],requirements},{async get(){return {size:sdk.length,customMetadata:{sha256:sha(sdk),version:header.version},async arrayBuffer(){return bytes.slice(0);}};}});
    assert.equal(report.status,'checked',JSON.stringify(report.issues));prebid={bytes,report};
  }
  const before=structuredClone(snapshot),candidate=await createArtifactBuilder3413(descriptor)({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261224_120000',prebid,countryTarget:'test'});
  assert.deepEqual(snapshot,before);
  for(const path of ['site-runtime','saved-package']){
    const entry={config:`html3413-${demand}-${takeover}`,demand,takeover,path,version:'3.41.3',identical:true};
    artifacts.push(await captureHtml3413TestOriginal({entry,bundled:candidate.files,direct:candidate.files,snapshot,output,compiledSha256:'f'.repeat(64)}));entries.push(entry);
  }
}
const sourceHead=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
await writeHtml3413TestFixture({root,output,sourceHead,artifacts});
await writeFile(resolve(output,'manifest.json'),JSON.stringify({scope:'Direct-generated reader controls; no compiled or native acceptance.',compiledSha256:'f'.repeat(64),passed:true,outbound:0,failures:[],entries},null,2)+'\n');
console.log(JSON.stringify({scope:'reader controls only',output,sourceHead,originals:entries.length}));
