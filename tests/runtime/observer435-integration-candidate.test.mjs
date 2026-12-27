import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,copyFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {observer435IntegrationCandidate} from '../../scripts/observer435-integration-candidate.mjs';
import {observer435Sha as sha} from '../../scripts/observer435-patch.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const shipped=resolve(root,'vendor/prebid/observer-lifecycle-11.34.0-tessera-1');
const files=['manifest.json','prebid-config.json','prebid.js','observer-lifecycle.patch','renderer-display.js','renderer-native.js'];
async function withCandidate(action){
  const folder=await mkdtemp(resolve(tmpdir(),'observer435-candidate-'));
  try{
    await Promise.all(files.map(name=>copyFile(resolve(shipped,name),resolve(folder,name))));
    await action(folder);
  }finally{await rm(folder,{recursive:true,force:true});}
}
async function changeJson(folder,name,change){
  const path=resolve(folder,name),value=JSON.parse(await readFile(path,'utf8'));
  change(value);await writeFile(path,JSON.stringify(value,null,2)+'\n');
}

test('default candidate keeps the existing twenty-module production identity',async()=>{
  const result=await observer435IntegrationCandidate(shipped);
  assert.equal(result.candidate.modules.length,20);
  assert.equal(result.modules.length,21);
  assert.deepEqual(result.extraModules,['contextualAuditRtdProvider']);
  assert.equal(result.candidate.buildSha256,'d58129a05e32ea325cbbb8bbf8531b4676b7df5ace5b32a3f8474beb8dff5889');
});

test('an explicit site profile is retained instead of reverting to the default module list',async()=>{
  await withCandidate(async folder=>{
    const profile=JSON.parse(await readFile(resolve(folder,'prebid-config.json'),'utf8'));
    const original=await readFile(resolve(folder,'prebid.js'),'utf8');
    profile.modules=[...profile.modules,'connectadBidAdapter'].sort();
    // A declaration fixture tests selection, not adapter execution or a new production build.
    const bytes=Buffer.from(original.replace(/Modules:[\s\S]*?\*\//,'Modules: '+profile.modules.join(', ')+' */'));
    await writeFile(resolve(folder,'prebid.js'),bytes);
    await writeFile(resolve(folder,'prebid-config.json'),JSON.stringify(profile,null,2)+'\n');
    await changeJson(folder,'manifest.json',manifest=>{
      manifest.modules=profile.modules;manifest.byteSize=bytes.length;manifest.buildSha256=sha(bytes);
      manifest.moduleSelection.inputSha256=sha(JSON.stringify(profile,null,2)+'\n');
    });
    const result=await observer435IntegrationCandidate(folder);
    assert(result.candidate.modules.includes('connectadBidAdapter'));
    assert(result.modules.includes('connectadBidAdapter'));
    assert.equal(result.modules.length,22);
    assert.equal(result.candidateRoot,folder);
    assert.notEqual(result.candidate.buildSha256,'d58129a05e32ea325cbbb8bbf8531b4676b7df5ace5b32a3f8474beb8dff5889');
  });
});

test('original noncanonical JSON input is retained and verified without replacing the normalized profile',async()=>{
  await withCandidate(async folder=>{
    const profile=JSON.parse(await readFile(resolve(folder,'prebid-config.json'),'utf8'));
    const raw=Buffer.from(JSON.stringify({...profile,modules:[...profile.modules].reverse()}));
    await writeFile(resolve(folder,'modules-input.json'),raw);
    await changeJson(folder,'manifest.json',m=>{m.moduleSelection.inputFile='modules-input.json';m.moduleSelection.inputSha256=sha(raw);});
    const result=await observer435IntegrationCandidate(folder);
    assert.deepEqual(result.candidate.modules,profile.modules);
  });
});

test('original module input hash and its permitted filename are checked before instrumentation',async()=>{
  await withCandidate(async folder=>{
    await changeJson(folder,'manifest.json',m=>m.moduleSelection.inputSha256='0'.repeat(64));
    await assert.rejects(observer435IntegrationCandidate(folder),/Original module input differs/);
  });
  await withCandidate(async folder=>{
    await changeJson(folder,'manifest.json',m=>m.moduleSelection.inputFile='../unrelated');
    await assert.rejects(observer435IntegrationCandidate(folder),/Unknown retained module input filename/);
  });
});

test('missing explicit candidate fails instead of silently choosing the default',async()=>{
  await assert.rejects(observer435IntegrationCandidate(resolve(tmpdir(),'observer435-does-not-exist')),/ENOENT/);
});

test('changed production bytes are rejected before native instrumentation',async()=>{
  await withCandidate(async folder=>{
    await writeFile(resolve(folder,'prebid.js'),Buffer.concat([await readFile(resolve(folder,'prebid.js')),Buffer.from('\n// changed')]));
    await assert.rejects(observer435IntegrationCandidate(folder),/byte length differs/);
  });
});

test('site module metadata cannot claim an adapter absent from the artifact header',async()=>{
  await withCandidate(async folder=>{
    await changeJson(folder,'manifest.json',m=>m.modules.push('connectadBidAdapter'));
    await assert.rejects(observer435IntegrationCandidate(folder),/manifest and actual header modules differ/);
  });
});

test('unknown source commits and pre-patch source hashes are refused',async()=>{
  await withCandidate(async folder=>{
    await changeJson(folder,'manifest.json',m=>m.sourceCommit='0'.repeat(40));
    await assert.rejects(observer435IntegrationCandidate(folder),/Unknown upstream source commit/);
  });
  await withCandidate(async folder=>{
    await changeJson(folder,'manifest.json',m=>m.patches[0].beforeSha256='0'.repeat(64));
    await assert.rejects(observer435IntegrationCandidate(folder),/Unknown pre-patch source/);
  });
});

test('test-only candidates cannot be extended or represented as a production parent',async()=>{
  await withCandidate(async folder=>{
    await changeJson(folder,'manifest.json',m=>m.isProductionCandidate=false);
    await assert.rejects(observer435IntegrationCandidate(folder),/synthetic fixture cannot become a production candidate/);
  });
});

test('changed compiled renderers or patch files cannot inherit production provenance',async()=>{
  for(const file of ['renderer-display.js','observer-lifecycle.patch']){
    await withCandidate(async folder=>{
      await writeFile(resolve(folder,file),'changed');
      await assert.rejects(observer435IntegrationCandidate(folder),/differs/);
    });
  }
});

test('a nonempty integration output is refused before touching the upstream checkout',async()=>{
  const folder=await mkdtemp(resolve(tmpdir(),'observer435-output-'));
  try{
    const out=resolve(folder,'out');await mkdir(out);await writeFile(resolve(out,'receipt.json'),'preserved');
    const run=spawnSync(process.execPath,['scripts/prepare-observer435-native-integration.mjs','--upstream',resolve(folder,'missing-upstream'),'--out',out,'--candidate',shipped],{cwd:root,encoding:'utf8'});
    assert.notEqual(run.status,0);
    assert.match(run.stderr,/Fixture directory must be empty/);
    assert.equal(await readFile(resolve(out,'receipt.json'),'utf8'),'preserved');
  }finally{await rm(folder,{recursive:true,force:true});}
});
