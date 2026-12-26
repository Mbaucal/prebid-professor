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
import {publicMainRuntimeMessage} from '../../worker/site-runtime/public-runtime-policy.mjs';
import {activatePrebidBuild} from '../../worker/prebid-builds.ts';
import {withAuthenticatedActor} from '../../worker/http.ts';

// Frozen artifact checks (worker/runtime/prebid-artifact-check*.mjs) call every bidder adapter they
// do not know a "Configured User ID". MAIN's public message layer names it as a bidder adapter instead.
const site='audit-site',actor='adapter-message@fixture.invalid',origin='https://adapter-message.invalid';
const pin=version=>pinRuntime(runtimeCatalog.find(row=>row.version===version),{allowPreview:true});
const snapshot=f=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),site,{includePrebid:true});
async function fixture(){
 const f=adminAuditStore({config:{enablePrebid:false,userSync:false}});
 const c=f.readConfig();c.builtinRuntimeSelection={schemaVersion:1,runtime:pin('3.40.1'),prebid:null};
 c.runtimeControls.floors={enabled:false,currency:'EUR',hardFloor:0.04};f.writeConfig(c);
 const key='publishers/'+site+'/prebid-builds/audit-prebid/prebid.js';
 f.sqlite.prepare('UPDATE prebid_builds SET file_key=?').run(key);
 f.objects.set(key,f.objects.get('audit/prebid.js'));f.metadata.set(key,f.metadata.get('audit/prebid.js'));
 f.env.BUILDS.head=async name=>f.objects.has(name)?{size:f.objects.get(name).length,customMetadata:f.metadata.get(name)}:null;
 return f;
}
const call=(f,method,body)=>packageResponse(new Request(origin+'/api/publishers/'+site+'/packages',{method,...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})}),f.env,site,actor);

test('public message names an unknown bidder adapter as a bidder, not a User ID',()=>{
 const raw='Missing modules: appnexusBidAdapter (Configured User ID), fooIdSystem (Configured User ID), pubmaticBidAdapter (Bidder: pubmatic). Download a new build using prebid-config.json.';
 assert.equal(publicMainRuntimeMessage({message:raw}),'Missing modules: appnexusBidAdapter (Bidder: appnexus), fooIdSystem (Configured User ID), pubmaticBidAdapter (Bidder: pubmatic). Download a new build using prebid-config.json.');
 assert.match(publicMainRuntimeMessage({message:'Choose and activate a Prebid build for this site before generating.'}),/missing bidder adapters cannot be activated.*download a new build/);
 assert.equal(publicMainRuntimeMessage({message:'Unrelated text.'}),'Unrelated text.');
 assert.equal(publicMainRuntimeMessage(undefined),undefined);
});

test('3.41.2 Prebid ON: a bidder added after the build was activated is named in Package state and Generate',async()=>{
 const f=await fixture();try{
  await changeSiteRuntime(f.env,site,actor,{action:'setup',revision:await digest(await snapshot(f)),runtime:pin('3.41.2'),allowPreview:true,enablePrebid:true});
  const activated=await activatePrebidBuild(withAuthenticatedActor(new Request(origin+'/api/publishers/'+site+'/prebid-builds/audit-prebid/activate',{method:'POST'}),actor),f.env,site,'audit-prebid');
  assert.equal(activated.status,200,await activated.clone().text());
  assert.equal((await (await call(f,'GET')).json()).error,null,'the activated build covers the saved bidders');
  f.sqlite.prepare("INSERT INTO bidders(id,publisher_id,bidder,params_json) VALUES('late-appnexus',?,'appnexus',?)").run(site,JSON.stringify({placementId:13144370}));
  const state=await call(f,'GET');assert.equal(state.status,200);
  const {error}=await state.json();
  assert.match(error,/appnexusBidAdapter \(Bidder: appnexus\)/);assert.doesNotMatch(error,/Configured User ID/);
  const revision=await digest(await snapshot(f));
  const generated=await call(f,'POST',{action:'generate',revision,notes:'adapter message'});
  assert.equal(generated.status,422);
  const body=await generated.json();
  assert.match(body.error,/appnexusBidAdapter \(Bidder: appnexus\)/);assert.doesNotMatch(body.error,/Configured User ID/);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM releases').get().n,0);
 }finally{f.close();}
});

