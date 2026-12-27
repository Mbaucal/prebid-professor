/** Synthetic private receipt tests; no Cloudflare resources or publisher traffic. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {resolve,relative,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const checkout=resolve(import.meta.dirname,'../..');
const sourceRoot=resolve(process.env.ACTIVE_COMPILER_SOURCE_ROOT??checkout);
const {build}=await import(pathToFileURL(resolve(sourceRoot,'node_modules/esbuild/lib/main.js')));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const H='a'.repeat(64),actor='qa@example.invalid';
async function load(file,{canonical=false}={}){
  const result=await build({entryPoints:[resolve(checkout,file)],absWorkingDir:sourceRoot,bundle:true,write:false,
    format:'esm',platform:'node',logLevel:'silent',nodePaths:[resolve(sourceRoot,'node_modules')],
    alias:{terser:canonical?resolve(sourceRoot,'node_modules/terser/main.js'):resolve(checkout,'vendor/terser-compatible-security/index.mjs')},
    plugins:[{name:'sparse-checkout-source-fallback',setup(builder){builder.onResolve({filter:/^(?:\.|\/)/},args=>{
      const location=isAbsolute(args.path)?args.path:resolve(args.resolveDir,args.path);
      const base=location.startsWith(checkout+'/')?checkout:location.startsWith(sourceRoot+'/')?sourceRoot:null;
      if(!base)return;
      const name=relative(base,location);
      for(const root of [checkout,sourceRoot])for(const ext of ['','.mjs','.ts','.js','.json']){
        const candidate=resolve(root,name)+ext;
        if(existsSync(candidate))return {path:candidate};
      }
    });}}]});
  return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
}
const active=await load('scripts/active-compiler-executor.mjs');
const canonical=await load('scripts/active-compiler-executor.mjs',{canonical:true});
function database(){
  const statements=[],receipts=[];
  const db={prepare(sql){return {bind(...values){const statement={sql,values,async run(){receipts.push(JSON.parse(values[4]));return {meta:{changes:1}};}};statements.push(statement);return statement;}};}};
  return {db,statements,receipts};
}
const context=overrides=>({siteId:'test-site',actor,artifactId:'artifact-'+H,contentSha256:H,hashKind:'zip-sha256',
  disposition:'created',operation:'minify-test-output',inputs:[{kind:'configuration-snapshot',sha256:H}],...overrides});

test('canonical offline execution adds no receipt or database dependency',async()=>{
  assert.equal(canonical.activeCompilerExecutor(),null);
  assert.equal(canonical.prepareCompilerGenerationReceipt(null,{}),null);
  await canonical.appendCompilerGenerationReceipt(null,{});
});
test('private receipts distinguish selected executable, invoked implementation and reused content',async()=>{
  const f=database(),executor=active.activeCompilerExecutor();assert(Object.isFrozen(executor));
  await active.appendCompilerGenerationReceipt(f.db,context());
  await active.appendCompilerGenerationReceipt(f.db,context({disposition:'reused'}));
  await active.appendCompilerGenerationReceipt(f.db,context({operation:'preserve-original',actualExecutor:null}));
  await active.appendCompilerGenerationReceipt(f.db,context({operation:'compile-legacy',actualExecutor:'safe-whitespace-v1'}));
  assert.deepEqual(f.receipts[0].selectedExecutor,executor);assert.deepEqual(f.receipts[0].actualExecutor,executor);
  assert.equal(f.receipts[1].disposition,'reused');assert.equal(f.receipts[1].artifactId,f.receipts[0].artifactId);
  assert.notEqual(f.receipts[1].attemptId,f.receipts[0].attemptId);
  assert.equal(f.receipts[2].actualExecutor,null);assert.deepEqual(f.receipts[2].selectedExecutor,executor);
  assert.deepEqual(f.receipts[3].actualExecutor,{name:'safe-whitespace-v1'});
  assert(f.receipts.every(r=>r.producerClaim==='current-attempt-only'));
});
test('guarded release registration cannot claim created after a failed snapshot guard',()=>{
  const f=database();active.prepareCompilerGenerationReceipt(f.db,context({onlyIfPreviousWrite:true}));
  const statement=f.statements[0];
  const script=`import json,sqlite3,sys
v=json.load(sys.stdin)
for accepted in [0,1]:
 db=sqlite3.connect(':memory:')
 db.execute('CREATE TABLE releases(id TEXT PRIMARY KEY)')
 db.execute('CREATE TABLE audit_log(id TEXT,actor TEXT,action TEXT,publisher_id TEXT,entity_type TEXT,entity_id TEXT,details_json TEXT,created_at TEXT)')
 db.execute('INSERT INTO releases SELECT ? WHERE ?',('new-release',accepted))
 db.execute("INSERT INTO audit_log(id,action) SELECT 'existing-audit','builtin_release.generated' WHERE changes()=1")
 db.execute(v['sql'],v['values'])
 assert db.execute("SELECT COUNT(*) FROM audit_log WHERE action='compiler.generation.receipt'").fetchone()[0]==accepted
print('guarded registration verified')`;
  const result=spawnSync('python3',['-c',script],{input:JSON.stringify(statement),encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/verified/);
});

function storageFixture(){
  const row={id:'tanjug',name:'Tanjug',domain:'tanjug.rs',gam_path:'/22852026051/Tanjug.rs-Display/',
    config_json:JSON.stringify({enablePrebid:true,prebidBidCache:{enabled:true,maxBidAgeSeconds:60}})};
  const objects=new Map(),receipts=[];let loseRecord=false;
  const db={withSession(){return this;},prepare(sql){return {bind(...values){return {
    first:async()=>values[0]===row.id?{...row}:null,
    run:async()=>{assert.match(sql,/compiler.generation.receipt/);receipts.push(JSON.parse(values[4]));return {meta:{changes:1}};},
  };}};}};
  const bucket={get:async key=>objects.get(key)??null,
    list:async({prefix})=>({objects:[...objects].filter(([k])=>k.startsWith(prefix)).map(([key,o])=>({key,customMetadata:o.customMetadata})),truncated:false}),
    put:async(key,input,options)=>{if(objects.has(key))return null;const bytes=Buffer.from(input);
      objects.set(key,{size:bytes.length,customMetadata:options.customMetadata,arrayBuffer:async()=>Uint8Array.from(bytes).buffer});
      return loseRecord&&key.endsWith('.json')?null:{};}};
  return {env:{DB:db,BUILDS:bucket},objects,receipts,lose:()=>{loseRecord=true;}};
}
const request=(body,url='https://app.invalid/api/library')=>new Request(url,{method:body?'POST':'GET',
  headers:body?{'content-type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
test('named scripts and configurable packages report concurrent metadata winners as reused; GET stays read-only',async()=>{
  const scripts=await load('worker/site-runtime/script-library.mjs');
  const editor=await load('worker/site-runtime/ab-editor.mjs');
  // Load the exported settings without guessing the accepted schema.
  const settingsModule=await load('worker/experiments/package-settings-v1.mjs');
  for(const kind of ['named','configurable']){
    const f=storageFixture();
    const stateResponse=kind==='named'?await scripts.scriptLibraryResponse(request(),f.env,'tanjug',null,null,actor)
      :await editor.abEditorResponse(request(),f.env,'tanjug',null,actor);
    assert.equal(stateResponse.status,200,await stateResponse.clone().text());
    const state=await stateResponse.json(),archive=Buffer.from('synthetic immutable ZIP'),archiveSha256=hash(archive);
    f.lose();let response;
    if(kind==='named')response=await scripts.scriptLibraryResponse(request({revision:state.revision,name:'Concurrent version',refreshSeconds:10}),f.env,'tanjug','scripts',null,actor,
      {scriptBuilder:async({name,settings})=>{const id='tanjug-script-1.0.0-'+H;return {id,name,settings,archive,archiveSha256,
        manifest:{id,name,baseline:'bd0d9a6973903a3ec585f88e4b815eefb7a061ec8a32593f671b53ce211dfb1e'}};}});
    else response=await editor.abEditorResponse(request({revision:state.revision,settings:structuredClone(settingsModule.DEFAULT_PACKAGE_SETTINGS),notes:''}),f.env,'tanjug',null,actor,
      {build:async()=>({release:'tanjug-ab-2.0.0-'+H,archive,archiveSha256})});
    assert.equal(response.status,201,await response.clone().text());assert.equal(f.receipts.length,1);
    assert.equal(f.receipts[0].disposition,'reused');assert.equal(f.receipts[0].contentSha256,archiveSha256);
    const before=[...f.objects].map(([k,o])=>[k,o]);
    if(kind==='named')await scripts.scriptLibraryResponse(request(),f.env,'tanjug',null,null,actor);
    else await editor.abEditorResponse(request(),f.env,'tanjug',null,actor);
    assert.equal(f.receipts.length,1);assert.deepEqual([...f.objects],before);
  }
});

test('preservation retries keep original records byte-exact and identify no invoked minifier',async()=>{
  const originals=await load('worker/site-runtime/original-sources.mjs');
  const {memoryR2}=await import(pathToFileURL(resolve(sourceRoot,'tests/support/memory-r2.mjs')));
  const r2=memoryR2({prefix:'original-script-sources/v1/'}),f=database();
  const onGeneration=context=>active.appendCompilerGenerationReceipt(f.db,{siteId:'politika',actor,...context});
  const first=await originals.saveOriginalSources(r2.bucket,'politika',actor,{onGeneration});
  assert.equal(f.receipts.length,2);assert(f.receipts.every(r=>r.disposition==='created'&&r.actualExecutor===null));
  const before=[...r2.objects].map(([key,o])=>[key,Buffer.from(o.bytes)]),puts=r2.log.puts.length;
  const again=await originals.saveOriginalSources(r2.bucket,'politika','another@example.invalid',{onGeneration});
  assert.deepEqual(again,first);assert.equal(r2.log.puts.length,puts);
  assert.deepEqual([...r2.objects].map(([key,o])=>[key,Buffer.from(o.bytes)]),before);
  assert(f.receipts.slice(2).every(r=>r.disposition==='reused'&&r.actualExecutor===null));
  await originals.listOriginalSources(r2.bucket,'politika');assert.equal(f.receipts.length,4);
});
test('A/B composition receipts preserve arms and ZIP identity on create and retry',async()=>{
  const store=await load('worker/experiments/ab-store.mjs');
  const {syntheticDraft}=await import(pathToFileURL(resolve(sourceRoot,'tests/support/ab-synthetic-drafts.mjs')));
  const {memoryR2}=await import(pathToFileURL(resolve(sourceRoot,'tests/support/memory-r2.mjs')));
  const a=await syntheticDraft({script:'window.qaArm="A";'}),b=await syntheticDraft({script:'window.qaArm="B";',runtimeVersion:'9.0.1'});
  const f=database(),r2=memoryR2(),plain=memoryR2(),input={site:'test-site',actor:{email:actor},a,b,name:'QA composition',
    testId:'test_site_1',trafficBPercent:50,now:new Date('2026-12-02T10:00:00Z')};
  const onGeneration=context=>active.appendCompilerGenerationReceipt(f.db,{siteId:'test-site',actor,...context});
  const baseline=await store.createAbTest(plain.bucket,input);
  const first=await store.createAbTest(r2.bucket,{...input,onGeneration});
  assert.deepEqual(first,baseline);assert.equal(f.receipts.length,1);
  assert.equal(f.receipts[0].actualExecutor,null);assert.equal(f.receipts[0].contentSha256,first.record.bundle.zipSha256);
  const before=[...r2.objects].map(([key,o])=>[key,Buffer.from(o.bytes)]);
  const again=await store.createAbTest(r2.bucket,{...input,onGeneration});
  assert.equal(again.created,false);assert.equal(f.receipts[1].disposition,'reused');assert.equal(f.receipts[1].actualExecutor,null);
  assert.deepEqual([...r2.objects].map(([key,o])=>[key,Buffer.from(o.bytes)]),before);
  await store.readAbTest(r2.bucket,'test-site',first.record.id);await store.readAbZip(r2.bucket,'test-site',first.record.id);
  assert.equal(f.receipts.length,2);
});
