import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {runtime332AbDraft} from '../support/runtime332-ab-fixtures.mjs';
import {runtime331AbDraft,rewriteRuntime331AbDraft} from '../support/runtime331-ab-fixtures.mjs';
import {syntheticDraft} from '../support/ab-synthetic-drafts.mjs';
import {pageCountingConfig} from '../support/ab-page-count-page.mjs';
import {checkAbCompatibility,composeAbBundle} from '../../worker/experiments/ab-bundle.mjs';
import {AB_LOADER_TEMPLATE} from '../../worker/experiments/ab-loader-1.5.0.mjs';
import registry from '../../worker/experiments/ab-loader-registry.json' with {type:'json'};

const decode=new TextDecoder(),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const model='https://publisher.example.invalid/floors/model-v1.json';
const base={site:'neutral-site',name:'Floor model comparison',testId:'floors_1',trafficBPercent:50,reportingKey:'VersionId'};
const pair=async()=>({...base,a:await runtime332AbDraft(),b:await runtime332AbDraft({label:'B',enabled:true,endpoint:model})});
async function refused(input,code){
  const result=await checkAbCompatibility(input);
  assert.equal(result.compatible,false,JSON.stringify(result));assert.equal(result.refusal.code,code);
  await assert.rejects(composeAbBundle(input),error=>error.status===422&&error.code===code);
}

test('3.32 floor OFF/ON composes exact saved bytes with unchanged uncounted loader and visible model differences',async()=>{
  const input=await pair(),before=structuredClone(input),checked=await checkAbCompatibility(input),bundle=await composeAbBundle(input),files=unzipSync(bundle.zip);
  assert.equal(checked.compatible,true,JSON.stringify(checked));
  assert.deepEqual(checked.configDiff,[{field:'dynamicFloors.enabled',a:false,b:true},{field:'dynamicFloors.endpoint',a:null,b:model}]);
  assert.deepEqual(bundle.record.configDiff,checked.configDiff);
  assert.deepEqual(bundle.record.loader,{version:'1.5.0',sha256:registry['1.5.0'].sha256});
  assert.equal(hash(AB_LOADER_TEMPLATE),registry['1.5.0'].sha256);
  assert.equal(bundle.record.schema,'ad-ab-test-1');assert.equal(bundle.record.pageCounting,undefined);
  assert.deepEqual(files['prebid.js'],input.a.files['prebid.js']);
  for(const side of ['A','B']){
    const arm=bundle.record.arms[side],saved=input[side.toLowerCase()].files['ads.min.js'];
    assert.equal(arm.runtimeVersion,'3.32.0');assert.deepEqual(files[arm.path],saved);assert.equal(arm.sha256,hash(saved));
  }
  assert.doesNotMatch(decode.decode(files['ads.js']),/sendBeacon|pageCounting|\/collect|fetch\(/);
  assert.deepEqual(input,before);assert.equal((await composeAbBundle(input)).zipSha256,bundle.zipSha256);
});

test('3.31 and 3.32 retain neutral compatibility and independently report viewability and floor settings',async()=>{
  const input={...await pair(),a:await runtime331AbDraft(),b:await runtime332AbDraft({label:'B',enabled:true,endpoint:model,feedback:true,firePixels:true})};
  const result=await checkAbCompatibility(input);assert.equal(result.compatible,true,JSON.stringify(result));
  assert(result.warnings.some(row=>row.code==='runtime-differs'&&row.a==='3.31.0'&&row.b==='3.32.0'));
  assert.deepEqual(result.configDiff,[
    {field:'runtimeVersion',a:'3.31.0',b:'3.32.0'},{field:'capabilities',a:[],b:['dynamic-price-floors']},
    {field:'bidViewability.enabled',a:false,b:true},{field:'bidViewability.firePixels',a:false,b:true},
    {field:'dynamicFloors.enabled',a:false,b:true},{field:'dynamicFloors.endpoint',a:null,b:model}
  ]);
  assert.equal((await composeAbBundle(input)).record.loader.version,'1.5.0');
});

test('new dynamic profile requires exact version and both inherited/new capabilities',async()=>{
  const input=await pair();
  for(const change of [
    c=>{c.runtime.runtimeId='ad-runtime-3.32.1';},c=>{c.runtime.runtimeVersion='3.32.1';},
    c=>{c.runtime.capabilities=['neutral-publisher-output','bid-viewability'];},
    c=>{c.runtime.capabilities=['neutral-publisher-output','dynamic-price-floors'];},
    c=>{c.runtime.capabilities=['bid-viewability','dynamic-price-floors'];}
  ])await refused({...input,b:await rewriteRuntime331AbDraft(input.b,change)},'public-script-formats-differ');
});

test('dormant model URLs and unsupported arm settings do not imply a model fetch',async()=>{
  const a=await runtime332AbDraft({endpoint:model}),b=await runtime332AbDraft({label:'B',endpoint:model+'?new=1'});
  assert.deepEqual((await checkAbCompatibility({...base,a,b})).configDiff,[]);
  const enabledA=await runtime332AbDraft({enabled:true,endpoint:model}),enabledB=await runtime332AbDraft({label:'B',enabled:true,endpoint:model+'?new=1'});
  assert.deepEqual((await checkAbCompatibility({...base,a:enabledA,b:enabledB})).configDiff,[{field:'dynamicFloors.endpoint',a:model,b:model+'?new=1'}]);
  const old=await runtime331AbDraft({config:{dynamicFloors:{enabled:true,endpoint:model}}});
  const result=await checkAbCompatibility({...base,a:old,b});
  assert.equal(result.configDiff.some(row=>row.field.startsWith('dynamicFloors')||row.field==='otherSettings'),false);
});

test('legacy mixing, page collection and old loaders remain refused for dynamic arms',async()=>{
  const input=await pair();
  for(const [change,code]of[
    [{a:await syntheticDraft({siteId:base.site})},'public-script-formats-differ'],
    [{pageCounting:pageCountingConfig()},'neutral-counting-unavailable'],
    [{loaderVersion:'1.4.1'},'neutral-loader-required'],[{reportingKey:'TestId'},'neutral-version-id-required']
  ])await refused({...input,...change},code);
});

test('floor comparison never conceals bidder IDs, SChain, consent, layout or native byte changes',async()=>{
  const input=await pair();
  const changed=await rewriteRuntime331AbDraft(input.b,c=>{c.core.bidders[0].params.unit='different-unit';c.options.schain.config.nodes[0].sid='different-seller';});
  const result=await checkAbCompatibility({...input,b:changed});assert.equal(result.compatible,true,JSON.stringify(result));
  assert.equal(result.configDiff.find(row=>row.field==='bidderParams').b.openx.params[0].unit,'different-unit');
  assert.equal(result.configDiff.find(row=>row.field==='otherSettings').b['options.schain'].config.nodes[0].sid,'different-seller');
  await refused({...input,b:await rewriteRuntime331AbDraft(input.b,c=>{c.core.maxCmpTimeout=9000;})},'consent-differs');
  await refused({...input,b:await rewriteRuntime331AbDraft(input.b,()=>{},{'min-height.css':new TextEncoder().encode('#P1{min-height:600px}')})},'css-differs');
  await refused({...input,b:{...input.b,files:{...input.b.files,'prebid.js':new TextEncoder().encode('/* changed */')}}},'package-unverified');
});
