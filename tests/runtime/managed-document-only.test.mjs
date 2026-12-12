/** Real registered MAIN generation/storage; local SQLite and R2 stand-in, no ad traffic. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {workspaceStore} from '../support/test-workspace-store.mjs';
import {applyBidderAccountSchema} from '../support/bidder-account-schema.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {positionFixture} from '../support/position-runtime-fixture.mjs';
import {siteRuntimeSettings,changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {generatePackage,readPackage,packageDownload,packageAssetResponse} from '../../worker/site-runtime/releases.mjs';
import {assertManagedIntegrationMetadata} from '../../worker/managed-display-package.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {downloadStoredPackage} from '../../src/download/saved-package.mjs';

const SITE='test-site',decode=bytes=>new TextDecoder().decode(bytes),stores=[],cached=new Map();
test.after(()=>{for(const store of stores)store.close();});
const documentUnits=[{id:'Overlay',format:'takeover'},{id:'Interstitial',format:'interstitial-fallback'}];

async function browserDownload(env,id){
 const base=`/api/publishers/${SITE}/builtin-releases/${id}`,saved=[],previous={fetch:globalThis.fetch,document:globalThis.document,create:URL.createObjectURL,timer:globalThis.setTimeout};let blob;
 globalThis.fetch=async url=>{assert(url.startsWith(base+'/'));const rest=url.slice(base.length+1);return packageAssetResponse(new Request('https://admin.invalid'+url),env,SITE,id,rest==='index'?null:decodeURIComponent(rest.replace(/^files\//,'')));};
 globalThis.document={body:{append(){}},createElement:()=>({click(){saved.push(blob);},remove(){}})};URL.createObjectURL=value=>{blob=value;return 'blob:document-only';};globalThis.setTimeout=()=>0;
 try{await downloadStoredPackage(id,()=>{},{siteId:SITE});}finally{globalThis.fetch=previous.fetch;globalThis.document=previous.document;URL.createObjectURL=previous.create;globalThis.setTimeout=previous.timer;}
 assert.equal(saved.length,1);return unzipSync(new Uint8Array(await saved[0].arrayBuffer()));
}

async function actualPackages(prebid,version='3.35.2'){
  const key=version+'/'+prebid;
  if(cached.has(key))return cached.get(key);
  const pending=(async()=>{
    const f=workspaceStore();stores.push(f);
    f.sqlite.exec((await readFile('migrations/0001_initial.sql','utf8')).split('INSERT OR IGNORE INTO publishers')[0]);applyBidderAccountSchema(f.sqlite);
    const saved=positionFixture(prebid),config=JSON.parse(saved.config.config_json);
    config.userSync={syncEnabled:false,syncsPerBidder:0,syncDelay:0,auctionDelay:0,userIds:[]};
    f.sqlite.prepare('INSERT INTO publishers(id,name,domain,gam_path) VALUES(?,?,?,?)').run(SITE,saved.site.name,saved.site.domain,saved.site.gam_path);
    f.sqlite.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)').run('doc-config',SITE,JSON.stringify(config));
    const unit=saved.units.find(value=>value.code==='Overlay');
    f.sqlite.prepare('INSERT INTO ad_units(id,publisher_id,code,type,media_type,size_map_key,enabled,sort_order) VALUES(?,?,?,?,?,?,?,?)').run('doc-unit',SITE,unit.code,unit.type,unit.media_type,unit.size_map_key,1,0);
    const map=saved.maps.find(value=>value.name==='modal');
    f.sqlite.prepare('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)').run('doc-map',SITE,map.name,map.map_json);
    for(const[index,bidder]of saved.bidders.entries())f.sqlite.prepare('INSERT INTO bidders(id,publisher_id,bidder,params_json,enabled) VALUES(?,?,?,?,?)').run('doc-bidder-'+index,SITE,bidder.bidder,bidder.params_json,1);
    const r2=memoryR2({prefix:'publishers/'+SITE+'/'});f.env.BUILDS=r2.bucket;
    if(prebid){
      const directory=new URL('../../vendor/prebid/observer-lifecycle-11.34.0-tessera-1/',import.meta.url),bytes=await readFile(new URL('prebid.js',directory)),sdk=JSON.parse(await readFile(new URL('prebid-config.json',directory),'utf8'));
      const path='publishers/'+SITE+'/prebid-builds/document-sdk/prebid.js',sha256=createHash('sha256').update(bytes).digest('hex');
      await r2.bucket.put(path,bytes,{onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{cacheControl:'private, no-store'},customMetadata:{sha256,version:sdk.version}});
      f.sqlite.prepare('INSERT INTO prebid_builds(id,publisher_id,version,file_key,modules_json,status) VALUES(?,?,?,?,?,?)').run('document-sdk',SITE,sdk.version,path,JSON.stringify(sdk.modules),'current');
    }
    let settings=await siteRuntimeSettings(f.env,SITE);const selected=settings.runtimes.find(value=>value.version===version);assert(selected,'Register the exact full managed runtime first.');
    await changeSiteRuntime(f.env,SITE,'qa@example.invalid',{action:'version',revision:settings.revision,runtime:selected.pin,allowPreview:true});
    const before=f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get(SITE).config_json,packages=[];
    for(const format of ['html','react','both']){
      settings=await siteRuntimeSettings(f.env,SITE);
      const {release}=await generatePackage(f.env,SITE,'qa@example.invalid',{revision:settings.revision,integrationKitFormat:format,notes:'Document-only '+format});
      const pkg=await readPackage(f.env,SITE,release.id);packages.push(pkg);
      assert.match(release.id,/^builtin-release-/);
      const publicConfig=JSON.parse(decode(pkg.files['config.json'])),kit=JSON.parse(decode(pkg.files['integration/manifest.json']));
      assert.deepEqual(publicConfig.managedDisplay.units,[]);assert.deepEqual(publicConfig.managedDisplay.documentUnits,documentUnits);
      assert.deepEqual(kit.positions,[]);assert.equal(publicConfig.options.enablePrebid,prebid);assert.equal(Boolean(pkg.files['prebid.js']),prebid);
      assert.equal(publicConfig.integrationKitFormat,format);
      const download=await packageDownload(f.env,SITE,release.id);assert.equal(download.status,200);assert.deepEqual(unzipSync(new Uint8Array(await download.arrayBuffer())),pkg.files);
      assert.deepEqual(await browserDownload(f.env,release.id),pkg.files,'Browser download reads the actual saved inventory and preserves every archived byte.');
      const asset=await packageAssetResponse(new Request('https://admin.invalid/local'),f.env,SITE,release.id,'integration/shared/ad-runtime-loader.js');
      assert.equal(asset.status,200);assert.deepEqual(new Uint8Array(await asset.arrayBuffer()),pkg.files['integration/shared/ad-runtime-loader.js']);
      assert.deepEqual((await readPackage(f.env,SITE,release.id)).files,pkg.files);
      assert.equal(f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get(SITE).config_json,before);
      assert.equal(f.sqlite.prepare('SELECT current_release_id FROM publishers WHERE id=?').get(SITE).current_release_id,null);
    }
    return packages;
  })();cached.set(key,pending);return pending;
}

for(const version of ['3.35.2','3.35.3','3.35.4','3.36.0','3.36.1'])for(const prebid of [false,true])test('actual MAIN '+version+' document-only '+(prebid?'checked Prebid':'GAM')+' packages save and reopen all integration formats',async()=>{await actualPackages(prebid,version);});

test('empty display inventory needs exact normalized nonempty document metadata',async()=>{
  const pkg=(await actualPackages(false))[0],config=JSON.parse(decode(pkg.files['config.json'])),kit=JSON.parse(decode(pkg.files['integration/manifest.json']));
  const before=structuredClone(config);
  for(const rows of [undefined,[],[{id:'Overlay',format:'unknown'}],[documentUnits[0],documentUnits[0]],[{id:'Other',format:'takeover'},documentUnits[1]],[{...documentUnits[0],extra:true},documentUnits[1]]]){
    const copy=structuredClone(config);copy.managedDisplay.documentUnits=rows;
    assert.throws(()=>assertManagedIntegrationMetadata(copy,kit,pkg.manifest),/metadata differs/);
  }
  const empty=structuredClone(config);empty.adPosition=null;empty.options.takeOver.enabled=false;empty.managedDisplay.documentUnits=[];
  assert.throws(()=>assertManagedIntegrationMetadata(empty,kit,pkg.manifest),/metadata differs/);
  for(const change of [copy=>{copy.options.takeOver.enabled=false;},copy=>{copy.options.takeOver.adUnitCode='Other';}]){
    const copy=structuredClone(config);change(copy);assert.throws(()=>assertManagedIntegrationMetadata(copy,kit,pkg.manifest),/metadata differs/);
  }
  const legacy=structuredClone(config);legacy.adPosition=null;legacy.managedDisplay.documentUnits=[documentUnits[1]];
  assert.doesNotThrow(()=>assertManagedIntegrationMetadata(legacy,kit,pkg.manifest),'Legacy enabled TakeOver declares only the Interstitial fallback.');
  for(const version of ['3.34.0','3.34.1']){
    const descriptor=runtimeCatalog.find(value=>value.version===version),runtime=pinRuntime(descriptor,{allowPreview:true}),copy={...structuredClone(config),runtime};
    assert.throws(()=>assertManagedIntegrationMetadata(copy,kit,{...pkg.manifest,runtime}),/metadata differs/);
  }
  assert.deepEqual(config,before);
});
