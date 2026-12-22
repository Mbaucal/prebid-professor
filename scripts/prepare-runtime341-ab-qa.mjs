/** Original saved HTML341 A/B ZIPs for independent native QA. No deployment,
 * publisher write, collector or native/browser qualification is performed.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,relative,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {unzipSync} from 'fflate';
import {registeredRuntime341,prepareRuntime341Qa} from './prepare-runtime341-qa.mjs';

const ROOT=resolve(import.meta.dirname,'..');
const sha=value=>createHash('sha256').update(value).digest('hex');
const json=value=>JSON.stringify(value,null,2)+'\n';
const canonical=value=>JSON.stringify(value,(_key,item)=>!item||typeof item!=='object'||Array.isArray(item)?item:
  Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])));
const imported=(root,path)=>import(pathToFileURL(resolve(root,path)).href);
const PINNED_LOADERS={'1.7.0':'192929a269724e3b17b73a576111e0438998ee4bac5e7401c170a29b0f2576b7',
  '1.7.1':'a53395fb19cbb45f5b63cb13a2622d9a79d67f9031217b08d6e1b2b0a8bc6be4'};

function prefixArtifact(row,prefix,key){return {...row,key,filesDir:prefix+'/'+row.filesDir,originalSnapshot:{...row.originalSnapshot,
  path:prefix+'/'+row.originalSnapshot.path,digestInputPath:prefix+'/'+row.originalSnapshot.digestInputPath}};}

/** CRC is checked by a real ZIP reader, independently of the JS archive map. */
function zipInventory(path){
  const program=`import zipfile,hashlib,json,sys,pathlib
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None, 'Original ZIP CRC failure'
 names=z.namelist();assert len(names)==len(set(names)), 'Duplicate ZIP member'
 rows=[]
 for i in z.infolist():
  p=pathlib.PurePosixPath(i.filename);assert not p.is_absolute() and '..' not in p.parts and not i.is_dir(), 'Unsafe ZIP member'
  b=z.read(i.filename);rows.append({'path':i.filename,'byteSize':len(b),'compressedSize':i.compress_size,'crc32':format(i.CRC,'08x'),'sha256':hashlib.sha256(b).hexdigest()})
 print(json.dumps(rows))`;
  return JSON.parse(execFileSync('python3',['-c',program,path],{encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:1024*1024}));
}

