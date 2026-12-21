// Actual React panels; explicit controlled API payloads, not hosted registration
// or native advertising execution. Lineage plan preparation uses real validators.
import {build} from 'esbuild';
import {mkdir,writeFile} from 'node:fs/promises';
import {reporting,reportingPackages,reportingRecord,detailedReportInput} from '../tests/support/html341-reporting-fixture.mjs';
import {memoryR2} from '../tests/support/memory-r2.mjs';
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
 cases.push({prebidEnabled,site:record.site,plan,records,versions:packages.map((p,i)=>({id:p.id,name:'Saved 341 '+(i?'B':'A'),runtimeVersion:'3.41.0',prebidVersion:prebidEnabled?'11.11.0':null,state:'stored',createdAt:'2026-12-20T12:00:00.000Z'})),
  config:{...packages[0].config,runtime:{...packages[0].runtime,capabilities:[...packages[0].runtime.capabilities,'consent-lifecycle']}},
  implementation:'<!-- Controlled saved 3.41 implementation -->\n<script>window.controlledSavedCmpStub=true;</script>\n<script src="./ads.js"></script>\n<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>'});
}
const result=await build({stdin:{contents:`import {createRoot} from 'react-dom/client';import {useState} from 'react';import AbTestsPanel from './src/components/AbTestsPanel';import ExportPanel from './src/components/ExportPanel';import RevenueControls from './src/components/RevenueControls';import RevenueReviewPanel from './src/components/RevenueReviewPanel';import './src/dashboard-styles';
const cases=${JSON.stringify(cases)};const fixture=cases[new URL(location.href).searchParams.get('mode')==='on'?1:0];
function App(){const[view,setView]=useState('A/B');return <main style={{maxWidth:1160,margin:'20px auto',padding:16}}><nav>{['A/B','Export','Revenue','Review'].map(v=><button key={v} onClick={()=>setView(v)}>{v}</button>)}</nav>{view==='A/B'?<AbTestsPanel publisherId={fixture.site} endpoint={'/api/publishers/'+fixture.site+'/ab-tests'}/>:view==='Export'?<ExportPanel publisherId={fixture.site} site={{id:fixture.site,name:'Controlled 341 site',domain:'publisher.fixture.invalid',gamPath:'/1234/reporting/',currentVersion:'controlled341'}}/>:view==='Revenue'?<RevenueControls publisherId={fixture.site}/>:<RevenueReviewPanel plan={fixture.plan}/>}</main>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:out,jsx:'automatic',format:'iife',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
for(const file of result.outputFiles)await writeFile(out+(file.path.endsWith('.css')?'/fixture.css':'/fixture.js'),file.text);
await writeFile(out+'/fixtures.json',JSON.stringify({scope:'Actual minified React with explicit controlled API payloads and source/loader adapters. No native ads, public registration, collector or production publisher changes.',cases},null,2)+'\n');
console.log(out);
