// Actual controls HTTP handlers and SQLite. The catalog is an explicit
// development fixture: no registered 3.41 source or native serving is claimed.
import {build} from 'esbuild';
import {adminAuditStore} from './admin-audit-store.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';

export const fixtureHtml341Runtime=Object.freeze({id:'ad-runtime-3.41.0',version:'3.41.0',channel:'preview',configSchemaVersion:1,
  codeSha256:'f'.repeat(64),capabilities:['config-preview','bid-viewability','dynamic-price-floors','keyword-prebid-gate']});
const bundle=await build({stdin:{contents:`export {getRuntimeControls,updateRuntimeControls} from './worker/runtime-controls.ts';
export {getPublisherCompatibility} from './worker/publisher-compatibility.ts';
export {getContainerLayout} from './worker/container-layout.ts';
export {getRevenueOptimization} from './worker/revenue-optimization.ts';
export {withAuthenticatedActor} from './worker/http.ts';`,resolveDir:process.cwd(),loader:'ts'},
  bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'html341-controls-catalog-fixture',setup(builder){
    builder.onResolve({filter:/runtime-catalog\.mjs$/},()=>({path:'catalog',namespace:'html341-controls-fixture'}));
    builder.onLoad({filter:/.*/,namespace:'html341-controls-fixture'},()=>({contents:`export const runtimeCatalog=${JSON.stringify([fixtureHtml341Runtime])};
      export function previewInput(){throw Error('Controlled catalog fixture has no registered compiler proof.');}
      export function prebidRequirementsForRuntime(){throw Error('Controlled catalog fixture has no registered compiler proof.');}`,loader:'js'}));
  }}]});
export const html341ControlsApi=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));

export function createHtml341ControlsStore({enablePrebid=false,omitFeedback=false,omitAll=false,invalidFeedback=false,userSync}={}) {
  const config={enablePrebid,unchangedFalse:false,unchanged:{nested:['keep',false]},
    ...(userSync===undefined?{}:{userSync}),
    runtimeControls:{sticky:{bottomAdUnitId:'',topAdUnitId:null,allowClosePortal:false},
      floors:{enabled:false,currency:'GBP',hardFloor:.04,bidderFloors:{},rules:{}},output:{cleanComments:true},
      ...(!omitFeedback&&!omitAll?{bidViewability:{enabled:true,firePixels:false,...(invalidFeedback?{unknown:'keep'}:{})}}:{}),
      ...(!omitAll?{dynamicFloors:{enabled:true,endpoint:'https://publisher.fixture.invalid/floors.json'},
        keywordGate:{enabled:true,key:'audience',values:['welcome'],pauseRefresh:false}}:{}),
    },builtinRuntimeSelection:{schemaVersion:2,runtime:pinRuntime(fixtureHtml341Runtime,{allowPreview:true}),prebid:null,requestedPrebidBuildId:null}};
  const f=adminAuditStore({config});
  let reads=0;const get=f.env.BUILDS.get.bind(f.env.BUILDS);f.env.BUILDS.get=async key=>{reads++;return get(key);};
  return {...f,reads:()=>reads,
    read:()=>html341ControlsApi.getRuntimeControls(f.env,'audit-site'),
    save:body=>html341ControlsApi.updateRuntimeControls(html341ControlsApi.withAuthenticatedActor(new Request('https://html341-controls.fixture.invalid/api/publishers/audit-site/runtime-controls',{
      method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(body),
    }),'operator@fixture.invalid'),f.env,'audit-site')};
}
