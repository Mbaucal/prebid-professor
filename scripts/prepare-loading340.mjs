// Local qualification with synthetic slot names, no paid ad server or publisher state.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {unzipSync} from 'fflate';
import {pathToFileURL} from 'node:url';
import {genericSnapshot,FIXTURE_STAMP} from '../tests/support/runtime3374-fixture.mjs';

const args=process.argv.slice(2), option=(key,fallback)=>args.includes(key)?args[args.indexOf(key)+1]:fallback;
const root=resolve(option('--root',resolve(import.meta.dirname,'..')));
const out=resolve(option('--out',resolve(import.meta.dirname,'../.generated/runtime340-acceptance/loading')));
const load=path=>import(pathToFileURL(resolve(root,path)).href);
const {descriptor}=await load('.generated/runtime-340-manifest.mjs');
const {buildArtifactCandidate}=await load('worker/runtime-340/artifact-candidate.mjs');
const {pinRuntime}=await load('worker/runtime/version-pin.mjs');
const {describeCandidate}=await load('worker/runtime/draft-release-store.mjs');
const pin=pinRuntime(descriptor,{allowPreview:true});
assert.equal(pin.runtimeVersion,'3.40.0');
const {snapshot}=genericSnapshot();
const config=JSON.parse(snapshot.config.config_json);
const add=(key,id,type='BTF')=>{
  snapshot.units.push({...snapshot.units[1],code:key,type,sort_order:1+snapshot.units.length});
  config.runtimeControls.publisherCompatibility.units[key]={domId:id,gamCode:'Ad'+key,position:'position-'+key};
};
add('Forced','eager');
add('Adaptive','story_adaptive');
add('Switch','switch');
add('Above','above','ATF');
for(let i=0;i<4;i++) add('Study'+i,'study'+i);
const base={mode:'lazy',distancePx:100};
config.runtimeControls.revenueOptimization={schemaVersion:1,scopes:{
  __BTF__:{all:base},DeferredRectangle:{desktop:{distancePx:450},mobile:{distancePx:180}},
  Forced:{all:{mode:'immediate'}},
  Switch:{desktop:{mode:'immediate'},mobile:{distancePx:70}},
  Above:{all:{...base,adaptive:true,maxPx:900,estimateMs:800}},
  Adaptive:{all:{adaptive:true,maxPx:650,estimateMs:250}},
  ...Object.fromEntries([0,1,2,3].map(i=>['Study'+i,{all:{adaptive:true,maxPx:600}}])),
}};
snapshot.config.config_json=JSON.stringify(config);
const candidate=await buildArtifactCandidate({snapshot,pin,buildTimestamp:FIXTURE_STAMP});
// The other profile has never saved a legacy Lazy rule. It must support
// the same settings, preserve the source snapshot and deliver a complete arm.
const withoutLazy=structuredClone(snapshot);
withoutLazy.rules=withoutLazy.rules.filter(r=>r.rule_key==='__DEFAULT__');
const before=JSON.stringify(withoutLazy);
const independent=await buildArtifactCandidate({snapshot:withoutLazy,pin,buildTimestamp:FIXTURE_STAMP});
assert.equal(JSON.stringify(withoutLazy),before);
const site=snapshot.site.id;
async function arm(value,note){
  const {descriptor:saved}=await describeCandidate(site,value);
  return {files:value.files,release:{siteId:site,id:saved.releaseId,note,runtime:pin}};
}
const {composeAbBundle}=await load('worker/experiments/ab-bundle.mjs');
const {zip,record}=await composeAbBundle({site,a:await arm(candidate,'Saved lazy rules'),b:await arm(independent,'Device rules only'),
  name:'Device loading',testId:'load_340',trafficBPercent:100});
assert.equal(record.loader.version,'1.6.0');
assert.deepEqual(unzipSync(zip)[record.arms.B.path],independent.files['ads.min.js']);
await mkdir(out,{recursive:true});
for(const [file,bytes] of Object.entries(candidate.files))await writeFile(resolve(out,file),bytes);
await writeFile(resolve(out,'device-test.zip'),zip);
await writeFile(resolve(out,'device-test.json'),JSON.stringify(record));
console.log('3.40.0 device loading qualification '+descriptor.codeSha256+' in '+out);
