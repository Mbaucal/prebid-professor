import test from 'node:test';
import {descriptor as revenueDescriptor} from '../../.generated/runtime-340-manifest.mjs';
import {descriptor as stickyRevenueDescriptor} from '../../.generated/runtime-3401-manifest.mjs';
import assert from 'node:assert/strict';
import {publisherParityExpectations} from '../support/publisher-parity-expectations.mjs';
import {novostiFixture,NOVOSTI_UNITS,NOVOSTI_WIDTHS,novostiExpectedSizes} from '../support/novosti-compatibility-fixture.mjs';
import {previewInput} from '../../worker/runtime-337/snapshot.mjs';
import {descriptor} from '../../.generated/runtime-337-manifest.mjs';
import {previewInput as correctedInput} from '../../worker/runtime-3371/snapshot.mjs';
import {descriptor as correctedDescriptor} from '../../.generated/runtime-3371-manifest.mjs';
import {previewInput as emptyWidthInput} from '../../worker/runtime-3372/snapshot.mjs';
import {descriptor as emptyWidthDescriptor} from '../../.generated/runtime-3372-manifest.mjs';
import {previewInput as brandingInput} from '../../worker/runtime-3373/snapshot.mjs';
import {descriptor as brandingDescriptor} from '../../.generated/runtime-3373-manifest.mjs';
import {previewInput as containerInput} from '../../worker/runtime-3374/snapshot.mjs';
import {descriptor as containerDescriptor} from '../../.generated/runtime-3374-manifest.mjs';
import {novostiReferenceLayoutSnapshot} from '../support/novosti-layout3374.mjs';
import {previewInput as cmpInput} from '../../worker/runtime-338/snapshot.mjs';
import {descriptor as cmpDescriptor} from '../../.generated/runtime-338-manifest.mjs';
import {descriptor as combinedDescriptor} from '../../.generated/runtime-339-manifest.mjs';
import {buildArtifactCandidate} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {genericSnapshot} from '../support/runtime3374-fixture.mjs';

const normalized=()=>previewInput(novostiFixture(),descriptor,'20261217_170000');

test('publisher browser expectations retain all definitions, map-disabled Branding, physical IDs and paths',()=>{
  for(const width of NOVOSTI_WIDTHS){
    const expected=publisherParityExpectations(normalized(),{width});
    assert.deepEqual(expected.domIds,NOVOSTI_UNITS.map(unit=>unit.domId));
    for(const unit of NOVOSTI_UNITS){
      const observed=expected.units.find(row=>row.id===unit.domId);
      assert.deepEqual(observed.sizes,novostiExpectedSizes(unit,width));
      assert.equal(observed.gamPath,unit.gamPath);
      assert.equal(observed.position,unit.position);
    }
    assert.equal(expected.enabled.includes('Branding_Left'),width>=1600);
    assert.equal(expected.enabled.includes('Branding_Right'),width>=1600);
  }
  const expected=publisherParityExpectations(normalized());
  assert.equal(expected.domIds.length,28);
  assert.equal(expected.enabled.length,26);
  assert.deepEqual(expected.eager,['Billboard','Adhesion','P1','InText_1']);
});

test('corrected publisher parity keeps the same 28 physical IDs, current-viewport maps and lazy delivery',()=>{
  for(const width of NOVOSTI_WIDTHS){
    const config=correctedInput(novostiFixture(),correctedDescriptor,'20261217_170000');
    assert.deepEqual(publisherParityExpectations(config,{width,runtimeVersion:'3.37.1'}),
      publisherParityExpectations(normalized(),{width}));
    assert.throws(()=>publisherParityExpectations(config),/generatorProfileId|ad-runtime-3\.37/,'an old profile expectation cannot silently qualify a new profile');
    assert.throws(()=>publisherParityExpectations(config,{runtimeVersion:'3.37.4'}),/generatorProfileId|ad-runtime-3\.37\.4/,'an older input cannot qualify as the new registered profile');
    assert.throws(()=>publisherParityExpectations(config,{runtimeVersion:'3.37.5'}),/Unknown publisher parity runtime/);
  }
});

