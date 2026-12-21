// Fixture construction/byte lineage only. These tests never qualify browser
// execution, auctions, hosted originals or a release.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {runtime341QaSnapshots,registeredRuntime341,prepareRuntime341Qa} from '../../scripts/prepare-runtime341-qa.mjs';
import {isolatedStore} from '../support/isolated-draft-store.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {savedBidCache,bidCacheInput} from '../../worker/runtime-323/snapshot.mjs';

const ROOT=resolve(import.meta.dirname,'../..');
const SOURCE=process.env.TESSERA_341_QA_SOURCE_ROOT?resolve(process.env.TESSERA_341_QA_SOURCE_ROOT):ROOT;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const config=row=>JSON.parse(row.snapshot.config.config_json);
const rule=(row,key)=>JSON.parse(row.snapshot.rules.find(item=>item.rule_key===key).rule_json);

test('advanced fixture settings cover the requested independent QA cohorts without publisher credentials',()=>{
  const rows=runtime341QaSnapshots(),keys=rows.map(row=>row.key);
  assert.equal(rows.length,20);assert.equal(new Set(keys).size,rows.length);
  for(const row of rows){
    const enabled=config(row).enablePrebid,logical=new Set(row.snapshot.units.map(unit=>unit.code));
    assert.equal(row.sdkProfile,enabled?'feature1134':null);
    assert(Object.values(row.roles).every(code=>logical.has(code)));
    assert.equal(new Set(Object.values(row.roles)).size,Object.keys(row.roles).length);
    assert(!Object.values(row.roles).includes(null));
    assert.equal(row.snapshot.site.domain,'publisher.fixture.invalid');
    assert.equal(row.snapshot.site.gam_path,'/12345,45678/site/');
  }
  const byKey=Object.fromEntries(rows.map(row=>[row.key,row]));
  const refresh=rule(byKey['on-refresh'],'__DEFAULT__').refresh;
  assert.equal(refresh.minSeconds,30);assert.equal(refresh.minViewPct,70);assert.equal(refresh.requirePreviousViewable,false);
  assert.deepEqual(rule(byKey['off-refresh'],'__DEFAULT__').refresh,refresh);
  assert.equal(config(byKey['off-refresh']).enablePrebid,false);assert(byKey['off-refresh'].cohorts.includes('refresh'));
  assert.equal(config(byKey['on-refresh']).runtimeControls.revenueOptimization.scopes.__DEFAULT__.refreshBatchWindowMs,250);
  assert.equal(rule(byKey['on-sticky-global-off'],'__DEFAULT__').refresh.enabled,false);
  assert.equal(rule(byKey['on-sticky-global-off'],'Sticky').refresh.enabled,true);
  assert.equal(config(byKey['on-sticky-global-off']).runtimeControls.sticky.bottomAdUnitId,'Sticky');
  assert.equal(config(byKey['on-cache']).prebidBidCache.enabled,true);
  assert.equal(config(byKey['on-cache']).prebidBidCache.maxBidAgeSeconds,75);
  const long=byKey['on-cache-long'],longConfig=config(long),shortConfig=config(byKey['on-cache']);
  assert(long.cohorts.includes('cache'));assert.equal(long.sdkProfile,'feature1134');
  assert.equal(savedBidCache(longConfig).maxBidAgeSeconds,180);
  assert.deepEqual(bidCacheInput(long.snapshot,true).bidCache,{defaultEnabled:true,maxAgeSeconds:180,positions:{Peer:true,Primary:true}});
  for(const key of ['units','maps','bidders','overrides','rules'])assert.deepEqual(long.snapshot[key],byKey['on-cache'].snapshot[key]);
  longConfig.prebidBidCache.maxBidAgeSeconds=shortConfig.prebidBidCache.maxBidAgeSeconds;assert.deepEqual(longConfig,shortConfig);
  assert.equal(byKey['on-lazy'].snapshot.units.find(row=>row.code==='Peer').type,'BTF');
  assert.equal(rule(byKey['on-lazy'],'__BTF__').lazy.enabled,true);
  const mapping=config(byKey['on-identity']).runtimeControls.publisherCompatibility;
  assert.equal(mapping.duplicateDomIds,'visible-only');assert.notEqual(mapping.units.Primary.domId,'Primary');
  assert.equal(mapping.units.Primary.gamCode,'CustomPrimary');
  assert.equal(byKey['on-identity'].snapshot.site.gam_path+mapping.units.Primary.gamCode,'/12345,45678/site/CustomPrimary');
  const crossed=byKey['on-identity-crossed'],crossConfig=config(crossed);
  assert(crossed.cohorts.includes('identity'));
  assert.equal(crossConfig.runtimeControls.publisherCompatibility.units.Primary.domId,'Peer');
  assert.equal(crossConfig.runtimeControls.publisherCompatibility.units.Peer.domId,'Primary');
  for(const field of ['units','maps','bidders','overrides','rules'])assert.deepEqual(crossed.snapshot[field],byKey['on-identity'].snapshot[field]);
  crossConfig.runtimeControls.publisherCompatibility.units.Primary.domId=mapping.units.Primary.domId;
  crossConfig.runtimeControls.publisherCompatibility.units.Peer.domId=mapping.units.Peer.domId;
  assert.deepEqual(crossConfig,config(byKey['on-identity']));
  for(const key of ['on-takeover','off-takeover']){
    assert.equal(config(byKey[key]).runtimeControls.adPositions.Overlay.demand,'site');
    assert.equal(byKey[key].roles.takeoverLogicalId,'Overlay');
  }
  assert.equal(config(byKey['off-hybrid']).runtimeControls.outstream.units.Primary.format,'banner-outstream');
  for(const key of ['on-video','off-inactive-video']){
    assert.deepEqual(byKey[key].snapshot.units.map(unit=>unit.code),['Video']);
    assert.equal(config(byKey[key]).runtimeControls.outstream.units.Video.format,'outstream');
  }
  const policy=byKey['on-policy'],saved=config(policy),controls=saved.runtimeControls;
  assert.deepEqual(policy.snapshot.overrides.map(row=>row.scope_type).sort(),['adunit','device']);
  assert.equal(JSON.parse(policy.snapshot.bidders[0].account_json).schain.mode,'custom');
  assert.equal(controls.floors.enabled,true);assert.equal(controls.currencyConversion.enabled,true);
  assert.equal(controls.schain.enabled,true);assert.equal(saved.userSync.userIds[0].name,'sharedId');
  assert.equal(controls.deals.entries[0].enabled,true);assert.equal(controls.bidViewability.enabled,true);
});

