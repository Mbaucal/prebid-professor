import {createHash} from 'node:crypto';
import {html3411PackageInventory} from '../../shared/runtime-3411/artifact-profile.mjs';
import {publisherIntegrationCsv} from '../../shared/publisher-compatibility/package-profile.mjs';

const encode=value=>new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

/** Controlled admission-test bytes, never compiler output or a native SDK proof. */
export function html3411PackageFixture({prebidEnabled=false,main=false}={}) {
  const siteId=main?'html3411-package-test':'test-site';
  const runtime={schemaVersion:1,runtimeId:'ad-runtime-3.41.1',runtimeVersion:'3.41.1',runtimeSha256:'a'.repeat(64),
    configSchemaVersion:1,capabilities:['config-preview','gam-request-reporting','publisher-compatibility']};
  const files=Object.fromEntries(html3411PackageInventory(runtime,{prebidEnabled}).filter(name=>name!=='manifest.json')
    .map(name=>[name,encode('controlled admission fixture '+name)]));
  const prebidBuild=prebidEnabled?{id:'controlled-build',version:'11.11.0',sha256:sha(files['prebid.js']),
    byteSize:files['prebid.js'].length,modules:['consentManagementTcf','openxBidAdapter']}:null;
  const nativeBootstrap=prebidEnabled?{schemaVersion:1,protocol:'ad-sdk-bootstrap-1',namespace:'pbjs',asset:'prebid.js',
    version:prebidBuild.version,sha256:prebidBuild.sha256,byteSize:prebidBuild.byteSize,
    integrity:'sha384-'+createHash('sha384').update(files['prebid.js']).digest('base64'),requiredModules:['consentManagementTcf']}:null;
  const mode={schemaVersion:1,requestedPrebid:prebidEnabled,effectivePrebid:prebidEnabled,
    projection:prebidEnabled?'native':'gam-only',inactiveFormats:[]};
  const config={schemaVersion:1,siteId,runtime:structuredClone(runtime),options:{enablePrebid:prebidEnabled},
    prebidBuild:structuredClone(prebidBuild),nativeBootstrap:structuredClone(nativeBootstrap),publisherCompatibility:{enabled:true},
    publisherBindings:{AuthorDiv:{code:'LogicalBanner',domId:'AuthorDiv',gamPath:'/1234/example/banner',position:null}}};
  files['publisher-integration.csv']=encode(publisherIntegrationCsv(config.publisherBindings));
  if(main)config.enablePrebid=prebidEnabled;
  files['config.json']=encode(config);
  const manifest={schemaVersion:1,kind:main?'builtin-runtime-release':'builtin-runtime-candidate',completeRelease:main,
    siteId,runtime:structuredClone(runtime),prebidBuild:structuredClone(prebidBuild),nativeBootstrap:structuredClone(nativeBootstrap),
    mode,configHash:main?sha(files['config.json']):'b'.repeat(64),files:{}};
  let id='builtin-release-'+'c'.repeat(64);
  if(main)Object.assign(manifest,{releaseId:id,version:id,snapshotHash:'b'.repeat(64),prebidEnabled});
  for(const [name,bytes] of Object.entries(files))manifest.files[name]={byteSize:bytes.length,sha256:sha(bytes),
    ...(main?{key:`publishers/${siteId}/releases/${id}/${name}`}:{})};
  files['manifest.json']=encode(manifest);
  const inventory=Object.keys(files).sort().map(name=>({name,byteSize:files[name].length,sha256:sha(files[name])}));
  if(!main)id='builtin-draft-'+sha(encode({siteId,inventory}));
  return {id,siteId,runtime,config,manifest,files,inventory,prebidBuild,sourceKind:main?'release':'candidate',
    descriptor:{releaseId:id,siteId,runtime,files:inventory,prebidBuild,mode:structuredClone(mode),nativeBootstrap:structuredClone(nativeBootstrap)}};
}
