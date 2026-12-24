import { mkdir,writeFile,readFile,readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Miniflare,Headers as MiniflareHeaders } from './local-miniflare.mjs';
import { positionFixture } from '../tests/support/position-runtime-fixture.mjs';
import { runtimeCatalog,buildArtifactCandidate,previewInput } from '../worker/test-workspace/runtime-catalog.mjs';
import { pinRuntime } from '../worker/runtime/version-pin.mjs';
import { saveDraftRelease } from '../worker/runtime/draft-release-store.mjs';
import { prebidRequirements, sha256 } from '../worker/runtime/prebid-artifact-check.mjs';
import { testPageScript } from '../.generated/test-page-client.mjs';
const out=new URL('../.generated/test-page-evidence/',import.meta.url);await mkdir(out,{recursive:true});
const snapshot=positionFixture(false),config=JSON.parse(snapshot.config.config_json);
delete config.runtimeControls.adPositions;config.runtimeControls.sticky.bottomAdUnitId='Sticky';snapshot.config.config_json=JSON.stringify(config);
snapshot.units[2].code='Branding';
snapshot.maps[1].map_json=JSON.stringify([{viewport:[0,0],sizes:[]},{viewport:[1300,0],sizes:[[160,600]]}]);
snapshot.units.push({code:'Sticky',type:'ATF',media_type:'banner',size_map_key:'sticky',enabled:1,sort_order:3});
snapshot.maps.push({name:'sticky',map_json:JSON.stringify([{viewport:[0,0],sizes:[[320,50]]},{viewport:[1200,0],sizes:[[970,90]]}])});
// The HTML must come from the actual Wrangler bundle, not an imported source
// renderer: source-only tests missed Function#toString dropping __name helpers.
const compiled=new URL('../.generated/test-workspace-active-dry-run/',import.meta.url);
const names=(await readdir(compiled)).filter(name=>/\.m?js$/.test(name));assert.equal(names.length,1);
const script=await readFile(new URL(names[0],compiled),'utf8');
const workerConfig=JSON.parse(await readFile(new URL('../ops/runtime-test/wrangler.active.jsonc',import.meta.url),'utf8'));
const origin=workerConfig.vars.TEST_PUBLIC_ORIGIN,password=randomBytes(24).toString('hex');
let outbound=0;
const mf=new Miniflare({name:'test-page-browser-fixture',modules:true,script,compatibilityDate:workerConfig.compatibility_date,compatibilityFlags:workerConfig.compatibility_flags,cf:false,host:'127.0.0.1',port:0,
  bindings:{...workerConfig.vars,TEST_ADMIN_EMAIL:'tester@example.invalid',TEST_ADMIN_PASSWORD:password,TEST_SESSION_SECRET:randomBytes(48).toString('hex')},
  d1Databases:{DB:'local-test-page-db'},r2Buckets:{BUILDS:'local-test-page-builds'},
  outboundService:()=>{outbound++;return new Response('No external requests in this fixture',{status:503});}});
try{
  const login=await mf.dispatchFetch(origin+'/api/auth/login',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:'tester@example.invalid',password}).toString()});
  assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];
  const setup=await mf.dispatchFetch(origin+'/test-api/setup',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify({confirm:'prepare-empty-test-database'})});assert.equal(setup.status,200);
  const rawBucket=await mf.getR2Bucket('BUILDS');
  // Preserve conditional writes while adapting Node's Headers to the proxy's
  // supported Headers class. This adapter exists only in the local fixture.
  const bucket={get:key=>rawBucket.get(key),put:(key,bytes,options)=>rawBucket.put(key,bytes,{...options,onlyIf:new MiniflareHeaders(options.onlyIf)})};
  for(const [name,version,withPrebid] of [['page','3.10.0-tessera.preview.1'],['readiness','3.14.0'],['readiness-prebid','3.14.0',true],['publisher-paths','3.10.0-tessera.preview.1'],['cmp-339','3.39.0']]) {
    const descriptor=runtimeCatalog.find(runtime=>runtime.version===version);assert(descriptor);
    const current=structuredClone(snapshot),buildTimestamp='20261001_170000';
    if(name==='publisher-paths') {
      current.units.find(unit=>unit.code==='Sticky').code='Adhesion';
      current.units.find(unit=>unit.code==='P1').code='Citulje_P1';
      const config=JSON.parse(current.config.config_json);config.runtimeControls.sticky.bottomAdUnitId='Adhesion';current.config.config_json=JSON.stringify(config);
    }
    let prebid=null;
    if(withPrebid) {
      const config=JSON.parse(current.config.config_json);config.enablePrebid=true;current.config.config_json=JSON.stringify(config);
      current.bidders=positionFixture(true).bidders;
      const requirements=prebidRequirements(previewInput(current,descriptor,buildTimestamp),config);
      // Synthetic prerequisite bytes, never an external library or live bidder.
      const bytes=new TextEncoder().encode(`/* prebid.js v11.34.0\nModules: ${requirements.modules.join(',')} */\nwindow.__fixturePrebidLoaded=true;window.pbjs=window.pbjs||{que:[]};`);
      prebid={bytes:bytes.buffer,report:{status:'checked',siteId:current.site.id,requiredModules:requirements.modules,declaredModules:requirements.modules,
        build:{id:'test-page-prerequisite-fixture',version:'11.34.0',sha256:await sha256(bytes),byteSize:bytes.byteLength}}};
    }
    const candidate=await buildArtifactCandidate({snapshot:current,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp,prebid});
    if(name==='publisher-paths') {
      // Historical TEST engines do not generate publisher bindings. Archive only
      // this metadata in an isolated fixture; keep their generated ad bytes intact.
      const encoder=new TextEncoder(),decoder=new TextDecoder(),files=candidate.files;
      const archived=JSON.parse(decoder.decode(files['config.json']));
      archived.publisherBindings={
        Adhesion:{domId:'Adhesion',gamPath:'/34670701/novosti.rs/Sticky'},
        Citulje_P1:{domId:'Citulje_P1',gamPath:'/34670701/citulje.novosti.rs/P1'},
      };
      files['config.json']=encoder.encode(JSON.stringify(archived));
      const manifest=JSON.parse(decoder.decode(files['manifest.json']));
      manifest.files['config.json']={byteSize:files['config.json'].byteLength,sha256:await sha256(files['config.json'])};
      files['manifest.json']=encoder.encode(JSON.stringify(manifest));
    }
    const saved=await saveDraftRelease({isolation:'explicit-test-store',db:await mf.getD1Database('DB'),bucket},
      {siteId:'test-site',candidate,actor:'tester@example.invalid',note:'Compiled Worker browser test'});
    const response=await mf.dispatchFetch(origin+'/test-api/site-test-page/'+saved.draft.id+'?googfc',{headers:{cookie}});
    assert.equal(response.status,200);const html=await response.text();
    assert(html.includes('<script>'+testPageScript+'</script>'),'Compiled Worker must return the complete browser bundle unchanged.');
    assert.equal(outbound,0);
    await writeFile(new URL(name+'.html',out),html);
    await writeFile(new URL('headers.json',out),JSON.stringify(Object.fromEntries(response.headers)));
  }
  console.log('Prepared authenticated page from the actual Wrangler Worker with local D1/R2; no hosted data or ad requests.');
}finally{await mf.dispose();}
