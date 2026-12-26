import {appendCompilerGenerationReceipt,prepareCompilerGenerationReceipt} from '../../scripts/active-compiler-executor.mjs';
import { readPreviewSnapshot } from '../runtime/builtin-preview-service.mjs';
import { digest } from '../runtime/preview-snapshot.mjs';
import { sha256 } from '../runtime/prebid-artifact-check.mjs';
import { describeCandidate, saveDraftRelease, readDraftRelease, hasPublisherIntegration } from '../runtime/draft-release-store.mjs';
import { runtimeCatalog, readPinnedSiteRuntime, buildArtifactCandidate, previewInput } from '../test-workspace/runtime-catalog.mjs';
import { takeOverForBuild } from '../test-workspace/takeover-settings.mjs';
import { zipSync } from 'fflate';
import {requireSupportedCacheGenerator} from './prebid-cache-settings.mjs';
import {savedScriptNeeds,scriptGuidance} from './script-version-guidance.mjs';
import { knownConfigurationError } from '../runtime/configuration-error.mjs';
import { siteSetupState } from './setup-state.mjs';
import { artifactResponseHeaders } from '../artifact-response-headers.ts';
import { refreshSummary } from './refresh-summary.mjs';
import { assertPinnedRuntime } from '../runtime/version-pin.mjs';
import {expectedIntegrationKitFiles,isManagedIntegrationRuntime,normalizeIntegrationKitFormat,managedPackageInventory} from '../../shared/integration-kit/profiles.mjs';
import {assertManagedPackagePin,assertManagedIntegrationMetadata} from '../managed-display-package.mjs';
import {packageFileName} from '../../shared/integration-kit/path.mjs';
import {requirePublicMainRuntime,publicMainRuntimeMessage} from './public-runtime-policy.mjs';
import {isHtml341Runtime,html341PackageInventory,assertHtml341PackageMetadata,assertHtml341NativeIntegrity} from '../../shared/runtime-html/artifact-profile.mjs';
import {publisherIntegrationCsv} from '../../shared/publisher-compatibility/package-profile-current.mjs';

