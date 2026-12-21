import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {html341PackageFixture} from '../support/html341-package-fixture.mjs';
import {isolatedStore} from '../support/isolated-draft-store.mjs';
import {describeCandidate,saveDraftRelease,readDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
import {readPackage,packageAssetResponse,packageDownload} from '../../worker/site-runtime/releases.mjs';
import {downloadStoredPackage} from '../../src/download/saved-package.mjs';

const encode=value=>new TextEncoder().encode(JSON.stringify(value));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function rehash(value){
  value.files['config.json']=encode(value.config);
  value.manifest.files={};
  for(const[name,bytes]of Object.entries(value.files))if(name!=='manifest.json')value.manifest.files[name]={byteSize:bytes.length,sha256:sha(bytes),
    ...(value.sourceKind==='release'?{key:`publishers/${value.siteId}/releases/${value.id}/${name}`}:{})};
  if(value.sourceKind==='release')value.manifest.configHash=sha(value.files['config.json']);
  value.files['manifest.json']=encode(value.manifest);
  value.inventory=Object.keys(value.files).sort().map(name=>({name,byteSize:value.files[name].length,sha256:sha(value.files[name])}));
  if(value.sourceKind==='candidate')value.id='builtin-draft-'+sha(encode({siteId:value.siteId,inventory:value.inventory}));
  value.descriptor={...value.descriptor,releaseId:value.id,files:value.inventory,prebidBuild:value.prebidBuild,
    mode:structuredClone(value.manifest.mode),nativeBootstrap:structuredClone(value.manifest.nativeBootstrap)};
  return value;
}
async function browser(value,run){
  const old={fetch:globalThis.fetch,document:globalThis.document,create:URL.createObjectURL,revoke:URL.revokeObjectURL,timer:globalThis.setTimeout};
  const state={downloads:[],requests:[]};let blob,anchor;
  const main=value.sourceKind==='release',base=main?`/api/publishers/${value.siteId}/builtin-releases/${value.id}`:`/test-api/releases/${value.id}`;
  globalThis.fetch=async url=>{state.requests.push(url);return url===base+'/index'?Response.json({descriptor:value.descriptor}):new Response(value.files[decodeURIComponent(url.slice((base+'/files/').length))]);};
  globalThis.document={body:{append(item){assert.equal(item,anchor);}},createElement(){return anchor={click(){state.downloads.push(blob);},remove(){}};}};
  URL.createObjectURL=item=>{blob=item;return 'blob:local';};URL.revokeObjectURL=()=>{};globalThis.setTimeout=()=>0;
  state.download=()=>downloadStoredPackage(value.id,()=>{},main?{siteId:value.siteId}:{});
  try{await run(state);}finally{globalThis.fetch=old.fetch;globalThis.document=old.document;URL.createObjectURL=old.create;URL.revokeObjectURL=old.revoke;globalThis.setTimeout=old.timer;}
}
function mainStore(t,value){
  const f=isolatedStore();t.after(()=>f.close());
  f.sqlite.prepare('INSERT INTO publishers(id,name,domain,gam_path)VALUES(?,?,?,?)').run(value.siteId,'Controlled admission fixture','html341-package.invalid','/1234/');
  const key=name=>`publishers/${value.siteId}/releases/${value.id}/${name}`;
  f.sqlite.prepare('INSERT INTO releases(id,publisher_id,version,status,config_hash,ads_js_key,ads_min_js_key,prebid_js_key,config_key,manifest_key)VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(value.id,value.siteId,value.id,'draft',value.manifest.configHash,key('ads.js'),key('ads.min.js'),value.prebidBuild?key('prebid.js'):null,key('config.json'),key('manifest.json'));
  const env={DB:f.db,BUILDS:{async get(name){const bytes=value.files[name.slice(key('').length)];return bytes?{size:bytes.length,customMetadata:{sha256:sha(bytes)},arrayBuffer:async()=>bytes.slice().buffer}:null;}}};
  return {...f,env};
}

// These are controlled boundary fixtures, not a generated/servable 3.41 proof.
for(const prebidEnabled of [false,true])test(`HTML 3.41 isolated draft ${prebidEnabled?'ON13':'OFF11'} saves and reopens every byte without site/channel changes`,async t=>{
  const value=html341PackageFixture({prebidEnabled}),f=isolatedStore();t.after(()=>f.close());
  const before=f.sqlite.prepare('SELECT * FROM publishers ORDER BY id').all(),configs=f.sqlite.prepare('SELECT * FROM publisher_configs').all();
  const result=await saveDraftRelease(f.store,{siteId:value.siteId,candidate:{files:value.files},actor:'package-test@example.invalid'});
  const read=await readDraftRelease(f.store,{siteId:value.siteId,releaseId:result.draft.id});
  assert.equal(read.draft.fileCount,prebidEnabled?13:11);
  for(const[name,bytes]of Object.entries(value.files))assert.deepEqual(read.files[name],bytes,name);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM publishers ORDER BY id').all(),before);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM publisher_configs').all(),configs);
  assert(f.log.puts.every(name=>!name.includes('/current/')&&!name.includes('/staging/')));
  const checked=await describeCandidate(value.siteId,{files:value.files});
  assert.deepEqual(checked.descriptor.mode,value.manifest.mode);
  assert.deepEqual(checked.descriptor.nativeBootstrap,value.manifest.nativeBootstrap);
});

