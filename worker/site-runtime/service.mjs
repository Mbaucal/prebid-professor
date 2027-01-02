import {configurationErrorMessage as html3414Preview4ConfigurationError} from '../runtime-3414-preview4/configuration-error.mjs';
import {configurationErrorMessage as html3414Preview3ConfigurationError} from '../runtime-3414-preview3/configuration-error.mjs';
import {configurationErrorMessage as html3414Preview2ConfigurationError} from '../runtime-3414-preview2/configuration-error.mjs';
import {configurationErrorMessage as html3414ConfigurationError} from '../runtime-3414/configuration-error.mjs';
import {appendCompilerGenerationReceipt} from '../../scripts/active-compiler-executor.mjs';
import {sha256} from '../runtime/prebid-artifact-check.mjs';
/** Site-scoped built-in settings. The caller must authenticate and enforce its
 * environment/site boundary before entering. No templates, migrations or publish. */
import { readPreviewSnapshot } from '../runtime/builtin-preview-service.mjs';
import { digest } from '../runtime/preview-snapshot.mjs';
import { pinRuntime } from '../runtime/version-pin.mjs';
import { describeRuntimeReleases, runtimeReleaseHistory } from '../runtime/runtime-release-history.mjs';
import { runtimeCatalog, descriptorForPin, previewInput, prepareSiteRuntimeSelection, readPinnedSiteRuntime, buildArtifactCandidate } from '../test-workspace/runtime-catalog.mjs';
import { readPositions, normalizeOverlay, normalizeLazy } from './position-settings.mjs';
import { takeOverForBuild } from '../test-workspace/takeover-settings.mjs';
import { zipSync } from 'fflate';
import { siteSetupState } from './setup-state.mjs';
import { loadingSummary } from './loading-summary.mjs';
import { initializeMissingUserSync } from '../user-id-config.ts';
import { assertSnapshotCompilerCompatibility } from '../compiler-input-compatibility.mjs';
import { refreshSummary } from './refresh-summary.mjs';
import { recommendedRuntimeRelease } from '../../shared/runtime-notices.mjs';
import {normalizeAdaptiveTimeout,requireAdaptiveTimeoutRuntime} from '../../shared/auction-timeout/settings.mjs';
import {configurationErrorMessage} from '../runtime/configuration-error.mjs';
import {adaptiveTimeoutValidationMessage} from '../../shared/admin/adaptive-timeout.mjs';
import {normalizePlacementSignal,normalizePlacementSignals} from '../../shared/placement-signals/settings-v1.mjs';
import {placementSignalsValidationMessage} from '../../shared/admin/placement-signals.mjs';
import {publicMainRuntimeCatalog,publicMainRuntimeHistory,requirePublicMainRuntime,publicMainRuntimeMessage} from './public-runtime-policy.mjs';
import {isHtml341Runtime,isHtml3413Runtime,isHtml3414Runtime,isHtml3414Preview2Runtime,isHtml3414Preview3Runtime,isHtml3414Preview4Runtime} from '../../shared/runtime-html/artifact-profile.mjs';
import {runtimeVersionPrebidBuildIntent} from './prebid-build-intent.mjs';
import {isManagedIntegrationRuntime} from '../../shared/integration-kit/profiles.mjs';
import {configurationErrorMessage as html3413ConfigurationError} from '../runtime-3413/configuration-error.mjs';
import {configurationErrorMessage as html3412ConfigurationError} from '../runtime-3412/configuration-error.mjs';