const encode=new TextEncoder(),decode=new TextDecoder('utf-8',{fatal:true});
const ID=/^builtin-release-[a-f0-9]{64}$/;
const isReactDivPackage=pin=>pin?.runtimeId==='ad-runtime-3.30.4'&&pin.runtimeVersion==='3.30.4';
const hasDealsPlan=runtime=>[['ad-runtime-3.38.2','3.38.2'],['ad-runtime-3.38.1','3.38.1'],['ad-runtime-3.35.4','3.35.4'],['ad-runtime-3.35.3','3.35.3'],['ad-runtime-3.35.2','3.35.2'],['ad-runtime-3.35.1','3.35.1'],['ad-runtime-3.35.0','3.35.0'],['ad-runtime-3.33.0','3.33.0'],['ad-runtime-3.32.0','3.32.0'],['ad-runtime-3.31.0','3.31.0'],['ad-runtime-3.30.3','3.30.3'],['ad-runtime-3.30.2','3.30.2'],['ad-runtime-3.30.1','3.30.1'],['ad-runtime-3.30.0','3.30.0'],['tessera-3.29.0','3.29.0'],['tessera-3.28.0','3.28.0'],['tessera-3.27.0','3.27.0'],['tessera-3.26.0','3.26.0'],['tessera-3.25.1','3.25.1'],['tessera-3.25.0','3.25.0'],['tessera-3.24.0','3.24.0'],['tessera-3.22.2','3.22.2'],['tessera-3.23.0','3.23.0'],['tessera-3.22.1','3.22.1'],['tessera-3.22.0','3.22.0'],['tessera-3.21.2','3.21.2'],['tessera-3.21.1','3.21.1'],['tessera-3.21.0','3.21.0'],['tessera-3.20.1','3.20.1'],['tessera-3.20.0','3.20.0'],['tessera-3.19.1','3.19.1'],['tessera-3.19.0','3.19.0'],['tessera-3.18.0','3.18.0'],['tessera-3.17.0','3.17.0'],['tessera-3.16.2','3.16.2'],['tessera-3.16.1','3.16.1'],['tessera-3.16.0','3.16.0'],['tessera-revenue-preview-1','3.16.0-revenue.preview.1'],['tessera-revenue-preview-2','3.16.0-revenue.preview.2'],['tessera-revenue-preview-3','3.16.0-revenue.preview.3']].some(([id,version])=>runtime?.runtimeId===id&&runtime?.runtimeVersion===version)&&runtime?.capabilities?.includes('prebid-deals');
const check=(ok,message,status=409)=>{if(!ok)throw Object.assign(new Error(message),{status});};
const db=env=>env.DB.withSession('first-primary');
const snapshot=(env,site)=>readPreviewSnapshot(db(env),site,{includePrebid:true});
const key=(site,id,name)=>`publishers/${site}/releases/${id}/${name}`;
const type=name=>name.endsWith('.js')?'application/javascript':name.endsWith('.json')?'application/json':name.endsWith('.css')?'text/css':name.endsWith('.html')?'text/html':'text/plain';
const zip=files=>zipSync(Object.fromEntries(Object.entries(files).map(([n,b])=>[n,[b,{level:0,mtime:new Date(1980,0,1)}]])),{level:0});
const payload=row=>({id:row.id,version:row.version,status:row.status,notes:row.notes,createdAt:row.created_at,publishedAt:row.published_at});
export async function packageState(env,site,{testOnly=false}={}){
 const saved=await snapshot(env,site),revision=await digest(saved);let error=null,selected=null,refused=false,publicBlocked=false;
 try{if(!testOnly)requirePublicMainRuntime(JSON.parse(saved.config.config_json).builtinRuntimeSelection?.runtime);selected=await readPinnedSiteRuntime({siteId:site,snapshot:saved,catalog:runtimeCatalog},env.BUILDS);}
 catch(e){error=testOnly?e.message:publicMainRuntimeMessage(e);const pin=JSON.parse(saved.config.config_json).builtinRuntimeSelection?.runtime;publicBlocked=e?.code==='main_runtime_unavailable';refused=publicBlocked||(e?.code==='unsupported_configuration'&&knownConfigurationError(e))||isManagedIntegrationRuntime(pin);}
 // A configuration error does not erase a valid saved script choice. Display
 // only a catalog-verified pin; readiness still requires the complete check.
 let displayPin=selected?.pin??null;
 if(!displayPin){try{
  const pin=JSON.parse(saved.config.config_json).builtinRuntimeSelection?.runtime;
  const descriptor=runtimeCatalog.find(r=>r.id===pin?.runtimeId&&r.version===pin?.runtimeVersion);
  assertPinnedRuntime(pin,descriptor,{configSchemaVersion:1,capabilities:['config-preview']});
  displayPin=pin;
 }catch{}}
 const html341=isHtml341Runtime(displayPin);
 const reviewScriptSetup=isManagedIntegrationRuntime(displayPin)||isReactDivPackage(displayPin);
 const setup=siteSetupState(saved);if(error&&setup.setupMessage&&!reviewScriptSetup&&!publicBlocked&&!html341)error=setup.setupMessage;
 const warnings=selected?refreshSummary(previewInput(selected.snapshot,selected.descriptor,'20000101_000000'),saved.units,selected.pin,saved.rules).warnings:[];
 if(setup.userSyncWarning&&!isReactDivPackage(displayPin))warnings.push(setup.userSyncWarning);
 // Generate checks the saved settings against the selected script (an adaptive auction timeout, bidder accounts,
 // bidder rules and the other reasons Script setup shows) before bid caching, so a known refusal from that check stays
 // as Generate shows it. Otherwise the saved cache settings are checked against the script version the site selected:
 // the Script setup guidance for bidder accounts and bidder rules comes before the bid caching refusal, and only the
 // bid caching refusal sends the site to Demand.
 const cacheDescriptor=selected?.descriptor??runtimeCatalog.find(r=>r.id===displayPin?.runtimeId&&r.version===displayPin?.runtimeVersion);
 let cacheBlocked=false;if(!refused&&!(html341&&error))try{requireSupportedCacheGenerator(JSON.parse(saved.config.config_json),cacheDescriptor,saved.bidders??[]);}
 catch(e){let guidance=null;try{guidance=scriptGuidance(savedScriptNeeds(saved),cacheDescriptor);}catch{}error=guidance??e.message;cacheBlocked=!guidance;}
 const rows=await db(env).prepare("SELECT * FROM releases WHERE publisher_id=? AND version LIKE ? ORDER BY created_at DESC,id DESC LIMIT 50").bind(site,testOnly?'builtin-draft-%':'builtin-release-%').all();
 // Keep prior production packages reachable after selecting a built-in runtime.
 const earlier=testOnly?{results:[]}:await db(env).prepare(`SELECT r.*,
   EXISTS(SELECT 1 FROM audit_log a WHERE a.publisher_id=r.publisher_id AND
    ((a.entity_id=r.id AND a.action IN ('release.production_published','release.rolled_back')) OR
     (a.action='builtin_release.production' AND json_extract(a.details_json,'$.previousReleaseId')=r.id))) AS was_production
   FROM releases r WHERE r.publisher_id=? AND r.id NOT LIKE 'builtin-%' AND r.version NOT LIKE 'builtin-%'
   ORDER BY CASE WHEN r.status='production' OR EXISTS(SELECT 1 FROM audit_log a WHERE a.publisher_id=r.publisher_id AND a.action='builtin_release.production' AND json_extract(a.details_json,'$.previousReleaseId')=r.id) THEN 0 ELSE 1 END,was_production DESC,r.created_at DESC,r.id DESC LIMIT 50`).bind(site).all();
 return {site:saved.site,enablePrebid:JSON.parse(saved.config.config_json).enablePrebid===true,revision,ready:!error,error,warnings,...(html341?{generationIssue:error}:{}),nextStep:publicBlocked?'versions':cacheBlocked?'demand':error?(reviewScriptSetup?'versions':setup.nextStep):null,runtime:displayPin,testOnly,releases:rows.results.map(payload),earlierReleases:earlier.results.map(r=>({...payload(r),canRestore:r.status==='archived'&&Boolean(r.was_production)}))};
}
async function build(env,site,revision,stamp,testOnly,integrationKitFormat){
 const saved=await snapshot(env,site);check(await digest(saved)===revision,'Settings changed. Reload before generating.');
 if(!testOnly)requirePublicMainRuntime(JSON.parse(saved.config.config_json).builtinRuntimeSelection?.runtime);
 const selected=await readPinnedSiteRuntime({siteId:site,snapshot:saved,catalog:runtimeCatalog},env.BUILDS);
 let generationSnapshot=selected.snapshot;
 if(isManagedIntegrationRuntime(selected.pin)){
  const format=normalizeIntegrationKitFormat(integrationKitFormat);
  generationSnapshot=structuredClone(selected.snapshot);
  const config=JSON.parse(generationSnapshot.config.config_json);
  config.runtimeControls={...config.runtimeControls,integrationKitFormat:format};
  generationSnapshot.config.config_json=JSON.stringify(config);
 }else check(integrationKitFormat===undefined,'HTML/React integration kits require an explicitly selected managed integration script.',422);
 const candidate=await buildArtifactCandidate({snapshot:generationSnapshot,pin:selected.pin,prebid:selected.prebid,takeOver:takeOverForBuild(saved),buildTimestamp:stamp,countryTarget:testOnly?'test':'main'});
 check(await digest(await snapshot(env,site))===revision,'Settings changed during generation. Generate again.');
 await describeCandidate(site,candidate);
 return {candidate,saved};
}
/** Explicit generation creates a stored package, never changes a channel. */
export async function generatePackage(env,site,actor,body,{testOnly=false}={}){
 check(body&&['notes|revision','integrationKitFormat|notes|revision'].includes(Object.keys(body).sort().join('|')),'Use the displayed generation fields.',422);
 check(typeof body.notes==='string'&&body.notes.length<=160,'Use a release note of up to 160 characters.',422);
 const stamp=new Date().toISOString().replace(/[-:]/g,'').replace('T','_').slice(0,15);
 const {candidate,saved}=await build(env,site,body.revision,stamp,testOnly,body.integrationKitFormat);
 if(testOnly){
  check(site==='test-site','Only the existing TEST site is allowed.',403);
  const result=await saveDraftRelease({isolation:'explicit-test-store',db:env.DB,bucket:env.BUILDS},{siteId:site,candidate,actor,note:body.notes});
  await appendCompilerGenerationReceipt(db(env),{siteId:site,actor,artifactId:result.draft.id,
   contentSha256:result.draft.packageSha256,hashKind:'candidate-inventory-sha256',disposition:result.created?'created':'reused',
   operation:'minify-builtin-test-draft',inputs:[{kind:'configuration-snapshot',sha256:body.revision},
    {kind:'runtime-source',sha256:result.draft.runtime.runtimeSha256}]});
  return {release:{...result.draft,notes:result.draft.note},testOnly:true};
 }
 const {descriptor}=await describeCandidate(site,candidate);
 const id=`builtin-release-${descriptor.packageSha256}`,files={...candidate.files};
 const reactDiv=isReactDivPackage(descriptor.runtime),html341=isHtml341Runtime(descriptor.runtime);
 const stable316=html341||reactDiv||isManagedIntegrationRuntime(descriptor.runtime)||[['ad-runtime-3.40.1','3.40.1'],['ad-runtime-3.40.0','3.40.0'],['ad-runtime-3.39.0','3.39.0'],['ad-runtime-3.38.0','3.38.0'],['ad-runtime-3.38.2','3.38.2'],['tessera-3.16.0','3.16.0'],['tessera-3.16.1','3.16.1'],['tessera-3.16.2','3.16.2'],['tessera-3.17.0','3.17.0'],['tessera-3.18.0','3.18.0'],['tessera-3.19.0','3.19.0'],['ad-runtime-3.33.0','3.33.0'],['ad-runtime-3.32.0','3.32.0'],['ad-runtime-3.31.0','3.31.0'],['ad-runtime-3.30.3','3.30.3'],['ad-runtime-3.30.2','3.30.2'],['ad-runtime-3.30.1','3.30.1'],['ad-runtime-3.30.0','3.30.0'],['tessera-3.29.0','3.29.0'],['tessera-3.28.0','3.28.0'],['tessera-3.27.0','3.27.0'],['tessera-3.26.0','3.26.0'],['tessera-3.25.1','3.25.1'],['tessera-3.25.0','3.25.0'],['tessera-3.24.0','3.24.0'],['tessera-3.22.2','3.22.2'],['tessera-3.23.0','3.23.0'],['tessera-3.22.1','3.22.1'],['tessera-3.22.0','3.22.0'],['tessera-3.21.2','3.21.2'],['tessera-3.21.1','3.21.1'],['tessera-3.21.0','3.21.0'],['tessera-3.20.1','3.20.1'],['tessera-3.20.0','3.20.0'],['tessera-3.19.1','3.19.1']].some(([id,version])=>descriptor.runtime.runtimeId===id&&descriptor.runtime.runtimeVersion===version);
 // Store the reviewed output as a complete, immutable release with exact source pins.
 const created=new Date().toISOString();
 // Manual hosting matches Pages publication: the compact wrapper keeps the public name ads.js.
 const neutralPublic=html341||(descriptor.runtime.runtimeId==='ad-runtime-3.40.1'&&descriptor.runtime.runtimeVersion==='3.40.1')||(descriptor.runtime.runtimeId==='ad-runtime-3.40.0'&&descriptor.runtime.runtimeVersion==='3.40.0')||(descriptor.runtime.runtimeId==='ad-runtime-3.39.0'&&descriptor.runtime.runtimeVersion==='3.39.0')||reactDiv||isManagedIntegrationRuntime(descriptor.runtime)||(descriptor.runtime.runtimeId==='ad-runtime-3.38.2'&&descriptor.runtime.runtimeVersion==='3.38.2')||(descriptor.runtime.runtimeId==='ad-runtime-3.38.0'&&descriptor.runtime.runtimeVersion==='3.38.0')||(descriptor.runtime.runtimeId==='ad-runtime-3.33.0'&&descriptor.runtime.runtimeVersion==='3.33.0')||(descriptor.runtime.runtimeId==='ad-runtime-3.32.0'&&descriptor.runtime.runtimeVersion==='3.32.0')||(descriptor.runtime.runtimeId==='ad-runtime-3.31.0'&&descriptor.runtime.runtimeVersion==='3.31.0')||(descriptor.runtime.runtimeId==='ad-runtime-3.30.3'&&descriptor.runtime.runtimeVersion==='3.30.3')||(descriptor.runtime.runtimeId==='ad-runtime-3.30.2'&&descriptor.runtime.runtimeVersion==='3.30.2')||(descriptor.runtime.runtimeId==='ad-runtime-3.30.1'&&descriptor.runtime.runtimeVersion==='3.30.1')||(descriptor.runtime.runtimeId==='ad-runtime-3.30.0'&&descriptor.runtime.runtimeVersion==='3.30.0');
 // These exact new profiles need the wrapper to witness the initial CMP stub
 // before either native SDK starts. Historical package instructions stay intact.
 const consentLifecycle=[['ad-runtime-3.40.1','3.40.1'],['ad-runtime-3.40.0','3.40.0'],['ad-runtime-3.39.0','3.39.0'],['ad-runtime-3.38.0','3.38.0'],['ad-runtime-3.38.1','3.38.1'],['ad-runtime-3.38.2','3.38.2']].some(([id,version])=>descriptor.runtime.runtimeId===id&&descriptor.runtime.runtimeVersion===version)&&descriptor.runtime.capabilities.includes('consent-lifecycle');
 const nativeInstall=html341
  ? ` Keep the approved CMP stub first and synchronous. Load ads.js synchronously in the page head, right after the CMP stub, and load GPT (gpt.js) with async after ads.js. implementation.html is a minimal page that loads ads.js and then GPT after its example containers; that also works, because the wrapper starts its ad positions once the page has been parsed, as long as no GPT tag comes before ads.js. Remove the old wrapper, any other gpt.js tag and any separate prebid.js tag.${descriptor.prebidBuild?' Host the unchanged prebid.js next to ads.js; the wrapper loads its verified SDK once. The wrapper loads prebid.js with an integrity check (crossorigin="anonymous"), so when ads.js is served from another host than the page, that host must send an Access-Control-Allow-Origin header for prebid.js. If the CMP blocks scripts automatically (for example consentmanager autoblocking), exclude the prebid.js host from autoblocking, or serve ads.js and prebid.js from the page\'s own origin: a CMP that releases a held script by re-creating its tag stops Prebid for that page view. When prebid.js is blocked or fails to load, ads are requested without Prebid bids, after a wait of up to 3 seconds. Prebid loads its currency file from cdn.jsdelivr.net to convert bids to the ad server currency; if that file is slow or blocked (for example by a Content-Security-Policy or a blocker), bids in other currencies are rejected.':''}`
  : consentLifecycle
  ? ` Keep the approved CMP stub first. Load ads.js synchronously after the page's ad containers and before ${descriptor.prebidBuild?'the unchanged prebid.js and ':''}GPT. For the managed integration kit, use its loader, which preserves this order. A wrapper loaded after a native SDK cannot verify initial CMP handoff.`
  : descriptor.prebidBuild?' Upload prebid.js unchanged and load it before ads.js.':'';
 const install=`\nManual installation\nUpload ads.min.js and serve it under the public name ads.js${html341?'.':', at the script URL your pages already load.'}${neutralPublic?' Pages publication does the same.':" Tessera's Pages publication does the same."}${nativeInstall} ads.js in this archive is the readable review copy of the same script; do not upload it, and load the ${neutralPublic?'ad':'Tessera'} script only once. The other files are for review and page setup and are not published with the script: ${Object.keys(files).filter(n=>!['ads.js','ads.min.js','prebid.js'].includes(n)).sort().join(', ')}.\n`;
 // The frozen candidate text predates the readable saved ads.js; say which copy is hosted.
 if(stable316)files['README.txt']=encode.encode(decode.decode(files['README.txt']).replace('ads.js and ads.min.js have the same parser-validated behavior. Use one, never both.',`ads.js is the readable review copy of ads.min.js; both have the same parser-validated behavior. Of the two ${neutralPublic?'ad':'Tessera'} script copies, host only ads.min.js, under the public name ads.js (see Manual installation below).`)+`\nSaved release: ${id}\nStage and review this saved release before production.\n`+install);
 else {
  files['README.txt']=encode.encode(`Tessera release ${id}\nRuntime ${descriptor.runtime.runtimeVersion}\nGenerated from saved site settings. Stage and review before production. Prebid is ${descriptor.prebidBuild?'included':'disabled'}.\n`+install);
  if(files['gam-reporting.json'])files['README.txt']=encode.encode(decode.decode(files['README.txt'])+'\nGAM request reporting: see gam-reporting.json for all seven keys. GAM-only sends refresh labels without aq_* values. Enable custom key-value reporting in GAM before collecting results; downloading this package does not configure GAM. These labels are not impression, winner or revenue measurements.\n');
  if(files['deals-plan.json'])files['README.txt']=encode.encode(decode.decode(files['README.txt'])+'\nDeals and Outstream\nSee deals-plan.json for configured deals and the separate GAM setup plan. Configured Deal IDs do not create SSP deals or fabricate returned bids; use the returned bidder-specific deal/adId targeting.\nOutstream is a PubMatic / Prebid 11.34.0 pilot. Confirm the actual renderer ID and partner activation, VAST cache and compatible GAM/PUC creative. Saved Formats settings determine video dimensions; size-map mode selects the active breakpoint. Video renders only from the selected creative, and video-enabled positions do not automatically refresh. Keep the approved CMP. Staging review still needs the real partner player, layout and delivery; generating this package does not configure GAM or prove revenue.\n');
 }
 // Retain the compiler's readable source and compact artifact separately.
 // Existing saved releases keep their original files and manifest hashes.
 files['implementation.html']=encode.encode(decode.decode(files['implementation.html']).replace('REVIEW CANDIDATE ONLY.','STAGING REVIEW.').replace('Do not deploy to production.','Publish only after staging review.').replace('src="./ads.min.js"','src="./ads.js"'));
 const config={...JSON.parse(decode.decode(files['config.json'])),site:{id:site},version:id,enablePrebid:Boolean(descriptor.prebidBuild),demandMode:descriptor.prebidBuild?'prebid':'gam-adx-only'};
 files['config.json']=encode.encode(JSON.stringify(config,null,2)+'\n');
 const manifest={...candidate.manifest, snapshotHash:candidate.manifest.configHash,configHash:await sha256(files['config.json']),prebidEnabled:Boolean(descriptor.prebidBuild),demandMode:config.demandMode,kind:'builtin-runtime-release',completeRelease:true,releaseId:id,version:id,generatedAt:created,generatedBy:actor,status:'draft',files:{}};
 manifest.warnings=candidate.manifest.warnings.filter(w=>!w.startsWith('Candidate only.'));
 for(const [name,bytes] of Object.entries(files))if(name!=='manifest.json')manifest.files[name]={key:key(site,id,name),size:bytes.length,byteSize:bytes.length,sha256:await sha256(bytes)};
 files['manifest.json']=encode.encode(JSON.stringify(manifest,null,2)+'\n');
 // Never remove files after uncertain registration: a successful retry may own them.
 for(const [name,bytes] of Object.entries(files)){
  const hash=await sha256(bytes),path=key(site,id,name),existing=await env.BUILDS.get(path);
  if(existing){check(await sha256(await existing.arrayBuffer())===hash,'Existing package bytes differ.');continue;}
  await env.BUILDS.put(path,bytes,{onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{contentType:type(name),cacheControl:'private, no-store'},customMetadata:{sha256:hash,kind:'builtin-runtime-release'}});
  const stored=await env.BUILDS.get(path);check(stored&&await sha256(await stored.arrayBuffer())===hash,'Package upload is unconfirmed. Retry after reload.',503);
 }
 check(await digest(await snapshot(env,site))===body.revision,'Settings changed before registration. Generate again.');
 // Snapshot validation and registration are one SQL transaction. Configuration is never reset.
 const projections=[['publishers','id,name,domain,gam_path','id',saved.site,true],['publisher_configs','config_json','publisher_id',saved.config,true],['ad_units','code,type,media_type,size_map_key,enabled,sort_order','publisher_id',saved.units,false,'sort_order,code'],['bidders','bidder,params_json,account_json,enabled','publisher_id',saved.bidders,false,'bidder'],['bidder_overrides','bidder,scope_type,scope_key,params_json,enabled','publisher_id',saved.overrides,false,'bidder,scope_type,scope_key'],['size_maps','name,map_json','publisher_id',saved.maps,false,'name'],['unit_rules','rule_key,rule_json','publisher_id',saved.rules,false,'rule_key'],['prebid_builds','id,publisher_id,version,file_key,modules_json,status,uploaded_at','publisher_id',saved.prebidBuilds,false,'uploaded_at DESC,id'," AND status='current' LIMIT 2"]];
 const conditions=[],args=[];
 for(const [table,cols,where,rows,single,order,extra] of projections){conditions.push(`(SELECT json_group_array(json_array(${cols})) FROM (SELECT ${cols} FROM ${table} WHERE ${where}=?${extra?.includes('status')?" AND status='current'":''}${order?' ORDER BY '+order:''}${extra?' LIMIT 2':single?' LIMIT 1':''}))=?`);args.push(site,JSON.stringify((single?[rows]:rows).map(row=>cols.split(',').map(c=>row[c]))));}
 const generationReceipt=prepareCompilerGenerationReceipt(db(env),{siteId:site,actor,artifactId:id,
  contentSha256:await sha256(files['manifest.json']),hashKind:'manifest-sha256',disposition:'created',
  operation:'minify-builtin-release',onlyIfPreviousWrite:true,inputs:[{kind:'configuration-snapshot',sha256:body.revision},
   {kind:'runtime-source',sha256:descriptor.runtime.runtimeSha256}]});
 const result=await db(env).batch([
  db(env).prepare(`INSERT INTO releases(id,publisher_id,version,status,config_hash,ads_js_key,ads_min_js_key,prebid_js_key,config_key,manifest_key,notes,created_by,created_at) SELECT ?,?,?,'draft',?,?,?,?,?,?,?,?,? WHERE ${conditions.join(' AND ')} ON CONFLICT(id) DO NOTHING`).bind(id,site,id,manifest.configHash,key(site,id,'ads.js'),key(site,id,'ads.min.js'),manifest.prebidBuild?key(site,id,'prebid.js'):null,key(site,id,'config.json'),key(site,id,'manifest.json'),body.notes.trim()||null,actor,created,...args),
  db(env).prepare("INSERT INTO audit_log(id,actor,action,publisher_id,entity_type,entity_id,details_json) SELECT ?,?,'builtin_release.generated',?,'release',?,? WHERE changes()=1").bind(crypto.randomUUID(),actor,site,id,JSON.stringify({runtime:manifest.runtime.runtimeVersion})),
  ...(generationReceipt?[generationReceipt]:[]),
 ]);
 check(result[0].meta.changes===1,'Settings changed or package already exists. Reload releases.');
 return {release:payload(await db(env).prepare('SELECT * FROM releases WHERE publisher_id=? AND id=?').bind(site,id).first()),testOnly:false};
}
export async function readPackage(env,site,id,{testOnly=false,requestedFile=null}={}){
 if(testOnly){check(site==='test-site'&&/^builtin-draft-[a-f0-9]{64}$/.test(id),'Unknown TEST package.',404);const p=await readDraftRelease({isolation:'explicit-test-store',db:env.DB,bucket:env.BUILDS},{siteId:site,releaseId:id});check(p,'Package not found.',404);return {files:p.files,release:p.draft};}
 check(ID.test(id),'Unknown built-in release.',404);
 const row=await db(env).prepare('SELECT * FROM releases WHERE publisher_id=? AND id=?').bind(site,id).first();check(row&&row.version===id&&row.manifest_key===key(site,id,'manifest.json'),'Release not found.',404);
 const obj=await env.BUILDS.get(row.manifest_key);check(obj&&obj.size<=262144,'Release manifest is missing.');const bytes=new Uint8Array(await obj.arrayBuffer());
 check(await sha256(bytes)===obj.customMetadata?.sha256,'Manifest checksum differs.');const m=JSON.parse(decode.decode(bytes));
 check(m.kind==='builtin-runtime-release'&&m.completeRelease===true&&m.siteId===site&&m.releaseId===id&&m.version===id&&m.configHash===row.config_hash,'Release identity differs.');
 check(m.files&&typeof m.files==='object'&&!Array.isArray(m.files),'Invalid file inventory.');
 const html341=isHtml341Runtime(m.runtime),html341Names=html341PackageInventory(m.runtime,{prebidEnabled:m.mode?.effectivePrebid,includeManifest:false});
 if(html341Names)check(JSON.stringify(Object.keys(m.files).sort())===JSON.stringify(html341Names),'HTML 3.41 release file set differs.');
 let integrationFiles=[];
 if(isManagedIntegrationRuntime(m.runtime)){
  assertManagedPackagePin(m.runtime);
  check(typeof m.integrationKitFormat==='string','Managed integration format is missing.');
  integrationFiles=expectedIntegrationKitFiles(m.integrationKitFormat);
  const expected=managedPackageInventory(m.runtime,m.integrationKitFormat,{includeManifest:false,prebidEnabled:Boolean(m.prebidBuild)});
  check(JSON.stringify(Object.keys(m.files).sort())===JSON.stringify(expected),'Managed release file set differs.');
  check(m.files['config.json']?.sha256===m.configHash,'Managed configuration identity differs.');
 }
 check(['README.txt','ads.js','ads.min.js','config.json','div-export.csv','implementation.html','min-height.css','sticky.css'].every(n=>Object.hasOwn(m.files,n))&&Object.hasOwn(m.files,'prebid.js')===Boolean(m.prebidBuild),'Release file set differs.');
 check(Object.hasOwn(m.files,'deals-plan.json')===(html341?m.mode.effectivePrebid:Boolean(hasDealsPlan(m.runtime))),'Deals plan differs from the selected runtime.');
 const publisherFiles=hasPublisherIntegration(m.runtime)?['publisher-integration.csv']:[];
 check(Object.hasOwn(m.files,'publisher-integration.csv')===Boolean(publisherFiles.length),'Publisher integration differs from the selected runtime.');
 check(!requestedFile||requestedFile==='manifest.json'||Object.hasOwn(m.files,requestedFile),'File not found.',404);
 const files={'manifest.json':bytes};let total=bytes.length;
 for(const [name,entry] of Object.entries(m.files)){
  check(['README.txt','ads.js','ads.min.js','config.json','div-export.csv','implementation.html','min-height.css','sticky.css','prebid.js','gam-reporting.json','deals-plan.json',...publisherFiles,...integrationFiles].includes(name)&&name!=='manifest.json'&&entry.key===key(site,id,name)&&Number.isSafeInteger(entry.byteSize)&&entry.byteSize>0&&entry.byteSize<=8388608,'Invalid file inventory.');
  total+=entry.byteSize;check(total<=12582912,'Package exceeds limit.');if(requestedFile&&name!==requestedFile&&!(integrationFiles.length&&['config.json','integration/manifest.json'].includes(name))&&!(html341&&['config.json','publisher-integration.csv'].includes(name)))continue;const object=await env.BUILDS.get(entry.key);check(object&&object.size===entry.byteSize,'Release file is missing.');const data=new Uint8Array(await object.arrayBuffer());check(data.length===entry.byteSize&&await sha256(data)===entry.sha256,'Release checksum differs.');files[name]=data;
 }
 if(integrationFiles.length){
  assertManagedIntegrationMetadata(JSON.parse(decode.decode(files['config.json'])),JSON.parse(decode.decode(files['integration/manifest.json'])),m);
  if(m.prebidBuild)check(m.files['prebid.js']?.sha256===m.prebidBuild.sha256&&m.files['prebid.js']?.byteSize===m.prebidBuild.byteSize,'Managed Prebid artifact pin differs.');
 }
 if(html341){
  const config=JSON.parse(decode.decode(files['config.json']));
  const inventory=[...Object.entries(m.files).map(([name,entry])=>({name,byteSize:entry.byteSize,sha256:entry.sha256})),{name:'manifest.json',byteSize:bytes.length,sha256:await sha256(bytes)}];
  assertHtml341PackageMetadata({runtime:m.runtime,manifest:m,config,prebidBuild:m.prebidBuild,sourceKind:'release',inventory});
  check(decode.decode(files['publisher-integration.csv'])===publisherIntegrationCsv(config.publisherBindings),'HTML 3.41 publisher mapping CSV differs.');
  if(files['prebid.js'])await assertHtml341NativeIntegrity(m,files['prebid.js']);
 }
 return {files,release:row,manifest:m};
}
/** Authenticated browser downloads read one artifact per request; ZIP work stays in the browser. */
export async function packageAssetResponse(request,env,site,id,name){
 const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff'};
 const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,'content-type':'application/json'}});
 try{
  check(request.method==='GET','Method not allowed.',405);
  check(!new URL(request.url).search,'Unknown query.',400);
  const p=await readPackage(env,site,id,{requestedFile:name??'manifest.json'});
  if(name)return new Response(p.files[name],{headers:artifactResponseHeaders(name,{...headers,'content-type':type(name)})});
  const files=Object.entries(p.manifest.files).map(([name,e])=>({name,byteSize:e.byteSize,sha256:e.sha256}));
  files.push({name:'manifest.json',byteSize:p.files['manifest.json'].length,sha256:await sha256(p.files['manifest.json'])});
  files.sort((a,b)=>a.name.localeCompare(b.name,'en'));
  return json({descriptor:{releaseId:id,siteId:site,files,...(isManagedIntegrationRuntime(p.manifest.runtime)||hasPublisherIntegration(p.manifest.runtime)?{runtime:p.manifest.runtime,integrationKitFormat:p.manifest.integrationKitFormat,prebidBuild:p.manifest.prebidBuild}:{}),...(isHtml341Runtime(p.manifest.runtime)?{mode:p.manifest.mode,nativeBootstrap:p.manifest.nativeBootstrap}:{})}});
 }catch(e){return json({error:e.message},e.status??422);}
}
export async function packageDownload(env,site,id,options){const p=await readPackage(env,site,id,options);return new Response(zip(p.files),{headers:{'content-type':'application/zip','cache-control':'private, no-store','content-disposition':`attachment; filename="${id}.zip"`}});}

