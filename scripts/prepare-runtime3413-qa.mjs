/** Fresh 3.41.3 originals. These inputs are not native/hosted qualification. */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {zipSync,unzipSync} from 'fflate';
import {descriptor,sourceComponents} from '../.generated/runtime-3413-manifest.mjs';
import {createArtifactBuilder3413} from '../worker/runtime-3413/artifact-candidate.mjs';
import {previewInput} from '../worker/runtime-3413/snapshot.mjs';
import {prebidRequirements} from '../worker/runtime-3413/prebid-requirements.mjs';
import {inspectPrebidArtifact,parsePrebidHeader} from '../worker/runtime/prebid-artifact-check-v2.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {runtime3413Source} from './prepare-runtime3413.mjs';
import {runtimeReleaseHistory} from '../worker/runtime/runtime-release-history.mjs';
import {runtime341QaSnapshots} from './prepare-runtime341-qa.mjs';

const root=resolve(import.meta.dirname,'..'),stamp='20261224_120000';
export const PRIVATE_SDK_SHA256='c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098';
// Rule controls preserve the separately archived effective lazy intent. They
// are synthetic inventories, never a recovered publisher source snapshot.
export const configuredRuleControls={
 alo:{archiveSha256:'2aaf47bbe34b9cbb11f321101377a91ee702523bbba9636d815a7231a4cecc60',configSha256:'1bea91181b9fa6ea122508ae52aca74ac777819a0552424363457806ce380df1',lazyRules:{__BTF__:{enabled:true,fetchMarginPx:500,renderMarginPx:500}}},
 novosti:{archiveSha256:'1fa9b2d709d4fe37e675dafee751e722c7b80b74acdf03128d8f984e12f050bc',configSha256:'bafe51026fb0e2c774ea4a81fec91f12077d3e66b1c48055c2f8155245a07cf3',lazyRules:{__ATF__:{enabled:false,fetchMarginPx:0,renderMarginPx:0},__BTF__:{enabled:true,fetchMarginPx:500,renderMarginPx:500}}}
};
const sha=bytes=>createHash('sha256').update(bytes instanceof ArrayBuffer?new Uint8Array(bytes):bytes).digest('hex');
const refresh={enabled:true,minSeconds:30,minViewPct:50,exitViewPct:25,accumulateViewTime:false,minGapSeconds:30,maxRefreshes:20,requirePreviousViewable:false,checkEveryMs:1000};
export function runtime3413QaSnapshots(){
 const originals=runtime341QaSnapshots(),rows=[];
 for(const mode of ['on','off','off-extended'])for(const scenario of ['lazy-lifecycle','sticky-global-off','tabs']){
  const parent=scenario==='sticky-global-off'?'on-sticky-global-off':'on-refresh';
  const snapshot=structuredClone(originals.find(row=>row.key===parent).snapshot),config=JSON.parse(snapshot.config.config_json);
  snapshot.site={...snapshot.site,id:'qa3413-native',name:'HTML3413 synthetic native'};config.enablePrebid=mode==='on';
  if(mode==='off-extended'){
   const ext=originals.find(row=>row.key==='off-takeover').snapshot,c=JSON.parse(ext.config.config_json);
   // A saved dormant special position selects the extended projection while
   // leaving exactly the two healthy display roles (plus Sticky when selected).
   config.runtimeControls.adPositions=c.runtimeControls.adPositions;
   snapshot.units.push({...ext.units.find(row=>row.code==='Overlay'),enabled:0});
   config.runtimeControls.publisherCompatibility.units.Overlay=c.runtimeControls.publisherCompatibility.units.Overlay;
  }
  if(scenario==='lazy-lifecycle'){
   snapshot.units.find(row=>row.code==='Peer').type='BTF';
   snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:900,cmpTimeout:1500,refresh})}];
   assert(snapshot.rules.every(row=>!Object.hasOwn(JSON.parse(row.rule_json),'lazy')));
  }
  snapshot.config.config_json=JSON.stringify(config);
  rows.push({key:(scenario==='lazy-lifecycle'?'lazy':scenario==='sticky-global-off'?'sticky':'tab')+'-'+mode,
   mode,explicit:scenario!=='lazy-lifecycle',scenario,snapshot});
 }
 for(const [publisher,source]of Object.entries(configuredRuleControls)){
  const snapshot=structuredClone(rows.find(row=>row.key==='lazy-off').snapshot);
  snapshot.site={...snapshot.site,id:'qa3413-configured-'+publisher,name:'HTML3413 synthetic '+publisher+' archived-rule control'};
  snapshot.rules.push(...Object.entries(source.lazyRules).map(([rule_key,lazy])=>({rule_key,rule_json:JSON.stringify({lazy})})));
  rows.push({key:'configured-'+publisher+'-off',mode:'off',explicit:true,scenario:'configured-500',
   ruleControl:{publisher,scope:'synthetic-inventory-archived-effective-rule-control',...source},snapshot});
 }
 return rows;
}

