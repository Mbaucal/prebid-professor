import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import worker from '../../worker/test-workspace/index.mjs';
import { workspaceStore, ORIGIN, TEST_EMAIL, TEST_PASSWORD } from '../support/test-workspace-store.mjs';
import { packageTestModel, renderPackageTestPage, packageTestPageResponse, testPageHeaders } from '../../worker/site-runtime/test-page.mjs';
import { testPageClient, readTestPageConsent } from '../../worker/site-runtime/test-page-client.mjs';
import { build } from 'esbuild';
import {descriptor as cmpPublisher,fullDescriptor as cmpManaged,staticDescriptor as cmpStatic} from '../../.generated/runtime-338-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
const fixtures = [];
test.afterEach(() => { while(fixtures.length) fixtures.pop().close(); });
const text = new TextEncoder();
function input(prebid=false) {
  return {'config.json':text.encode(JSON.stringify({siteId:'site-a',runtime:{runtimeVersion:'3.10.0'},core:{gamPath:'/123/site-a/',explicitUnits:[
    {id:'Billboard_1',type:'ATF',sizes:[[970,250]],sizeMapName:'Billboard'},
    {id:'InText_1',type:'BTF',sizes:['fluid',[300,250]],sizeMapName:'Text'},
    {id:'Sticky',type:'ATF',sizeMapName:'Sticky'},
    {id:'TakeOver',type:'ATF',sizeMapName:'Overlay'},
  ],sizeMapsRaw:{Billboard:[{viewport:[0,0],sizes:[]},{viewport:[1300,0],sizes:[[970,250]]}],Text:[{viewport:[0,0],sizes:['fluid',[300,250]]}],Sticky:[{viewport:[0,0],sizes:[[320,50]]}]}},options:{sticky:{bottomAdUnitId:'Sticky'}},adPosition:{code:'TakeOver'},prebidBuild:prebid?{version:'11.34.0'}:null})),
  'ads.min.js':text.encode('window.example="</script>";/* exact bytes */'),'min-height.css':text.encode('#Billboard_1{min-height:250px}'),'sticky.css':text.encode('#Sticky{position:fixed;bottom:0}'),...(prebid?{'prebid.js':text.encode('/* Original Prebid */ window.fixturePrebid=true;')}:{}),};
}
test('saved configuration supplies all standard/sticky DIVs and excludes the runtime-created modal',() => {
  const model=packageTestModel(input(),'site-a','saved-one');
  assert.deepEqual(model.units.map(u=>u.id),['Billboard_1','InText_1','Sticky']);assert.equal(model.overlay,'TakeOver');
  assert.equal(model.units[2].sticky,true);assert.equal(model.prebidVersion,null);assert.equal(model.assets.prebid,null);
  assert.deepEqual(model.maps.Billboard[0].sizes,[]);assert.equal(model.units[1].sizes[0],'fluid');
  const html=renderPackageTestPage(model);assert.match(html,/id="InText_1" class="wrapperAd lazyAd"/);assert.match(html,/id="Sticky" class="wrapperAd"/);
  assert.doesNotMatch(html,/id="TakeOver"/);assert.equal(Buffer.from(model.assets.ads,'base64').toString(),new TextDecoder().decode(input()['ads.min.js']));
  assert.deepEqual(Buffer.from(model.assets.stickyCss,'base64'),Buffer.from(input()['sticky.css']));
  assert(html.indexOf('id="Sticky"') > html.indexOf('</main>'),'Real Sticky lives outside diagnostic cards.');
  assert.match(html,/\[data-slot-card\] \.wrapperAd\{outline/);
  const legacy=input();delete legacy['sticky.css'];assert.equal(packageTestModel(legacy,'site-a','old').assets.stickyCss,null);
});
function publisherPathsInput() {
  const files=input(),config=JSON.parse(new TextDecoder().decode(files['config.json']));
  config.core.gamPath=' 34670701/novosti.rs ';
  config.core.explicitUnits=[
    {id:'Billboard',type:'ATF',sizes:[[300,250]],sizeMapName:'Text'},
    {id:'Adhesion',type:'ATF',sizeMapName:'Sticky'},
    {id:'Citulje_P1',type:'BTF',sizes:[[300,250]],sizeMapName:'Text'},
  ];
  config.options.sticky.bottomAdUnitId='Adhesion';
  config.publisherBindings={
    Adhesion:{code:'Sticky',domId:'Adhesion',gamCode:'Sticky',gamPath:'/34670701/novosti.rs/Sticky',position:'Adhesion'},
    Citulje_P1:{code:'Citulje_P1',domId:'Citulje_P1',gamCode:'P1',gamPath:'/34670701/citulje.novosti.rs/P1',position:'citulje'},
  };
  files['config.json']=text.encode(JSON.stringify(config));
  return files;
}
test('archived publisher bindings keep physical DIV IDs separate from exact GAM paths',()=>{
  const files=publisherPathsInput(),before=files['config.json'].slice();
  const model=packageTestModel(files,'site-a','saved-publisher-bindings');
  assert.equal(model.adUnitPath,'/34670701/novosti.rs/');
  assert.deepEqual(model.units.map(unit=>[unit.id,unit.expectedGamPath]),[
    ['Billboard','/34670701/novosti.rs/Billboard'],
    ['Adhesion','/34670701/novosti.rs/Sticky'],
    ['Citulje_P1','/34670701/citulje.novosti.rs/P1'],
  ]);
  assert.equal(model.units[1].sticky,true);
  assert.deepEqual(files['config.json'],before,'Reading archived mappings must not rewrite the saved configuration');
  const html=renderPackageTestPage(model),embedded=JSON.parse(html.match(/data-test-model>(.*?)<\/script>/s)[1]);
  assert.deepEqual(embedded.units,model.units);assert.match(html,/id="Adhesion" class="wrapperAd"/);assert.doesNotMatch(html,/id="Sticky" class="wrapperAd"/);
  assert.deepEqual(Buffer.from(embedded.assets.ads,'base64'),Buffer.from(files['ads.min.js']));
});
test('legacy packages and individually unbound units use the normalized root plus physical ID',()=>{
  for(const root of ['/123/site-a/','123/site-a',' /123/site-a ']){
    const files=input(),config=JSON.parse(new TextDecoder().decode(files['config.json']));config.core.gamPath=root;
    files['config.json']=text.encode(JSON.stringify(config));
    const model=packageTestModel(files,'site-a','legacy');
    assert.deepEqual(model.units.map(unit=>unit.expectedGamPath),model.units.map(unit=>'/123/site-a/'+unit.id));
  }
  const files=publisherPathsInput(),config=JSON.parse(new TextDecoder().decode(files['config.json']));
  delete config.publisherBindings.Adhesion;files['config.json']=text.encode(JSON.stringify(config));
  const units=packageTestModel(files,'site-a','partial-bindings').units;
  assert.equal(units.find(unit=>unit.id==='Adhesion').expectedGamPath,'/34670701/novosti.rs/Adhesion');
  assert.equal(units.find(unit=>unit.id==='Citulje_P1').expectedGamPath,'/34670701/citulje.novosti.rs/P1');
});
test('a malformed saved binding is rejected instead of silently accepting a fallback path',()=>{
  for(const binding of [null,false,'/34670701/novosti.rs/Sticky',[],{},
    {domId:'Sticky',gamPath:'/34670701/novosti.rs/Sticky'},
    {domId:'Adhesion'}, {domId:'Adhesion',gamPath:''},
    {domId:'Adhesion',gamPath:'34670701/novosti.rs/Sticky'},
    {domId:'Adhesion',gamPath:123},
  ]){
    const files=publisherPathsInput(),config=JSON.parse(new TextDecoder().decode(files['config.json']));
    config.publisherBindings.Adhesion=binding;files['config.json']=text.encode(JSON.stringify(config));
    assert.throws(()=>packageTestModel(files,'site-a','invalid-binding'),/publisher GAM mapping is invalid/i,JSON.stringify(binding));
  }
});
test('a present malformed publisher bindings container fails closed',()=>{
  for(const bindings of [null,[],false,'archived-path']){
    const files=publisherPathsInput(),config=JSON.parse(new TextDecoder().decode(files['config.json']));
    config.publisherBindings=bindings;files['config.json']=text.encode(JSON.stringify(config));
    assert.throws(()=>packageTestModel(files,'site-a','invalid-container'),/Package publisher GAM mapping is invalid\./,JSON.stringify(bindings));
  }
});
test('original Prebid bytes are included only when the archived package requires them',() => {
  const files=input(true),model=packageTestModel(files,'site-a','saved-one');
  assert.equal(model.prebidVersion,'11.34.0');assert.deepEqual(Buffer.from(model.assets.prebid,'base64'),Buffer.from(files['prebid.js']));
  delete files['prebid.js'];assert.throws(()=>packageTestModel(files,'site-a','saved-one'),/dependency/);
  assert.throws(()=>packageTestModel(input(),'another-site','saved-one'),/match this site/);
});
test('only exact registered CMP profiles select wrapper-first test startup',()=>{
 for(const descriptor of [cmpPublisher,cmpManaged,cmpStatic]){
  const files=input(),config=JSON.parse(new TextDecoder().decode(files['config.json']));config.runtime=pinRuntime(descriptor,{allowPreview:true});files['config.json']=text.encode(JSON.stringify(config));
  const model=packageTestModel(files,'site-a','cmp-startup');assert.equal(model.cmpLifecycleStartup,true);assert.equal(model.runtimeVersion,descriptor.version);
  for(const runtime of [{...config.runtime,runtimeSha256:'e'.repeat(64)},{...config.runtime,runtimeId:'other'},{...config.runtime,runtimeVersion:'3.35.4'}]){
   const changed={...files,'config.json':text.encode(JSON.stringify({...config,runtime}))};
   assert.throws(()=>packageTestModel(changed,'site-a','cmp-stale'),error=>error.status===409);
  }
 }
 assert.equal(Object.hasOwn(packageTestModel(input(),'site-a','historical'),'cmpLifecycleStartup'),false,'Historical model and startup stay unchanged');
});
test('manual CMP choice is off before Start and is marked only on the isolated HTML document',() => {
  const html=renderPackageTestPage(packageTestModel(input(true),'site-a','saved-one'));
  assert.equal((html.match(/<main data-manual-gam-test-page>/g)||[]).length,1);
  assert.match(html,/<input type="checkbox" data-manual-consent autocomplete="off">/);
  assert.doesNotMatch(html,/<input[^>]*data-manual-consent[^>]*(?:checked|disabled)/);
  assert(html.indexOf('Skip CMP check for this test')<html.indexOf('data-action="start"'));
  assert.match(html,/<p[^>]*data-manual-consent-warning[^>]*hidden><\/p>/);
  assert.match(html,/This can send real ad requests/);
});
test('consent report is a small allowlist, independent of loaded libraries and registered slots',() => {
  const available={started:true,ads:'ready'};
  assert.deepEqual(readTestPageConsent(undefined,available),{status:'unavailable',phase:null,ready:null,epoch:null});
  const runtime={snapshot:()=>({consent:{ready:false,phase:'cmp-missing',epoch:0,tcString:'private-tc',vendor:{consents:{1:true}}},events:[{identity:'private-id'}]})};
  assert.deepEqual(readTestPageConsent(runtime,available),{status:'available',phase:'cmp-missing',ready:false,epoch:0});
  assert.equal(readTestPageConsent(runtime,{started:false,ads:'ready'}).status,'not-started');
  assert.equal(readTestPageConsent(runtime,{started:true,ads:'loading'}).status,'loading');
  assert.equal(readTestPageConsent(runtime,{started:true,ads:'failed'}).status,'unavailable');
  runtime.snapshot=()=>({consent:{phase:'user-decision',ready:false,epoch:0}});
  assert.equal(readTestPageConsent(runtime,available).ready,false);
  runtime.snapshot=()=>({consent:{phase:'decision-ready',ready:true,epoch:1,accepted:false,gdprApplies:true}});
  assert.deepEqual(readTestPageConsent(runtime,available),{status:'available',phase:'decision-ready',ready:true,epoch:1},'A complete decision must not be relabelled as acceptance.');
});
test('failed Prebid prerequisite is unavailable until a restarted load reaches the saved script',() => {
  const runtime={snapshot:()=>({consent:{phase:'cmp-missing',ready:false,epoch:0}})};
  assert.equal(readTestPageConsent(runtime,{started:true,ads:'not started',prebid:'loading'}).status,'loading');
  assert.deepEqual(readTestPageConsent(runtime,{started:true,ads:'not started',prebid:'failed'}),{status:'unavailable',phase:null,ready:null,epoch:null});
  assert.equal(readTestPageConsent(runtime,{started:false,ads:'not started',prebid:'not started'}).status,'not-started');
  assert.deepEqual(readTestPageConsent(runtime,{started:true,ads:'ready',prebid:'ready'}),{status:'available',phase:'cmp-missing',ready:false,epoch:0});
});
test('missing, malformed and throwing consent diagnostics remain unknown',() => {
  const available={started:true,ads:'ready'};
  for(const runtime of [null,{}, {snapshot:()=>null},{snapshot:()=>({consent:{ready:true,phase:'cmp-missing'}})},
    {snapshot:()=>({consent:{ready:false,phase:'unknown-private-tc-string'}})}, {snapshot:()=>{throw Error('private-tc-string');}}]) {
    assert.deepEqual(readTestPageConsent(runtime,available),{status:'unavailable',phase:null,ready:null,epoch:null});
  }
});
test('CMP API replacement diagnostics remain held and expose no arbitrary consent fields',()=>{
 for(const phase of ['cmp-api-changed','reload-required','cmp-no-response','startup-verifying']){
  const state={ready:false,phase,epoch:2,tcString:'private-tc',vendor:{consents:{1:true}},identity:'private-identity'};
  const runtime={snapshot:()=>({consent:state,consentLifecycle:{api:'private-api'}})};
  assert.deepEqual(readTestPageConsent(runtime,{started:true,ads:'ready'}),{status:'available',ready:false,phase,epoch:2});
  state.ready=true;assert.equal(readTestPageConsent(runtime,{started:true,ads:'ready'}).status,'unavailable','A replacement status cannot claim ready');
  state.ready=false;state.phase=phase+'-unknown';assert.equal(readTestPageConsent(runtime,{started:true,ads:'ready'}).status,'unavailable','Unknown phases stay unavailable');
 }
});
test('lazy labels honor saved ATF/BTF and per-position overrides',() => {
  const files=input(),config=JSON.parse(new TextDecoder().decode(files['config.json']));
  config.lazyRules={__DEFAULT__:{enabled:true,fetchMarginPx:500,renderMarginPx:0},InText_1:{enabled:false}};
  files['config.json']=text.encode(JSON.stringify(config));
  const model=packageTestModel(files,'site-a','saved-one');
  assert.equal(model.units[0].lazy.enabled,true);assert.equal(model.units[1].lazy.enabled,false);
  assert.equal(model.units[1].lazy.fetchMarginPx,500);
});
test('archive text cannot close HTML data/scripts and the page has no admin API client',() => {
  const model=packageTestModel(input(),'site-a','saved-one');model.runtimeVersion='</script><script>alert(1)</script>';model.adUnitPath='/123/</p><script>alert(2)</script>/';
  const html=renderPackageTestPage(model);
  assert.equal((html.match(/<script\b/g)||[]).length,2);assert.equal((html.match(/<\/script>/g)||[]).length,2);
  assert.doesNotMatch(html,/<script>alert/);assert.match(html,/\\u003c\/script>/);
  assert.match(testPageHeaders['content-security-policy'],/^sandbox allow-scripts allow-popups;/);
  assert.doesNotMatch(testPageHeaders['content-security-policy'],/allow-same-origin|allow-top-navigation|allow-popups-to-escape-sandbox/);
  assert.equal(testPageHeaders['cache-control'],'private, no-store');assert.equal(testPageHeaders['referrer-policy'],'no-referrer');
  assert.doesNotMatch(testPageClient.toString(),/fetch\(|\/api\/|__tcfapi\s*=/);
  new Function('return ('+testPageClient.toString()+')');
});
test('Worker bundling and minification preserve the complete browser program',async()=>{
  const model=packageTestModel(input(true),'site-a','saved-one');
  const expected=renderPackageTestPage(model);
  // Match the actual Worker entry: its installer must run before compiler module initialization.
  for(const options of [{keepNames:true,minify:false},{keepNames:false,minify:true}]){
    const bundled=await build({stdin:{contents:"import './worker/runtime-canonical/install.mjs'; export {renderPackageTestPage} from './worker/site-runtime/test-page.mjs';",resolveDir:process.cwd()},
      bundle:true,write:false,format:'esm',platform:'node',target:'es2022',...options});
    const runtime=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
    assert.equal(runtime.renderPackageTestPage(model),expected,'Bundling must not rewrite the embedded browser code or introduce missing helper references.');
  }
});
function req(path,cookie,body) { return new Request(ORIGIN+path,{method:body?'POST':'GET',headers:{...(cookie?{cookie}:{}),...(body?{origin:ORIGIN,'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}); }
async function stored() {
  const f=workspaceStore();fixtures.push(f);
  const login=await worker.fetch(new Request(ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const setup=await worker.fetch(req('/test-api/setup',cookie,{confirm:'prepare-empty-test-database'}),f.env);assert.equal(setup.status,200);
  const generated=await (await worker.fetch(req('/test-api/generate',cookie,{acknowledge:true,takeOverEnabled:false}),f.env)).json();
  const saved=await (await worker.fetch(req('/test-api/save',cookie,{receipt:generated.receipt,acknowledge:true,note:'Test page package'}),f.env)).json();
  assert(saved.draft?.id,JSON.stringify(saved));return {f,cookie,id:saved.draft.id};
}
test('authenticated TEST page reads exact archived bytes without modifying settings, channels or R2',async()=>{
  const {f,cookie,id}=await stored(),path='/test-api/site-test-page/'+id;
  const download=await worker.fetch(req('/test-api/releases/'+id+'/download',cookie),f.env);
  assert.equal(download.status,200,await download.clone().text());
  const original=unzipSync(new Uint8Array(await download.arrayBuffer()));
  // The current editor can diverge or become invalid; this test still opens the archived release.
  f.sqlite.prepare("UPDATE publisher_configs SET config_json='{}'").run();
  const puts=f.log.puts.length,batches=f.log.batches;
  const response=await worker.fetch(req(path+'?google_force_console=1',cookie),f.env);assert.equal(response.status,200,await response.clone().text());
  assert.equal(response.headers.get('content-security-policy'),testPageHeaders['content-security-policy']);
  const html=await response.text(),data=JSON.parse(html.match(/data-test-model>(.*?)<\/script>/s)[1]);
  assert.deepEqual(Buffer.from(data.assets.ads,'base64'),Buffer.from(original['ads.min.js']));
  assert.deepEqual(Buffer.from(data.assets.stickyCss,'base64'),Buffer.from(original['sticky.css']));
  assert.equal(data.units[0].id,JSON.parse(new TextDecoder().decode(original['config.json'])).core.explicitUnits[0].id);
  assert.equal(f.log.puts.length,puts);assert.equal(f.log.batches,batches);assert.equal(f.sqlite.prepare('SELECT status FROM releases').get().status,'draft');
  assert.equal((await worker.fetch(req(path),f.env)).status,401);
  assert.equal((await worker.fetch(req(path+'?source=https://example.invalid',cookie),f.env)).status,400);
  assert.equal((await worker.fetch(req(path+'?googfc=1&googfc=1',cookie),f.env)).status,400);
  assert.equal((await worker.fetch(req(path+'?view=unknown',cookie),f.env)).status,400);
  assert.equal((await worker.fetch(req(path+'?view=react&view=react',cookie),f.env)).status,400);
  assert.equal((await worker.fetch(req(path+'?delivery=gam',cookie),f.env)).status,400);
  assert.equal((await worker.fetch(req(path+'?view=react&delivery=external',cookie),f.env)).status,400);
  assert.equal((await worker.fetch(req(path+'?constructor=1',cookie),f.env)).status,400);
  for (const option of ['skipCmp','manualConsent','testConsent']) assert.equal((await worker.fetch(req(path+'?'+option+'=1',cookie),f.env)).status,400,'CMP test mode is never enabled by URL.');
  assert.equal((await worker.fetch(req(path+'?view=html',cookie),f.env)).status,200);
  assert.equal((await worker.fetch(req(path+'?view=react',cookie),f.env)).status,409,'Historical packages keep HTML; no current React adapter is substituted');
  assert.equal((await worker.fetch(req(path,cookie,{action:'run'}),f.env)).status,405);
  const foreign=new Request(ORIGIN+path,{method:'POST',headers:{cookie,origin:'null','content-type':'application/json'},body:'{}'});
  assert.equal((await worker.fetch(foreign,f.env)).status,403);
  assert.equal((await packageTestPageResponse(req(path),f.env,'foreign-site',id,{testOnly:true})).status,404);
});
test('damaged saved script is rejected instead of executing or falling back to current config',async()=>{
  const {f,cookie,id}=await stored();const key=[...f.objects.keys()].find(k=>k.includes(id)&&k.endsWith('/ads.min.js'));assert(key);
  f.objects.set(key,text.encode('corrupt').buffer);
  const response=await worker.fetch(req('/test-api/site-test-page/'+id,cookie),f.env);assert.notEqual(response.status,200);assert.match(response.headers.get('content-type'),/json/);
});
