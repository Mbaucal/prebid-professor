import * as deferredHtml from './ab-loader-1.7.10.mjs';
import * as deferredHtmlCounted from './ab-loader-1.7.11.mjs';
import * as lateCmpHtml from './ab-loader-1.7.8.mjs';
import * as lateCmpHtmlCounted from './ab-loader-1.7.9.mjs';
import {zipSync} from 'fflate';
import {parse} from 'acorn';
import {sha256} from '../runtime/prebid-artifact-check.mjs';
import {describeCandidate} from '../runtime/draft-release-store.mjs';
import {assertManagedIntegrationContents} from '../managed-display-package.mjs';
import {expectedIntegrationKitFiles,integrationRuntimeProfile} from '../../shared/integration-kit/profiles.mjs';
const fullManagedRuntime=pin=>integrationRuntimeProfile(pin)?.demand==='full';
import {PAGES_HEADERS} from '../../shared/pages/headers.mjs';
import * as legacyLoader from './ab-loader-1.0.1.mjs';
import * as previousLoader from './ab-loader-1.0.2.mjs';
import * as memoryLoader from './ab-loader-1.1.0.mjs';
import * as currentLoader from './ab-loader-1.1.1.mjs';
import * as versionLoader from './ab-loader-1.2.0.mjs';
import * as neutralLoader from './ab-loader-1.5.0.mjs';
import * as cmpFirst from './ab-loader-1.6.0.mjs';
import * as cmpCounted from './ab-loader-1.6.1.mjs';
import * as cmpSticky from './ab-loader-1.6.2.mjs';
import * as cmpStickyCounted from './ab-loader-1.6.3.mjs';
import * as dualHtml from './ab-loader-1.7.0.mjs';
import * as dualHtmlCounted from './ab-loader-1.7.1.mjs';
import * as gamRecoveryHtml from './ab-loader-1.7.6.mjs';
import * as gamRecoveryHtmlCounted from './ab-loader-1.7.7.mjs';
import * as lifecycleHtml from './ab-loader-1.7.4.mjs';
import * as lifecycleHtmlCounted from './ab-loader-1.7.5.mjs';
import * as repairedHtml from './ab-loader-1.7.2.mjs';
import * as repairedHtmlCounted from './ab-loader-1.7.3.mjs';
import {isHtml341Runtime} from '../../shared/runtime-html/artifact-profile.mjs';
import {html341SourceLineage,isInactiveHtml341Source} from './html341-source.mjs';
import {PUBLIC_STARTUP_FLAG,PUBLIC_AB_TEST_SCHEMA,PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE} from '../../shared/runtime-branding/public-contract-v1.mjs';
import * as originalLoader from './ab-loader-1.3.0.mjs';
import * as previousCountingLoader from './ab-loader-1.4.0.mjs';
import * as countingLoader from './ab-loader-1.4.1.mjs';
import {validatePageCountingConfig} from './ab-page-count-contracts.mjs';
import {verifyOriginalPackage} from '../site-runtime/original-sources.mjs';
import {originalRuntimeLabel} from './original-source-catalog.mjs';
import {normalizeAdaptiveTimeout} from '../../shared/auction-timeout/settings.mjs';
import registry from './ab-loader-registry.json' with {type:'json'};

/* Generic A/B bundle composer (MBA-416, layout publisher-ab-v1). It never rebuilds a script:
 * each arm is the exact saved ads.min.js of one version, and Prebid.js is the one file both
 * versions already ship.
 *
 * Input a, b: a saved package exactly as worker/site-runtime/releases.mjs readPackage returns it.
 *  - TEST draft (testOnly): {files, release}, release = the stored draft
 *    {id:'builtin-draft-<64 hex>', siteId, note, runtime, prebidBuild, packageSha256, ...};
 *    files['manifest.json'] is the candidate manifest (kind 'builtin-runtime-candidate').
 *  - MAIN release: {files, release, manifest}, release = the D1 releases row
 *    {id:'builtin-release-<64 hex>', publisher_id, notes, ...}; manifest kind 'builtin-runtime-release'.
 *  files maps a file name (ads.min.js, config.json, manifest.json, prebid.js, div-export.csv,
 *  min-height.css, sticky.css, ...) to its Uint8Array bytes. Everything compared below is read
 *  from these bytes, so both lines behave the same; release only supplies the id, the name
 *  (note or notes, 'Generated package' when empty) and the owning site, which must match. */
