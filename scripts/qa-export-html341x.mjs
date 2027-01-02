/** MBA-514: real Export panel + original complete MAIN releases. No ad code executes. */
import '../worker/runtime-canonical/install-app.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {unzipSync} from 'fflate';
import {adminAuditStore} from '../tests/support/admin-audit-store.mjs';
import {runtime341QaSnapshots} from './prepare-runtime341-qa.mjs';
import {runtimeCatalog} from '../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {parsePrebidHeader} from '../worker/runtime/prebid-artifact-check.mjs';
import {readPreviewSnapshot} from '../worker/runtime/builtin-preview-service.mjs';
import {digest} from '../worker/runtime/preview-snapshot.mjs';
import {changeSiteRuntime} from '../worker/site-runtime/service.mjs';
import {activatePrebidBuild} from '../worker/prebid-builds.ts';
import {generatePackage,readPackage,packageDownload,packageAssetResponse} from '../worker/site-runtime/releases.mjs';
import {savedExportProfile,validateSavedExportSetup,verifySavedExportMember} from '../src/export/saved-setup.mjs';
import {html341PackageInventory,assertHtml341PackageMetadata,assertHtml341NativeIntegrity} from '../shared/runtime-html/artifact-profile.mjs';

const root=resolve(import.meta.dirname,'..'),args=process.argv.slice(2);
const options={out:'.generated/export-html341x'};
for(let i=0;i<args.length;i+=2){assert(['--out','--test-off','--test-on'].includes(args[i])&&args[i+1],'Use --out, --test-off and --test-on with values.');options[args[i].slice(2)]=args[i+1];}
assert(Boolean(options['test-off'])===Boolean(options['test-on']),'Supply both actual TEST originals or neither.');
const out=resolve(root,options.out),sha=bytes=>createHash('sha256').update(bytes).digest('hex'),decode=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);
await mkdir(out,{recursive:false});
const artifacts=[],sourceHead=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
const sdkPath=resolve(root,'vendor/prebid/ad-viewability-11.34.0-1/prebid.js'),sdkBytes=new Uint8Array(await readFile(sdkPath)),sdkManifest=JSON.parse(await readFile(resolve(sdkPath,'../manifest.json'),'utf8')),header=parsePrebidHeader(decode(sdkBytes));
assert.equal(sha(sdkBytes),sdkManifest.buildSha256);assert.equal(header.version,'11.34.0');
const snapshot=f=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),'audit-site',{includePrebid:true});
async function original(version,enabled,extended=false){
 const key=version+'-'+(enabled?'on':extended?'off-extended':'off'),source=runtime341QaSnapshots().find(row=>row.key===(extended?'off-takeover':enabled?'on-refresh':'off-baseline')).snapshot;
 const f=adminAuditStore({config:{enablePrebid:false,userSync:false}});
 try{
  for(const table of ['ad_units','size_maps','bidders','bidder_overrides','unit_rules','prebid_builds'])f.sqlite.prepare('DELETE FROM '+table).run();
  f.sqlite.prepare('UPDATE publishers SET name=?,domain=?,gam_path=? WHERE id=?').run('Export '+key,'export.fixture.invalid',source.site.gam_path,'audit-site');
  for(const [i,u]of source.units.entries())f.sqlite.prepare('INSERT INTO ad_units(id,publisher_id,code,type,size_map_key,sort_order) VALUES(?,?,?,?,?,?)').run('export-u'+i,'audit-site',u.code,u.type,u.size_map_key,i);
  for(const [i,m]of source.maps.entries())f.sqlite.prepare('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)').run('export-m'+i,'audit-site',m.name,m.map_json);
  for(const [i,b]of source.bidders.entries())f.sqlite.prepare('INSERT INTO bidders(id,publisher_id,bidder,params_json,enabled) VALUES(?,?,?,?,?)').run('export-b'+i,'audit-site',b.bidder,b.params_json,b.enabled);
  for(const [i,r]of source.rules.entries())f.sqlite.prepare('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)').run('export-r'+i,'audit-site',r.rule_key,r.rule_json);
  const c=JSON.parse(source.config.config_json);c.enablePrebid=false;c.userSync=false;c.builtinRuntimeSelection={schemaVersion:1,runtime:pinRuntime(runtimeCatalog.find(r=>r.version==='3.40.1'),{allowPreview:true}),prebid:null};f.writeConfig(c);
  const sdkKey='publishers/audit-site/prebid-builds/export-native/prebid.js';
  f.sqlite.prepare('INSERT INTO prebid_builds(id,publisher_id,version,file_key,modules_json,status) VALUES(?,?,?,?,?,?)').run('export-native','audit-site',header.version,sdkKey,JSON.stringify(header.modules),'current');
  f.objects.set(sdkKey,sdkBytes);f.metadata.set(sdkKey,{sha256:sha(sdkBytes),version:header.version});
  f.env.BUILDS.head=async key=>f.objects.has(key)?{size:f.objects.get(key).length,customMetadata:f.metadata.get(key)}:null;
  await changeSiteRuntime(f.env,'audit-site','export-qa@fixture.invalid',{action:'setup',revision:await digest(await snapshot(f)),runtime:pinRuntime(runtimeCatalog.find(r=>r.version===version),{allowPreview:true}),allowPreview:true,enablePrebid:enabled});
  if(enabled){const response=await activatePrebidBuild(new Request('https://fixture.invalid/sdk',{method:'POST'}),f.env,'audit-site','export-native');assert.equal(response.status,200,JSON.stringify(await response.json()));}
  const generated=await generatePackage(f.env,'audit-site','export-qa@fixture.invalid',{revision:await digest(await snapshot(f)),notes:'MBA-514 immutable original '+key});
  const response=await packageDownload(f.env,'audit-site',generated.release.id);assert.equal(response.status,200);
  const bytes=new Uint8Array(await response.arrayBuffer()),pkg=await readPackage(f.env,'audit-site',generated.release.id),files=unzipSync(bytes);
  assert.deepEqual(Object.keys(files).sort(),Object.keys(pkg.files).sort());for(const[name,body]of Object.entries(files))assert.deepEqual(body,pkg.files[name],name);
  const indexed=await packageAssetResponse(new Request('https://fixture.invalid/index'),f.env,'audit-site',generated.release.id,null);assert.equal(indexed.status,200);const {descriptor}=await indexed.json();
  const path=resolve(out,key+'.zip');await writeFile(path,bytes);
  return admit(key,path,sha(bytes),'release',descriptor);
 }finally{f.close();}
}
async function admit(key,path,expectedSha256,sourceKind,storedDescriptor){
 const bytes=await readFile(path);assert.equal(sha(bytes),expectedSha256);
 const files=unzipSync(bytes),config=JSON.parse(decode(files['config.json'])),manifest=JSON.parse(decode(files['manifest.json']));
 const inventory=Object.entries(files).map(([name,body])=>({name,sha256:sha(body),byteSize:body.byteLength}));
 const releaseId=sourceKind==='release'?manifest.releaseId:'builtin-draft-'+sha(new TextEncoder().encode(JSON.stringify({siteId:manifest.siteId,inventory})));
 const descriptor=storedDescriptor??{releaseId,siteId:manifest.siteId,runtime:manifest.runtime,prebidBuild:manifest.prebidBuild,mode:manifest.mode,nativeBootstrap:manifest.nativeBootstrap,files:inventory};
 assert.equal(descriptor.releaseId,releaseId);assert.equal(descriptor.siteId,manifest.siteId);
 assert.deepEqual(descriptor.files.map(x=>x.name).sort(),inventory.map(x=>x.name).sort());
 for(const row of inventory){const indexed=descriptor.files.find(x=>x.name===row.name);assert.equal(indexed.sha256,row.sha256);assert.equal(indexed.byteSize,row.byteSize);}
 const registered=runtimeCatalog.find(runtime=>runtime.id===manifest.runtime.runtimeId&&runtime.version===manifest.runtime.runtimeVersion);
 assert(registered,'The original must use an exact registered runtime.');
 assert.deepEqual(manifest.runtime,pinRuntime(registered,{allowPreview:true}));
 assert.deepEqual(descriptor.runtime,manifest.runtime);
 assert.deepEqual(descriptor.prebidBuild,manifest.prebidBuild);
 assert.deepEqual(inventory.map(row=>row.name).sort(),html341PackageInventory(manifest.runtime,{prebidEnabled:config.options.enablePrebid}));
 assertHtml341PackageMetadata({runtime:manifest.runtime,manifest,config,prebidBuild:manifest.prebidBuild,sourceKind,inventory});
 await assertHtml341NativeIntegrity(manifest,files['prebid.js']);
 validateSavedExportSetup({config,manifest,siteId:manifest.siteId,releaseId,sourceKind});
 await verifySavedExportMember(manifest,'config.json',files['config.json']);await verifySavedExportMember(manifest,'implementation.html',files['implementation.html']);
 const html=decode(files['implementation.html']),scripts=[...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/g)].map(m=>m[1]);
 assert.equal(scripts.filter(s=>/(?:^|\/)ads(?:\.min)?\.js$/.test(s)).length,1);assert.equal(scripts.filter(s=>s==='https://securepubads.g.doubleclick.net/tag/js/gpt.js').length,1);assert(!scripts.some(s=>/(?:^|\/)prebid\.js$/.test(s)));
 assert(/CMP stub/i.test(html)&&html.search(/CMP stub/i)<html.indexOf('<script'));
 const row={key,sourceKind,archive:{path,sha256:expectedSha256},runtimeVersion:manifest.runtime.runtimeVersion,prebidEnabled:config.options.enablePrebid,projection:manifest.mode.projection,descriptor,profile:savedExportProfile(config),members:inventory};
 artifacts.push(row);return row;
}
for(const version of ['3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4'])for(const enabled of [false,true])await original(version,enabled);
await original('3.41.2',false,true);
if(options['test-off']){
 for(const[role,expected]of [['off','1eb8e9c9f030caee378dc92237b62775d5eb89b58a233469a2d21cfdd415ad55'],['on','3cc36f29ebb47cea50d589d3fef6300237266b24b40998db2e29524ae90d74f4']])await admit('test58f-'+role,resolve(options['test-'+role]),expected,'candidate');
}
const source=String.raw`
import React from 'react';import{createRoot}from'react-dom/client';import ExportPanel from './src/components/ExportPanel';import{downloadStoredPackage}from'./src/download/saved-package.mjs';
import './src/styles.css';import './src/app-layout.css';import './src/export.css';
const cases=CASES,initial=new URLSearchParams(location.search).get('case'),selected=cases.find(r=>r.key===initial&&r.sourceKind==='release');if(!selected)throw Error('Unknown original case');
const site={id:'audit-site',name:'Current site has different inventory',domain:'current.fixture.invalid',gamPath:'/999/current/',currentVersion:selected.descriptor.releaseId};
const names={adsJs:'ads.js',adsMinJs:'ads.min.js',prebidJs:'prebid.js',config:'config.json',manifest:'manifest.json',css:'min-height.css',stickyCss:'sticky.css',divCsv:'div-export.csv',implementation:'implementation.html'};
const releases=cases.filter(r=>r.sourceKind==='release').map(r=>({id:r.descriptor.releaseId,publisherId:site.id,version:r.descriptor.releaseId,status:r.key===initial?'production':'draft',notes:r.key,createdAt:'2026-12-23T12:00:00Z',publishedAt:null,urls:Object.fromEntries(Object.entries(names).map(([k,n])=>[k,'/fixture/'+r.key+'/'+n]))}));
const calls=[],completed=[],nativeFetch=window.fetch.bind(window);let held=null,failNext=null,tamperNext=null,channelHeld=null;
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
window.fetch=async(input,options={})=>{
 const url=new URL(typeof input==='string'?input:input.url,location.href);calls.push(url.pathname);if(url.origin!==location.origin)throw Error('External request refused');if(options.method&&options.method!=='GET')throw Error('Unexpected mutation');
 if(url.pathname==='/api/publishers/audit-site/ad-units')return json({ok:true,adUnits:[{id:'current',code:'CurrentOnly',type:'ATF',enabled:true,sortOrder:0}]});
 if(url.pathname==='/api/publishers/audit-site/releases'){const value={ok:true,releases:structuredClone(releases),channels:{current:Object.fromEntries(Object.values(names).map(n=>[n,'/cdn/audit-site/current/'+n])),staging:Object.fromEntries(Object.values(names).map(n=>[n,'/cdn/audit-site/staging/'+n]))}};if(channelHeld){const h=channelHeld;h.started=true;await new Promise(resolve=>h.release=resolve);channelHeld=null;}return json(value);}
 if(url.pathname.endsWith('/prebid-mode'))return json({ok:true,prebidMode:{enabled:!selected.prebidEnabled,mode:selected.prebidEnabled?'gam-adx-only':'gam-prebid'},savedState:{currentPrebidBuild:{id:'wrong-live',version:'99.99.0',uploadedAt:'2026-12-23'}}});
 if(url.pathname.endsWith('/prebid-builds'))return json({ok:true,builds:[{id:'wrong-live',version:'99.99.0',modules:['wrongCurrentModule'],status:'current'}]});
 const direct=/^\/fixture\/([^/]+)\/(.+)$/.exec(url.pathname),stored=/^\/api\/publishers\/audit-site\/builtin-releases\/([^/]+)\/(index|files\/(.+))$/.exec(url.pathname),candidate=/^\/test-api\/releases\/([^/]+)\/(index|files\/(.+))$/.exec(url.pathname);
 const match=stored??candidate,item=direct?cases.find(r=>r.key===direct[1]):match?cases.find(r=>r.descriptor.releaseId===match[1]):null;if(!item)throw Error('Unexpected fixture URL: '+url.pathname);
 if(match&&match[2]==='index')return json({descriptor:item.descriptor});
 const name=decodeURIComponent(direct?direct[2]:match[3]);
 if(held&&held.key===item.key&&held.name===name){const h=held;h.started=true;await new Promise(resolve=>h.release=resolve);if(held===h)held=null;}
 if(failNext&&failNext.key===item.key&&failNext.name===name){failNext=null;return json({error:'Synthetic saved setup unavailable'},503);}
 const response=await nativeFetch('/fixture/'+item.key+'/'+encodeURIComponent(name),options);await response.clone().arrayBuffer();completed.push({key:item.key,name,path:url.pathname});
 if(tamperNext&&tamperNext.key===item.key&&tamperNext.name===name){tamperNext=null;return new Response((await response.text())+'\ncorrupt',{status:200});}return response;
};
window.__exportFixture={cases,releases,calls,completed,hold(key,name='config.json'){held={key,name,started:false,release:null};window.__exportHold=held;},holdChannels(){channelHeld={started:false,release:null};window.__channelHold=channelHeld;},fail(key,name='config.json'){failNext={key,name};},corrupt(key,name){tamperNext={key,name};},promote(key){for(const r of releases)r.status=r.id===cases.find(c=>c.key===key).descriptor.releaseId?'production':'draft';},stage(key){for(const r of releases){if(r.status==='staging')r.status='draft';if(r.id===cases.find(c=>c.key===key).descriptor.releaseId)r.status='staging';}},candidate(key){const row=cases.find(r=>r.key===key&&r.sourceKind==='candidate');return downloadStoredPackage(row.descriptor.releaseId);}};
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.__copied=text;}}});
createRoot(document.getElementById('root')).render(<main style={{padding:16}}><ExportPanel publisherId={site.id} site={site}/></main>);
`.replace('const cases=CASES',()=> 'const cases='+JSON.stringify(artifacts.map(({archive,members,...row})=>row)));
await build({absWorkingDir:root,stdin:{contents:source,resolveDir:root,sourcefile:'export-html341x.tsx',loader:'tsx'},bundle:true,format:'esm',target:'es2022',outfile:resolve(out,'bundle.js'),jsx:'automatic',logLevel:'silent'});
await writeFile(resolve(out,'index.html'),'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Saved HTML export QA</title><link rel="stylesheet" href="/bundle.css"></head><body><div id="root"></div><script type="module" src="/bundle.js"></script></body></html>');
const generated=await Promise.all(['bundle.js','bundle.css','index.html'].map(async name=>({name,sha256:sha(await readFile(resolve(out,name)))})));
await writeFile(resolve(out,'inputs.json'),JSON.stringify({schemaVersion:1,kind:'mba514-actual-main-release-export-fixtures',sourceHead,artifacts,generated,scope:'Synthetic MAIN D1/R2 original releases plus optional unchanged actual TEST candidates. Private SDK members are served only from their original ZIP in memory. No ad libraries execute.'},null,2)+'\n');
console.log(JSON.stringify({out,sourceHead,mainReleases:artifacts.filter(r=>r.sourceKind==='release').length,testCandidates:artifacts.filter(r=>r.sourceKind==='candidate').length,adLibraryExecutions:0}));
