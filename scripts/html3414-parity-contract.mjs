/** Inspect compiled originals only. This never executes GPT or the packaged SDK. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parse} from 'acorn';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createSdkLease3412} from '../worker/runtime-3412/browser-sdk-lease.mjs';
import {createGamAutomaticLazy3413} from '../worker/runtime-3413/browser-gam-lazy.mjs';
import {finalizeJavaScript} from '../worker/runtime/artifact-minifier.mjs';
import {assertHtml341PackageMetadata,assertHtml341NativeIntegrity} from '../shared/runtime-html/artifact-profile.mjs';

import {createConsentLifecycle3414} from '../worker/runtime-3414/browser-consent-lifecycle.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const ast=value=>JSON.stringify(value,(key,item)=>['start','end','raw'].includes(key)?undefined:item);
const gamFactoryAst=ast(parse((await finalizeJavaScript(createGamAutomaticLazy3413.toString())).adsJs,{ecmaVersion:2015}).body[0]);
const consentFactoryAst=ast(parse((await finalizeJavaScript(createConsentLifecycle3414.toString())).adsJs,{ecmaVersion:2015}).body[0]);
export function assertHtml3414ProgramContract(source,{mode,config}) {
  assert.equal(config.runtime.runtimeId,'ad-runtime-3.41.4');
  assert.equal(config.runtime.runtimeVersion,'3.41.4');
  assert(['gam-only','extended-gam','native'].includes(mode.projection));
  const enabled=mode.effectivePrebid;
  assert.equal(typeof enabled,'boolean');
  assert.equal(enabled,mode.projection==='native');
  const nodes=[];
  function walk(value){
    if(!value||typeof value!=='object')return;
    if(value.type)nodes.push(value);
    for(const child of Object.values(value))if(Array.isArray(child))child.forEach(walk);else if(child&&typeof child==='object')walk(child);
  }
  walk(parse(source,{ecmaVersion:2015}));
  const functions=nodes.filter(node=>node.type==='FunctionDeclaration');
  const consent=functions.filter(node=>/^createConsentLifecycle/.test(node.id.name));
  assert.equal(consent.length,1,'3414 requires one current CMP lifecycle factory.');
  assert.equal(sha(ast(consent[0])),sha(consentFactoryAst),'3414 CMP lifecycle differs from its reviewed source.');
  const consentCalls=nodes.filter(node=>node.type==='CallExpression'&&/^createConsentLifecycle/.test(node.callee.name??''));
  const ordinary=mode.projection==='gam-only';
  assert.deepEqual(consentCalls.map(node=>node.callee.name),ordinary?['createConsentLifecycle3414']:[],'3414 direct CMP binding must match its projection.');
  const readinessCalls=nodes.filter(node=>node.type==='CallExpression'&&node.callee.name==='createReadiness3412');
  assert.equal(readinessCalls.length,ordinary?0:1,'3414 must retain the inherited readiness setup for native and extended GAM.');
  if(!ordinary){
    const options=readinessCalls[0].arguments[1];assert.equal(options?.type,'ObjectExpression');
    const bindings=options.properties.filter(node=>(node.key?.name??node.key?.value)==='lifecycleFactory');
    assert.equal(bindings.length,1,'3414 needs one CMP factory option.');
    assert.equal(bindings[0].value?.type,'Identifier');assert.equal(bindings[0].value.name,'createConsentLifecycle3414','3414 readiness must receive its own CMP factory.');
  }
  assert.equal(nodes.filter(node=>node.type==='Identifier'&&node.name==='createConsentLifecycle3414').length,2,'3414 CMP factory must have exactly one activation binding.');
  const metadata=nodes.filter(node=>node.type==='CallExpression'&&node.callee.name==='initializeAdRuntimeMetadata');
  assert.equal(metadata.length,1,'3414 requires one selected runtime identity.');
  assert.equal(metadata[0].arguments[1]?.elements?.[3]?.value,'ad-runtime-3.41.4');
  const leases=functions.filter(node=>/^createSdkLease/.test(node.id.name));
  assert.deepEqual(leases.map(node=>node.id.name),enabled?['createSdkLease3412']:[],'3414 retains the canonical inherited SDK lease only when enabled.');
  if(enabled)assert.equal(source.slice(leases[0].start,leases[0].end),createSdkLease3412.toString(),'3414 must preserve the exact shared SDK lease factory.');
  const contexts=nodes.filter(node=>node.type==='CallExpression'&&node.callee.object?.name==='Object'&&node.callee.property?.name==='getOwnPropertyDescriptor'&&node.arguments[0]?.name==='window'&&/^__AD_AB_SDK_/.test(node.arguments[1]?.value??''));
  assert.deepEqual(contexts.map(node=>node.arguments[1].value),enabled?['__AD_AB_SDK_3414']:[],'3414 requires its own checked A/B context.');
  const contextIds=nodes.filter(node=>node.type==='BinaryExpression'&&node.operator==='!=='&&node.left.object?.name==='context'&&node.left.property?.name==='runtimeId');
  assert.deepEqual(contextIds.map(node=>node.right.value),enabled?['ad-runtime-3.41.4']:[]);
  const registries=nodes.filter(node=>node.type==='Literal'&&/^__AD_SDK_LEASE_/.test(node.value??''));
  assert.deepEqual(registries.map(node=>node.value),enabled?['__AD_SDK_LEASE_3412']:[]);
  const inactive=mode.inactiveFormats.length>0&&config.core.explicitUnits.length===0;
  const childPrefixes=nodes.filter(node=>node.type==='Literal'&&/^ad-slot-341/.test(node.value??''));
  const nativeChildPrefix=mode.projection!=='gam-only'&&!inactive?'ad-slot-3412-':null;
  assert.deepEqual(childPrefixes.map(node=>node.value),nativeChildPrefix?[nativeChildPrefix]:[],'3414 retains inherited native child ownership.');
  const automatic=functions.filter(node=>node.id.name==='createGamAutomaticLazy3413');
  const automaticExpected=mode.projection==='gam-only'&&!inactive&&functions.some(node=>node.id.name==='wireLazyBtf');
  assert.equal(automatic.length,automaticExpected?1:0,'3414 Automatic GAM ownership must match the active projection.');
  if(automaticExpected)assert.equal(ast(automatic[0]),gamFactoryAst,'3414 Automatic GAM factory differs.');
  return {schemaVersion:1,runtimeId:'ad-runtime-3.41.4',projection:mode.projection,inactive,consentLifecycleFactory:{name:'createConsentLifecycle3414',astSha256:sha(consentFactoryAst)},
    sdkLease:enabled?{factory:'createSdkLease3412',factorySha256:sha(createSdkLease3412.toString()),registry:'__AD_SDK_LEASE_3412',abContext:'__AD_AB_SDK_3414'}:null,
    nativeChildPrefix,automaticGamFactory:automaticExpected?{name:'createGamAutomaticLazy3413',astSha256:sha(gamFactoryAst)}:null};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  assert.equal(process.argv.length,3,'Inspect one original compiled package folder.');
  const folder=resolve(process.argv[2]),read=name=>readFile(resolve(folder,name),'utf8');
  const config=JSON.parse(await read('config.json')),manifest=JSON.parse(await read('manifest.json'));
  const inventory=[];
  for(const name of [...Object.keys(manifest.files),'manifest.json']){
    assert(!name.includes('/')&&!name.includes('\\')&&name!=='.'&&name!=='..','Invalid original package member.');
    const bytes=await readFile(resolve(folder,name));inventory.push({name,byteSize:bytes.length,sha256:sha(bytes)});
  }
  assertHtml341PackageMetadata({runtime:manifest.runtime,manifest,config,prebidBuild:manifest.prebidBuild,
    sourceKind:manifest.kind==='builtin-runtime-release'?'release':'candidate',inventory});
  if(manifest.mode.effectivePrebid)await assertHtml341NativeIntegrity(manifest,await readFile(resolve(folder,'prebid.js')));
  const contracts={};
  for(const name of ['ads.js','ads.min.js'])contracts[name]=assertHtml3414ProgramContract(await read(name),{mode:manifest.mode,config});
  process.stdout.write(JSON.stringify(contracts));
}