export async function changePackageChannel(env,site,id,actor,action,body,{testOnly=false}={}){
 check(!testOnly,'TEST packages use the existing preview deployment workspace; production channels are disabled.',403);
 check(['staging','production','rollback'].includes(action)&&body?.acknowledge===true,'Confirm the selected package and channel.',422);
 const current=await db(env).prepare('SELECT id,status,published_at FROM releases WHERE publisher_id=? ORDER BY id').bind(site).all();
 const rows=current.results,review=await sha256(encode.encode(JSON.stringify(rows)));
 check(body.channelRevision===review,'Release channels changed. Reload before publishing.');
 const p=await readPackage(env,site,id);const channel=action==='staging'?'staging':'production';
 check(p.release.status!=='failed','A failed release cannot be published.');
 if(action==='production')check(p.release.status==='staging','Stage this package before production.');
 if(action==='rollback'){
  const previous=await db(env).prepare("SELECT id FROM audit_log WHERE publisher_id=? AND entity_id=? AND action IN ('builtin_release.production','builtin_release.rollback') LIMIT 1").bind(site,id).first();
  check(previous&&p.release.status==='archived','Choose an earlier published package for rollback.');
 }
 if(action==='staging')check(['draft','archived','staging'].includes(p.release.status),'This package is already in production.');
 const auditId=crypto.randomUUID(),time=new Date().toISOString();
 const result=await db(env).batch([
  db(env).prepare(`INSERT INTO audit_log(id,actor,action,publisher_id,entity_type,entity_id,details_json,created_at) SELECT ?,?,?,?,'release',?,?,? WHERE (SELECT json_group_array(json_array(id,status,published_at)) FROM (SELECT id,status,published_at FROM releases WHERE publisher_id=? ORDER BY id))=?`).bind(auditId,actor,`builtin_release.${action}`,site,id,JSON.stringify({version:id,channel,previousReleaseId:channel==='production'?rows.find(r=>r.status==='production')?.id??null:null}),time,site,JSON.stringify(rows.map(r=>[r.id,r.status,r.published_at]))),
  db(env).prepare("UPDATE releases SET status='archived' WHERE publisher_id=? AND status=? AND id<>? AND EXISTS(SELECT 1 FROM audit_log WHERE id=?)").bind(site,channel,id,auditId),
  db(env).prepare('UPDATE releases SET status=?,published_at=? WHERE publisher_id=? AND id=? AND EXISTS(SELECT 1 FROM audit_log WHERE id=?)').bind(channel,time,site,id,auditId),
  ...(channel==='production'?[db(env).prepare("UPDATE publishers SET current_release_id=?,current_version=?,last_published_at=?,status='live',updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM audit_log WHERE id=?)").bind(id,id,time,time,site,auditId)]:[]),
 ]);
 check(result[0].meta.changes===1,'Release channels changed. Reload before publishing.');
 return {ok:true,channel,releaseId:id};
}
export async function channelRevision(env,site){const r=await db(env).prepare('SELECT id,status,published_at FROM releases WHERE publisher_id=? ORDER BY id').bind(site).all();return sha256(encode.encode(JSON.stringify(r.results)));}
/** Resolve a channel to one immutable package; no sequential file-copy window. */
export async function builtInCdn(request,env){
 const u=new URL(request.url),m=u.pathname.match(/^\/cdn\/([a-z0-9][a-z0-9-]{0,97})\/(?:releases\/(builtin-release-[a-f0-9]{64})|(current|staging))\/(.+)$/);
 if(!m||!['GET','HEAD'].includes(request.method))return null;
 const [,site,version,channel,rawName]=m,name=packageFileName(rawName);if(name===null)return null;let id=version;
 if(channel){let rows;try{rows=await db(env).prepare('SELECT id FROM releases WHERE publisher_id=? AND status=? LIMIT 2').bind(site,channel==='current'?'production':'staging').all();}catch{return null;}if(!rows.results.some(r=>ID.test(r.id)))return null;check(rows.results.length===1,'Channel is ambiguous.');id=rows.results[0].id;}
 // Registered immutable draft URLs are workflow sources; channel URLs still require a published channel.
 const p=await readPackage(env,site,id,{requestedFile:name});check(p.files[name],'File not found.',404);
 return new Response(request.method==='HEAD'?null:p.files[name],{headers:artifactResponseHeaders(name,{'content-type':type(name),'cache-control':channel?'no-cache':'public, max-age=31536000, immutable','access-control-allow-origin':'*','x-content-type-options':'nosniff','etag':`"${await sha256(p.files[name])}"`})});
}
export async function packageResponse(request,env,site,actor,options={}){
 const headers={'content-type':'application/json','cache-control':'private, no-store','x-content-type-options':'nosniff'};
 const json=(d,status=200)=>new Response(JSON.stringify(d),{status,headers});
 try{
  const url=new URL(request.url);check(!url.search,'Unknown query.',400);
  if(request.method==='GET')return json({...await packageState(env,site,options),channelRevision:await channelRevision(env,site)});
  check(request.method==='POST','Method not allowed.',405);
  check(request.headers.get('content-type')?.split(';')[0]==='application/json','JSON required.',415);
  const reader=request.body?.getReader();check(reader,'JSON required.',400);let size=0;const chunks=[];
  try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;check(size<=8192,'Request too large.',413);chunks.push(r.value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}const body=JSON.parse(decode.decode(bytes));
  if(body.action==='generate')return json(await generatePackage(env,site,actor,{notes:body.notes,revision:body.revision,...(Object.prototype.hasOwnProperty.call(body,'integrationKitFormat')?{integrationKitFormat:body.integrationKitFormat}:{})},options),201);
  if(body.action==='download')return await packageDownload(env,site,body.releaseId,options);
  return json(await changePackageChannel(env,site,body.releaseId,actor,body.action,body,options));
 }catch(e){return json({error:options.testOnly?e.message:publicMainRuntimeMessage(e)},e.status??422);}
}