export const AB_TEST_SCHEMA='tessera-ab-test-1';
export const AB_BUNDLE_LAYOUT='publisher-ab-v1';
const SITE=/^[a-z0-9][a-z0-9-]{0,97}$/,TEST_ID=/^[a-z0-9_]{1,24}$/;
const RELEASE_ID=/^builtin-(draft|release)-[a-f0-9]{64}$/;
// Files that shape the page around the slots; both arms must leave the page the same.
const LAYOUT=[['div-export.csv','inventory-differs','ad positions'],['min-height.css','css-differs','reserved ad space'],['sticky.css','css-differs','sticky position styling']];
const STORAGE_APIS=['document.cookie','indexedDB','localStorage','sessionStorage'];
const encode=new TextEncoder(),decode=new TextDecoder('utf-8',{fatal:true});
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fail=(status,code,message,check)=>{throw Object.assign(new Error(message),{status,code,...(check?{check}:{})});};
const refuse=(code,message,check)=>fail(422,code,message,check);
const invalid=message=>fail(400,'invalid-request',message);
// Sorted keys at every level, so equal values give equal text whatever their key order.
const canonical=v=>Array.isArray(v)?`[${v.map(canonical).join(',')}]`:record(v)?`{${Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')}}`:JSON.stringify(v??null);
const same=(a,b)=>canonical(a)===canonical(b);
const sorted=list=>[...new Set(list)].sort();
const only=(list,other)=>list.filter(x=>!other.includes(x));
const stickyCmpVersion=version=>version===cmpSticky.AB_LOADER_VERSION||version===cmpStickyCounted.AB_LOADER_VERSION;
const deferredHtmlVersion=version=>version===deferredHtml.AB_LOADER_VERSION||version===deferredHtmlCounted.AB_LOADER_VERSION;
const lateCmpHtmlVersion=version=>version===lateCmpHtml.AB_LOADER_VERSION||version===lateCmpHtmlCounted.AB_LOADER_VERSION;
const gamRecoveryHtmlVersion=version=>version===gamRecoveryHtml.AB_LOADER_VERSION||version===gamRecoveryHtmlCounted.AB_LOADER_VERSION;
const lifecycleHtmlVersion=version=>version===lifecycleHtml.AB_LOADER_VERSION||version===lifecycleHtmlCounted.AB_LOADER_VERSION;
const repairedHtmlVersion=version=>version===repairedHtml.AB_LOADER_VERSION||version===repairedHtmlCounted.AB_LOADER_VERSION;
const dualHtmlVersion=version=>deferredHtmlVersion(version)||lateCmpHtmlVersion(version)||gamRecoveryHtmlVersion(version)||lifecycleHtmlVersion(version)||repairedHtmlVersion(version)||version===dualHtml.AB_LOADER_VERSION||version===dualHtmlCounted.AB_LOADER_VERSION;
const cmpVersion=version=>dualHtmlVersion(version)||version===cmpFirst.AB_LOADER_VERSION||version===cmpCounted.AB_LOADER_VERSION||stickyCmpVersion(version);
const neutralProtocol=version=>version===neutralLoader.AB_LOADER_VERSION||cmpVersion(version);
const countedProtocol=version=>version===deferredHtmlCounted.AB_LOADER_VERSION||version===lateCmpHtmlCounted.AB_LOADER_VERSION||version===gamRecoveryHtmlCounted.AB_LOADER_VERSION||version===lifecycleHtmlCounted.AB_LOADER_VERSION||version===repairedHtmlCounted.AB_LOADER_VERSION||version===previousCountingLoader.AB_LOADER_VERSION||version===countingLoader.AB_LOADER_VERSION||version===cmpCounted.AB_LOADER_VERSION||version===cmpStickyCounted.AB_LOADER_VERSION||version===dualHtmlCounted.AB_LOADER_VERSION;
function loaderFor(version=currentLoader.AB_LOADER_VERSION){
  if(version===deferredHtml.AB_LOADER_VERSION)return deferredHtml;
  if(version===deferredHtmlCounted.AB_LOADER_VERSION)return deferredHtmlCounted;
  if(version===lateCmpHtml.AB_LOADER_VERSION)return lateCmpHtml;
  if(version===lateCmpHtmlCounted.AB_LOADER_VERSION)return lateCmpHtmlCounted;
  if(version===gamRecoveryHtml.AB_LOADER_VERSION)return gamRecoveryHtml;
  if(version===gamRecoveryHtmlCounted.AB_LOADER_VERSION)return gamRecoveryHtmlCounted;
  if(version===lifecycleHtml.AB_LOADER_VERSION)return lifecycleHtml;
  if(version===lifecycleHtmlCounted.AB_LOADER_VERSION)return lifecycleHtmlCounted;
  if(version===repairedHtml.AB_LOADER_VERSION)return repairedHtml;
  if(version===repairedHtmlCounted.AB_LOADER_VERSION)return repairedHtmlCounted;
  if(version===dualHtml.AB_LOADER_VERSION)return dualHtml;
  if(version===dualHtmlCounted.AB_LOADER_VERSION)return dualHtmlCounted;
  if(version===cmpSticky.AB_LOADER_VERSION)return cmpSticky;
  if(version===cmpStickyCounted.AB_LOADER_VERSION)return cmpStickyCounted;
  if(version===cmpFirst.AB_LOADER_VERSION)return cmpFirst;
  if(version===cmpCounted.AB_LOADER_VERSION)return cmpCounted;
  if(version===neutralLoader.AB_LOADER_VERSION)return neutralLoader;
  if(version===countingLoader.AB_LOADER_VERSION)return countingLoader;
  if(version===previousCountingLoader.AB_LOADER_VERSION)return previousCountingLoader;
  if(version===originalLoader.AB_LOADER_VERSION)return originalLoader;
  if(version===versionLoader.AB_LOADER_VERSION)return versionLoader;
  if(version===currentLoader.AB_LOADER_VERSION)return currentLoader;
  if(version===memoryLoader.AB_LOADER_VERSION)return memoryLoader;
  if(version===previousLoader.AB_LOADER_VERSION)return previousLoader;
  if(version===legacyLoader.AB_LOADER_VERSION)return legacyLoader;
  invalid('Choose a registered A/B loader version.');
}
// Formatting-only minification preserves this AST; spelling, descriptors and checks stay pinned.
const astShape=node=>Array.isArray(node)?node.map(astShape):node&&typeof node==='object'?Object.fromEntries(Object.entries(node).filter(([key])=>!['start','end','raw'].includes(key)).map(([key,value])=>[key,astShape(value)])):node;
const neutralMarkerShape=canonical(astShape(parse(PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE,{ecmaVersion:2015}).body[0]));
/** The timeout gate depends on the immediate native runtime startup protocol. */
function startupGuard(files,neutral=false){
  let program;try{program=parse(decode.decode(files['ads.min.js']),{ecmaVersion:2015});}catch{return false;}
  const flag=node=>node?.type==='MemberExpression'&&!node.computed&&node.object?.name==='window'&&node.property?.name===(neutral?PUBLIC_STARTUP_FLAG:'__TESSERA_RUNTIME_STARTED');
  let guards=0,references=0,markerHelpers=0;
  const marker=node=>node?.type==='CallExpression'&&node.callee?.name==='existingAdRuntime'&&node.arguments.length===1&&node.arguments[0]?.name==='window';
  const returnOnly=node=>node?.type==='ReturnStatement'&&!node.argument;
  (function walk(node){
    if(!node||typeof node!=='object')return;
    if(flag(node))references++;
    if(neutral&&node.type==='FunctionDeclaration'&&node.id?.name==='existingAdRuntime'&&canonical(astShape(node))===neutralMarkerShape)markerHelpers++;
    if(node.type==='CallExpression'&&node.callee?.type==='FunctionExpression'){
      const statements=node.callee.body.body.filter(row=>!row.directive),first=statements[0],second=statements[1],third=statements[2];
      const entry=neutral?first?.test?.type==='LogicalExpression'&&first.test.operator==='||'&&flag(first.test.left)&&marker(first.test.right):flag(first?.test);
      const finalMarker=!neutral||third?.type==='IfStatement'&&marker(third.test)&&returnOnly(third.consequent)&&!third.alternate;
      if(first?.type==='IfStatement'&&entry&&returnOnly(first.consequent)&&!first.alternate&&finalMarker&&
        second?.type==='ExpressionStatement'&&second.expression?.type==='AssignmentExpression'&&second.expression.operator==='='&&flag(second.expression.left))guards++;
    }
    for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);
  })(program);
  return guards===1&&references===2&&(!neutral||markerHelpers===1);
}
async function sri(bytes){
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-384',bytes));
  return 'sha384-'+btoa(String.fromCharCode(...hash));
}
const json=(bytes,message)=>{try{return JSON.parse(decode.decode(bytes));}catch{return refuse('package-unverified',message,'packages');}};

/** Reads one saved version and checks its bytes against its own manifest. */
async function savedVersion(pkg,side){
  if(!record(pkg)||!record(pkg.files)||!record(pkg.release))refuse('package-incomplete',`Version ${side} is not a saved package. Choose a saved version under Releases.`,'packages');
  const id=pkg.release.id,files=pkg.files;
  if(typeof id==='string'&&id.startsWith('original-source-')){
    let verified;try{verified=await verifyOriginalPackage(pkg,pkg.release.siteId);}catch{refuse('package-unverified',`Version ${side} differs from its verified original source.`,'packages');}
    const source=verified.source;
    return {side,id,siteId:source.site,name:source.name,runtime:{runtimeVersion:originalRuntimeLabel(source)},prebidVersion:null,config:null,files,original:source};
  }
  if(typeof id!=='string'||!RELEASE_ID.test(id))refuse('package-unverified',`Version ${side} is not a saved built-in version. Choose a version saved under Releases.`,'packages');
  for(const name of ['ads.min.js','manifest.json','config.json'])
    if(!(files[name] instanceof Uint8Array)||!files[name].length)refuse('package-incomplete',`Version ${side} has no ${name}. Generate that version again, or choose another saved version.`,'packages');
  const unverified=`Version ${side} does not match its saved manifest. Generate that version again, or choose another saved version.`;
  const manifest=json(files['manifest.json'],unverified),config=json(files['config.json'],unverified);
  if(!record(manifest)||!record(config)||!record(manifest.runtime)||typeof manifest.siteId!=='string')refuse('package-unverified',unverified,'packages');
  const owner=pkg.release.siteId??pkg.release.publisher_id;
  if(owner!==undefined&&owner!==manifest.siteId)refuse('package-unverified',unverified,'packages');
  if(id.startsWith('builtin-draft-')){
    // The draft id is the hash of the site and the exact file inventory, so this re-proves every byte.
    let checked;try{checked=await describeCandidate(manifest.siteId,{files});}catch{refuse('package-unverified',unverified,'packages');}
    if(checked.descriptor.releaseId!==id)refuse('package-unverified',unverified,'packages');
  }else{
    const names=Object.keys(files).filter(n=>n!=='manifest.json').sort();
    if(manifest.kind!=='builtin-runtime-release'||manifest.releaseId!==id||!record(manifest.files)||!same(names,Object.keys(manifest.files).sort()))refuse('package-unverified',unverified,'packages');
    for(const name of names)if(!(files[name] instanceof Uint8Array)||await sha256(files[name])!==manifest.files[name]?.sha256)refuse('package-unverified',unverified,'packages');
    if(fullManagedRuntime(manifest.runtime)){
      try{assertManagedIntegrationContents(files,config,manifest);}catch{refuse('package-unverified',unverified,'packages');}
    }
  }
  let lineage=null,inactive=false;
  try{lineage=await html341SourceLineage(files,manifest,config,id.startsWith('builtin-draft-')?'candidate':'release');if(lineage)inactive=isInactiveHtml341Source(manifest,config);}
  catch{refuse('package-unverified',unverified,'packages');}
  const note=pkg.release.note??pkg.release.notes;
  return {side,id,siteId:manifest.siteId,name:typeof note==='string'&&note.trim()?note.trim():'Generated package',
    runtime:manifest.runtime,prebidVersion:manifest.prebidBuild?.version??null,config,files,manifest,lineage,inactive};
}

