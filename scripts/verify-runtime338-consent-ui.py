"""Compiled React CMP controls; synthetic API only, no external traffic or publisher saves."""
import copy,json,mimetypes,os,subprocess,time
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect

root=Path(__file__).resolve().parent.parent
out=root/'.generated/runtime338-ui';out.mkdir(parents=True,exist_ok=True)
(out/'main.tsx').write_text('''import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import Panel from '../../src/components/SupplyChainConsentPanel';
import '../../src/dashboard-styles';
function Fixture(){const [site,setSite]=useState('site-a');return <><nav aria-label="Fixture sites"><button onClick={()=>setSite('site-a')}>Site A</button><button onClick={()=>setSite('site-b')}>Site B</button></nav><Panel publisherId={site}/></>}
createRoot(document.getElementById('root')!).render(<Fixture/>);
''')
subprocess.run(['node','--input-type=module','-e',"import {build} from './tools/node_modules/esbuild/lib/main.js';await build({entryPoints:['.generated/runtime338-ui/main.tsx'],outfile:'.generated/runtime338-ui/app.js',bundle:true,minify:true,jsx:'automatic',format:'esm',loader:{'.svg':'dataurl','.woff2':'dataurl','.woff':'dataurl','.png':'dataurl'}});"],cwd=root,check=True)
html='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>'
results=[]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox'])
 try:
  for width in [1440,390]:
   page=browser.new_page(viewport={'width':width,'height':1000});errors=[];external=[];writes=[];pending=[]
   page.on('pageerror',lambda e:errors.append(str(e)))
   saved={'site-a':None,'site-b':None};versions={'site-a':1,'site-b':1};mode={'holdGet':True,'holdPut':False,'fail':False,'invalid':False}
   def payload(site):return {'ok':True,'revision':str(versions[site])*64,'integrations':{'schain':{'configured':True,'enabled':False,'version':'1.0','complete':1,'nodes':[]},'consent':{'mode':'cmp'},'consentLifecycle':copy.deepcopy(saved[site])},'inheritedFromTemplate':False,'consentGuard':{},'consentLifecycleValidationIssue':'Saved CMP recovery mode needs review.' if mode['invalid'] else None}
   def route(r):
    u=urlparse(r.request.url)
    if u.netloc!='cmp-ui.test':external.append(r.request.url);r.abort();return
    if u.path.endswith('/runtime-integrations'):
     site=u.path.split('/')[3]
     if r.request.method=='GET':
      if mode['holdGet']:pending.append((r,site));return
      r.fulfill(json=payload(site));return
     if r.request.method=='PUT':
      writes.append(r.request.post_data_json)
      if mode['holdPut']:pending.append((r,site));return
      if mode['fail']:r.fulfill(status=409,json={'error':'Site settings changed. Reload before saving.'});return
      assert r.request.post_data_json['expectedRevision']==str(versions[site])*64
      saved[site]=copy.deepcopy(r.request.post_data_json['consentLifecycle']);versions[site]+=1;r.fulfill(json=payload(site));return
     raise AssertionError('Unexpected method')
    if u.path=='/':r.fulfill(content_type='text/html',body=html);return
    file=out/u.path.lstrip('/');assert file.parent==out and file.name in ['app.js','app.css'];r.fulfill(body=file.read_bytes(),content_type=mimetypes.guess_type(str(file))[0])
   page.route('**/*',route)
   def record(name):
    assert not errors,errors;assert not external,external
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),name
    results.append({'case':name,'width':width,'passed':True})
   page.goto('https://cmp-ui.test/');expect(page.get_by_role('status')).to_have_text('Loading supply-chain and consent settings…')
   deadline=time.monotonic()+5
   while not pending and time.monotonic()<deadline:page.wait_for_timeout(10)
   assert pending;mode['holdGet']=False
   for r,site in pending:r.fulfill(status=503,json={'error':'Synthetic load unavailable.'})
   pending.clear();expect(page.get_by_role('alert')).to_contain_text('Synthetic load unavailable');page.get_by_role('button',name='Retry',exact=True).click()
   choice=page.get_by_role('combobox',name='When the CMP is unavailable',exact=True);expect(choice).to_have_value('default');record('loading-error-retry-default-keeps-old-script')
   choice.select_option('observe');mode['fail']=True;page.get_by_role('button',name='Save supply & consent',exact=True).click();expect(page.get_by_role('alert')).to_contain_text('Site settings changed');expect(choice).to_have_value('observe');record('save-conflict-retains-choice')
   mode['fail']=False;page.get_by_role('button',name='Save supply & consent',exact=True).click();expect(page.get_by_role('status')).to_contain_text('settings saved');assert saved['site-a']=={'mode':'observe','stallAfterMs':30000}
   page.get_by_role('button',name='Refresh',exact=True).click();expect(choice).to_have_value('observe');record('save-reopen-choice-and-revision')
   card=page.locator('article[aria-labelledby="cmp-recovery-title"]');card.scroll_into_view_if_needed();card.screenshot(path=str(out/f'cmp-controls-{width}.png'));page.screenshot(path=str(out/f'cmp-page-{width}.png'),full_page=True)
   mode['holdPut']=True;choice.select_option('recover');page.get_by_role('button',name='Save supply & consent',exact=True).click();expect(choice).to_be_disabled();expect(page.get_by_role('button',name='Saving…',exact=True)).to_be_disabled();record('pending-save-controls-disabled')
   page.get_by_role('button',name='Site B',exact=True).click();expect(choice).to_have_value('default');mode['holdPut']=False
   for r,site in pending:r.fulfill(status=503,json={'error':'Late Site A failure'})
   pending.clear();expect(page.locator('body')).not_to_contain_text('Late Site A failure');expect(page.get_by_role('button',name='Save supply & consent',exact=True)).to_be_enabled();record('late-save-does-not-change-another-site')
   mode['invalid']=True;page.get_by_role('button',name='Refresh',exact=True).click();expect(choice).to_have_value('invalid');expect(page.get_by_role('button',name='Save supply & consent',exact=True)).to_be_disabled();choice.select_option('default');mode['invalid']=False;page.get_by_role('button',name='Save supply & consent',exact=True).click();expect(page.get_by_role('status')).to_contain_text('settings saved');assert writes[-1]['consentLifecycle'] is None;record('invalid-saved-choice-requires-explicit-reset')
   page.close()
 finally:browser.close()
(out/'results.json').write_text(json.dumps(results,indent=2)+'\n')
print(json.dumps({'passed':len(results),'widths':[1440,390],'externalRequests':0,'evidence':str(out)}))
