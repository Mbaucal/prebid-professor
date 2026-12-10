import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';

const root=resolve(import.meta.dirname,'../..');
const vendor=resolve(root,'vendor/prebid/ad-viewability-11.34.0-1');
const nativeCases=['off','normal','missing','matched','matched-array','matched-refresh','warm-cache','late-match','late-refresh','late-reporting','resume-normal','pending-cmp','takeover','uncached','sticky-empty-resume'];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

test('keyword gate native fixture retains the checked upstream SDK and real adapters',async()=>{
  const receipt=JSON.parse(await readFile(resolve(vendor,'manifest.json'),'utf8'));
  const sdk=await readFile(resolve(vendor,'prebid.js'));
  assert.equal(receipt.sourceCommit,'195e0c6069928ed906bde550cb4e4183d1dc8474');
  assert.equal(receipt.buildSha256,'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc');
  assert.equal(sha(sdk),receipt.buildSha256);
  for(const module of ['openxBidAdapter','pubmaticBidAdapter','consentManagementTcf','schain'])assert(receipt.modules.includes(module));
  const patched=[...receipt.viewabilityPatches,...receipt.observerPatches].map(row=>row.name);
  assert(!patched.some(path=>/openx.*BidAdapter|pubmaticBidAdapter|consentManagement|schain/.test(path)));
});

test('exact readable/minified keyword rules run through native GPT and bidder wire',{
  skip:process.env.RUN_KEYWORD_GATE_NATIVE!=='1'?'Set RUN_KEYWORD_GATE_NATIVE=1 with Python Playwright/Chromium; all HTTP is locally intercepted.':false,
  timeout:240_000,
},async()=>{
  const folder=await mkdtemp(resolve(tmpdir(),'keyword-native-'));
  try{
    const fixtures=resolve(folder,'fixtures'),output=resolve(folder,'report.json');
    const prepared=spawnSync(process.execPath,[resolve(root,'scripts/prepare-keyword-gate-native-fixtures.mjs'),'--out',fixtures],
      {cwd:root,env:process.env,timeout:100_000,encoding:'utf8',maxBuffer:2*1024*1024});
    assert.equal(prepared.status,0,prepared.stdout+'\n'+prepared.stderr);
    const executed=spawnSync(process.env.PYTHON??'python3',[resolve(root,'scripts/verify-keyword-gate-native.py'),'--fixtures',fixtures,'--out',output],
      {cwd:root,env:process.env,timeout:130_000,encoding:'utf8',maxBuffer:4*1024*1024});
    assert.equal(executed.status,0,executed.stdout+'\n'+executed.stderr);
    const report=JSON.parse(await readFile(output,'utf8'));
    assert.equal(report.passed,true);
    assert.equal(report.networkPassThrough,0);
    assert.equal(report.productionReady,false);
    assert.equal(report.nativePrebid,'11.34.0');
    assert.equal(report.normalCountsEqual,true);
    assert.equal(report.cases.length,nativeCases.length*2);
    for(const program of ['ads.js','ads.min.js']){
      assert.deepEqual(report.cases.filter(row=>row.program===program).map(row=>row.name),nativeCases);
    }
    for(const row of report.cases){assert.equal(row.passed,true,row.name);assert(row.checks.every(check=>check.passed));}
  }finally{await rm(folder,{recursive:true,force:true});}
});
