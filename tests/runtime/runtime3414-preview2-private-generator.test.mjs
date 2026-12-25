/** Private original generation only: no TEST selection/default or stored site changes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {runtime3414Preview2Source,sourceFiles} from '../../scripts/prepare-runtime3414-preview2.mjs';
import {runtime3414Source} from '../../scripts/prepare-runtime3414.mjs';
import {runtimeCatalog,mainNativeQaCatalog,prepareSiteRuntimeSelection,readPinnedSiteRuntime,buildArtifactCandidate} from '../../worker/test-workspace/runtime-catalog.mjs';
import {testRuntimeIdentities} from '../../worker/test-workspace/runtime-availability.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {genericSnapshot,STAMP} from '../support/runtime339-fixtures.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {checkedPrebid341} from '../support/runtime341-native-fixture.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {assertRuntime341CatalogHistory} from '../../scripts/prepare-runtime341-qa.mjs';

const prior='4f7590cd3ade23454f1b7c5d19bcc8666d7238e3',witness='b2faf1631e967c5499e62cb3cb873250db906d05';
const saved=(commit,path)=>execFileSync('git',['show',commit+':'+path]);
const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const sha=body=>createHash('sha256').update(body).digest('hex');
test('private generator prepends the exact MAIN row and preserves the entire TEST64 raw history suffix',()=>{
 const path='worker/runtime/runtime-releases.json',before=saved(prior,path),after=readFileSync(path),rows=JSON.parse(after);
 assert.equal(JSON.parse(before).length,64);assert.equal(rows.length,65);assert.deepEqual(rows.slice(1),JSON.parse(before));
 assert(after.subarray(-before.length+1).equals(before.subarray(1)));
 assert.equal(rows[0].id,'ad-runtime-3.41.4-preview.2');assert.equal(rows[0].sourceCommit,witness);
 assert.equal(sha(canonical(rows[0])),'5f5d97ce093edb5bb34626dbf382b63460135bcaecda9c2f52ad4d7dd803024b');
});
test('the new13 files are exact published source witnesses and both frozen closures retain their hashes',async()=>{
 const additions=sourceFiles.slice(527);assert.equal(additions.length,13);
 for(const path of additions)assert.deepEqual(readFileSync(path),saved(witness,path),path);
 const source=await runtime3414Preview2Source(process.cwd());
 assert.equal(source.components.length,541);assert.equal(source.codeSha256,'456b3c37ec74d917254b534143aecfafc1fe4d893f682a1d0516110d843e2ac7');
 const parent=await runtime3414Source(process.cwd());assert.equal(parent.components.length,528);
 assert.equal(parent.codeSha256,'443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8');
});
test('frozen341 preparation admits exactly TEST65 coexistence and rejects every changed historical row',()=>{
 const path='worker/runtime/runtime-releases.json',rows=JSON.parse(readFileSync(path));
 const previous=JSON.parse(saved('02cd8ff2b30057441a5e7ca7a6f005edcbd946a8',path));
 const reviewed=JSON.parse(saved('81f616899ed015639683b95596334d5d0bdce14e',path));
 const reviewed3412=JSON.parse(saved('c4feba09ade3f656b69a290ad0ccbf182390e903',path));
 const admit=value=>assertRuntime341CatalogHistory(value,previous,reviewed,reviewed3412);
 assert.doesNotThrow(()=>admit(rows));
 for(let index=0;index<rows.length;index++){
   const changed=structuredClone(rows);changed[index].sourceCommit='0'.repeat(40);assert.throws(()=>admit(changed));
 }
 for(const change of [value=>value.push({...value[0]}),value=>value.splice(1,1),value=>value.reverse(),
   value=>value.unshift({...value[0],id:'ad-runtime-3.41.5',version:'3.41.5'})]){
   const changed=structuredClone(rows);change(changed);assert.throws(()=>admit(changed));
 }
 assert.throws(()=>assertRuntime341CatalogHistory(rows,[],reviewed,reviewed3412));
});
test('independent frozen341 reader enforces the same entire published TEST64 registry and exact new row',()=>{
 const source=`import copy,json,subprocess,sys\nfrom pathlib import Path\nroot=Path.cwd()\nsys.path.insert(0,str(root/'tests/runtime341'))\nfrom artifact_attestation import attest_registry_history\nread=lambda commit:json.loads(subprocess.check_output(['git','show',commit+':worker/runtime/runtime-releases.json']))\nrows=json.loads((root/'worker/runtime/runtime-releases.json').read_text())\nparent=read('02cd8ff2b30057441a5e7ca7a6f005edcbd946a8')\nattest_registry_history(root,rows,parent)\nfor index in range(len(rows)):\n value=copy.deepcopy(rows);value[index]['sourceCommit']='0'*40\n try:attest_registry_history(root,value,parent)\n except AssertionError:pass\n else:raise AssertionError('Changed historical row admitted')\nfor value in [rows+[rows[0]],rows[:1]+rows[2:],list(reversed(rows))]:\n try:attest_registry_history(root,value,parent)\n except AssertionError:pass\n else:raise AssertionError('Changed registry order or shape admitted')\nprint('TEST65 registry coexistence only; no native qualification')\n`;
 assert.match(execFileSync('python3',['-B','-c',source],{encoding:'utf8'}),/TEST65 registry coexistence only; no native qualification/);
});
test('private descriptor compiles original GAM files without offering a TEST UI choice or mutating saved inputs',async()=>{
 const privateCatalog=mainNativeQaCatalog(),descriptor=privateCatalog.find(row=>row.id==='ad-runtime-3.41.4-preview.2');assert(descriptor);
 assert.equal(runtimeCatalog.filter(row=>row.id===descriptor.id).length,0);
 assert.equal(privateCatalog.filter(row=>row.id===descriptor.id).length,1);
 const publicSource=readFileSync('worker/test-workspace/runtime-catalog.mjs','utf8');
 const publicList=source=>source.match(/export const runtimeCatalog=\[(.*?)\];/s)[1];
 assert.equal(publicList(publicSource),publicList(saved(prior,'worker/test-workspace/runtime-catalog.mjs').toString()),'Every public TEST runtime identity and ordering remains exact');
 assert.equal(descriptor.version,'3.41.4-preview.2');assert.equal(descriptor.channel,'preview');
 const offered=saved(prior,'worker/test-workspace/runtime-availability.mjs').toString();
 assert.deepEqual(testRuntimeIdentities,JSON.parse(offered.slice(offered.indexOf('['),offered.indexOf('].map')+1)));
 const snapshot=genericSnapshot(),before=structuredClone(snapshot);
 const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:STAMP});
 assert.deepEqual(snapshot,before);assert.equal(candidate.manifest.runtime.runtimeVersion,descriptor.version);
 assert.equal(candidate.manifest.mode.projection,'gam-only');assert.equal(candidate.files['prebid.js'],undefined);
 for(const name of ['ads.js','ads.min.js'])assert(new TextDecoder().decode(candidate.files[name]).includes('ad-runtime-3.41.4-preview.2'));
});

test('private transient planner, reader and published builder preserve ON/OFF/ON intent and exact compiler inputs',async()=>{
 const snapshot=bidCacheSite(),proof=await checkedPrebid341(snapshot),bytes=proof.prebid.bytes;
 const build=proof.prebid.report.build,modules=proof.prebid.report.declaredModules;
 const key='publishers/'+snapshot.site.id+'/prebid-builds/'+build.id+'/prebid.js';
 snapshot.prebidBuilds=[{id:build.id,publisher_id:snapshot.site.id,status:'current',version:build.version,
   file_key:key,modules_json:JSON.stringify(modules)}];
 const saved=structuredClone(snapshot),catalog=mainNativeQaCatalog(),descriptor=catalog.find(row=>row.version==='3.41.4-preview.2');
 const runtime=pinRuntime(descriptor,{allowPreview:true});let reads=0;
 const bucket={async get(path){reads++;assert.equal(path,key);return {size:bytes.byteLength,
   customMetadata:{version:build.version,sha256:build.sha256},async arrayBuffer(){return bytes.slice(0);}};}};
 await assert.rejects(prepareSiteRuntimeSelection({siteId:snapshot.site.id,snapshot,catalog:runtimeCatalog,
   expectedRevision:await digest(snapshot),selection:{runtime,allowPreview:true,enablePrebid:true,prebidBuildId:build.id}},bucket),error=>error.code==='runtime_unavailable');
 assert.equal(reads,0,'Public TEST choice refusal does not read a private SDK');
 let working=structuredClone(snapshot);const outputs=[];
 for(const enabled of [true,false,true]){
   working=JSON.parse(JSON.stringify(working));
   const plan=await prepareSiteRuntimeSelection({siteId:working.site.id,snapshot:working,catalog,
     expectedRevision:await digest(working),selection:{runtime,allowPreview:true,enablePrebid:enabled,prebidBuildId:build.id}},bucket);
   assert.equal(plan.persisted,false);assert.equal(plan.selection.requestedPrebidBuildId,build.id);
   working={...working,config:{...working.config,config_json:plan.configJson}};
   const selected=await readPinnedSiteRuntime({siteId:working.site.id,snapshot:working,catalog},bucket);
   const original=await buildArtifactCandidate({snapshot:selected.snapshot,pin:selected.pin,prebid:selected.prebid,
     buildTimestamp:STAMP,countryTarget:'test'});
   assert.equal(original.manifest.configHash,await digest(selected.snapshot),'The untouched original attests its exact effective compiler snapshot');
   assert.equal(original.manifest.runtime.runtimeSha256,descriptor.codeSha256);
   assert.equal(original.manifest.mode.effectivePrebid,enabled);
   if(enabled)assert.deepEqual(original.files['prebid.js'],new Uint8Array(bytes),'No SDK reconstruction or substitution');
   else assert.equal(original.files['prebid.js'],undefined);
   outputs.push(JSON.parse(new TextDecoder().decode(original.files['config.json'])));
   assert.deepEqual(snapshot,saved,'Transient generation never saves or changes the reviewed source snapshot');
 }
 assert.deepEqual(outputs[0],outputs[2],'Reopened ON restores the same configuration and saved SDK choice');
 for(const value of outputs.slice(1)){
   assert.deepEqual(value.publisherBindings,outputs[0].publisherBindings);
   assert.deepEqual(value.core.sizeMapsRaw,outputs[0].core.sizeMapsRaw);
 }
});
