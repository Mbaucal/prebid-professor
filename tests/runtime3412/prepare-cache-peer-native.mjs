/** Independent new-runtime cache inputs. No saved publisher or hosted mutations. */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {zipSync,unzipSync} from 'fflate';
import {descriptor as currentDescriptor,sourceComponents} from '../../.generated/runtime-3412-manifest.mjs';
import {descriptor as priorDescriptor} from '../../.generated/runtime-341-manifest.mjs';
import {createArtifactBuilder341} from '../../worker/runtime-341/artifact-candidate.mjs';
const old=process.argv.includes('--baseline341'),descriptor=old?priorDescriptor:currentDescriptor;
import {createArtifactBuilder3412} from '../../worker/runtime-3412/artifact-candidate.mjs';
import {previewInput} from '../../worker/runtime-3412/snapshot.mjs';
import {previewInput as priorInput} from '../../worker/runtime-341/snapshot.mjs';
import {prebidRequirements as priorRequirements} from '../../worker/runtime-341/prebid-requirements.mjs';
import {prebidRequirements} from '../../worker/runtime-3412/prebid-requirements.mjs';
import {inspectPrebidArtifact,parsePrebidHeader} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {runtime3412Source} from '../../scripts/prepare-runtime3412.mjs';
import {runtime341QaSnapshots} from '../../scripts/prepare-runtime341-qa.mjs';
const root=resolve(import.meta.dirname,'../..'),out=resolve(root,process.argv.includes('--out')?process.argv[process.argv.indexOf('--out')+1]:'.generated/3412-review/cache-native'+(old?'-old341':''));
try{await access(out);throw Error('Use a new output directory to preserve original QA bytes.');}catch(error){if(error.code!=='ENOENT')throw error;}
if(!old){const current=await runtime3412Source(root);assert.equal(current.codeSha256,descriptor.codeSha256,'Prepare the exact current registered 3.41.2 source before generating QA originals.');assert.deepEqual(current.components,sourceComponents);assert.equal(runtimeReleaseHistory.find(row=>row.id===descriptor.id&&row.version===descriptor.version)?.codeSha256,descriptor.codeSha256);}
const sha=value=>createHash('sha256').update(value instanceof ArrayBuffer?new Uint8Array(value):value).digest('hex');
const sdks=[{name:'1134',bytes:await readFile(resolve(root,'vendor/prebid/ad-viewability-11.34.0-1/prebid.js'))}];
if(process.env.TESSERA_3412_PRIVATE_SDK_ZIP){const bytes=unzipSync(await readFile(process.env.TESSERA_3412_PRIVATE_SDK_ZIP))['prebid.js'];assert.equal(sha(bytes),'c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098');sdks.push({name:'1111',bytes});}
const artifacts=[],originals=new Map();
for(const sdk of sdks)for(const scenario of (old?['reuse']:['reuse','expiry','rule','consent','return','invalid-deal','valid-deal','zero-deal','plain-zero'])){
 const snapshot=structuredClone(runtime341QaSnapshots().find(row=>row.key==='on-cache-long').snapshot),config=JSON.parse(snapshot.config.config_json);
 snapshot.site={...snapshot.site,id:'cache3412-native'};
 config.prebidBidCache={enabled:true,maxBidAgeSeconds:180,positionOverrides:{Primary:true,Peer:true}};
 config.runtimeControls.bidderRules={schemaVersion:1,enabled:true,rules:[{id:'pubmatic-desktop',name:'Primary desktop only',enabled:true,bidder:'pubmatic',positions:['Primary'],countries:{mode:'all',values:[],unknown:'allow'},devices:['desktop']}]};
 // Both viewports retain the same sizes; the rule test isolates bidder policy.
 snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:900,cmpTimeout:1500,refresh:{enabled:true,minSeconds:30,minViewPct:50,exitViewPct:25,accumulateViewTime:false,minGapSeconds:30,maxRefreshes:20,requirePreviousViewable:false,checkEveryMs:1000},lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0}})}];
 snapshot.config.config_json=JSON.stringify(config);
 const bytes=Uint8Array.from(sdk.bytes).buffer,header=parsePrebidHeader(new TextDecoder().decode(bytes)),input=(old?priorInput:previewInput)(snapshot,descriptor,'20261222_190000'),requirements=(old?priorRequirements:prebidRequirements)(input,undefined,header.version);
 const build={id:'cache-sdk',publisher_id:snapshot.site.id,status:'current',version:header.version,file_key:'publishers/'+snapshot.site.id+'/prebid-builds/cache-sdk/prebid.js',modules_json:JSON.stringify(header.modules)};
 const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(){return{size:bytes.byteLength,customMetadata:{sha256:sha(bytes),version:header.version},async arrayBuffer(){return bytes.slice(0);}};}});assert.equal(report.status,'checked',JSON.stringify(report.issues));
 const key=sdk.name+'-'+scenario,originalKey=JSON.stringify({snapshot,sdkSha256:sha(bytes)});
 let original=originals.get(originalKey);
 if(!original){original={key,candidate:await (old?createArtifactBuilder341:createArtifactBuilder3412)(descriptor)({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261222_190000',prebid:{bytes,report}})};originals.set(originalKey,original);}
 const candidate=original.candidate,folder=resolve(out,key);await mkdir(folder,{recursive:true});
 await writeFile(resolve(folder,'snapshot.json'),JSON.stringify(snapshot,null,2)+'\n');
 const zip=original.zip??(original.zip=zipSync(candidate.files));await writeFile(resolve(folder,'original.zip'),zip);
 artifacts.push({key,scenario,generatedOriginalKey:original.key,matrix:'cache-peer',mode:'on',explicit:true,projection:candidate.manifest.mode.projection,privateSdk:sdk.name==='1111',sdkVersion:header.version,sdkSha256:sha(bytes),folder,zipSha256:sha(zip),files:Object.fromEntries(Object.entries(candidate.files).map(([name,body])=>[name,{sha256:sha(body),byteSize:body.byteLength}]))});
}
await writeFile(resolve(out,'inputs.json'),JSON.stringify({kind:'runtime3412-independent-cache-originals',runtime:descriptor,sourceComponents,sourceHead:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),artifacts},null,2)+'\n');
console.log(JSON.stringify({artifacts:artifacts.length,inputs:resolve(out,'inputs.json'),runtimeSha256:descriptor.codeSha256}));