test('fixture settings are detached between calls; private reference is explicit and contains no private path or SSP configuration',()=>{
  const a=runtime341QaSnapshots(),b=runtime341QaSnapshots();
  a[0].snapshot.site.name='edited';assert.notEqual(b[0].snapshot.site.name,'edited');
  const privateRows=runtime341QaSnapshots({includePrivateReference:true}),row=privateRows.find(row=>row.sdkProfile==='reference1111');
  assert(row);assert.equal(privateRows.length,21);assert.equal(row.key,'on-reference1111');
  assert(!JSON.stringify(privateRows).includes('Politika'));assert(!JSON.stringify(privateRows).includes('/workspace/'));
});

test('a missing or non-Git source cannot be relabeled as a registered generator',async()=>{
  const out=await mkdtemp(join(tmpdir(),'runtime341-no-source-'));
  try{await assert.rejects(registeredRuntime341(out));}
  finally{await rm(out,{recursive:true,force:true});}
});

test('original registered OFF, ON and inactive samples retain exact packages and snapshot proofs',async()=>{
  const out=await mkdtemp(join(tmpdir(),'runtime341-original-fixtures-'));
  try{
    const registered=await registeredRuntime341(SOURCE);
    const {describeCandidate,saveDraftRelease,readDraftRelease}=await import(pathToFileURL(resolve(SOURCE,'worker/runtime/draft-release-store.mjs')));
    const manifest=await prepareRuntime341Qa({out,sourceRoot:SOURCE,cases:['off-refresh','on-refresh','off-inactive-video']});
    assert.equal(manifest.runtime341Qualified,false);assert.equal(manifest.source.runtimeSha256,registered.descriptor.codeSha256);
    assert.deepEqual(manifest.cohorts.ab.artifactKeys,[]);assert(!Object.hasOwn(manifest.cohorts,'AB'));
    assert(manifest.artifacts.every(row=>row.acquisition.kind==='local-parity'&&row.sourceKind==='builtin-runtime-candidate'&&row.requiredCases.length===0));
    for(const row of manifest.artifacts){
      const original=await readFile(resolve(out,row.originalSnapshot.path));assert.equal(sha(original),row.originalSnapshot.sha256);
      const serialized=await readFile(resolve(out,row.originalSnapshot.digestInputPath));assert.equal(sha(serialized),row.originalSnapshot.expectedConfigHash);
      assert.equal(sha(serialized),row.originalSnapshot.digestInputSha256);
      const snapshot=JSON.parse(original),folder=resolve(out,row.filesDir),artifact=JSON.parse(await readFile(resolve(folder,'manifest.json'),'utf8'));
      assert.equal(artifact.configHash,row.originalSnapshot.expectedConfigHash);
      assert.equal(JSON.parse(snapshot.config.config_json).userSync,false);
      const names=Object.keys(artifact.files),enabled=artifact.mode.effectivePrebid;
      assert.equal(names.length,enabled?12:10);
      for(const[name,proof]of Object.entries(artifact.files)){
        const bytes=await readFile(resolve(folder,name));assert.equal(bytes.byteLength,proof.byteSize);assert.equal(sha(bytes),proof.sha256);
      }
      // Actual stored-package APIs on real SQLite and a scoped memory R2
      // adapter. This is persistence correctness, not real D1/R2 acceptance.
      const files=Object.fromEntries(await Promise.all([...names,'manifest.json'].map(async name=>[name,new Uint8Array(await readFile(resolve(folder,name)))])));
      assert.equal((await describeCandidate(snapshot.site.id,{files})).descriptor.files.length,enabled?13:11);
      const f=isolatedStore(),r2=memoryR2({prefix:'publishers/'+snapshot.site.id+'/releases/'});
      try{
        f.store.bucket=r2.bucket;
        f.sqlite.prepare('INSERT INTO publishers (id,name,domain,gam_path) VALUES (?,?,?,?)').run(snapshot.site.id,snapshot.site.name,snapshot.site.domain,snapshot.site.gam_path);
        f.sqlite.prepare('INSERT INTO publisher_configs (id,publisher_id,config_json) VALUES (?,?,?)').run('config-'+snapshot.site.id,snapshot.site.id,snapshot.config.config_json);
        const before=f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all(),publishers=f.sqlite.prepare('SELECT * FROM publishers ORDER BY id').all();
        const saved=await saveDraftRelease(f.store,{siteId:snapshot.site.id,candidate:{files},actor:'fixture-generator@fixture.invalid'});
        const reopened=await readDraftRelease(f.store,{siteId:snapshot.site.id,releaseId:saved.draft.id});
        for(const[name,bytes]of Object.entries(files))assert.deepEqual(reopened.files[name],bytes);
        assert.deepEqual(f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all(),before);
        assert.deepEqual(f.sqlite.prepare('SELECT * FROM publishers ORDER BY id').all(),publishers);
        assert(r2.log.puts.every(key=>!key.includes('/current/')&&!key.includes('/staging/')));
        assert.deepEqual(r2.log.deletes,[]);
      }finally{f.close();}
      if(enabled){const sdk=await readFile(resolve(folder,'prebid.js'));assert.equal(sha(sdk),row.sdkReference.sha256);assert.equal(row.sdkReference.profile,'feature1134');}
      else{assert.equal(row.sdkReference,null);assert.equal(artifact.nativeBootstrap,null);assert(!Object.hasOwn(artifact.files,'prebid.js'));}
    }
    const inactive=manifest.artifacts.find(row=>row.key==='off-inactive-video');
    const effective=JSON.parse(await readFile(resolve(out,inactive.filesDir,'config.json'),'utf8'));
    assert.deepEqual(effective.core.explicitUnits,[]);
    await assert.rejects(prepareRuntime341Qa({out,sourceRoot:SOURCE,cases:['off-baseline']}),/Do not overwrite/);
  }finally{await rm(out,{recursive:true,force:true});}
});
