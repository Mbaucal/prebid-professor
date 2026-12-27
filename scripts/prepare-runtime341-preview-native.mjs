// Read-only preparation of the actual saved-package diagnostics page.
import {readFile, readdir, mkdir, writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const args=Object.fromEntries(process.argv.slice(2).reduce((rows,value,index,all)=>{
  if(index%2===0){if(!value.startsWith('--')||!all[index+1])throw Error('Expected --name value');rows.push([value.slice(2),all[index+1]]);}return rows;
},[]));
for(const name of ['source-root','metadata','keys','output'])if(!args[name])throw Error('Missing --'+name);
const root=resolve(args['source-root']),metadataPath=resolve(args.metadata),out=resolve(args.output);
const metadataBytes=await readFile(metadataPath),metadata=JSON.parse(metadataBytes);
const {verifiedPackageTestModel,renderPackageTestPage,testPageHeaders}=await import(pathToFileURL(resolve(root,'worker/site-runtime/test-page.mjs')));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
await mkdir(out,{recursive:false});
const records=[];
for(const key of args.keys.split(',')){
  const artifact=metadata.artifacts.find(row=>row.key===key);if(!artifact)throw Error('Missing exact original '+key);
  const directory=resolve(dirname(metadataPath),artifact.filesDir),files={};
  for(const name of (await readdir(directory)).sort())files[name]=new Uint8Array(await readFile(resolve(directory,name)));
  const config=JSON.parse(new TextDecoder().decode(files['config.json']));
  const manifest=JSON.parse(new TextDecoder().decode(files['manifest.json']));
  const sourceKind=artifact.sourceKind==='builtin-runtime-release'?'release':artifact.sourceKind==='builtin-runtime-candidate'?'candidate':null;
  if(!sourceKind)throw Error('Unknown original package lineage');
  const model=await verifiedPackageTestModel(files,config.siteId,manifest.releaseId||manifest.version,{sourceKind});
  const html=renderPackageTestPage(model),htmlPath=resolve(out,hash(key).slice(0,16)+'.html');
  await writeFile(htmlPath,html);
  const inventory=Object.fromEntries(Object.entries(files).map(([name,bytes])=>[name,{sha256:hash(bytes),byteSize:bytes.byteLength}]));
  if(hash(Buffer.from(model.assets.ads,'base64'))!==inventory['ads.min.js'].sha256)throw Error('Preview wrapper differs');
  if(model.assets.prebid&&hash(Buffer.from(model.assets.prebid,'base64'))!==inventory['prebid.js'].sha256)throw Error('Preview SDK differs');
  records.push({key,htmlPath,htmlSha256:hash(html),headers:testPageHeaders,files:inventory,
    mode:manifest.mode,siteId:config.siteId,releaseId:manifest.releaseId||manifest.version,
    units:model.units.map(({id,domId,sticky})=>({id,domId,sticky})),inactive:model.inactive,
    originalMetadataPath:metadataPath});
}
const applicationFiles={};
for(const name of ['worker/site-runtime/test-page.mjs','worker/site-runtime/test-page-client.mjs','.generated/test-page-client.mjs','.generated/browser-canonical-source.mjs'])applicationFiles[name]=hash(await readFile(resolve(root,name)));
const preparerPath=fileURLToPath(import.meta.url);
const result={schemaVersion:1,kind:'runtime341-preview-native-inputs',scope:'preview-native-smoke',fullAcceptance:false,
  source:metadata.source,metadataPath,metadataSha256:hash(metadataBytes),artifacts:records,
  previewApplication:{root,head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),files:applicationFiles},
  preparer:{path:preparerPath,sha256:hash(await readFile(preparerPath))},
  limits:['Actual verifiedPackageTestModel/renderPackageTestPage only. No original package member was changed. Native execution is still required.']};
await writeFile(resolve(out,'preview-inputs.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({output:resolve(out,'preview-inputs.json'),cases:records.length}));