/** Hard compatibility checks, in a fixed order; the first failure refuses the test. */
async function compatibilityChecks(site,A,B,loaderVersion){
  const checks=[];
  for(const v of [A,B])if(v.siteId!==site)refuse('site-differs',`Version ${v.side} belongs to site ${v.siteId}. Choose two saved versions of ${site}.`,'site');
  checks.push({check:'site',result:'same'});
  if(A.original||B.original){
    if(!A.original||!B.original||A.original.pair!==B.original.pair)refuse('source-types-differ','Choose the two saved original Politika scripts together. An original script cannot be compared with a newly generated package.','sources');
    if(loaderVersion!=='1.3.0')refuse('original-loader-required','Original scripts require the single-attempt original-script loader.','startup');
    return [...checks,{check:'original-source-hashes',result:'verified'},{check:'original-pair',result:A.original.pair},{check:'startup',result:'single-attempt-no-fallback'}];
  }
  const fullManaged=v=>fullManagedRuntime(v.runtime);
  if(fullManaged(A)!==fullManaged(B))refuse('integration-protocol-differs','Choose two full managed versions for a React/HTML lifecycle test, or two compatible earlier scripts. The two integration protocols cannot share one installation.','integration');
  if(fullManaged(A)){
    if(A.config.integrationKitFormat!==B.config.integrationKitFormat||!same(A.config.managedDisplay?.units?.map(unit=>unit.id),B.config.managedDisplay?.units?.map(unit=>unit.id)))refuse('integration-layout-differs','Generate both managed versions with the same integration format and configured positions before preparing the A/B package.','integration');
    if(!['html','react','both'].includes(A.config.integrationKitFormat))refuse('integration-kit-differs','Generate both managed versions with a saved HTML or React integration format.','integration');
    for(const path of [...expectedIntegrationKitFiles(A.config.integrationKitFormat),'implementation.html','min-height.css','sticky.css'])if(!(A.files[path] instanceof Uint8Array)||!(B.files[path] instanceof Uint8Array)||await sha256(A.files[path])!==await sha256(B.files[path]))refuse('integration-kit-differs','The saved integration examples differ. Generate both managed versions with the same integration settings.','integration');
    checks.push({check:'integration',result:'same-managed-lifecycle'});
  }
  if(loaderVersion==='1.3.0')refuse('original-sources-required','This loader is only for the reviewed original scripts.','sources');
  if(neutralProtocol(loaderVersion)||loaderVersion==='1.0.2'||loaderVersion==='1.1.0'||loaderVersion==='1.1.1'||loaderVersion==='1.2.0'||loaderVersion==='1.4.0'||loaderVersion==='1.4.1')for(const v of [A,B])if(!startupGuard(v.files,neutralProtocol(loaderVersion)))refuse('startup-guard-missing',`Version ${v.side} has no supported runtime startup guard. Choose a verified built-in version before creating this test.`,'startup');
  if(neutralProtocol(loaderVersion))checks.push({check:'public-output',result:'neutral-owned-protocol'});
  if(dualHtmlVersion(loaderVersion)){
    if(!same(A.runtime,B.runtime))refuse('cmp-runtime-differs','Generate both HTML arms with the same exact runtime version and build. Different script versions cannot share this startup protocol.','startup');
    for(const v of [A,B]){
      const c=v.config;
      if(!isHtml341Runtime(v.runtime)||!same(v.runtime,c.runtime)||c.siteId!==site||c.core?.generatorProfileId!==v.runtime.runtimeId||v.runtime.runtimeVersion!==(deferredHtmlVersion(loaderVersion)?'3.41.4-preview.2':lateCmpHtmlVersion(loaderVersion)?'3.41.4':gamRecoveryHtmlVersion(loaderVersion)?'3.41.3':lifecycleHtmlVersion(loaderVersion)?'3.41.2':repairedHtmlVersion(loaderVersion)?'3.41.1':'3.41.0')||!v.lineage||
        !['neutral-publisher-output','consent-lifecycle','refresh-dispatch','revenue-optimization'].every(key=>v.runtime.capabilities?.includes(key))||
        !c.core?.gamPath||!c.consentLifecycle||!c.publisherBindings||!record(c.revenueOptimization?.scopes)||c.managedDisplay||c.integrationKitFormat)
        refuse('cmp-package-invalid','Choose two verified HTML 3.41 packages with the supported startup protocol and complete package metadata.','startup');
      cmpExample(v);
    }
    if(A.manifest.mode.effectivePrebid!==B.manifest.mode.effectivePrebid||!same(A.config.nativeBootstrap,B.config.nativeBootstrap))
      refuse('prebid-differs','Both HTML 3.41 arms must use the same mode and exact native SDK descriptor.','prebid');
    if(!same(A.config.consentLifecycle,B.config.consentLifecycle))refuse('consent-differs','Use the same CMP mode and stall threshold for both versions.','consent');
    if(!same(A.config.publisherBindings,B.config.publisherBindings)||['bottomAdUnitId','topAdUnitId'].some(k=>A.config.options.sticky?.[k]!==B.config.options.sticky?.[k]))
      refuse('inventory-differs','Both versions must use the same ad unit paths, placement bindings and Sticky containers.','inventory');
    checks.push({check:'startup',result:'cmp-wrapper-before-gpt'});
  }else if(cmpVersion(loaderVersion)){
    const version=stickyCmpVersion(loaderVersion)?'3.40.1':'3.40.0';
    for(const v of [A,B]){
      const c=v.config;
      if(!same(v.runtime,c.runtime)||c.siteId!==site||c.core?.generatorProfileId!=='ad-runtime-'+version||v.runtime.runtimeId!=='ad-runtime-'+version||v.runtime.runtimeVersion!==version||
        !['neutral-publisher-output','consent-lifecycle','gpt-only','refresh-dispatch','revenue-optimization'].every(key=>v.runtime.capabilities?.includes(key))||
        c.options?.enablePrebid!==false||v.files['prebid.js']||v.prebidVersion||!c.core?.gamPath||
        !c.consentLifecycle||!c.publisherBindings||!record(c.revenueOptimization?.scopes)||c.managedDisplay||c.integrationKitFormat)
        refuse('cmp-package-invalid','Choose two verified GAM-only '+version+' HTML packages with the same startup protocol.','startup');
      cmpExample(v);
    }
    if(!same(A.runtime,B.runtime))refuse('cmp-runtime-differs','Generate both '+version+' versions with the same verified runtime.','startup');
    if(!same(A.config.consentLifecycle,B.config.consentLifecycle))
      refuse('consent-differs','Use the same CMP mode and stall threshold for both versions.','consent');
    if(!same(A.config.publisherBindings,B.config.publisherBindings)||
      ['bottomAdUnitId','topAdUnitId'].some(k=>A.config.options.sticky?.[k]!==B.config.options.sticky?.[k]))
      refuse('inventory-differs','Both versions must use the same ad unit paths, placement bindings and Sticky containers.','inventory');
    checks.push({check:'startup',result:'cmp-wrapper-before-gpt'});
  }
  const pa=A.files['prebid.js'],pb=B.files['prebid.js'];
  if(!pa!==!pb)refuse('prebid-differs',`Version ${pa?'A':'B'} loads Prebid.js and version ${pa?'B':'A'} is GAM only. Choose two versions with the same Prebid setting.`,'prebid');
  if(pa&&await sha256(pa)!==await sha256(pb))refuse('prebid-differs','Versions A and B use different Prebid.js files. Generate both versions with the same Prebid build, then create the test again.','prebid');
  checks.push({check:'prebid',result:pa?'same':'gam-only'});
  // A script version can write a layout file differently from the same settings (3.20.0 changed
  // min-height.css), so across script versions aligning the settings alone may not help.
  const va=A.runtime.runtimeVersion,vb=B.runtime.runtimeVersion;
  for(const [name,code,what] of LAYOUT){
    const fa=A.files[name],fb=B.files[name];
    if(!fa!==!fb||(fa&&await sha256(fa)!==await sha256(fb)))refuse(code,va===vb
      ?`Versions A and B differ in ${what} (${name}). Both versions must lay out the page the same way: generate them from the same ad positions, size maps and sticky settings, or choose other versions.`
      :`Versions A and B differ in ${what} (${name}), and they were generated with different script versions (${va} and ${vb}), which can write this file differently even from the same settings. The page keeps one layout for both groups: choose two versions whose ${name} files match, for example both generated with script ${vb} from the same ad positions, size maps and sticky settings.`,name);
    checks.push({check:name,result:fa?'same':'absent'});
  }
  const ga=A.config.core?.gamPath??null,gb=B.config.core?.gamPath??null;
  if(ga!==gb)refuse('gam-path-differs',`Versions A and B use different GAM ad unit paths (${ga} and ${gb}). Choose two versions with the same GAM path.`,'gamPath');
  checks.push({check:'gamPath',result:'same'});
  // Objects, not [what, read] pairs: an array holding a function reads as serialization to the canonical-text scan.
  for(const {what,read} of [{what:'the CMP timeout (core.maxCmpTimeout)',read:c=>c.core?.maxCmpTimeout},{what:'user sync (core.userSync)',read:c=>c.core?.userSync},{what:'the country lookup (countrySignal)',read:c=>c.countrySignal}])
    if(!same(read(A.config),read(B.config)))refuse('consent-differs',`Versions A and B differ in ${what}. Consent, user sync and country lookup must be the same in both groups: generate both versions with the same setting, or choose other versions.`,'consent');
  checks.push({check:'consent',result:'same'});
  const adaptive=adaptivePolicyCheck(A,B);
  if(adaptive)checks.push(adaptive);
  return checks;
}

