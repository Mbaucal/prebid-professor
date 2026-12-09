import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {runtime331AbDraft,rewriteRuntime331AbDraft} from '../support/runtime331-ab-fixtures.mjs';
import {neutralDraft} from '../support/neutral-ab-fixtures.mjs';
import {syntheticDraft} from '../support/ab-synthetic-drafts.mjs';
import {pageCountingConfig} from '../support/ab-page-count-page.mjs';
import {createNeutralLoaderPage} from '../support/neutral-loader-page.mjs';
import {checkAbCompatibility,composeAbBundle,isAbTestSchema,abGamIdentity} from '../../worker/experiments/ab-bundle.mjs';
import {AB_LOADER_TEMPLATE} from '../../worker/experiments/ab-loader-1.5.0.mjs';
import registry from '../../worker/experiments/ab-loader-registry.json' with {type:'json'};

const encode=new TextEncoder(),decode=new TextDecoder(),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const base={site:'neutral-site',name:'Cache comparison',testId:'neutral_1',trafficBPercent:50,reportingKey:'VersionId'};
const pair=async()=>({...base,a:await runtime331AbDraft(),b:await runtime331AbDraft({label:'B',enabled:true,firePixels:true})});
async function refused(input,code){
  const result=await checkAbCompatibility(input);
  assert.equal(result.compatible,false,JSON.stringify(result));
  assert.equal(result.refusal.code,code);
  await assert.rejects(composeAbBundle(input),error=>error.status===422&&error.code===code);
  return result;
}

