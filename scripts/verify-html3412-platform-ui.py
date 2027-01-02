"""Controlled intent/UI qualification; no public catalog or native SDK acceptance."""
import argparse,base64,json,os,subprocess
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parent.parent
parser=argparse.ArgumentParser();parser.add_argument('--browser',choices=['chromium','firefox','webkit'],default='chromium');parser.add_argument('--runtime',choices=['3.41.2','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4'],default='3.41.2');args=parser.parse_args()
OUT=ROOT/('.generated/html'+args.runtime.replace('.','')+'-platform-ui')/args.browser;OUT.mkdir(parents=True,exist_ok=True)
checks,errors,external=[],[],[]
def check(name,ok=True):
 assert ok,name
 checks.append(name)
with sync_playwright() as p:
 launch={'headless':True}
 if args.browser=='chromium':
  launch['args']=['--no-sandbox','--disable-dev-shm-usage']
  if os.environ.get('CHROMIUM_PATH'):launch['executable_path']=os.environ['CHROMIUM_PATH']
 browser=getattr(p,args.browser).launch(**launch)
 for width in [1440,390]:
  proc=subprocess.Popen(['node','--experimental-strip-types','--experimental-loader','./tests/support/ts-extension-loader.mjs','scripts/html3412-platform-ui-fixture.mjs'],cwd=ROOT,env={**os.environ,'TESSERA_SETUP_UI_VERSION':args.runtime},stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
  fixture=json.loads(proc.stdout.readline());assert fixture['ready']
  origin,base=fixture['origin'],fixture['base'];held=[];flags={'holdGet':True,'holdSave':False,'failSave':False,'failActivate':False}
  def send(path,method='GET',body=None):
   proc.stdin.write(json.dumps({'path':path,'method':method,'body':body})+'\n');proc.stdin.flush();value=json.loads(proc.stdout.readline());assert 'error' not in value,value;return value
  def fulfill(route,value):route.fulfill(status=value['status'],headers=value['headers'],body=base64.b64decode(value['body']))
  def state():return json.loads(base64.b64decode(send('/__fixture/state')['body']))
  def route_request(route):
   req,url=route.request,urlsplit(route.request.url)
   if url.netloc!=urlsplit(origin).netloc:
    # The builder's optional public version list has a supported manual fallback.
    external.append(req.url);route.abort();return
   if url.path==base+'/builtin-site-settings':
    if req.method=='GET' and flags['holdGet']:flags['holdGet']=False;held.append(route);return
    if req.method=='POST' and flags['failSave']:flags['failSave']=False;route.fulfill(status=503,content_type='application/json',body=json.dumps({'error':'Synthetic save unavailable. Reload and retry.'}));return
    if req.method=='POST' and flags['holdSave']:flags['holdSave']=False;held.append(route);return
   if url.path.endswith('/current-B/activate') and flags['failActivate']:flags['failActivate']=False;route.fulfill(status=503,content_type='application/json',body=json.dumps({'error':'Synthetic build unavailable. Retry.'}));return
   fulfill(route,send(url.path,req.method,req.post_data))
  context=browser.new_context(viewport={'width':width,'height':1000},service_workers='block');context.route_web_socket('**/*',lambda ws:ws.close());page=context.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.route('**/*',route_request)
  def capture(name):
   check(f'{width} {name} no horizontal overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
   page.screenshot(path=str(OUT/f'{name}-{width}.png'),full_page=True)
  try:
   page.goto(origin+'/',wait_until='domcontentloaded');expect(page.get_by_text('Loading script setup…',exact=True)).to_be_visible();capture('loading');assert len(held)==1
   fulfill(held.pop(),send(base+'/builtin-site-settings'))
   panel=page.get_by_role('region',name='Script setup',exact=True);on=panel.get_by_role('radio',name='GAM + Prebid',exact=False);off=panel.get_by_role('radio',name='GAM / AdX only',exact=False);save=panel.get_by_role('button',name='Save script setup',exact=True)
   expect(off).to_be_checked();expect(panel.get_by_role('combobox',name='Script version',exact=True).locator('option:checked')).to_contain_text('3.41.4' if args.runtime in ('3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4') else args.runtime);expect(panel.get_by_role('combobox',name='Script version',exact=True).locator('option:checked')).to_contain_text({'3.41.4-preview.2':'HTML · Preview2','3.41.4-preview.3':'HTML · Preview3','3.41.4-preview.4':'HTML · Preview4'}.get(args.runtime,'HTML · Preview'));expect(panel.get_by_role('button',name='Use stable version 3.21.2',exact=True)).to_be_visible();capture('off')
   version=panel.get_by_role('combobox',name='Script version',exact=True);selected=version.input_value()
   for historical in (['3.41.0','3.41.1','3.41.2','3.41.3','3.41.4'] if args.runtime in ('3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4') else ['3.41.0','3.41.1','3.41.2','3.41.3'] if args.runtime=='3.41.4' else ['3.41.0','3.41.1']):
    historical_value=version.locator('option').evaluate_all('(items,version)=>items.find(item=>item.value.startsWith(version+":")).value',historical);version.select_option(historical_value);expect(version.locator('option:checked')).to_contain_text('HTML · Preview · Limited');expect(panel.get_by_role('note').filter(has_text='3.41.4 Preview2 has')).to_be_visible();expect(panel.get_by_role('note').filter(has_text='Preview2 (Preview)')).to_have_count(0);capture('limited-'+historical)
   version.select_option(selected)
   before=state();check(f'{width} original requested A',before['config']['builtinRuntimeSelection']['requestedPrebidBuildId']=='saved-A')
   on.check();expect(save).to_be_enabled();flags['failSave']=True;save.click();expect(panel.get_by_role('alert').filter(has_text='Synthetic save unavailable')).to_be_visible();expect(on).to_be_checked();capture('save-error')
   panel.get_by_role('button',name='Reload script setup',exact=True).click();expect(panel.get_by_role('status')).to_contain_text('requested script version and mode are kept');expect(on).to_be_checked();expect(save).to_be_enabled()
   flags['holdSave']=True;save.click();expect(panel.get_by_role('button',name='Saving…',exact=True)).to_be_disabled();assert len(held)==1;check(f'{width} held save no write',state()['config']==before['config']);capture('saving')
   request=held.pop();fulfill(request,send(base+'/builtin-site-settings','POST',request.request.post_data));expect(panel.get_by_role('status')).to_contain_text('Complete your Prebid setup');expect(on).to_be_checked()
   after=state();check(f'{width} pending ON retains A/currentB',after['config']['enablePrebid'] is True and after['config']['builtinRuntimeSelection']['requestedPrebidBuildId']=='saved-A' and after['config']['builtinRuntimeSelection']['prebid'] is None and after['builds']==before['builds']);check(f'{width} pending ON no R2 reads',after['gets']==[]);check(f'{width} no implicit userSync/preferences',after['config']['userSync'] is False and after['config']['keep']==before['config']['keep']);expect(panel.get_by_role('button',name='Continue to Generate',exact=True)).to_have_count(0);capture('pending-on')
   off.check();save.click();expect(panel.get_by_role('status')).to_contain_text('You can now generate');check(f'{width} OFF retains A',state()['config']['builtinRuntimeSelection']['requestedPrebidBuildId']=='saved-A')
   page.get_by_role('button',name='Builds view',exact=True).click();use=page.get_by_role('button',name='Use for this script',exact=True);expect(use).to_be_visible();expect(page.get_by_text('Script setup keeps its saved build choice.',exact=False)).to_be_visible();expect(page.get_by_text('Current is the build that the next release generator will use.',exact=True)).to_have_count(0);flags['failActivate']=True;use.click();expect(page.get_by_text('Synthetic build unavailable. Retry.',exact=True)).to_be_visible();check(f'{width} activation error retains A',state()['config']['builtinRuntimeSelection']['requestedPrebidBuildId']=='saved-A');capture('build-error')
   use.click();expect(use).to_have_count(0);current=state();check(f'{width} explicit currentB binds whileOFF',current['config']['enablePrebid'] is False and current['config']['builtinRuntimeSelection']['requestedPrebidBuildId']=='current-B' and current['config']['builtinRuntimeSelection']['prebid'] is None and current['gets']==[]);capture('build-selected')
   page.get_by_role('button',name='Setup view',exact=True).click();expect(page.get_by_role('radio',name='GAM / AdX only',exact=False)).to_be_checked();check(f'{width} saved version survives reopen',page.get_by_role('combobox',name='Script version',exact=True).input_value().startswith(args.runtime+':'));capture('reopened')
   on=panel.get_by_role('radio',name='GAM + Prebid',exact=False);on.check();panel.get_by_role('button',name='Save script setup',exact=True).click();expect(panel.get_by_role('status')).to_contain_text('You can now generate');expect(panel.get_by_role('status')).not_to_contain_text('Complete your Prebid setup');expect(panel.get_by_text('Selected Prebid file: 11.34.0 (current-B).',exact=False)).to_be_visible();expect(panel.get_by_role('button',name='Continue to Generate',exact=True)).to_be_visible();capture('complete-on')
  finally:context.close();proc.stdin.close();proc.wait(timeout=10)
 browser.close()
assert not errors,errors
check('no unexpected outbound routes',all(url=='https://js-download.prebid.org/versions' for url in external))
(OUT/'result.json').write_text(json.dumps({'browser':args.browser,'runtimeVersion':args.runtime,'scope':'Local selected catalog and real minified UI/service/HTTP/SQLite; synthetic SDK setup only, no native/public release proof','checks':checks,'errors':errors,'blockedOptionalVersionRequests':external},indent=2))
print(json.dumps({'passed':len(checks),'result':str(OUT/'result.json')}))
