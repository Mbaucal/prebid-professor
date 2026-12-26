import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import baseWorker from '../../worker/index.ts';

// Prebid bidder codes are case-sensitive and may start with a digit (yahooAds, 33across). Saved bidder accounts,
// the build check and released generators accept only lower-case codes that start with a letter
// (shared/bidder-accounts/settings.mjs and modules.mjs are frozen). Such a code is refused with its reason
// instead of being lower-cased into an adapter name Prebid does not have.
const site='audit-site',base=`https://bidder-code.invalid/api/publishers/${site}`;
const fixtures=[];test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
const setup=()=>{const f=adminAuditStore();fixtures.push(f);return f;};
const send=(f,path,method,body)=>baseWorker.fetch(new Request(base+path,{method,...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})}),f.env);
const codes=f=>f.sqlite.prepare('SELECT bidder FROM bidders WHERE publisher_id=? ORDER BY bidder').all(site).map(row=>row.bidder);
const details=async response=>{const body=await response.json();return [body.error,...[body.details].flat()].filter(Boolean).join(' ');};

test('camelCase Prebid code is refused with the case-sensitive reason, not saved lower-cased',async()=>{
 const f=setup();
 const response=await send(f,'/bidders','POST',{bidder:'yahooAds',params:{dcn:'synthetic',pos:'synthetic'}});
 assert.equal(response.status,422);
 const text=await details(response);
 assert.match(text,/Bidder code "yahooAds" has upper-case letters/);
 assert.match(text,/case-sensitive \(adapter yahooAdsBidAdapter\)/);
 assert.match(text,/saving "yahooads" would never call that adapter/);
 assert.deepEqual(codes(f),['pubmatic']);
});

test('digit-leading Prebid code is refused with the leading-digit reason',async()=>{
 const f=setup();
 const response=await send(f,'/bidders','POST',{bidder:'33across',params:{siteId:'synthetic'}});
 assert.equal(response.status,422);
 const text=await details(response);
 assert.match(text,/Bidder code "33across" starts with a digit/);
 assert.match(text,/adapter 33acrossBidAdapter/);
 assert.deepEqual(codes(f),['pubmatic']);
});

test('a camelCase base adapter for an alias account is refused with the same reason',async()=>{
 const f=setup();
 const response=await send(f,'/bidders','POST',{bidder:'yahoo_agency',baseAdapter:'yahooAds',params:{dcn:'synthetic',pos:'synthetic'}});
 assert.equal(response.status,422);
 assert.match(await details(response),/Base adapter "yahooAds" has upper-case letters.*yahooAdsBidAdapter/);
 assert.deepEqual(codes(f),['pubmatic']);
});

test('lower-case codes save as typed and existing saved lower-case bidders keep working',async()=>{
 const f=setup();
 const created=await send(f,'/bidders','POST',{bidder:'appnexus',params:{placementId:13144370}});
 assert.equal(created.status,201,await created.clone().text());
 assert.equal((await created.json()).bidder.bidder,'appnexus');
 // The saved fixture bidder: params-only and same-name updates stay accepted.
 let updated=await send(f,'/bidders/audit-bidder','PATCH',{params:{publisherId:'156209',adSlot:'slot@300x250'}});
 assert.equal(updated.status,200,await updated.clone().text());
 updated=await send(f,'/bidders/audit-bidder','PATCH',{bidder:'pubmatic',enabled:true});
 assert.equal(updated.status,200,await updated.clone().text());
 const renamed=await send(f,'/bidders/audit-bidder','PATCH',{bidder:'PubMatic'});
 assert.equal(renamed.status,422);
 assert.match(await details(renamed),/Bidder code "PubMatic" has upper-case letters/);
 const duplicated=await send(f,'/bidders/audit-bidder/duplicate','POST',{bidder:'OpenX'});
 assert.equal(duplicated.status,422);
 assert.match(await details(duplicated),/Bidder code "OpenX" has upper-case letters/);
 const listed=await send(f,'/bidders','GET');
 assert.equal(listed.status,200);
 assert.deepEqual((await listed.json()).bidders.map(row=>row.bidder),['appnexus','pubmatic']);
 assert.deepEqual(codes(f),['appnexus','pubmatic']);
});

