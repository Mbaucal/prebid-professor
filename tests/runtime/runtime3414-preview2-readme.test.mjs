import test from 'node:test';
import assert from 'node:assert/strict';
import {createArtifactBuilder3414Preview2,runtimeReadme3414Preview2} from '../../worker/runtime-3414-preview2/artifact-candidate.mjs';
import {descriptor as parent} from '../../.generated/runtime-3414-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';

/* The Preview2 README describes the package it ships with. Automatic BTF
 * loading is an optional GAM-only owner: it exists only when no saved lazy
 * rule covers a BTF position. A package without that owner must not promise
 * Automatic BTF behaviour, and every compatible README restates the head
 * order the measured publisher pages rely on. */
const selected={...parent,id:'ad-runtime-3.41.4-preview.2',version:'3.41.4-preview.2'};
const ORDER='Keep the CMP stub first, load ads.js synchronously in the head before GPT; from 3.41.4 a CMP that appears after GPT is tolerated.';
const WRAPPER='Keep one wrapper and a valid publisher CMP. A late first CMP can recover after GPT loads, before any owned consent decision is used. Missing or unknown consent never permits a request.';
const INHERITED_LOADING='Automatic BTF loading uses the selected version visibility threshold when no explicit lazy rule is saved. Saved per-unit and ATF/BTF loading rules keep their configured distances.';
const INHERITED_OWNER='This GAM-only package retains the qualified 3.40.1 serving path and adds physical-host ownership and layout recovery for Automatic BTF loading.';
const RESUME='An Automatic BTF refresh that is waiting when the tab is hidden or the position collapses resumes once the tab and the position are usable again.';
const SAVED_LOADING='Saved per-unit and ATF/BTF loading rules keep their configured distances.';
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
  return {readme:text('README.txt'),adsJs:text('ads.js'),adsMinJs:text('ads.min.js')};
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
