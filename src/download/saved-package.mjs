import { zipSync } from 'fflate';
import {expectedIntegrationKitFiles,isManagedIntegrationRuntime,integrationRuntimeProfile,managedPackageInventory,hasManagedDocumentOnlyInventory} from '../../shared/integration-kit/profiles.mjs';
import {hasPublisherIntegration,publisherIntegrationCsv} from '../../shared/publisher-compatibility/package-profile-current.mjs';
import {isHtml341Runtime,html341PackageInventory,assertHtml341PackageMetadata,assertHtml341NativeIntegrity} from '../../shared/runtime-html/artifact-profile.mjs';
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
export async function downloadStoredPackage(id, progress=()=>{}, {siteId=null}={}) {
 const main=siteId!==null;
 if(main?(!/^[a-z0-9][a-z0-9-]{0,97}$/.test(siteId)||!/^builtin-release-[a-f0-9]{64}$/.test(id)):!/^builtin-draft-[a-f0-9]{64}$/.test(id))throw Error('Invalid saved package.');
 const base=main?'/api/publishers/'+siteId+'/builtin-releases/'+id:'/test-api/releases/'+id;
 const indexResponse=await fetch(base+'/index',{credentials:'same-origin',cache:'no-store'});
 if(!indexResponse.ok)throw Error('Cannot read saved package. Sign in and try again.');
 const {descriptor}=await indexResponse.json(),files={};
 const managed=isManagedIntegrationRuntime(descriptor?.runtime);
 const html341=isHtml341Runtime(descriptor?.runtime);
 const html341Names=html341PackageInventory(descriptor?.runtime,{prebidEnabled:descriptor?.mode?.effectivePrebid});
 const publisher=hasPublisherIntegration(descriptor?.runtime),publisherFiles=publisher?['publisher-integration.csv']:[];
 if(publisher&&(descriptor.runtime.schemaVersion!==1||descriptor.runtime.configSchemaVersion!==1||!/^[a-f0-9]{64}$/.test(descriptor.runtime.runtimeSha256)))throw Error('Invalid publisher package identity.');
 let integrationFiles=[];
 if(managed){
  if(typeof descriptor.integrationKitFormat!=='string'||descriptor.runtime.schemaVersion!==1||descriptor.runtime.configSchemaVersion!==1||!/^[a-f0-9]{64}$/.test(descriptor.runtime.runtimeSha256))throw Error('Invalid managed package identity.');
  integrationFiles=expectedIntegrationKitFiles(descriptor.integrationKitFormat);
 }
 if(!descriptor||descriptor.releaseId!==id||descriptor.siteId!==(main?siteId:'test-site')||!Array.isArray(descriptor.files)||descriptor.files.length<9||descriptor.files.length>(html341Names?.length??(managed?managedPackageInventory(descriptor.runtime,descriptor.integrationKitFormat,{prebidEnabled:Boolean(descriptor.prebidBuild)}).length:12)))throw Error('Invalid package inventory.');
 if(html341Names&&JSON.stringify(descriptor.files.map(entry=>entry.name).sort())!==JSON.stringify(html341Names))throw Error('HTML 3.41 package file set differs.');
 if(managed){
  const expected=managedPackageInventory(descriptor.runtime,descriptor.integrationKitFormat,{prebidEnabled:Boolean(descriptor.prebidBuild)});
  if(JSON.stringify(descriptor.files.map(entry=>entry.name).sort())!==JSON.stringify(expected))throw Error('Managed package file set differs.');
 }
 let total=0;
 for(const entry of descriptor.files){
  if(!['README.txt','ads.js','ads.min.js','config.json','div-export.csv','implementation.html','manifest.json','min-height.css','sticky.css','prebid.js','gam-reporting.json','deals-plan.json',...publisherFiles,...integrationFiles].includes(entry.name)||Object.hasOwn(files,entry.name)||!Number.isSafeInteger(entry.byteSize)||entry.byteSize<=0||entry.byteSize>8*1024*1024||!/^[a-f0-9]{64}$/.test(entry.sha256))throw Error('Invalid saved file.');
  total+=entry.byteSize;if(total>12*1024*1024)throw Error('Package exceeds limit.');
  progress('Downloading '+entry.name+'…');
  const response=await fetch(base+'/files/'+encodeURIComponent(entry.name),{credentials:'same-origin',cache:'no-store'});
  if(!response.ok)throw Error('Could not download '+entry.name+'. Retry the saved package.');
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length!==entry.byteSize||await hash(bytes)!==entry.sha256)throw Error('Saved file checksum differs: '+entry.name);
  files[entry.name]=[bytes,{level:0,mtime:new Date(1980,0,1)}];
 }
 const inventory=descriptor.files;
 if(!main&&await hash(new TextEncoder().encode(JSON.stringify({siteId:descriptor.siteId,inventory})))!==id.slice('builtin-draft-'.length))throw Error('Package identity differs.');
 if(!['README.txt','ads.js','ads.min.js','config.json','div-export.csv','implementation.html','manifest.json','min-height.css','sticky.css'].every(n=>Object.hasOwn(files,n)))throw Error('Package file set differs.');
 if(Object.hasOwn(files,'publisher-integration.csv')!==publisher)throw Error('Publisher package file set differs.');
 if(publisher){
  const manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files['manifest.json'][0]));
  const config=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files['config.json'][0]));
  if(html341){
   assertHtml341PackageMetadata({runtime:descriptor.runtime,manifest,config,prebidBuild:descriptor.prebidBuild,sourceKind:main?'release':'candidate',inventory});
   if(JSON.stringify(descriptor.mode)!==JSON.stringify(manifest.mode)||JSON.stringify(descriptor.nativeBootstrap)!==JSON.stringify(manifest.nativeBootstrap))throw Error('HTML 3.41 saved descriptor differs.');
   await assertHtml341NativeIntegrity(manifest,files['prebid.js']?.[0]);
  }else if(JSON.stringify(manifest.runtime)!==JSON.stringify(descriptor.runtime)||JSON.stringify(config.runtime)!==JSON.stringify(descriptor.runtime)||manifest.prebidBuild!==null||config.prebidBuild!==null||config.options?.enablePrebid!==false||Object.hasOwn(files,'prebid.js')||!config.publisherCompatibility||!config.publisherBindings)throw Error('Publisher package identity differs.');
  if(manifest.schemaVersion!==1||config.schemaVersion!==1||manifest.siteId!==descriptor.siteId||config.siteId!==descriptor.siteId||(!main&&(manifest.kind!=='builtin-runtime-candidate'||manifest.completeRelease!==false)))throw Error('Publisher package identity differs.');
  if(new TextDecoder('utf-8',{fatal:true}).decode(files['publisher-integration.csv'][0])!==publisherIntegrationCsv(config.publisherBindings))throw Error('Publisher mapping CSV differs from the saved configuration.');
 }
 if(managed){
  const manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files['manifest.json'][0]));
  const config=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files['config.json'][0]));
  if(JSON.stringify(manifest.runtime)!==JSON.stringify(descriptor.runtime)||JSON.stringify(config.runtime)!==JSON.stringify(descriptor.runtime)||manifest.integrationKitFormat!==descriptor.integrationKitFormat||config.integrationKitFormat!==descriptor.integrationKitFormat||JSON.stringify(manifest.prebidBuild)!==JSON.stringify(config.prebidBuild)||Object.hasOwn(files,'prebid.js')!==Boolean(manifest.prebidBuild)||config.options?.enablePrebid!==Boolean(manifest.prebidBuild)||Object.hasOwn(files,'deals-plan.json')!==(integrationRuntimeProfile(descriptor.runtime).demand==='full')||(integrationRuntimeProfile(descriptor.runtime).demand==='gam'&&manifest.prebidBuild!==null))throw Error('Managed package identity differs.');
  const kit=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files['integration/manifest.json'][0]));
  if(kit.schemaVersion!==1||kit.protocol!=='managed-display-v1'||kit.format!==descriptor.integrationKitFormat||JSON.stringify(kit.files)!==JSON.stringify(integrationFiles.filter(name=>name!=='integration/manifest.json')))throw Error('Managed integration inventory differs.');
  const ids=config.managedDisplay?.units?.map(unit=>unit.id);
  if(!Array.isArray(ids)||(!ids.length&&!hasManagedDocumentOnlyInventory(config,integrationRuntimeProfile(descriptor.runtime)))||!ids.every(id=>typeof id==='string')||new Set(ids).size!==ids.length||JSON.stringify(kit.positions)!==JSON.stringify(ids))throw Error('Managed integration positions differ.');
  if(manifest.prebidBuild){const pb=descriptor.files.find(entry=>entry.name==='prebid.js');if(pb?.sha256!==manifest.prebidBuild.sha256||pb?.byteSize!==manifest.prebidBuild.byteSize)throw Error('Managed Prebid checksum differs.');}
  if(!main&&(manifest.kind!=='builtin-runtime-candidate'||manifest.completeRelease!==false))throw Error('Managed candidate identity differs.');
 }
 if(main){
  const manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files['manifest.json'][0]));
  if(manifest.kind!=='builtin-runtime-release'||manifest.completeRelease!==true||manifest.siteId!==siteId||manifest.releaseId!==id||manifest.version!==id||!manifest.files||Object.hasOwn(files,'prebid.js')!==Boolean(manifest.prebidBuild))throw Error('Package identity differs.');
  if(Object.keys(manifest.files).length!==inventory.length-1||inventory.some(e=>e.name!=='manifest.json'&&(manifest.files[e.name]?.sha256!==e.sha256||manifest.files[e.name]?.byteSize!==e.byteSize)))throw Error('Manifest inventory differs.');
 }
 progress('Preparing ZIP…');
 const blob=new Blob([zipSync(files,{level:0})],{type:'application/zip'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=id+'.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 progress('Saved ZIP downloaded.');
}
