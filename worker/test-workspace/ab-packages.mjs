import {isHtml341Runtime} from '../../shared/runtime-html/artifact-profile.mjs';
import {createAbTest,listAbTests,readAbTest,readAbZip,readAbRecordBytes,proposeTestId,AB_TEST_ID,abSummary} from '../experiments/ab-store.mjs';
import {readDraftRelease} from '../runtime/draft-release-store.mjs';
import {sha256} from '../runtime/prebid-artifact-check.mjs';
import {appendCompilerGenerationReceipt} from '../../scripts/active-compiler-executor.mjs';
import {descriptorForPin} from './runtime-catalog.mjs';
import {inspectTestSchema} from './schema.mjs';
import {WorkspaceError,TEST_SITE,jsonBody} from './boundary.mjs';

export const TEST_AB_PACKAGES_PATH='/test-api/ab-packages';
const DRAFT_ID=/^builtin-draft-[a-f0-9]{64}$/;
const HASH=/^[a-f0-9]{64}$/;
const encoder=new TextEncoder();
const json=(body,headers,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,'content-type':'application/json; charset=utf-8'}});
const isolatedStore=env=>({isolation:'explicit-test-store',db:env.DB,bucket:env.BUILDS});
const supported=pin=>(pin?.runtimeId==='ad-runtime-3.40.1'&&pin?.runtimeVersion==='3.40.1')||isHtml341Runtime(pin);

function requireSupported(pin){
  if(!supported(pin))throw new WorkspaceError(422,'Choose two compatible saved 3.40.1, 3.41.0, 3.41.1 or 3.41.2 TEST versions. Other script versions are not enabled in this TEST flow.');
  // Verify the complete registered pin; the caller cannot supply or replace it.
  descriptorForPin(pin);
}
async function arms(env){
  const rows=await env.DB.withSession('first-primary').prepare("SELECT release_id,note,descriptor_json FROM builtin_draft_uploads WHERE publisher_id=? AND state='stored' ORDER BY created_at DESC,release_id LIMIT 20").bind(TEST_SITE).all();
  if(rows.success===false||!Array.isArray(rows.results))throw new WorkspaceError(503,'Saved TEST versions could not be read.');
  const result=[];
  for(const row of rows.results){
    const descriptor=JSON.parse(row.descriptor_json);
    if(descriptor?.siteId!==TEST_SITE||descriptor.releaseId!==row.release_id||!DRAFT_ID.test(row.release_id)||!HASH.test(descriptor.packageSha256??''))
      throw new WorkspaceError(409,'Saved TEST version metadata is inconsistent. No package was changed.');
    if(!supported(descriptor.runtime))continue;
    requireSupported(descriptor.runtime);
    result.push({id:row.release_id,name:typeof row.note==='string'&&row.note.trim()?row.note.trim():'Generated package',runtimeVersion:descriptor.runtime.runtimeVersion});
  }
  return result;
}
async function source(env,id){
  if(typeof id!=='string'||!DRAFT_ID.test(id))throw new WorkspaceError(422,'Choose a saved TEST version for both A and B.');
  // The same reader used by Download saved ZIP verifies ownership, every original
  // member and the immutable draft identity. It does not rebuild either arm.
  const saved=await readDraftRelease(isolatedStore(env),{siteId:TEST_SITE,releaseId:id});
  if(!saved)throw new WorkspaceError(404,'Saved TEST version not found. Reload the available versions.');
  requireSupported(saved.draft.runtime);
  return {files:saved.files,release:saved.draft};
}
function publicTest(record){
  return {...abSummary(record),loaderVersion:record.loader.version,pageCounting:Boolean(record.pageCounting)};
}
async function offlinePageCounting(a,b,testId){
  // These public, synthetic wire values exercise the counted loader. No intake,
  // collector, production capability or publisher origin is registered here.
  const seed=JSON.stringify({purpose:'isolated-test-ab-offline-v1',site:TEST_SITE,testId,a:a.release.id,b:b.release.id});
  const start=Date.parse(a.release.createdAt);
  if(!Number.isFinite(start))throw new WorkspaceError(409,'Saved TEST version creation time is inconsistent.');
  const day=new Date(start);day.setUTCHours(0,0,0,0);
  return {schemaVersion:1,id:'apc-'+await sha256(encoder.encode(seed)),
    endpoint:'https://collector.example.invalid/api/ab-page-counts/collect',
    capability:await sha256(encoder.encode('unregistered-offline-capability:'+seed)),
    origins:['https://publisher.example.invalid'],timeZone:'Europe/Belgrade',
    startsAt:day.toISOString(),endsAt:new Date(day.getTime()+30*86400000).toISOString(),
    population:'all-assigned-v1',retention:{pageHours:24,dailyDays:90}};
}

