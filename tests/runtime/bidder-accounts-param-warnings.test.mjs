import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import baseWorker from '../../worker/index.ts';

// Saving bidder params stays allowed; the bidders API names params that the partner's Prebid 11.34.0 adapter
// (isBidRequestValid in vendor/prebid) rejects, so a partner that would never be called is visible before generating.
const site='audit-site',base=`https://param-warnings.invalid/api/publishers/${site}`;
const fixtures=[];test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
const setup=()=>{const f=adminAuditStore();fixtures.push(f);return f;};
const send=(f,path,method,body)=>baseWorker.fetch(new Request(base+path,{method,...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})}),f.env);
const list=async f=>{const response=await send(f,'/bidders','GET');assert.equal(response.status,200);return response.json();};
const checks=()=>import('../../shared/prebid-partners/param-checks.mjs');

test('a numeric PubMatic publisherId saves, and the bidders API warns that PubMatic is never called',async()=>{
 const f=setup();
 const saved=await send(f,'/bidders/audit-bidder','PATCH',{params:{publisherId:156209,adSlot:'slot@300x250'}});
 assert.equal(saved.status,200,await saved.clone().text());
 const savedBidder=(await saved.json()).bidder;
 assert.deepEqual(JSON.parse(f.sqlite.prepare("SELECT params_json FROM bidders WHERE id='audit-bidder'").get().params_json),{publisherId:156209,adSlot:'slot@300x250'});
 assert.equal(savedBidder.paramWarnings.length,1);
 assert.match(savedBidder.paramWarnings[0],/^PubMatic: publisherId must be a string in quotes, such as "156209"/);
 assert.match(savedBidder.paramWarnings[0],/drops PubMatic requests with a numeric publisherId/);
 const listed=(await list(f)).bidders.find(row=>row.id==='audit-bidder');
 assert.deepEqual(listed.paramWarnings,savedBidder.paramWarnings);
 const fixed=await send(f,'/bidders/audit-bidder','PATCH',{params:{publisherId:'156209',adSlot:'slot@300x250'}});
 assert.equal(fixed.status,200);
 assert.deepEqual((await fixed.json()).bidder.paramWarnings,[]);
});

test('per-unit overrides are checked with the base params they are merged onto',async()=>{
 const f=setup();
 const created=await send(f,'/bidders','POST',{bidder:'adf',params:{}});
 assert.equal(created.status,201,await created.clone().text());
 const id=(await created.json()).bidder.id;
 f.setPrebid(['adfBidAdapter','pubmaticBidAdapter','consentManagementTcf','tcfControl','currency']);
 const partial=await send(f,`/bidders/${id}/overrides`,'POST',{scopeType:'adunit',scopeKey:'P1',params:{inv:1234}});
 assert.equal(partial.status,201,await partial.clone().text());
 assert.deepEqual((await partial.json()).override.paramWarnings,['Adform (adf): needs mid, or inv together with mname.']);
 const complete=await send(f,`/bidders/${id}/overrides`,'POST',{scopeType:'device',scopeKey:'desktop',params:{mid:'1234567'}});
 assert.equal(complete.status,201);
 const bidder=(await list(f)).bidders.find(row=>row.id===id);
 // Base params are empty, so units without an override are skipped by design: no base warning.
 assert.deepEqual(bidder.paramWarnings,[]);
 // Overrides of other scopes stack on top at run time (device, slot, then ad unit). The desktop override may supply mid,
 // so the check stays quiet instead of guessing which devices or slots lack it.
 assert.deepEqual(bidder.overrides.map(row=>[row.scopeType,row.paramWarnings]),[['device',[]],['adunit',[]]]);
 // A Magnite base with a non-numeric account and no zone is flagged for units without an override.
 const magnite=await send(f,'/bidders','POST',{bidder:'magnite',params:{accountId:'acct',siteId:'123'}});
 assert.equal(magnite.status,201);
 const magniteWarnings=(await magnite.json()).bidder.paramWarnings;
 assert.ok(magniteWarnings.includes('Magnite: accountId must be a whole number, such as 12345.'),magniteWarnings.join('\n'));
 assert.ok(magniteWarnings.includes('Magnite: needs zoneId.'),magniteWarnings.join('\n'));
});

