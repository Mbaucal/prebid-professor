/** Original, unmodified 3.41.2 ZIPs for the native late-response boundary. */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {zipSync,unzipSync} from 'fflate';
import {descriptor,sourceComponents} from '../../.generated/runtime-3412-manifest.mjs';
import {createArtifactBuilder3412} from '../../worker/runtime-3412/artifact-candidate.mjs';
import {previewInput} from '../../worker/runtime-3412/snapshot.mjs';
import {prebidRequirements} from '../../worker/runtime-3412/prebid-requirements.mjs';
import {inspectPrebidArtifact,parsePrebidHeader} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {runtime3412Source} from '../../scripts/prepare-runtime3412.mjs';
import {runtime341QaSnapshots} from '../../scripts/prepare-runtime341-qa.mjs';

const root=resolve(import.meta.dirname,'../..');
const out=resolve(root,process.argv.includes('--out')?process.argv[process.argv.indexOf('--out')+1]:'.generated/3412-review/late-native');
try{await access(out);throw Error('Use a new output directory; original QA bytes are immutable.');}catch(error){if(error.code!=='ENOENT')throw error;}
const current=await runtime3412Source(root);
assert.equal(current.codeSha256,descriptor.codeSha256,'Prepare the exact registered 3.41.2 source first.');
assert.deepEqual(current.components,sourceComponents);
assert.equal(runtimeReleaseHistory.find(row=>row.id===descriptor.id&&row.version===descriptor.version)?.codeSha256,descriptor.codeSha256);
const sha=body=>createHash('sha256').update(body instanceof ArrayBuffer?new Uint8Array(body):body).digest('hex');
const sdks=[{name:'1134',bytes:await readFile(resolve(root,'vendor/prebid/ad-viewability-11.34.0-1/prebid.js'))}];
assert.equal(sha(sdks[0].bytes),'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc');
if(process.env.TESSERA_3412_PRIVATE_SDK_ZIP){
  // The private SDK is read in memory from its acquired original ZIP. It is
  // only persisted inside a new original candidate ZIP, never as a loose file.
  const bytes=unzipSync(await readFile(process.env.TESSERA_3412_PRIVATE_SDK_ZIP))['prebid.js'];
  assert.equal(sha(bytes),'c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098');
  sdks.push({name:'1111',bytes});
}
const artifacts=[];
for(const sdk of sdks)for(const cache of [false,true]){
  const key='late-cache-'+(cache?'on':'off')+(sdk.name==='1111'?'-1111':'');
  const snapshot=structuredClone(runtime341QaSnapshots().find(row=>row.key==='on-cache-long').snapshot);
  snapshot.site={...snapshot.site,id:'late3412-native',name:'HTML 3.41.2 synthetic late boundary'};
  const config=JSON.parse(snapshot.config.config_json);
  config.prebidBidCache={enabled:cache,maxBidAgeSeconds:180,positionOverrides:{Primary:cache,Peer:cache}};
  config.runtimeControls.bidderRules={schemaVersion:1,enabled:false,rules:[]};
  snapshot.units.forEach(unit=>{unit.type='ATF';});
  snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:900,cmpTimeout:1500,
    refresh:{enabled:true,minSeconds:30,minViewPct:50,exitViewPct:25,accumulateViewTime:false,minGapSeconds:30,maxRefreshes:20,requirePreviousViewable:false,checkEveryMs:1000},
    lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0}})}];
  snapshot.config.config_json=JSON.stringify(config);
  const bytes=Uint8Array.from(sdk.bytes).buffer,header=parsePrebidHeader(new TextDecoder().decode(bytes));
  const input=previewInput(snapshot,descriptor,'20261223_120000'),requirements=prebidRequirements(input,undefined,header.version);
  const build={id:'late-sdk',publisher_id:snapshot.site.id,status:'current',version:header.version,
    file_key:'publishers/'+snapshot.site.id+'/prebid-builds/late-sdk/prebid.js',modules_json:JSON.stringify(header.modules)};
  const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(){return{
    size:bytes.byteLength,customMetadata:{sha256:sha(bytes),version:header.version},async arrayBuffer(){return bytes.slice(0);}};}});
  assert.equal(report.status,'checked',JSON.stringify(report.issues));
  const candidate=await createArtifactBuilder3412(descriptor)({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),
    buildTimestamp:'20261223_120000',prebid:{bytes,report}});
  const folder=resolve(out,key),zip=zipSync(candidate.files);await mkdir(folder,{recursive:true});
  await writeFile(resolve(folder,'snapshot.json'),JSON.stringify(snapshot,null,2)+'\n');
  await writeFile(resolve(folder,'original.zip'),zip);
  artifacts.push({key,scenario:'late-bid',matrix:'late-bid',mode:'on',explicit:true,cacheEnabled:cache,
    projection:candidate.manifest.mode.projection,privateSdk:sdk.name==='1111',sdkVersion:header.version,sdkSha256:sha(bytes),
    folder,zipSha256:sha(zip),files:Object.fromEntries(Object.entries(candidate.files).map(([name,body])=>[name,{sha256:sha(body),byteSize:body.byteLength}]))});
}
await writeFile(resolve(out,'inputs.json'),JSON.stringify({kind:'runtime3412-late-native-originals',runtime:descriptor,
  sourceComponents,sourceHead:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),artifacts},null,2)+'\n');
console.log(JSON.stringify({artifacts:artifacts.length,inputs:resolve(out,'inputs.json'),runtimeSha256:descriptor.codeSha256}));