// Effective runtime policy, not feature availability. Dormant values have no effect
// when off; older scripts without the capability also retain configured timeouts.
const adaptivePolicy=v=>v.runtime.capabilities?.includes('adaptive-auction-timeout')&&v.config?.adaptiveAuctionTimeout?.enabled===true
  ?normalizeAdaptiveTimeout(v.config.adaptiveAuctionTimeout):{enabled:false};
function adaptivePolicyCheck(A,B){
  if(![A,B].some(v=>v.runtime.capabilities?.includes('adaptive-auction-timeout')||Object.hasOwn(v.config??{},'adaptiveAuctionTimeout')))return null;
  const a=adaptivePolicy(A),b=adaptivePolicy(B);
  return {check:'adaptiveAuctionTimeout',result:same(a,b)?'same':'differs',a,b};
}
// Only the new runtime capability can enable feedback; a dormant pixel choice
// cannot send anything while feedback is off.
const bidViewabilityPolicy=v=>v.runtime.capabilities?.includes('bid-viewability')&&v.config?.bidViewability?.enabled===true
  ?{enabled:true,firePixels:v.config.bidViewability.firePixels===true}:{enabled:false,firePixels:false};
// A saved URL does not fetch a model while the feature is OFF or unsupported.
const dynamicFloorsPolicy=v=>v.runtime.capabilities?.includes('dynamic-price-floors')&&v.config?.dynamicFloors?.enabled===true
  ?{enabled:true,endpoint:v.config.dynamicFloors.endpoint??null}:{enabled:false,endpoint:null};
const keywordGatePolicy=v=>v.runtime.capabilities?.includes('keyword-prebid-gate')&&v.config?.keywordGate?.enabled===true
  ?{enabled:true,key:v.config.keywordGate.key??null,values:sorted(Array.isArray(v.config.keywordGate.values)?v.config.keywordGate.values:[]),pauseRefresh:v.config.keywordGate.pauseRefresh!==false}
  :{enabled:false,key:null,values:[],pauseRefresh:false};

// Storage the arm may touch: storage APIs its code names, and the TakeOver interval cap,
// which is kept in sessionStorage. A difference is reported, never refused.
function storageUse(v){
  const text=new TextDecoder().decode(v.files['ads.min.js']);
  return {apis:STORAGE_APIS.filter(api=>text.includes(api)),takeOverIntervalMinutes:v.config.adPosition?.frequencyMinutes??0};
}
function warnings(A,B){
  if(A.original||B.original)return [{code:'original-source-scope',message:'These are exact original scripts. Their full Config snapshots are unavailable, so matching CMP, user sync, layout and other settings is not claimed. Keep the existing page, CMP, GPT and Prebid setup. Results measure all differences between these scripts, not only bid caching.'},
    {code:'original-source-loader',message:'This test uses one script attempt per page. There is no fallback on load failure, because the original A script has no startup guard. Replace the existing loader when deploying; do not add a second ads.js tag.'},
    {code:'original-source-reporting',message:'New requests use VersionId and Variant. Old reports are not relabelled. Assignment collection and Config-based report plans are unavailable for original sources.'}];
  const list=[];
  if(A.runtime.runtimeVersion!==B.runtime.runtimeVersion)list.push({code:'runtime-differs',a:A.runtime.runtimeVersion,b:B.runtime.runtimeVersion,
    message:`Versions A and B run different script versions (${A.runtime.runtimeVersion} and ${B.runtime.runtimeVersion}). The result measures every change between them.`});
  const ca=sorted(A.runtime.capabilities??[]),cb=sorted(B.runtime.capabilities??[]);
  if(!same(ca,cb))list.push({code:'capabilities-differ',a:only(ca,cb),b:only(cb,ca),
    message:'Versions A and B have different script capabilities. Check that only the feature under test differs.'});
  const sa=storageUse(A),sb=storageUse(B);
  if(!same(sa,sb))list.push({code:'storage-differs',a:sa,b:sb,
    message:'Versions A and B use browser storage differently. Each version keeps its own consent handling; check that this is expected.'});
  return list;
}

const bidCache=c=>{const p=Object.entries(c.bidCache?.positions??{}).filter(([,on])=>on===true).map(([code])=>code).sort();return {on:p.length>0,maxAge:p.length?c.bidCache.maxAgeSeconds??null:null,positions:p};};
const bidderSettings=(c,code)=>({params:(c.core?.bidders??[]).filter(b=>b.bidder===code).map(b=>b.params??null),
  slot:c.core?.bidderSlotParams?.[code]??null,device:c.core?.bidderDeviceParams?.[code]??null,adUnit:c.core?.bidderAdUnitParams?.[code]??null});
