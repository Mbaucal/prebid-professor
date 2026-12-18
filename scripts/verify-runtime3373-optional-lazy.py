"""Native regression for opted-in Novosti profiles without saved lazy rules.

Compiles two isolated profiles from the selected repository. Generated programs
are unedited; GPT/CMP are synthetic and all external requests are blocked.
Separate native geometry probes use the exact serialized policy function.
"""
import argparse,gzip,hashlib,json,os,runpy,subprocess,traceback
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
PREPARE=r'''
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
const [root,snapshotPath,out]=process.argv.slice(2),load=p=>import(pathToFileURL(join(root,p)).href);
const [{descriptor},{buildArtifactCandidate},{pinRuntime},{runtime3373Source},{createNovostiReadiness},{previewInput},{compileRuntime3373}]=await Promise.all([
 load('.generated/runtime-3373-manifest.mjs'),load('worker/runtime-3373/artifact-candidate.mjs'),load('worker/runtime/version-pin.mjs'),load('scripts/prepare-runtime3373.mjs'),load('worker/runtime-3373/browser-layout.mjs'),load('worker/runtime-3373/snapshot.mjs'),load('worker/runtime-3373/compiler.mjs')]);
const source=await runtime3373Source(root);assert.equal(source.codeSha256,descriptor.codeSha256,'Prepare the selected runtime source before this regression.');
const base=JSON.parse(await readFile(snapshotPath,'utf8')),profiles=[];
// Deliberately mismatch the public view and the compiler's private validated
// alias. A genuinely missing or unexpected configured rewrite must fail closed.
const configured=previewInput(base,descriptor,'20261218_100000');assert(Object.keys(configured.lazyRules).length>0);configured.lazyRules={};
assert.throws(()=>compileRuntime3373(configured),/lazyDispatch boundary changed \(1\)/);
const emptySnapshot=structuredClone(base);emptySnapshot.rules=emptySnapshot.rules.map(r=>{const v=JSON.parse(r.rule_json);delete v.lazy;return{...r,rule_json:JSON.stringify(v)}});
const unexpected=previewInput(emptySnapshot,descriptor,'20261218_100000');assert.deepEqual(unexpected.lazyRules,{});unexpected.lazyRules={__ATF__:{enabled:false}};
assert.throws(()=>compileRuntime3373(unexpected),/lazyDispatch boundary changed \(0\)/);
for(const [name,codes] of [['atf-only',['Billboard']],['mixed-legacy-btf',['Billboard','P2']]]){
 const s=structuredClone(base);s.units=s.units.filter(u=>codes.includes(u.code));
 s.rules=s.rules.filter(r=>r.rule_key.startsWith('__')||codes.includes(r.rule_key)).map(r=>{const v=JSON.parse(r.rule_json);delete v.lazy;return{...r,rule_json:JSON.stringify(v)}});
 const config=JSON.parse(s.config.config_json);config.runtimeControls.sticky.bottomAdUnitId='';config.runtimeControls.publisherCompatibility.units={};s.config.config_json=JSON.stringify(config);
 const result=await buildArtifactCandidate({snapshot:s,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261218_100000'});
 const publicConfig=JSON.parse(new TextDecoder().decode(result.files['config.json']));assert.deepEqual(publicConfig.lazyRules,{});assert.equal(publicConfig.novostiReadiness.enabled,true);
 const directory=resolve(out,name);await mkdir(directory,{recursive:true});
 for(const file of ['ads.js','ads.min.js','config.json','manifest.json'])await writeFile(join(directory,file),result.files[file]);
 profiles.push({name,directory,codes});
}
console.log(JSON.stringify({runtime:descriptor,sourceSha256:source.codeSha256,boundaryMutationChecks:2,profiles,policySource:createNovostiReadiness.toString()}));
'''
MEASURE=r'''()=>({budget:policy.inspect('Citulje_P1'),outer:(()=>{let r=document.getElementById('Citulje_P1').getBoundingClientRect();return{x:r.x,width:r.width}})(),carrier:(()=>{let e=document.querySelector('.obituary-item.banner .banner-wrapper'),r=e?.getBoundingClientRect();return r?{x:r.x,width:r.width}:null})()})'''
HOOKS=r'''window.policy=createNovostiReadiness(window,{enabled:true,bindings:[{code:'Citulje_P1',domId:'Citulje_P1'}]},{outer:()=>document.getElementById('Citulje_P1'),config:()=>({sizes:[[300,250]]}),currentSizes:()=>[[300,250]]});'''