export class SiteRuntimeError extends Error { constructor(message,status=422){super(message);this.status=status;} }
const fail=(message,status)=>{throw new SiteRuntimeError(message,status);};
const specs=[
 ['site','publishers',['id','name','domain','gam_path'],'id=? LIMIT 1',true],
 ['config','publisher_configs',['config_json'],'publisher_id=? LIMIT 1',true],
 ['units','ad_units',['code','type','media_type','size_map_key','enabled','sort_order'],'publisher_id=? ORDER BY sort_order,code'],
 ['bidders','bidders',['bidder','params_json','account_json','enabled'],'publisher_id=? ORDER BY bidder'],
 ['overrides','bidder_overrides',['bidder','scope_type','scope_key','params_json','enabled'],'publisher_id=? ORDER BY bidder,scope_type,scope_key'],
 ['maps','size_maps',['name','map_json'],'publisher_id=? ORDER BY name'],
 ['rules','unit_rules',['rule_key','rule_json'],'publisher_id=? ORDER BY rule_key'],
 ['prebidBuilds','prebid_builds',['id','publisher_id','version','file_key','modules_json','status','uploaded_at'],"publisher_id=? AND status='current' ORDER BY uploaded_at DESC,id LIMIT 2"],
];
const keys=(value,expected)=>{if(!value||Array.isArray(value)||typeof value!=='object'||Object.keys(value).sort().join('|')!==[...expected].sort().join('|'))fail('Use the displayed settings fields only.');};
async function read(env,siteId){
 if(!/^[a-z0-9][a-z0-9-]{0,97}$/.test(siteId))fail('Invalid site ID.',400);
 const db=env.DB?.withSession('first-primary');if(!db)fail('Site storage is unavailable.',503);
 const exists=await db.prepare('SELECT id FROM publishers WHERE id=? LIMIT 1').bind(siteId).first();
 if(!exists)fail('Site not found.',404);
 return readPreviewSnapshot(db,siteId,{includePrebid:true});
}
/** The exact reviewed snapshot is compared inside the UPDATE and audit batch.
 * No extra assertion table or schema change is required in the main app. */
