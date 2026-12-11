/** Saved archive product renderer, actual managed compiler output; no ad traffic. */
import {mkdir,writeFile} from 'node:fs/promises';
import {descriptor} from '../.generated/runtime-3341-manifest.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {buildArtifactCandidate} from '../worker/runtime-3341/artifact-candidate.mjs';
import {packageTestModel,testPageHeaders} from '../worker/site-runtime/test-page.mjs';
import {renderReactPackageTestPage,reactSimulationCsp} from '../worker/site-runtime/react-test-page.mjs';
const snapshot={site:{id:'react-preview',name:'React preview',gam_path:'/12345/preview/'},config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:{integrationKitFormat:'react',sticky:{bottomAdUnitId:''}}})},units:['Billboard','InText_1'].map((code,index)=>({code,type:index?'BTF':'ATF',enabled:1,size_map_key:'display',media_type:'banner'})),maps:[{name:'display',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]},{viewport:[1000,0],sizes:[[728,90]]}])}],rules:[],bidders:[],overrides:[]};
const candidate=await buildArtifactCandidate({snapshot,takeOver:{enabled:false},pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261211_000000'});
const model=packageTestModel(candidate.files,snapshot.site.id,'react-preview-release');
const out=new URL('../.generated/react-test-page-evidence/',import.meta.url);await mkdir(out,{recursive:true});
await writeFile(new URL('page.html',out),renderReactPackageTestPage(model));await writeFile(new URL('headers.json',out),JSON.stringify({...testPageHeaders,'content-security-policy':reactSimulationCsp}));await writeFile(new URL('model.json',out),JSON.stringify(model));
console.log(JSON.stringify({scope:'Actual immutable saved compiler output + exact archived adapter, network-blocked simulation',profile:model.reactPreview.profile,runtimeVersion:model.runtimeVersion}));
