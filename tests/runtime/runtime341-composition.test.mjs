import test from 'node:test';import assert from 'node:assert/strict';import {parse} from 'acorn';
import {descriptor341,STAMP341,checkedPrebid341} from '../support/runtime341-native-fixture.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';import {previewInput,compilationInput341,bindNativeVersion341} from '../../worker/runtime-341/snapshot.mjs';
import {compileRuntime341} from '../../worker/runtime-341/compiler.mjs';import {mintVerifiedBootstrap341} from '../../worker/runtime-341/native-bootstrap.mjs';import {createSdkLease341} from '../../worker/runtime-341/browser-sdk-lease.mjs';
import {createArtifactBuilder341} from '../../worker/runtime-341/artifact-candidate.mjs';import {pinRuntime} from '../../worker/runtime/version-pin.mjs';import {sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {describeCandidate,saveDraftRelease,readDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
import {publisherIntegrationCsv} from '../../shared/publisher-compatibility/package-profile.mjs';
import {isolatedStore} from '../support/isolated-draft-store.mjs';
const decode=x=>new TextDecoder().decode(x);
for(const mode of ['native','native-takeover','native-cache','extended-gam'])test('actual '+mode+' composes original native input and complete package without foreign identity rewriting',async t=>{
 const snapshot=bidCacheSite({takeOver:mode.includes('takeover')||mode==='extended-gam',cache:mode.includes('cache')?{enabled:true,maxBidAgeSeconds:60}:undefined}),config=JSON.parse(snapshot.config.config_json);
 snapshot.site.id='test-site';
 config.enablePrebid=mode!=='extended-gam';config.runtimeControls.publisherCompatibility={schemaVersion:1,enabled:true,units:{Billboard:{domId:'original-billboard',gamPath:'/999/kept/Original'},P1:{domId:'123'}},duplicateDomIds:'visible-only'};snapshot.config.config_json=JSON.stringify(config);const original=structuredClone(snapshot);
 const proof=config.enablePrebid?await checkedPrebid341(snapshot):null,input=previewInput(snapshot,descriptor341,STAMP341);let token;
 if(proof){bindNativeVersion341(input,proof.prebid.report.build.version);token=await mintVerifiedBootstrap341(input,proof.prebid,proof.requirements);}
 const compiled=compileRuntime341(input,token);parse(compiled.adsJs,{ecmaVersion:2015});assert(compiled.adsJs.includes('createReadiness341'));assert(compiled.adsJs.includes('adRefresh340'));assert(compiled.adsJs.includes('original-billboard'));assert(compiled.adsJs.includes('/999/kept/Original'));
 assert(compiled.adsJs.includes('function adLogicalUnit341(code)'));assert(compiled.adsJs.includes('code:row.nativeId'));assert.equal(compilationInput341(input).mode.projection,mode==='extended-gam'?'extended-gam':'native');
 const result=await createArtifactBuilder341(descriptor341)({snapshot,pin:pinRuntime(descriptor341,{allowPreview:true}),buildTimestamp:STAMP341,prebid:proof?.prebid??null});
 assert.deepEqual(snapshot,original);assert.equal(Object.keys(result.files).length,proof?13:11);assert.equal(!!result.files['prebid.js'],!!proof);assert.equal(!!result.files['deals-plan.json'],!!proof);
 const publicConfig=JSON.parse(decode(result.files['config.json']));assert.equal(publicConfig.core.generatorProfileId,descriptor341.id);assert.equal(publicConfig.options.enablePrebid,!!proof);assert.deepEqual(publicConfig.nativeBootstrap,result.manifest.nativeBootstrap);
 assert.equal(publicConfig.publisherBindings['original-billboard'].code,'Billboard');assert.equal(publicConfig.publisherBindings.Billboard,undefined);assert.equal(decode(result.files['publisher-integration.csv']),publisherIntegrationCsv(publicConfig.publisherBindings));
 assert((await describeCandidate(snapshot.site.id,result)).descriptor.releaseId.startsWith('builtin-draft-'));
 const store=isolatedStore();t.after(()=>store.close());store.sqlite.prepare('UPDATE publishers SET name=?,domain=?,gam_path=? WHERE id=?').run(snapshot.site.name,snapshot.site.domain,snapshot.site.gam_path,snapshot.site.id);
 const publishers=store.sqlite.prepare('SELECT * FROM publishers ORDER BY id').all(),configs=store.sqlite.prepare('SELECT * FROM publisher_configs').all();
 const saved=await saveDraftRelease(store.store,{siteId:snapshot.site.id,candidate:result,actor:'runtime341-fixture@example.invalid'}),opened=await readDraftRelease(store.store,{siteId:snapshot.site.id,releaseId:saved.draft.id});
 for(const[name,bytes]of Object.entries(result.files))assert.deepEqual(opened.files[name],bytes,name);assert.deepEqual(store.sqlite.prepare('SELECT * FROM publishers ORDER BY id').all(),publishers);assert.deepEqual(store.sqlite.prepare('SELECT * FROM publisher_configs').all(),configs);assert(store.log.puts.every(name=>!name.includes('/current/')&&!name.includes('/staging/')));
 if(!proof){assert.equal(publicConfig.countrySignal,null);assert(!decode(result.files['ads.js']).includes('createCountrySignal'));}
 for(const name of ['ads.js','ads.min.js']){const source=decode(result.files[name]);parse(source,{ecmaVersion:2015});assert.equal(source.includes(createSdkLease341.toString()),!!proof);assert(source.includes('ad-runtime-3.41.0'));}
 const html=decode(result.files['implementation.html']);assert(!html.includes('src="./prebid.js"'));assert(html.indexOf('src="./ads.min.js"')<html.indexOf('securepubads.g.doubleclick.net'));assert(html.includes('id="original-billboard"'));
 assert(decode(result.files['min-height.css']).includes('#original-billboard'));assert(decode(result.files['publisher-integration.csv']).includes('"Billboard","original-billboard","/999/kept/Original"'));
 for(const[name,row]of Object.entries(result.manifest.files)){assert.equal(result.files[name].byteLength,row.byteSize);assert.equal(await sha256(result.files[name]),row.sha256);}
});
test('native compilation cannot be authorized with cloned input or JSON descriptor',async()=>{
 const snapshot=bidCacheSite(),proof=await checkedPrebid341(snapshot);assert.throws(()=>compileRuntime341(proof.input),/opaque checked SDK token/);assert.throws(()=>compileRuntime341(proof.input,{}),/opaque checked SDK token/);assert.throws(()=>compileRuntime341(structuredClone(proof.input),{}),/validated snapshot/);
});
test('full native policies including approved standard feedback compile through exact checked SDK proof',async()=>{
 const {positionFixture}=await import('../support/position-runtime-fixture.mjs');const snapshot=positionFixture(true),config=JSON.parse(snapshot.config.config_json);
 config.prebidBidCache={enabled:true,maxBidAgeSeconds:60};config.adaptiveAuctionTimeout={enabled:true};config.userSync={syncEnabled:true,userIds:[{name:'sharedId'}]};
 Object.assign(config.runtimeControls,{floors:{enabled:true,currency:'USD',hardFloor:0.2,bidderFloors:{},rules:{}},dynamicFloors:{enabled:true,endpoint:'https://models.example.invalid/model.json'},bidViewability:{enabled:true,firePixels:false},keywordGate:{enabled:true,key:'category',values:['Promotion'],pauseRefresh:true},
 bidderRules:{schemaVersion:1,enabled:true,rules:[{id:'rule',name:'Rule',enabled:true,bidder:'pubmatic',positions:['Billboard'],countries:{mode:'include',values:['RS'],unknown:'skip'},devices:['desktop','tablet','mobile']}]},
 deals:{schemaVersion:1,entries:[{id:'deal',name:'Deal',bidder:'pubmatic',dealId:'12345',positions:['Billboard'],startsAt:'2026-12-01T00:00:00.000Z',endsAt:'2027-01-01T00:00:00.000Z',enabled:true,mode:'price'}]}});
 snapshot.config.config_json=JSON.stringify(config);const proof=await checkedPrebid341(snapshot,{sdkPath:'vendor/prebid/ad-viewability-11.34.0-1/prebid.js'});bindNativeVersion341(proof.input,proof.prebid.report.build.version);const token=await mintVerifiedBootstrap341(proof.input,proof.prebid,proof.requirements);
 const source=compileRuntime341(proof.input,token).adsJs;parse(source,{ecmaVersion:2015});assert(source.includes('createAdBidCache341'));assert(source.includes('_adViewability.defined(slot,slot.getSlotElementId())'));assert(source.includes('_adKeywordGate'));assert(source.includes('createDynamicFloorsController'));
});
test('pure native video and mixed video keep the real native rendering guard and native identity',async()=>{
 const snapshot=bidCacheSite({outstream:true}),proof=await checkedPrebid341(snapshot);bindNativeVersion341(proof.input,proof.prebid.report.build.version);const token=await mintVerifiedBootstrap341(proof.input,proof.prebid,proof.requirements);const source=compileRuntime341(proof.input,token).adsJs;
 parse(source,{ecmaVersion:2015});assert(source.includes('options.logicalCode(bid.adUnitCode)'));assert(source.includes('captured=options.bidContext(bid)'));assert(source.includes('slot=adSlotNative341(native)'));assert.equal(proof.input.outstream.units.P2.format,'outstream');
});
test('OFF keeps explicit GAM country rules with one optional lookup and no native SDK',async()=>{
 const {countryRulesFixture}=await import('../support/country-rules-fixture.mjs');const snapshot=countryRulesFixture(false),original=structuredClone(snapshot),input=previewInput(snapshot,descriptor341,STAMP341,{enabled:false},'test');assert.equal(compilationInput341(input).mode.projection,'extended-gam');assert.equal(input.conditionalUnits.P2.usesGeo,true);assert(input.countrySignal.endpoint.includes('-test.'));
 const output=compileRuntime341(input);assert(output.adsJs.includes('createCountrySignal'));assert(!output.adsJs.includes('createSdkLease341'));parse(output.adsJs,{ecmaVersion:2015});assert.deepEqual(snapshot,original);
});
test('public OFF video-only projection is genuinely inactive and ON restoration preserves the original saved inventory',async()=>{
 const snapshot=bidCacheSite({outstream:true});snapshot.units=snapshot.units.filter(unit=>unit.code==='P2');const config=JSON.parse(snapshot.config.config_json);config.runtimeControls.publisherCompatibility={schemaVersion:1,enabled:true,units:{P2:{domId:'authored-video',gamPath:'/999/original/video'}}};snapshot.config.config_json=JSON.stringify(config);
 const original=structuredClone(snapshot),enabled=previewInput(snapshot,descriptor341,STAMP341),off=structuredClone(snapshot),offConfig=JSON.parse(off.config.config_json);offConfig.enablePrebid=false;off.config.config_json=JSON.stringify(offConfig);
 const inactive=previewInput(off,descriptor341,STAMP341),mode=compilationInput341(inactive).mode;assert.deepEqual(mode,{schemaVersion:1,requestedPrebid:false,effectivePrebid:false,projection:'extended-gam',inactiveFormats:['P2']});assert.deepEqual(inactive.core.explicitUnits,[]);assert.equal(inactive.publisherBindings['authored-video'].code,'P2');assert.equal(compilationInput341(inactive).inactive,true);
 const candidate=await createArtifactBuilder341(descriptor341)({snapshot:off,pin:pinRuntime(descriptor341,{allowPreview:true}),buildTimestamp:STAMP341});assert.equal(Object.keys(candidate.files).length,11);assert(!candidate.files['prebid.js']);assert(!decode(candidate.files['implementation.html']).includes('gpt.js'));assert(!decode(candidate.files['ads.js']).includes('requestBids'));assert(!decode(candidate.files['ads.js']).includes('defineSlot'));assert.equal(candidate.manifest.nativeBootstrap,null);
 const restored=previewInput(snapshot,descriptor341,STAMP341);assert.deepEqual(restored,enabled);assert.deepEqual(snapshot,original);const proof=await checkedPrebid341(snapshot);bindNativeVersion341(proof.input,proof.prebid.report.build.version);const token=await mintVerifiedBootstrap341(proof.input,proof.prebid,proof.requirements);assert(compileRuntime341(proof.input,token).adsJs.includes('installOutstreamRenderGuard'));
});
test('OFF validates malformed retained format fields without requiring inactive SSP activation',()=>{
 const snapshot=bidCacheSite({outstream:true}),config=JSON.parse(snapshot.config.config_json);config.enablePrebid=false;config.runtimeControls.outstream.units.P2.partner.activationConfirmed=false;snapshot.bidders=[];snapshot.prebidBuilds=[];snapshot.config.config_json=JSON.stringify(config);assert(previewInput(snapshot,descriptor341,STAMP341));config.runtimeControls.outstream.units.P2.playerSize=[0,360];snapshot.config.config_json=JSON.stringify(config);assert.throws(()=>previewInput(snapshot,descriptor341,STAMP341),/player size/);
});