export async function prepareRuntime341AbQa({out,sourceRoot=ROOT,privateReferenceZip=null,privateReferenceLibraryZip=null,modes=['ON','OFF'],trafficBPercent=50,now=new Date()}={}){
  assert(!(privateReferenceZip&&privateReferenceLibraryZip),'Choose only one explicit private original source.');
  assert(out,'Choose a new empty A/B fixture output directory.');out=resolve(out);
  assert(Array.isArray(modes)&&modes.length&&new Set(modes).size===modes.length&&modes.every(mode=>['ON','OFF'].includes(mode)),'Choose ON and/or OFF explicitly.');
  assert(Number.isInteger(trafficBPercent)&&trafficBPercent>=0&&trafficBPercent<=100,'Choose an integer B traffic percentage from 0 to 100.');
  assert(now instanceof Date&&Number.isFinite(now.valueOf()),'Use an explicit valid fixture time.');
  const source=await registeredRuntime341(sourceRoot);
  assert.equal((await readdir(out).catch(error=>{if(error.code==='ENOENT')return [];throw error;})).length,0,'Do not overwrite original A/B QA evidence.');
  await mkdir(out,{recursive:true});
  async function put(path,bytes){const target=resolve(out,path);assert(!relative(out,target).startsWith('..'+sep),'Output escaped its directory.');await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes,{flag:'wx'});return {path,sha256:sha(bytes)};}
  const descriptor=await put('proof/descriptor.json',json(source.descriptor)),release=await put('proof/release.json',json(source.release)),components=await put('proof/components.json',json(source.components));
  const sourceProof={runtimeId:source.descriptor.id,version:source.descriptor.version,runtimeSha256:source.descriptor.codeSha256,
    sourceHead:source.head,sourceRoot:source.root,descriptor,release,components};
  const registry=JSON.parse(await readFile(resolve(source.root,'worker/experiments/ab-loader-registry.json'),'utf8')),loaderProofs={};
  for(const version of ['1.7.0','1.7.1']){
    const loader=await imported(source.root,'worker/experiments/ab-loader-'+version+'.mjs');
    assert.equal(registry[version]?.sha256,PINNED_LOADERS[version],'Use the actual registered HTML341 loader pin.');
    assert.equal(sha(loader.AB_LOADER_TEMPLATE),registry[version].sha256,'Current loader source differs from its real registry pin.');
    loaderProofs[version]={version,sha256:registry[version].sha256,
      registry:await put('proof/loader-'+version+'-registry.json',json(registry[version])),
      template:await put('proof/loader-'+version+'-template.js',loader.AB_LOADER_TEMPLATE)};
  }
  const {createArtifactBuilder341}=await imported(source.root,'worker/runtime-341/artifact-candidate.mjs');
  const {previewInput}=await imported(source.root,'worker/runtime-341/snapshot.mjs');
  const {prebidRequirements}=await imported(source.root,'worker/runtime-341/prebid-requirements.mjs');
  const {inspectPrebidArtifact}=await imported(source.root,'worker/runtime/prebid-artifact-check-v2.mjs');
  const {digest}=await imported(source.root,'worker/runtime/preview-snapshot.mjs');
  const {describeCandidate,saveDraftRelease,readDraftRelease}=await imported(source.root,'worker/runtime/draft-release-store.mjs');
  const {createAbTest,readAbTest,readAbZip,abPrefix}=await imported(source.root,'worker/experiments/ab-store.mjs');
  const {createPageCountingProvider}=await imported(source.root,'worker/experiments/ab-page-count-store.mjs');
  const {html341SourceLineage}=await imported(source.root,'worker/experiments/html341-source.mjs');
  const {isolatedStore}=await imported(source.root,'tests/support/isolated-draft-store.mjs');
  const {memoryR2}=await imported(source.root,'tests/support/memory-r2.mjs');
  const builder=createArtifactBuilder341(source.descriptor),artifacts=[],abBundles=[];
  const specs=modes.map(mode=>({key:mode.toLowerCase()+'-public',mode,seed:mode==='ON'?'on-refresh':'off-refresh'}));
  if((privateReferenceZip||privateReferenceLibraryZip)&&modes.includes('ON'))specs.push({key:'on-reference1111',mode:'ON',seed:'on-reference1111'});
  for(const spec of specs){
    const seedPrefix='seeds/'+spec.key,seedOut=resolve(out,seedPrefix);
    const seed=await prepareRuntime341Qa({out:seedOut,sourceRoot:source.root,privateReferenceZip,privateReferenceLibraryZip,cases:[spec.seed]});
    const original=seed.artifacts[0],control=prefixArtifact(original,seedPrefix,spec.key+'-control');
    const aSnapshot=JSON.parse(await readFile(resolve(out,control.originalSnapshot.path),'utf8'));
    const aFiles={};for(const name of await readdir(resolve(out,control.filesDir)))aFiles[name]=new Uint8Array(await readFile(resolve(out,control.filesDir,name)));
    const aOriginal=structuredClone(aSnapshot),bSnapshot=structuredClone(aSnapshot),bConfig=JSON.parse(bSnapshot.config.config_json);
    bConfig.prebidBidCache={enabled:true,maxBidAgeSeconds:75,positionOverrides:{Primary:true,Peer:true}};
    bSnapshot.config.config_json=JSON.stringify(bConfig);const bOriginal=structuredClone(bSnapshot);
    let prebid=null;
    if(spec.mode==='ON'){
      const sdk=aFiles['prebid.js'],build=bSnapshot.prebidBuilds[0];assert(sdk instanceof Uint8Array&&build,'The original ON package needs its owned SDK row.');
      assert.equal(sha(sdk),original.sdkReference.sha256);
      const input=previewInput(bSnapshot,source.descriptor,'20261221_120000'),requirements=prebidRequirements(input,undefined,build.version);
      const report=await inspectPrebidArtifact({siteId:bSnapshot.site.id,builds:bSnapshot.prebidBuilds,requirements},{async get(key){assert.equal(key,build.file_key);return {size:sdk.byteLength,
        customMetadata:{version:build.version,sha256:sha(sdk)},async arrayBuffer(){return sdk.slice().buffer;}};}});
      assert.equal(report.status,'checked',JSON.stringify(report.issues));prebid={bytes:sdk.slice().buffer,report};
    }
    const bCandidate=await builder({snapshot:bSnapshot,pin:source.pin,buildTimestamp:'20261221_120000',prebid});
    const bChecked=await describeCandidate(bSnapshot.site.id,bCandidate);assert.deepEqual(aSnapshot,aOriginal);assert.deepEqual(bSnapshot,bOriginal);
    const treatmentKey=spec.key+'-treatment',treatmentDir='originals/'+treatmentKey;
    for(const[name,bytes]of Object.entries(bChecked.files))await put(treatmentDir+'/'+name,bytes);
    const bSnapshotProof=await put('snapshots/'+treatmentKey+'.json',json(bSnapshot));
    const serialized=canonical(bSnapshot),digestProof=await put('snapshots/'+treatmentKey+'.digest.json',serialized);
    assert.equal(await digest(bSnapshot),sha(serialized));
    const treatment={...control,key:treatmentKey,filesDir:treatmentDir,originalSnapshot:{...bSnapshotProof,expectedConfigHash:sha(serialized),
      digestInputPath:digestProof.path,digestInputSha256:digestProof.sha256}};
    artifacts.push(control,treatment);
    const f=isolatedStore(),originalR2=memoryR2({prefix:'publishers/'+aSnapshot.site.id+'/releases/'}),abR2=memoryR2();
    try{
      f.store.bucket=originalR2.bucket;
      f.sqlite.prepare('INSERT INTO publishers (id,name,domain,gam_path) VALUES (?,?,?,?)').run(aSnapshot.site.id,aSnapshot.site.name,aSnapshot.site.domain,aSnapshot.site.gam_path);
      f.sqlite.prepare('INSERT INTO publisher_configs (id,publisher_id,config_json) VALUES (?,?,?)').run('config-'+aSnapshot.site.id,aSnapshot.site.id,aSnapshot.config.config_json);
      const before=f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all(),publishers=f.sqlite.prepare('SELECT * FROM publishers ORDER BY id').all();
      const savedA=await saveDraftRelease(f.store,{siteId:aSnapshot.site.id,candidate:{files:aFiles},actor:'original-ab-fixtures@fixture.invalid',note:'Original control; cache off'});
      const savedB=await saveDraftRelease(f.store,{siteId:bSnapshot.site.id,candidate:bCandidate,actor:'original-ab-fixtures@fixture.invalid',note:'Original treatment; cache on'});
      const openedA=await readDraftRelease(f.store,{siteId:aSnapshot.site.id,releaseId:savedA.draft.id}),openedB=await readDraftRelease(f.store,{siteId:bSnapshot.site.id,releaseId:savedB.draft.id});
      // Same public package shape used by Releases: the immutable draft
      // metadata is its release record; every file came from the real reader.
      const a={release:openedA.draft,files:openedA.files},b={release:openedB.draft,files:openedB.files};
      for(const[pkg,files]of [[a,aFiles],[b,bCandidate.files]])for(const[name,bytes]of Object.entries(files))assert.deepEqual(pkg.files[name],bytes,'Stored original changed: '+name);
      const sourceRows=await put('proof/'+spec.key+'-stored-originals.json',json({scope:'Actual APIs; isolated SQLite and memory R2 only',control:savedA.draft,treatment:savedB.draft}));
      const lineageA=await html341SourceLineage(a.files,JSON.parse(new TextDecoder().decode(a.files['manifest.json'])),JSON.parse(new TextDecoder().decode(a.files['config.json'])),'candidate');
      const lineageB=await html341SourceLineage(b.files,JSON.parse(new TextDecoder().decode(b.files['manifest.json'])),JSON.parse(new TextDecoder().decode(b.files['config.json'])),'candidate');
      for(const counted of [false,true]){
        const key=spec.key+'-'+(counted?'counted':'plain')+(trafficBPercent===50?'':'-b'+trafficBPercent);
        const authoredId=key.replaceAll('-','_'),testId=authoredId.length<=24?authoredId:'q341_'+sha(key).slice(0,16),audienceOrigin='https://publisher.fixture.invalid',collectorOrigin='https://collector.fixture.invalid';
        let pageCounting,countingProof=null;
        if(counted){
          const provider=createPageCountingProvider({env:{DB:f.db},site:aSnapshot.site.id,endpoint:collectorOrigin+'/api/ab-page-counts/collect',actor:'original-ab-fixtures@fixture.invalid',domain:'publisher.fixture.invalid',now:()=>now.valueOf()});
          pageCounting=await provider.prepare({site:aSnapshot.site.id,testId,a,b,options:{population:'all-assigned-v1',timeZone:'Europe/Belgrade',allowedOrigins:[audienceOrigin],
            startsAt:new Date(now.valueOf()-86400000).toISOString(),endsAt:new Date(now.valueOf()+2*86400000).toISOString()}});
          const prepared=f.sqlite.prepare('SELECT * FROM abpc_collections WHERE id=?').get(pageCounting.id);assert.equal(prepared.record_id,null);
          countingProof=await put('proof/'+key+'-prepared-counting.json',json({scope:'Genuine provider-generated public capability, prepared in isolated SQLite only; never registered with a collector',config:pageCounting,preparedCollection:prepared}));
        }
        const saved=await createAbTest(abR2.bucket,{site:aSnapshot.site.id,actor:{email:'original-ab-fixtures@fixture.invalid'},a,b,name:'Original '+spec.key+' '+(counted?'counted':'plain'),
          testId,trafficBPercent,reportingKey:'VersionId',...(counted?{pageCounting}:{}),now});
        const opened=await readAbTest(abR2.bucket,aSnapshot.site.id,saved.record.id),zip=await readAbZip(abR2.bucket,aSnapshot.site.id,saved.record.id),record=opened.record;
        const recordObject=await abR2.bucket.get(abPrefix(aSnapshot.site.id)+'records/'+record.id+'.json');
        const rawRecord=new Uint8Array(await recordObject.arrayBuffer());assert.equal(sha(rawRecord),opened.recordSha256);assert.equal(sha(zip.bytes),record.bundle.zipSha256);
        assert.equal(record.loader.version,counted?'1.7.1':'1.7.0');assert.equal(record.loader.sha256,loaderProofs[record.loader.version].sha256);
        assert.equal(record.trafficBPercent,trafficBPercent);
        assert.deepEqual(record.sources,{A:lineageA,B:lineageB});assert.equal(record.arms.A.release,savedA.draft.id);assert.equal(record.arms.B.release,savedB.draft.id);
        const zipProof=await put('bundles/'+key+'/original.zip',zip.bytes),recordProof=await put('bundles/'+key+'/record.json',rawRecord);
        const members=unzipSync(zip.bytes),inventory=zipInventory(resolve(out,zipProof.path));
        assert.deepEqual(Object.keys(members).sort(),record.bundle.files.map(row=>row.path).sort());assert.equal(inventory.length,record.bundle.files.length);
        assert.deepEqual(inventory.map(row=>row.path).sort(),record.bundle.files.map(row=>row.path).sort());
        for(const row of inventory){assert.equal(row.sha256,sha(members[row.path]));assert.equal(row.byteSize,members[row.path].byteLength);}
        for(const row of record.bundle.files){assert.equal(sha(members[row.path]),row.sha256);assert.equal(members[row.path].byteLength,row.bytes);}
        for(const[side,pkg]of [['A',a],['B',b]])assert.deepEqual(members[record.arms[side].path],pkg.files['ads.min.js'],'Arm program was rewritten.');
        if(spec.mode==='ON'){assert.deepEqual(members['prebid.js'],aFiles['prebid.js']);assert.equal(sha(members['prebid.js']),record.nativeBootstrap.sha256);}
        else{assert.equal(record.nativeBootstrap,null);assert(!Object.hasOwn(members,'prebid.js'));}
        const filesDir='bundles/'+key+'/files';for(const[name,bytes]of Object.entries(members))await put(filesDir+'/'+name,bytes);
        const inventoryProof=await put('bundles/'+key+'/zip-inventory.json',json({crcVerified:true,members:inventory}));
        abBundles.push({key,mode:spec.mode,site:aSnapshot.site.id,trafficBPercent,loader:loaderProofs[record.loader.version],acquisition:{zip:zipProof,record:recordProof,zipInventory:inventoryProof},filesDir,
          rootEntry:{memberPath:'ads.js',sha256:sha(members['ads.js'])},memberInventory:record.bundle.files,
          arms:{control:{artifactKey:control.key,memberPath:record.arms.A.path,program:'ads.min.js',programSha256:sha(a.files['ads.min.js'])},
            treatment:{artifactKey:treatment.key,memberPath:record.arms.B.path,program:'ads.min.js',programSha256:sha(b.files['ads.min.js'])}},
          rootSdk:spec.mode==='ON'?{descriptor:record.nativeBootstrap,memberPath:'prebid.js',sha256:sha(members['prebid.js'])}:null,
          roles:control.roles,storedOriginals:sourceRows,
          counting:counted?{audienceOrigin,collectorOrigin,capabilityRef:countingProof,registration:'unregistered-isolated-preparation-only'}:null,
          forcing:{parameter:'ad_variant',values:['A','B'],measurement:'Forced visits are excluded; execute only the original root entry.'}});
      }
      assert.deepEqual(f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all(),before);assert.deepEqual(f.sqlite.prepare('SELECT * FROM publishers ORDER BY id').all(),publishers);
      assert(originalR2.log.puts.every(path=>!path.includes('/current/')&&!path.includes('/staging/')));assert.deepEqual(originalR2.log.deletes,[]);assert.deepEqual(abR2.log.deletes,[]);
    }finally{f.close();}
  }
  const finalSource=await registeredRuntime341(source.root);assert.equal(finalSource.head,source.head);assert.equal(finalSource.descriptor.codeSha256,source.descriptor.codeSha256);
  const armFixtures={schemaVersion:1,kind:'runtime341-native-fixtures',source:sourceProof,artifacts,runtime341Qualified:false,
    scope:'Original saved arm inputs; no browser or hosted-source acceptance.'};
  const armFixtureProof=await put('arm-fixtures.json',json(armFixtures));
  const manifest={schemaVersion:1,kind:'runtime341-native-ab-fixtures',source:sourceProof,artifacts,armFixtures:armFixtureProof,abBundles,
    cohorts:{ab:{bundleKeys:abBundles.map(row=>row.key)}},runtime341Qualified:false,
    scope:'Actual local saved/read originals and registered A/B ZIPs only. Counting capabilities were generated by the real provider in isolated SQLite and are not registered with any collector. No source/member rewriting, publisher change, deployment, native execution, revenue or release acceptance.'};
  await put('fixtures.json',json(manifest));return manifest;
}

if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
  const options={};for(let index=2;index<process.argv.length;index++){
    const name=process.argv[index];assert(['--out','--source-root','--private-reference-zip','--private-reference-library-zip','--modes','--traffic-b-percent'].includes(name)&&!Object.hasOwn(options,name),'Use known explicit A/B fixture options.');
    const value=process.argv[++index];assert(value&&!value.startsWith('--'),'Missing '+name+' value.');options[name]=value;
  }
  const result=await prepareRuntime341AbQa({out:options['--out'],sourceRoot:options['--source-root']??ROOT,privateReferenceZip:options['--private-reference-zip']??null,
    privateReferenceLibraryZip:options['--private-reference-library-zip']??null,
    modes:options['--modes']?.split(',')??['ON','OFF'],trafficBPercent:options['--traffic-b-percent']===undefined?50:Number(options['--traffic-b-percent'])});
  console.log(JSON.stringify({fixtures:resolve(options['--out'],'fixtures.json'),originalArms:result.artifacts.length,bundles:result.abBundles.length,runtimeSha256:result.source.runtimeSha256,runtime341Qualified:false}));
}
