import '../../worker/runtime-canonical/install-app.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createArtifactBuilder3414Preview2,runtimeReadme3414Preview2} from '../../worker/runtime-3414-preview2/artifact-candidate.mjs';
import {compileRuntime3414Preview2} from '../../worker/runtime-3414-preview2/compiler.mjs';
import {descriptor as parent} from '../../.generated/runtime-3414-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {packageResponse,readPackage} from '../../worker/site-runtime/releases.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {previewInput} from '../../worker/runtime-3414-preview2/snapshot.mjs';
import {genericSnapshot,STAMP} from '../support/runtime339-fixtures.mjs';

/* The Preview2 README describes the package it ships with. Automatic BTF
 * loading is an optional GAM-only owner: it exists only when no saved lazy
 * rule covers a BTF position. A package without that owner must not promise
 * Automatic BTF behaviour. Every compatible README states the embedding order
 * of implementation.html (CMP stub, wrapper, GPT) without naming a placement
 * that the example page or the saved Manual installation contradicts, and it
 * describes the discovery recovery the package actually carries: publisher
 * containers stay announced, container recovery keeps no admission wake. */
const selected={...parent,id:'ad-runtime-3.41.4-preview.2',version:'3.41.4-preview.2'};
const ORDER='Keep the approved CMP stub first, the wrapper second and native GPT afterwards, as shown in implementation.html.';
const WRAPPER='Keep one wrapper and a valid publisher CMP. A late first CMP can recover after GPT loads, before any owned consent decision is used. Missing or unknown consent never permits a request.';
const INHERITED_LOADING='Automatic BTF loading uses the selected version visibility threshold when no explicit lazy rule is saved. Saved per-unit and ATF/BTF loading rules keep their configured distances.';
const INHERITED_OWNER='This GAM-only package retains the qualified 3.40.1 serving path and adds physical-host ownership and layout recovery for Automatic BTF loading.';
const RESUME='An Automatic BTF refresh that is waiting when the tab is hidden or the position collapses resumes once the tab and the position are usable again.';
const SAVED_LOADING='Saved per-unit and ATF/BTF loading rules keep their configured distances.';
const DISCOVERY='Publisher containers that appear or are replaced while another position is being checked are still announced to slot discovery. Publisher geometry and consent remain authoritative.';
const STALE_DISCOVERY=/Layout recovery retains deferred discovery|deferred container (and publisher )?discovery|retain deferred container/;
const SAVED_OWNER='This GAM-only package retains the qualified 3.40.1 serving path. Its BTF positions follow saved loading rules; Automatic BTF loading is not part of this package.';

function site(rules) {
  const unit=(code,type,order)=>({code,type,media_type:'banner',size_map_key:'box',enabled:1,sort_order:order});
  return {site:{id:'readme-site',name:'Synthetic README site',domain:'readme.example.invalid',gam_path:'/999/readme/'},
    config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:{sticky:{bottomAdUnitId:''},currencyConversion:{enabled:false,url:''},containerRecovery:{enabled:true}}})},
    units:[unit('Billboard','ATF',0),unit('P2','BTF',1)],bidders:[],overrides:[],prebidBuilds:[],
    maps:[{name:'box',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])}],rules};
}
const refresh={rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:true,minSeconds:30}})};
async function build(rules) {
  const builder=createArtifactBuilder3414Preview2(selected);
  const candidate=await builder({snapshot:site(rules),pin:pinRuntime(selected,{allowPreview:true}),prebid:null,buildTimestamp:'20261226_120000'});
  assert.equal(candidate.manifest.mode.projection,'gam-only');
  const text=name=>new TextDecoder().decode(candidate.files[name]);
  return {readme:text('README.txt'),adsJs:text('ads.js'),adsMinJs:text('ads.min.js'),implementation:text('implementation.html'),patches:candidate.manifest.patches};
}
const count=(text,part)=>text.split(part).length-1;
function installation(readme) {
  const lines=readme.split('\n'),start=lines.indexOf('Installation');
  assert(start>0,'the README has an Installation section');
  return lines.slice(start+1,start+3);
}

test('a GAM-only package with the Automatic BTF owner describes it and its refresh resumption',async()=>{
  const {readme,adsJs,adsMinJs}=await build([refresh]);
  for(const js of [adsJs,adsMinJs])assert.equal(count(js,'function createGamAutomaticLazy3413('),1,'the package carries the Automatic BTF owner');
  assert.deepEqual(installation(readme),[ORDER,WRAPPER]);
  for(const sentence of [INHERITED_LOADING,INHERITED_OWNER+' '+RESUME])assert.equal(count(readme,sentence),1,sentence);
  assert.equal(count(readme,SAVED_OWNER),0);
  assert.match(readme,/^Universal HTML 3\.41\.4-preview\.2\nRuntime: 3\.41\.4-preview\.2\nSource SHA-256: [a-f0-9]{64}\n/);
});
test('a GAM-only package whose saved lazy rules cover BTF names no Automatic BTF behaviour',async()=>{
  const {readme,adsJs,adsMinJs}=await build([refresh,{rule_key:'__BTF__',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:500,renderMarginPx:500}})}]);
  for(const js of [adsJs,adsMinJs])assert.equal(count(js,'createGamAutomaticLazy'),0,'saved rules own BTF loading');
  assert.deepEqual(installation(readme),[ORDER,WRAPPER]);
  assert.equal(count(readme,SAVED_LOADING),1);assert.equal(count(readme,SAVED_OWNER),1);
  assert.equal(count(readme,'Automatic BTF'),1,'only the sentence that says Automatic BTF loading is absent');
  assert.equal(count(readme,RESUME),0);
});
test('shared-container projections keep their inherited loading text and never claim the GAM-only owner',()=>{
  for(const [enabled,projection] of [[true,'native'],[true,'extended-gam'],[false,'extended-gam']]) {
    const readme=runtimeReadme3414Preview2(selected,enabled,projection,false);
    assert.deepEqual(installation(readme),[ORDER,WRAPPER]);
    assert.equal(count(readme,INHERITED_LOADING),1);
    for(const absent of [INHERITED_OWNER,SAVED_OWNER,RESUME])assert.equal(count(readme,absent),0,absent);
    assert.throws(()=>runtimeReadme3414Preview2(selected,enabled,projection,true),/GAM-only/);
  }
});