const ruleField=(c,field)=>Object.fromEntries(Object.keys(c.core?.adUnitRules??{}).sort().filter(k=>c.core.adUnitRules[k]?.[field]!==undefined).map(k=>[k,c.core.adUnitRules[k][field]]));
// {field, read, list}: for a list field, a and b hold only the items the other side lacks.
const DIFF=[
  {field:'runtimeVersion',read:v=>v.runtime.runtimeVersion??null},
  {field:'capabilities',read:v=>sorted(v.runtime.capabilities??[]),list:true},
  {field:'bidCache.enabled',read:v=>bidCache(v.config).on},
  {field:'bidCache.maxAgeSeconds',read:v=>bidCache(v.config).maxAge},
  {field:'bidCache.positions',read:v=>bidCache(v.config).positions,list:true},
  {field:'refresh.default',read:v=>v.config.core?.globalRefresh??null},
  {field:'refresh.rules',read:v=>ruleField(v.config,'refresh')},
  {field:'refresh.stickySeconds',read:v=>v.config.options?.sticky?.refreshSeconds??null},
  {field:'floors',read:v=>v.config.options?.floors??null},
  {field:'bidders',read:v=>sorted((v.config.core?.bidders??[]).map(b=>b.bidder)),list:true},
  {field:'timeouts',read:v=>({default:v.config.core?.defaultTimeout??null,atf:v.config.core?.atfTimeout??null,btf:v.config.core?.btfTimeout??null,sticky:v.config.core?.stickyTimeout??null})},
  {field:'timeouts.rules',read:v=>ruleField(v.config,'timeout')},
  {field:'adaptiveAuctionTimeout',read:adaptivePolicy},
  {field:'bidViewability.enabled',read:v=>bidViewabilityPolicy(v).enabled},
  {field:'bidViewability.firePixels',read:v=>bidViewabilityPolicy(v).firePixels},
  {field:'dynamicFloors.enabled',read:v=>dynamicFloorsPolicy(v).enabled},
  {field:'dynamicFloors.endpoint',read:v=>dynamicFloorsPolicy(v).endpoint},
  {field:'keywordGate.enabled',read:v=>keywordGatePolicy(v).enabled},
  {field:'keywordGate.key',read:v=>keywordGatePolicy(v).key},
  {field:'keywordGate.values',read:v=>keywordGatePolicy(v).values},
  {field:'keywordGate.pauseRefresh',read:v=>keywordGatePolicy(v).pauseRefresh},
];
// config.json paths left out of otherSettings: build stamps and the script pin differ on every
// build, the prebid check compares the Prebid.js file itself, and DIFF above reports the rest.
const NOT_OTHER=new Set(['runtime','prebidBuild','bidCache','version','adaptiveAuctionTimeout','bidViewability','dynamicFloors','keywordGate','core.buildVersion','core.generatorProfileId','options.buildTimestamp',
  'core.globalRefresh','options.floors','core.bidders','core.bidderSlotParams','core.bidderDeviceParams','core.bidderAdUnitParams',
  'core.defaultTimeout','core.atfTimeout','core.btfTimeout','core.stickyTimeout']);
// Values DIFF reports only in part: compare what is left.
const PARTLY={'core.adUnitRules':rules=>Object.fromEntries(Object.entries(rules??{}).map(([key,rule])=>{const {refresh,timeout,...rest}=rule??{};return [key,rest];})),
  'options.sticky':sticky=>{const {refreshSeconds,...rest}=sticky??{};return rest;}};
/** Every other setting that differs, as {path: value} on each side, so two versions whose settings
 * differ never show an empty summary. Paths are top-level keys and, for objects, their children.
 * A top-level key only one script version writes is a schema change between versions, which the
 * runtime and capability entries already report; a child missing on one side compares as null. */
function otherSettings(ca,cb){
  const a={},b={};
  const compare=(path,va,vb)=>{
    if(NOT_OTHER.has(path))return;
    const read=PARTLY[path]??(v=>v??null),x=read(va),y=read(vb);
    if(!same(x,y)){a[path]=x;b[path]=y;}
  };
  for(const key of sorted([...Object.keys(ca),...Object.keys(cb)])){
    if(!Object.hasOwn(ca,key)||!Object.hasOwn(cb,key)||NOT_OTHER.has(key))continue;
    if(record(ca[key])&&record(cb[key]))for(const child of sorted([...Object.keys(ca[key]),...Object.keys(cb[key])]))compare(`${key}.${child}`,ca[key][child],cb[key][child]);
    else compare(key,ca[key],cb[key]);
  }
  return Object.keys(a).length?{field:'otherSettings',a,b}:null;
}
/** The summary of differences: [{field, a, b}] in DIFF order, only for fields that differ, then otherSettings. */
function configDiff(A,B){
  const list=[];
  for(const {field,read,list:isList} of DIFF){
    const a=read(A),b=read(B);
    if(!same(a,b))list.push(isList?{field,a:only(a,b),b:only(b,a)}:{field,a,b});
    // Bidder settings follow the bidder list: only bidders on both sides, only where they differ.
    if(field==='bidders'){
      const changed=a.filter(code=>b.includes(code)&&!same(bidderSettings(A.config,code),bidderSettings(B.config,code)));
      if(changed.length)list.push({field:'bidderParams',a:Object.fromEntries(changed.map(c=>[c,bidderSettings(A.config,c)])),b:Object.fromEntries(changed.map(c=>[c,bidderSettings(B.config,c)]))});
    }
  }
  // Display a single changed scope once, even when hundreds of positions
  // inherit it. The resolved per-position copies are generated from scopes.
  let ca=A.config,cb=B.config;
  if([A,B].every(v=>['3.40.0','3.40.1','3.41.0','3.41.1','3.41.2'].includes(v.runtime.runtimeVersion)&&record(v.config.revenueOptimization?.scopes))){
    const scopesA=ca.revenueOptimization.scopes,scopesB=cb.revenueOptimization.scopes;
    const changed=sorted([...Object.keys(scopesA),...Object.keys(scopesB)]).filter(k=>!same(scopesA[k],scopesB[k]));
    const values=scopes=>Object.fromEntries(changed.map(k=>[k,scopes[k]??null]));
    if(changed.length)list.push({field:'revenueOptimization',a:values(scopesA),b:values(scopesB)});
    ca={...ca,revenueOptimization:null};cb={...cb,revenueOptimization:null};
  }
  const other=otherSettings(ca,cb);
  if(other)list.push(other);
  return list;
}

/** The text the test id hashes: everything that defines the bundle except the id itself,
 * so ads.js (which embeds the id), the ZIP, createdBy and createdAt are left out. Derived
 * compatibility and configDiff are left out too: saving the same test again keeps its id. */
