/** Exact generated 3.32 arms behind the shipped, uncounted A/B loader.
 * Uses an existing pinned native Prebid build. Never fetches/builds/deploys.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,readdir,symlink,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {descriptor as rawDescriptor} from '../.generated/runtime-332-manifest.mjs';
import {previewInput} from '../worker/runtime-332/snapshot.mjs';
import {buildArtifactCandidate} from '../worker/runtime-332/artifact-candidate.mjs';
import {pinRuntime,validateRuntimeDescriptor} from '../worker/runtime/version-pin.mjs';
import {inspectPrebidArtifact} from '../worker/runtime/prebid-artifact-check-v2.mjs';
import {prebidRequirements} from '../worker/runtime-332/prebid-requirements.mjs';
import {describeCandidate} from '../worker/runtime/draft-release-store.mjs';
import {composeAbBundle} from '../worker/experiments/ab-bundle.mjs';
import {AB_LOADER_CONFIG_SCHEMA,renderAbLoader} from '../worker/experiments/ab-loader-1.5.0.mjs';
import {bidCacheSite} from '../tests/runtime/bid-cache323-site.mjs';

const root=resolve(import.meta.dirname,'..'),options={};
for(let i=2;i<process.argv.length;i+=2){
  const key=process.argv[i],value=process.argv[i+1];
  assert(['--prebid','--out','--feedback','--dynamic'].includes(key)&&value&&!Object.hasOwn(options,key),'Use --prebid <approved pinned build> --out <empty evidence directory> [--feedback on|off]');
  if(key==='--feedback'||key==='--dynamic'){assert(['on','off'].includes(value));options[key]=value;}else options[key]=resolve(value);
}
assert(options['--prebid'],'Supply the approved native 11.34.0 display build.');
const feedback=options['--feedback']==='on',dynamic=options['--dynamic']!=='off';
const native=options['--prebid'],out=options['--out']??resolve(root,'.generated/runtime332-browser');
assert.equal((await readdir(out).catch(error=>{if(error.code==='ENOENT')return [];throw error;})).length,0,'Do not overwrite existing evidence.');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const integrity=bytes=>'sha384-'+createHash('sha384').update(bytes).digest('base64');
const prebidBytes=await readFile(resolve(native,'prebid.js'));
const prebid=JSON.parse(await readFile(resolve(native,'prebid-config.json'),'utf8'));
let nativeBuild;
try{nativeBuild=JSON.parse(await readFile(resolve(native,'manifest.json'),'utf8'));}
catch(error){
 if(error.code!=='ENOENT')throw error;
 assert.equal(prebid.version,'11.34.0');
 assert.equal(hash(prebidBytes),'384daae36c4fb334e16229d7f3e4b7a2c2caf9c0344580bdca7b185c756bb10b','Only the existing checked vendor build may omit a separate build receipt.');
 assert(!prebid.modules.includes('gptPreAuction'));
 nativeBuild={kind:'existing-vendored-native-build',version:prebid.version,buildSha256:hash(prebidBytes)};
}
const pins={'11.11.0':'0f6ba177203d5f63e0a11453ed0c887fcf5efe33','11.34.0':'195e0c6069928ed906bde550cb4e4183d1dc8474'};
if(nativeBuild.sourceCommit)assert.equal(nativeBuild.sourceCommit,pins[prebid.version]);
assert.equal(hash(prebidBytes),nativeBuild.buildSha256);
for(const module of ['openxBidAdapter','pubmaticBidAdapter'])assert(prebid.modules.includes(module),'Missing actual upstream '+module);

function snapshotFor(cache){
  const snapshot=bidCacheSite({cache:{enabled:cache,maxBidAgeSeconds:120},takeOver:true});
  snapshot.site={id:'placement-site',name:'Placement native QA',domain:'placement.example.invalid',gam_path:'/999,123/placement/'};
  snapshot.units.push({code:'Sticky',type:'ATF',media_type:'banner',size_map_key:'display',enabled:1,sort_order:3});
  snapshot.units.find(unit=>unit.code==='P1').type='BTF';
  snapshot.maps=snapshot.maps.map(map=>({...map,map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])}));
  snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0},timeout:1500,cmpTimeout:10000,
    refresh:{enabled:true,minSeconds:30,minViewPct:0,requirePreviousViewable:false,checkEveryMs:1000}})},
  {rule_key:'P1',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:200,renderMarginPx:0}})}];
  const config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.bidViewability={enabled:feedback,firePixels:false};
  config.runtimeControls.floors={enabled:true,currency:'EUR',hardFloor:0.04,bidderFloors:{},rules:{'banner|300x250':0.04}};
  config.runtimeControls.dynamicFloors={enabled:dynamic,endpoint:'https://floors.example.invalid/model.json'};
  config.userSync={syncEnabled:false,syncsPerBidder:0,syncDelay:0,auctionDelay:0,userIds:[]};
  config.prebidBidCache.positionOverrides={Overlay:true,Sticky:true};
  config.runtimeControls.sticky={bottomAdUnitId:'Sticky'};
  config.runtimeControls.schain={enabled:true,version:'1.0',complete:1,nodes:[{asi:'site.example.invalid',sid:'site',hp:1}]};
  config.runtimeControls.adPositions.Overlay={...config.runtimeControls.adPositions.Overlay,demand:'site',frequencyMinutes:5,desktopSeconds:1,mobileSeconds:1};
  config.runtimeControls.placementSignals={schemaVersion:1,units:{Billboard:{pos:1,devices:{mobile:3}},P1:{pos:3},Overlay:{pos:7},Sticky:{pos:5}}};
  snapshot.config.config_json=JSON.stringify(config);
  return snapshot;
}
const descriptor=validateRuntimeDescriptor(rawDescriptor);
assert.equal(descriptor.id,'ad-runtime-3.32.0');
const files={},storage={},packages=[],arms={};
async function put(relative,bytes){
  const compressed=relative.endsWith('.js'),path=resolve(out,relative+(compressed?'.gz':''));
  await mkdir(dirname(path),{recursive:true});await writeFile(path,compressed?gzipSync(bytes):bytes,{flag:'wx'});
  files[relative]=hash(bytes);if(compressed)storage[relative]='gzip';
}
for(const side of ['A','B']){
  const snapshot=snapshotFor(side==='B');
  const requirements=prebidRequirements(previewInput(snapshot,descriptor,'20261207_120000'),JSON.parse(snapshot.config.config_json),prebid.version);
  assert.deepEqual(requirements.issues,[]);
  const bytes=prebidBytes.buffer.slice(prebidBytes.byteOffset,prebidBytes.byteOffset+prebidBytes.byteLength);
  const build={id:'native',publisher_id:snapshot.site.id,status:'current',version:prebid.version,
    file_key:`publishers/${snapshot.site.id}/prebid-builds/native/prebid.js`,modules_json:JSON.stringify(prebid.modules)};
  const object={size:bytes.byteLength,customMetadata:{sha256:hash(prebidBytes),version:prebid.version},async arrayBuffer(){return bytes;}};
  const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(){return object;}});
  assert.equal(report.status,'checked',JSON.stringify(report));
  const generated=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261207_120000',prebid:{bytes,report}});
  const {descriptor:saved}=await describeCandidate(snapshot.site.id,generated);
  arms[side]={files:generated.files,release:{id:saved.releaseId,siteId:snapshot.site.id,note:'Native placement '+side}};
}
const bundle=await composeAbBundle({site:'placement-site',a:arms.A,b:arms.B,trafficBPercent:50,testId:'placement_332',name:'Local native placement proof',loaderVersion:'1.5.0'});
assert.equal(bundle.record.loader.version,'1.5.0');
for(const program of ['ads.js','ads.min.js']){
  const folder=program==='ads.js'?'readable':'minified';
  const config={schema:AB_LOADER_CONFIG_SCHEMA,id:bundle.record.id,site:bundle.record.site,testId:bundle.record.testId,name:bundle.record.name,
    trafficBPercent:50,arms:structuredClone(bundle.record.arms),loader:bundle.record.loader};
  for(const side of ['A','B']){
    const source=arms[side].files[program];config.arms[side].sha256=hash(source);config.arms[side].integrity=integrity(source);
    await put(`${folder}/${config.arms[side].path}`,source);
  }
  const entry=new TextEncoder().encode(renderAbLoader(config));
  for(const bytes of [entry,...['A','B'].map(side=>arms[side].files[program])])assert(!/tessera/i.test(new TextDecoder().decode(bytes)),'Owned branding escaped clean fixture.');
  if(program==='ads.min.js')assert.deepEqual(entry,bundle.files['ads.js']);
  await put(`${folder}/ads.js`,entry);
  await symlink(resolve(native,'prebid.js'),resolve(out,folder,'prebid.js'));files[`${folder}/prebid.js`]=hash(prebidBytes);
  packages.push({version:'3.32.0',program,folder,runtime:descriptor,config,generated:Object.fromEntries(['A','B'].map(side=>[side,{sha256:hash(arms[side].files[program]),release:arms[side].release.id}]))});
}
const gpt=JSON.parse(await readFile(resolve(root,'vendor/gpt/m202611120201/manifest.json'),'utf8'));
for(const entry of gpt.files)assert.equal(hash(await readFile(resolve(root,'vendor/gpt/m202611120201',entry.file))),entry.sha256);
await put('manifest.json',JSON.stringify({schemaVersion:1,version:'3.32.0',feedback,dynamic,prebid,nativeBuild,hasNativeGptPreAuction:prebid.modules.includes('gptPreAuction'),gpt,files,storage,packages,
  scope:'Exact generated readable/minified programs behind shipped uncounted loader1.5, real pinned OpenX and PubMatic HTTP serialization and native GPT; every HTTP request intercepted locally. Does not prove remote acceptance, live consent, deployed bytes, fill or revenue.'},null,2)+'\n');
console.log(JSON.stringify({out,nativePrebid:prebid.version,programs:packages.length,arms:2,loader:'1.5.0',counted:false,feedback}));