test('3.31 OFF/ON keeps saved arms and the same checked Prebid bytes under unchanged uncounted loader 1.5',async()=>{
  const input=await pair(),check=await checkAbCompatibility(input),bundle=await composeAbBundle(input),files=unzipSync(bundle.zip);
  assert.equal(check.compatible,true,JSON.stringify(check));
  assert.deepEqual(check.configDiff,[{field:'bidViewability.enabled',a:false,b:true},{field:'bidViewability.firePixels',a:false,b:true}]);
  assert.deepEqual(bundle.record.loader,{version:'1.5.0',sha256:registry['1.5.0'].sha256});
  assert.equal(hash(AB_LOADER_TEMPLATE),registry['1.5.0'].sha256);
  assert.equal(bundle.record.schema,'ad-ab-test-1');
  assert.equal(isAbTestSchema(bundle.record),true);
  assert.deepEqual(abGamIdentity(bundle.record),{key:'VersionId',value:base.testId,label:'Version ID'});
  assert.deepEqual(files['prebid.js'],input.a.files['prebid.js']);
  assert.deepEqual(input.a.files['prebid.js'],input.b.files['prebid.js']);
  for(const side of ['A','B']){
    const arm=bundle.record.arms[side],saved=input[side.toLowerCase()].files['ads.min.js'];
    assert.equal(arm.runtimeVersion,'3.31.0');assert.deepEqual(files[arm.path],saved);
    assert.equal(arm.sha256,hash(saved));
    assert.equal(arm.integrity,'sha384-'+createHash('sha384').update(saved).digest('base64'));
  }
  assert.equal(bundle.record.pageCounting,undefined);
  assert.doesNotMatch(decode.decode(files['ads.js']),/sendBeacon|pageCounting|\/collect|fetch\(/);
  assert.equal((await composeAbBundle(input)).zipSha256,bundle.zipSha256);
});

test('3.30 and 3.31 can share neutral loader only when their complete byte/layout/consent checks still pass',async()=>{
  const input={...await pair(),a:await runtime331AbDraft({version:'3.30.0'})};
  const result=await checkAbCompatibility(input);assert.equal(result.compatible,true,JSON.stringify(result));
  assert(result.warnings.some(row=>row.code==='runtime-differs'&&row.a==='3.30.0'&&row.b==='3.31.0'));
  assert(result.warnings.some(row=>row.code==='capabilities-differ'&&row.b.includes('bid-viewability')));
  assert.equal((await composeAbBundle(input)).record.loader.version,'1.5.0');
  const b=await rewriteRuntime331AbDraft(input.b,()=>{},{'min-height.css':encode.encode('#P1{min-height:600px}')});
  await refused({...input,b},'css-differs');
});

test('new neutral arms still refuse legacy mixing, page collection, wrong reporting and wrong loader',async()=>{
  const input=await pair(),legacy=await syntheticDraft({siteId:base.site});
  for(const [change,code] of [
    [{a:legacy},'public-script-formats-differ'],[{b:legacy},'public-script-formats-differ'],
    [{pageCounting:pageCountingConfig()},'neutral-counting-unavailable'],
    [{loaderVersion:'1.4.1'},'neutral-loader-required'],[{loaderVersion:'1.2.0'},'neutral-loader-required'],
    [{reportingKey:'TestId'},'neutral-version-id-required']
  ])await refused({...input,...change},code);
});

test('exact neutral runtime ID, version and capabilities are required; a profile label alone cannot opt in',async()=>{
  const input=await pair();
  for(const change of [
    config=>{config.runtime.runtimeId='ad-runtime-3.31.1';},
    config=>{config.runtime.runtimeVersion='3.31.1';},
    config=>{config.runtime.capabilities=['neutral-publisher-output'];},
    config=>{config.runtime.capabilities=['bid-viewability'];}
  ]){
    const b=await rewriteRuntime331AbDraft(input.b,change);
    await refused({...input,b},'public-script-formats-differ');
  }
});

test('native pin, Prebid bytes, GAM path and CMP identity checks are not bypassed for 3.31',async()=>{
  const input=await pair();
  const nativeMismatch={files:{...input.b.files,'prebid.js':encode.encode('/* changed unchecked native build */')},release:{...input.b.release}};
  await refused({...input,b:nativeMismatch},'package-unverified');
  const config=JSON.parse(decode.decode(input.b.files['config.json']));
  config.prebidBuild.sha256='0'.repeat(64);
  const changedPin={files:{...input.b.files,'config.json':encode.encode(JSON.stringify(config))},release:{...input.b.release}};
  await refused({...input,b:changedPin},'package-unverified');
  const bytes=encode.encode(decode.decode(input.b.files['prebid.js'])+'\n/* different checked build */');
  const otherPrebid=await rewriteRuntime331AbDraft(input.b,c=>{
    c.prebidBuild={...c.prebidBuild,id:'synthetic-other-build',sha256:hash(bytes),byteSize:bytes.length};
  },{'prebid.js':bytes});
  await refused({...input,b:otherPrebid},'prebid-differs');
  await refused({...input,b:await rewriteRuntime331AbDraft(input.b,c=>{c.core.gamPath='/999/other/';})},'gam-path-differs');
  await refused({...input,b:await rewriteRuntime331AbDraft(input.b,c=>{c.core.userSync.userIds[0].params.partner=999;})},'consent-differs');
  await refused({...input,b:await rewriteRuntime331AbDraft(input.b,c=>{c.core.maxCmpTimeout=9000;})},'consent-differs');
});

test('SChain and bidder account/ID changes remain visible instead of claiming a viewability-only comparison',async()=>{
  const input=await pair();
  input.b=await rewriteRuntime331AbDraft(input.b,c=>{
    c.core.bidders[0].params.unit='different-unit';
    c.core.bidderSlotParams={openx:{P1:{unit:'different-slot'}}};
    c.options.schain.config.nodes[0].sid='different-seller';
    c.options.bidderAccounts={openx:{accountId:'different-account'}};
  });
  const result=await checkAbCompatibility(input);assert.equal(result.compatible,true,JSON.stringify(result));
  const params=result.configDiff.find(row=>row.field==='bidderParams'),other=result.configDiff.find(row=>row.field==='otherSettings');
  assert.equal(params.b.openx.params[0].unit,'different-unit');
  assert.equal(params.b.openx.slot.P1.unit,'different-slot');
  assert.equal(other.b['options.schain'].config.nodes[0].sid,'different-seller');
  assert.equal(other.b['options.bidderAccounts'].openx.accountId,'different-account');
  assert.equal(Object.keys(other.b).some(key=>key.startsWith('bidViewability')),false);
});

test('feedback and pixel differences report their effective enabled state, including older unsupported arms',async()=>{
  const a=await runtime331AbDraft(),b=await runtime331AbDraft({label:'B',enabled:true,firePixels:false});
  const result=await checkAbCompatibility({...base,a,b});
  assert.deepEqual(result.configDiff,[{field:'bidViewability.enabled',a:false,b:true}]);
  const dormant=await runtime331AbDraft({label:'B',enabled:false,firePixels:true});
  assert.deepEqual((await checkAbCompatibility({...base,a,b:dormant})).configDiff,[]);
  const old=await runtime331AbDraft({label:'A',version:'3.30.0',config:{bidViewability:{enabled:true,firePixels:true}}});
  const mixed=await checkAbCompatibility({...base,a:old,b});
  assert(mixed.configDiff.some(row=>row.field==='bidViewability.enabled'&&row.a===false&&row.b===true));
  assert.equal(mixed.configDiff.some(row=>row.field==='bidViewability.firePixels'),false);
});

test('frozen neutral loader arbitrates 3.31 clean, duplicate, slow and failed starts without a new loader',async()=>{
  const bundle=await composeAbBundle(await pair()),loader=decode.decode(bundle.files['ads.js']);
  const body=bundle.files[bundle.record.arms.B.path];
  const runtime=decode.decode(body).trimEnd().replace(/\}\)\(\);?$/,';return true;})();');
  assert.notEqual(runtime,decode.decode(body),'synthetic probe returns whether it entered its guarded body');
  const clean=createNeutralLoaderPage(loader,runtime).run().drain();
  assert.equal(clean.scripts.length,1);assert.equal(clean.runtime(clean.scripts[0]),true);
  clean.document.currentScript=null;clean.scripts[0].onload();clean.run().drain();
  assert.equal(clean.scripts.length,1);assert.equal(clean.sandbox.ADOPS_GENERATOR_PROFILE,'ad-runtime-3.31.0');
  assert.notEqual(clean.snap().status,'existing-runtime-conflict');assert.deepEqual(clean.touched,[]);
  for(const mode of ['error','timeout']){
    const page=createNeutralLoaderPage(loader,runtime).run().drain(),late=page.scripts[0];
    if(mode==='error'){page.document.currentScript=null;late.onerror();}
    else [...page.timers.values()].find(timer=>timer.ms===8000).fn();
    assert.equal(page.scripts.length,2,mode);
    assert.equal(page.runtime(page.scripts[1]),true,mode);
    assert.equal(page.runtime(late),false,mode);
    assert.notEqual(page.snap().status,'existing-runtime-conflict',mode);
    assert.deepEqual(page.touched,[],mode);
  }
});

test('old 3.30 and legacy archives retain their pre-change exact IDs, loader pins and ZIP bytes',async()=>{
  const neutral=await composeAbBundle({...base,a:await neutralDraft(),b:await neutralDraft({label:'B'})});
  assert.equal(neutral.id,'abx-a0edb68d2686de9905adc731345d986d92c1330dc00a26254efcd304ed334b89');
  assert.equal(neutral.zipSha256,'d6aed03b5c8b06b285af2cb7daea4f6ec3d418b051cc8c948f83268724c0238c');
  const legacy=await composeAbBundle({...base,a:await syntheticDraft({siteId:base.site}),b:await syntheticDraft({siteId:base.site,note:'B',script:'window.arm="B";'})});
  assert.equal(legacy.id,'abx-9e20438f23c44d5be1ee96473521343261c415613d005f74fe2a64d6dc7b2fe7');
  assert.equal(legacy.zipSha256,'682ba8beb3f2ead67d8674872e8f81bf3468b17f5957ab42147b0e0c8eb6a85d');
  assert.equal(legacy.record.schema,'tessera-ab-test-1');assert.equal(legacy.record.loader.version,'1.2.0');
});