for(const main of [false,true])for(const prebidEnabled of [false,true])test(`HTML 3.41 ${main?'MAIN':'TEST'} browser download retains all ${prebidEnabled?13:11} exact files`,async()=>{
  const value=html341PackageFixture({prebidEnabled,main});
  await browser(value,async state=>{await state.download();assert.equal(state.downloads.length,1);assert.deepEqual(unzipSync(new Uint8Array(await state.downloads[0].arrayBuffer())),value.files);});
});

for(const prebidEnabled of [false,true])test(`HTML 3.41 MAIN ${prebidEnabled?'ON':'OFF'} raw/index/ZIP paths enforce the same saved metadata`,async t=>{
  const value=html341PackageFixture({prebidEnabled,main:true}),f=mainStore(t,value);
  const original=f.sqlite.prepare('SELECT * FROM publishers ORDER BY id').all();
  const read=await readPackage(f.env,value.siteId,value.id);
  assert.deepEqual(read.files,value.files);
  const zip=await packageDownload(f.env,value.siteId,value.id);
  assert.deepEqual(unzipSync(new Uint8Array(await zip.arrayBuffer())),value.files);
  const index=await packageAssetResponse(new Request('https://tessera.invalid/api/fixture'),f.env,value.siteId,value.id,null);
  assert.equal(index.status,200);const {descriptor}=await index.json();
  assert.deepEqual(descriptor.mode,value.manifest.mode);assert.deepEqual(descriptor.nativeBootstrap,value.manifest.nativeBootstrap);
  const asset=await packageAssetResponse(new Request('https://tessera.invalid/api/fixture'),f.env,value.siteId,value.id,'ads.js');
  assert.equal(asset.status,200);assert.deepEqual(new Uint8Array(await asset.arrayBuffer()),value.files['ads.js']);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM publishers ORDER BY id').all(),original);
});

for(const kind of ['candidate','release'])test(`HTML 3.41 ${kind} refuses coherent rehashed wrong mode, inventory, bootstrap and mapping before delivery`,async t=>{
  const cases=[
    ['extra file',value=>{value.files['extra.json']=encode({extra:true});}],
    ['missing SDK',value=>{delete value.files['prebid.js'];}],
    ['missing deals',value=>{delete value.files['deals-plan.json'];}],
    ['mixed mode',value=>{value.manifest.mode.requestedPrebid=false;}],
    ['foreign SDK URL',value=>{value.manifest.nativeBootstrap.asset=value.config.nativeBootstrap.asset='https://foreign.invalid/prebid.js';}],
    ['wrong SRI',value=>{value.manifest.nativeBootstrap.integrity=value.config.nativeBootstrap.integrity='sha384-'+'a'.repeat(64);}],
    ['wrong CSV',value=>{value.files['publisher-integration.csv']=new TextEncoder().encode('wrong rows');}],
  ];
  for(const[name,mutate]of cases)await t.test(name,async t=>{
    const value=html341PackageFixture({prebidEnabled:true,main:kind==='release'});mutate(value);rehash(value);
    if(kind==='candidate'){
      const f=isolatedStore();t.after(()=>f.close());
      await assert.rejects(saveDraftRelease(f.store,{siteId:value.siteId,candidate:{files:value.files},actor:'package-test@example.invalid'}),/HTML 3.41/);
      assert.equal(f.count('builtin_draft_uploads'),0);assert.equal(f.log.puts.length,0);
    }else{
      const f=mainStore(t,value);
      await assert.rejects(readPackage(f.env,value.siteId,value.id),/HTML 3.41/);
      const asset=await packageAssetResponse(new Request('https://tessera.invalid/api/fixture'),f.env,value.siteId,value.id,name==='wrong SRI'?'prebid.js':'ads.js');
      assert([409,422].includes(asset.status));assert.match((await asset.json()).error,/HTML 3.41/);
    }
    const browserError=name==='extra file'?/Invalid package inventory/:name==='wrong CSV'?/Publisher mapping CSV/:/HTML 3.41/;
    await browser(value,async state=>{await assert.rejects(state.download(),browserError);assert.equal(state.downloads.length,0);});
  });
});
