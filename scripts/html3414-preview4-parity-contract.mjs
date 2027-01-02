/** Read-only compiled-original inspection. No GPT or SDK execution. */
import assert from 'node:assert/strict';
import {parse} from 'acorn';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertHtml3414Preview3ProgramContract} from './html3414-preview3-parity-contract.mjs';
import {GPT_CONFIG_SOURCE} from '../worker/runtime-3414-preview4/gpt-targeting.mjs';
import {assertHtml341PackageMetadata,assertHtml341NativeIntegrity} from '../shared/runtime-html/artifact-profile.mjs';

const ID='ad-runtime-3.41.4-preview.4',VERSION='3.41.4-preview.4',PARENT_ID='ad-runtime-3.41.4-preview.3',PARENT_VERSION='3.41.4-preview.3';
const sha=value=>createHash('sha256').update(value).digest('hex');
const OWNED_VERSIONS=node=>node.type==='FunctionDeclaration'&&node.id.name==='createAdLifecycle'||
  node.type==='VariableDeclarator'&&node.id.name==='AD_BID_CACHE'||
  node.type==='VariableDeclarator'&&node.id.name==='snapshot'&&node.init?.type==='FunctionExpression'||
  node.type==='CallExpression'&&node.callee.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS','__AD_RUNTIME_DIAGNOSTICS'].includes(node.arguments[1]?.value);
const ast = value => JSON.stringify(value,(key,v)=>['start','end','raw','loc'].includes(key)?undefined:v);
const expectedHelper=ast(parse(GPT_CONFIG_SOURCE,{ecmaVersion:2015}).body[0]);
const forbidden=new Set(['setTargeting','clearTargeting','getTargeting','getTargetingKeys','enableSingleRequest','disableInitialLoad','setCentering','collapseEmptyDivs']);
const name=n=>n?.type==='MemberExpression'?(n.computed?n.property.value:n.property.name):null;
function only(node,key){
  const fields=node?.type==='ObjectExpression'?node.properties:[];
  return fields.length===1&&!fields[0].computed&&(fields[0].key.name??fields[0].key.value)===key?fields[0].value:null;
}
export function assertHtml3414Preview4ProgramContract(source,{mode,config}) {
  assert.equal(config.runtime.runtimeId,ID);
  assert.equal(config.runtime.runtimeVersion,VERSION);
  const restored=source;
  const field=mode.projection==='gam-only'?'binding':'b';
  let helper=0,position=0,sra=0,reads=0,centering=0;
  const tree=parse(restored,{ecmaVersion:2015}),edits=[];
  function walk(node,inOwned=false){
    if(!node||typeof node!=='object')return;
    if(node.type){
      if(node.type==='FunctionDeclaration'&&node.id.name==='adGpt534'){
        assert.equal(ast(node),expectedHelper,'GPT configuration helper differs');
        helper++;
      }
      assert(!forbidden.has(name(node)),'Deprecated GPT member: '+name(node));
      if(node.type==='CallExpression'&&name(node.callee)==='setConfig'){
        const receiver=node.callee.object.name;
        if(receiver==='googletag'){
          if(only(node.arguments[0],'singleRequest')?.value===true)sra++;
          if(only(node.arguments[0],'centering')?.value===true)centering++;
        }
        const value=only(only(node.arguments[0],'targeting'),'position');
        if(receiver==='slot'&&name(value)==='position'&&value.object.name===field){
          assert.equal(node.arguments.length,1);
          position++;
          // The previous contract verifies the complete publisher factory.
          edits.push({...node,text:'slot.setTargeting("position",'+field+'.position)'});
        }
      }
      if(node.type==='CallExpression'&&node.callee.name==='adGpt534'){
        const [receiver,scope]=node.arguments;
        assert.equal(node.arguments.length,2);
        assert.equal(scope.value,receiver.name==='target'?'both':receiver.name==='service'||name(receiver.callee)==='pubads'?'page':'slot');
        reads++;
      }
      if(node.type==='CallExpression'&&node.callee.name==='initializeAdRuntimeMetadata'){
        const id=node.arguments[1]?.elements?.[3];assert.equal(id?.value,ID);edits.push({...id,text:JSON.stringify(PARENT_ID)});
      }
      if(node.type==='CallExpression'&&node.callee.object?.name==='Object'&&node.callee.property?.name==='getOwnPropertyDescriptor'&&node.arguments[0]?.name==='window'&&/^__AD_AB_SDK_/.test(node.arguments[1]?.value??'')){
        assert.equal(node.arguments[1].value,'__AD_AB_SDK_3414_PREVIEW4');edits.push({...node.arguments[1],text:'"__AD_AB_SDK_3414_PREVIEW3"'});
      }
      if(node.type==='BinaryExpression'&&node.operator==='!=='&&node.left.object?.name==='context'&&node.left.property?.name==='runtimeId'){
        assert.equal(node.right.value,ID);edits.push({...node.right,text:JSON.stringify(PARENT_ID)});
      }
      if(inOwned&&node.type==='Property'&&['version','runtimeVersion'].includes(node.key.name??node.key.value)&&node.value.value===VERSION)
        edits.push({...node.value,text:JSON.stringify(PARENT_VERSION)});
      inOwned=inOwned||OWNED_VERSIONS(node);
    }
    for(const child of Object.values(node))if(Array.isArray(child))child.forEach(value=>walk(value,inOwned));else if(child&&typeof child==='object')walk(child,inOwned);
  }
  walk(tree);
  assert.equal(helper,1,'Missing GPT Config API helper');
  assert.equal(position,1,'Missing slot position targeting');
  assert.equal(centering,1,'Missing centering configuration');
  assert(sra>0&&reads>0,'Missing GPT configuration calls');
  let normalized=restored;
  for(const edit of edits.sort((a,b)=>b.start-a.start))normalized=normalized.slice(0,edit.start)+edit.text+normalized.slice(edit.end);
  const parent=assertHtml3414Preview3ProgramContract(normalized,{mode,config:{...config,runtime:{...config.runtime,runtimeId:PARENT_ID,runtimeVersion:PARENT_VERSION}}});
  return {...parent,runtimeId:ID,
    sdkLease:parent.sdkLease?{...parent.sdkLease,abContext:'__AD_AB_SDK_3414_PREVIEW4'}:null,
    gptConfigSha256:sha(expectedHelper)};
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
  const contracts={};for(const name of ['ads.js','ads.min.js'])contracts[name]=assertHtml3414Preview4ProgramContract(await readFile(resolve(folder,name),'utf8'),{mode:manifest.mode,config});
  process.stdout.write(JSON.stringify(contracts));
}
