import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeCatalog,previewInput,buildArtifactCandidate,prebidRequirementsForRuntime} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate,hasPublisherIntegration} from '../../worker/runtime/draft-release-store.mjs';
import {novostiFixture,NOVOSTI_STAMP} from '../support/novosti-compatibility-fixture.mjs';

for(const version of ['3.37.0','3.37.1','3.37.2','3.37.3'])test(`catalog, exact pin and package storage retain explicit publisher ${version}`,async()=>{
  const descriptor=runtimeCatalog.find(row=>row.id===`ad-runtime-${version}`&&row.version===version);
  assert(descriptor,'All publisher profiles must stay explicitly selectable');
  assert.equal(descriptor.channel,'preview');
  const snapshot=novostiFixture(),before=structuredClone(snapshot),pin=pinRuntime(descriptor,{allowPreview:true});
  const input=previewInput(snapshot,descriptor,NOVOSTI_STAMP);
  assert.equal(input.core.generatorProfileId,descriptor.id);
  assert.deepEqual(prebidRequirementsForRuntime(input,JSON.parse(snapshot.config.config_json)),{required:false,modules:[],issues:[]});
  const candidate=await buildArtifactCandidate({snapshot,pin,buildTimestamp:NOVOSTI_STAMP});
  assert.equal(candidate.manifest.runtime.runtimeId,descriptor.id);
  assert.equal(candidate.manifest.runtime.runtimeVersion,version);
  assert.equal(candidate.manifest.runtime.runtimeSha256,descriptor.codeSha256);
  assert(candidate.files['publisher-integration.csv']);
  const stored=await describeCandidate(snapshot.site.id,candidate);
  assert.deepEqual(stored.descriptor.runtime,candidate.manifest.runtime);
  assert.deepEqual(stored.files['publisher-integration.csv'],candidate.files['publisher-integration.csv']);
  assert.deepEqual(snapshot,before,'Selecting or packaging any version cannot rewrite publisher settings');
  assert.deepEqual(pin,pinRuntime(descriptor,{allowPreview:true}),'No implicit patch upgrade of the exact selected pin');
});

test('publisher package inventory requires an exact registered version pair and capability',()=>{
  for(const version of ['3.37.0','3.37.1','3.37.2','3.37.3']){
    const pin={runtimeId:`ad-runtime-${version}`,runtimeVersion:version,capabilities:['publisher-compatibility']};
    assert.equal(hasPublisherIntegration(pin),true);
    for(const changed of [{runtimeId:'other'},{runtimeVersion:version==='3.37.0'?'3.37.1':'3.37.0'},
      {runtimeVersion:'3.37.4'},{capabilities:[]}])assert.equal(hasPublisherIntegration({...pin,...changed}),false);
  }
});
