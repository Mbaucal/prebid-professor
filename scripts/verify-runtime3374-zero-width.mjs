/** Generate qualification controls; --packages-json selects unmodified saved downloads. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {descriptor} from '../.generated/runtime-3374-manifest.mjs';
import {descriptor as previous} from '../.generated/runtime-3373-manifest.mjs';
import {buildArtifactCandidate} from '../worker/runtime-3374/artifact-candidate.mjs';
import {buildArtifactCandidate as oldCandidate} from '../worker/runtime-3373/artifact-candidate.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {genericSnapshot,FIXTURE_STAMP} from '../tests/support/runtime3374-fixture.mjs';
const argument=(name,fallback)=>{const at=process.argv.indexOf(name);return at<0?fallback:process.argv[at+1];};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const output=resolve(argument('--out','.generated/runtime3374-zero-width'));
await mkdir(output,{recursive:true});
const provided=argument('--packages-json',null),downloads=provided?JSON.parse(await readFile(resolve(provided),'utf8')):{};
const packages=[];
for(const options of [{publisherIntegration:true},{publisherIntegration:false},{publisherIntegration:true,changedRoot:true}]){
  const {snapshot,...profile}=genericSnapshot(options);
  const directory=downloads[profile.name]?resolve(downloads[profile.name]):join(output,profile.name);
  if(!downloads[profile.name]){
    const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:FIXTURE_STAMP});
    await mkdir(directory,{recursive:true});for(const[name,bytes]of Object.entries(candidate.files))await writeFile(join(directory,name),bytes);
  }
  const controlDirectory=join(output,'control3373-'+profile.name);
  const control=await oldCandidate({snapshot,pin:pinRuntime(previous,{allowPreview:true}),buildTimestamp:FIXTURE_STAMP});
  await mkdir(controlDirectory,{recursive:true});for(const[name,bytes]of Object.entries(control.files))await writeFile(join(controlDirectory,name),bytes);
  const manifest=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
  assert.equal(manifest.runtime.runtimeVersion,'3.37.4');assert.equal(manifest.runtime.runtimeSha256,descriptor.codeSha256);
  const files={};for(const[name,entry]of Object.entries(manifest.files)){
    const bytes=await readFile(join(directory,name));assert.equal(hash(bytes),entry.sha256,name+' must match saved manifest');files[name]={sha256:hash(bytes),byteSize:bytes.length};
  }
  const config=JSON.parse(await readFile(join(directory,'config.json'),'utf8'));
  assert.equal(config.options.enablePrebid,false);assert.deepEqual(config.core.bidders,[]);
  packages.push({...profile,directory,controlDirectory,origin:downloads[profile.name]?'unmodified saved download':'direct candidate fixture only',files});
  await writeFile(join(output,profile.name+'-snapshot.json'),JSON.stringify(snapshot,null,2)+'\n');
}
const inputs={schemaVersion:1,runtime:descriptor,packages};
await writeFile(join(output,'inputs.json'),JSON.stringify(inputs,null,2)+'\n');
console.log(JSON.stringify({prepared:true,inputs:join(output,'inputs.json'),packages:packages.map(p=>({name:p.name,origin:p.origin}))}));
