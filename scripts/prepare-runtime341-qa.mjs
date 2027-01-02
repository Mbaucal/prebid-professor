/** Original registered HTML341 candidates for independent native QA.
 * This exports inputs, not native execution/qualification evidence. No serving
 * source, SDK, manifest or generated package member is rewritten here.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,readdir,writeFile,lstat} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {unzipSync} from 'fflate';
import {defaultOverlay} from '../worker/runtime-next/position-settings.mjs';

const ROOT=resolve(import.meta.dirname,'..');
const RUNTIME_ID='ad-runtime-3.41.0', VERSION='3.41.0';
const BASELINE='02cd8ff2b30057441a5e7ca7a6f005edcbd946a8';
const LATER_CATALOG='81f616899ed015639683b95596334d5d0bdce14e';
const LATER_3412_CATALOG='c4feba09ade3f656b69a290ad0ccbf182390e903';
// Exact complete new row only; this does not qualify the successor runtime.
const LATER_3413_ROW_SHA256='c1c2449032c83777e98304162391f76d5d5fde7ba7c2796e884437f11f9381dc';
const LATER_3414_ROW_SHA256='a62664eca952f87ea4dc4040bca196d7f750eb7b2d52c208dca05d5200031120';
const LATER_3414_PREVIEW2_ROW_SHA256='3fe346b1f4ed8854cdddc1f9bdcb3ea16a5392ac648205abbe970f474f196d7c';
const LATER_3414_PREVIEW4_ROW_SHA256='694b746930e1e9c504cae9911ae6d0597d6ae94c185278fbf31088e56f9c645d';
const LATER_3414_PREVIEW3_ROW_SHA256='206f69944d0d36bb96f2b144567d973efeaa191e938d2077a4a3b27af5b4f4c5';
const PRIVATE_ZIP_SHA='edad8c481bf3f13b35623fa347f0be3bf2c0ac2894d1cbcf4429b255937549fe';
const PRIVATE_SDK_SHA='e499f8037b0f8b1470679000bfb65181d1514221ab4953bfe8fb8faeb42439c2';
const RETAINED_OUTER_SHA='58bc41350b2ee1904da05d8e24b5dc5c61f4d08de5e63d8c55cd177e9e17b9b6';
const RETAINED_INNER_SHA='e6af76c03a39f9ab943cbd74a023e00f1a18a040e5c18c669be868a92c4fc2c9';
const RETAINED_INNER_MEMBER='politika-restored-draft.zip';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>JSON.stringify(value,null,2)+'\n';
const git=(root,...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024}).trim();
const canonical=value=>JSON.stringify(value,(_key,item)=>!item||typeof item!=='object'||Array.isArray(item)?item:
  Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])));
const imported=(root,path)=>import(pathToFileURL(resolve(root,path)).href);

function change(snapshot,edit){const config=JSON.parse(snapshot.config.config_json);edit(config);snapshot.config.config_json=JSON.stringify(config);}
function refresh(enabled=true){return {enabled,minSeconds:30,minViewPct:70,exitViewPct:30,accumulateViewTime:true,
  minGapSeconds:30,maxRefreshes:20,requirePreviousViewable:false,checkEveryMs:1000};}
function unit(code,type='ATF',map='display'){return {code,type,media_type:'banner',size_map_key:map,enabled:1,sort_order:0};}
function addUnit(snapshot,code,type,map,dom,path){snapshot.units.push({...unit(code,type,map),sort_order:snapshot.units.length});change(snapshot,c=>{
  c.runtimeControls.publisherCompatibility.units[code]={domId:dom,gamCode:path.split('/').at(-1),position:code};});}
function base(key,enabled=true){
  const config={enablePrebid:enabled,userSync:false,runtimeControls:{sticky:{bottomAdUnitId:''},floors:{enabled:false},currencyConversion:{enabled:false},
    consentLifecycle:{mode:'recover',stallAfterMs:1500},
    publisherCompatibility:{schemaVersion:1,enabled:true,sendPosition:true,duplicateDomIds:'visible-only',units:{
      Primary:{domId:'publisher-primary',gamCode:'CustomPrimary',position:'Primary'},
      Peer:{domId:'publisher-peer',gamCode:'CustomPeer',position:'Peer'}}},
    revenueOptimization:{schemaVersion:1,scopes:{__DEFAULT__:{refreshBatchWindowMs:250}}}}};
  return {site:{id:'qa341-'+key,name:'HTML341 synthetic '+key,domain:'publisher.fixture.invalid',gam_path:'/12345,45678/site/'},
    config:{config_json:JSON.stringify(config)},units:[unit('Primary'),{...unit('Peer'),sort_order:1}],
    maps:[{name:'display',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])},
      {name:'sticky',map_json:JSON.stringify([{viewport:[0,0],sizes:[[320,50]]}])},
      {name:'overlay',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]},{viewport:[1024,0],sizes:[[800,600]]}])},
      {name:'video',map_json:JSON.stringify([{viewport:[0,0],sizes:[[640,360]]}])}],
    bidders:[{bidder:'pubmatic',enabled:1,params_json:JSON.stringify({publisherId:'1',adSlot:'qa-primary'})},
      {bidder:'openx',enabled:1,params_json:JSON.stringify({unit:'1',delDomain:'ssp.fixture.invalid'})}],
    overrides:[],prebidBuilds:[],rules:[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:900,cmpTimeout:1500,refresh:refresh(),lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0}})}]};
}
const roles={primaryLogicalId:'Primary',peerLogicalId:'Peer'};
const video={format:'outstream',playerSize:[640,360],minDuration:1,maxDuration:30,playbackMethod:2,placement:3,plcmt:4,
  partner:{bidder:'pubmatic',adapter:'pubmatic',outstreamAU:'synthetic-video',activationConfirmed:true},cacheUrl:'https://prebid.adnxs.com/pbc/v1/cache'};

/** Synthetic settings only. Real SDK/source proof is acquired separately. */
export function runtime341QaSnapshots({includePrivateReference=false}={}){
  const rows=[];
  function add(key,enabled,cohorts,edit=()=>{},extraRoles=roles){const snapshot=base(key,enabled);edit(snapshot);
    rows.push({key,snapshot,roles:{...extraRoles},sdkProfile:enabled?'feature1134':null,cohorts});}
  function variant(key,parentKey,cohorts,edit){const parent=rows.find(row=>row.key===parentKey);assert(parent);
    const snapshot=structuredClone(parent.snapshot);
    snapshot.site={...snapshot.site,id:'qa341-'+key,name:'HTML341 synthetic '+key};edit(snapshot);
    rows.push({key,snapshot,roles:{...parent.roles},sdkProfile:JSON.parse(snapshot.config.config_json).enablePrebid?parent.sdkProfile:null,cohorts});}
  add('off-baseline',false,['sdk-startup','consent-recovery']);
  add('off-refresh',false,['refresh']);
  add('on-refresh',true,['refresh','consent-recovery','sdk-startup']);
  add('on-sticky-global-off',true,['sticky'],snapshot=>{
    addUnit(snapshot,'Sticky','BTF','sticky','publisher-sticky','/12345,45678/site/CustomSticky');
    snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:900,cmpTimeout:1500,refresh:refresh(false),lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0}})},
      {rule_key:'Sticky',rule_json:JSON.stringify({refresh:refresh(true)})}];
    change(snapshot,c=>{c.runtimeControls.sticky.bottomAdUnitId='Sticky';});
  },{...roles,stickyLogicalId:'Sticky'});
  add('on-cache',true,['cache'],snapshot=>change(snapshot,c=>{c.prebidBidCache={enabled:true,maxBidAgeSeconds:75,positionOverrides:{Primary:true,Peer:true}};}));
  // A native transport must separately return an adapter-honored long TTL.
  // This authored age keeps the60-second consumption check clear of expiry.
  add('on-cache-long',true,['cache'],snapshot=>change(snapshot,c=>{c.prebidBidCache={enabled:true,maxBidAgeSeconds:180,positionOverrides:{Primary:true,Peer:true}};}));
  add('on-lazy',true,['refresh'],snapshot=>{
    snapshot.units.find(row=>row.code==='Peer').type='BTF';snapshot.rules.push({rule_key:'__BTF__',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:400,renderMarginPx:100}})});
    change(snapshot,c=>{c.runtimeControls.revenueOptimization.scopes.__BTF__={desktop:{mode:'lazy',distancePx:100,adaptive:true,maxPx:800,estimateMs:500},mobile:{mode:'lazy',distancePx:100}};});
  });
  add('on-identity',true,['identity']);
  add('on-identity-crossed',true,['identity'],snapshot=>change(snapshot,c=>{
    c.runtimeControls.publisherCompatibility.units.Primary.domId='Peer';
    c.runtimeControls.publisherCompatibility.units.Peer.domId='Primary';
  }));
  for(const enabled of [true,false])add(enabled?'on-takeover':'off-takeover',enabled,['formats'],snapshot=>{
    addUnit(snapshot,'Overlay','ATF','overlay','publisher-overlay','/12345,45678/site/CustomOverlay');
    change(snapshot,c=>{c.runtimeControls.adPositions={Overlay:{...defaultOverlay(),demand:'site',desktopSeconds:0,mobileSeconds:0}};});
  },{...roles,takeoverLogicalId:'Overlay'});
  add('off-hybrid',false,['formats'],snapshot=>change(snapshot,c=>{c.runtimeControls.outstream={schemaVersion:1,units:{Primary:{...video,format:'banner-outstream'}}};}));
  for(const enabled of [true,false])add(enabled?'on-video':'off-inactive-video',enabled,['formats'],snapshot=>{
    snapshot.units=[unit('Video','ATF','video')];change(snapshot,c=>{
      c.runtimeControls.publisherCompatibility.units={Video:{domId:'publisher-video',gamCode:'CustomVideo',position:'Video'}};
      c.runtimeControls.outstream={schemaVersion:1,units:{Video:structuredClone(video)}};
    });
  },{primaryLogicalId:'Video'});
  add('on-policy',true,['bidding-policy','cache'],snapshot=>{
    snapshot.overrides=[{bidder:'pubmatic',enabled:1,scope_type:'adunit',scope_key:'Primary',params_json:'{"adSlot":"qa-primary-override"}'},
      {bidder:'pubmatic',enabled:1,scope_type:'device',scope_key:'mobile',params_json:'{"adSlot":"qa-mobile-override"}'}];
    snapshot.bidders[0].account_json=JSON.stringify({bidder:'pubmatic',baseAdapter:'pubmatic',displayName:'Synthetic account',schain:{mode:'custom',config:{ver:'1.0',complete:1,nodes:[{asi:'ssp.fixture.invalid',sid:'synthetic-account',hp:1}]}}});
    change(snapshot,c=>{
      c.userSync={syncEnabled:true,aliasSyncEnabled:false,userIds:[{name:'sharedId'}]};c.prebidBidCache={enabled:true,maxBidAgeSeconds:75};
      c.adaptiveAuctionTimeout={enabled:true};
      Object.assign(c.runtimeControls,{floors:{enabled:true,currency:'USD',hardFloor:0.2,bidderFloors:{openx:0.15},rules:{}},
        currencyConversion:{enabled:true,url:'https://qa341-assets.fixture.invalid/currency.json'},
        schain:{enabled:true,ver:'1.0',complete:1,nodes:[{asi:'seller.fixture.invalid',sid:'synthetic-publisher',hp:1}]},
        bidViewability:{enabled:true,firePixels:false},dynamicFloors:{enabled:true,endpoint:'https://qa341-assets.fixture.invalid/floors.json'},
        bidderRules:{schemaVersion:1,enabled:true,rules:[{id:'mobile-rule',name:'Synthetic policy',enabled:true,bidder:'pubmatic',positions:['Primary'],countries:{mode:'all',values:[],unknown:'allow'},devices:['desktop','tablet','mobile']}]},
        deals:{schemaVersion:1,entries:[{id:'qa-deal',name:'Synthetic deal',bidder:'pubmatic',dealId:'12345',positions:['Primary'],startsAt:'2026-12-01T00:00:00.000Z',endsAt:'2027-12-01T00:00:00.000Z',enabled:true,mode:'price'}]},
        placementSignals:{schemaVersion:1,units:{Primary:{pos:1,gpid:'/12345,45678/site/StablePrimary'},Peer:{pos:3}}}});
    });
  });
  variant('on-policy-restricted','on-policy',['bidding-policy'],snapshot=>{
    snapshot.overrides=[{bidder:'pubmatic',enabled:1,scope_type:'adunit',scope_key:'Primary',params_json:'{"adSlot":"qa-primary-override"}'},
      {bidder:'pubmatic',enabled:1,scope_type:'device',scope_key:'desktop',params_json:'{"adSlot":"qa-desktop-override"}'},
      {bidder:'pubmatic',enabled:1,scope_type:'device',scope_key:'mobile',params_json:'{"adSlot":"qa-mobile-override"}'}];
    change(snapshot,c=>{c.runtimeControls.bidderRules={schemaVersion:1,enabled:true,rules:[{id:'primary-desktop-rs',name:'Primary desktop Serbia only',
      enabled:true,bidder:'pubmatic',positions:['Primary'],countries:{mode:'include',values:['RS'],unknown:'skip'},devices:['desktop']}]};});
  });
  variant('on-cache-responsive','on-cache-long',['cache'],snapshot=>{
    snapshot.maps.push({name:'primary-responsive',map_json:JSON.stringify([{viewport:[0,0],sizes:[[320,50]]},{viewport:[768,0],sizes:[[300,250]]}])});
    snapshot.units.find(unit=>unit.code==='Primary').size_map_key='primary-responsive';
  });
  variant('on-cache-time-floor','on-cache-long',['cache','bidding-policy'],snapshot=>change(snapshot,c=>{
    c.runtimeControls.floors={enabled:true,currency:'EUR',hardFloor:0.2,bidderFloors:{},rules:{
      'banner|300x250|desktop|*|morning':0.2,'banner|300x250|desktop|*|afternoon':2}};
    c.runtimeControls.dynamicFloors={enabled:false,endpoint:''};
    c.runtimeControls.currencyConversion={enabled:true,url:'https://qa341-assets.fixture.invalid/currency.json'};
  }));
  for(const [key,exclusions]of [['on-refresh-exclude-advertiser',{advertiserIds:[424242]}],['on-refresh-exclude-line-item',{lineItemIds:[515151]}]])
    variant(key,'on-refresh',['refresh'],snapshot=>change(snapshot,c=>{
      c.runtimeControls.revenueOptimization.scopes.Primary=exclusions;
    }));
  for(const [key,parent]of [['off-sticky-global-off','on-sticky-global-off'],['off-refresh-exclude-advertiser','on-refresh-exclude-advertiser'],['off-refresh-exclude-line-item','on-refresh-exclude-line-item']])
    variant(key,parent,[key.includes('sticky')?'sticky':'refresh'],snapshot=>change(snapshot,c=>{c.enablePrebid=false;}));
  for(const mode of ['on','off']){
    variant(mode+'-publisher-compatibility',mode+'-refresh',['publisher-compatibility'],snapshot=>{
      addUnit(snapshot,'Branding_Left','ATF','branding','publisher-branding-left','/12345,45678/site/CustomBrandingLeft');
      snapshot.maps.push({name:'branding',map_json:JSON.stringify([{viewport:[0,0],sizes:[]},{viewport:[1600,0],sizes:[[160,600]]}])});
      change(snapshot,c=>{
        c.runtimeControls.containerRecovery={enabled:true};
        c.runtimeControls.layoutPolicies={Primary:{centering:'center',recoverEmptyFixedParent:true},Peer:{centering:'center'},
          Branding_Left:{centering:'publisher-css',recoverEmptyFixedParent:true}};
        Object.assign(c.runtimeControls.publisherCompatibility,{keywordSource:'global-binding',duplicateDomIds:'visible-only',sendPosition:true,articleTagsMode:'multiple',fallbackToTags:true});
      });
    });
    rows.at(-1).roles.brandingLogicalId='Branding_Left';
  }
  if(includePrivateReference){add('on-reference1111',true,['sdk-startup']);rows.at(-1).sdkProfile='reference1111';}
  return rows;
}

