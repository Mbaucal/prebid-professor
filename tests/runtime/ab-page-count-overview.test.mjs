import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {setup,fixtures,store,S,C} from '../support/ab-page-count-fixture.mjs';
import {OBSERVATION_ZERO} from '../support/ab-page-count-population.mjs';
import {pageCountTrend} from '../../src/measurement/page-count-trend.mjs';
import {verifiedPageCountDetail,verifiedPageCountListing} from '../../src/measurement/page-count-response.mjs';
after(()=>{for(const f of fixtures)f.close();});
const summary=f=>({id:f.record.id,testId:f.record.testId,zipSha256:f.record.bundle.zipSha256,name:'Saved counted package',createdAt:'2026-11-29T09:00:00.000Z'});
const row=(date,A,B)=>({date,A:{...C.emptyPageCountTotals(),received:A},B:{...C.emptyPageCountTotals(),received:B}});
function history(){return {supported:true,asOf:'2026-12-01T11:30:00.000Z',status:'active',coverage:'unknown',revenueReady:false,stoppedAt:null,notes:[],source:{site:'alpha',experimentId:'abx-'+'a'.repeat(64),versionId:'history'},collection:{id:'apc-'+'b'.repeat(64),timeZone:'Pacific/Auckland',startsAt:'2026-11-06T11:30:00.000Z',endsAt:'2026-12-05T11:30:00.000Z',origins:['https://alpha.example.invalid']},limits:{receivedPerDay:1000000,pageHours:24,dailyDays:90,saturatedDays:[]},outcomes:{A:{executedA:0,executedB:0,notObserved:212},B:{executedA:0,executedB:0,notObserved:328}},totals:{A:{...C.emptyPageCountTotals(),received:212},B:{...C.emptyPageCountTotals(),received:328}},days:[row('2026-12-02',12,5),row('2026-12-01',10,8),row('2026-11-29',7,9),row('2026-11-26',3,6),row('2026-11-25',80,100),row('2026-11-12',100,200)]};}