test('3.41.2 Prebid ON: a refused activation leaves Package state and Generate naming the next step',async()=>{
 const f=await fixture();try{
  f.sqlite.prepare("INSERT INTO bidders(id,publisher_id,bidder,params_json) VALUES('early-appnexus',?,'appnexus',?)").run(site,JSON.stringify({placementId:13144370}));
  await changeSiteRuntime(f.env,site,actor,{action:'setup',revision:await digest(await snapshot(f)),runtime:pin('3.41.2'),allowPreview:true,enablePrebid:true});
  const refused=await activatePrebidBuild(withAuthenticatedActor(new Request(origin+'/api/publishers/'+site+'/prebid-builds/audit-prebid/activate',{method:'POST'}),actor),f.env,site,'audit-prebid');
  assert.notEqual(refused.status,200,'a build without appnexusBidAdapter is not activated');
  const {error}=await (await call(f,'GET')).json();
  assert.match(error,/^Choose and activate a Prebid build for this site before generating\. A build that lists missing bidder adapters cannot be activated: on the Prebid\.js page, download a new build with the current prebid-config\.json, upload it and activate it\.$/);
  const generated=await call(f,'POST',{action:'generate',revision:await digest(await snapshot(f)),notes:'refused activation'});
  assert.notEqual(generated.status,201);
  assert.match((await generated.json()).error,/download a new build with the current prebid-config\.json/);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM releases').get().n,0);
 }finally{f.close();}
});

test('3.41.2 Prebid ON README names the CORS, CMP autoblocking and currency-file conditions for prebid.js',async()=>{
 const f=await fixture();try{
  await changeSiteRuntime(f.env,site,actor,{action:'setup',revision:await digest(await snapshot(f)),runtime:pin('3.41.2'),allowPreview:true,enablePrebid:true});
  const activated=await activatePrebidBuild(withAuthenticatedActor(new Request(origin+'/api/publishers/'+site+'/prebid-builds/audit-prebid/activate',{method:'POST'}),actor),f.env,site,'audit-prebid');
  assert.equal(activated.status,200,await activated.clone().text());
  const generated=await call(f,'POST',{action:'generate',revision:await digest(await snapshot(f)),notes:'readme'});
  assert.equal(generated.status,201,await generated.clone().text());
  const {release}=await generated.json();
  const readme=new TextDecoder().decode((await readPackage(f.env,site,release.id)).files['README.txt']);
  const manual=readme.slice(readme.indexOf('\nManual installation\n'));
  assert.match(manual,/must send an Access-Control-Allow-Origin header for prebid\.js/);
  // A CMP that releases a held script by re-creating its tag leaves Prebid stopped for the page view.
  assert.match(manual,/exclude the prebid\.js host from autoblocking, or serve ads\.js and prebid\.js from the page's own origin/);
  assert.match(manual,/re-creating its tag stops Prebid for that page view/);
  assert.match(manual,/up to 3 seconds/);
  assert.match(manual,/currency file from cdn\.jsdelivr\.net/);
  assert.match(manual,/slow or blocked/);
  // The frozen README already says to remove a separate Prebid script tag; Manual installation does not add a second paragraph for it.
  assert.doesNotMatch(manual,/Remove every other Prebid script/);
 }finally{f.close();}
});

test('3.41.2 Prebid OFF README carries no prebid.js hosting notes',async()=>{
 const f=await fixture();try{
  await changeSiteRuntime(f.env,site,actor,{action:'setup',revision:await digest(await snapshot(f)),runtime:pin('3.41.2'),allowPreview:true,enablePrebid:false});
  const generated=await call(f,'POST',{action:'generate',revision:await digest(await snapshot(f)),notes:'readme off'});
  assert.equal(generated.status,201,await generated.clone().text());
  const {release}=await generated.json();
  const readme=new TextDecoder().decode((await readPackage(f.env,site,release.id)).files['README.txt']);
  assert.doesNotMatch(readme,/Access-Control-Allow-Origin|autoblocking|cdn\.jsdelivr\.net/);
 }finally{f.close();}
});
