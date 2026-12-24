import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {descriptor} from '../../.generated/runtime-341-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {html341PackageInventory} from '../../shared/runtime-341/artifact-profile.mjs';
import {parsePrebidHeader} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
const encode=new TextEncoder();
export const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function testPage341Files({prebid=false,projection=prebid?'native':'gam-only',inactive=false,sourceKind='release',ads='window.__archivedFixtureLoaded=true;'}={}){
  const runtime=pinRuntime(descriptor,{allowPreview:true}),sdk=prebid?new Uint8Array(await readFile(new URL('../../vendor/prebid/tanjug-11.34.0/prebid.js',import.meta.url))):null,header=sdk&&parsePrebidHeader(new TextDecoder().decode(sdk));
  const prebidBuild=prebid?{id:'archived-native',version:header.version,sha256:hash(sdk),byteSize:sdk.length,modules:header.modules}:null;
  const nativeBootstrap=prebid?{schemaVersion:1,protocol:'ad-sdk-bootstrap-1',namespace:'pbjs',asset:'prebid.js',version:header.version,sha256:hash(sdk),byteSize:sdk.length,integrity:'sha384-'+createHash('sha384').update(sdk).digest('base64'),requiredModules:['consentManagementTcf','tcfControl']}:null;
  const id=projection==='gam-only'?'authored-D':'SavedL',mode={schemaVersion:1,requestedPrebid:prebid,effectivePrebid:prebid,projection,inactiveFormats:inactive?['VideoOnly']:[]};
  const config={schemaVersion:1,siteId:'site341',runtime,enablePrebid:prebid,options:{enablePrebid:prebid,sticky:{bottomAdUnitId:'',topAdUnitId:''}},prebidBuild,nativeBootstrap,
    publisherCompatibility:{schemaVersion:1,enabled:true},publisherBindings:inactive?{'inactive-D':{code:'VideoOnly',domId:'inactive-D',gamPath:'/987/video/VideoOnly'}}:{'authored-D':{code:'SavedL',domId:'authored-D',gamCode:'SavedL',gamPath:'/987/custom/exact',position:'article'}},
    core:{gamPath:'/987/root/',explicitUnits:inactive?[]:[{id,type:'ATF',sizes:[[300,250]],sizeMapName:'rectangle'}],sizeMapsRaw:{rectangle:[{viewport:[0,0],sizes:[[300,250]]}]}}};
  const files=Object.fromEntries(html341PackageInventory(runtime,{prebidEnabled:prebid}).filter(name=>name!=='manifest.json').map(name=>[name,encode.encode('fixture '+name)]));
  files['config.json']=encode.encode(JSON.stringify(config));files['ads.min.js']=encode.encode(ads);files['ads.js']=encode.encode(ads);files['min-height.css']=encode.encode('#authored-D{min-height:250px}');files['sticky.css']=encode.encode('/* no sticky */');
  if(sdk)files['prebid.js']=sdk;
  const manifest={schemaVersion:1,kind:sourceKind==='release'?'builtin-runtime-release':'builtin-runtime-candidate',completeRelease:sourceKind==='release',siteId:'site341',releaseId:'saved341',version:'saved341',runtime,mode,prebidBuild,nativeBootstrap,
    configHash:sourceKind==='release'?hash(files['config.json']):hash(encode.encode('requested original snapshot')),snapshotHash:hash(encode.encode('requested original snapshot')),prebidEnabled:prebid,
    files:Object.fromEntries(Object.entries(files).map(([name,bytes])=>[name,{sha256:hash(bytes),byteSize:bytes.length}]))};
  files['manifest.json']=encode.encode(JSON.stringify(manifest));return {files,config,manifest};
}
export function reindex341(fixture){
  fixture.files['config.json']=encode.encode(JSON.stringify(fixture.config));fixture.manifest.files=Object.fromEntries(Object.entries(fixture.files).filter(([name])=>name!=='manifest.json').map(([name,bytes])=>[name,{sha256:hash(bytes),byteSize:bytes.length}]));
  if(fixture.manifest.kind==='builtin-runtime-release')fixture.manifest.configHash=hash(fixture.files['config.json']);fixture.files['manifest.json']=encode.encode(JSON.stringify(fixture.manifest));return fixture;
}
