import '../../worker/runtime-canonical/install-app.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createArtifactBuilder3414Preview2,runtimeReadme3414Preview2} from '../../worker/runtime-3414-preview2/artifact-candidate.mjs';
import {createArtifactBuilder3414Preview3,runtimeReadme3414Preview3,STICKY_REFRESH_README} from '../../worker/runtime-3414-preview3/artifact-candidate.mjs';
import {descriptor as preview2} from '../../.generated/runtime-3414-preview2-manifest.mjs';
import {descriptor as preview3} from '../../.generated/runtime-3414-preview3-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {packageResponse,readPackage} from '../../worker/site-runtime/releases.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';

/* The Preview3 README is the Preview2 README of the same package with its own
 * identity and one sentence about the Sticky refresh re-check. */
const STICKY='Sticky refresh continues after the Sticky fade-in: when a visibility check pauses a visible position, the position is checked once more after its check interval. Refresh rules, limits and consent are unchanged.';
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
  assert.equal(STICKY_REFRESH_README,STICKY);
  assert(/^[\x20-\x7e]+$/.test(STICKY),'plain ASCII package text');
});
test('a Preview3 README is the same-package Preview2 README with its identity and the Sticky sentence',async()=>{
  for(const rules of [[refresh],[refresh,savedLazy]]){
    const args={snapshot:site(rules),prebid:null,buildTimestamp:'20261227_120000'};
    const inherited=await createArtifactBuilder3414Preview2(preview2)({...args,pin:pinRuntime(preview2,{allowPreview:true})});
    const candidate=await createArtifactBuilder3414Preview3(preview3)({...args,pin:pinRuntime(preview3,{allowPreview:true})});
    const readme=text(candidate,'README.txt'),previous=text(inherited,'README.txt');
    assert.match(readme,/^Universal HTML 3\.41\.4-preview\.3\nRuntime: 3\.41\.4-preview\.3\nSource SHA-256: baf7b1723f8b736c0f5dacd7357975b4204eb0c218e0cbfdb8397b1ed2420c8a\n/);
    assert.equal(readme.split(STICKY).length-1,1);
    assert(readme.endsWith(STICKY+'\n'));
    const restored=readme.slice(0,-(STICKY.length+1)).replace('Universal HTML 3.41.4-preview.3\nRuntime: 3.41.4-preview.3\nSource SHA-256: '+preview3.codeSha256,
      'Universal HTML 3.41.4-preview.2\nRuntime: 3.41.4-preview.2\nSource SHA-256: '+preview2.codeSha256);
    assert.equal(restored,previous,'every other README line is the reviewed Preview2 text');
  }
  for(const [enabled,projection] of [[true,'native'],[true,'extended-gam'],[false,'extended-gam'],[false,'gam-only']]){
    const readme=runtimeReadme3414Preview3(preview3,enabled,projection,false);
    assert(readme.endsWith(STICKY+'\n'));
    assert.equal(readme.slice(0,-(STICKY.length+1)).replace('Universal HTML 3.41.4-preview.3\n','Universal HTML 3.41.4-preview.2\n'),runtimeReadme3414Preview2(preview3,enabled,projection,false));
  }
});

const auditSite='audit-site',actor='preview3-readme@fixture.invalid',origin='https://preview3-readme.invalid';
const catalogPin=version=>pinRuntime(runtimeCatalog.find(row=>row.version===version),{allowPreview:true});
test('a saved Preview3 release through the admin path carries its identity and the Sticky sentence',async()=>{
  const f=adminAuditStore({config:{enablePrebid:false,userSync:false}});
  try{
    const snapshot=()=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),auditSite,{includePrebid:true});
    const config=f.readConfig();config.builtinRuntimeSelection={schemaVersion:1,runtime:catalogPin('3.40.1'),prebid:null};
    config.runtimeControls.floors={enabled:false,currency:'EUR',hardFloor:0.04};f.writeConfig(config);
    await changeSiteRuntime(f.env,auditSite,actor,{action:'setup',revision:await digest(await snapshot()),runtime:catalogPin('3.41.4-preview.3'),allowPreview:true,enablePrebid:false});
    const generated=await packageResponse(new Request(origin+'/api/publishers/'+auditSite+'/packages',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({action:'generate',revision:await digest(await snapshot()),notes:'preview3 readme'})}),f.env,auditSite,actor);
    assert.equal(generated.status,201,await generated.clone().text());
    const {release}=await generated.json();
    const {files}=await readPackage(f.env,auditSite,release.id),read=name=>new TextDecoder().decode(files[name]);
    const manifest=JSON.parse(read('manifest.json')),readme=read('README.txt');
    assert.equal(manifest.runtime.runtimeVersion,'3.41.4-preview.3');assert.equal(manifest.runtime.runtimeId,'ad-runtime-3.41.4-preview.3');
    assert.equal(manifest.runtime.runtimeSha256,preview3.codeSha256);
    assert.equal(readme.split(STICKY).length-1,1,readme);
    assert.match(read('implementation.html'),/<title>Universal HTML 3\.41\.4-preview\.3<\/title>/);
    assert.match(manifest.patches.at(-1),/^3\.41\.4-preview\.3: Sticky refresh continues after the Sticky fade-in/);
  }finally{f.close();}
});