test('7/30 calendar days use server asOf and collection zone instead of lifetime totals',()=>{
 const h=history(),seven=pageCountTrend(h,7),month=pageCountTrend(h,30);
 assert.equal(seven.to,'2026-12-02');assert.equal(seven.from,'2026-11-26');assert.deepEqual(seven.totals,{A:32,B:28,total:60});assert.deepEqual(month.totals,{A:212,B:328,total:540});assert.equal(month.from,'2026-11-03');
 assert.equal(seven.observedDays,4);assert.equal(seven.gaps,3);assert.equal(seven.days.find(day=>day.date==='2026-11-30').total,null);assert.equal(seven.days.at(-1).partial,true);
 const before=structuredClone(h);pageCountTrend(h,7);assert.deepEqual(h,before);
});
test('DST transitions keep seven unique calendar dates',()=>{
 for(const [asOf,from,to] of [['2026-03-10T04:30:00.000Z','2026-03-04','2026-03-10'],['2026-11-02T05:30:00.000Z','2026-10-27','2026-11-02']]){const h=history();Object.assign(h,{asOf,days:[]});Object.assign(h.collection,{timeZone:'America/New_York',startsAt:'2026-01-01T00:00:00.000Z',endsAt:'2026-12-31T00:00:00.000Z'});const v=pageCountTrend(h,7);assert.equal(v.from,from);assert.equal(v.to,to);assert.equal(new Set(v.days.map(day=>day.date)).size,7);}
});
test('missing, unregistered, stopped and expired histories do not fabricate zero traffic',()=>{
 const h=history();assert.equal(pageCountTrend({...h,supported:false,status:'unsupported',collection:null},7),null);assert.equal(pageCountTrend({...h,status:'unregistered'},7),null);
 h.days=[];assert.deepEqual(pageCountTrend(h,7).totals,{A:null,B:null,total:null});
 h.status='stopped';h.stoppedAt='2026-11-28T11:00:00.000Z';assert.equal(pageCountTrend(h,7).days.at(-1).scope,'outside-window');
 h.asOf='2027-04-01T00:00:00.000Z';const v=pageCountTrend(h,30);assert(v.expiredHistory);assert(v.days.every(day=>day.total===null));
});
test('limits and partial boundaries remain visible; duplicate/invalid rows fail clearly',()=>{
 const h=history();h.limits.saturatedDays=['2026-11-29'];h.collection.startsAt='2026-11-25T12:30:00.000Z';const v=pageCountTrend(h,7);assert.deepEqual(v.limitedDays,['2026-11-29']);assert(v.days.find(day=>day.date==='2026-11-26').partial);
 assert.throws(()=>pageCountTrend(h,14),/7-day or 30-day/);
 for(const change of [v=>v.days.push(v.days[0]),v=>v.days[0].date='2026-99-00',v=>v.days[0].A.received=-1,v=>v.asOf='unknown']){const bad=structuredClone(h);change(bad);assert.throws(()=>pageCountTrend(bad,7));}
});
test('registered index is capability-free, site-scoped and never initializes pristine storage',async()=>{
 const empty=store();fixtures.push(empty);const fake={id:'abx-'+'a'.repeat(64),testId:'missing',zipSha256:'b'.repeat(64),name:'Saved package',createdAt:'2026-11-29T00:00:00.000Z'};
 const first=await S.readPageCountCollections(empty.env,{site:'qa-site',tests:[fake],now:0});assert.deepEqual(first.collections,[]);assert.equal(first.asOf,'1970-01-01T00:00:00.000Z');assert.equal(empty.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name GLOB 'abpc_*'").get().n,0);
 const f=await setup('overview'),start=f.logs.length,value=await S.readPageCountCollections(f.env,{site:f.site,tests:[summary(f)],now:f.now});assert.equal(value.collections.length,1);const item=value.collections[0];assert.equal(item.experimentId,f.record.id);assert.equal(item.versionId,f.record.testId);assert.equal(item.status,'active');assert.equal(item.timeZone,'Europe/Belgrade');assert(!JSON.stringify(value).includes('capability'));assert(!JSON.stringify(value).includes(f.config.capability));assert(f.logs.slice(start).every(entry=>!/^\s*(INSERT|UPDATE|DELETE|CREATE)/i.test(entry.sql)));
 assert.deepEqual((await S.readPageCountCollections(f.env,{site:'other-site',tests:[summary(f)],now:f.now})).collections,[]);assert.deepEqual((await S.readPageCountCollections(f.env,{site:f.site,tests:[],now:f.now})).collections,[]);assert.equal((await f.detail()).asOf,new Date(f.now).toISOString());await f.stop();assert.equal((await S.readPageCountCollections(f.env,{site:f.site,tests:[summary(f)],now:f.now})).collections[0].status,'stopped');
});
test('unavailable/schema/binding errors are not presented as an empty index',async()=>{
 await assert.rejects(S.readPageCountCollections({}, {site:'qa-site',tests:[],now:0}),e=>e.status===503);
 const f=await setup('overview_bad');await assert.rejects(S.readPageCountCollections(f.env,{site:f.site,tests:[{...summary(f),zipSha256:'f'.repeat(64)}],now:f.now}),e=>e.status===409);f.sqlite.exec('DROP INDEX abpc_daily_expiry');await assert.rejects(S.readPageCountCollections(f.env,{site:f.site,tests:[summary(f)],now:f.now}),e=>e.status===409);
 await assert.rejects(S.readPageCountCollections({DB:{prepare(){throw Error('Synthetic database unavailable');}}},{site:'qa-site',tests:[summary(f)],now:0}),/Synthetic database unavailable/);
});
test('real midnight end admission stays visible; post-end new admission is refused and updates retain day',async()=>{
 const f=await setup('end_boundary',{options:{startsAt:'2026-11-29T22:00:00.000Z',endsAt:'2026-11-29T23:00:00.000Z'}});f.now=Date.parse(f.options.endsAt);const payload=f.payload({id:'a1',assigned:'A'},{assignedAt:f.now-1});await f.receive(payload);let detail=await f.detail(),v=pageCountTrend(detail,7);assert.equal(detail.days[0].date,'2026-11-30');assert.equal(v.days.at(-1).total,1);assert(v.days.at(-1).partial);
 f.now+=60000;await assert.rejects(f.receive(f.payload({id:'a2',assigned:'A'},{assignedAt:payload.assignedAt})),e=>e.status===410);await f.receive({...payload,sequence:1,observations:{...OBSERVATION_ZERO,requestedA:true,executed:'A'}});detail=await f.detail();assert.equal(detail.status,'ended');assert.equal(detail.days[0].date,'2026-11-30');assert.equal(detail.days[0].A.executedA,1);assert.equal(pageCountTrend(detail,7).totals.total,1);
});
test('a receipt committed before midnight Stop remains visible; Stop-first adds no phantom row',async()=>{
 const options={startsAt:'2026-11-29T22:00:00.000Z',endsAt:'2026-12-01T23:00:00.000Z'},f=await setup('stop_before',{options});f.now=Date.parse('2026-11-29T23:00:00.000Z');await f.receive(f.payload({id:'b1',assigned:'B'},{assignedAt:f.now-1}));await f.stop();const v=pageCountTrend(await f.detail(),7);assert.equal(v.days.at(-1).total,1);assert.equal(v.days.at(-1).scope,'recorded');assert(v.days.at(-1).partial);
 const stopped=await setup('stop_after',{options});stopped.now=f.now;await stopped.stop();await assert.rejects(stopped.receive(stopped.payload()),e=>e.status===403);assert.equal(pageCountTrend(await stopped.detail(),7).totals.total,null);
});
test('response guards bind site/package and reject missing asOf or leaked index capability',()=>{
 const h=history(),scope={site:'alpha',experimentId:h.source.experimentId,collectionId:h.collection.id,versionId:'history'};assert(verifiedPageCountDetail(h,scope));assert(!verifiedPageCountDetail(h,{...scope,site:'beta'}));assert(!verifiedPageCountDetail({...h,asOf:undefined},scope));assert(!verifiedPageCountDetail(h,{...scope,collectionId:'apc-'+'c'.repeat(64)}));
 const listing={supported:true,site:'alpha',asOf:h.asOf,collections:[{id:h.collection.id,experimentId:h.source.experimentId,versionId:'history',name:'History',createdAt:h.asOf,timeZone:h.collection.timeZone,startsAt:h.collection.startsAt,endsAt:h.collection.endsAt,status:'active',stoppedAt:null}]};assert(verifiedPageCountListing(listing,'alpha'));assert(!verifiedPageCountListing(listing,'beta'));listing.collections[0].capability='secret';assert(!verifiedPageCountListing(listing,'alpha'));
});
