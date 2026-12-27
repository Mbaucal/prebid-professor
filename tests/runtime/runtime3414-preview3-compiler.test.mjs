import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'acorn';
import {createArtifactBuilder3414Preview2} from '../../worker/runtime-3414-preview2/artifact-candidate.mjs';
import {createArtifactBuilder3414Preview3} from '../../worker/runtime-3414-preview3/artifact-candidate.mjs';
import {patchRuntime3414Preview3} from '../../worker/runtime-3414-preview3/compiler.mjs';
import {assertStickyRefresh3414Preview3,patchStickyRefresh3414Preview3} from '../../worker/runtime-3414-preview3/sticky-refresh.mjs';
import {descriptor as preview2} from '../../.generated/runtime-3414-preview2-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {assertHtml3414Preview3PackageMetadata,assertHtml3414Preview3NativeIntegrity} from '../../shared/runtime-3414-preview3/artifact-profile.mjs';
import {sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {checkedPrebid341} from '../support/runtime341-native-fixture.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {assertHtml3414Preview3ProgramContract} from '../../scripts/html3414-preview3-parity-contract.mjs';

const selected={...preview2,id:'ad-runtime-3.41.4-preview.3',version:'3.41.4-preview.3'};
const decode=bytes=>new TextDecoder().decode(bytes);
const projections=['gam-only','extended-gam','native'];
const RENAMED={'ad-runtime-3.41.4-preview.3':'ad-runtime-3.41.4-preview.2','3.41.4-preview.3':'3.41.4-preview.2','__AD_AB_SDK_3414_PREVIEW3':'__AD_AB_SDK_3414_PREVIEW2'};
function normalize(node){
  if(Array.isArray(node))return node.map(normalize);
  if(!node||typeof node!=='object')return node;
  if(node.type==='Literal'&&Object.hasOwn(RENAMED,node.value))node={...node,value:RENAMED[node.value]};
  return Object.fromEntries(Object.entries(node).filter(([key])=>!['start','end','loc','raw','shorthand'].includes(key)).map(([key,value])=>[key,normalize(value)]));
}

for(const projection of projections)for(const automatic of [true,false])
test(`Preview3 changes only its identity and the Sticky refresh re-check: ${projection}, Automatic=${automatic}`,async()=>{
  const snapshot=bidCacheSite({takeOver:projection==='extended-gam'}),config=JSON.parse(snapshot.config.config_json);
  config.enablePrebid=projection==='native';
  snapshot.config.config_json=JSON.stringify(config);
  snapshot.units.find(unit=>unit.code==='P1').type='BTF';
  snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:true,minSeconds:30}})}];
  if(!automatic)snapshot.rules.push({rule_key:'__BTF__',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:350,renderMarginPx:350}})});
  const before=structuredClone(snapshot),proof=projection==='native'?await checkedPrebid341(snapshot):null;
  const args={snapshot,prebid:proof?.prebid??null,buildTimestamp:'20261227_120000'};
  const inherited=await createArtifactBuilder3414Preview2(preview2)({...args,pin:pinRuntime(preview2,{allowPreview:true})});
  const candidate=await createArtifactBuilder3414Preview3(selected)({...args,pin:pinRuntime(selected,{allowPreview:true})});
  assert.deepEqual(snapshot,before,'Generating a candidate never saves or changes the publisher snapshot');
  assert.equal(candidate.manifest.mode.projection,projection);
  const emitted=JSON.parse(decode(candidate.files['config.json']));
  assert.equal(emitted.runtime.runtimeVersion,selected.version);assert.equal(emitted.core.generatorProfileId,selected.id);
  for(const name of ['ads.js','ads.min.js']){
    const source=decode(candidate.files[name]),previous=decode(inherited.files[name]);
    assert.equal(source.split('3.41.4-preview.2').length-1,previous.split('3.41.4-preview.2').length-1-1-(projection==='native'?1:0),
      name+': only the runtime identity and SDK context check change; reviewed Preview2 factories keep their text');
    // Restoring the reviewed inherited Sticky functions and the Preview2 identity
    // yields the exact Preview2 program.
    const restored=parse(assertStickyRefresh3414Preview3(source),{ecmaVersion:2015});
    assert.deepEqual(normalize(restored),normalize(parse(previous,{ecmaVersion:2015})),name+': every other runtime behavior, setting and targeting is identical');
    const contract=assertHtml3414Preview3ProgramContract(source,{mode:candidate.manifest.mode,config:emitted});
    assert.equal(contract.runtimeId,selected.id);assert.equal(contract.deferredDiscovery.length,2);
    assert.equal(contract.sdkLease?.abContext,projection==='native'?'__AD_AB_SDK_3414_PREVIEW3':undefined);
    assert.equal(source.match(/(?<!function )\bmeasure\(r\)/g).length,3,name+': three geometry samples use the bounded re-check');
  }
  assert.throws(()=>patchRuntime3414Preview3(decode(candidate.files['ads.js']),projection),/inherited runtime identity/);
  assert.throws(()=>patchStickyRefresh3414Preview3(decode(candidate.files['ads.js'])),/already names measure|inherited refresh/);
  const readable=decode(candidate.files['ads.js']);
  for(const [from,to,pattern] of [
    ['if (was && !r.inView) retry(r, Math.max(250, r.rule.checkEveryMs));','if (was && !r.inView) retry(r, 250);',/measure differs/],
    ['if (current(r) && !r.awaitingRender) measure(r);','if (current(r) && !r.awaitingRender) sample(r, geometry(r));',/observe differs/],
  ]){
    const malformed=readable.replace(from,to);
    assert.notEqual(malformed,readable,from);
    assert.throws(()=>assertHtml3414Preview3ProgramContract(malformed,{mode:candidate.manifest.mode,config:emitted}),pattern);
  }
  const inventory=await Promise.all(Object.entries(candidate.files).map(async([name,bytes])=>({name,byteSize:bytes.byteLength,sha256:await sha256(bytes)})));
  assertHtml3414Preview3PackageMetadata({runtime:candidate.manifest.runtime,manifest:candidate.manifest,config:emitted,prebidBuild:candidate.manifest.prebidBuild,sourceKind:'candidate',inventory});
  await assertHtml3414Preview3NativeIntegrity(candidate.manifest,candidate.files['prebid.js']);
  for(const name of ['sticky.css','min-height.css','publisher-integration.csv','div-export.csv','gam-reporting.json'])assert.deepEqual(candidate.files[name],inherited.files[name],name+' remains inherited');
  if(projection!=='native')assert(!Object.hasOwn(candidate.files,'prebid.js'));
  else assert.deepEqual(candidate.files['prebid.js'],inherited.files['prebid.js'],'Use the exact selected SDK');
  assert.deepEqual(candidate.manifest.patches.slice(0,-1),inherited.manifest.patches);
  assert.match(candidate.manifest.patches.at(-1),/^3\.41\.4-preview\.3: Sticky refresh continues after the Sticky fade-in/);
  assert.equal(decode(candidate.files['implementation.html']),decode(inherited.files['implementation.html']).replace('HTML 3.41.4-preview.2</title>','HTML 3.41.4-preview.3</title>'));
});

