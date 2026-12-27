/** Build exact compiler output for offline acceptance. --root can select the integrated checkout. */
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {novostiLayoutSnapshot} from '../tests/support/novosti-layout3374.mjs';
import {nportalSnapshot} from '../tests/support/runtime3374-package-fixtures.mjs';
import {publisherSnapshot,genericSnapshot,STAMP} from '../tests/support/runtime339-fixtures.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const args=process.argv.slice(2),flag=name=>args.includes(name)?args[args.indexOf(name)+1]:null;
const root=resolve(flag('--root')||resolve(import.meta.dirname,'..')),out=resolve(flag('--out')||resolve(root,'.generated/runtime339-acceptance'));
const {descriptor}=await import(pathToFileURL(resolve(root,'.generated/runtime-339-manifest.mjs')));
const {buildArtifactCandidate}=await import(pathToFileURL(resolve(root,'worker/runtime-339/artifact-candidate.mjs')));
const {pinRuntime}=await import(pathToFileURL(resolve(root,'worker/runtime/version-pin.mjs')));
const compat=novostiLayoutSnapshot(),compatConfig=JSON.parse(compat.config.config_json);compatConfig.runtimeControls.layoutPolicies={};compat.config.config_json=JSON.stringify(compatConfig);
const profiles=[];
for(const[name,snapshot]of [['biz',publisherSnapshot('biz')],['alo',publisherSnapshot('alo')],['generic',genericSnapshot()],['novosti',novostiLayoutSnapshot()],['novosti-compat',compat],['nportal',nportalSnapshot()]]){
 if(flag('--profiles')&&!flag('--profiles').split(',').includes(name))continue;
 const folder=resolve(out,name);await mkdir(folder,{recursive:true});
 const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:STAMP}),files={};
 for(const[n,b]of Object.entries(candidate.files)){await mkdir(resolve(folder,n,'..'),{recursive:true});await writeFile(resolve(folder,n),b);files[n]={sha256:sha(b),byteSize:b.byteLength};}
 await writeFile(resolve(out,name+'.snapshot.json'),JSON.stringify(snapshot,null,2)+'\n');
 profiles.push({name,runtime:{id:descriptor.id,version:descriptor.version,codeSha256:descriptor.codeSha256},files});
}
await mkdir(out,{recursive:true});await writeFile(resolve(out,'manifest.json'),JSON.stringify({schemaVersion:1,scope:'Local unmodified artifact-builder packages. Hosted original ZIP qualification is separate.',profiles},null,2)+'\n');console.log(JSON.stringify({out,profiles:profiles.length}));
