/** Real isolated Tessera Generate -> immutable storage -> actual client ZIP download.
 * No hosted resources, publisher channels, ad libraries or external requests.
 */
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {resolveObjectURL} from 'node:buffer';
import {mkdtemp,readFile,readdir,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {unzipSync} from 'fflate';
import {Miniflare} from './local-miniflare.mjs';
import {guardedModules,guardCalls,describeCalls} from './canonical-text-guard.mjs';
import {applyBidderAccountD1Schema} from '../tests/support/bidder-account-schema.mjs';
import {publisherSnapshot} from '../tests/support/runtime339-fixtures.mjs';
import {qualificationSnapshots} from '../tests/support/runtime3374-package-fixtures.mjs';
import {novostiLayoutSnapshot,novostiReferenceLayoutSnapshot} from '../tests/support/novosti-layout3374.mjs';
import {readPreviewSnapshot} from '../worker/runtime/builtin-preview-service.mjs';
import {runtimeCatalog,readPinnedSiteRuntime,buildArtifactCandidate} from '../worker/test-workspace/runtime-catalog.mjs';
import {takeOverForBuild} from '../worker/test-workspace/takeover-settings.mjs';
import {downloadStoredPackage} from '../src/download/saved-package.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const output=resolve(root,process.argv[2]??'.generated/runtime3374-workerd');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const text=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);
const dist=join(root,'dist/prebid_professor');
const worker=await readFile(join(dist,'index.js'),'utf8');
const config=JSON.parse(await readFile(join(dist,'wrangler.json'),'utf8'));
assert.equal(config.no_bundle,true,'Build the actual production Worker first.');
assert.equal(config.main,'index.js');
const chunkPaths=(await readdir(dist,{recursive:true})).filter(p=>/\.m?js$/.test(p)&&p!=='index.js'&&!p.startsWith('.vite')).sort();
const chunks=await Promise.all(chunkPaths.map(async path=>({type:'ESModule',path,contents:await readFile(join(dist,path),'utf8')})));
const scratch=await mkdtemp(join(tmpdir(),'tessera3374-package-'));
const origin='https://universal3374-workerd.fixture.invalid',email='operator@fixture.invalid',password=randomBytes(24).toString('hex');
let outbound=0;
const mf=new Miniflare({modules:[...guardedModules(worker),...chunks],compatibilityDate:config.compatibility_date,
  compatibilityFlags:config.compatibility_flags,cf:false,host:'127.0.0.1',port:0,resourcePersistencePath:scratch,
  d1Databases:{DB:'zero-width-local-d1'},r2Buckets:{BUILDS:'zero-width-local-r2'},
  bindings:{ADMIN_EMAIL:email,ADMIN_PASSWORD:password,SESSION_SECRET:randomBytes(48).toString('hex')},
  assets:{directory:join(root,'dist/client'),binding:'ASSETS',routerConfig:{has_user_worker:true,invoke_user_worker_ahead_of_assets:true},assetConfig:{not_found_handling:'single-page-application'}},
  outboundService:()=>{outbound++;return new Response('External requests forbidden',{status:503});}});
const receipts=[];
await mkdir(output,{recursive:true});

try{
  const db=await mf.getD1Database('DB'),bucket=await mf.getR2Bucket('BUILDS');
  for(const[file,stop]of[['0001_initial.sql','INSERT OR IGNORE INTO publishers'],['0002_publisher_accounts.sql','-- Politika.rs']]){
    const ddl=(await readFile(join(root,'migrations',file),'utf8')).split(stop)[0];
    for(const sql of ddl.split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
  }
  await applyBidderAccountD1Schema(db);
  const login=await mf.dispatchFetch(origin+'/api/auth/login',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/json'},body:JSON.stringify({email,password})});
  assert.equal(login.status,303);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const request=(path,body,method=body===undefined?'GET':'POST')=>mf.dispatchFetch(origin+path,{method,redirect:'manual',
    headers:{cookie,origin,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  const json=async(path,body,status=200,method)=>{
    const response=await request(path,body,method),value=await response.json();
    assert.equal(response.status,status,path+': '+JSON.stringify(value));return value;
  };
  const readConfig=async site=>JSON.parse((await db.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').bind(site).first()).config_json);
  const settings=site=>'/api/publishers/'+site+'/builtin-site-settings';
  const releasePath=site=>'/api/publishers/'+site+'/builtin-releases';

  async function seed(fixture){
    const site=fixture.site.id;
    await json('/api/sites',{id:site,name:fixture.site.name,domain:fixture.site.domain,gamPath:fixture.site.gam_path},201);
    for(const map of fixture.maps)await db.prepare('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)').bind(site+'-'+map.name,site,map.name,map.map_json).run();
    for(const[index,u]of fixture.units.entries())await db.prepare('INSERT INTO ad_units(id,publisher_id,code,type,media_type,size_map_key,enabled,sort_order) VALUES(?,?,?,?,?,?,?,?)')
      .bind(site+'-'+u.code,site,u.code,u.type,u.media_type,u.size_map_key,u.enabled,index).run();
    for(const rule of fixture.rules)await db.prepare('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)').bind(site+'-'+rule.rule_key,site,rule.rule_key,rule.rule_json).run();
    const source=JSON.parse(fixture.config.config_json),profile=source.runtimeControls.publisherCompatibility;
    const layout={containerRecovery:source.runtimeControls.containerRecovery??{enabled:true},layoutPolicies:source.runtimeControls.layoutPolicies??{}};
    delete source.runtimeControls.publisherCompatibility;
    delete source.runtimeControls.containerRecovery;delete source.runtimeControls.layoutPolicies;
    const saved=await readConfig(site);
    await db.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').bind(JSON.stringify({...saved,...source,runtimeControls:{...saved.runtimeControls,...source.runtimeControls}}),site).run();
    return {fixture,profile,layout};
  }
  async function select(site,version){
    const state=await json(settings(site)),runtime=state.runtimes.find(row=>row.version===version);
    assert(runtime,'The actual compiled catalog must offer '+version);
    await json(settings(site),{action:state.selected?'version':'setup',revision:state.revision,runtime:runtime.pin,allowPreview:true,...(!state.selected?{enablePrebid:false}:{})});
    assert.deepEqual((await json(settings(site))).selected,runtime.pin);
    return runtime;
  }
  async function saveProfile(site,profile){
    const path='/api/publishers/'+site+'/publisher-compatibility',current=await json(path);
    const selected=(await json(settings(site))).selected;
    await json(path,{expectedRevision:current.revision,settings:profile},200,'PUT');
    // The shared control API now makes inactive 3.39 defaults explicit.
    assert.deepEqual((await json(path)).settings,{...profile,articleTagsMode:'legacy',fallbackToTags:false});
    assert.deepEqual((await json(settings(site))).selected,selected,'Mapping save must retain selected script.');
  }
  async function saveLayout(site,settings){
    const path='/api/publishers/'+site+'/container-layout',current=await json(path);
    const selected=(await json('/api/publishers/'+site+'/builtin-site-settings')).selected;
    await json(path,{expectedRevision:current.revision,settings},200,'PUT');
    const reopened=await json(path),stored=await readConfig(site);
    assert.equal(reopened.settings.containerRecovery.enabled,settings.containerRecovery.enabled);
    assert.deepEqual(Object.keys(reopened.settings.layoutPolicies).sort(),Object.keys(settings.layoutPolicies).sort());
    assert.deepEqual(stored.runtimeControls.containerRecovery,reopened.settings.containerRecovery);
    assert.deepEqual(stored.runtimeControls.layoutPolicies,reopened.settings.layoutPolicies);
    assert.deepEqual((await json('/api/publishers/'+site+'/builtin-site-settings')).selected,selected,'Layout save must retain selected script.');
  }
  async function clientZip(site,id){
    // Execute the production download function, including its index/hash/identity
    // checks. Only the browser Blob/anchor boundary is captured in this Node test.
    const previous={fetch:globalThis.fetch,document:globalThis.document,setTimeout:globalThis.setTimeout};
    let captured=null,anchorClicks=0;
    globalThis.fetch=async(path,options={})=>{
      assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');
      assert(typeof path==='string'&&path.startsWith(releasePath(site)+'/'+id+'/'));
      return request(path);
    };
    globalThis.document={body:{append(){}},createElement(tag){assert.equal(tag,'a');return{click(){anchorClicks++;captured=resolveObjectURL(this.href);},remove(){}};}};
    globalThis.setTimeout=(fn,ms,...args)=>{const timer=previous.setTimeout(fn,ms,...args);if(ms===60000)timer.unref?.();return timer;};
    try{await downloadStoredPackage(id,()=>{},{siteId:site});assert.equal(anchorClicks,1);assert(captured instanceof Blob);return new Uint8Array(await captured.arrayBuffer());}
    finally{globalThis.fetch=previous.fetch;if(previous.document===undefined)delete globalThis.document;else globalThis.document=previous.document;globalThis.setTimeout=previous.setTimeout;}
  }
  async function generateAndDownload(fixture,version,directory,metadata={}){
    const site=fixture.site.id;
    const before=await readConfig(site),state=await json(releasePath(site));assert.equal(state.ready,true,JSON.stringify(state.error));
    const generated=await json(releasePath(site),{action:'generate',notes:'Isolated creative geometry native qualification',revision:state.revision},201);
    assert.deepEqual(await readConfig(site),before,'Generate must not rewrite the saved configuration.');
    const id=generated.release.id,index=await json(releasePath(site)+'/'+id+'/index');
    const zip=await clientZip(site,id),files=unzipSync(zip);
    assert.deepEqual(Object.keys(files).sort(),index.descriptor.files.map(f=>f.name).sort());
    for(const file of index.descriptor.files){assert.equal(files[file.name].length,file.byteSize);assert.equal(hash(files[file.name]),file.sha256);}
    const manifest=JSON.parse(text(files['manifest.json'])),publicConfig=JSON.parse(text(files['config.json']));
    assert.equal(manifest.kind,'builtin-runtime-release');assert.equal(manifest.completeRelease,true);assert.equal(manifest.runtime.runtimeVersion,version);
    assert.equal(manifest.prebidBuild,null);assert(!files['prebid.js']);assert.equal(publicConfig.options.enablePrebid,false);
    const active=fixture.units.filter(unit=>unit.enabled===1&&unit.type!=='DRAFT');
    assert.equal(Object.keys(publicConfig.publisherBindings).length,active.length);
    assert.equal(Object.keys(publicConfig.core.sizeMapsRaw).length,fixture.maps.length);
    const source=JSON.parse(fixture.config.config_json),profile=source.runtimeControls?.publisherCompatibility;
    for(const unit of active){
      const mapped=profile?.enabled?profile.units?.[unit.code]??{}:{},domId=mapped.domId||unit.code;
      const binding=publicConfig.publisherBindings[domId];assert(binding,'Missing active physical binding '+domId);
      assert.equal(binding.code,unit.code);assert.equal(binding.domId,domId);
      assert.equal(binding.gamPath,mapped.gamPath||fixture.site.gam_path.replace(/\/?$/,'/')+(mapped.gamCode||unit.code));
      assert.equal(binding.position,Object.hasOwn(mapped,'position')?mapped.position:profile?.enabled&&profile.sendPosition?unit.code:null);
    }
    const snapshot=await readPreviewSnapshot(db,site,{includePrebid:true});
    const selected=await readPinnedSiteRuntime({siteId:site,snapshot,catalog:runtimeCatalog},bucket);
    const direct=await buildArtifactCandidate({snapshot:selected.snapshot,pin:selected.pin,prebid:null,takeOver:takeOverForBuild(snapshot),buildTimestamp:manifest.buildTimestamp,countryTarget:'main'});
    const rewritten=new Set(['README.txt','config.json','implementation.html','manifest.json']);
    for(const[name,bytes]of Object.entries(direct.files))if(!rewritten.has(name))assert.deepEqual(files[name],bytes,name+': actual downloaded bytes must equal direct compile.');
    const repeated=await clientZip(site,id);assert.deepEqual(repeated,zip,'Reopening Download saved ZIP must preserve exact archive bytes.');
    assert.deepEqual(await readConfig(site),before,'Downloads must not rewrite configuration.');
    const channelRows=(await db.prepare('SELECT status FROM releases WHERE publisher_id=?').bind(site).all()).results;
    assert(channelRows.every(row=>row.status==='draft'),'No local publisher channel may be promoted.');
    const destination=join(output,directory);await mkdir(destination,{recursive:true});
    for(const[name,bytes]of Object.entries(files)){assert(/^[A-Za-z0-9._/-]+$/.test(name)&&!name.startsWith('/')&&!name.split('/').includes('..'));const path=join(destination,name);await mkdir(dirname(path),{recursive:true});await writeFile(path,bytes);}
    await writeFile(join(output,directory+'.zip'),zip);
    const row={...metadata,siteId:site,version,releaseId:id,directory:destination,relativeDirectory:directory,archiveSha256:hash(zip),archiveBytes:zip.length,runtime:manifest.runtime,
      files:Object.fromEntries(Object.entries(files).map(([name,bytes])=>[name,{sha256:hash(bytes),bytes:bytes.length}])),
      directCompilerBytesIdentical:true,reopenedBytesIdentical:true,configurationUnchanged:true};
    receipts.push(row);console.log(JSON.stringify({version,directory,archiveSha256:row.archiveSha256,files:Object.keys(files).length,passed:true}));
    return {id,zip,files,publicConfig};
  }

  if(process.argv[3]==='--revenue'){
    const target=publisherSnapshot('biz'), site=target.site.id;
    const original=JSON.parse(target.config.config_json);
    assert.equal(original.runtimeControls.takeOver.enabled,false);
    delete original.runtimeControls.takeOver;
    target.config.config_json=JSON.stringify(original);
    await seed(target);
    await select(site,'3.39.0');
    const profilePath='/api/publishers/'+site+'/publisher-compatibility';
    await json(profilePath,{expectedRevision:(await json(profilePath)).revision,settings:original.runtimeControls.publisherCompatibility},200,'PUT');
    await saveLayout(site,{containerRecovery:original.runtimeControls.containerRecovery,layoutPolicies:original.runtimeControls.layoutPolicies});
    const control=await generateAndDownload(target,'3.39.0','baseline');
    await select(site,'3.40.0');
    const path='/api/publishers/'+site+'/revenue-optimization';
    const rules={schemaVersion:1,scopes:{__DEFAULT__:{refreshBatchWindowMs:2000}}};
    await json(path,{expectedRevision:(await json(path)).revision,settings:rules},200,'PUT');
    const first=await generateAndDownload(target,'3.40.0','biz');
    assert.deepEqual(first.publicConfig.revenueOptimization.scopes,rules.scopes);
    await db.prepare('UPDATE publishers SET name=? WHERE id=?').bind('Retained settings test',site).run();
    assert.deepEqual((await json(path)).settings,rules);
    const second=await generateAndDownload(target,'3.40.0','biz-reopen');
    assert.deepEqual(first.publicConfig.revenueOptimization,second.publicConfig.revenueOptimization);
    assert.deepEqual(await clientZip(site,first.id),first.zip);
    assert.deepEqual(await clientZip(site,control.id),control.zip);
    await json(path,{expectedRevision:(await json(path)).revision},200,'DELETE');
    assert(!Object.hasOwn((await readConfig(site)).runtimeControls,'revenueOptimization'));
    assert.equal((await json(settings(site))).selected.runtimeVersion,'3.40.0');
    assert.deepEqual(await clientZip(site,second.id),second.zip);
  }else{
  const target=novostiLayoutSnapshot(),site=target.site.id,initial=await seed(target);
  await select(site,'3.37.3');await saveProfile(site,initial.profile);
  const control=await generateAndDownload(target,'3.37.3','control-3373',{name:'novosti-control',mode:'control'});
  await select(site,'3.37.4');await saveLayout(site,initial.layout);
  const realTarget=await generateAndDownload(target,'3.37.4','novosti',{name:'novosti',mode:'novosti'});
  const reference=novostiReferenceLayoutSnapshot(),referenceControls=JSON.parse(reference.config.config_json).runtimeControls;
  await saveLayout(site,{containerRecovery:referenceControls.containerRecovery,layoutPolicies:referenceControls.layoutPolicies});
  await generateAndDownload(reference,'3.37.4','novosti-reference',{name:'novosti-reference',mode:'novosti-reference',origin:'Explicit centered-carrier profile for frozen synthetic reference markup; not the real-site target layout policy.'});
  await saveLayout(site,initial.layout);
  assert.deepEqual(await clientZip(site,realTarget.id),realTarget.zip,'Reference qualification must retain the real target ZIP.');
  assert.deepEqual(await clientZip(site,control.id),control.zip,'A newer selection must not modify the stored3373 package.');
  for(const item of qualificationSnapshots()){
    const {snapshot:fixture,...metadata}=item,seeded=await seed(fixture);
    await select(fixture.site.id,'3.37.3');await saveProfile(fixture.site.id,seeded.profile);
    const controlName='control-3373-'+item.name;
    const retained=await generateAndDownload(fixture,'3.37.3',controlName,{name:item.name+'-control',mode:'control'});
    await select(fixture.site.id,'3.37.4');
    await saveLayout(fixture.site.id,seeded.layout);
    await generateAndDownload(fixture,'3.37.4',item.name,{...metadata,controlDirectory:join(output,controlName)});
    assert.deepEqual(await clientZip(fixture.site.id,retained.id),retained.zip,'A newer selection must retain the earlier '+item.name+' ZIP.');
  }
  }
  const calls=describeCalls(await guardCalls(mf,origin));assert.deepEqual(calls,[],'All serialized functions must have canonical source.');assert.equal(outbound,0);
  const receipt={schemaVersion:1,scope:'Multiple publisher identities and explicit reusable layout policies, compiled production Tessera Worker on LOCAL isolated workerd/D1/R2; authenticated API and production Download saved ZIP client. Final actual hosted package must be independently downloaded and tested. No live demand.',
    compiledSha256:hash(worker),downloadClientSha256:hash(await readFile(join(root,'src/download/saved-package.mjs'))),downloadContractSha256:hash(await readFile(join(root,'shared/publisher-compatibility/package-profile.mjs'))),chunks:Object.fromEntries(chunks.map(c=>[c.path,hash(c.contents)])),outbound,canonicalGuardCalls:calls,packages:receipts,passed:true};
  await writeFile(join(output,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify({passed:true,packages:receipts.length,outbound,canonicalGuardCalls:calls.length,receipt:join(output,'receipt.json')}));
}finally{await mf.dispose();await rm(scratch,{recursive:true,force:true});}