/** implementation.html loads the wrapper (ads.js or ads.min.js) and then GPT after its example containers, never in the head. */
function examplePlacement(implementation) {
  const bodyAt=implementation.indexOf('<body>'),body=implementation.slice(bodyAt);
  const ads=body.search(/<script src="\.\/ads(\.min)?\.js"><\/script>/),gpt=body.indexOf('/tag/js/gpt.js'),lastContainer=body.lastIndexOf('</div>');
  assert(bodyAt>0&&lastContainer>0&&ads>lastContainer&&gpt>ads,implementation);
  assert.doesNotMatch(implementation.slice(0,bodyAt),/ads(\.min)?\.js/,implementation);
}
test('every package states the implementation.html order and the discovery recovery it carries',async()=>{
  for(const rules of [[refresh],[refresh,{rule_key:'__BTF__',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:500,renderMarginPx:500}})}]]) {
    const {readme,implementation,patches}=await build(rules);
    examplePlacement(implementation);
    assert.doesNotMatch(readme,/in the (page )?head/,'the example page loads ads.js after its containers');
    assert.equal(count(readme,ORDER),1);
    assert.equal(count(readme,DISCOVERY),1,readme);
    assert.doesNotMatch(readme,STALE_DISCOVERY);
    const own=patches.filter(entry=>entry.startsWith('3.41.4-preview.2: '));
    assert.deepEqual(own,['3.41.4-preview.2: publisher discovery survives admission scans; container recovery wakes slot discovery only after its own deferred checkpoint, with inherited CMP, BTF, refresh and saved controls']);
  }
  for(const [enabled,projection] of [[false,'gam-only'],[true,'native'],[true,'extended-gam'],[false,'extended-gam']]) {
    const readme=runtimeReadme3414Preview2(selected,enabled,projection,false);
    assert.equal(count(readme,DISCOVERY),1);assert.doesNotMatch(readme,STALE_DISCOVERY);assert.doesNotMatch(readme,/in the (page )?head/);
  }
  const compiled=compileRuntime3414Preview2(previewInput(genericSnapshot(),selected,STAMP));
  const own=compiled.patches.filter(entry=>entry.startsWith('3.41.4-preview.2: '));
  assert.deepEqual(own,['3.41.4-preview.2: retain publisher discovery changes across non-notifying admission scans; container recovery wakes only from its own deferred checkpoint']);
});

/* A saved release appends the platform Manual installation to the same README.
 * The Preview2 Installation text must agree with it and with implementation.html. */
const auditSite='audit-site',actor='preview2-readme@fixture.invalid',origin='https://preview2-readme.invalid';
const catalogPin=version=>pinRuntime(runtimeCatalog.find(row=>row.version===version),{allowPreview:true});
async function savedReadme() {
  const f=adminAuditStore({config:{enablePrebid:false,userSync:false}});
  try{
    const snapshot=()=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),auditSite,{includePrebid:true});
    const config=f.readConfig();config.builtinRuntimeSelection={schemaVersion:1,runtime:catalogPin('3.40.1'),prebid:null};
    config.runtimeControls.floors={enabled:false,currency:'EUR',hardFloor:0.04};f.writeConfig(config);
    await changeSiteRuntime(f.env,auditSite,actor,{action:'setup',revision:await digest(await snapshot()),runtime:catalogPin('3.41.4-preview.2'),allowPreview:true,enablePrebid:false});
    const generated=await packageResponse(new Request(origin+'/api/publishers/'+auditSite+'/packages',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({action:'generate',revision:await digest(await snapshot()),notes:'preview2 readme'})}),f.env,auditSite,actor);
    assert.equal(generated.status,201,await generated.clone().text());
    const {release}=await generated.json();
    const {files}=await readPackage(f.env,auditSite,release.id),text=name=>new TextDecoder().decode(files[name]);
    return {readme:text('README.txt'),implementation:text('implementation.html'),manifest:JSON.parse(text('manifest.json'))};
  }finally{f.close();}
}
test('a saved Preview2 release: Installation, Manual installation and implementation.html name one embedding order',async()=>{
  const {readme,implementation,manifest}=await savedReadme();
  assert.equal(manifest.runtime.runtimeVersion,'3.41.4-preview.2');
  examplePlacement(implementation);
  const start=readme.indexOf('\nManual installation\n');assert(start>0,readme);
  const own=readme.slice(0,start),manual=readme.slice(start);
  // The platform text may continue the sentence ("first and synchronous."),
  // so match the CMP-first rule itself, not its punctuation.
  assert.match(manual,/Keep the approved CMP stub first\b/);
  assert.doesNotMatch(own,/in the (page )?head/,'the Preview2 text must not contradict the Manual installation or the example page');
  assert.equal(count(own,ORDER),1,own);
  assert.doesNotMatch(readme,STALE_DISCOVERY);
});