async function ordinaryFile(path){const stat=await lstat(path);assert(stat.isFile()&&!stat.isSymbolicLink(),'Use an ordinary input file: '+path);return readFile(path);}

// A later catalog entry is not native qualification for that later runtime.
// The caller obtains `reviewed` only from the immutable catalog commit above.
export function assertRuntime341CatalogHistory(history,previous,reviewed=null,reviewed3412=null){
  const historical=history.filter(row=>row.id!==RUNTIME_ID);
  if(canonical(historical)===canonical(previous))return;
  assert(Array.isArray(reviewed),'Use the immutable reviewed successor catalog.');
  const successors=reviewed.filter(row=>row.id==='ad-runtime-3.41.1');
  assert.equal(successors.length,1,'Use the exact separately reviewed successor.');
  assert.equal(successors[0].version,'3.41.1');
  assert.equal(successors[0].codeSha256,'985fef623422468eedefe4fced6a322b4555b2485678a5fac6d18f85311eabfa');
  assert.equal(successors[0].sourceCommit,'0771ee8664eea69c2b82f29c2545f3c95a090150');
  assert.deepEqual(reviewed.filter(row=>row.id!==RUNTIME_ID&&row.id!=='ad-runtime-3.41.1'),previous,'The complete historical catalog must remain unchanged.');
  if(canonical(history)===canonical(reviewed))return;
  let admittedHistory=history;
  const gamRecovery=history.filter(row=>row.id==='ad-runtime-3.41.3');
  const lateCmp=history.filter(row=>row.id==='ad-runtime-3.41.4');
  const deferredRecovery=history.filter(row=>row.id==='ad-runtime-3.41.4-preview.2');
  const stickyRefresh=history.filter(row=>row.id==='ad-runtime-3.41.4-preview.3');
  const gpt=history.filter(row=>row.id==='ad-runtime-3.41.4-preview.4');
  if(gpt.length){
    assert.equal(gpt.length,1,'Use one exact reviewed 3.41.4 Preview4 catalogue row.');
    assert.equal(sha(canonical(gpt[0])),LATER_3414_PREVIEW4_ROW_SHA256,'Unreviewed 3.41.4 Preview4 catalogue row.');
    assert.equal(stickyRefresh.length,1,'The complete reviewed 3.41.4 Preview3 history is mandatory.');
  }
  if(stickyRefresh.length){
    assert.equal(stickyRefresh.length,1,'Use one exact reviewed 3.41.4 Preview3 catalogue row.');
    assert.equal(sha(canonical(stickyRefresh[0])),LATER_3414_PREVIEW3_ROW_SHA256,'Unreviewed 3.41.4 Preview3 catalogue row.');
    assert.equal(deferredRecovery.length,1,'The complete reviewed 3.41.4 Preview2 history is mandatory.');
  }
  if(deferredRecovery.length){
    assert.equal(deferredRecovery.length,1,'Use one exact reviewed 3.41.4 Preview2 catalogue row.');
    assert.equal(sha(canonical(deferredRecovery[0])),LATER_3414_PREVIEW2_ROW_SHA256,'Unreviewed 3.41.4 Preview2 catalogue row.');
    assert.equal(lateCmp.length,1,'The complete reviewed 3.41.4 history is mandatory.');
  }
  if(lateCmp.length){
    assert.equal(lateCmp.length,1,'Use one exact reviewed 3.41.4 catalogue row.');
    assert.equal(sha(canonical(lateCmp[0])),LATER_3414_ROW_SHA256,'Unreviewed 3.41.4 catalogue row.');
    assert.equal(gamRecovery.length,1,'The complete reviewed 3.41.3 history is mandatory.');
  }
  if(gamRecovery.length){
    assert.equal(gamRecovery.length,1,'Use one exact reviewed 3.41.3 catalogue row.');
    assert.equal(sha(canonical(gamRecovery[0])),LATER_3413_ROW_SHA256,'Unreviewed 3.41.3 catalogue row.');
    const prefix=[...gpt,...stickyRefresh,...deferredRecovery,...(lateCmp.length?[lateCmp[0]]:[]),gamRecovery[0]];
    assert.deepEqual(history,[...prefix,...reviewed3412],'Preserve all reviewed prior records and their order.');
    admittedHistory=history.slice(prefix.length);
  }
  assert.deepEqual(admittedHistory,reviewed3412,'Historical registered releases changed or an unknown successor was introduced.');
  const current=admittedHistory.filter(row=>row.id==='ad-runtime-3.41.2');
  assert.equal(current.length,1,'Use the exact separately reviewed 3.41.2 catalog.');
  assert.equal(current[0].version,'3.41.2');
  assert.equal(current[0].codeSha256,'a37c7575f64472ab5ad9bc1cf8efd5b3610415ce42a0ade68b704024d78155ef');
  assert.equal(current[0].sourceCommit,'30c0e8bce9f7663974da62c2c9ecf1d5ceb3d697');
  assert.deepEqual(admittedHistory.filter(row=>row.id!=='ad-runtime-3.41.2'),reviewed,'The complete59 reviewed historical releases must remain unchanged.');
}

