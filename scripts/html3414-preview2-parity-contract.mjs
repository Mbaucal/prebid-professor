/** Read-only compiled-original inspection. No GPT or SDK execution. */
import assert from 'node:assert/strict';
import {parse} from 'acorn';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertHtml3414ProgramContract} from './html3414-parity-contract.mjs';
import {finalizeJavaScript} from '../worker/runtime/artifact-minifier.mjs';
import {createContainerRecovery3414Preview2} from '../worker/runtime-3414-preview2/browser-container.mjs';
import {createPublisherIntegration3414Preview2} from '../worker/runtime-3414-preview2/browser-publisher-legacy.mjs';
import {createPublisher3414Preview2} from '../worker/runtime-3414-preview2/browser-publisher.mjs';
import {createGamAutomaticLazy3414Preview2} from '../worker/runtime-3414-preview2/browser-gam-lazy.mjs';
import {createGamAutomaticLazy3413} from '../worker/runtime-3413/browser-gam-lazy.mjs';
import {assertHtml341PackageMetadata,assertHtml341NativeIntegrity} from '../shared/runtime-html/artifact-profile.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const ast=value=>JSON.stringify(value,(key,item)=>['start','end','raw'].includes(key)?undefined:item);
const definitions=[['createContainerRecovery',createContainerRecovery3414Preview2],['createPublisherIntegration',createPublisherIntegration3414Preview2],['createPublisher3412',createPublisher3414Preview2]];
async function reviewed(binding,factory){
  const source=factory.toString(),name=parse(source,{ecmaVersion:2015}).body[0].id;
  const canonical=source.slice(0,name.start)+binding+source.slice(name.end);
  return ast(parse((await finalizeJavaScript(canonical)).adsJs,{ecmaVersion:2015}).body[0]);
}
const expected=new Map();
for(const [binding,factory]of definitions)expected.set(binding,await reviewed(binding,factory));
// MBA-521: where a package has the optional Automatic BTF owner, Preview2
// binds its own reviewed factory under the inherited name.
const AUTOMATIC='createGamAutomaticLazy3413',automaticAst=await reviewed(AUTOMATIC,createGamAutomaticLazy3414Preview2);
const inheritedAutomatic=(await finalizeJavaScript(createGamAutomaticLazy3413.toString())).adsJs,inheritedDeclaration=parse(inheritedAutomatic,{ecmaVersion:2015}).body[0];
const inheritedAutomaticText=inheritedAutomatic.slice(inheritedDeclaration.start,inheritedDeclaration.end);
export function assertHtml3414Preview2ProgramContract(source,{mode,config}) {
  assert.equal(config.runtime.runtimeId,'ad-runtime-3.41.4-preview.2');
  assert.equal(config.runtime.runtimeVersion,'3.41.4-preview.2');
  const tree=parse(source,{ecmaVersion:2015}),nodes=[];
  function walk(node){if(!node||typeof node!=='object')return;if(node.type)nodes.push(node);for(const child of Object.values(node))if(Array.isArray(child))child.forEach(walk);else if(child&&typeof child==='object')walk(child);}
  walk(tree);
  const required=['createContainerRecovery',mode.projection==='gam-only'?'createPublisherIntegration':'createPublisher3412'];
  const factories=nodes.filter(node=>node.type==='FunctionDeclaration'&&expected.has(node.id.name));
  assert.deepEqual(factories.map(node=>node.id.name).sort(),required.slice().sort(),'Preview2 requires exactly its deferred recovery and publisher factories.');
  for(const factory of factories)assert.equal(ast(factory),expected.get(factory.id.name),'Preview2 factory differs from its reviewed canonical source: '+factory.id.name);
  const automatic=nodes.filter(node=>node.type==='FunctionDeclaration'&&node.id.name===AUTOMATIC);
  assert(automatic.length<=1,'Preview2 allows at most one Automatic BTF owner.');
  if(automatic.length)assert.equal(ast(automatic[0]),automaticAst,'Preview2 Automatic BTF factory differs from its reviewed canonical source.');
  // Rebind only owned identity/context nodes for the unchanged predecessor
  // contract. No original package byte or supplied configuration is rewritten.
  const edits=[];
  // The predecessor contract then checks the inherited Automatic BTF owner
  // shape, so the reviewed Preview2 owner is compared as its inherited text.
  if(automatic.length)edits.push({start:automatic[0].start,end:automatic[0].end,text:inheritedAutomaticText});
  for(const node of nodes){
    if(node.type==='CallExpression'&&node.callee.name==='initializeAdRuntimeMetadata'){
      const id=node.arguments[1]?.elements?.[3];assert.equal(id?.value,'ad-runtime-3.41.4-preview.2');edits.push({...id,text:'"ad-runtime-3.41.4"'});
    }
    if(node.type==='CallExpression'&&node.callee.object?.name==='Object'&&node.callee.property?.name==='getOwnPropertyDescriptor'&&node.arguments[0]?.name==='window'&&/^__AD_AB_SDK_/.test(node.arguments[1]?.value??'')){
      assert.equal(node.arguments[1].value,'__AD_AB_SDK_3414_PREVIEW2');edits.push({...node.arguments[1],text:'"__AD_AB_SDK_3414"'});
    }
    if(node.type==='BinaryExpression'&&node.operator==='!=='&&node.left.object?.name==='context'&&node.left.property?.name==='runtimeId'){
      assert.equal(node.right.value,'ad-runtime-3.41.4-preview.2');edits.push({...node.right,text:'"ad-runtime-3.41.4"'});
    }
  }
  let normalized=source;
  for(const edit of edits.sort((a,b)=>b.start-a.start))normalized=normalized.slice(0,edit.start)+edit.text+normalized.slice(edit.end);
  const parent=assertHtml3414ProgramContract(normalized,{mode,config:{...config,runtime:{...config.runtime,runtimeId:'ad-runtime-3.41.4',runtimeVersion:'3.41.4'}}});
  return {...parent,runtimeId:config.runtime.runtimeId,
    automaticGamFactory:parent.automaticGamFactory?{name:AUTOMATIC,astSha256:sha(automaticAst)}:null,
    sdkLease:parent.sdkLease?{...parent.sdkLease,abContext:'__AD_AB_SDK_3414_PREVIEW2'}:null,
    deferredDiscovery:factories.map(factory=>({binding:factory.id.name,astSha256:sha(expected.get(factory.id.name))}))};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  assert.equal(process.argv.length,3,'Inspect one original compiled package folder.');
  const folder=resolve(process.argv[2]),config=JSON.parse(await readFile(resolve(folder,'config.json'),'utf8')),manifest=JSON.parse(await readFile(resolve(folder,'manifest.json'),'utf8'));
  const inventory=[];
  for(const name of [...Object.keys(manifest.files),'manifest.json']){
    assert(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(name),'Invalid original package member.');
    const bytes=await readFile(resolve(folder,name));inventory.push({name,byteSize:bytes.length,sha256:sha(bytes)});
  }
  assertHtml341PackageMetadata({runtime:manifest.runtime,manifest,config,prebidBuild:manifest.prebidBuild,sourceKind:manifest.kind==='builtin-runtime-release'?'release':'candidate',inventory});
  if(manifest.mode.effectivePrebid)await assertHtml341NativeIntegrity(manifest,await readFile(resolve(folder,'prebid.js')));
  const contracts={};for(const name of ['ads.js','ads.min.js'])contracts[name]=assertHtml3414Preview2ProgramContract(await readFile(resolve(folder,name),'utf8'),{mode:manifest.mode,config});
  process.stdout.write(JSON.stringify(contracts));
}