test('empty-container patch retains the same 28 GAM bindings, responsive maps and saved lazy policy',()=>{
  for(const width of NOVOSTI_WIDTHS){
    const config=emptyWidthInput(novostiFixture(),emptyWidthDescriptor,'20261217_170000');
    const expected=publisherParityExpectations(config,{width,runtimeVersion:'3.37.2'});
    const {novostiLayout,...same}=expected;
    same.units=same.units.map(({logicalCode,...unit})=>unit);
    assert.deepEqual(same,publisherParityExpectations(normalized(),{width}));
    const hidden=width<1600?['Branding_Left','Branding_Right']:[];
    assert.deepEqual(novostiLayout.hiddenDomIds,hidden);
    assert.deepEqual(novostiLayout.definedDomIds,expected.domIds.filter(id=>!hidden.includes(id)));
    assert.throws(()=>publisherParityExpectations(config,{runtimeVersion:'3.37.1'}),/generatorProfileId|ad-runtime-3\.37/);
  }
});

test('another publisher keeps the earlier strict definition contract on the new profile',()=>{
  const snapshot=novostiFixture();snapshot.site.domain='another.example.invalid';
  const config=emptyWidthInput(snapshot,emptyWidthDescriptor,'20261217_170000');
  const expected=publisherParityExpectations(config,{runtimeVersion:'3.37.2'});
  assert.equal(Object.hasOwn(expected,'novostiLayout'),false);
  assert.deepEqual(expected,publisherParityExpectations(correctedInput(snapshot,correctedDescriptor,'20261217_170000'),{runtimeVersion:'3.37.1'}));
});

test('branding profile preserves scoped parity definitions and maps without changing earlier runtime expectations',()=>{
  for(const width of NOVOSTI_WIDTHS){
    const snapshot=novostiFixture();snapshot.site.domain='www.novosti.rs';
    const config=brandingInput(snapshot,brandingDescriptor,'20261217_170000');
    const expected=publisherParityExpectations(config,{width,runtimeVersion:'3.37.3'});
    assert.deepEqual(expected,publisherParityExpectations(emptyWidthInput(snapshot,emptyWidthDescriptor,'20261217_170000'),{width,runtimeVersion:'3.37.2'}));
    assert.throws(()=>publisherParityExpectations(config,{runtimeVersion:'3.37.2'}),/generatorProfileId|ad-runtime-3\.37/);
  }
  const snapshot=novostiFixture();snapshot.site.domain='another.example.invalid';
  const expected=publisherParityExpectations(brandingInput(snapshot,brandingDescriptor,'20261217_170000'),{runtimeVersion:'3.37.3'});
  assert.equal(Object.hasOwn(expected,'novostiLayout'),false);
  assert.deepEqual(expected,publisherParityExpectations(emptyWidthInput(snapshot,emptyWidthDescriptor,'20261217_170000'),{runtimeVersion:'3.37.2'}));
});

test('generic publisher reference keeps all eight corrected saved maps instead of the historical fixture maps',()=>{
  const snapshot=novostiReferenceLayoutSnapshot(),expectedMaps=Object.fromEntries(snapshot.maps.map(map=>[map.name,JSON.parse(map.map_json)]));
  assert.equal(Object.keys(expectedMaps).length,8);
  assert.notDeepEqual(expectedMaps,normalized().core.sizeMapsRaw,'the new reference uses the corrected saved inventory');
  assert.deepEqual(expectedMaps.Billboard.map(row=>row.viewport[0]),[0,469,1024,1060]);
  for(const name of ['P','P5_P6','InText'])assert.deepEqual(expectedMaps[name].map(row=>row.viewport[0]),[0,336,469,1024]);
  const config=containerInput(snapshot,containerDescriptor,'20261217_170000');
  assert.deepEqual(config.core.sizeMapsRaw,expectedMaps);
  assert.equal(publisherParityExpectations(config,{runtimeVersion:'3.37.4'}).domIds.length,28);
});

