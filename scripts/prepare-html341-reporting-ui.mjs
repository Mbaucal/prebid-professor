// Actual React panels; explicit controlled API payloads, not hosted registration
// or native advertising execution. Lineage plan preparation uses real validators.
import {build} from 'esbuild';
import {mkdir,writeFile} from 'node:fs/promises';
import {reporting,reportingPackages,reportingRecord,detailedReportInput} from '../tests/support/html341-reporting-fixture.mjs';
import {memoryR2} from '../tests/support/memory-r2.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validateSavedExportSetup,verifySavedExportMember} from '../src/export/saved-setup.mjs';
const encode=value=>new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const out='.generated/html341-reporting-ui';await mkdir(out,{recursive:true});
const cases=[];
for(const prebidEnabled of [false,true]){
 const packages=await reportingPackages({main:true,prebidEnabled}),record=reportingRecord(packages),bucket=memoryR2({prefix:'site-experiments/'}).bucket;
 reporting.setFixtureRecord(record);
 const {plan}=await reporting.createGamReportV2Plan(bucket,{site:record.site,id:record.id,actor:{email:'controlled-ui@fixture.invalid'},report:detailedReportInput,
  readVersion:async id=>packages.find(pkg=>pkg.id===id),now:new Date('2026-12-20T12:00:00.000Z')});
 const records=[false,true].map(counted=>{
  const r=reportingRecord(packages,{counted});r.id='abx-'+(counted?'e':'c').repeat(64);r.name='HTML 341 '+(counted?'counted':'plain');r.testId=counted?'ui341_counted':'ui341_plain';
  r.createdAt='2026-12-20T12:00:00.000Z';r.createdBy='controlled-ui@fixture.invalid';r.bundle.files=[];
  if(counted)r.pageCounting={id:'apc-'+'e'.repeat(64),timeZone:'Europe/Belgrade',endsAt:'2026-12-22T00:00:00.000Z'};
  return r;
 });
 // A controlled complete release still obeys the real saved-package contract.
 // These inert reporting bytes are not compiler or native-serving evidence.
 const exportReleaseId=packages[0].id;
 const config=structuredClone(packages[0].config);
 config.runtime.capabilities=[...new Set([...config.runtime.capabilities,'consent-lifecycle','native-sdk-bootstrap'])];
 const implementation='<!-- Controlled saved 3.41 implementation; approved CMP stub first. -->\n<script>window.controlledSavedCmpStub=true;</script>\n<script src="./ads.js"></script>\n<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>';
 const files=Object.fromEntries(Object.entries(packages[0].files).filter(([name])=>name!=='manifest.json').map(([name,bytes])=>[name,bytes.slice()]));
 files['config.json']=encode(config);files['implementation.html']=encode(implementation);
 files['README.txt']=encode('Controlled saved HTML 3.41.0 reporting fixture. Keep the approved CMP stub first, wrapper second and GPT afterwards. Do not add a separate Prebid script tag.\n');
 const manifest={...structuredClone(packages[0].manifest),runtime:structuredClone(config.runtime),releaseId:exportReleaseId,version:exportReleaseId,configHash:hash(files['config.json']),files:{}};
 for(const[name,bytes]of Object.entries(files))manifest.files[name]={key:`publishers/${manifest.siteId}/releases/${exportReleaseId}/${name}`,size:bytes.length,byteSize:bytes.length,sha256:hash(bytes)};
 files['manifest.json']=encode(manifest);
 const descriptor={releaseId:exportReleaseId,siteId:manifest.siteId,runtime:manifest.runtime,prebidBuild:manifest.prebidBuild,mode:manifest.mode,nativeBootstrap:manifest.nativeBootstrap,files:Object.entries(files).map(([name,bytes])=>({name,byteSize:bytes.length,sha256:hash(bytes)}))};
 assert.equal(validateSavedExportSetup({config,manifest,siteId:record.site,releaseId:exportReleaseId}).prebidEnabled,prebidEnabled);
 await verifySavedExportMember(manifest,'config.json',files['config.json']);await verifySavedExportMember(manifest,'implementation.html',files['implementation.html']);
 cases.push({prebidEnabled,site:record.site,plan,records,versions:packages.map((p,i)=>({id:p.id,name:'Saved 341 '+(i?'B':'A'),runtimeVersion:'3.41.0',prebidVersion:prebidEnabled?'11.11.0':null,state:'stored',createdAt:'2026-12-20T12:00:00.000Z'})),
  config,implementation,exportReleaseId,manifest,descriptor,exportFiles:Object.fromEntries(Object.entries(files).map(([name,bytes])=>[name,new TextDecoder('utf-8',{fatal:true}).decode(bytes)]))});
}
const result=await build({stdin:{contents:`import {createRoot} from 'react-dom/client';import {useState} from 'react';import AbTestsPanel from './src/components/AbTestsPanel';import ExportPanel from './src/components/ExportPanel';import RevenueControls from './src/components/RevenueControls';import RevenueReviewPanel from './src/components/RevenueReviewPanel';import './src/dashboard-styles';
const cases=${JSON.stringify(cases)};const fixture=cases[new URL(location.href).searchParams.get('mode')==='on'?1:0];
function App(){const[view,setView]=useState('A/B');return <main style={{maxWidth:1160,margin:'20px auto',padding:16}}><nav>{['A/B','Export','Revenue','Review'].map(v=><button key={v} onClick={()=>setView(v)}>{v}</button>)}</nav>{view==='A/B'?<AbTestsPanel publisherId={fixture.site} endpoint={'/api/publishers/'+fixture.site+'/ab-tests'}/>:view==='Export'?<ExportPanel publisherId={fixture.site} site={{id:fixture.site,name:'Controlled 341 site',domain:'publisher.fixture.invalid',gamPath:'/1234/reporting/',currentVersion:fixture.exportReleaseId}}/>:view==='Revenue'?<RevenueControls publisherId={fixture.site}/>:<RevenueReviewPanel plan={fixture.plan}/>}</main>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:out,jsx:'automatic',format:'iife',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
for(const file of result.outputFiles)await writeFile(out+(file.path.endsWith('.css')?'/fixture.css':'/fixture.js'),file.text);
await writeFile(out+'/fixtures.json',JSON.stringify({scope:'Actual minified React with explicit controlled API payloads and source/loader adapters. No native ads, public registration, collector or production publisher changes.',cases},null,2)+'\n');
console.log(out);
