// Genuine local API/ZIP fixture construction only. No browser, hosted-service,
// auction, collector, revenue or release acceptance is asserted by this test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {prepareRuntime341AbQa} from '../../scripts/prepare-runtime341-ab-qa.mjs';
import {registeredRuntime341} from '../../scripts/prepare-runtime341-qa.mjs';

const ROOT=resolve(import.meta.dirname,'../..');
const SOURCE=process.env.TESSERA_341_QA_SOURCE_ROOT?resolve(process.env.TESSERA_341_QA_SOURCE_ROOT):ROOT;
const sha=value=>createHash('sha256').update(value).digest('hex');
const parse=async path=>JSON.parse(await readFile(path,'utf8'));

test('A/B fixture output and mode guards refuse invalid input without overwriting evidence',async()=>{
  const out=await mkdtemp(join(tmpdir(),'runtime341-ab-guards-'));
  try{
    for(const modes of [[],['ON','ON'],['off'],['ON','unknown']])await assert.rejects(prepareRuntime341AbQa({out,sourceRoot:SOURCE,modes}),/Choose ON and\/or OFF/);
    for(const trafficBPercent of [-1,101,0.5,'50',NaN])await assert.rejects(prepareRuntime341AbQa({out,sourceRoot:SOURCE,trafficBPercent}),/integer B traffic/);
    await assert.rejects(prepareRuntime341AbQa({out,sourceRoot:SOURCE,now:new Date(NaN)}),/valid fixture time/);
    await writeFile(join(out,'preserved.txt'),'old evidence');
    await assert.rejects(prepareRuntime341AbQa({out,sourceRoot:SOURCE}),/Do not overwrite/);
    assert.equal(await readFile(join(out,'preserved.txt'),'utf8'),'old evidence');
    assert.deepEqual(await readdir(out),['preserved.txt']);
  }finally{await rm(out,{recursive:true,force:true});}
});