def sha(data):return hashlib.sha256(data).hexdigest()
def check(value,label):assert value,label
def native(browser,width,html):
 ctx=browser.new_context(viewport={'width':width,'height':950},offline=True,service_workers='block');attempts=[];ctx.route('**/*',lambda r:(attempts.append(r.request.url),r.abort()));page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.clock.install();return ctx,page,attempts,errors
def flow(browser,profile,program,qa):
 data=(Path(profile['directory'])/program).read_bytes();row={'profile':profile['name'],'program':program,'sha256':sha(data),'passed':False}
 markup=lambda code:'<div class="fit"style="width:340px"><div class="bnr"><div class="text-center"><div class="wrapperAd"id="'+code+'"></div></div></div></div>'
 html='<!doctype html><style>body{margin:0}.fit{margin:auto;overflow:hidden}.bnr{display:flex;justify-content:center}.text-center{text-align:center}</style><div class="fit"id="first"style="width:150px"><div class="bnr"><div class="text-center"><div class="wrapperAd"id="Billboard"></div></div></div></div>'
 ctx,page,attempts,errors=native(browser,390,html)
 advance=lambda ms=400:qa['advance'](page,ms)
 counts=lambda:page.evaluate("()=>Object.fromEntries(['Billboard','P2'].map(code=>[code,__fixture.wire.filter(r=>r.path.endsWith('/'+code)).length]))")
 try:
  page.add_script_tag(content=qa['mapped_stub']());page.add_script_tag(content=data.decode());advance(800);check(not page.evaluate('__fixture.wire.length'),'Pending CMP requested');page.evaluate('d=>__emitCmp(d)',qa['DECIDED']);advance(800);check(not page.evaluate('__fixture.wire.length'),'No-fit container sent initial request')
  page.evaluate("document.getElementById('first').style.width='340px'");advance(1200);check(counts()['Billboard']==1,'ATF initial fit did not recover once')
  page.evaluate("document.getElementById('first').style.width='350px';dispatchEvent(new Event('resize'))");advance(800);check(counts()['Billboard']==1,'Resize triggered extra ATF request')
  if profile['name']=='mixed-legacy-btf':
   page.evaluate('html=>document.body.insertAdjacentHTML("beforeend",html)',markup('P2'));advance(1500);check(counts()['P2']==1,'Late legacy BTF did not discover/request once');page.evaluate("dispatchEvent(new Event('resize'))");advance(700);check(counts()['P2']==1,'Legacy BTF resize duplicated initial request')
  else:
   page.evaluate("document.getElementById('first').remove()");advance(500);page.evaluate('html=>document.body.insertAdjacentHTML("beforeend",html)',markup('Billboard'));advance(1200);check(counts()['Billboard']==2,'Removed/reinserted ATF did not request once for its new instance')
  check(not errors and not attempts,'Native JS/network error');check(page.evaluate('!__fixture.errors.length&&!__fixture.forbidden.length'),'Runtime error/Prebid call');row.update(passed=True,requests=counts(),errors=errors,outbound=attempts)
 except Exception as e:row.update(error=str(e),traceback=traceback.format_exc(),errors=errors,outbound=attempts,requests=counts())
 finally:ctx.close()
 print(json.dumps({k:row.get(k)for k in ['profile','program','passed','error','requests']}),flush=True);return row