test('readable output with comments retained carries the same reviewed Sticky refresh change',async()=>{
  const snapshot=bidCacheSite(),config=JSON.parse(snapshot.config.config_json);
  config.enablePrebid=false;config.runtimeControls.output={cleanComments:false};snapshot.config.config_json=JSON.stringify(config);
  const args={snapshot,prebid:null,buildTimestamp:'20261227_120000'};
  const inherited=await createArtifactBuilder3414Preview2(preview2)({...args,pin:pinRuntime(preview2,{allowPreview:true})});
  const candidate=await createArtifactBuilder3414Preview3(selected)({...args,pin:pinRuntime(selected,{allowPreview:true})});
  for(const name of ['ads.js','ads.min.js']){
    const source=decode(candidate.files[name]);
    assert.equal(source.match(/(?<!function )\bmeasure\(r\)/g).length,3,name);
    const restored=parse(assertStickyRefresh3414Preview3(source),{ecmaVersion:2015});
    assert.deepEqual(normalize(restored),normalize(parse(decode(inherited.files[name]),{ecmaVersion:2015})),name+': the same Preview2 program apart from identity and the re-check');
  }
  // The inherited Preview2 contract compares its factories with shorthand
  // properties, which only the cleaned output keeps; ads.min.js is cleaned.
  assertHtml3414Preview3ProgramContract(decode(candidate.files['ads.min.js']),{mode:candidate.manifest.mode,config:JSON.parse(decode(candidate.files['config.json']))});
  assert.throws(()=>createArtifactBuilder3414Preview3(preview2),/Register universal HTML 3\.41\.4-preview\.3/);
});
