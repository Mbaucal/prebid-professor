/** Build exact 3.33 readable/minified fixtures from a checked existing native
 * Prebid build. No fetch, deployment, hosted write or paid demand is performed. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,readdir,symlink,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {descriptor as rawDescriptor} from '../.generated/runtime-333-manifest.mjs';
import {previewInput} from '../worker/runtime-333/snapshot.mjs';
import {buildArtifactCandidate} from '../worker/runtime-333/artifact-candidate.mjs';
import {prebidRequirements} from '../worker/runtime-333/prebid-requirements.mjs';
import {pinRuntime,validateRuntimeDescriptor} from '../worker/runtime/version-pin.mjs';
import {inspectPrebidArtifact} from '../worker/runtime/prebid-artifact-check-v2.mjs';
import {bidCacheSite} from '../tests/runtime/bid-cache323-site.mjs';

const root=resolve(import.meta.dirname,'..'),options={};
for(let i=2;i<process.argv.length;i+=2){
  const key=process.argv[i],value=process.argv[i+1];
  assert(['--prebid','--out'].includes(key)&&value&&!Object.hasOwn(options,key),'Use --prebid <checked existing build> --out <empty evidence directory>.');
  options[key]=resolve(value);
}
const native=options['--prebid']??resolve(root,'vendor/prebid/ad-viewability-11.34.0-1');
const out=options['--out']??resolve(root,'.generated/keyword-gate-native');
assert.equal((await readdir(out).catch(e=>{if(e.code==='ENOENT')return [];throw e;})).length,0,'Do not overwrite native QA evidence.');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sdk=await readFile(resolve(native,'prebid.js'));
const prebid=JSON.parse(await readFile(resolve(native,'prebid-config.json'),'utf8'));
const nativeBuild=JSON.parse(await readFile(resolve(native,'manifest.json'),'utf8'));
const pins={'11.11.0':'0f6ba177203d5f63e0a11453ed0c887fcf5efe33','11.34.0':'195e0c6069928ed906bde550cb4e4183d1dc8474'};
assert.equal(nativeBuild.sourceCommit,pins[prebid.version]);
assert.equal(nativeBuild.buildSha256,hash(sdk));
assert.deepEqual(nativeBuild.modules,prebid.modules);
for(const module of ['openxBidAdapter','pubmaticBidAdapter','consentManagementTcf','schain'])assert(prebid.modules.includes(module),'Missing actual upstream '+module);
const descriptor=validateRuntimeDescriptor(rawDescriptor);
assert.equal(descriptor.id,'ad-runtime-3.33.0');
const files={},storage={},packages=[];
async function put(relative,bytes){
  const compressed=relative.endsWith('.js'),path=resolve(out,relative+(compressed?'.gz':''));
  await mkdir(dirname(path),{recursive:true});await writeFile(path,compressed?gzipSync(bytes):bytes,{flag:'wx'});
  files[relative]=hash(bytes);if(compressed)storage[relative]='gzip';
}
const cases=[
  {name:'off',enabled:false,pauseRefresh:true,cache:true,takeOver:false},
  {name:'pause',enabled:true,pauseRefresh:true,cache:true,takeOver:false},
  {name:'refresh',enabled:true,pauseRefresh:false,cache:true,takeOver:false},
  {name:'uncached',enabled:true,pauseRefresh:true,cache:false,takeOver:false},
  {name:'takeover',enabled:true,pauseRefresh:true,cache:true,takeOver:true},
];
for(const variant of cases){
  const snapshot=bidCacheSite({cache:{enabled:variant.cache,maxBidAgeSeconds:120},takeOver:variant.takeOver});
  snapshot.site={id:'keyword-site',name:'Synthetic keyword native QA',domain:'keyword.example.invalid',gam_path:'/999,123/keyword/'};
  snapshot.units.push({code:'Sticky',type:'ATF',media_type:'banner',size_map_key:'display',enabled:1,sort_order:3});
  snapshot.units.find(unit=>unit.code==='P1').type='BTF';
  snapshot.maps=snapshot.maps.map(map=>({...map,map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])}));
  snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0},timeout:1500,cmpTimeout:10000,
    refresh:{enabled:true,minSeconds:30,minViewPct:0,requirePreviousViewable:false,checkEveryMs:1000}})},
    {rule_key:'P1',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:200,renderMarginPx:0}})}];
  const config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.keywordGate={enabled:variant.enabled,key:'control_mode',values:['promo'],pauseRefresh:variant.pauseRefresh};
  config.runtimeControls.bidViewability={enabled:false,firePixels:false};
  config.runtimeControls.dynamicFloors={enabled:false,endpoint:''};
  config.userSync={syncEnabled:false,syncsPerBidder:0,syncDelay:0,auctionDelay:0,userIds:[]};
  config.prebidBidCache.positionOverrides={Sticky:true,...(variant.takeOver?{Overlay:true}:{})};
  config.runtimeControls.sticky={bottomAdUnitId:'Sticky'};
  config.runtimeControls.schain={enabled:true,version:'1.0',complete:1,nodes:[{asi:'site.example.invalid',sid:'site',hp:1}]};
  if(variant.takeOver)config.runtimeControls.adPositions.Overlay={...config.runtimeControls.adPositions.Overlay,demand:'site',frequencyMinutes:0,desktopSeconds:1,mobileSeconds:1};
  snapshot.config.config_json=JSON.stringify(config);
  const input=previewInput(snapshot,descriptor,'20261210_120000');
  const requirements=prebidRequirements(input,config,prebid.version);assert.deepEqual(requirements.issues,[]);
  const bytes=sdk.buffer.slice(sdk.byteOffset,sdk.byteOffset+sdk.byteLength);
  const build={id:'native',publisher_id:snapshot.site.id,status:'current',version:prebid.version,
    file_key:`publishers/${snapshot.site.id}/prebid-builds/native/prebid.js`,modules_json:JSON.stringify(prebid.modules)};
  const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(){return {size:bytes.byteLength,
    customMetadata:{sha256:hash(sdk),version:prebid.version},async arrayBuffer(){return bytes;}};}});
  assert.equal(report.status,'checked',JSON.stringify(report));
  const generated=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261210_120000',prebid:{bytes,report}});
  for(const program of ['ads.js','ads.min.js']){
    const relative=variant.name+'/'+program;
    assert(!/tessera/i.test(new TextDecoder().decode(generated.files[program])),'No owned public branding.');
    await put(relative,generated.files[program]);
    packages.push({variant:variant.name,program,path:relative,settings:config.runtimeControls.keywordGate,cache:variant.cache,takeOver:variant.takeOver,
      sha256:hash(generated.files[program]),runtime:descriptor});
  }
  await put(variant.name+'/config.json',generated.files['config.json']);
}
await mkdir(out,{recursive:true});await symlink(resolve(native,'prebid.js'),resolve(out,'prebid.js'));files['prebid.js']=hash(sdk);
const gpt=JSON.parse(await readFile(resolve(root,'vendor/gpt/m202611120201/manifest.json'),'utf8'));
for(const entry of gpt.files)assert.equal(hash(await readFile(resolve(root,'vendor/gpt/m202611120201',entry.file))),entry.sha256);
await put('manifest.json',JSON.stringify({schemaVersion:1,version:'3.33.0',prebid,nativeBuild,gpt,files,storage,packages,
  scope:'Exact compiled readable/minified 3.33, checked native OpenX/PubMatic and pinned native GPT. All HTTP must be intercepted by the verifier; not a hosted publisher or SSP acceptance.'},null,2)+'\n');
console.log(JSON.stringify({out,version:'3.33.0',nativePrebid:prebid.version,programs:packages.length,variants:cases.map(x=>x.name)}));
