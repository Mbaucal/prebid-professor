import {mkdir,writeFile} from 'node:fs/promises';
import {prepareTestPageClient} from './prepare-test-page-client.mjs';
import {testPage341Files,hash} from '../tests/support/site-test-page341-fixture.mjs';
import {canonicalSources} from '../.generated/browser-canonical-source.mjs';
await prepareTestPageClient(process.cwd());
const {verifiedPackageTestModel,renderPackageTestPage,testPageHeaders}=await import('../worker/site-runtime/test-page.mjs');
const out=new URL('../.generated/test-page341-evidence/',import.meta.url);await mkdir(out,{recursive:true});
const factory=canonicalSources['worker/runtime-341/browser-sdk-lease.mjs'].createSdkLease341;
for(const kind of ['native','off','inactive']){
  const native=kind==='native',inactive=kind==='inactive';
  // Controlled wrapper gate; actual raw canonical factory + original native SDK.
  // This proves test-page ownership/transport, not full wrapper/ad serving QA.
  const ads=inactive?'window.__inactiveSavedScriptLoaded=true;':`(function(){
    var outer=document.getElementById('authored-D'),host=outer;
    ${native?"host=document.createElement('div');host.id='native-N';outer.appendChild(host);":''}
    window.__fixtureSlotId=host.id;
    var ready=false;window.__AD_READINESS={snapshot:function(){return {consent:{ready:ready,phase:ready?'decision-ready':'cmp-missing',epoch:ready?1:0}};}};
    ${native?factory+`\nvar context=window.__AD_AB_SDK_341,lease=createSdkLease341(window,context.descriptor,{owner:context.owner,rootLease:context.rootLease,baseUrl:context.baseUrl,nonce:context.nonce});
    window.__fixtureWrapperJoin=lease.snapshot();window.__fixtureCmpDecision=function(){ready=true;return lease.ensure().then(function(result){window.__fixtureOwnedNative=result.status==='ready'&&lease.owns(result.pb);return result.status;});};`:''}
  })();`;
  const fixture=await testPage341Files({prebid:native,projection:kind==='off'?'gam-only':native?'native':'extended-gam',inactive,ads});
  const model=await verifiedPackageTestModel(fixture.files,'site341','saved341',{sourceKind:'release'});
  await writeFile(new URL(kind+'.html',out),renderPackageTestPage(model));
  await writeFile(new URL(kind+'.json',out),JSON.stringify({model,sdkSha256:fixture.files['prebid.js']?hash(fixture.files['prebid.js']):null,adsSha256:hash(fixture.files['ads.min.js'])}));
}
await writeFile(new URL('headers.json',out),JSON.stringify(testPageHeaders));console.log('Prepared exact diagnostic client + canonical factory and original SDK; synthetic wrapper CMP gate, no live requests.');
