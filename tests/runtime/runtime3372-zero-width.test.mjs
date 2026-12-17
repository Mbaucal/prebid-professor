import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {zipSync} from 'fflate';
import {parse} from 'acorn';
import {descriptor} from '../../.generated/runtime-3372-manifest.mjs';
import {descriptor as previous} from '../../.generated/runtime-3371-manifest.mjs';
import {previewInput} from '../../worker/runtime-3372/snapshot.mjs';
import {previewInput as previousInput} from '../../worker/runtime-3371/snapshot.mjs';
import {runtime3372Source} from '../../scripts/prepare-runtime3372.mjs';
import {describeCandidate,saveDraftRelease,readDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
import {verifyDeliveryZip} from '../../worker/test-workspace/deployment-contract.mjs';
import {isolatedStore} from '../support/isolated-draft-store.mjs';
import {candidate3372,candidate3371} from '../../scripts/verify-runtime3372-zero-width.mjs';
import {zeroWidthSnapshot,NOVOSTI_UNITS,NOVOSTI_MAPS,NOVOSTI_STAMP} from '../support/novosti-zero-width3372.mjs';
const decode=bytes=>new TextDecoder().decode(bytes),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
let packagePromise;
const artifact=()=>packagePromise??=candidate3372();

test('target is the supplied28enabled positions/eightmaps with20refreshcap, no demand activation',()=>{
  const snapshot=zeroWidthSnapshot(),config=JSON.parse(snapshot.config.config_json);
  assert.equal(snapshot.units.length,28);assert(snapshot.units.every(row=>row.enabled===1));
  assert.equal(snapshot.units.filter(row=>row.type==='ATF').length,6);assert.equal(snapshot.units.filter(row=>row.type==='BTF').length,22);
  assert.equal(snapshot.maps.length,8);assert.deepEqual(new Set(snapshot.maps.map(map=>map.name)),new Set(Object.keys(NOVOSTI_MAPS)));
  assert.equal(snapshot.site.gam_path,'/34670701/novosti.rs/');assert.equal(config.enablePrebid,false);assert.deepEqual(snapshot.bidders,[]);
  const rules=Object.fromEntries(snapshot.rules.map(row=>[row.rule_key,JSON.parse(row.rule_json)]));
  assert.equal(rules.__DEFAULT__.refresh.minSeconds,30);assert.equal(rules.__DEFAULT__.refresh.minViewPct,60);assert.equal(rules.__DEFAULT__.refresh.maxRefreshes,20);
  assert.equal(rules.__BTF__.lazy.fetchMarginPx,500);assert.equal(rules.__BTF__.lazy.renderMarginPx,500);
  for(const code of ['Branding_Left','Branding_Right','Citulje_P1'])assert.equal(rules[code].refresh.enabled,false,code);
});

test('3372 is explicit, source-attested and never mutates the saved snapshot',async()=>{
  assert.equal(descriptor.id,'ad-runtime-3.37.2');assert.equal(descriptor.channel,'preview');
  const snapshot=zeroWidthSnapshot(),before=structuredClone(snapshot),input=previewInput(snapshot,descriptor,NOVOSTI_STAMP);
  assert.equal(input.novostiLayout.enabled,true);assert.deepEqual(snapshot,before);
  assert.equal((await runtime3372Source(process.cwd())).codeSha256,descriptor.codeSha256);
});

test('reference1pxselectors are emitted exactly without touching inherited height/Sticky styles',async()=>{
  const snapshot=zeroWidthSnapshot(),next=previewInput(snapshot,descriptor,NOVOSTI_STAMP),old=previousInput(snapshot,previous,NOVOSTI_STAMP);
  const reference=await readFile(new URL('../support/novosti-zero-width-reference3372/ugradjeni-stil.css.txt',import.meta.url),'utf8');
  assert.equal(next.novostiLayout.css.replace(/\r?\n/g,'').trim(),reference.replace(/\r?\n/g,'').trim());
  assert(next.conditionalCss.startsWith(old.conditionalCss),'All previous height reservations are retained byte for byte');
  assert.doesNotMatch(next.novostiLayout.css,/(?:^|[;{])\s*width\s*:|min-height|!important|Adhesion/);
  const [a,b]=await Promise.all([artifact(),candidate3371()]);assert.deepEqual(a.files['sticky.css'],b.files['sticky.css']);
});

for(const [name,change]of [
  ['anotherpublisher',s=>{s.site.domain='other.example.invalid';}],['lookalike-domain',s=>{s.site.domain='novosti.rs.example.invalid';}],
  ['otherGAMroot',s=>{s.site.gam_path='/123/novosti.rs/';}],['disabledcompatibility',s=>{const c=JSON.parse(s.config.config_json);c.runtimeControls.publisherCompatibility.enabled=false;s.config.config_json=JSON.stringify(c);}],
])test('Novosti layout rules do not affect '+name,async()=>{
  const snapshot=zeroWidthSnapshot();change(snapshot);
  const input=previewInput(snapshot,descriptor,NOVOSTI_STAMP),old=previousInput(snapshot,previous,NOVOSTI_STAMP);
  assert.deepEqual(input.novostiLayout,{enabled:false,css:''});assert.equal(input.conditionalCss,old.conditionalCss);
  const [a,b]=await Promise.all([candidate3372(snapshot),candidate3371(snapshot)]);
  assert.deepEqual(a.files['min-height.css'],b.files['min-height.css']);assert.deepEqual(a.files['sticky.css'],b.files['sticky.css']);
  assert.doesNotMatch(decode(a.files['ads.js']),/data-ad-novosti-zero-width/);
  assert.equal(decode(a.files['ads.js']).replaceAll('3.37.2','3.37.1'),decode(b.files['ads.js']),'Other publisher program is unchanged except its explicit version metadata');
});

test('savedsiteID does not narrow staging and www domain is supported',()=>{
  for(const domain of ['novosti.rs','www.novosti.rs'])assert.equal(previewInput(zeroWidthSnapshot({siteId:'test-stage',domain}),descriptor,NOVOSTI_STAMP).novostiLayout.enabled,true);
});

test('only active logical bindings receive mapped escaped selectors',()=>{
  const snapshot=zeroWidthSnapshot({units:['P1','Citulje_P1']}),config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.publisherCompatibility.units.P1={domId:'ad[header]'};snapshot.config.config_json=JSON.stringify(config);
  snapshot.units.find(unit=>unit.code==='Citulje_P1').enabled=0;
  const css=previewInput(snapshot,descriptor,NOVOSTI_STAMP).novostiLayout.css;
  assert.match(css,/\.bnr #ad\\\[header\\\]\.wrapperAd\{min-width:1px;/);assert.doesNotMatch(css,/Citulje|Billboard|Branding/);
});

test('both programs parse as ES2015 and all generated file hashes attest exact bytes',async()=>{
  const result=await artifact();
  for(const name of ['ads.js','ads.min.js'])parse(decode(result.files[name]),{ecmaVersion:2015});
  for(const [name,entry]of Object.entries(result.manifest.files))assert.equal(hash(result.files[name]),entry.sha256,name);
  const input=JSON.parse(decode(result.files['config.json']));assert.equal(input.publisherBindings.Adhesion.gamPath,'/34670701/novosti.rs/Sticky');
  assert.equal(input.publisherBindings.Citulje_P1.gamPath,'/34670701/citulje.novosti.rs/P1');assert.equal(input.publisherBindings.Citulje_P1.position,'citulje');
  assert.deepEqual(new Set(Object.values(input.publisherBindings).map(row=>row.code)),new Set(NOVOSTI_UNITS.map(row=>row.code)));
});

test('save/reopen/downloadZIP retains unedited programs, styles and28mapping rows',async(t)=>{
  const snapshot=zeroWidthSnapshot({siteId:'test-site'}),candidate=await candidate3372(snapshot),fixture=isolatedStore();t.after(()=>fixture.close());
  const saved=await saveDraftRelease(fixture.store,{siteId:'test-site',candidate,actor:'synthetic@example.invalid'});
  const reopened=await readDraftRelease(fixture.store,{siteId:'test-site',releaseId:saved.draft.id});assert(reopened);
  for(const [name,bytes]of Object.entries(candidate.files))assert.deepEqual(reopened.files[name],bytes,name);
  const described=await describeCandidate('test-site',candidate),delivery=await verifyDeliveryZip(zipSync(reopened.files),{siteId:'test-site',packageSha256:described.descriptor.packageSha256});
  assert.deepEqual(delivery.files['publisher-integration.csv'],candidate.files['publisher-integration.csv']);
  assert.equal(decode(delivery.files['publisher-integration.csv']).trim().split('\n').length,29);
  for(const name of ['ads.js','ads.min.js'])assert.deepEqual(delivery.files[name],candidate.files[name]);
});