test('CMP publisher parity retains current container eligibility and refuses its parent pin',()=>{
  const snapshot=novostiReferenceLayoutSnapshot();
  const current=cmpInput(snapshot,cmpDescriptor,'20261219_150000');
  const parent=containerInput(snapshot,containerDescriptor,'20261219_150000');
  for(const width of NOVOSTI_WIDTHS){
    assert.deepEqual(publisherParityExpectations(current,{width,runtimeVersion:'3.38.0'}),
      publisherParityExpectations(parent,{width,runtimeVersion:'3.37.4'}));
  }
  assert.throws(()=>publisherParityExpectations(current,{runtimeVersion:'3.37.4'}),/generatorProfileId|ad-runtime-3\.37\.4/);
});

test('exact 3.39 generated GAM profile keeps physical bindings, saved lazy delivery and generic empty-map eligibility',async()=>{
  const {snapshot,dom,lazyDom,path,lazyPath}=genericSnapshot(),pin=pinRuntime(combinedDescriptor,{allowPreview:true});
  const candidate=await buildArtifactCandidate({snapshot,pin,buildTimestamp:'20261219_150000'});
  const config=JSON.parse(new TextDecoder().decode(candidate.files['config.json']));
  assert.deepEqual(config.runtime,pin);assert.deepEqual(candidate.manifest.runtime,pin);
  const parent=containerInput(snapshot,containerDescriptor,'20261219_150000');
  for(const width of [390,1440,1600]){
    const expected=publisherParityExpectations(config,{width,runtimeVersion:'3.39.0'});
    assert.deepEqual(expected,publisherParityExpectations(parent,{width,runtimeVersion:'3.37.4'}));
    assert.deepEqual(expected.domIds,[dom,lazyDom]);
    assert.deepEqual(expected.units.map(unit=>unit.gamPath),[path,lazyPath]);
    assert.deepEqual(expected.eager,width<1600?[dom]:[]);
    assert.deepEqual(expected.containerLayout,{inactiveDomIds:width<1600?[]:[dom,lazyDom],definedDomIds:width<1600?[dom,lazyDom]:[]});
    assert.equal(Object.hasOwn(expected,'novostiLayout'),false);
  }
  assert.throws(()=>publisherParityExpectations(config,{runtimeVersion:'3.38.0'}),/generatorProfileId|ad-runtime-3\.38\.0/);
  assert.throws(()=>publisherParityExpectations(parent,{runtimeVersion:'3.39.0'}),/generatorProfileId|ad-runtime-3\.39\.0/);
  assert.throws(()=>publisherParityExpectations(config,{runtimeVersion:'3.39.1'}),/Unknown publisher parity runtime/);
});

