import '../../worker/runtime-canonical/install-app.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createArtifactBuilder3414Preview3,runtimeReadme3414Preview3} from '../../worker/runtime-3414-preview3/artifact-candidate.mjs';
import {createArtifactBuilder3414Preview4,runtimeReadme3414Preview4,GPT_TARGETING_README} from '../../worker/runtime-3414-preview4/artifact-candidate.mjs';
import {descriptor as preview3} from '../../.generated/runtime-3414-preview3-manifest.mjs';
import {descriptor as preview4} from '../../.generated/runtime-3414-preview4-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {packageResponse,readPackage} from '../../worker/site-runtime/releases.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';

/* The Preview4 README is the Preview3 README of the same package with its own
 * identity and one note about GPT targeting. */
const GPT_NOTE='Tessera sets page and slot targeting through the GPT Config API. Keep the publisher targeting keys and the approved CMP and script order unchanged.';
function site(rules) {
  const unit=(code,type,order)=>({code,type,media_type:'banner',size_map_key:'box',enabled:1,sort_order:order});
  return {site:{id:'readme-site',name:'Synthetic README site',domain:'readme.example.invalid',gam_path:'/999/readme/'},
    config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:{sticky:{bottomAdUnitId:'Sticky'},currencyConversion:{enabled:false,url:''},containerRecovery:{enabled:true}}})},
    units:[unit('Billboard','ATF',0),unit('P2','BTF',1),unit('Sticky','ATF',2)],bidders:[],overrides:[],prebidBuilds:[],
    maps:[{name:'box',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])}],rules};
}
const refresh={rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:true,minSeconds:30}})};
const savedLazy={rule_key:'__BTF__',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:500,renderMarginPx:500}})};
const text=(candidate,name)=>new TextDecoder().decode(candidate.files[name]);

test('the README text is exact and reviewed',()=>{
  assert.equal(GPT_TARGETING_README,GPT_NOTE);
  assert(/^[\x20-\x7e]+$/.test(GPT_NOTE),'plain ASCII package text');
});
test('a Preview4 README is the same-package Preview3 README with its identity and the GPT targeting note',async()=>{
  for(const rules of [[refresh],[refresh,savedLazy]]){
    const args={snapshot:site(rules),prebid:null,buildTimestamp:'20261227_120000'};
    const inherited=await createArtifactBuilder3414Preview3(preview3)({...args,pin:pinRuntime(preview3,{allowPreview:true})});
    const candidate=await createArtifactBuilder3414Preview4(preview4)({...args,pin:pinRuntime(preview4,{allowPreview:true})});
    const readme=text(candidate,'README.txt'),previous=text(inherited,'README.txt');
    assert(readme.startsWith('Universal HTML 3.41.4-preview.4\nRuntime: 3.41.4-preview.4\nSource SHA-256: '+preview4.codeSha256+'\n'));
    assert.equal(readme.split(GPT_NOTE).length-1,1);
    assert(readme.includes('Sticky refresh continues after the Sticky fade-in'));
    assert(readme.endsWith(GPT_NOTE+'\n'));
    const restored=readme.slice(0,-(GPT_NOTE.length+1)).replace('Universal HTML 3.41.4-preview.4\nRuntime: 3.41.4-preview.4\nSource SHA-256: '+preview4.codeSha256,
      'Universal HTML 3.41.4-preview.3\nRuntime: 3.41.4-preview.3\nSource SHA-256: '+preview3.codeSha256);
    assert.equal(restored,previous,'every other README line is the reviewed Preview3 text');
  }
  for(const [enabled,projection] of [[true,'native'],[true,'extended-gam'],[false,'extended-gam'],[false,'gam-only']]){
    const readme=runtimeReadme3414Preview4(preview4,enabled,projection,false);
    assert(readme.includes('Sticky refresh continues after the Sticky fade-in'));
    assert(readme.endsWith(GPT_NOTE+'\n'));
    assert.equal(readme.slice(0,-(GPT_NOTE.length+1)).replace('Universal HTML 3.41.4-preview.4\n','Universal HTML 3.41.4-preview.3\n'),runtimeReadme3414Preview3(preview4,enabled,projection,false));
  }
});

const auditSite='audit-site',actor='preview4-readme@fixture.invalid',origin='https://preview4-readme.invalid';
const catalogPin=version=>pinRuntime(runtimeCatalog.find(row=>row.version===version),{allowPreview:true});
test('a saved Preview4 release through the admin path carries its identity and the GPT targeting note',async()=>{
  const f=adminAuditStore({config:{enablePrebid:false,userSync:false}});
  try{
    const snapshot=()=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),auditSite,{includePrebid:true});
    const config=f.readConfig();config.builtinRuntimeSelection={schemaVersion:1,runtime:catalogPin('3.40.1'),prebid:null};
    config.runtimeControls.floors={enabled:false,currency:'EUR',hardFloor:0.04};f.writeConfig(config);
    await changeSiteRuntime(f.env,auditSite,actor,{action:'setup',revision:await digest(await snapshot()),runtime:catalogPin('3.41.4-preview.4'),allowPreview:true,enablePrebid:false});
    const generated=await packageResponse(new Request(origin+'/api/publishers/'+auditSite+'/packages',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({action:'generate',revision:await digest(await snapshot()),notes:'preview4 readme'})}),f.env,auditSite,actor);
    assert.equal(generated.status,201,await generated.clone().text());
    const {release}=await generated.json();
    const {files}=await readPackage(f.env,auditSite,release.id),read=name=>new TextDecoder().decode(files[name]);
    const manifest=JSON.parse(read('manifest.json')),readme=read('README.txt');
    assert.equal(manifest.runtime.runtimeVersion,'3.41.4-preview.4');assert.equal(manifest.runtime.runtimeId,'ad-runtime-3.41.4-preview.4');
    assert.equal(manifest.runtime.runtimeSha256,preview4.codeSha256);
    assert.equal(readme.split(GPT_NOTE).length-1,1,readme);
    assert.match(read('implementation.html'),/<title>Universal HTML 3\.41\.4-preview\.4<\/title>/);
    assert.match(manifest.patches.at(-1),/^3\.41\.4-preview\.4: use the GPT Config API for page and slot targeting/);
  }finally{f.close();}
});