export async function commitSiteConfiguration(env,snapshot,configJson,actor,{activation=null,audit=null}={}){
 const siteId=snapshot.site.id,conditions=[],args=[];
 for(const [key,table,columns,where,single] of specs){
  const rows=single?[snapshot[key]]:snapshot[key];
  conditions.push(`(SELECT json_group_array(json_array(${columns.join(',')})) FROM (SELECT ${columns.join(',')} FROM ${table} WHERE ${where}))=?`);
  args.push(siteId,JSON.stringify(rows.map(row=>columns.map(c=>row[c]))));
 }
 if(activation){
  const columns=specs.find(([key])=>key==='prebidBuilds')[2];
  conditions.push(`(SELECT json_array(${columns.join(',')}) FROM prebid_builds WHERE publisher_id=? AND id=?)=?`);
  args.push(siteId,activation.id,JSON.stringify(columns.map(c=>activation[c])));
 }
 const changed=configJson!==snapshot.config.config_json;
 const db=env.DB.withSession('first-primary');let result;
 try{result=await db.batch([
  db.prepare(`UPDATE publisher_configs SET config_json=?,config_hash=CASE WHEN ? THEN NULL ELSE config_hash END,updated_at=CASE WHEN ? THEN ? ELSE updated_at END WHERE publisher_id=? AND ${conditions.join(' AND ')}`).bind(configJson,Number(changed),Number(changed),new Date().toISOString(),siteId,...args),
  ...(activation?[
   db.prepare(`UPDATE prebid_builds SET status=CASE WHEN id=? THEN 'current' ELSE 'archived' END WHERE publisher_id=? AND (status='current' OR id=?) AND changes()=1`).bind(activation.id,siteId,activation.id),
   db.prepare("INSERT INTO audit_log (id,actor,action,publisher_id,entity_type,entity_id,details_json) SELECT ?,?,'prebid_build.activated',?,'prebid_build',?,? WHERE changes()>0").bind(crypto.randomUUID(),actor,siteId,activation.id,JSON.stringify({version:activation.version,fileKey:activation.file_key,runtimeSelectionSynchronized:true})),
  ]:[db.prepare('INSERT INTO audit_log (id,actor,action,publisher_id,entity_type,entity_id,details_json) SELECT ?,?,?,?,?,?,? WHERE changes()=1 AND ?=1').bind(crypto.randomUUID(),actor,audit?.action??'builtin_runtime.settings_saved',siteId,audit?.entityType??null,audit?.entityId??null,JSON.stringify(audit?.details??{kind:'site-runtime-settings',published:false}),Number(changed))]),
 ]);}catch{fail('The save result is unconfirmed. Reload this site before trying again.',503);}
 if(result?.some(r=>r.success!==true))fail('The save result is unconfirmed. Reload this site before trying again.',503);
 if(result?.[0]?.meta?.changes!==1)fail('Site settings changed in another tab. Reload this site before saving.',409);
 return {changed,persisted:true,publishable:false};
}
export async function siteRuntimeSettings(env,siteId,{testOnly=false}={}){
 const saved=await read(env,siteId),config=JSON.parse(saved.config.config_json);
 const catalog=testOnly?runtimeCatalog:publicMainRuntimeCatalog(runtimeCatalog);
 // Operator recommendation only. Historical pins and catalog order remain
 // available to the checked readers; saving a new pin is still explicit.
 const recommended=recommendedRuntimeRelease(runtimeReleaseHistory);
 const current=recommended&&catalog.find(r=>r.id===recommended.id&&r.version===recommended.version&&r.codeSha256===recommended.codeSha256&&r.channel==='stable');
 const pin=config.builtinRuntimeSelection?.runtime;let validationIssue=null,preview=null;
 try{if(pin){const descriptor=descriptorForPin(pin);if(!testOnly)requirePublicMainRuntime(pin);assertSnapshotCompilerCompatibility(saved,descriptor);preview=previewInput(saved,descriptor,'20000101_000000');}}catch(e){validationIssue=adaptiveTimeoutValidationMessage(e)??(testOnly?e.message:publicMainRuntimeMessage(e));}
 const positions=readPositions(config,saved.units),sticky=config.runtimeControls?.sticky;
 let placementSignals,placementIssue=null;
 try{placementSignals=normalizePlacementSignals(config.runtimeControls?.placementSignals,saved.units);}catch(e){placementSignals=normalizePlacementSignals();placementIssue=placementSignalsValidationMessage(e)??configurationErrorMessage(e);}
 const stickyId=Object.hasOwn(sticky??{},'bottomAdUnitId')?sticky.bottomAdUnitId:(saved.units.some(u=>u.code==='Sticky'&&u.enabled===1)?'Sticky':'');
 let adaptivePolicy,adaptiveError=null;try{adaptivePolicy=normalizeAdaptiveTimeout(config.adaptiveAuctionTimeout);}catch(e){adaptivePolicy=normalizeAdaptiveTimeout();adaptiveError=configurationErrorMessage(e);}
 return {site:saved.site,revision:await digest(saved),selected:pin??null,validationIssue,enablePrebid:config.enablePrebid===true,...siteSetupState(saved),
  loadingSummary:loadingSummary(preview,saved.units,pin,validationIssue),
  refreshSummary:refreshSummary(preview,saved.units,pin,saved.rules),
  placementSignals:{supported:runtimeCatalog.some(r=>r.id===pin?.runtimeId&&r.version===pin?.runtimeVersion&&r.codeSha256===pin?.runtimeSha256&&r.capabilities.includes('prebid-placement-signals')),validationIssue:placementIssue},
  adaptiveTimeout:{policy:adaptivePolicy,validationIssue:adaptiveError,supported:runtimeCatalog.some(r=>r.id===pin?.runtimeId&&r.version===pin?.runtimeVersion&&r.codeSha256===pin?.runtimeSha256&&r.capabilities.includes('adaptive-auction-timeout')),baseMs:preview?.core?.defaultTimeout??2500},
  currentRuntime:current?{version:current.version,channel:current.channel,pin:pinRuntime(current)}:null,
  runtimes:catalog.map(r=>({version:r.version,channel:r.channel,pin:pinRuntime(r,{allowPreview:true})})),history:testOnly?describeRuntimeReleases(runtimeCatalog,pin):publicMainRuntimeHistory(describeRuntimeReleases(catalog,pin)),
  positions:saved.units.filter(u=>u.media_type==='banner'&&u.type!=='DRAFT').map(u=>({code:u.code,type:u.type,sizeMap:u.size_map_key,enabled:u.enabled===1,
   display:positions[u.code]?'takeover':stickyId===u.code?'sticky':'standard',overlay:positions[u.code]??null,
   signals:Object.hasOwn(placementSignals.units,u.code)?placementSignals.units[u.code]:normalizePlacementSignal(),
   lazy:Object.hasOwn(config.advancedUnitRules?.[u.code]??{},'lazy')?config.advancedUnitRules[u.code].lazy:JSON.parse(saved.rules.find(r=>r.rule_key===u.code)?.rule_json??'{}').lazy??null})),
  publishable:false};
}
export async function changeSiteRuntime(env,siteId,actor,body,{testOnly=false}={}){
 const saved=await read(env,siteId),config=JSON.parse(saved.config.config_json);
 if(typeof body?.revision!=='string'||body.revision!==await digest(saved))fail('Site settings changed. Reload before saving.',409);
 if(body.action==='auction-timeout'){
  keys(body,['action','revision','policy']);
  try{config.adaptiveAuctionTimeout=normalizeAdaptiveTimeout(body.policy);requireAdaptiveTimeoutRuntime(config,config.builtinRuntimeSelection?.runtime?descriptorForPin(config.builtinRuntimeSelection.runtime):null);}catch(e){fail(configurationErrorMessage(e));}
  return commitSiteConfiguration(env,saved,JSON.stringify(config),actor);
 }
 if(body.action==='version'||body.action==='setup'){
  const setupAction=body.action==='setup';
  keys(body,setupAction?['action','revision','runtime','allowPreview','enablePrebid']:['action','revision','runtime','allowPreview']);
  if(!testOnly)requirePublicMainRuntime(body.runtime);
  const enablePrebid=setupAction?body.enablePrebid:config.enablePrebid;
  if(typeof enablePrebid!=='boolean')fail('Choose GAM / AdX only or GAM + Prebid.');
  const html341=isHtml341Runtime(body.runtime);
  const html3414Preview4=isHtml3414Preview4Runtime(body.runtime),html3414Preview3=isHtml3414Preview3Runtime(body.runtime),html3414Preview2=isHtml3414Preview2Runtime(body.runtime),html3414=isHtml3414Runtime(body.runtime),html3413=isHtml3413Runtime(body.runtime);
  if(html3414Preview4||html3414Preview3||html3414Preview2||html3414||html3413||body.runtime?.runtimeId==='ad-runtime-3.41.2'&&body.runtime?.runtimeVersion==='3.41.2'){
   const prior=config.builtinRuntimeSelection?.runtime;
   const legacy=runtimeCatalog.find(row=>row.id===config.generatorProfileId);
   const known=legacy?{runtimeId:legacy.id,runtimeVersion:legacy.version}:null;
   const requiresMigration=pin=>pin?.runtimeId==='ad-runtime-3.30.4'&&pin?.runtimeVersion==='3.30.4'||isManagedIntegrationRuntime(pin);
   let recognizedPrior=false;
   try{descriptorForPin(prior);recognizedPrior=true;}catch{}
   // A verified built-in pin owns the current integration. Legacy metadata is
   // dormant after that explicit choice; an unknown or forged pin cannot hide it.
   if(requiresMigration(prior)||!recognizedPrior&&requiresMigration(known))fail('HTML '+body.runtime.runtimeVersion+' requires a separate integration migration from a React or managed integration profile. Keep the saved integration version until its HTML container and loader migration has been reviewed.');
   const projected={...saved,config:{...saved.config,config_json:JSON.stringify({...config,enablePrebid})}};
   try{assertSnapshotCompilerCompatibility(projected,descriptorForPin(body.runtime));}catch(e){fail((html3414Preview4?html3414Preview4ConfigurationError:html3414Preview3?html3414Preview3ConfigurationError:html3414Preview2?html3414Preview2ConfigurationError:html3414?html3414ConfigurationError:html3413?html3413ConfigurationError:html3412ConfigurationError)(e));}
  }
  // Setup readiness belongs to the target profile. A previous dual-mode null
  // SDK intent must not block an explicit legacy selection with its current file.
  const setupConfig=!html341&&isHtml341Runtime(config.builtinRuntimeSelection?.runtime)
   ? {...config,enablePrebid,builtinRuntimeSelection:undefined} : {...config,enablePrebid};
  const setup=siteSetupState({...saved,config:{...saved.config,config_json:JSON.stringify(setupConfig)}});
  if(!html341&&setup.nextStep==='prebid')fail(setup.setupMessage);
  if(setupAction&&!html341){
   try{previewInput({...saved,config:{...saved.config,config_json:JSON.stringify({...config,enablePrebid})}},descriptorForPin(body.runtime),'20000101_000000');}
   catch(e){fail(adaptiveTimeoutValidationMessage(e)??e.message);}
  }
  // Script setup preserves an existing 3.41 build choice. Only an explicit
  // Upload / Set current action may bind a replacement SDK for that script.
  const preference=runtimeVersionPrebidBuildIntent(config,body.runtime);
  const currentId=html341
   ? preference.id
   : enablePrebid?saved.prebidBuilds.length===1?saved.prebidBuilds[0].id:null:preference.present?preference.id:null;
  const plan=await prepareSiteRuntimeSelection({siteId,snapshot:saved,catalog:testOnly?runtimeCatalog:publicMainRuntimeCatalog(runtimeCatalog),expectedRevision:body.revision,
   selection:{runtime:body.runtime,allowPreview:body.allowPreview,enablePrebid,prebidBuildId:currentId}},env.BUILDS);
  const nextConfig=setupAction&&enablePrebid&&config.enablePrebid!==true&&!html341?JSON.stringify(initializeMissingUserSync(JSON.parse(plan.configJson))):plan.configJson;
  return commitSiteConfiguration(env,saved,nextConfig,actor);
 }
 if(body.action!=='position')fail('Unknown settings action.');
 keys(body,['action','revision','position']);keys(body.position,['code','display','overlay','lazy',...(Object.hasOwn(body.position??{},'signals')?['signals']:[])]);
 const p=body.position,unit=saved.units.find(u=>u.code===p.code&&u.media_type==='banner'&&u.type!=='DRAFT');
 if(!unit)fail('Choose an existing banner ad unit for this site.');
 if(!['standard','sticky','takeover'].includes(p.display))fail('Choose a display format.');
 const pin=config.builtinRuntimeSelection?.runtime;if(!pin)fail('Choose and save a Script version first.',409);
 const descriptor=descriptorForPin(pin),positions=readPositions(config,saved.units);
 config.runtimeControls??={};config.runtimeControls.sticky??={};
 if(p.display==='takeover'){
  if(!unit.enabled)fail('Enable this ad unit before selecting TakeOver.');
  if(Object.keys(positions).some(code=>code!==p.code))fail('This site already has a TakeOver position.');
  if(config.runtimeControls.takeOver?.enabled)fail('Move the earlier TakeOver into Ad positions before changing its display settings.');
  positions[p.code]=normalizeOverlay(p.overlay);
  if(positions[p.code].demand==='site'&&!config.enablePrebid&&!isHtml341Runtime(pin))fail('Enable Prebid for this site before selecting Prebid + GAM demand.');
 }else{if(p.overlay!==null)fail('Overlay options belong to TakeOver only.');delete positions[p.code];}
 const oldSticky=Object.hasOwn(config.runtimeControls.sticky,'bottomAdUnitId')?config.runtimeControls.sticky.bottomAdUnitId:(saved.units.some(u=>u.code==='Sticky'&&u.enabled===1)?'Sticky':'');
 if(p.display==='sticky'){if(!unit.enabled)fail('Enable this ad unit before selecting bottom Sticky.');config.runtimeControls.sticky.bottomAdUnitId=p.code;}
 else if(oldSticky===p.code)config.runtimeControls.sticky.bottomAdUnitId='';
 config.runtimeControls.adPositions=positions;
 // Older editor tabs omit signals and must preserve this independent metadata.
 if(Object.hasOwn(p,'signals')){
  let metadata,signal;
  try{metadata=normalizePlacementSignals(config.runtimeControls.placementSignals,saved.units);signal=normalizePlacementSignal(p.signals);}catch(e){fail(placementSignalsValidationMessage(e)??configurationErrorMessage(e));}
  Object.defineProperty(metadata.units,p.code,{value:signal,enumerable:true,writable:true,configurable:true});
  metadata=normalizePlacementSignals(metadata,saved.units);
  if(Object.keys(metadata.units).length)config.runtimeControls.placementSignals=metadata;
  else delete config.runtimeControls.placementSignals;
 }
 // A metadata-only save must not invent a per-unit lazy entry. Explicit null
 // still clears a saved unit override, including one in the basic unit rule.
 const lazy=normalizeLazy(p.lazy),previousAdvanced=Object.hasOwn(config.advancedUnitRules??{},p.code)?config.advancedUnitRules[p.code]:null;
 const basicLazy=JSON.parse(saved.rules.find(r=>r.rule_key===p.code)?.rule_json??'{}').lazy;
 if(lazy!==null||previousAdvanced||basicLazy!=null){
  // GAM codes can match Object.prototype names. Treat them as ordinary own keys.
  config.advancedUnitRules=Object.assign(Object.create(null),config.advancedUnitRules??{});
  config.advancedUnitRules[p.code]??={};
  config.advancedUnitRules[p.code].lazy=lazy;
 }
 const next={...saved,config:{config_json:JSON.stringify(config)}};
 previewInput(next,descriptor,'20000101_000000');
 return commitSiteConfiguration(env,saved,next.config.config_json,actor);
}
export async function siteRuntimeBundle(env,siteId,body,{testOnly=false,actor}={}){
 keys(body,['action','revision','acknowledge']);if(body.action!=='bundle'||body.acknowledge!==true)fail('Review this candidate before downloading.');
 const saved=await read(env,siteId);if(body.revision!==await digest(saved))fail('Site settings changed. Reload before generating.',409);
 if(!testOnly)requirePublicMainRuntime(JSON.parse(saved.config.config_json).builtinRuntimeSelection?.runtime);
 const selected=await readPinnedSiteRuntime({siteId,snapshot:saved,catalog:runtimeCatalog},env.BUILDS);
 const timestamp=new Date().toISOString().replace(/[-:]/g,'').replace('T','_').slice(0,15);
 const candidate=await buildArtifactCandidate({snapshot:selected.snapshot,pin:selected.pin,prebid:selected.prebid,takeOver:takeOverForBuild(saved),buildTimestamp:timestamp,countryTarget:testOnly?'test':'main'});
 if(await digest(await read(env,siteId))!==body.revision)fail('Site settings changed during generation. Generate again.',409);
 const zip=zipSync(Object.fromEntries(Object.entries(candidate.files).map(([name,bytes])=>[name,[bytes,{level:0,mtime:new Date('1980-01-01T00:00:00Z')}]])),{level:0});
 const contentSha256=await sha256(zip);
 await appendCompilerGenerationReceipt(env.DB,{siteId,actor,artifactId:`candidate-${contentSha256}`,contentSha256,
  hashKind:'zip-sha256',disposition:'generated',operation:'minify-builtin-candidate-download',
  inputs:[{kind:'configuration-snapshot',sha256:body.revision},{kind:'runtime-source',sha256:selected.pin.runtimeSha256}]});
 return new Response(zip,{headers:{'content-type':'application/zip','cache-control':'private, no-store','x-content-type-options':'nosniff','content-disposition':`attachment; filename="${siteId}-${selected.descriptor.version}-candidate.zip"`}});
}
export async function siteRuntimeResponse(request,env,siteId,actor,options={}){
 const headers={'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff'};
 const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
 try{
  if(request.method==='GET')return json(await siteRuntimeSettings(env,siteId,options));
  if(request.method!=='POST')return json({error:'Method not allowed.'},405);
  if((request.headers.get('content-type')??'').split(';')[0]!=='application/json')return json({error:'JSON required.'},415);
  const reader=request.body?.getReader();if(!reader)fail('JSON required.',400);
  let size=0;const chunks=[];try{for(;;){const item=await reader.read();if(item.done)break;size+=item.value.length;if(size>24000){await reader.cancel();fail('Request exceeds 24 KB.',413);}chunks.push(item.value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{fail('Invalid JSON.',400);}
  return body?.action==='bundle'?await siteRuntimeBundle(env,siteId,body,{...options,actor}):json(await changeSiteRuntime(env,siteId,actor,body,options));
 }catch(e){return json({error:e.status?(options.testOnly?e.message:publicMainRuntimeMessage(e)):'These saved settings need review before using this script version.'},e.status??422);}
}
