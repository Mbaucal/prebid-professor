import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {pinnedSources,verifySourcePins,sourcePinVersions,runStrictFeasibilityProbes} from '../../scripts/probe-bid-viewability-source.mjs';

for(const version of ['11.11.0','11.34.0']) {
  test(`${version}: exact small upstream source fixtures have the recorded pinned provenance`,()=>{
    assert(sourcePinVersions.includes(version));
    const pin=verifySourcePins(version,pinnedSources(version));
    assert.match(pin.commit,/^[a-f0-9]{40}$/);
    assert.equal(Object.keys(pin.files).length,3);
    for(const file of Object.values(pin.files))assert.match(file.sha256,/^[a-f0-9]{64}$/);
  });
  test(`${version}: a changed native module or tracker library is refused before evaluation`,()=>{
    for(const name of ['module','pixels','eventTrackers']) {
      const sources=pinnedSources(version);sources[name]+='\n// changed';
      assert.throws(()=>verifySourcePins(version,sources),/Pinned source hash mismatch/);
    }
  });
}

test('unknown version and missing source fail closed rather than treating another build as verified',()=>{
  assert.throws(()=>pinnedSources('11.35.0'),/Unknown audited/);
  assert.throws(()=>verifySourcePins('11.34.0',{}),/Missing pinned source/);
});

test('offline stock probes preserve the eight actual-source negative findings and explicitly decline production readiness',()=>{
  const script=fileURLToPath(new URL('../../scripts/probe-bid-viewability-source.mjs',import.meta.url));
  const output=execFileSync(process.execPath,[script],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:15000});
  const result=JSON.parse(output);
  assert.equal(result.status,'readiness-only');
  assert.equal(result.productionReady,false);
  assert.equal(result.runtimeChanged,false);
  assert.equal(result.upstreamPinVerification,undefined,'Default proof is offline.');
  assert.equal(result.stockSourceFindings.length,2);
  for(const report of result.stockSourceFindings) {
    assert.equal(report.cases.length,4);
    assert(report.cases[0].observed.some(x=>x.type==='bidViewable'&&x.adId==='old-A'));
    assert(report.cases[1].observed.some(x=>x.type==='bidViewable'&&x.adId==='past-prebid'));
    assert.equal(report.cases[2].afterTwoEnables,2);
    assert.equal(report.cases[2].afterDisable,2);
    assert.equal(report.cases[3].images,1);
    assert.equal(report.cases[3].scriptInsertions,1);
    assert(report.cases[3].observed.some(x=>x.type==='billing'));
    assert.match(report.scope,/not a compiled native build/);
  }
  assert.equal(result.strictFeasibility.productionReady,false);
  assert.equal(result.strictFeasibility.cases.length,14);
});

test('strict synthetic prototype enforces exact-current-render, policy, pixels and cleanup boundaries while retaining its evidence limits',()=>{
  const result=runStrictFeasibilityProbes();
  assert.equal(result.productionReady,false);
  assert.match(result.scope,/Synthetic feasibility/);
  assert.equal(result.cases.length,14);
  assert(result.cases.every(item=>item.result==='pass'));
  for(const concern of ['direct','ambiguous','late old native','mutated adId','current epoch','pixels truly OFF','disable','cached','null document']) {
    assert(result.cases.some(item=>item.name.includes(concern)),`Missing an executed boundary for ${concern}`);
  }
});