/** No development descriptor or caller-supplied readiness flag is accepted. */
export async function registeredRuntime341(sourceRoot=ROOT){
  const root=resolve(sourceRoot);assert.equal(git(root,'rev-parse','--show-toplevel'),root,'Use an explicit source worktree root.');
  assert.equal(git(root,'status','--porcelain','--untracked-files=normal'),'','Registered fixture source must be clean.');
  const {validateRuntimeDescriptor,pinRuntime}=await imported(root,'worker/runtime/version-pin.mjs');
  const {descriptor:raw,sourceComponents}=await imported(root,'.generated/runtime-341-manifest.mjs');
  const descriptor=validateRuntimeDescriptor(raw);assert.equal(descriptor.id,RUNTIME_ID);assert.equal(descriptor.version,VERSION);assert.equal(descriptor.channel,'preview');
  const history=JSON.parse(await readFile(resolve(root,'worker/runtime/runtime-releases.json'),'utf8'));
  const records=history.filter(row=>row.id===RUNTIME_ID);assert.equal(records.length,1,'Use the actual unique registered HTML341 release.');
  const previous=JSON.parse(git(root,'show',BASELINE+':worker/runtime/runtime-releases.json'));
  const reviewed=canonical(history.filter(row=>row.id!==RUNTIME_ID))===canonical(previous)?null:JSON.parse(git(root,'show',LATER_CATALOG+':worker/runtime/runtime-releases.json'));
  const reviewed3412=reviewed&&canonical(history)!==canonical(reviewed)?JSON.parse(git(root,'show',LATER_3412_CATALOG+':worker/runtime/runtime-releases.json')):null;
  assertRuntime341CatalogHistory(history,previous,reviewed,reviewed3412);
  const release=records[0];assert.equal(release.codeSha256,descriptor.codeSha256);assert.equal(release.sourceManifest,'scripts/prepare-runtime341.mjs');
  assert.match(release.sourceCommit,/^[a-f0-9]{40}$/);assert.deepEqual([...release.capabilities].sort(),descriptor.capabilities);
  assert(Array.isArray(sourceComponents)&&sourceComponents.length,'Registered components are missing.');
  assert.equal(sha(JSON.stringify(sourceComponents)),descriptor.codeSha256,'Registered component digest differs.');
  const byPath=new Map(sourceComponents.map(row=>[row.path,row.sha256]));assert.equal(byPath.size,sourceComponents.length,'Duplicate registered source component.');
  const {sourceComponents:parent}=await imported(root,'.generated/runtime-3401-manifest.mjs');
  assert.equal(sha(JSON.stringify(parent)),'8f09bd178f71217f9ed09b7a73350a6db03acea6355a719b17c7eff0f875a9d8','Qualified parent source changed.');
  assert(parent.every(row=>byPath.get(row.path)===row.sha256),'Registered source omits a qualified parent component.');
  for(const folder of ['worker/runtime-341','shared/runtime-341'])for(const name of await readdir(resolve(root,folder))){
    if(name.endsWith('.mjs'))assert(byPath.has(folder+'/'+name),'Registered closure omits HTML341 module: '+name);
  }
  for(const row of sourceComponents){
    assert(typeof row.path==='string'&&!row.path.startsWith('/')&&!row.path.split('/').includes('..'),'Unsafe source component.');
    if(row.path==='reference391.mjs')continue;
    const bytes=await ordinaryFile(resolve(root,row.path));assert.equal(sha(bytes),row.sha256,'Current registered source differs: '+row.path);
    const witnessed=execFileSync('git',['show',release.sourceCommit+':'+row.path],{cwd:root,maxBuffer:16*1024*1024});
    assert.equal(sha(witnessed),row.sha256,'Committed source witness differs: '+row.path);
  }
  return {root,descriptor,pin:pinRuntime(descriptor,{allowPreview:true}),release,components:sourceComponents,head:git(root,'rev-parse','HEAD')};
}