export function abTestIdentity(record){
  return canonical({schema:record.schema,layout:record.bundle.layout,site:record.site,name:record.name,testId:record.testId,
    trafficBPercent:record.trafficBPercent,arms:record.arms,prebid:record.prebid,loader:record.loader,
    ...(dualHtmlVersion(record.loader?.version)?{nativeBootstrap:record.nativeBootstrap,sources:record.sources}:{}),
    ...(record.pageCounting?{pageCounting:record.pageCounting}:{}),
    files:record.bundle.files.filter(f=>f.path!=='ads.js')});
}
/** Presentation/export identity comes from the saved loader, including an old recovered package. */
export function abGamIdentity(record){
  const version=record?.loader?.version;
  const entry=typeof version==='string'&&Object.hasOwn(registry,version)?registry[version]:null;
  if(!entry||typeof entry.sha256!=='string'||record.loader.sha256!==entry.sha256||typeof record.testId!=='string'||!TEST_ID.test(record.testId))
    invalid('This saved package has no verified GAM identity.');
  return {key:(neutralProtocol(version)||['1.2.0','1.3.0','1.4.0','1.4.1'].includes(version))?'VersionId':'TestId',value:record.testId,label:'Version ID'};
}
/** Accept historical records only under their own immutable loader protocol. */
export function isAbTestSchema(value){
  return record(value)&&value.schema===(neutralProtocol(value.loader?.version)?PUBLIC_AB_TEST_SCHEMA:AB_TEST_SCHEMA);
}
const neutralVersion=v=>v.runtime.capabilities?.includes('neutral-publisher-output')&&(
  v.runtime.runtimeId==='ad-runtime-3.30.2'&&v.runtime.runtimeVersion==='3.30.2'||
  v.runtime.runtimeId==='ad-runtime-3.30.4'&&v.runtime.runtimeVersion==='3.30.4'||
  v.runtime.runtimeId==='ad-runtime-3.30.3'&&v.runtime.runtimeVersion==='3.30.3'||
  v.runtime.runtimeId==='ad-runtime-3.30.1'&&v.runtime.runtimeVersion==='3.30.1'||
  v.runtime.runtimeId==='ad-runtime-3.30.0'&&v.runtime.runtimeVersion==='3.30.0'||
  v.runtime.runtimeId==='ad-runtime-3.31.0'&&v.runtime.runtimeVersion==='3.31.0'&&v.runtime.capabilities?.includes('bid-viewability')||
  v.runtime.runtimeId==='ad-runtime-3.32.0'&&v.runtime.runtimeVersion==='3.32.0'&&v.runtime.capabilities?.includes('bid-viewability')&&v.runtime.capabilities?.includes('dynamic-price-floors')||
  v.runtime.runtimeId==='ad-runtime-3.33.0'&&v.runtime.runtimeVersion==='3.33.0'&&v.runtime.capabilities?.includes('bid-viewability')&&v.runtime.capabilities?.includes('dynamic-price-floors')&&v.runtime.capabilities?.includes('keyword-prebid-gate')||
  v.runtime.runtimeId==='ad-runtime-3.38.2'&&v.runtime.runtimeVersion==='3.38.2'&&['consent-lifecycle','bid-viewability','dynamic-price-floors','keyword-prebid-gate'].every(capability=>v.runtime.capabilities?.includes(capability))||
  fullManagedRuntime(v.runtime)&&['managed-display','keyword-gam-control','bid-viewability','dynamic-price-floors','keyword-prebid-gate'].every(capability=>v.runtime.capabilities?.includes(capability)));
