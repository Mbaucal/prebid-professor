import { zipSync } from 'fflate';
import { activeCompilerExecutor, appendCompilerGenerationReceipt } from '../../scripts/active-compiler-executor.mjs';
import { readPreviewSnapshot } from '../runtime/builtin-preview-service.mjs';
import { digest } from '../runtime/preview-snapshot.mjs';
import { pinRuntime } from '../runtime/version-pin.mjs';
import { sha256 } from '../runtime/prebid-artifact-check.mjs';
import { mainNativeQaCatalog, prepareSiteRuntimeSelection, readPinnedSiteRuntime, buildArtifactCandidate } from './runtime-catalog.mjs';
import { assertWorkspaceSiteScope } from './site-draft.mjs';
import { takeOverForBuild } from './takeover-settings.mjs';
import { TEST_SITE } from './boundary.mjs';
import { readState, changeState, putPrivate } from './main-native-qa-store.mjs';
import { readState as readTestState } from './native-qa-store.mjs';
import { MAIN_PROFILES, mainProfile, admitMainInput, check, exact, HASH, QA_TTL, MAX_INPUTS, MAX_REQUESTS, ROLES, active } from './main-native-qa-contract.mjs';

async function savedSnapshot(env){
  const saved=await readPreviewSnapshot(env.DB.withSession('first-primary'),TEST_SITE,{includePrebid:true});
  assertWorkspaceSiteScope(saved);return saved;
}
export function assertMainGenerationSnapshot(saved,pin,expected){
  check(saved?.site?.id===TEST_SITE&&Array.isArray(saved.units)&&saved.units.length===pin.unitCount
    &&Array.isArray(saved.maps)&&saved.maps.length===pin.mapCount&&Array.isArray(saved.prebidBuilds)
    &&saved.prebidBuilds.length===1,'The isolated original-generation inventory changed. Review it before continuing.',409);
  check(HASH.test(expected)&&HASH.test(pin.snapshotRevision)&&pin.snapshotRevision===expected,'The original-generation snapshot is not the reviewed revision.',409);
}
export async function mainGenerationState(env){
  try{const saved=await savedSnapshot(env),snapshotRevision=await digest(saved);return {snapshotRevision,available:Object.values(MAIN_PROFILES).some(pin=>pin.generation===true&&pin.snapshotRevision===snapshotRevision)};}
  catch{return {snapshotRevision:null,available:false};}
}

/** Same published builder, compiler and fixed-metadata ZIP path as
 * siteRuntimeBundle. Only in-memory runtime/mode proposals change; this module
 * never calls a configuration writer, package-slot saver, SDK uploader or deploy.
 */