async function checked(snapshot,sdk){
 const bytes=Uint8Array.from(sdk).buffer;
 const header=parsePrebidHeader(new TextDecoder().decode(bytes)),input=previewInput(snapshot,descriptor,stamp),requirements=prebidRequirements(input,undefined,header.version);
 const build={id:'qa3413-sdk',publisher_id:snapshot.site.id,status:'current',version:header.version,file_key:'publishers/'+snapshot.site.id+'/prebid-builds/qa3413-sdk/prebid.js',modules_json:JSON.stringify(header.modules)};
 const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(){return {size:bytes.byteLength,customMetadata:{sha256:sha(bytes),version:header.version},async arrayBuffer(){return bytes.slice(0);}};}});
 assert.equal(report.status,'checked',JSON.stringify(report.issues));return {bytes,report};
}
async function main(){
 const out=resolve(root,process.argv[2]??'.generated/runtime3413-qa');await mkdir(out,{recursive:false});
 const fresh=await runtime3413Source(root);assert.equal(fresh.codeSha256,descriptor.codeSha256);assert.deepEqual(fresh.components,sourceComponents);
 const release=runtimeReleaseHistory.find(row=>row.id===descriptor.id&&row.version===descriptor.version);assert.equal(release?.codeSha256,descriptor.codeSha256);
 const artifacts=[],rows=runtime3413QaSnapshots();
 const sdkPath=process.env.TESSERA_3413_PRIVATE_SDK_ZIP;
 const sourceZip=sdkPath?await readFile(sdkPath):null;
 const sdk=sourceZip?unzipSync(sourceZip)['prebid.js']:await readFile(resolve(root,'vendor/prebid/ad-viewability-11.34.0-1/prebid.js'));
 const expectedSdk=sourceZip?PRIVATE_SDK_SHA256:'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc';
 assert(sdk&&sha(sdk)===expectedSdk,'Use the exact separately pinned SDK original.');
 const sdkSource={kind:sourceZip?'authorized-original-zip':'checked-in-public-sdk',zipSha256:sourceZip?sha(sourceZip):null,member:'prebid.js',sha256:expectedSdk,version:sourceZip?'11.11.0':'11.34.0'};

 for(const row of rows){
  const folder=resolve(out,row.key);await mkdir(folder,{recursive:true});
  const candidate=await createArtifactBuilder3413(descriptor)({snapshot:row.snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:stamp,prebid:row.mode==='on'?await checked(row.snapshot,sdk):null});
  await writeFile(resolve(folder,'snapshot.json'),JSON.stringify(row.snapshot,null,2)+'\n');
  for(const[name,body]of Object.entries(candidate.files)){if(sourceZip&&name==='prebid.js')continue;await writeFile(resolve(folder,name),body);}
  assert.deepEqual(candidate.manifest.runtime,pinRuntime(descriptor,{allowPreview:true}));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(candidate.files['config.json'])).runtime,candidate.manifest.runtime);
  const zip=zipSync(candidate.files);await writeFile(resolve(folder,'original.zip'),zip);
  artifacts.push({...row,snapshot:undefined,sdkSource:row.mode==='on'?sdkSource:null,folder,projection:candidate.manifest.mode.projection,zipSha256:sha(zip),files:Object.fromEntries(Object.entries(candidate.files).map(([name,body])=>[name,{sha256:sha(body),byteSize:body.byteLength}]))});
 }
 const head=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
 await writeFile(resolve(out,'inputs.json'),JSON.stringify({schemaVersion:1,kind:'runtime3413-fresh-local-originals',sourceHead:head,runtime:descriptor,sourceComponents,artifacts,scope:'Local generated originals; hosted TEST and complete native acceptance remain separate.'},null,2)+'\n');
 console.log(JSON.stringify({out,sourceHead:head,runtimeSha256:descriptor.codeSha256,artifacts:artifacts.length}));
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename))await main();
