import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {gzipSync,gunzipSync} from 'node:zlib';
import test from 'node:test';

const root=resolve(import.meta.dirname,'../..');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const pins={
  'gpt.js':'191a966badfa74f0064003bc3949bc949396ebc8c774474286cc1038cb2ac8fb',
  'pubads_impl.js':'9668d31c0c7eea2594ca5c81dba40fe7834299412308a56ccbd6ec499f687c10'
};

test('managed display native QA retains the reviewed real GPT files',async()=>{
  const folder=resolve(root,'vendor/gpt/m202611120201');
  const manifest=JSON.parse(await readFile(resolve(folder,'manifest.json'),'utf8'));
  assert.equal(manifest.kind,'offline-native-gpt-qa-fixture');
  assert.deepEqual(Object.fromEntries(manifest.files.map(row=>[row.file,row.sha256])),pins);
  for(const row of manifest.files){
    const bytes=await readFile(resolve(folder,row.file));
    assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),pins[row.file]);
  }
});

test('native fixture validation rejects changed generated bodies and descriptor hashes before execution',async()=>{
  const folder=await mkdtemp(resolve(tmpdir(),'managed-native-identity-'));
  try{
    const fixtures=resolve(folder,'fixtures');
    const args=[resolve(root,'scripts/prepare-managed-display-native-fixtures.mjs'),'--out',fixtures];
    if(process.env.MANAGED_DISPLAY_COMPILER)args.push('--compiler',process.env.MANAGED_DISPLAY_COMPILER);
    if(process.env.MANAGED_DISPLAY_ALLOW_UNREGISTERED==='1')args.push('--allow-unregistered');
    const prepared=spawnSync(process.execPath,args,{cwd:root,env:process.env,timeout:100_000,encoding:'utf8',maxBuffer:2*1024*1024});
    assert.equal(prepared.status,0,prepared.stdout+'\n'+prepared.stderr);
    const validate=()=>spawnSync(process.env.PYTHON??'python3',
      [resolve(root,'scripts/verify-managed-display-native.py'),'--fixtures',fixtures,'--validate-only'],
      {cwd:root,env:process.env,timeout:10_000,encoding:'utf8',maxBuffer:2*1024*1024});
    const original=validate();assert.equal(original.status,0,original.stdout+'\n'+original.stderr);
    const programPath=resolve(fixtures,'ads.js.gz'),program=await readFile(programPath);
    await writeFile(programPath,gzipSync(Buffer.concat([gunzipSync(program),Buffer.from('\n/* changed */')])));
    const changedBody=validate();assert.notEqual(changedBody.status,0);assert.match(changedBody.stderr,/Fixture byte identity changed: ads\.js/);
    await writeFile(programPath,program);
    const manifestPath=resolve(fixtures,'manifest.json'),manifest=JSON.parse(await readFile(manifestPath,'utf8'));
    manifest.packages[0].sha256='0'.repeat(64);await writeFile(manifestPath,JSON.stringify(manifest));
    const changedDescriptor=validate();assert.notEqual(changedDescriptor.status,0);assert.match(changedDescriptor.stderr,/descriptor SHA differs/);
  }finally{await rm(folder,{recursive:true,force:true});}
});