function checkedPrivateMember(bytes,member){
  const program=`import sys,zipfile,io,pathlib,stat
raw=sys.stdin.buffer.read(16*1024*1024+1);assert 0<len(raw)<=16*1024*1024
with zipfile.ZipFile(io.BytesIO(raw)) as z:
 infos=z.infolist();names=z.namelist()
 assert 0<len(infos)<=1000 and len(names)==len(set(names))
 assert sum(i.file_size for i in infos)<=16*1024*1024
 for i in infos:
  p=pathlib.PurePosixPath(i.filename)
  assert not p.is_absolute() and '..' not in p.parts and '\\\\' not in i.filename and not i.flag_bits&1 and not stat.S_ISLNK(i.external_attr>>16)
 assert z.testzip() is None
 sys.stdout.buffer.write(z.read(sys.argv[1]))`;
  return execFileSync('python3',['-c',program,member],{input:bytes,stdio:['pipe','pipe','pipe'],maxBuffer:16*1024*1024});
}

export async function loadRuntime341PrivateReference({privateReferenceZip=null,privateReferenceLibraryZip=null}={}){
  assert(Boolean(privateReferenceZip)!==Boolean(privateReferenceLibraryZip),'Choose exactly one explicit private original source.');
  if(privateReferenceLibraryZip){
    const path=resolve(privateReferenceLibraryZip),outer=await ordinaryFile(path);
    assert.equal(sha(outer),RETAINED_OUTER_SHA,'Retained Library outer ZIP differs.');
    const inner=checkedPrivateMember(outer,RETAINED_INNER_MEMBER);
    assert.equal(sha(inner),RETAINED_INNER_SHA,'Retained original inner ZIP differs.');
    const bytes=checkedPrivateMember(inner,'prebid.js');assert.equal(sha(bytes),PRIVATE_SDK_SHA,'Retained exact SDK differs.');
    return {bytes,sourceProvenance:{kind:'retained-library-outer-original-zip',
      outerZip:{path,sha256:RETAINED_OUTER_SHA},innerMember:RETAINED_INNER_MEMBER,
      innerZipSha256:RETAINED_INNER_SHA,sdkMember:'prebid.js',sdkSha256:PRIVATE_SDK_SHA}};
  }
  const zip=await ordinaryFile(resolve(privateReferenceZip));assert.equal(sha(zip),PRIVATE_ZIP_SHA,'Private original ZIP differs.');
  const files=unzipSync(zip),bytes=files['prebid.js'];assert(bytes instanceof Uint8Array,'Original ZIP has no prebid.js.');
  return {bytes};
}