export async function generateMainOriginals(env,actor,body,{findGeneration,inspectOriginal,time=Date.now()}={}){
  check(exact(body,['revision','profile','snapshotRevision','acknowledge'])&&body.acknowledge===true,
    'Review the isolated snapshot before generating candidate originals.');
  const pin=mainProfile(body.profile);check(pin.generation===true,'This profile uses its unchanged prepared originals.');
  check(typeof env.TEST_DEPLOY_SECRET==='string'&&env.TEST_DEPLOY_SECRET.length>=32,'The existing private transfer connection is unavailable.',503);
  check(activeCompilerExecutor()?.name==='terser-compatible-security','The published original compiler is unavailable.',503);
  const before=await readState(env.BUILDS);check(before.state.revision===body.revision,'Compatibility checks changed. Reload before continuing.',409);
  check(before.state.inputs.length+3<=MAX_INPUTS&&before.state.generationSets.length<MAX_REQUESTS,
    'Private original-generation history is full. Existing evidence is retained.',409);
  const saved=await savedSnapshot(env),snapshotRevision=await digest(saved);
  assertMainGenerationSnapshot(saved,pin,body.snapshotRevision);
  check(snapshotRevision===body.snapshotRevision,'The isolated snapshot changed. Reload before generating.',409);
  const runtimeCatalog=mainNativeQaCatalog();
  const descriptor=runtimeCatalog.find(item=>item.id===pin.runtimeId&&item.version===pin.version&&item.codeSha256===pin.sha256);
  check(descriptor,'The exact candidate generator is unavailable.',409);
  // This existing operator's compiler receipts anchor access to the private
  // TEST fixture. A transfer credential alone cannot choose another account.
  const control=MAIN_PROFILES.control3414,legacy=(await readTestState(env.BUILDS)).state;
  for(const role of ROLES){
    const row=legacy.inputs.find(item=>item.actor===actor&&item.zipSha256===control.originals[role].sha256&&active(item,time));
    check(row,'The prepared control originals are unavailable for this account.',409);
    await findGeneration(env,actor,row.zipSha256,time);
  }
  const id=crypto.randomUUID(),expiresAt=time+QA_TTL;
  await changeState(env.BUILDS,body.revision,state=>{
    check(state.inputs.length+3<=MAX_INPUTS&&state.generationSets.length<MAX_REQUESTS,'Private original-generation history is full.',409);
    state.generationSets.unshift({id,actor,profile:body.profile,snapshotRevision,createdAt:new Date(time).toISOString(),expiresAt,status:'preparing',inputIds:{}});
  });
  const inputIds={};let working=structuredClone(saved);
  try{
    for(const [index,role] of ROLES.entries()){
      const enabled=role!=='off';
      // Reopen the transient OFF proposal before planning ON again. This is
      // an in-memory JSON roundtrip, not evidence of a database save/reopen.
      if(role==='onRoundtrip')working=JSON.parse(JSON.stringify(working));
      const plan=await prepareSiteRuntimeSelection({siteId:TEST_SITE,snapshot:working,catalog:runtimeCatalog,
        expectedRevision:await digest(working),selection:{runtime:pinRuntime(descriptor,{allowPreview:true}),allowPreview:true,
          enablePrebid:enabled,prebidBuildId:saved.prebidBuilds[0].id}},env.BUILDS);
      working={...working,config:{...working.config,config_json:plan.configJson}};
      const selected=await readPinnedSiteRuntime({siteId:TEST_SITE,snapshot:working,catalog:runtimeCatalog},env.BUILDS);
      if(enabled)check(selected.prebid?.report?.build?.sha256===pin.sdkSha256&&selected.prebid.report.build.byteSize===pin.sdkByteSize,
        'The preserved private SDK changed.',409);
      const buildTimestamp=new Date(time+index*1000).toISOString().replace(/[-:]/g,'').replace('T','_').slice(0,15);
      const compilerSnapshotSha256=await digest(selected.snapshot);
      const candidate=await buildArtifactCandidate({snapshot:selected.snapshot,pin:selected.pin,prebid:selected.prebid,
        takeOver:takeOverForBuild(working),buildTimestamp,countryTarget:'test'});
      check(candidate.manifest?.configHash===compilerSnapshotSha256,'The candidate manifest differs from the exact compiler snapshot.',409);
      const bytes=zipSync(Object.fromEntries(Object.entries(candidate.files).map(([name,content])=>[name,[content,{level:0,mtime:new Date('1980-01-01T00:00:00Z')}]])),{level:0});
      check(await digest(await savedSnapshot(env))===snapshotRevision,'The isolated snapshot changed during generation. Existing settings were retained.',409);
      const zipSha256=await sha256(bytes);
      await appendCompilerGenerationReceipt(env.DB,{siteId:TEST_SITE,actor,artifactId:'candidate-'+zipSha256,contentSha256:zipSha256,
        hashKind:'zip-sha256',disposition:'generated',operation:'minify-builtin-candidate-download',
        inputs:[{kind:'configuration-snapshot',sha256:snapshotRevision},{kind:'runtime-source',sha256:pin.sha256},
          {kind:'compiler-snapshot',sha256:compilerSnapshotSha256}]});
      const generation=await findGeneration(env,actor,zipSha256,Date.now()),metadata=await inspectOriginal(bytes,generation,body.profile);
      const row={id:crypto.randomUUID(),actor,profile:body.profile,generatedSetId:id,generatedRole:role,snapshotRevision,
        zipSha256,zipByteSize:bytes.length,...metadata,createdAt:new Date(time).toISOString(),expiresAt};
      admitMainInput(row,role,body.profile);
      await putPrivate(env.BUILDS,'inputs',bytes);
      await changeState(env.BUILDS,undefined,state=>{
        const set=state.generationSets.find(item=>item.id===id);check(set?.status==='preparing'&&set.actor===actor,'Original generation ownership changed.',409);
        check(state.inputs.length<MAX_INPUTS,'Private original-generation history is full.',409);
        state.inputs.push(row);set.inputIds[role]=row.id;
      });
      inputIds[role]=row.id;
    }
    check(await digest(await savedSnapshot(env))===snapshotRevision,'The isolated snapshot changed during generation.',409);
    const state=await changeState(env.BUILDS,undefined,latest=>{
      const set=latest.generationSets.find(item=>item.id===id);check(set?.status==='preparing'&&ROLES.every(role=>set.inputIds[role]===inputIds[role]),'Original generation is incomplete.',409);
      const on=latest.inputs.find(item=>item.id===inputIds.on),reopened=latest.inputs.find(item=>item.id===inputIds.onRoundtrip);
      check(on.normalizedConfigSha256===reopened.normalizedConfigSha256,'The reopened ON original differs from the initial ON configuration.',409);set.status='complete';
    });
    return {generationSetId:id,profile:body.profile,snapshotRevision,inputIds,revision:state.revision};
  }catch(error){
    await changeState(env.BUILDS,undefined,state=>{const set=state.generationSets.find(item=>item.id===id);if(set?.status!=='preparing')return false;set.status='failed';});
    throw error;
  }
}