def geometry(browser,repo,policy_source):
 out=[];f=repo/'tests/support/novosti-original-templates3372';manifest=json.loads((f/'manifest.json').read_text())
 for width,actual in [(390,False),(320,True),(390,True)]:
  name='actual-Owl-carrier'if actual else'generic-centered-fallback'
  if actual:html=gzip.decompress((f/manifest['templates'][0]['htmlGzip']).read_bytes()).decode()
  else:html='<style>body{margin:0}.obituary-slider{display:flex;justify-content:center}.wrapperAd{min-width:1px;min-height:250px}</style><div class="obituary-slider"><div class="text-center"><div id="Citulje_P1"class="wrapperAd"></div></div></div>'
  ctx,page,attempts,errors=native(browser,width,html)
  try:
   if actual:
    page.add_style_tag(content=gzip.decompress((f/manifest['cssGzip']).read_bytes()).decode()+'\n.obituary-slider #Citulje_P1.wrapperAd{min-width:1px;min-height:250px}')
    for key in ['jqueryGzip','owlGzip']:page.add_script_tag(content=gzip.decompress((f/manifest[key]).read_bytes()).decode())
    page.add_script_tag(content=(f/manifest['layoutScript']).read_text());page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.pruneInitialCopies();__NOVOSTI_ORIGINAL_LAYOUT.positionPage();__NOVOSTI_ORIGINAL_LAYOUT.initializeCarousel()');page.clock.run_for(500);page.evaluate('''()=>{let e=document.getElementById('Citulje_P1'),item=e.closest('.owl-item');jQuery('.obituary-slider').trigger('to.owl.carousel',[[...item.parentElement.children].indexOf(item),0,true])}''');page.clock.run_for(600);page.wait_for_timeout(30)
   page.add_script_tag(content=policy_source+'\n'+HOOKS);r=page.evaluate(MEASURE)
   expected=298 if actual and width==320 else 300 if actual else 390
   check(r['budget']['budget']==expected,name+' wrong budget '+str(r));check(len(r['budget']['admitted'])==(0 if expected<300 else 1),name+' wrong admitted formats');check(not errors and not attempts,name+' native error/network');out.append({'case':name,'viewport':width,'passed':True,**r})
  finally:ctx.close()
 return out
def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--repo',type=Path,default=ROOT);ap.add_argument('--snapshot',type=Path);ap.add_argument('--json',type=Path,required=True);args=ap.parse_args();repo=args.repo.resolve();snapshot=args.snapshot or repo/'tests/support/novosti-branding3373/tessera-snapshot.json';out=args.json.parent/'optional-lazy-programs'
 prep=subprocess.run(['node','--input-type=module','-',str(repo),str(snapshot),str(out)],input=PREPARE,text=True,capture_output=True,cwd=repo)
 if prep.returncode:raise RuntimeError(prep.stderr)
 prepared=json.loads(prep.stdout);qa=runpy.run_path(str(repo/'scripts/verify-runtime3372-zero-width.py'));report={'scope':__doc__,'runtime':prepared['runtime'],'sourceSha256':prepared['sourceSha256'],'boundaryMutationChecks':prepared['boundaryMutationChecks'],'flows':[],'geometry':[],'passed':False}
 try:
  with sync_playwright()as pw:
   browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox']);report['chromium']=browser.version
   for profile in prepared['profiles']:
    for program in ['ads.js','ads.min.js']:report['flows'].append(flow(browser,profile,program,qa))
   report['geometry']=geometry(browser,repo,prepared['policySource']);browser.close()
  report['passed']=len(report['flows'])==4 and all(r['passed']for r in report['flows'])and len(report['geometry'])==3
 finally:args.json.parent.mkdir(parents=True,exist_ok=True);args.json.write_text(json.dumps(report,indent=2)+'\n')
 return 0 if report['passed'] else 1
if __name__=='__main__':raise SystemExit(main())