test('the bidders API lists adapter codes of the active Prebid build and names adapters it lacks',async()=>{
 const f=setup();
 let payload=await list(f);
 assert.deepEqual(payload.buildAdapterCodes,['pubmatic']);
 const rubicon=await send(f,'/bidders','POST',{bidder:'rubicon',params:{accountId:1,siteId:2,zoneId:3}});
 assert.equal(rubicon.status,201);
 const warnings=(await rubicon.json()).bidder.paramWarnings;
 assert.equal(warnings.length,1,warnings.join('\n'));
 assert.match(warnings[0],/^The active Prebid build has no rubiconBidAdapter\./);
 assert.match(warnings[0],/download a new build with the current prebid-config\.json, upload it and activate it/);
 assert.match(warnings[0],/Magnite's adapter code in the bundled Prebid 11 builds is magnite, not rubicon\./);
 f.setPrebid(['magniteBidAdapter','openxBidAdapter','pubmaticBidAdapter','rtbhouseBidAdapter','consentManagementTcf','currency']);
 payload=await list(f);
 assert.deepEqual(payload.buildAdapterCodes,['magnite','openx','pubmatic','rtbhouse']);
 // A disabled account is not required by the build check, so it is not flagged for the build either.
 const disabled=await send(f,'/bidders','POST',{bidder:'criteo',enabled:false,params:{networkId:4242}});
 assert.equal(disabled.status,201);
 assert.deepEqual((await disabled.json()).bidder.paramWarnings,[]);
 f.sqlite.prepare("UPDATE prebid_builds SET status='archived' WHERE publisher_id=?").run(site);
 payload=await list(f);
 assert.deepEqual(payload.buildAdapterCodes,[]);
 assert.deepEqual(payload.bidders.find(row=>row.bidder==='rubicon').paramWarnings,[]);
});

test('param checks follow the vendored adapters for common partners',async()=>{
 const {bidderParamWarnings}=await checks();
 const ok=(adapter,params)=>assert.deepEqual(bidderParamWarnings(adapter,params),[],`${adapter} ${JSON.stringify(params)}`);
 const warns=(adapter,params,pattern)=>{const found=bidderParamWarnings(adapter,params);assert.ok(found.some(text=>pattern.test(text)),`${adapter} ${JSON.stringify(params)}: ${found.join(' | ')}`);};
 ok('pubmatic',{publisherId:'156209',adSlot:'slot@300x250'});
 warns('pubmatic',{publisherId:'156209',adSlot:300250},/^PubMatic: adSlot must be a string/);
 warns('pubmatic',{adSlot:'slot'},/^PubMatic: needs publisherId/);
 ok('openx',{unit:'5550000',delDomain:'synthetic-d.openx.net'});
 ok('openx',{unit:'5550000',platform:'00000000-0000-0000-0000-000000000000'});
 warns('openx',{unit:'5550000'},/^OpenX: needs delDomain \(or platform\)/);
 warns('openx',{delDomain:'synthetic-d.openx.net'},/^OpenX: needs unit .*video and native requests/);
 ok('ix',{siteId:'123456'});ok('ix',{siteId:123456});
 warns('ix',{siteId:true},/^Index Exchange \(ix\): siteId must be a string or a number/);
 warns('ix',{},/^Index Exchange \(ix\): needs siteId/);
 ok('criteo',{networkId:4242});ok('criteo',{zoneId:1});
 warns('criteo',{publisherSubId:'x'},/^Criteo: needs networkId \(or zoneId\)/);
 ok('rtbhouse',{region:'prebid-eu',publisherId:'synthetic'});
 warns('rtbhouse',{region:'eu',publisherId:'synthetic'},/^RTB House: region must be prebid-eu, prebid-us or prebid-asia/);
 warns('rtbhouse',{region:'prebid-eu'},/^RTB House: needs publisherId/);
 ok('adf',{mid:'1234567'});ok('adf',{inv:1,mname:'synthetic'});
 ok('magnite',{accountId:1001,siteId:'2002',zoneId:3003});
 warns('magnite',{accountId:1001,siteId:'site',zoneId:3003},/^Magnite: siteId must be a whole number/);
 ok('smartadserver',{siteId:1,pageId:2,formatId:3});
 ok('smartadserver',{siteId:1,pageId:2,formatId:3,domain:'https://prg.smartadserver.com'});
 warns('smartadserver',{siteId:1,pageId:2,formatId:3,domain:'https://prg.smartadserver.com/'},/^Smart AdServer: domain must be an https origin/);
 warns('smartadserver',{siteId:1,pageId:2},/^Smart AdServer: needs formatId/);
 // Partners without a verified check produce no warning rather than a guess.
 ok('teads',{});ok('unknownpartner',{anything:1});
});