test('bidder CSV import names the same problem instead of lower-casing the code',async()=>{
 const f=setup();
 const response=await send(f,'/imports/preview','POST',{kind:'bidders',csv:'bidder,params\nyahooAds,"{""dcn"":""x"",""pos"":""y""}"\n33across,"{""siteId"":""z""}"\nappnexus,"{""placementId"":1}"\n'});
 assert.equal(response.status,200,await response.clone().text());
 const rows=(await response.json()).preview.rows;
 const byRow=Object.fromEntries(rows.map(row=>[row.rowNumber,row]));
 const errors=row=>row.errors.join(' ');
 assert.equal(rows.length,3);
 assert.equal(rows[0].status,'error');assert.match(errors(rows[0]),/Bidder code "yahooAds" has upper-case letters/);
 assert.equal(rows[1].status,'error');assert.match(errors(rows[1]),/Bidder code "33across" starts with a digit/);
 assert.equal(rows[2].status,'create');assert.equal(rows[2].key,'appnexus');
 assert.ok(byRow);
});

test('bidder override CSV names the same problem instead of lower-casing the code or creating a lower-cased base bidder',async()=>{
 const f=setup();
 const overrides=()=>f.sqlite.prepare('SELECT bidder FROM bidder_overrides WHERE publisher_id=? ORDER BY bidder').all(site).map(row=>row.bidder);
 const csv='bidder,scopeType,scopeKey,params\nyahooAds,device,desktop,"{""dcn"":""x"",""pos"":""y""}"\n33across,device,mobile,"{""siteId"":""z""}"\nPubMatic,device,desktop,"{""adSlot"":""s""}"\npubmatic,device,mobile,"{""adSlot"":""t""}"\n';
 const response=await send(f,'/imports/preview','POST',{kind:'bidder-overrides',csv});
 assert.equal(response.status,200,await response.clone().text());
 const rows=(await response.json()).preview.rows,errors=row=>row.errors.join(' ');
 assert.equal(rows.length,4);
 assert.equal(rows[0].status,'error');assert.match(errors(rows[0]),/Bidder code "yahooAds" has upper-case letters.*yahooAdsBidAdapter/);
 assert.equal(rows[1].status,'error');assert.match(errors(rows[1]),/Bidder code "33across" starts with a digit/);
 // An existing saved bidder is matched exactly, as in the bidder CSV and the API, not through lower-casing.
 assert.equal(rows[2].status,'error');assert.match(errors(rows[2]),/Bidder code "PubMatic" has upper-case letters/);
 assert.equal(rows[3].status,'create');assert.equal(rows[3].key,'pubmatic|device|mobile');assert.equal(rows[3].data.createBaseBidder,false);
 assert.ok(rows.every(row=>row.key!=='yahooads|device|desktop'&&row.data?.bidder!=='yahooads'));
 // On its own, the camelCase row neither creates a lower-cased base bidder nor an override.
 const applied=await send(f,'/imports/apply','POST',{kind:'bidder-overrides',csv:'bidder,scopeType,scopeKey,params\nyahooAds,device,desktop,"{""dcn"":""x"",""pos"":""y""}"\n'});
 assert.equal(applied.status,422);
 assert.deepEqual(codes(f),['pubmatic']);
 assert.deepEqual(overrides(f),[]);
 const valid=await send(f,'/imports/apply','POST',{kind:'bidder-overrides',csv:'bidder,scopeType,scopeKey,params\npubmatic,device,mobile,"{""adSlot"":""t""}"\n'});
 assert.equal(valid.status,200,await valid.clone().text());
 assert.deepEqual(overrides(f),['pubmatic']);
});

test('the CSV import panel describes bidder codes as they are saved, and its bidder templates import without code errors',async()=>{
 const panel=readFileSync(new URL('../../src/components/BulkImportPanel.tsx',import.meta.url),'utf8');
 const section=kind=>panel.match(new RegExp(`\\n  '?${kind}'?: \\{[\\s\\S]*?csv: \`([^\`]*)\`,\\s*tips: \\[([\\s\\S]*?)\\],`));
 const bidders=section('bidders'),overrides=section('bidder-overrides');
 assert.ok(bidders&&overrides);
 for(const [,,tips] of [bidders,overrides]){
  assert.doesNotMatch(tips,/normali[sz]ed to lower-?case/i);
  assert.match(tips,/yahooAds or 33across is refused with the reason, never lower-cased/);
 }
 const f=setup();
 for(const [kind,[,csv]] of [['bidders',bidders],['bidder-overrides',overrides]]){
  const response=await send(f,'/imports/preview','POST',{kind,csv});
  assert.equal(response.status,200,await response.clone().text());
  const rows=(await response.json()).preview.rows;
  assert.ok(rows.length>0);
  assert.deepEqual(rows.flatMap(row=>row.errors.filter(error=>/Bidder code/.test(error))),[],kind);
 }
});
