// Controlled reporting adapters only: neither a registered loader/source proof
// nor generated/native serving qualification. Real lineage validators remain.
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {html341PackageFixture} from './html341-package-fixture.mjs';
import {html341SourceLineage} from '../../worker/experiments/html341-source.mjs';

export const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const encode=value=>new TextEncoder().encode(JSON.stringify(value));
const registry=JSON.parse(readFileSync('worker/experiments/ab-loader-registry.json','utf8'));
export const devLoaderPins=Object.fromEntries(['1.7.0','1.7.1'].map((version,index)=>[version,{sha256:String(index+7).repeat(64)}]));
const result=await build({stdin:{contents:`export {setFixtureRecord} from './worker/experiments/ab-store.mjs';
export * from './worker/experiments/ab-report-plan.mjs';
export * from './worker/experiments/gam-report-v2-plan.mjs';
export {previewAbMemoryMeasurements,validateAbMemoryMeasurement} from './worker/experiments/ab-measurement.mjs';`,resolveDir:process.cwd(),loader:'js'},
 bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'controlled-html341-reporting-boundary',setup(builder){
  builder.onResolve({filter:/ab-store\.mjs$/},()=>({path:'store',namespace:'controlled-html341-reporting'}));
  builder.onResolve({filter:/ab-bundle\.mjs$/},()=>({path:'bundle',namespace:'controlled-html341-reporting'}));
  builder.onResolve({filter:/ab-loader-registry\.json$/},()=>({path:'registry',namespace:'controlled-html341-reporting'}));
  builder.onLoad({filter:/.*/,namespace:'controlled-html341-reporting'},args=>({loader:'js',contents:args.path==='store'?`
    let record;export const AB_TEST_ID=/^abx-[a-f0-9]{64}$/;
    export function setFixtureRecord(value){record=value;}
    export async function readAbTest(_bucket,site,id){if(record?.site!==site||record?.id!==id)throw Object.assign(Error('Missing controlled record'),{status:404});return {record,recordSha256:'f'.repeat(64)};}`:args.path==='bundle'?`
    const pins=${JSON.stringify(devLoaderPins)};export function abGamIdentity(record){if(record.loader.sha256!==pins[record.loader.version]?.sha256)throw Error('Unsupported controlled loader');return {key:'VersionId',value:record.testId};}`:
    `export default ${JSON.stringify({...registry,...devLoaderPins})};`}));
 }}]});
const output=new URL('../../.generated/html341-reporting/controlled-api.mjs',import.meta.url);
await mkdir(new URL('./',output),{recursive:true});await writeFile(output,result.outputFiles[0].text);
export const reporting=await import(output.href);

export async function reportingPackages({main=false,prebidEnabled=false}={}){
 return Promise.all(['A','B'].map(async(side,index)=>{
  const fixture=html341PackageFixture({main,prebidEnabled});
  fixture.config.core={gamPath:'/1234/reporting/'};
  fixture.files['config.json']=encode(fixture.config);
  fixture.files['ads.min.js']=new TextEncoder().encode('/* controlled reporting '+side+' */');
  for(const name of ['config.json','ads.min.js'])fixture.manifest.files[name]={...fixture.manifest.files[name],sha256:hash(fixture.files[name]),byteSize:fixture.files[name].length};
  if(main)fixture.manifest.configHash=hash(fixture.files['config.json']);
  fixture.files['manifest.json']=encode(fixture.manifest);
  fixture.id=(main?'builtin-release-':'builtin-draft-')+String(index+1).repeat(64);
  fixture.release={id:fixture.id};
  fixture.lineage=await html341SourceLineage(fixture.files,fixture.manifest,fixture.config,main?'release':'candidate');
  return fixture;
 }));
}
export function reportingRecord(packages,{counted=false}={}){
 const loader=counted?'1.7.1':'1.7.0';
 return {id:'abx-'+'c'.repeat(64),site:packages[0].siteId,testId:'html341_reporting',trafficBPercent:50,
  loader:{version:loader,sha256:devLoaderPins[loader].sha256},
  arms:Object.fromEntries(['A','B'].map((side,index)=>[side,{release:packages[index].id,runtimeVersion:'3.41.0',sha256:hash(packages[index].files['ads.min.js'])}])),
  prebid:packages[0].prebidBuild?{sha256:packages[0].prebidBuild.sha256,version:packages[0].prebidBuild.version}:null,
  nativeBootstrap:packages[0].config.nativeBootstrap,sources:Object.fromEntries(['A','B'].map((side,index)=>[side,packages[index].lineage])),
  bundle:{zipSha256:'d'.repeat(64)}};
}
export const reportInput={networkCode:'1234',inventoryPath:'/1234/reporting/',startDate:'2026-12-18',endDate:'2026-12-19',currency:'EUR',timeZone:'Europe/Belgrade',revenueBasis:'net',revenueMetric:'total'};
export const detailedReportInput={...reportInput,purpose:'overall',metricFamily:'total',scope:{orderIds:[],lineItemIds:[]},dimensions:[],metrics:['impressions','revenue'],sourceColumns:{},compatibilityMode:'off'};