for(const revenueProfile of [revenueDescriptor,stickyRevenueDescriptor])test(`exact ${revenueProfile.version} generated GAM profile keeps physical bindings, saved lazy delivery and generic empty-map eligibility`,async()=>{
  const {snapshot,dom,lazyDom,path,lazyPath}=genericSnapshot(),pin=pinRuntime(revenueProfile,{allowPreview:true});
  const candidate=await buildArtifactCandidate({snapshot,pin,buildTimestamp:'20261219_150000'});
  const config=JSON.parse(new TextDecoder().decode(candidate.files['config.json']));
  assert.deepEqual(config.runtime,pin);assert.deepEqual(candidate.manifest.runtime,pin);
  const parent=containerInput(snapshot,containerDescriptor,'20261219_150000');
  for(const width of [390,1440,1600]){
    const expected=publisherParityExpectations(config,{width,runtimeVersion:revenueProfile.version});
    assert.deepEqual(expected,publisherParityExpectations(parent,{width,runtimeVersion:'3.37.4'}));
    assert.deepEqual(expected.domIds,[dom,lazyDom]);
    assert.deepEqual(expected.units.map(unit=>unit.gamPath),[path,lazyPath]);
    assert.deepEqual(expected.eager,width<1600?[dom]:[]);
    assert.deepEqual(expected.containerLayout,{inactiveDomIds:width<1600?[]:[dom,lazyDom],definedDomIds:width<1600?[dom,lazyDom]:[]});
    assert.equal(Object.hasOwn(expected,'novostiLayout'),false);
  }
  assert.throws(()=>publisherParityExpectations(config,{runtimeVersion:'3.38.0'}),/generatorProfileId|ad-runtime-3\.38\.0/);
  assert.throws(()=>publisherParityExpectations(parent,{runtimeVersion:revenueProfile.version}),error=>error.code==='ERR_ASSERTION'&&error.actual==='ad-runtime-3.37.4'&&error.expected==='ad-runtime-'+revenueProfile.version);
  const otherVersion=revenueProfile.version==='3.40.0'?'3.40.1':'3.40.0';
  assert.throws(()=>publisherParityExpectations(config,{runtimeVersion:otherVersion}),error=>error.code==='ERR_ASSERTION'&&error.actual==='ad-runtime-'+revenueProfile.version&&error.expected==='ad-runtime-'+otherVersion);
  assert.throws(()=>publisherParityExpectations(config,{runtimeVersion:'3.40.2'}),/Unknown publisher parity runtime/);
});

test('saved BTF policy does not depend on a lazyAd HTML class, and scoped/unit overrides win',()=>{
  const config={core:{generatorProfileId:'ad-runtime-3.37.0',sizeMapsRaw:{},explicitUnits:[
    {id:'Billboard',type:'ATF',sizes:[[300,250]]},{id:'P1',type:'BTF',sizes:[[300,250]]}
  ]},options:{enablePrebid:false},publisherBindings:{Billboard:{gamPath:'/test/Billboard'},P1:{gamPath:'/test/P1'}},lazyRules:{}};
  assert.deepEqual(publisherParityExpectations(config).eager,['Billboard']);
  config.lazyRules={__DEFAULT__:{enabled:true},__BTF__:{enabled:false}};
  assert.deepEqual(publisherParityExpectations(config).eager,['P1']);
  config.lazyRules.P1={enabled:true};
  assert.deepEqual(publisherParityExpectations(config).eager,[]);
  config.lazyRules.Billboard={enabled:false};
  assert.deepEqual(publisherParityExpectations(config).eager,['Billboard']);
});

test('publisher parity metadata refuses an old runtime, demand, missing binding or map',()=>{
  for(const mutate of [config=>config.core.generatorProfileId='ad-runtime-3.30.3',
    config=>config.options.enablePrebid=true,config=>delete config.publisherBindings.Adhesion,
    config=>delete config.core.sizeMapsRaw.Sticky]){
    const config=normalized();mutate(config);
    assert.throws(()=>publisherParityExpectations(config));
  }
});

test('universal parity derives inactive definitions from saved sizes without publisher identities',()=>{
  const config={core:{generatorProfileId:'ad-runtime-3.37.4',sizeMapsRaw:{NoSizes:[{viewport:[0,0],sizes:[]}]},explicitUnits:[
    {id:'AnyVisible',type:'ATF',sizes:[[300,250]]},{id:'AnyInactive',type:'BTF',sizeMapName:'NoSizes'}]},options:{enablePrebid:false},
    publisherBindings:{AnyVisible:{gamPath:'/any/visible'},AnyInactive:{gamPath:'/any/inactive'}}};
  const expected=publisherParityExpectations(config,{runtimeVersion:'3.37.4'});
  assert.deepEqual(expected.containerLayout,{inactiveDomIds:['AnyInactive'],definedDomIds:['AnyVisible']});
  assert.equal(Object.hasOwn(expected,'novostiLayout'),false);assert.deepEqual(expected.eager,['AnyVisible']);
});
