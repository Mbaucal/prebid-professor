import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'acorn';
import {descriptor} from '../../.generated/runtime-3373-manifest.mjs';
import {descriptor as previous} from '../../.generated/runtime-3372-manifest.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-3373/artifact-candidate.mjs';
import {buildArtifactCandidate as previousCandidate} from '../../worker/runtime-3372/artifact-candidate.mjs';
import {previewInput} from '../../worker/runtime-3373/snapshot.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {bidCachePage,decided} from './bid-cache323-page.mjs';

const decode=bytes=>new TextDecoder().decode(bytes);
const stamp='20261218_000000';
function fixture({scoped,mode,disabled}){
  const config={enablePrebid:false,advancedUnitRules:{},runtimeControls:{
    sticky:{bottomAdUnitId:'',topAdUnitId:''},floors:{enabled:false},output:{cleanComments:true},
    publisherCompatibility:{schemaVersion:1,enabled:scoped,keywordSource:'window',duplicateDomIds:'visible-only',sendPosition:true,legacyRefreshBucket:false,units:{}},
  }};
  return {site:{id:'no-configured-lazy',name:'No configured lazy rules',domain:scoped?'novosti.rs':'other.example.invalid',gam_path:scoped?'/34670701/novosti.rs/':'/123/test/'},
    config:{config_json:JSON.stringify(config)},
    units:[...(mode!=='BTF-only'?[{code:'Billboard',type:'ATF',media_type:'banner',enabled:1,size_map_key:'display',sort_order:0}]:[]),
      ...(mode!=='ATF-only'?[{code:'P1',type:'BTF',media_type:'banner',enabled:1,size_map_key:'display',sort_order:1}]:[])],
    bidders:[],overrides:[],maps:[{name:'display',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])}],
    rules:[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:1500,refresh:{enabled:false},...(disabled?{lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0}}:{})})}]};
}

for(const scoped of [false,true])for(const mode of ['ATF-only','BTF-only','mixed ATF/BTF'])for(const disabled of [false,true])test(`${scoped?'Novosti':'ordinary publisher'} ${mode} with ${disabled?'explicitly disabled':'absent'} configured lazy rules`,async()=>{
  const snapshot=fixture({scoped,mode,disabled}),before=structuredClone(snapshot);
  const input=previewInput(snapshot,descriptor,stamp);
  assert.equal(Object.keys(input.lazyRules).length>0,disabled);
  assert.equal(input.novostiReadiness.enabled,scoped);
  const args={snapshot,buildTimestamp:stamp};
  const [current,old]=await Promise.all([
    buildArtifactCandidate({...args,pin:pinRuntime(descriptor,{allowPreview:true})}),
    previousCandidate({...args,pin:pinRuntime(previous,{allowPreview:true})}),
  ]);
  assert.deepEqual(snapshot,before,'Generating either profile preserves saved configuration');
  for(const name of ['ads.js','ads.min.js']){
    const source=decode(current.files[name]);
    parse(source,{ecmaVersion:2015});
    if(name==='ads.js')assert.equal(/function adWireConfiguredLazy\(/.test(decode(old.files[name])),disabled,'The parent determines whether optional configured-lazy code is emitted');
    if(!disabled)assert.doesNotMatch(source,/\bAD_LAZY_STARTED\b|\badWireConfiguredLazy\b/,'No wake callback may reference globals omitted by the parent');
    if(scoped){
      if(name==='ads.js')assert.match(source,/__AD_NOVOSTI_READINESS/);
      continue;
    }
    assert.equal(source.replaceAll('3.37.3','3.37.2'),decode(old.files[name]),'Other publisher programs retain exact prior behavior and bytes apart from selected version metadata');
    assert.doesNotMatch(source,/__AD_NOVOSTI_READINESS|createNovostiReadiness/);
    const page=bidCachePage(source,{containers:snapshot.units.map(unit=>unit.code),prebid:false}).run();
    page.consent(decided());await page.clock.tick(2000);
    assert.deepEqual(page.errors,[]);assert.deepEqual(page.fetches,[]);
    assert.equal(page.context.__AD_NOVOSTI_READINESS,undefined);
    if(mode!=='BTF-only')assert(page.requests.length>0,'The complete generated program sends GAM requests after consent');
    assert(page.gptSlots().some(slot=>slot.getAdUnitPath()==='/123/test/'+(mode==='BTF-only'?'P1':'Billboard')));
  }
  assert.deepEqual(current.files['min-height.css'],old.files['min-height.css']);
  assert.deepEqual(current.files['sticky.css'],old.files['sticky.css']);
});