// Entered only after the existing TEST host/binding, session and same-origin
// guards. Site identity and storage bindings are never accepted from the body.
export async function testAbPackagesResponse(request,env,actor,headers){
  const url=new URL(request.url),path=url.pathname;
  if(!path.startsWith(TEST_AB_PACKAGES_PATH))return null;
  const item=path.match(/^\/test-api\/ab-packages\/(abx-[a-f0-9]{64})\/(download|record)$/);
  if(url.search)throw new WorkspaceError(400,'Unknown query. Choose a saved TEST A/B package.');
  if(path!==TEST_AB_PACKAGES_PATH&&!item)throw new WorkspaceError(404,'This TEST A/B operation is not available.');
  if(!['GET','POST'].includes(request.method)||(item&&request.method!=='GET'))throw new WorkspaceError(405,'Method not allowed.');
  if(typeof actor?.email!=='string'||!actor.email)throw new WorkspaceError(401,'Sign in to the TEST workspace.');
  if(!(await inspectTestSchema(env.DB)).ready)throw new WorkspaceError(409,'Prepare TEST data first.');
  try{
    if(item){
      const [,id,kind]=item;
      if(!AB_TEST_ID.test(id))throw new WorkspaceError(404,'Saved TEST A/B package not found.');
      if(kind==='download'){
        const saved=await readAbZip(env.BUILDS,TEST_SITE,id);
        return new Response(saved.bytes,{headers:{...headers,'content-type':'application/zip',
          'content-disposition':`attachment; filename="tessera-test-${saved.record.testId}-${id.slice(-12)}.zip"`,
          'x-content-sha256':saved.zipSha256}});
      }
      const saved=await readAbRecordBytes(env.BUILDS,TEST_SITE,id);
      return new Response(saved.bytes,{headers:{...headers,'content-type':'application/json; charset=utf-8',
        'content-disposition':`attachment; filename="tessera-test-${saved.record.testId}-record.json"`,
        'x-content-sha256':saved.recordSha256}});
    }
    if(request.method==='GET'){
      const listed=await listAbTests(env.BUILDS,TEST_SITE);
      const tests=[];
      for(const row of listed.tests){
        const saved=await readAbTest(env.BUILDS,TEST_SITE,row.id);
        tests.push(publicTest(saved.record));
      }
      return json({siteId:TEST_SITE,arms:await arms(env),tests,proposedTestId:await proposeTestId(env.BUILDS,TEST_SITE)},headers);
    }
    const body=await jsonBody(request,['name','testId','releaseA','releaseB','trafficBPercent','pageCounting'],4096);
    if(typeof body.pageCounting!=='boolean')throw new WorkspaceError(422,'Choose whether to include page-counting code for isolated QA.');
    const a=await source(env,body.releaseA),b=await source(env,body.releaseB);
    const pageCounting=body.pageCounting?await offlinePageCounting(a,b,body.testId):undefined;
    const saved=await createAbTest(env.BUILDS,{site:TEST_SITE,actor,a,b,name:body.name,testId:body.testId,
      trafficBPercent:body.trafficBPercent,reportingKey:'VersionId',...(pageCounting?{pageCounting}:{}),
      onGeneration:receipt=>appendCompilerGenerationReceipt(env.DB,{siteId:TEST_SITE,actor:actor.email,...receipt})});
    return json({created:saved.created,test:publicTest(saved.record)},headers,saved.created?201:200);
  }catch(error){
    if(error instanceof WorkspaceError)throw error;
    if(Number.isInteger(error?.status)&&error.status>=400&&error.status<500&&typeof error.message==='string')
      throw new WorkspaceError(error.status,error.message);
    throw new WorkspaceError(503,'The saved TEST A/B package could not be verified. Reload and retry the same Version ID. No live site was changed.');
  }
}
