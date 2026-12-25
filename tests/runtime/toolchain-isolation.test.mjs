import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {verifyIsolation,verifyOutputs,verifyHistoricalHistory,readReceipt} from '../../scripts/verify-toolchain-isolation.mjs';
const root=resolve(import.meta.dirname,'../..');
async function changed(path,run){const target=resolve(root,path),old=await readFile(target);try{await writeFile(target,Buffer.concat([old,Buffer.from('\nchanged\n')]));await run();}finally{await writeFile(target,old);}}
test('actual historical compiler closure and all fixed artifacts match receipt',async()=>{
 assert.equal((await verifyIsolation(root,{profile:'test'})).productionPackages,16);
 assert.equal((await verifyOutputs(root,{profile:'test'})).verifiedOutputs,66);
});
test('altered historical lock fails closed',async()=>changed('package-lock.json',()=>assert.rejects(verifyIsolation(root,{profile:'test'}),/Historical root lock changed/)));
test('altered installed historical compiler bytes fail closed',async()=>changed('node_modules/terser/dist/bundle.min.js',()=>assert.rejects(verifyIsolation(root,{profile:'test'}),/Historical dependency bytes differ/)));
test('altered esbuild platform executable fails closed',async()=>changed('tools/node_modules/@esbuild/linux-x64/bin/esbuild',()=>assert.rejects(verifyIsolation(root,{profile:'test'}),/Historical esbuild wrapper\/binary differs/)));
test('legacy root development packages cannot shadow isolated tools',async()=>{
 const path=resolve(root,'node_modules/unexpected-legacy-tool');await mkdir(path);
 try{await assert.rejects(verifyIsolation(root,{profile:'test'}),/Unexpected root package/);}finally{await rm(path,{recursive:true});}
});
test('altered generated artifact fails verification',async()=>changed('.generated/reference391.mjs',()=>assert.rejects(verifyOutputs(root,{profile:'test'}),/Historical generated output changed/)));

test('unexpected nested dependency cannot shadow the compiler closure',async()=>{
 const path=resolve(root,'node_modules/terser/node_modules');await mkdir(resolve(path,'acorn'),{recursive:true});
 try{await assert.rejects(verifyIsolation(root,{profile:'test'}),/Unexpected root package/);}finally{await rm(path,{recursive:true});}
});
for (const name of ['readiness','reporting']) {
 test(`signed ${name} preparer remains a guarded historical input`,async()=>changed(
  `scripts/prepare-${name}-runtime.mjs`,()=>assert.rejects(verifyIsolation(root,{profile:'test'}),/Historical source changed/)));
}

