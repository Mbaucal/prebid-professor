import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {compileRuntime328} from '../../worker/runtime-328/compiler.mjs';
import {compileRuntime327} from '../../worker/runtime-327/compiler.mjs';
import {previewInput,runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {runtime325BrowserSite} from './runtime325-browser-site.mjs';
import {sourceFiles as previousClosure} from '../../scripts/prepare-runtime327.mjs';
import {sourceFiles,runtime328Source} from '../../scripts/prepare-runtime328.mjs';
const descriptor=runtimeCatalog.find(r=>r.version==='3.28.0'),previous=runtimeCatalog.find(r=>r.version==='3.27.0');
const names=new Set(['createTesseraRequestMetrics','createTesseraBidCache']);
function functions(source,selected){
 const result=[];(function walk(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&selected.has(n.id?.name))result.push(n);for(const v of Object.values(n))if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v==='object')walk(v);})(parse(source,{ecmaVersion:2015}));return result;
}
function strip(source){for(const n of functions(source,names).sort((a,b)=>b.start-a.start))source=source.slice(0,n.start)+source.slice(n.end);return source.replace('var TESSERA_BID_CACHE={"version":"3.28.0"','var TESSERA_BID_CACHE={"version":"3.25.1"');}

test('emitted328 changes only the two reporting/diagnostic helpers and explicit cache version across all package modes',()=>{
 for(const options of [{cache:true},{cache:false},{kind:'gam'}]){
  const snapshot=runtime325BrowserSite(options),input=previewInput(snapshot,descriptor,'20261206_120000');
  const old=compileRuntime327(input).adsJs,current=compileRuntime328(input).adsJs;
  assert.equal(strip(current),strip(old));assert.equal(functions(current,new Set(['createTesseraRequestMetrics'])).length,1);
  assert.equal(runtimeCatalog[0].version,'3.10.0-tessera.preview.1','Existing default selection is not advanced');
 }
});

test('exact emitted reporter keeps reserved page clearing, one native startup and one document attempt',()=>{
 const source=compileRuntime328(previewInput(runtime325BrowserSite({kind:'gam'}),descriptor,'20261206_120000')).adsJs;
 const helperNames=new Set(['createTesseraRequestMetrics','createGamReporting','createGamPageRequestMarker']);
 const program=functions(source,helperNames).map(n=>source.slice(n.start,n.end)).join('\n');assert.equal(functions(source,helperNames).length,3);
 const page={aq_page_request:'forged_page',VersionId:'release_328',Variant:'B',publisher_key:'preserved'},values={};
 const merge=(t,x)=>{for(const[k,v]of Object.entries(x))if(v===null)delete t[k];else t[k]=v;};
 const win={document:{},performance:{now:()=>500},googletag:{setConfig({targeting}){merge(page,targeting);}}};
 const global=vm.createContext({window:win});vm.runInContext(program,global);
 const reporter=global.createGamReporting({owns:()=>true,code:()=> 'P1',prebid:()=>false,pageRequestCountable:()=>true});
 const slot={setConfig({targeting}){merge(values,targeting);},getTargeting:k=>values[k]===undefined?[]:[values[k]],clearTargeting:k=>delete values[k],setTargeting:(k,v)=>values[k]=v};
 const service={getSlots:()=>[slot],getTargeting:k=>page[k]===undefined?[]:[page[k]]};let starts=0;
 reporter.send(function(list,options){starts++;assert.equal(list[0],slot);assert.equal(page.aq_page_request,undefined);assert.equal(values.aq_page_request,'first');assert.deepEqual(options,{changeCorrelator:false});},service,[slot],{changeCorrelator:false});
 assert.equal(starts,1);assert.equal(values.aq_page_request,'other');assert.equal(win.__AD_PAGE_REQUEST.snapshot().coverage,'unknown');
 assert.deepEqual({...page},{VersionId:'release_328',Variant:'B',publisher_key:'preserved',aq_first_request:'500_999',aq_consent_wait:'na'});
 const snapshot=win.__AD_BID_ORIGIN.snapshot();assert.equal(snapshot.weakHandleLimit,32768);assert.equal(snapshot.strongIdentities,0);
 assert(Object.values(snapshot).every(v=>typeof v==='number'||typeof v==='boolean'||typeof v==='string'),'Public proof diagnostics have no object or identifier arrays');
 page.aq_page_request='forged_again';const fresh=global.createTesseraRequestMetrics(win,{prebid:()=>false});const token=fresh.before(service,[slot]);page.aq_page_request='rollback_forge';fresh.rollback(service,token);assert.equal(page.aq_page_request,undefined);
});

test('new source closure retains each historical byte and bounds its additional source inputs',async()=>{
 assert.equal(sourceFiles.length,205);assert.deepEqual(sourceFiles.slice(0,previousClosure.length),previousClosure);
 const base='dca5a98f7655dec713870b70f642c022f091f7b9';
 for(const path of previousClosure){const old=execFileSync('git',['show',base+':'+path],{maxBuffer:8*1024*1024});assert.deepEqual(await readFile(path),old,path);}
 const exact=await runtime328Source(process.cwd());assert.equal(exact.codeSha256,descriptor.codeSha256);
 const oldEntries=JSON.parse(execFileSync('git',['show',base+':worker/runtime/runtime-releases.json'],{encoding:'utf8'}));
 // This closed baseline remains exact when later releases are registered.
 // Missing, changed or reordered historical rows still fail the comparison.
 const historicalIds=new Set(oldEntries.map(r=>r.id));
 const entries=JSON.parse(await readFile('worker/runtime/runtime-releases.json','utf8'));assert.deepEqual(entries.filter(r=>historicalIds.has(r.id)),oldEntries);
 assert.equal(previous.codeSha256,oldEntries[0].codeSha256);
});