async function sdkFor(source,profile,privateReferenceZip,privateReferenceLibraryZip){
  const {parsePrebidHeader}=await imported(source.root,'worker/runtime/prebid-artifact-check-v2.mjs');
  let bytes,expected,sourceProvenance;
  if(profile==='feature1134'){
    const {approvedViewabilityBuilds}=await imported(source.root,'shared/bid-viewability/approved-builds.mjs');
    expected=approvedViewabilityBuilds.find(row=>row.variant==='ad-viewability-1');assert(expected,'Use the approved standard HTML v1 SDK.');
    bytes=await ordinaryFile(resolve(source.root,expected.artifact));
  }else{
    assert.equal(profile,'reference1111');
    ({bytes,sourceProvenance}=await loadRuntime341PrivateReference({privateReferenceZip,privateReferenceLibraryZip}));
    expected={sha256:PRIVATE_SDK_SHA,version:'11.11.0'};
  }
  assert.equal(sha(bytes),expected.sha256,'Original SDK bytes differ.');
  const header=parsePrebidHeader(new TextDecoder('utf-8',{fatal:true}).decode(bytes));assert.equal(header.version,expected.version);
  if(expected.modules)assert.deepEqual(header.modules,[...expected.modules]);
  return {bytes:Uint8Array.from(bytes).buffer,version:header.version,sha256:sha(bytes),modules:header.modules,sourceProvenance};
}

