import test,{describe} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {parse} from 'acorn';
import * as v140 from '../../worker/experiments/ab-loader-1.4.0.mjs';
import * as v141 from '../../worker/experiments/ab-loader-1.4.1.mjs';
import * as uncounted from '../../worker/experiments/ab-loader-1.2.0.mjs';
import {pageCountPage as createPage,pageCountingConfig,PAGE_COUNT_STAMP} from '../support/ab-page-count-page.mjs';
const registry=JSON.parse(readFileSync(new URL('../../worker/experiments/ab-loader-registry.json',import.meta.url),'utf8'));
const plain=v=>JSON.parse(JSON.stringify(v));

for (const L of [v140,v141]) describe('Counted loader '+L.AB_LOADER_VERSION,()=>{
const pageCountPage=(options={})=>createPage({L,...options});

test('new opt-in loader is pinned ES5 and uncounted packages make no receipt requests',()=>{
  parse(L.AB_LOADER_TEMPLATE,{ecmaVersion:5});
  assert.equal(createHash('sha256').update(L.AB_LOADER_TEMPLATE).digest('hex'),registry[L.AB_LOADER_VERSION].sha256);
  const p=pageCountPage({L:uncounted});assert.equal(p.load(),true);assert.equal(p.requests.length,0);
  assert.equal(p.state().loader,'1.2.0');
  for(const token of ['localStorage','sessionStorage','document.cookie','__tcfapi','__gpp','__uspapi','sendBeacon'])assert.equal(L.AB_LOADER_TEMPLATE.includes(token),false,token);
});

test('assignment send starts before arm request and before any runtime can succeed',async()=>{
  const p=pageCountPage({transport:'hang'});
  assert.deepEqual(p.order,['count-requested','arm-requested']);assert.equal(p.requests.length,1);
  assert.equal(p.requests[0].payload.assigned,'B');assert.equal(p.requests[0].payload.sequence,0);
  assert.equal(p.requests[0].payload.observations.executed,null);assert.equal(p.state().runtimeStarted,false);
  assert.equal(p.load(),true);assert.equal(p.state().runtimeStarted,true);assert.equal(p.counting().status,'sending');
});

test('payload and transport contain only fixed scoped fields with no credentials or referrer',()=>{
  const p=pageCountPage(),r=p.requests[0];
  assert.deepEqual(Object.keys(r.payload).sort(),['schemaVersion','collectionId','capability','pageId','assigned','assignedAt','sequence','observations'].sort());
  assert.equal(r.payload.assignedAt,PAGE_COUNT_STAMP);assert.match(r.payload.pageId,/^[a-f0-9]{32}$/);
  assert.equal(r.url,'https://tessera.example/api/ab-page-counts/collect');
  assert.equal(r.options.credentials,'omit');assert.equal(r.options.referrerPolicy,'no-referrer');assert.equal(r.options.mode,'cors');assert.equal(r.options.keepalive,true);
  assert.equal(r.options.headers['content-type'],'text/plain;charset=UTF-8');
  assert.equal('capability' in p.counting(),false);assert.equal('endpoint' in p.counting(),false);
});

test('normal outcome acknowledges one document and copied memory export remains separate',async()=>{
  const p=pageCountPage();p.load();await p.settle();
  assert.equal(p.counting().status,'acknowledged');assert.equal(p.counting().coverage,'unknown');assert.equal(p.counting().revenueReady,false);
  assert.equal(new Set(p.requests.map(r=>r.payload.pageId)).size,1);assert.equal(p.requests.at(-1).payload.observations.executed,'B');
  assert.equal(p.requests.at(-1).payload.observations.requestedB,true);assert.equal(p.requests.at(-1).payload.observations.fallback,false);
  const memory=p.measurement();assert.equal(memory.collection,'memory-only');assert.equal(memory.coverage,'unknown');assert.equal('pageCounting' in memory,false);
  memory.assignment.variant='A';assert.equal(p.measurement().assignment.variant,'B');
});

test('B to A fallback and definite load errors retain assigned B in cumulative receipts',async()=>{
  const p=pageCountPage();const b=p.scripts[0];p.error(b);assert.equal(p.scripts.length,2);assert.equal(p.load(),true);await p.settle();
  const row=p.requests.at(-1).payload;assert.equal(row.assigned,'B');assert.equal(row.observations.executed,'A');assert.equal(row.observations.fallback,true);assert.equal(row.observations.loadError,true);
  assert.equal(p.runtime(b),false);assert.equal(p.state().originalVariant,'B');
});

test('no successful runtime and no ad still retain the randomized document assignment',async()=>{
  const p=pageCountPage();p.error();p.error();await p.settle();const row=p.requests.at(-1).payload;
  assert.equal(row.assigned,'B');assert.equal(row.observations.executed,null);assert.equal(row.observations.terminalFailure,true);assert.equal(row.observations.loadError,true);
  assert.equal(p.counting().status,'acknowledged');assert.equal(p.state().runtimeStarted,false);
});

test('post-assignment targeting exclusion remains in its original received cohort',async()=>{
  const p=pageCountPage({existing:{VersionId:['foreign']}});p.load();await p.settle();const row=p.requests.at(-1).payload;
  assert.equal(row.assigned,'B');assert.equal(row.observations.excluded,true);assert.equal(row.observations.executed,'A');assert.equal(row.observations.fallback,true);
});

test('forced QA, pre-assignment conflict and unavailable randomness never send or install receipt listeners',()=>{
  for(const options of [{search:'?tessera_ab=B'},{crypto:false},{keywords:{VersionId:'foreign'}},{preexisting:true}]){
    const p=pageCountPage(options);p.advance(120000);assert.equal(p.requests.length,0);assert.equal((p.listeners.get('pagehide')??[]).length,0);
    assert.equal(p.measurement().assignment,null);
  }
});

test('pending GPT does not defer the assignment receipt and native startup still follows its old gate',async()=>{
  const p=pageCountPage({ready:false});assert.equal(p.requests.length,1);assert.equal(p.scripts.length,0);await p.settle();
  assert.equal(p.requests[0].payload.assigned,'B');assert.equal(p.state().status,'waiting-gpt');p.flush();assert.equal(p.scripts.length,1);assert.equal(p.load(),true);
});

test('duplicate insertion and BFCache return do not allocate a second received page',async()=>{
  const p=pageCountPage();p.load();await p.settle();const before=plain(p.requests.map(r=>r.payload));
  p.duplicate();p.duplicate();p.pagehide(true);p.pagehide(false);await p.settle();
  assert.deepEqual(plain(p.requests.map(r=>r.payload)),before);assert.equal(p.state().blockedDuplicateLoaders,2);assert.equal(p.scripts.length,1);
  assert.equal((p.listeners.get('pagehide')??[]).length,1);
});

test('wrong publisher origins and assignment windows send nothing without preventing ads',()=>{
  for(const options of [{origin:'https://foreign.example'},{stamp:PAGE_COUNT_STAMP-86400000},{stamp:PAGE_COUNT_STAMP+86400000}]){
    const p=pageCountPage(options);assert.equal(p.requests.length,0);assert.equal(p.load(),true);assert(['origin-mismatch','outside-window'].includes(p.counting().status));
  }
});

test('hung receipt requests are bounded at eight attempts and 120 seconds and never block ads',()=>{
  const p=pageCountPage({transport:'hang'});assert.equal(p.load(),true);p.advance(120000);
  assert.equal(p.requests.length,8);assert.equal(p.counting().status,'exhausted');assert.equal(p.state().executionArm,'B');
  assert.equal(new Set(p.requests.map(r=>r.payload.pageId)).size,1);assert.equal(new Set(p.requests.map(r=>r.payload.assignedAt)).size,1);
  assert.equal(p.timers.size,0);assert(p.requests.every(r=>r.options.signal.aborted));
});

test('an unconfirmed HTTP200 JSON response and a rejected request are not false acknowledgements',async()=>{
  for(const transport of ['html','reject','throw']){
    const p=pageCountPage({transport});p.load();await p.settle();assert.equal(p.counting().acknowledgedSequence,null);assert.equal(p.counting().status,'retrying');
    p.advance(120000);await p.settle();assert(p.requests.length<=8);assert.equal(p.counting().acknowledgedSequence,null);
  }
});

test('permanent intake rejection is visible and does not repeatedly hammer or stop the arm',async()=>{
  const p=pageCountPage({transport:'403'});p.load();await p.settle();p.advance(120000);await p.settle();
  assert.equal(p.requests.length,1);assert.equal(p.counting().status,'rejected');assert.equal(p.counting().lastError,'http-403');assert.equal(p.state().executionArm,'B');
});

test('new loader rejects malformed or incomplete counting config without weakening old schemas',()=>{
  const p=pageCountPage(),config=p.config;
  for(const change of [{pageCounting:null},{pageCounting:{...pageCountingConfig(),origins:['https://publisher.example/']}},{pageCounting:{...pageCountingConfig(),capability:'secret'}},{schema:'tessera-ab-loader-config-2'}])assert.throws(()=>L.renderAbLoader({...config,...change}));
  assert.throws(()=>L.renderAbLoader({...config,pageCounting:undefined}));
  assert.throws(()=>L.renderAbLoader({...config,pageCounting:pageCountingConfig({retention:{pageHours:48,dailyDays:90}})}));
});

test('throwing Window fetch getter stays unavailable without a timer or uncaught exception',()=>{
  const p=pageCountPage({transport:'hang'});Object.defineProperty(p.sandbox,'fetch',{get(){throw Error('extension blocked fetch');}});
  // First in-flight request times out; the next attempt reads the hostile getter.
  p.advance(3000);assert.equal(p.load(),true);p.advance(120000);
  assert.equal(p.requests.length,1);assert.equal(p.counting().status,'unavailable');assert.equal(p.timers.size,0);
});

});