function selectedLoaderVersion(A,B,{loaderVersion,pageCounting,reportingKey}){
  // Mixed original/generated sources belong to the source compatibility gate,
  // before comparing the generated arm's public runtime format.
  if(Boolean(A.original)!==Boolean(B.original))return loaderVersion;
  if([A,B].some(v=>isHtml341Runtime(v.runtime))||dualHtmlVersion(loaderVersion)){
    if(![A,B].every(v=>isHtml341Runtime(v.runtime)))refuse('cmp-pair-required','Select two saved HTML 3.41 scripts; mixed runtime versions are not supported.','startup');
    // No reviewed A/B loader starts the Preview4 SDK context; refuse it by name.
    if([A,B].some(v=>v.runtime.runtimeId==='ad-runtime-3.41.4-preview.4'||v.runtime.runtimeVersion==='3.41.4-preview.4'))
      refuse('cmp-loader-unavailable','HTML 3.41.4 Preview4 has no reviewed A/B loader. Use Preview4 packages individually; saved A/B packages stay unchanged.','startup');
    // No reviewed A/B loader starts the Preview3 SDK context; refuse it by name.
    if([A,B].some(v=>v.runtime.runtimeId==='ad-runtime-3.41.4-preview.3'||v.runtime.runtimeVersion==='3.41.4-preview.3'))
      refuse('cmp-loader-unavailable','HTML 3.41.4 Preview3 has no reviewed A/B loader. Use Preview3 packages individually; saved A/B packages stay unchanged.','startup');
    if(reportingKey!==undefined&&reportingKey!=='VersionId')refuse('neutral-version-id-required','Use Version ID reporting with HTML 3.41.','identity');
    const deferred=A.runtime.runtimeVersion==='3.41.4-preview.2',lateCmp=A.runtime.runtimeVersion==='3.41.4',gamRecovery=A.runtime.runtimeVersion==='3.41.3',corrected=A.runtime.runtimeVersion==='3.41.2',repaired=A.runtime.runtimeVersion==='3.41.1';
    const expected=pageCounting===undefined?(deferred?deferredHtml.AB_LOADER_VERSION:lateCmp?lateCmpHtml.AB_LOADER_VERSION:gamRecovery?gamRecoveryHtml.AB_LOADER_VERSION:corrected?lifecycleHtml.AB_LOADER_VERSION:repaired?repairedHtml.AB_LOADER_VERSION:dualHtml.AB_LOADER_VERSION):(deferred?deferredHtmlCounted.AB_LOADER_VERSION:lateCmp?lateCmpHtmlCounted.AB_LOADER_VERSION:gamRecovery?gamRecoveryHtmlCounted.AB_LOADER_VERSION:corrected?lifecycleHtmlCounted.AB_LOADER_VERSION:repaired?repairedHtmlCounted.AB_LOADER_VERSION:dualHtmlCounted.AB_LOADER_VERSION);
    if(loaderVersion!==undefined&&loaderVersion!==expected)refuse('cmp-loader-required','Use the matching HTML 3.41 loader and select page counting explicitly if needed.','startup');
    return expected;
  }
  if([A,B].some(v=>['3.38.0','3.38.1','3.38.2','3.39.0'].includes(v.runtime.runtimeVersion)&&v.runtime.runtimeId==='ad-runtime-'+v.runtime.runtimeVersion))
    refuse('cmp-compatible-loader-required','CMP lifecycle scripts 3.38.0, 3.38.1, 3.38.2 and 3.39.0 require an A/B loader that starts the wrapper before native ad libraries. The current A/B loader waits for GPT first. Use these packages individually; existing saved A/B packages stay unchanged.','startup');
  const usesRevenue=v=>['3.40.0','3.40.1'].some(version=>v.runtime.runtimeVersion===version||v.runtime.runtimeId==='ad-runtime-'+version);
  if(usesRevenue(A)||usesRevenue(B)||cmpVersion(loaderVersion)){
    const version=[A,B].some(v=>v.runtime.runtimeVersion==='3.40.1'||v.runtime.runtimeId==='ad-runtime-3.40.1')?'3.40.1':'3.40.0';
    if(![A,B].every(v=>v.runtime.runtimeId==='ad-runtime-'+version&&v.runtime.runtimeVersion===version))
      refuse('cmp-pair-required','Select two saved '+version+' HTML scripts for a CMP-first test. Mixed runtime versions are not supported.','startup');
    if(reportingKey!==undefined&&reportingKey!=='VersionId')
      refuse('neutral-version-id-required','Use Version ID reporting with '+version+'.','identity');
    const expected=version==='3.40.1'
      ?pageCounting===undefined?cmpSticky.AB_LOADER_VERSION:cmpStickyCounted.AB_LOADER_VERSION
      :pageCounting===undefined?cmpFirst.AB_LOADER_VERSION:cmpCounted.AB_LOADER_VERSION;
    if(loaderVersion!==undefined&&loaderVersion!==expected)
      refuse('cmp-loader-required','Use the matching CMP-first loader and select page counting explicitly if needed.','startup');
    return expected;
  }
  const a=neutralVersion(A),b=neutralVersion(B);
  const neutralVersions=[A,B].filter(neutralVersion).map(v=>v.runtime.runtimeVersion);
  const versionLabel=['3.38.2','3.38.1','3.35.4','3.35.3','3.35.2','3.35.1','3.35.0','3.33.0','3.32.0','3.31.0','3.30.4','3.30.3','3.30.2','3.30.1']
    .find(version=>neutralVersions.includes(version))??'3.30.0';
  if(a!==b)refuse('public-script-formats-differ',`Choose two legacy versions, or generate both versions with script ${versionLabel} before preparing the A/B package. Existing saved packages are kept.`,'startup');
  if(a&&b){
    if(pageCounting!==undefined)refuse('neutral-counting-unavailable',`Script ${versionLabel} currently supports uncounted A/B packages. Turn off page counting or choose two compatible legacy versions.`,'pageCounting');
    if(reportingKey!==undefined&&reportingKey!=='VersionId')refuse('neutral-version-id-required','New neutral packages use the VersionId GAM key. Choose Version ID reporting.','identity');
    if(loaderVersion!==undefined&&loaderVersion!==neutralLoader.AB_LOADER_VERSION)refuse('neutral-loader-required',`Generate the A/B package with the matching neutral loader for both script ${versionLabel} versions.`,'startup');
    return neutralLoader.AB_LOADER_VERSION;
  }
  if(loaderVersion===neutralLoader.AB_LOADER_VERSION)refuse('neutral-versions-required','The neutral loader requires two compatible versions generated with script 3.30.0, 3.30.1, 3.30.2, 3.30.3, 3.30.4, 3.31.0, 3.32.0, 3.33.0, 3.35.0, 3.35.1, 3.35.2, 3.35.3 or 3.35.4.','startup');
  return loaderVersion??(pageCounting===undefined&&reportingKey==='VersionId'?versionLoader.AB_LOADER_VERSION:undefined);
}
// A dynamic arm may finish after a sibling async GPT tag. The A/B example
// explicitly transfers just that tag to the loader, keeping the same slots.
function cmpExample(v,{loadGpt=!v.inactive}={}){
  let source='';
  try{source=decode.decode(v.files['implementation.html']);}catch{/* Reject invalid examples below. */}
  // MAIN release assembly already renames the reviewed candidate tag to its
  // public ads.js URL. This example is authenticated by that release manifest.
  const public3401=['3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2'].includes(v.runtime.runtimeVersion)&&v.id.startsWith('builtin-release-');
  const script='<script src="./'+(public3401?'ads.js':'ads.min.js')+'"></script>';
  const gpt='<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>';
  if(isHtml341Runtime(v.runtime)&&v.inactive){
    const externalTags=source.match(/<script\b[^>]*\bsrc\s*=\s*(?:"[^"]*"|'[^']*')[^>]*>/gi)??[];
    if(source.split(script).length!==2||(source.includes('ads.min.js')&&public3401)||externalTags.length!==1||externalTags[0]!==script.replace('</script>','')||source.includes('data-ad-gpt='))
      refuse('cmp-example-invalid','Regenerate the inactive HTML 3.41 example without a native ad library tag.','startup');
    return encode.encode(source.replace(script,'<script'+(loadGpt?' data-ad-gpt="after-wrapper"':'')+' src="./ads.js"></script>'));
  }
  if((public3401&&source.includes('<script src="./ads.min.js"></script>'))||source.split(script).length!==2||source.split(gpt).length!==2||source.indexOf(script)>source.indexOf(gpt))
    refuse('cmp-example-invalid','Regenerate both versions with the HTML example that starts the wrapper before GPT.','startup');
  return encode.encode(source.replace(script,'<script data-ad-gpt="after-wrapper" src="./ads.js"></script>').replace(gpt,''));
}

// Stored entries at a fixed 1980 time, sorted, as the package download ZIP (releases.mjs) does.
const zip=files=>zipSync(Object.fromEntries(Object.keys(files).sort().map(p=>[p,[files[p],{level:0,mtime:new Date(1980,0,1)}]])),{level:0});

async function arm(v){
  const bytes=v.files['ads.min.js'];
  return {release:v.id,name:v.name,runtimeVersion:v.runtime.runtimeVersion,path:`r/${v.id}/ads.js`,sha256:await sha256(bytes),integrity:await sri(bytes),...(isHtml341Runtime(v.runtime)?{noRequests:v.inactive}:{})};
}
function validate({site,a,b,trafficBPercent,testId,name}){
  if(typeof site!=='string'||!SITE.test(site))invalid('Choose a site for the test.');
  if(typeof name!=='string'||!name.trim()||name.length>60)invalid('Give the test a name of 1 to 60 characters.');
  if(typeof testId!=='string'||!TEST_ID.test(testId))invalid('Use a TestId of 1 to 24 lowercase letters, digits or underscores, for example "site_1".');
  if(!Number.isInteger(trafficBPercent)||trafficBPercent<0||trafficBPercent>100)invalid('Use a whole number from 0 to 100 for the B traffic share.');
  if(a==null||b==null)invalid('Choose a saved version for both A and B.');
}

/** Compatibility result and summary of differences without building a bundle (for a dry run).
 * {compatible, refusal:{code, check, message}|null, checks, warnings, configDiff|null} */
export async function checkAbCompatibility({site,a,b,loaderVersion,pageCounting,reportingKey}){
  let A,B,diff=null,notes=[];
  try{
    if(typeof site!=='string'||!SITE.test(site))invalid('Choose a site for the test.');
    A=await savedVersion(a,'A');B=await savedVersion(b,'B');diff=sourceDiff(A,B);notes=warnings(A,B);
    loaderVersion=selectedLoaderVersion(A,B,{loaderVersion,pageCounting,reportingKey});
    if(pageCounting!==undefined){
      validatePageCountingConfig(pageCounting);
      if(A.original||B.original)refuse('page-counting-unavailable','Page counting requires two saved built-in versions. Original scripts remain unchanged.','sources');
      if(loaderVersion!==undefined&&!countedProtocol(loaderVersion))invalid('Page counting requires its separately selected loader.');
      loaderVersion=loaderVersion??countingLoader.AB_LOADER_VERSION;
    }else if(countedProtocol(loaderVersion))invalid('Choose page counting explicitly for the new package.');
    if(A.original||B.original)loaderVersion='1.3.0';
    return {compatible:true,refusal:null,checks:await compatibilityChecks(site,A,B,loaderFor(loaderVersion).AB_LOADER_VERSION),warnings:notes,configDiff:diff};
  }catch(e){
    if(e.status!==422)throw e;
    return {compatible:false,refusal:{code:e.code,check:e.check??null,message:e.message},checks:[],warnings:notes,configDiff:diff};
  }
}

/** Builds the publisher-ab-v1 bundle of one A/B test. Throws Error {status:400, code:'invalid-request'}
 * for invalid fields and {status:422, code, check} when the versions cannot be compared. */
export async function composeAbBundle({site,a,b,trafficBPercent,testId,name,loaderVersion,pageCounting,reportingKey}){
  validate({site,a,b,trafficBPercent,testId,name});
  const A=await savedVersion(a,'A'),B=await savedVersion(b,'B');
  loaderVersion=selectedLoaderVersion(A,B,{loaderVersion,pageCounting,reportingKey});
  if(pageCounting!==undefined){
    pageCounting=validatePageCountingConfig(pageCounting);
    if(A.original||B.original)refuse('page-counting-unavailable','Page counting requires two saved built-in versions. Original scripts remain unchanged.','sources');
    if(loaderVersion!==undefined&&!countedProtocol(loaderVersion))invalid('Page counting requires its separately selected loader.');
    loaderVersion=loaderVersion??countingLoader.AB_LOADER_VERSION;
  }else if(countedProtocol(loaderVersion))invalid('Choose page counting explicitly for the new package.');
  const selectedLoader=loaderFor(A.original||B.original?'1.3.0':loaderVersion);
  const checks=await compatibilityChecks(site,A,B,selectedLoader.AB_LOADER_VERSION);
  const arms={A:await arm(A),B:await arm(B)};
  const files={_headers:encode.encode(PAGES_HEADERS)};
  if(A.files['prebid.js'])files['prebid.js']=A.files['prebid.js'].slice();
  // For A/A both arms name the same path, so the bundle holds one arm file.
  for(const v of [A,B])files[`r/${v.id}/ads.js`]=v.files['ads.min.js'].slice();
  if(fullManagedRuntime(A.runtime)){
    for(const path of [...expectedIntegrationKitFiles(A.config.integrationKitFormat),'implementation.html','min-height.css','sticky.css'])files[path]=A.files[path].slice();
    files['README.txt']=encode.encode('Managed HTML / React A/B package\n\nThe root ads.js is the A/B loader. Use the included saved integration examples with that root URL; they wait for the one selected arm to expose its lifecycle API. Keep the publisher CMP and account/business signal connection.\nOne arm is assigned per document; React navigation does not assign a new arm or reset aq_page_request. No paid page counter is included.\nThe original scripts, SDK and integration bytes are preserved. The synthetic React test page and the real publisher staging acceptance are separate checks.\n');
  }
  if(A.original)files['README.txt']=encode.encode(`Original Politika scripts\n\nReplace the existing A/B ads.js loader. Do not add another ads.js tag.\nKeep the existing CMP, GPT, Prebid.js, ad positions and page styles. These dependencies are not bundled.\nThe new loader sends VersionId=${testId} and Variant=A/B. It does not change historical requests.\nOne arm is loaded per page, without load-error or timeout fallback. Original A lacks a native startup guard.\nResults measure all script differences, not only caching. Config snapshots and assignment collection are unavailable.\n\nA: ${A.original.url}\nSHA256: ${A.original.sha256}\nB: ${B.original.url}\nSHA256: ${B.original.sha256}\n`);
  if(pageCounting)files['README.txt']=encode.encode('Optional received page counting\n\nThis new ZIP explicitly selects the all-assigned-v1 population independently of the advertising CMP. Existing CMP, Prebid and ad-serving decisions are unchanged. The publisher must approve this counting population and its permitted deployment before installing the package.\nEvery randomized document assignment is attempted, including failed arms and pages with no ad. Forced QA and pre-assignment exclusions are not assigned pages. Background receipt delivery never delays ads.\nNo cookie, persistent visitor ID, page URL, TC data or IP is included in the application payload. Page-scoped deduplication records expire after 24 hours; daily totals after 90 days. Received counts are not guaranteed complete site pageviews, impressions, revenue, page RPM or a winner.\nThe page origins, collection window and time zone are fixed in this saved package. Changing them requires a new Version ID and ZIP. Existing packages are never upgraded automatically.\n');
  if(cmpVersion(selectedLoader.AB_LOADER_VERSION)){
    files['implementation.html']=cmpExample(A,{loadGpt:!A.inactive||!B.inactive});
    files['README.txt']=encode.encode(`GAM / AdX HTML A/B test · ${A.runtime.runtimeVersion}

Deploy the complete ZIP preserving paths. Keep your approved CMP stub first, your site keywords and existing ad containers. Replace the old wrapper and the separate GPT tag with the single script shown in implementation.html. Do not run the standalone wrapper alongside the test.
${dualHtmlVersion(selectedLoader.AB_LOADER_VERSION)&&files['prebid.js']?'Keep the unchanged prebid.js beside the root ads.js. The selected wrapper starts its one verified SDK only after the real CMP permits its operation. Do not include another Prebid script tag.\n':''}${A.inactive&&B.inactive?'Both saved arms are inactive GAM-only projections: they have no active ad inventory. The selected wrapper finishes without GPT, Prebid, auctions or ad requests. Keep the implementation example without an extra ad library tag. Assignment observations are not ad requests, impressions or revenue.':`The data-ad-gpt="after-wrapper" attribute loads GPT once after the selected wrapper starts. Omit that attribute only when your site owns GPT startup and guarantees that same order. If GPT is already present, the wrapper retains its safe CMP checks.${A.inactive||B.inactive?' An explicitly inactive arm finishes without loading or waiting for GPT or Prebid.':''}`}
Report by VersionId=${testId} and Variant=A/B, including refreshes. Forced ad_variant QA visits are excluded. Compare assignment and execution in window.AdVariant.snapshot(). An unsuccessful load may use the control script without changing the original assignment.
To stop, restore the standalone control wrapper and its matching GPT tag together.
${stickyCmpVersion(selectedLoader.AB_LOADER_VERSION)||dualHtmlVersion(selectedLoader.AB_LOADER_VERSION)?'Reserve the GAM keys VersionId and Variant for this A/B loader at page and slot level. Remove competing targeting or native API overrides before installing. A foreign VersionId matching this test or lost native ownership holds the document before native handoff; correct the integration and reload. Other reserved-key conflicts exclude measurement while preserving unmeasured delivery. Other publisher targeting is preserved.\n':''}\
${pageCounting?'\n'+decode.decode(files['README.txt']):'Page counting is off. No assignment is sent to a collector.\n'}`);
  }
  const inventory=async()=>Promise.all(Object.keys(files).sort().map(async path=>({path,sha256:await sha256(files[path]),bytes:files[path].length})));
  const loader={version:selectedLoader.AB_LOADER_VERSION,sha256:registry[selectedLoader.AB_LOADER_VERSION].sha256};
  const prebid=files['prebid.js']?{sha256:await sha256(files['prebid.js']),version:A.prebidVersion}:null;
  const lineage=dualHtmlVersion(loader.version)?{nativeBootstrap:A.config.nativeBootstrap,sources:{A:A.lineage,B:B.lineage}}:{};
  const record={...lineage,schema:neutralProtocol(selectedLoader.AB_LOADER_VERSION)?PUBLIC_AB_TEST_SCHEMA:AB_TEST_SCHEMA,id:null,site,name,testId,trafficBPercent,arms,prebid,loader,...(pageCounting?{pageCounting}:{}),
    compatibility:{checks,warnings:warnings(A,B)},configDiff:sourceDiff(A,B),
    bundle:{layout:AB_BUNDLE_LAYOUT,files:await inventory(),zipSha256:null},createdBy:null,createdAt:null};
  record.id='abx-'+await sha256(encode.encode(abTestIdentity(record)));
  files['ads.js']=encode.encode(selectedLoader.renderAbLoader({schema:selectedLoader.AB_LOADER_CONFIG_SCHEMA,id:record.id,...(loader.version==='1.1.0'||loader.version==='1.1.1'||loader.version==='1.2.0'||loader.version==='1.4.0'||loader.version==='1.4.1'||neutralProtocol(loader.version)?{site}:{}),testId,name,trafficBPercent,arms,loader,...(dualHtmlVersion(loader.version)?{nativeBootstrap:A.config.nativeBootstrap}:{}),...(pageCounting?{pageCounting}:{})}));
  const ordered=Object.fromEntries(Object.keys(files).sort().map(p=>[p,files[p]]));
  const archive=zip(ordered);
  record.bundle={layout:AB_BUNDLE_LAYOUT,files:await inventory(),zipSha256:await sha256(archive)};
  return {id:record.id,record,files:ordered,zip:archive,zipSha256:record.bundle.zipSha256};
}

function sourceDiff(A,B){
  if(!A.original&&!B.original)return configDiff(A,B);
  if(!A.original||!B.original)return null;
  return [{field:'runtimeVersion',a:A.runtime.runtimeVersion,b:B.runtime.runtimeVersion},
    {field:'sourceBuild',a:A.original.build,b:B.original.build},{field:'bidCache.enabled',a:A.original.cache,b:B.original.cache},
    {field:'sourceUrl',a:A.original.url,b:B.original.url}];
}