export async function prepareRuntime341Qa({out,sourceRoot=ROOT,privateReferenceZip=null,privateReferenceLibraryZip=null,cases=null,buildTimestamp='20261221_120000'}={}){
  assert(!(privateReferenceZip&&privateReferenceLibraryZip),'Choose only one explicit private original source.');
  assert(out,'Choose an empty output directory.');out=resolve(out);const source=await registeredRuntime341(sourceRoot);
  assert.equal((await readdir(out).catch(error=>{if(error.code==='ENOENT')return [];throw error;})).length,0,'Do not overwrite QA inputs.');
  const chosen=runtime341QaSnapshots({includePrivateReference:Boolean(privateReferenceZip||privateReferenceLibraryZip)});
  if(cases){assert(Array.isArray(cases)&&cases.length&&new Set(cases).size===cases.length,'Choose unique explicit fixture keys.');for(const key of cases)assert(chosen.some(row=>row.key===key),'Unknown fixture: '+key);}
  const rows=cases?chosen.filter(row=>cases.includes(row.key)):chosen;
  const {previewInput}=await imported(source.root,'worker/runtime-341/snapshot.mjs');
  const {prebidRequirements}=await imported(source.root,'worker/runtime-341/prebid-requirements.mjs');
  const {inspectPrebidArtifact}=await imported(source.root,'worker/runtime/prebid-artifact-check-v2.mjs');
  const {createArtifactBuilder341}=await imported(source.root,'worker/runtime-341/artifact-candidate.mjs');
  const {describeCandidate}=await imported(source.root,'worker/runtime/draft-release-store.mjs');
  const {digest}=await imported(source.root,'worker/runtime/preview-snapshot.mjs');
  const builder=createArtifactBuilder341(source.descriptor),sdks=new Map(),artifacts=[];
  await mkdir(out,{recursive:true});
  async function put(path,bytes){const target=resolve(out,path);assert(!relative(out,target).startsWith('..'+sep),'Output escaped its directory.');await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes,{flag:'wx'});return {path,sha256:sha(bytes)};}
  const descriptor=await put('proof/descriptor.json',json(source.descriptor)),release=await put('proof/release.json',json(source.release)),components=await put('proof/components.json',json(source.components));
  for(const row of rows){
    const snapshot=row.snapshot,original=structuredClone(snapshot);let prebid=null,sdk=null;
    if(row.sdkProfile){
      if(!sdks.has(row.sdkProfile))sdks.set(row.sdkProfile,await sdkFor(source,row.sdkProfile,privateReferenceZip,privateReferenceLibraryZip));sdk=sdks.get(row.sdkProfile);
      const id='qa-'+row.sdkProfile,key='publishers/'+snapshot.site.id+'/prebid-builds/'+id+'/prebid.js';
      const build={id,publisher_id:snapshot.site.id,status:'current',version:sdk.version,file_key:key,modules_json:JSON.stringify(sdk.modules),uploaded_at:'2026-12-21T12:00:00.000Z'};
      snapshot.prebidBuilds=[build];original.prebidBuilds=structuredClone(snapshot.prebidBuilds);
      const input=previewInput(snapshot,source.descriptor,buildTimestamp),requirements=prebidRequirements(input,undefined,sdk.version);
      const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(path){assert.equal(path,key);return {size:sdk.bytes.byteLength,customMetadata:{version:sdk.version,sha256:sdk.sha256},async arrayBuffer(){return sdk.bytes.slice(0);}};}});
      assert.equal(report.status,'checked',JSON.stringify(report.issues));prebid={bytes:sdk.bytes.slice(0),report};
    }
    const candidate=await builder({snapshot,pin:source.pin,buildTimestamp,prebid});assert.deepEqual(snapshot,original,'Generator mutated requested snapshot.');
    const checked=await describeCandidate(snapshot.site.id,candidate);
    for(const[name,bytes]of Object.entries(checked.files))await put('artifacts/'+row.key+'/'+name,bytes);
    const snapshotProof=await put('snapshots/'+row.key+'.json',json(original)),serialized=canonical(original),digestProof=await put('snapshots/'+row.key+'.digest.json',serialized);
    assert.equal(await digest(original),sha(serialized),'Canonical original snapshot differs from app digest.');
    artifacts.push({key:row.key,filesDir:'artifacts/'+row.key,sourceKind:candidate.manifest.kind,acquisition:{kind:'local-parity'},
      originalSnapshot:{...snapshotProof,expectedConfigHash:sha(serialized),digestInputPath:digestProof.path,digestInputSha256:digestProof.sha256},
      sdkReference:sdk?{profile:row.sdkProfile,sha256:sdk.sha256,modules:sdk.modules,
        ...(sdk.sourceProvenance?{sourceProvenance:sdk.sourceProvenance}:{})}:null,roles:row.roles,requiredCases:[]});
  }
  assert.equal(git(source.root,'rev-parse','HEAD'),source.head,'Source HEAD changed while exporting.');
  assert.equal(git(source.root,'status','--porcelain','--untracked-files=normal'),'','Source changed while exporting.');
  const cohortNames=['refresh','identity','sticky','cache','bidding-policy','consent-recovery','formats','sdk-startup','ab','publisher-compatibility'];
  const cohorts=Object.fromEntries(cohortNames.map(name=>[name,{artifactKeys:rows.filter(row=>row.cohorts.includes(name)).map(row=>row.key)}]));
  const manifest={schemaVersion:1,kind:'runtime341-native-fixtures',source:{runtimeId:RUNTIME_ID,version:VERSION,runtimeSha256:source.descriptor.codeSha256,
    sourceHead:source.head,sourceRoot:source.root,descriptor,release,components},artifacts,cohorts,runtime341Qualified:false,
    scope:'Original local registered candidates and requested snapshots only. No browser/native execution, TEST acquisition, publisher delivery, revenue or release acceptance is established.'};
  await put('fixtures.json',json(manifest));return manifest;
}

if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
  const options={};for(let index=2;index<process.argv.length;index++){
    const name=process.argv[index];assert(['--out','--source-root','--private-reference-zip','--private-reference-library-zip','--cases','--build-timestamp'].includes(name)&&!Object.hasOwn(options,name),'Use explicit known fixture options.');
    const value=process.argv[++index];assert(value&&!value.startsWith('--'),'Missing '+name+' value.');options[name]=value;
  }
  const result=await prepareRuntime341Qa({out:options['--out'],sourceRoot:options['--source-root']??ROOT,privateReferenceZip:options['--private-reference-zip']??null,
    privateReferenceLibraryZip:options['--private-reference-library-zip']??null,
    cases:options['--cases']?.split(','),buildTimestamp:options['--build-timestamp']??'20261221_120000'});
  console.log(JSON.stringify({fixtures:resolve(options['--out'],'fixtures.json'),artifacts:result.artifacts.length,runtimeSha256:result.source.runtimeSha256,runtime341Qualified:false}));
}
