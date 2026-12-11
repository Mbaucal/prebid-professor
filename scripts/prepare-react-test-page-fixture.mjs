/** Saved archive product renderer, actual managed compiler output; no ad traffic. */
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {descriptor as gamDescriptor} from '../.generated/runtime-3341-manifest.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {buildArtifactCandidate as buildGamCandidate} from '../worker/runtime-3341/artifact-candidate.mjs';
import {packageTestModel,testPageHeaders} from '../worker/site-runtime/test-page.mjs';
import {renderReactPackageTestPage,reactSimulationCsp} from '../worker/site-runtime/react-test-page.mjs';
const full=process.argv.includes('--full'),buildTimestamp='20261211_000000',snapshot={site:{id:'react-preview',name:'React preview',domain:'example.invalid',gam_path:'/12345/preview/'},config:{config_json:JSON.stringify({enablePrebid:full,userSync:{syncEnabled:false,syncsPerBidder:0,syncDelay:0,auctionDelay:0,userIds:[]},runtimeControls:{integrationKitFormat:'react',sticky:{bottomAdUnitId:'',topAdUnitId:''},floors:{enabled:false},keywordGate:{enabled:true,key:'ad_mode',values:['promo'],pauseRefresh:true}}})},units:['Billboard','InText_1'].map((code,index)=>({code,type:index?'BTF':'ATF',enabled:1,size_map_key:'display',media_type:'banner'})),maps:[{name:'display',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]},{viewport:[1000,0],sizes:[[728,90]]}])}],rules:[],bidders:full?[{bidder:'pubmatic',enabled:1,params_json:'{"publisherId":"preview-only","adSlot":"preview-only"}'}]:[],overrides:[]};
let descriptor=gamDescriptor,buildArtifactCandidate=buildGamCandidate,prebid=null;
if(full){
 ({descriptor}=await import('../.generated/runtime-335-manifest.mjs'));({buildArtifactCandidate}=await import('../worker/runtime-335/artifact-candidate.mjs'));
 const{previewInput}=await import('../worker/runtime-335/snapshot.mjs'),{prebidRequirements}=await import('../worker/runtime-335/prebid-requirements.mjs'),{inspectPrebidArtifact,sha256}=await import('../worker/runtime/prebid-artifact-check-v2.mjs');
 const source=new URL('../vendor/prebid/observer-lifecycle-11.34.0-tessera-1/',import.meta.url),body=await readFile(new URL('prebid.js',source)),config=JSON.parse(await readFile(new URL('prebid-config.json',source),'utf8')),bytes=body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength),requirements=prebidRequirements(previewInput(snapshot,descriptor,buildTimestamp,{enabled:false}),JSON.parse(snapshot.config.config_json),config.version),build={id:'preview-vendor',publisher_id:snapshot.site.id,status:'current',version:config.version,file_key:'synthetic-preview/prebid.js',modules_json:JSON.stringify(config.modules)};
 const bucket={get:async()=>({size:bytes.byteLength,customMetadata:{version:config.version,sha256:await sha256(bytes)},arrayBuffer:async()=>bytes})};
 const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},bucket);if(report.status!=='checked')throw Error('Native archived SDK fixture failed byte/module checks: '+JSON.stringify(report));prebid={bytes,report};
}
const candidate=await buildArtifactCandidate({snapshot,takeOver:{enabled:false},pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp,prebid});
const model=packageTestModel(candidate.files,snapshot.site.id,'react-preview-release');
const out=new URL('../.generated/'+(full?'react-test-page-evidence-full':'react-test-page-evidence')+'/',import.meta.url);await mkdir(out,{recursive:true});
await writeFile(new URL('page.html',out),renderReactPackageTestPage(model));await writeFile(new URL('headers.json',out),JSON.stringify({...testPageHeaders,'content-security-policy':reactSimulationCsp}));await writeFile(new URL('model.json',out),JSON.stringify(model));
console.log(JSON.stringify({scope:'Actual immutable saved compiler output + exact archived adapter, network-blocked simulation',profile:model.reactPreview.profile,runtimeVersion:model.runtimeVersion}));