test('main profile cannot be accidentally used for the TEST source tree',async()=>{await assert.rejects(verifyIsolation(root,{profile:'main'}),/Wrong historical profile/);});
test('malformed TEST history still fails closed',async()=>changed('worker/runtime/runtime-releases.json',()=>assert.rejects(verifyIsolation(root,{profile:'test'}),/Historical runtime history changed/)));
test('the seven historical records and receipt stay immutable beneath the registered runtime versions',async()=>{
 const receipt=await readReceipt(root,'test'),baseline=await readFile(resolve(root,'tools/test-runtime-history.json'));
 const current=JSON.parse(await readFile(resolve(root,'worker/runtime/runtime-releases.json'))),old=JSON.parse(baseline);
 const added=[
  ["ad-runtime-3.41.4-preview.2", "3.41.4-preview.2"],
  ["ad-runtime-3.41.4", "3.41.4"],
  ["ad-runtime-3.41.3", "3.41.3"],
  ["ad-runtime-3.41.2", "3.41.2"],
  [
    "ad-runtime-3.41.1",
    "3.41.1"
  ],
  [
    "ad-runtime-3.41.0",
    "3.41.0"
  ],
  [
    "ad-runtime-3.40.1",
    "3.40.1"
  ],
  [
    "ad-runtime-3.40.0",
    "3.40.0"
  ],
  [
    "ad-runtime-3.39.0",
    "3.39.0"
  ],
  [
    "ad-runtime-3.38.2",
    "3.38.2"
  ],
  [
    "ad-runtime-3.38.1",
    "3.38.1"
  ],
  [
    "ad-runtime-3.38.0",
    "3.38.0"
  ],
  [
    "ad-runtime-3.37.4",
    "3.37.4"
  ],
  [
    "ad-runtime-3.37.3",
    "3.37.3"
  ],
  [
    "ad-runtime-3.37.2",
    "3.37.2"
  ],
  [
    "ad-runtime-3.37.1",
    "3.37.1"
  ],
  [
    "ad-runtime-3.37.0",
    "3.37.0"
  ],
  [
    "ad-runtime-3.30.4",
    "3.30.4"
  ],
  [
    "ad-runtime-3.30.3",
    "3.30.3"
  ],
  [
    "ad-runtime-3.30.2",
    "3.30.2"
  ],
  [
    "ad-runtime-3.30.1",
    "3.30.1"
  ],
  [
    "ad-runtime-3.35.4",
    "3.35.4"
  ],
  [
    "ad-runtime-3.35.3",
    "3.35.3"
  ],
  [
    "ad-runtime-3.35.2",
    "3.35.2"
  ],
  [
    "ad-runtime-3.35.1",
    "3.35.1"
  ],
  [
    "ad-runtime-3.35.0",
    "3.35.0"
  ],
  [
    "ad-runtime-3.34.1",
    "3.34.1"
  ],
  [
    "ad-runtime-3.34.0",
    "3.34.0"
  ],
  [
    "ad-runtime-3.33.0",
    "3.33.0"
  ],
  [
    "ad-runtime-3.32.0",
    "3.32.0"
  ],
  [
    "ad-runtime-3.31.0",
    "3.31.0"
  ],
  [
    "ad-runtime-3.30.0",
    "3.30.0"
  ],
  [
    "tessera-3.29.0",
    "3.29.0"
  ],
  [
    "tessera-3.28.0",
    "3.28.0"
  ],
  [
    "tessera-3.27.0",
    "3.27.0"
  ],
  [
    "tessera-3.26.0",
    "3.26.0"
  ],
  [
    "tessera-3.25.1",
    "3.25.1"
  ],
  [
    "tessera-3.25.0",
    "3.25.0"
  ],
  [
    "tessera-3.24.0",
    "3.24.0"
  ],
  [
    "tessera-3.22.2",
    "3.22.2"
  ],
  [
    "tessera-3.23.0",
    "3.23.0"
  ],
  [
    "tessera-3.22.1",
    "3.22.1"
  ],
  [
    "tessera-3.21.2",
    "3.21.2"
  ],
  [
    "tessera-3.21.1",
    "3.21.1"
  ],
  [
    "tessera-3.22.0",
    "3.22.0"
  ],
  [
    "tessera-3.21.0",
    "3.21.0"
  ],
  [
    "tessera-3.20.1",
    "3.20.1"
  ],
  [
    "tessera-3.19.1",
    "3.19.1"
  ],
  [
    "tessera-3.20.0",
    "3.20.0"
  ],
  [
    "tessera-3.19.0",
    "3.19.0"
  ],
  [
    "tessera-3.18.0",
    "3.18.0"
  ],
  [
    "tessera-3.17.0",
    "3.17.0"
  ],
  [
    "tessera-3.16.2",
    "3.16.2"
  ],
  [
    "tessera-3.16.1",
    "3.16.1"
  ],
  [
    "tessera-3.16.0",
    "3.16.0"
  ],
  [
    "tessera-revenue-preview-3",
    "3.16.0-revenue.preview.3"
  ],
  [
    "tessera-revenue-preview-2",
    "3.16.0-revenue.preview.2"
  ],
  [
    "tessera-revenue-preview-1",
    "3.16.0-revenue.preview.1"
  ]
];
 assert.equal(old.length,7);assert.equal(current.length,old.length+added.length);
 assert.deepEqual(current.slice(0,added.length).map(row=>[row.id,row.version]),added);
 assert.deepEqual(current.slice(added.length),old);
 verifyHistoricalHistory(JSON.stringify(current),baseline,receipt);
 for(const change of [
  rows=>{rows.at(-1).title+=' changed';},
  rows=>{rows.pop();},
  rows=>{[rows[added.length],rows[added.length+1]]=[rows[added.length+1],rows[added.length]];},
  rows=>{rows.push(rows.shift());},
  rows=>{rows.unshift({...rows[1],id:'duplicate-version',codeSha256:'a'.repeat(64)});},
 ]){const rows=structuredClone(current);change(rows);assert.throws(()=>verifyHistoricalHistory(JSON.stringify(rows),baseline,receipt),/Historical runtime history changed/);}
 assert.throws(()=>verifyHistoricalHistory(JSON.stringify(current),Buffer.concat([baseline,Buffer.from('\n')]),receipt),/Historical runtime history baseline changed/);
});
test('signed 3.15 demand preparer remains guarded',async()=>changed('scripts/prepare-demand-runtime.mjs',()=>assert.rejects(verifyIsolation(root,{profile:'test'}),/Historical source changed/)));
