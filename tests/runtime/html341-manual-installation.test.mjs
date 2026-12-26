import '../../worker/runtime-canonical/install-app.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {packageResponse,readPackage} from '../../worker/site-runtime/releases.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {activatePrebidBuild} from '../../worker/prebid-builds.ts';
import {withAuthenticatedActor} from '../../worker/http.ts';

// Saved HTML 3.41 packages: the Manual installation order must hold on pages that load GPT in the head
// (the wrapper starts its positions once the document is parsed), so it names the head, not the old tag position.
const site='audit-site',actor='manual-install@fixture.invalid',origin='https://manual-install.invalid';
const pin=version=>pinRuntime(runtimeCatalog.find(row=>row.version===version),{allowPreview:true});
const snapshot=f=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),site,{includePrebid:true});
const call=(f,method,body)=>packageResponse(new Request(origin+'/api/publishers/'+site+'/packages',{method,...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})}),f.env,site,actor);
async function installation(version,enablePrebid){
 const f=adminAuditStore({config:{enablePrebid:false,userSync:false}});
 try{
  const c=f.readConfig();c.builtinRuntimeSelection={schemaVersion:1,runtime:pin('3.40.1'),prebid:null};
  c.runtimeControls.floors={enabled:false,currency:'EUR',hardFloor:0.04};f.writeConfig(c);
  const key='publishers/'+site+'/prebid-builds/audit-prebid/prebid.js';
  f.sqlite.prepare('UPDATE prebid_builds SET file_key=?').run(key);
  f.objects.set(key,f.objects.get('audit/prebid.js'));f.metadata.set(key,f.metadata.get('audit/prebid.js'));
  f.env.BUILDS.head=async name=>f.objects.has(name)?{size:f.objects.get(name).length,customMetadata:f.metadata.get(name)}:null;
  await changeSiteRuntime(f.env,site,actor,{action:'setup',revision:await digest(await snapshot(f)),runtime:pin(version),allowPreview:true,enablePrebid});
  if(enablePrebid){
   const activated=await activatePrebidBuild(withAuthenticatedActor(new Request(origin+'/api/publishers/'+site+'/prebid-builds/audit-prebid/activate',{method:'POST'}),actor),f.env,site,'audit-prebid');
   assert.equal(activated.status,200,await activated.clone().text());
  }
  const generated=await call(f,'POST',{action:'generate',revision:await digest(await snapshot(f)),notes:'manual installation'});
  assert.equal(generated.status,201,await generated.clone().text());
  const {release}=await generated.json();
  const {files}=await readPackage(f.env,site,release.id),text=name=>new TextDecoder().decode(files[name]);
  const readme=text('README.txt'),start=readme.indexOf('\nManual installation\n');assert.ok(start>0,readme);
  return {manual:readme.slice(start),implementation:text('implementation.html')};
 }finally{f.close();}
}

for(const version of ['3.41.0','3.41.1','3.41.2'])for(const enablePrebid of [false,true])
 test(`${version} Prebid ${enablePrebid?'ON':'OFF'}: Manual installation places ads.js in the head after the CMP stub and GPT after it`,async()=>{
  const {manual}=await installation(version,enablePrebid);
  assert.match(manual,/^\nManual installation\nUpload ads\.min\.js and serve it under the public name ads\.js\. Pages publication does the same\. /);
  assert.match(manual,/Keep the approved CMP stub first and synchronous\. Load ads\.js synchronously in the page head, right after the CMP stub, and load GPT \(gpt\.js\) with async after ads\.js\. /);
  assert.match(manual,/Remove the old wrapper, any other gpt\.js tag and any separate prebid\.js tag\./);
  // These two instructions cannot both hold on pages that load GPT in the head.
  assert.doesNotMatch(manual,/at the script URL your pages already load/);
  assert.doesNotMatch(manual,/after the page's ad containers and before GPT/);
  assert.equal(manual.includes('Host the unchanged prebid.js next to ads.js; the wrapper loads its verified SDK once.'),enablePrebid);
  assert.match(manual,/ads\.js in this archive is the readable review copy of the same script; do not upload it, and load the ad script only once\./);
 });

// implementation.html comes unchanged from the released runtime and loads ads.js and then GPT after its example
// containers. The head placement above must not read as a contradiction of that example page.
for(const version of ['3.41.0','3.41.1','3.41.2'])for(const enablePrebid of [false,true])
 test(`${version} Prebid ${enablePrebid?'ON':'OFF'}: Manual installation agrees with the ads.js placement in implementation.html`,async()=>{
  const {manual,implementation}=await installation(version,enablePrebid);
  const bodyAt=implementation.indexOf('<body>'),body=implementation.slice(bodyAt);
  const ads=body.indexOf('<script src="./ads.js"></script>'),gpt=body.indexOf('/tag/js/gpt.js'),lastContainer=body.lastIndexOf('</div>');
  assert.ok(bodyAt>0&&lastContainer>0&&ads>lastContainer&&gpt>ads,implementation);
  assert.equal(implementation.slice(0,bodyAt).includes('ads.js'),false,implementation);
  assert.match(manual,/implementation\.html is a minimal page that loads ads\.js and then GPT after its example containers; that also works, because the wrapper starts its ad positions once the page has been parsed, as long as no GPT tag comes before ads\.js\./);
  // The README section that predates this note points to implementation.html for the order; both must agree.
  assert.doesNotMatch(manual,/only in the (page )?head|never after the containers/);
 });
