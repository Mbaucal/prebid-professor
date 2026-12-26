import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'acorn';
import {createArtifactBuilder3414} from '../../worker/runtime-3414/artifact-candidate.mjs';
import {createArtifactBuilder3414Preview2} from '../../worker/runtime-3414-preview2/artifact-candidate.mjs';
import {patchRuntime3414Preview2} from '../../worker/runtime-3414-preview2/compiler.mjs';
import {descriptor as parent} from '../../.generated/runtime-3414-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {assertHtml3414Preview2PackageMetadata,assertHtml3414Preview2NativeIntegrity} from '../../shared/runtime-3414-preview2/artifact-profile.mjs';
import {sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {checkedPrebid341} from '../support/runtime341-native-fixture.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {assertHtml3414Preview2ProgramContract} from '../../scripts/html3414-preview2-parity-contract.mjs';
import {createContainerRecovery3414Preview2} from '../../worker/runtime-3414-preview2/browser-container.mjs';

const selected={...parent,id:'ad-runtime-3.41.4-preview.2',version:'3.41.4-preview.2'};
const decode=bytes=>new TextDecoder().decode(bytes);
const projections=['gam-only','extended-gam','native'];
function walk(node,visit){if(!node||typeof node!=='object')return;if(node.type)visit(node);for(const child of Object.values(node))if(Array.isArray(child))child.forEach(value=>walk(value,visit));else if(child&&typeof child==='object')walk(child,visit);}
function normalize(node,originals){
  if(Array.isArray(node))return node.map(value=>normalize(value,originals));
  if(!node||typeof node!=='object')return node;
  if(node.type==='FunctionDeclaration'&&originals?.has(node.id?.name))return normalize(originals.get(node.id.name));
  if(node.type==='Literal'&&['3.41.4-preview.2','ad-runtime-3.41.4-preview.2','__AD_AB_SDK_3414_PREVIEW2'].includes(node.value))
    node={...node,value:node.value==='__AD_AB_SDK_3414_PREVIEW2'?'__AD_AB_SDK_3414':node.value.replace('-preview.2','')};
  return Object.fromEntries(Object.entries(node).filter(([key])=>!['start','end','loc','raw'].includes(key)).map(([key,value])=>[key,normalize(value,originals)]));
}

for(const projection of projections)for(const automatic of [true,false])
test(`Preview2 owns only deferred factories and metadata: ${projection}, Automatic=${automatic}`,async()=>{
  const snapshot=bidCacheSite({takeOver:projection==='extended-gam'}),config=JSON.parse(snapshot.config.config_json);
  config.enablePrebid=projection==='native';
  // A publisher's literal keyword must never be caught by runtime version edits.
  config.targeting={...(config.targeting??{}),migrationLiteral:'3.41.4'};
  snapshot.config.config_json=JSON.stringify(config);
  snapshot.units.find(unit=>unit.code==='P1').type='BTF';
  snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:false}})}];
  if(!automatic)snapshot.rules.push({rule_key:'__BTF__',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:350,renderMarginPx:350}})});
  const before=structuredClone(snapshot),proof=projection==='native'?await checkedPrebid341(snapshot):null;
  const args={snapshot,prebid:proof?.prebid??null,buildTimestamp:'20261225_120000'};
  const inherited=await createArtifactBuilder3414(parent)({...args,pin:pinRuntime(parent,{allowPreview:true})});
  const source=decode(inherited.files['ads.js']),original=parse(source,{ecmaVersion:2015}),factories=new Map();
  walk(original,node=>{if(node.type==='FunctionDeclaration'&&['createContainerRecovery','createPublisherIntegration','createPublisher3412'].includes(node.id.name))factories.set(node.id.name,node);});
  assert.equal(factories.size,2);
  const patched=patchRuntime3414Preview2(source,projection),tree=parse(patched,{ecmaVersion:2015});
  if(projection==='gam-only'&&automatic){
    const name=Object.getOwnPropertyDescriptor(createContainerRecovery3414Preview2,'name');
    try{
      Object.defineProperty(createContainerRecovery3414Preview2,'name',{...name,value:'bundledWorkerFactory$1'});
      assert.equal(patchRuntime3414Preview2(source,projection),patched,'Bundler-renamed function properties do not alter canonical serialization');
    }finally{Object.defineProperty(createContainerRecovery3414Preview2,'name',name);}
  }
  assert.deepEqual(normalize(tree,factories),normalize(original),'Other runtime behavior, settings and targeting remain identical');
  assert.throws(()=>patchRuntime3414Preview2(patched,projection),/inherited runtime identity/);
  const candidate=await createArtifactBuilder3414Preview2(selected)({...args,pin:pinRuntime(selected,{allowPreview:true})});
  assert.deepEqual(snapshot,before,'Generating a candidate never saves or changes the publisher snapshot');
  assert.equal(candidate.manifest.mode.projection,projection);
  for(const name of ['ads.js','ads.min.js'])parse(decode(candidate.files[name]),{ecmaVersion:2015});
  const inventory=await Promise.all(Object.entries(candidate.files).map(async([name,bytes])=>({name,byteSize:bytes.byteLength,sha256:await sha256(bytes)})));
  const emitted=JSON.parse(decode(candidate.files['config.json']));
  assert.equal(emitted.runtime.runtimeVersion,selected.version);
  assert.equal(emitted.core.generatorProfileId,selected.id);
  for(const name of ['ads.js','ads.min.js'])assert.equal(assertHtml3414Preview2ProgramContract(decode(candidate.files[name]),{mode:candidate.manifest.mode,config:emitted}).deferredDiscovery.length,2);
  const readable=decode(candidate.files['ads.js']);
  // The container wake follows only a change its own deferred checkpoint measured (V-ALO-1): no admission latch is emitted.
  assert(!readable.includes('pendingWake'),'Admission measures do not latch a container wake');
  assert.equal(readable.split('if (changed || forceWake) {').length,2,'One deferred container checkpoint decides the wake');
  const malformed=readable.replace('if (changed || forceWake) {','if (forceWake) {');
  assert.notEqual(malformed,readable);
  assert.throws(()=>assertHtml3414Preview2ProgramContract(malformed,{mode:candidate.manifest.mode,config:emitted}),/factory differs/);
  assertHtml3414Preview2PackageMetadata({runtime:candidate.manifest.runtime,manifest:candidate.manifest,config:emitted,prebidBuild:candidate.manifest.prebidBuild,sourceKind:'candidate',inventory});
  await assertHtml3414Preview2NativeIntegrity(candidate.manifest,candidate.files['prebid.js']);
  for(const name of ['sticky.css','min-height.css','publisher-integration.csv','div-export.csv','gam-reporting.json'])assert.deepEqual(candidate.files[name],inherited.files[name],name+' remains inherited');
  if(projection!=='native')assert(!Object.hasOwn(candidate.files,'prebid.js'));
  else assert.deepEqual(candidate.files['prebid.js'],inherited.files['prebid.js'],'Use the exact selected SDK');
});