test('actual saved ON/OFF arms produce registered plain/counted originals with complete byte lineage',async()=>{
  const out=await mkdtemp(join(tmpdir(),'runtime341-original-ab-'));
  try{
    const source=await registeredRuntime341(SOURCE),now=new Date('2026-12-21T12:00:00.000Z');
    const envelope=await prepareRuntime341AbQa({out,sourceRoot:SOURCE,now});
    assert.equal(envelope.runtime341Qualified,false);assert.equal(envelope.source.runtimeSha256,source.descriptor.codeSha256);
    assert.equal(envelope.kind,'runtime341-native-ab-fixtures');assert.equal(envelope.artifacts.length,4);assert.equal(envelope.abBundles.length,4);
    assert.deepEqual(envelope.cohorts.ab.bundleKeys,['on-public-plain','on-public-counted','off-public-plain','off-public-counted']);
    const arms=new Map(envelope.artifacts.map(row=>[row.key,row]));
    const armMetadata=await parse(resolve(out,envelope.armFixtures.path));
    assert.equal(sha(await readFile(resolve(out,envelope.armFixtures.path))),envelope.armFixtures.sha256);
    assert.deepEqual(armMetadata.artifacts,envelope.artifacts);assert.deepEqual(armMetadata.source,envelope.source);
    for(const row of envelope.artifacts){
      const original=await readFile(resolve(out,row.originalSnapshot.path)),digest=await readFile(resolve(out,row.originalSnapshot.digestInputPath));
      assert.equal(sha(original),row.originalSnapshot.sha256);assert.equal(sha(digest),row.originalSnapshot.expectedConfigHash);
      const manifest=await parse(resolve(out,row.filesDir,'manifest.json'));
      assert.equal(manifest.configHash,row.originalSnapshot.expectedConfigHash);
      assert.equal((await readdir(resolve(out,row.filesDir))).length,manifest.mode.effectivePrebid?13:11);
      for(const[name,proof]of Object.entries(manifest.files)){
        const bytes=await readFile(resolve(out,row.filesDir,name));assert.equal(sha(bytes),proof.sha256);assert.equal(bytes.byteLength,proof.byteSize);
      }
    }
    for(const mode of ['on','off']){
      const a=await parse(resolve(out,arms.get(mode+'-public-control').originalSnapshot.path)),b=await parse(resolve(out,arms.get(mode+'-public-treatment').originalSnapshot.path));
      const ca=JSON.parse(a.config.config_json),cb=JSON.parse(b.config.config_json);
      assert.equal(ca.prebidBidCache?.enabled??false,false);assert.equal(cb.prebidBidCache.enabled,true);
      const cache=cb.prebidBidCache;if(Object.hasOwn(ca,'prebidBidCache'))cb.prebidBidCache=ca.prebidBidCache;else delete cb.prebidBidCache;assert.deepEqual(cb,ca);
      b.config.config_json=a.config.config_json;assert.deepEqual(b,a,'Only the authored cache preference differs between saved A/B snapshots.');
      assert.deepEqual(cache,{enabled:true,maxBidAgeSeconds:75,positionOverrides:{Primary:true,Peer:true}});
    }
    for(const bundle of envelope.abBundles){
      const zip=await readFile(resolve(out,bundle.acquisition.zip.path)),recordBytes=await readFile(resolve(out,bundle.acquisition.record.path));
      assert.equal(sha(zip),bundle.acquisition.zip.sha256);assert.equal(sha(recordBytes),bundle.acquisition.record.sha256);
      const record=JSON.parse(recordBytes),members=unzipSync(zip),inventory=await parse(resolve(out,bundle.acquisition.zipInventory.path));
      assert.equal(record.bundle.zipSha256,sha(zip));assert.equal(record.site,bundle.site);assert.equal(record.loader.version,bundle.loader.version);
      assert.equal(record.trafficBPercent,50);assert.equal(bundle.trafficBPercent,50);
      assert.equal(record.loader.sha256,bundle.loader.sha256);assert.equal(sha(await readFile(resolve(out,bundle.loader.template.path))),record.loader.sha256);
      assert.deepEqual(Object.keys(members).sort(),record.bundle.files.map(row=>row.path).sort());
      assert.equal(inventory.crcVerified,true);assert.equal(inventory.members.length,Object.keys(members).length);
      for(const row of inventory.members){assert.equal(row.sha256,sha(members[row.path]));assert.match(row.crc32,/^[a-f0-9]{8}$/);}
      for(const row of record.bundle.files){
        assert.equal(sha(members[row.path]),row.sha256);assert.equal(members[row.path].byteLength,row.bytes);
        assert.deepEqual(await readFile(resolve(out,bundle.filesDir,row.path)),Buffer.from(members[row.path]));
      }
      assert.equal(sha(members[bundle.rootEntry.memberPath]),bundle.rootEntry.sha256);
      for(const[side,role]of [['A','control'],['B','treatment']]){
        const binding=bundle.arms[role],arm=arms.get(binding.artifactKey),manifest=await parse(resolve(out,arm.filesDir,'manifest.json'));
        assert.equal(record.arms[side].path,binding.memberPath);assert.equal(record.arms[side].sha256,binding.programSha256);
        assert.deepEqual(Buffer.from(members[binding.memberPath]),await readFile(resolve(out,arm.filesDir,'ads.min.js')));
        assert.equal(record.sources[side].sourceKind,'candidate');assert.equal(record.sources[side].requestedSnapshotSha256,arm.originalSnapshot.expectedConfigHash);
        assert.equal(record.sources[side].effectiveConfigSha256,manifest.files['config.json'].sha256);
      }
      const counted=bundle.loader.version==='1.7.1';
      if(counted){
        const proof=await parse(resolve(out,bundle.counting.capabilityRef.path));
        assert.equal(sha(await readFile(resolve(out,bundle.counting.capabilityRef.path))),bundle.counting.capabilityRef.sha256);
        assert.deepEqual(record.pageCounting,proof.config);assert.equal(proof.preparedCollection.record_id,null);
        assert.equal(proof.preparedCollection.record_sha256,null);assert.equal(proof.preparedCollection.zip_sha256,null);
        assert.match(proof.config.capability,/^[a-f0-9]{64}$/);assert.notEqual(proof.config.capability,'0'.repeat(64));
        assert.deepEqual(proof.config.origins,['https://publisher.fixture.invalid']);assert.equal(new URL(proof.config.endpoint).origin,'https://collector.fixture.invalid');
        assert.equal(bundle.counting.registration,'unregistered-isolated-preparation-only');
      }else{assert.equal(bundle.counting,null);assert.equal(record.pageCounting,undefined);}
      if(bundle.mode==='ON'){
        assert.equal(sha(members['prebid.js']),bundle.rootSdk.sha256);assert.deepEqual(record.nativeBootstrap,bundle.rootSdk.descriptor);
        assert.equal(Object.keys(members).filter(path=>path.endsWith('prebid.js')).length,1);
      }else{assert.equal(bundle.rootSdk,null);assert.equal(record.nativeBootstrap,null);assert(!Object.hasOwn(members,'prebid.js'));}
      assert.equal(bundle.forcing.parameter,'ad_variant');assert.deepEqual(bundle.forcing.values,['A','B']);
    }
    const after=await registeredRuntime341(SOURCE);assert.equal(after.head,source.head);assert.equal(after.descriptor.codeSha256,source.descriptor.codeSha256);
  }finally{await rm(out,{recursive:true,force:true});}
});

test('deterministic unforced traffic uses actual stored 0/100 originals and leaves arm bytes unchanged',async()=>{
  const roots=[];
  try{
    for(const trafficBPercent of [0,100]){
      const out=await mkdtemp(join(tmpdir(),'runtime341-ab-traffic-'));roots.push(out);
      const envelope=await prepareRuntime341AbQa({out,sourceRoot:SOURCE,modes:['ON'],trafficBPercent,now:new Date('2026-12-21T12:00:00.000Z')});
      assert.equal(envelope.abBundles.length,2);
      for(const bundle of envelope.abBundles){
        assert(bundle.key.endsWith('-b'+trafficBPercent));assert.equal(bundle.trafficBPercent,trafficBPercent);
        const raw=await readFile(resolve(out,bundle.acquisition.zip.path)),record=await parse(resolve(out,bundle.acquisition.record.path)),members=unzipSync(raw);
        assert.equal(record.trafficBPercent,trafficBPercent);assert.equal(sha(raw),record.bundle.zipSha256);
        assert.match(record.testId,/^[a-z0-9_]{1,24}$/);
        for(const role of ['control','treatment']){
          const binding=bundle.arms[role],arm=envelope.artifacts.find(row=>row.key===binding.artifactKey);
          assert.deepEqual(Buffer.from(members[binding.memberPath]),await readFile(resolve(out,arm.filesDir,'ads.min.js')));
        }
      }
    }
  }finally{for(const root of roots)await rm(root,{recursive:true,force:true});}
});
