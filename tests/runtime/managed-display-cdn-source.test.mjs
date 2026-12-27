/** Actual MAIN CDN transport for the full immutable archive, then real Pages prepare. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import app from '../../worker/app-builtin-runtime-preview.ts';
import {workspaceStore} from '../support/test-workspace-store.mjs';
import {applyBidderAccountSchema} from '../support/bidder-account-schema.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {siteRuntimeSettings,changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {generatePackage,readPackage} from '../../worker/site-runtime/releases.mjs';
const repo=resolve(import.meta.dirname,'../..'),site='managed-source',origin='https://prebid-professor.mbaucal.workers.dev',sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function fixture(t){
 const f=workspaceStore();t.after(()=>f.close());
 f.sqlite.exec(readFileSync('migrations/0001_initial.sql','utf8').split('INSERT OR IGNORE INTO publishers')[0]);applyBidderAccountSchema(f.sqlite);
 const run=(sql,...args)=>f.sqlite.prepare(sql).run(...args);
 run('INSERT INTO publishers(id,name,domain,gam_path) VALUES(?,?,?,?)',site,'Synthetic source','source.invalid','/999/source/');
 run('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)','cfg',site,JSON.stringify({enablePrebid:false,runtimeControls:{sticky:{bottomAdUnitId:''},floors:{enabled:false}}}));
 run('INSERT INTO ad_units(id,publisher_id,code,type,media_type,size_map_key,enabled,sort_order) VALUES(?,?,?,?,?,?,?,?)','p1',site,'P1','ATF','banner','display',1,0);
 run('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)','map',site,'display',JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}]));
 run('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)','rule',site,'__DEFAULT__',JSON.stringify({timeout:1500,refresh:{enabled:false}}));
 const r2=memoryR2({prefix:`publishers/${site}/`});f.env.BUILDS=r2.bucket;f.env.ASSETS={fetch:async()=>new Response('Not found',{status:404})};
 const select=async version=>{const state=await siteRuntimeSettings(f.env,site),runtime=state.runtimes.find(row=>row.version===version);assert(runtime);await changeSiteRuntime(f.env,site,'tester',{action:'version',revision:state.revision,runtime:runtime.pin,allowPreview:true});};
 const generate=async format=>(await generatePackage(f.env,site,'tester',{notes:'Transport test',revision:(await siteRuntimeSettings(f.env,site)).revision,...(format?{integrationKitFormat:format}:{})})).release.id;
 return {...f,r2,select,generate};
}
test('MAIN immutable CDN serves every exact NEW334 kit entry; private API and invalid paths remain closed',async t=>{
 const f=await fixture(t);await f.select('3.34.0');const id=await f.generate('both'),stored=await readPackage(f.env,site,id),base=`${origin}/cdn/${site}/releases/${id}`;
 const beforeConfig=f.sqlite.prepare('SELECT config_json FROM publisher_configs').get().config_json,puts=f.r2.log.puts.length,cdn={};
 for(const [name,bytes]of Object.entries(stored.files)){
  const response=await app.fetch(new Request(base+'/'+name),f.env,{});assert.equal(response.status,200,name);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes,name);cdn[base+'/'+name]=Buffer.from(bytes).toString('base64');
 }
 const name='integration/shared/ad-runtime-loader.js';
 for(const variant of [name,encodeURIComponent(name)])for(const method of ['GET','HEAD']){
  const response=await app.fetch(new Request(base+'/'+variant,{method}),f.env,{});assert.equal(response.status,200,variant);
  assert.equal(response.headers.get('content-type'),'application/javascript');assert.equal(response.headers.get('cache-control'),'public, max-age=31536000, immutable');assert.equal(response.headers.get('access-control-allow-origin'),'*');assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()),method==='HEAD'?new Uint8Array():stored.files[name]);
 }
 const html=await app.fetch(new Request(base+'/integration/html/index.html'),f.env,{});assert.match(html.headers.get('content-security-policy'),/^sandbox allow-scripts allow-popups;/);assert.doesNotMatch(html.headers.get('content-security-policy'),/allow-same-origin/);assert.equal(html.headers.get('cache-control'),'private, no-store');
 const privateRead=await app.fetch(new Request(`${origin}/api/publishers/${site}/builtin-releases/${id}/files/${encodeURIComponent(name)}`),f.env,{});assert.equal(privateRead.status,401);
 const gets=f.r2.log.gets.length;
 for(const invalid of ['integration%252Fshared%252Fad-runtime-loader.js','integration%2F..%2FREADME.txt','integration%5Cshared%5Cad-runtime-loader.js','integration%2Funknown.js','integration/shared/nope.js']){
  const response=await app.fetch(new Request(base+'/'+invalid),f.env,{});assert.notEqual(response.status,200,invalid);
 }
 assert.equal(f.r2.log.gets.length,gets,'Malformed or non-allowlisted paths must not read storage.');
 assert.equal(f.r2.log.puts.length,puts);assert.equal(f.sqlite.prepare('SELECT config_json FROM publisher_configs').get().config_json,beforeConfig);assert.equal(f.sqlite.prepare('SELECT current_release_id FROM publishers').get().current_release_id,null);
 // Run the production prepare CLI. Its fetch shim contains only actual Worker CDN responses.
 const root=mkdtempSync(resolve(tmpdir(),'managed-cdn-pages-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 mkdirSync(resolve(root,'tools'));writeFileSync(resolve(root,'tools/historical-inputs.json'),readFileSync(resolve(repo,'tools/historical-inputs.json')));
 const input={site_id:site,release_id:id,release_version:id,release_base_url:base,manifest_sha256:sha(stored.files['manifest.json']),correlation_id:'22222222-2222-4222-8222-222222222222',callback_url:origin+'/api/deployments/callback',account_id:'a'.repeat(32),project_name:'managed-pages',branch:'main',channel:'production',github_environment:'CLOUDFLARE_API_TOKEN'};
 writeFileSync(resolve(root,'cdn.json'),JSON.stringify(cdn));
 const shim=resolve(root,'fetch.mjs');writeFileSync(shim,`import {readFileSync} from 'node:fs';const cdn=JSON.parse(readFileSync(${JSON.stringify(resolve(root,'cdn.json'))},'utf8'));globalThis.fetch=async url=>{if(url==='https://api.cloudflare.com/client/v4/accounts/${'a'.repeat(32)}/pages/projects/managed-pages')return Response.json({success:true,result:{name:'managed-pages',production_branch:'main'}});if(cdn[url])return new Response(Buffer.from(cdn[url],'base64'));throw Error('Unexpected network '+url);};`);
 const run=spawnSync(process.execPath,['--import',shim,resolve(repo,'scripts/pages-release-verification.mjs'),'prepare'],{cwd:root,encoding:'utf8',env:{...process.env,DEPLOY_INPUTS:JSON.stringify(input),GITHUB_REF:'refs/heads/main',GITHUB_RUN_ID:'123456',GITHUB_SHA:'a'.repeat(40),CLOUDFLARE_API_TOKEN:'synthetic-only'}});
 assert.equal(run.status,0,run.stderr);const dist=resolve(root,'.generated/pages-release/dist');assert.deepEqual(readdirSync(dist).sort(),['_headers','ads.js']);assert.deepEqual(readFileSync(resolve(dist,'ads.js')),Buffer.from(stored.files['ads.min.js']));
 const verified=JSON.parse(readFileSync(resolve(root,'.generated/pages-release/verification.json'),'utf8')).verified;assert.equal(verified.deliveryProfile,'scripts-v1');assert.deepEqual(verified.files.map(row=>row.name),['ads.js']);
 // A valid helper belonging to the other format is still rejected by immutable inventory.
 const htmlId=await f.generate('html');const absent=await app.fetch(new Request(`${origin}/cdn/${site}/releases/${htmlId}/integration/react/Example.tsx`),f.env,{});assert.equal(absent.status,404);
 await f.select('3.33.0');const oldId=await f.generate();const oldHelper=await app.fetch(new Request(`${origin}/cdn/${site}/releases/${oldId}/${name}`),f.env,{});assert.equal(oldHelper.status,404);const oldScript=await app.fetch(new Request(`${origin}/cdn/${site}/releases/${oldId}/ads.js`),f.env,{});assert.equal(oldScript.status,200);
});
