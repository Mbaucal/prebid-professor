/** Saved archive product renderer, actual managed compiler output; no ad traffic. */
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {descriptor as gamDescriptor} from '../.generated/runtime-3341-manifest.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {buildArtifactCandidate as buildGamCandidate} from '../worker/runtime-3341/artifact-candidate.mjs';
import {packageTestModel,testPageHeaders} from '../worker/site-runtime/test-page.mjs';
import {renderReactPackageTestPage,reactSimulationCsp} from '../worker/site-runtime/react-test-page.mjs';
import {runtimeReleaseHistory} from '../worker/runtime/runtime-release-history.mjs';
import {defaultOverlay} from '../worker/runtime-next/position-settings.mjs';
const args=process.argv.slice(2),versionIndex=args.indexOf('--version'),inlineVersion=args.filter(value=>value.startsWith('--version='));
if(inlineVersion.length>1||versionIndex!==args.lastIndexOf('--version')||versionIndex>=0&&inlineVersion.length)throw Error('Choose one --version for the full preview.');
const manualGam=args.includes('--manual-gam'),siteId=args.find(value=>value.startsWith('--site='))?.slice(7)||'react-preview';
if(!/^[a-z0-9][a-z0-9-]{0,97}$/.test(siteId))throw Error('Choose a canonical fixture site ID.');
const full=args.includes('--full'),fullVersion=versionIndex>=0?args[versionIndex+1]:(inlineVersion[0]?.slice('--version='.length)??'3.35.0');
const gamOnly=args.includes('--gam-only');if(gamOnly&&!full)throw Error('--gam-only selects demand within an explicit --full profile.');const prebidEnabled=full&&!gamOnly;
const fullModules={'3.35.0':'335','3.35.1':'3351','3.35.2':'3352','3.35.3':'3353','3.35.4':'3354','3.38.1':'338'};
if(!Object.hasOwn(fullModules,fullVersion)||!full&&(versionIndex>=0||inlineVersion.length))throw Error('Use --full --version 3.35.0, 3.35.1, 3.35.2, 3.35.3, 3.35.4 or 3.38.1.');
const fullModule=fullModules[fullVersion],buildTimestamp='20261211_000000',snapshot={site:{id:siteId,name:'React preview',domain:'example.invalid',gam_path:'/12345/preview/'},config:{config_json:JSON.stringify({enablePrebid:prebidEnabled,...(prebidEnabled?{prebidBidCache:{enabled:true,maxBidAgeSeconds:60}}:{}),userSync:{syncEnabled:false,syncsPerBidder:0,syncDelay:0,auctionDelay:0,userIds:[]},runtimeControls:{integrationKitFormat:'react',sticky:{bottomAdUnitId:'',topAdUnitId:''},floors:{enabled:false},currencyConversion:{enabled:false},keywordGate:{enabled:true,key:'ad_mode',values:['promo'],pauseRefresh:true}}})},units:['Billboard','InText_1'].map((code,index)=>({code,type:index?'BTF':'ATF',enabled:1,size_map_key:'display',media_type:'banner'})),maps:[{name:'display',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]},{viewport:[1000,0],sizes:[[728,90]]}])}],rules:[],bidders:prebidEnabled?[{bidder:'pubmatic',enabled:1,params_json:'{"publisherId":"preview-only","adSlot":"preview-only"}'}]:[],overrides:[]};
const alternateContext=args.includes('--alternate-context');
if(alternateContext){snapshot.site.gam_path='/67890/generic-diagnostic/';snapshot.units.forEach((unit,index)=>{unit.code=index?'ArticleBox':'TopBanner';});snapshot.maps=[{name:'display',map_json:JSON.stringify([{viewport:[0,0],sizes:[[320,50]]},{viewport:[1000,0],sizes:[[970,90]]}])}];}
const sticky=process.argv.includes('--sticky');if(sticky&&!full)throw Error('Sticky preview belongs to the full managed fixture.');
if(sticky){const config=JSON.parse(snapshot.config.config_json);config.runtimeControls.sticky.bottomAdUnitId='Sticky';snapshot.config.config_json=JSON.stringify(config);snapshot.units.push({code:'Sticky',type:'ATF',enabled:1,size_map_key:'sticky',media_type:'banner'});snapshot.maps.push({name:'sticky',map_json:JSON.stringify([{viewport:[0,0],sizes:[[320,100]]},{viewport:[1000,0],sizes:[]}])});}
const documentOnly=args.includes('--document-only');
if(documentOnly){
 if(!full||!gamOnly||sticky)throw Error('--document-only requires --full --gam-only without --sticky.');
 const config=JSON.parse(snapshot.config.config_json);config.runtimeControls.adPositions={Overlay:{...defaultOverlay(),desktopSeconds:0,mobileSeconds:0}};snapshot.config.config_json=JSON.stringify(config);
 snapshot.units=[{code:'Overlay',type:'ATF',enabled:1,size_map_key:'modal',media_type:'banner'}];snapshot.maps=[{name:'modal',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]},{viewport:[1000,0],sizes:[[800,600]]}])}];
}
let descriptor=gamDescriptor,buildArtifactCandidate=buildGamCandidate,prebid=null;
if(full){
 const manifest=await import('../.generated/runtime-'+fullModule+'-manifest.mjs');descriptor=fullVersion==='3.38.1'?manifest.fullDescriptor:manifest.descriptor;({buildArtifactCandidate}=await import('../worker/runtime-'+fullModule+'/artifact-candidate.mjs'));
 if(prebidEnabled){
 const{previewInput}=await import('../worker/runtime-'+fullModule+'/snapshot.mjs'),{prebidRequirements}=await import('../worker/runtime-'+fullModule+'/prebid-requirements.mjs'),{inspectPrebidArtifact,sha256}=await import('../worker/runtime/prebid-artifact-check-v2.mjs');
 const source=new URL('../vendor/prebid/observer-lifecycle-11.34.0-tessera-1/',import.meta.url),body=await readFile(new URL('prebid.js',source)),config=JSON.parse(await readFile(new URL('prebid-config.json',source),'utf8')),bytes=body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength),requirements=prebidRequirements(previewInput(snapshot,descriptor,buildTimestamp,{enabled:false}),JSON.parse(snapshot.config.config_json),config.version),build={id:'preview-vendor',publisher_id:snapshot.site.id,status:'current',version:config.version,file_key:'publishers/'+snapshot.site.id+'/prebid-builds/preview-vendor/prebid.js',modules_json:JSON.stringify(config.modules)};
 const bucket={get:async()=>({size:bytes.byteLength,customMetadata:{version:config.version,sha256:await sha256(bytes)},arrayBuffer:async()=>bytes})};
 const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},bucket);if(report.status!=='checked')throw Error('Native archived SDK fixture failed byte/module checks: '+JSON.stringify(report));prebid={bytes,report};
 }
}
const registeredSource=runtimeReleaseHistory.some(row=>row.id===descriptor.id&&row.version===descriptor.version&&row.codeSha256===descriptor.codeSha256);
if(!registeredSource&&!process.argv.includes('--development-source'))throw Error('The React fixture requires registered source output; unregistered diagnostics need explicit --development-source and cannot qualify a release.');
const sourceReader=full?(await import('./prepare-runtime'+fullModule+'.mjs'))['runtime'+fullModule+'Source']:(await import('./prepare-runtime3341.mjs')).runtime3341Source;
if((await sourceReader(new URL('..',import.meta.url).pathname)).codeSha256!==descriptor.codeSha256)throw Error('The prepared runtime descriptor is stale for this source tree; rerun its verified preparation before generating evidence.');
const candidate=await buildArtifactCandidate({snapshot,takeOver:{enabled:false},pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp,prebid});
const compiledConfig=JSON.parse(new TextDecoder().decode(candidate.files['config.json']));
const model=packageTestModel(candidate.files,snapshot.site.id,'react-preview-release');
if(documentOnly&&model.units.length!==0)throw Error('Document-only evidence must not mount a React display position.');
const suffix=(full&&fullVersion!=='3.35.0'?'-'+fullModule:'')+(gamOnly?'-gam':'')+(documentOnly?'-document-only':'')+(manualGam?'-manual-gam':'')+(siteId!=='react-preview'?'-'+siteId:'')+(alternateContext?'-alternate':''),out=new URL('../.generated/'+(sticky?'react-test-page-evidence-sticky':full?'react-test-page-evidence-full':'react-test-page-evidence')+suffix+'/',import.meta.url);await mkdir(out,{recursive:true});
await writeFile(new URL('page.html',out),renderReactPackageTestPage(model,manualGam?'gam':'simulation'));await writeFile(new URL('headers.json',out),JSON.stringify(manualGam?testPageHeaders:{...testPageHeaders,'content-security-policy':reactSimulationCsp}));await writeFile(new URL('model.json',out),JSON.stringify(model));
const fixture={scope:registeredSource?'Registered immutable compiler output + exact archived adapter; '+(manualGam?'manual GAM diagnostic, verification requires intercepted HTTP':'network-blocked simulation'):'UNREGISTERED DEVELOPMENT SOURCE ONLY; rerun registered output before release acceptance',registeredSource,codeSha256:descriptor.codeSha256,deliveryMode:manualGam?'gam':'simulation',profile:model.reactPreview.profile,runtimeVersion:model.runtimeVersion,demandMode:prebidEnabled?'prebid':'gam',cmpTimeoutMs:compiledConfig.core?.maxCmpTimeout,...(documentOnly?{documentOnly:true,handoffPositions:0}:{})};
await writeFile(new URL('fixture.json',out),JSON.stringify(fixture,null,2)+'\n');console.log(JSON.stringify(fixture));
