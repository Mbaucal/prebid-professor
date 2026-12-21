/** Actual compiled MAIN handlers on local D1/R2, synthetic GAM-only sites.
 * No publisher request, native ad SDK or public collector is contacted. */
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {unzipSync} from 'fflate';
import {Miniflare} from './local-miniflare.mjs';
import {guardedModules} from './canonical-text-guard.mjs';
import {composeAbBundle} from '../worker/experiments/ab-bundle.mjs';

const origin='https://main-ab3401.invalid',site='ab3401-fixture',actor='qa@example.invalid';
const password=randomBytes(24).toString('hex'),secret=randomBytes(40).toString('hex');
const directory=await mkdtemp(join(tmpdir(),'ab3401-workerd-')),output='.generated/ab3401-main-workerd';
const hash=x=>createHash('sha256').update(x).digest('hex'),checks=[];
let mf,db,bucket,cookie='',outbound=0;
const check=(name,ok)=>{assert(ok,name);checks.push(name);};
async function request(path,{method='GET',body,auth=true}={}){
  return mf.dispatchFetch(origin+path,{method,headers:{origin,...(auth&&cookie?{cookie}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
}
async function json(path,options,status=200){const r=await request(path,options),text=await r.text();assert.equal(r.status,status,path+': '+text.slice(0,800));return JSON.parse(text);}
const base='/api/publishers/'+site,ab=base+'/ab-tests';
async function select(version){const state=await json(base+'/builtin-site-settings'),runtime=state.runtimes.find(r=>r.version===version);assert(runtime);await json(base+'/builtin-site-settings',{method:'POST',body:{action:'setup',revision:state.revision,runtime:runtime.pin,allowPreview:true,enablePrebid:false}});}
async function generate(name){const state=await json(base+'/builtin-releases');assert(state.ready,JSON.stringify(state));return (await json(base+'/builtin-releases',{method:'POST',body:{action:'generate',revision:state.revision,notes:name}},201)).release.id;}
async function saved(release){
  const endpoint=base+'/builtin-releases/'+release,index=await json(endpoint+'/index'),files={};
  for(const entry of index.descriptor.files){const r=await request(endpoint+'/files/'+entry.name);assert.equal(r.status,200);const b=new Uint8Array(await r.arrayBuffer());assert.equal(hash(b),entry.sha256);assert.equal(b.length,entry.byteSize);files[entry.name]=b;}
  return {files,index,manifest:JSON.parse(new TextDecoder().decode(files['manifest.json'])),release:await db.prepare('SELECT * FROM releases WHERE publisher_id=? AND id=?').bind(site,release).first()};
}
async function download(id){const r=await request(ab+'/'+id+'/download');assert.equal(r.status,200);const b=new Uint8Array(await r.arrayBuffer());assert.equal(hash(b),r.headers.get('x-package-sha256'));return b;}
async function business(){return JSON.stringify(await Promise.all(['publishers','publisher_configs','ad_units','size_maps','unit_rules','releases'].map(async table=>[table,(await db.prepare('SELECT * FROM '+table+' ORDER BY id').all()).results])));}
async function sourceObjects(){const {objects}=await bucket.list({prefix:'publishers/'});return JSON.stringify(await Promise.all(objects.map(async row=>[row.key,hash(new Uint8Array(await(await bucket.get(row.key)).arrayBuffer()))])));}
try{
  mf=new Miniflare({modules:guardedModules(await readFile('dist/prebid_professor/index.js','utf8')),compatibilityDate:'2026-07-15',compatibilityFlags:['nodejs_compat'],cf:false,
    resourcePersistencePath:directory,d1Databases:{DB:'ab3401-d1'},r2Buckets:{BUILDS:'ab3401-r2'},bindings:{ADMIN_EMAIL:actor,ADMIN_PASSWORD:password,SESSION_SECRET:secret},
    serviceBindings:{ASSETS:()=>new Response('No external assets',{status:404})},outboundService:()=>{outbound++;return new Response('Blocked',{status:503});}});
  await mf.ready;db=await mf.getD1Database('DB');bucket=await mf.getR2Bucket('BUILDS');
  for(const source of [(await readFile('migrations/0001_initial.sql','utf8')).split('INSERT OR IGNORE INTO publishers')[0],await readFile('migrations/0003_external_deployments.sql','utf8'),await readFile('migrations/0007_bidder_accounts.sql','utf8')])await db.exec(source.replace(/--[^\n]*/g,'').replace(/\n/g,' '));
  const login=await mf.dispatchFetch(origin+'/api/auth/login',{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:actor,password}),redirect:'manual'});assert.equal(login.status,303);cookie=login.headers.get('set-cookie').split(';')[0];
  const config={enablePrebid:false,currency:'EUR',consent:{cmpApi:'iab'},unrelated:{keep:true},runtimeControls:{sticky:{bottomAdUnitId:''},floors:{enabled:false},output:{cleanComments:true},revenueOptimization:{schemaVersion:1,scopes:{__DEFAULT__:{refreshBatchWindowMs:2000}}}}};
  await db.batch([
    db.prepare('INSERT INTO publishers(id,name,domain,gam_path) VALUES(?,?,?,?)').bind(site,'Synthetic A/B',site+'.example.invalid','/999/'+site+'/'),
    db.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)').bind('cfg',site,JSON.stringify(config)),
    db.prepare('INSERT INTO ad_units(id,publisher_id,code,type,size_map_key) VALUES(?,?,?,?,?)').bind('unit',site,'Billboard','ATF','display'),
    db.prepare('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)').bind('map',site,'display',JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])),
    db.prepare('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)').bind('rule',site,'__DEFAULT__',JSON.stringify({timeout:800,refresh:{enabled:false}}))]);
  await select('3.40.0');const old=await generate('Existing 3.40.0'),oldSaved=await saved(old);
  const oldDownload=await request(base+'/builtin-releases',{method:'POST',body:{action:'download',releaseId:old}});assert.equal(oldDownload.status,200);const oldZip=new Uint8Array(await oldDownload.arrayBuffer());
  await select('3.40.1');const a=await generate('3.40.1 A');
  const revenue=await json(base+'/revenue-optimization');await json(base+'/revenue-optimization',{method:'PUT',body:{expectedRevision:revenue.revision,settings:{schemaVersion:1,scopes:{__DEFAULT__:{refreshBatchWindowMs:250}}}}});
  const b=await generate('3.40.1 B'),A=await saved(a),B=await saved(b);
  await mkdir(output,{recursive:true});await writeFile(output+'/source-implementation.html',A.files['implementation.html']);
  const sourceDownload=await request(base+'/builtin-releases',{method:'POST',body:{action:'download',releaseId:a}});assert.equal(sourceDownload.status,200);
  const sourceZip=new Uint8Array(await sourceDownload.arrayBuffer()),sourceFiles=unzipSync(sourceZip);
  assert.deepEqual(Object.keys(sourceFiles).sort(),Object.keys(A.files).sort());
  for(const [name,bytes] of Object.entries(A.files))assert.deepEqual(sourceFiles[name],bytes);
  await writeFile(output+'/source-3401.zip',sourceZip);
  await writeFile(output+'/source-3401-index.json',JSON.stringify(A.index,null,2)+'\n');
  await writeFile(output+'/source-3401-record.json',JSON.stringify({release:A.release,runtime:A.manifest.runtime,zipSha256:hash(sourceZip),scope:'Actual compiled local MAIN generate, immutable save and original download; synthetic site, no publisher traffic'},null,2)+'\n');
  check('Saved 3.40.1 export fixture is the original downloaded ZIP with exact immutable members',true);
  check('Compiled MAIN generated both exact 3.40.1 GAM-only arms',[A,B].every(v=>v.manifest.runtime.runtimeVersion==='3.40.1'&&!v.files['prebid.js']));
  const baseline=await business(),sources=await sourceObjects(),objectsBefore=JSON.stringify((await bucket.list()).objects.map(o=>[o.key,o.etag]));
  const mixed={a:old,b,name:'Mixed must refuse',testId:'mixed3401',trafficBPercent:50};
  const refused=await json(ab+'/check',{method:'POST',body:mixed});check('Mixed 3.40.0/3.40.1 is refused explicitly',!refused.compatible&&refused.refusal.code==='cmp-pair-required');
  assert.equal((await request(ab,{method:'POST',body:mixed})).status,422);
  check('Mixed refusal has no object or publisher/configuration writes',await business()===baseline&&JSON.stringify((await bucket.list()).objects.map(o=>[o.key,o.etag]))===objectsBefore);
  for(const counted of [false,true]){
    const now=Date.now(),input={a,b,name:'3.40.1 '+(counted?'counted':'plain'),testId:counted?'cmp3401_counted':'cmp3401_plain',trafficBPercent:50,
      ...(counted?{pageCounting:{population:'all-assigned-v1',timeZone:'UTC',allowedOrigins:['https://'+site+'.example.invalid'],startsAt:new Date(now-60000).toISOString(),endsAt:new Date(now+3600000).toISOString()}}:{})};
    const compatibility=await json(ab+'/check',{method:'POST',body:input});assert(compatibility.compatible,JSON.stringify(compatibility));check('Compiled Check accepts '+input.name,compatibility.checks.some(c=>c.result==='cmp-wrapper-before-gpt'));
    const created=await json(ab,{method:'POST',body:input},201),record=created.record;
    check('Compiled Save pins '+input.name,record.loader.version===(counted?'1.6.3':'1.6.2'));
    const bytes=await download(record.id),files=unzipSync(bytes);
    const expected=await composeAbBundle({...input,site,actor:{email:actor},a:A,b:B,...(counted?{pageCounting:record.pageCounting}:{})});
    assert.deepEqual(bytes,expected.zip);
    check('Actual downloaded '+input.name+' preserves both source scripts',Buffer.from(files[record.arms.A.path]).equals(Buffer.from(A.files['ads.min.js']))&&Buffer.from(files[record.arms.B.path]).equals(Buffer.from(B.files['ads.min.js'])));
    const retry=await json(ab,{method:'POST',body:input});check('Compiled retry retains '+input.name+' identity',!retry.created&&retry.record.id===record.id);
    assert.deepEqual(await download(record.id),bytes);assert.equal((await json(ab+'/'+record.id)).record.loader.version,record.loader.version);
    const counts=await json(ab+'/'+record.id+'/measurement/page-counts');
    check('Compiled measurement projection keeps VersionId for '+input.name,counts.source.reportingKey==='VersionId'&&counts.source.loader.version===record.loader.version&&counts.supported===counted);
    check('A/B '+input.name+' leaves publisher state and saved sources unchanged',await business()===baseline&&await sourceObjects()===sources);
  }
  const retained=await request(base+'/builtin-releases',{method:'POST',body:{action:'download',releaseId:old}});assert.equal(retained.status,200);assert.deepEqual(new Uint8Array(await retained.arrayBuffer()),oldZip);
  check('Prior 3.40.0 package remains byte-identical',oldSaved.manifest.runtime.runtimeVersion==='3.40.0');
  check('No external requests were attempted',outbound===0);
  await mkdir(output,{recursive:true});await writeFile(output+'/results.json',JSON.stringify({passed:true,checks,outboundRequests:outbound,scope:'Compiled local MAIN; synthetic D1/R2 and sites; no ad traffic'},null,2)+'\n');console.log('Compiled 3.40.1 MAIN A/B: '+checks.length+' checks PASS');
}finally{await mf?.dispose();await rm(directory,{recursive:true,force:true});}
