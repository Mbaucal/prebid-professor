// Independent real-SQLite fixture and fixed population, retained from QA.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {CASES,EXPECTED_TOTALS,EXPECTED_OUTCOMES,OBSERVATION_ZERO,receipt} from './ab-page-count-population.mjs';
import * as S from '../../worker/experiments/ab-page-count-store.mjs';
import * as C from '../../worker/experiments/ab-page-count-contracts.mjs';
export {S,C};
const hash=v=>createHash('sha256').update(typeof v==='string'||v instanceof Uint8Array?v:JSON.stringify(v)).digest('hex');
export function store(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
 const logs=[],faults={beforeBatch:null,afterCommit:null,queryIndex:null};
 function exec(sql,args=[]){logs.push({sql,args});const q=sqlite.prepare(sql);if(q.columns().length){const results=q.all(...args);return{success:true,results,meta:{changes:0}};}const info=q.run(...args);return{success:true,results:[],meta:{changes:Number(info.changes)}};}
 const db={withSession(){return db;},prepare(sql){const p=args=>({sql,args,bind(...args){return p(args);},async first(){await Promise.resolve();return exec(sql,args).results[0]??null;},async all(){await Promise.resolve();return exec(sql,args);},async run(){await Promise.resolve();return exec(sql,args);}});return p([]);},async batch(qs){await Promise.resolve();if(faults.beforeBatch)await faults.beforeBatch(qs);sqlite.exec('BEGIN IMMEDIATE');let out;try{out=qs.map((q,i)=>{if(faults.queryIndex===i)throw Error('QA failure before statement '+i);return exec(q.sql,q.args);});sqlite.exec('COMMIT');}catch(e){sqlite.exec('ROLLBACK');throw e;}if(faults.afterCommit)faults.afterCommit(qs);return out;}};
 return{sqlite,db,env:{DB:db},logs,faults,close(){sqlite.close();}};
}
export const fixtures=[];export async function setup(label,settings={}){
 const f=store();fixtures.push(f);f.now=Date.parse('2026-11-29T10:00:00.000Z');f.origin='https://page.example.invalid';
 const bytes=new TextEncoder(),site='qa-site',a={release:{id:'builtin-release-'+'a'.repeat(64)},files:{'ads.min.js':bytes.encode('/*synthetic A*/'),'manifest.json':bytes.encode(JSON.stringify({siteId:site}))}},b={release:{id:'builtin-release-'+'b'.repeat(64)},files:{'ads.min.js':bytes.encode('/*synthetic B*/'),'manifest.json':bytes.encode(JSON.stringify({siteId:site}))}};
 const provider=S.createPageCountingProvider({env:f.env,site,endpoint:'https://control.example.invalid'+C.PAGE_COUNT_ENDPOINT,actor:{email:'qa@example.invalid'},domain:'page.example.invalid',now:()=>f.now});
 const opts={population:'all-assigned-v1',timeZone:settings.timeZone??'Europe/Belgrade',allowedOrigins:[f.origin],startsAt:new Date(f.now-3600000).toISOString(),endsAt:new Date(f.now+2*86400000).toISOString(),...settings.options};
 f.config=await provider.prepare({site,testId:'qa_'+label,a,b,options:opts});
 f.record={id:'abx-'+hash(label),site,testId:'qa_'+label,trafficBPercent:50,loader:settings.loader??{version:'1.4.0',sha256:'c'.repeat(64)},arms:{A:{release:a.release.id,sha256:hash('/*synthetic A*/')},B:{release:b.release.id,sha256:hash('/*synthetic B*/')}},prebid:null,bundle:{zipSha256:'d'.repeat(64)},pageCounting:f.config};f.digest=hash(JSON.stringify(f.record,null,2)+'\n');
 f.site=site;f.provider=provider;f.options=opts;f.a=a;f.b=b;f.readVersion=async id=>id===a.release.id?a:id===b.release.id?b:null;
 await provider.register({record:f.record,recordSha256:f.digest});
 f.receive=(value,opts={})=>S.receivePageCount(f.env,value,{origin:f.origin,now:f.now,...opts});
 f.detail=()=>S.readPageCounts(f.env,{site,record:f.record,recordSha256:f.digest,now:f.now});
 f.stop=(confirmId=f.config.id)=>S.stopPageCounts(f.env,{site,record:f.record,recordSha256:f.digest,confirmId,now:f.now});
 f.payload=(p=CASES[0],opts={})=>receipt(f.config,p,{assignedAt:f.now,...opts});
 return f;
}

// Local conditional R2 double for stop-marker durability; never a hosted bucket.
export function stopBucket(){
 const objects=new Map(),faults={afterPut:null,beforePut:false,read:false};
 const bucket={async get(key){if(faults.read)throw Error('QA R2 read unavailable');const row=objects.get(key);if(!row)return null;const bytes=row.bytes.slice();return{size:bytes.length,customMetadata:{...row.meta},async arrayBuffer(){return bytes.buffer;}};},async put(key,value,options){assert.equal(options.onlyIf.get('If-None-Match'),'*');if(faults.beforePut)throw Error('QA R2 unavailable before write');if(objects.has(key))return null;const bytes=new Uint8Array(value).slice();assert.equal(hash(bytes),options.sha256);objects.set(key,{bytes,meta:{...options.customMetadata}});if(faults.afterPut)faults.afterPut();return{key};}};
 return{bucket,objects,faults};
}
