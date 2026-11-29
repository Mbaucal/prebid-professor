"""Actual dashboard + MAIN received-count actions. Every request is intercepted; no ads."""
import base64,json,os,subprocess,time
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect

ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'.generated/ab-page-count-ui';OUT.mkdir(parents=True,exist_ok=True)
for name in ['result.json','failure.json']:(OUT/name).unlink(missing_ok=True)
process=subprocess.Popen(['node','--experimental-strip-types','--experimental-loader','./tests/support/ts-extension-loader.mjs','scripts/ab-page-count-browser-fixture.mjs'],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
fixture=json.loads(process.stdout.readline());assert fixture['ready'];origin=fixture['origin']
checks=[];requests=[];external=[];errors=[];held=[];dialogs=[]
mode={'hold':None,'fail':None,'saveFail':False,'foreign':False,'registerFault':False,'saturated':False,'pendingStop':False,'cleanupBacklog':False,'action200':None}
ORIGINAL='original-source-'+'c'*64

def send(path,method='GET',body=None):
 process.stdin.write(json.dumps({'path':path,'method':method,'body':body})+'\n');process.stdin.flush()
 result=json.loads(process.stdout.readline());assert 'error' not in result,result;return result
def fulfill(route,result):route.fulfill(status=result['status'],headers=result['headers'],body=base64.b64decode(result['body']))
def route(route):
 req=route.request;url=urlsplit(req.url)
 if url.netloc!=urlsplit(origin).netloc:external.append(req.url);route.abort();return
 path=url.path+('?'+url.query if url.query else '')
 requests.append({'path':path,'method':req.method,'body':json.loads(req.post_data) if req.post_data else None})
 if mode['action200'] and req.method=='POST' and path.endswith('/measurement/page-counts/'+mode['action200'][0]):
  action,kind=mode['action200'];mode['action200']=None
  if kind=='html':route.fulfill(status=200,content_type='text/html',body='<!doctype html><html><body>Sign in</body></html>');return
  if kind=='malformed':route.fulfill(status=200,content_type='application/json',body='{"unconfirmed":');return
  value=json.loads(base64.b64decode(send(path.rsplit('/',1)[0])['body']))
  if kind=='foreign':value['collection']['id']='apc-'+'f'*64
  route.fulfill(status=200,content_type='application/json',body=json.dumps(value));return
 if mode['saveFail'] and req.method=='POST' and path=='/api/publishers/alpha-site/ab-tests':
  mode['saveFail']=False;route.fulfill(status=503,content_type='application/json',body=json.dumps({'error':'Synthetic counted save unavailable. Retry the same values.'}));return
 if mode['hold']==(req.method,path):mode['hold']=None;held.append((route,send(path,req.method,req.post_data)));return
 if mode['fail']==(req.method,path):mode['fail']=None;route.fulfill(status=503,content_type='application/json',body=json.dumps({'error':'Synthetic count read unavailable'}));return
 result=send(path,req.method,req.post_data)
 if mode['registerFault'] and req.method=='POST' and path.endswith('/measurement/page-counts/register'):
  mode['registerFault']=False;assert result['status']==200,result
  route.fulfill(status=503,content_type='application/json',body=json.dumps({'error':'Synthetic setup response lost. Retry the same setup.'}));return
 if req.method=='GET' and path=='/api/publishers/alpha-site/ab-tests':
  value=json.loads(base64.b64decode(result['body']));value['versions'].append({'id':ORIGINAL,'name':'Original UI choice','createdAt':'2026-11-27T00:00:00Z','runtimeVersion':'Original file','prebidVersion':None,'sourceKind':'original-script','state':'stored'})
  result={**result,'body':base64.b64encode(json.dumps(value).encode()).decode()}
 if mode['foreign'] and req.method=='GET' and path.endswith('/measurement/page-counts'):
  mode['foreign']=False;value=json.loads(base64.b64decode(result['body']));value['collection']['id']='apc-'+'f'*64;result={**result,'body':base64.b64encode(json.dumps(value).encode()).decode()}
 if mode['saturated'] and req.method=='GET' and path.endswith('/measurement/page-counts'):
  mode['saturated']=False;value=json.loads(base64.b64decode(result['body']));value['limits']['saturatedDays']=['2026-11-29'];result={**result,'body':base64.b64encode(json.dumps(value).encode()).decode()}
 if mode['pendingStop'] and req.method=='GET' and path.endswith('/measurement/page-counts'):
  mode['pendingStop']=False;value=json.loads(base64.b64decode(result['body']));value['stopPending']=True;value['notes'].insert(0,'A stop was requested; database confirmation is pending. Retry stop.');result={**result,'body':base64.b64encode(json.dumps(value).encode()).decode()}
 if mode['cleanupBacklog'] and req.method=='GET' and path.endswith('/measurement/page-counts'):
  mode['cleanupBacklog']=False;value=json.loads(base64.b64decode(result['body']));value['limits']['cleanupBacklog']={'pages':True,'daily':False};result={**result,'body':base64.b64encode(json.dumps(value).encode()).decode()}
 fulfill(route,result)
def check(name,ok=True):assert ok,name;checks.append(name)
def take_held(page):
 until=time.monotonic()+5
 while not held and time.monotonic()<until:page.wait_for_timeout(10)
 assert len(held)==1,held
 return held.pop()
try:
 with sync_playwright() as p:
  launch={'headless':True,'args':['--no-sandbox','--disable-dev-shm-usage']}
  if os.environ.get('CHROMIUM_PATH'):launch['executable_path']=os.environ['CHROMIUM_PATH']
  browser=p.chromium.launch(**launch)
  try:
   for width in [1440,390]:
    page=browser.new_page(viewport={'width':width,'height':1000},accept_downloads=True)
    page.route('**/*',route);page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda dialog:(dialogs.append(dialog.message),dialog.accept()))
    alpha=fixture['experiments']['alpha-site'][str(width)];beta=fixture['experiments']['beta-site'][str(width)]
    def article(test):return page.get_by_role('article',name='A/B test: '+test['name'],exact=True)
    def counts():return page.get_by_role('region',name='Received page assignments',exact=True)
    def count_button(name):return counts().get_by_role('button',name=name,exact=True)
    def shot(name,target):
     target.scroll_into_view_if_needed();check(f'{width} {name}: no page overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'));page.screenshot(path=str(OUT/f'{name}-{width}.png'))
     if name=='count-form':
      for suffix,label in [('fields','Page count time zone'),('dates','Collection starts (your local time)')]:
       page.get_by_label(label,exact=True).evaluate('(el)=>el.scrollIntoView({block:"center"})');page.screenshot(path=str(OUT/f'{name}-{suffix}-{width}.png'))
      check(f'{width}: count labels and inputs do not overlap',page.locator('.ab-page-counting-fields .ab-tests-field').evaluate_all('els=>els.every(el=>{const label=el.querySelector("label").getBoundingClientRect(),input=el.querySelector("input,textarea").getBoundingClientRect();return label.bottom<=input.top+1;})'))
     if name=='count-results':
      counts().get_by_role('row',name='Received assignments 4 4',exact=True).evaluate('(el)=>el.scrollIntoView({block:"center"})');page.screenshot(path=str(OUT/f'{name}-table-{width}.png'))
    def choose(site):
     menu=page.get_by_role('button',name='Menu',exact=True)
     if menu.is_visible():menu.click()
     page.locator('.site-link').filter(has_text=site+'.example.invalid').click()
     tab=page.locator('.tabs').get_by_role('button',name='Measurement',exact=True)
     if tab.is_visible():tab.click()
    path='/api/publishers/alpha-site/ab-tests/'+alpha['id']+'/measurement/page-counts'
    page.goto(origin+'/?section=publishers&publisher=measurement-publisher&site=alpha-site&tab=measurement')
    form=page.locator('.ab-tests-form');expect(form.get_by_label('Count assigned page views',exact=True)).not_to_be_checked()
    # A new package must opt in; compatibility binds the exact measurement fields.
    form.get_by_label('Test name',exact=True).fill(f'Counted UI package {width}')
    form.get_by_label('Version ID',exact=True).fill(f'new_count_{width}')
    form.get_by_label('Version A',exact=True).select_option(fixture['versions']['alpha-site'][0]);form.get_by_label('Version B',exact=True).select_option(fixture['versions']['alpha-site'][1])
    form.get_by_label('Count assigned page views',exact=True).check()
    form.get_by_label('Version A',exact=True).select_option(ORIGINAL)
    expect(form.get_by_label('Count assigned page views',exact=True)).to_be_disabled();expect(form.get_by_label('Count assigned page views',exact=True)).not_to_be_checked()
    expect(form).to_contain_text('The original scripts do not support this counter.')
    form.get_by_label('Version A',exact=True).select_option(fixture['versions']['alpha-site'][0]);expect(form.get_by_label('Count assigned page views',exact=True)).to_be_checked()
    check(f'{width}: original script choice cannot enable counting',True)
    expect(form.get_by_label('Allowed page origins',exact=True)).to_have_value('https://alpha-site.example.invalid')
    form.get_by_label('Page count time zone',exact=True).fill('Europe/Belgrade')
    form.get_by_label('Allowed page origins',exact=True).fill('https://alpha-site.example.invalid\nhttps://www.alpha-site.example.invalid')
    form.get_by_role('button',name='Check compatibility',exact=True).click();expect(form.get_by_role('button',name='Save A/B test',exact=True)).to_be_enabled()
    sent=next(item['body'] for item in reversed(requests) if item['path'].endswith('/check'))
    check(f'{width}: counting check binds ID, explicit population and exact origins',sent['testId']==f'new_count_{width}' and sent['pageCounting']['population']=='all-assigned-v1' and len(sent['pageCounting']['allowedOrigins'])==2)
    form.get_by_label('Page count time zone',exact=True).fill('Invalid/zone');expect(form.get_by_role('button',name='Save A/B test',exact=True)).to_be_disabled();expect(form.get_by_role('button',name='Check compatibility',exact=True)).to_be_disabled()
    expect(form.get_by_role('alert')).to_contain_text('valid IANA');shot('invalid-count-form',form.get_by_text('Page counting for this new package',exact=True))
    form.get_by_label('Page count time zone',exact=True).fill('UTC');expect(form.get_by_role('button',name='Save A/B test',exact=True)).to_be_disabled()
    form.get_by_role('button',name='Check compatibility',exact=True).click();expect(form.get_by_role('button',name='Save A/B test',exact=True)).to_be_enabled();shot('count-form',form.get_by_text('Page counting for this new package',exact=True))
    mode['saveFail']=True;form.get_by_role('button',name='Save A/B test',exact=True).click();expect(form.get_by_role('alert')).to_contain_text('Synthetic counted save unavailable')
    expect(form.get_by_label('Count assigned page views',exact=True)).to_be_checked();expect(form.get_by_label('Page count time zone',exact=True)).to_have_value('UTC')
    form.get_by_role('button',name='Save A/B test',exact=True).click()
    new_item=page.get_by_role('article',name=f'A/B test: Counted UI package {width}',exact=True);expect(new_item).to_be_visible();expect(new_item).to_contain_text('Saved loader 1.4.0')
    expect(form.get_by_label('Count assigned page views',exact=True)).not_to_be_checked()
    # New package defaults directly to received counts, not a fabricated GAM result.
    expect(counts()).to_be_visible();expect(counts().get_by_role('row',name='Received assignments 0 0',exact=True)).to_be_visible()
    expect(counts()).to_contain_text('Coverage unknown.');expect(counts()).to_contain_text('Page RPM, uplift and a winner remain unavailable.')
    check(f'{width}: creation failure preserves explicit fields and successful creation resets opt-in',True)
    listing=json.loads(base64.b64decode(send('/api/publishers/alpha-site/ab-tests')['body']));saved=next(row for row in listing['tests'] if row['testId']==f'new_count_{width}')
    record_path='/api/publishers/alpha-site/ab-tests/'+saved['id'];record=json.loads(base64.b64decode(send(record_path)['body']))['record']
    new_count_path=record_path+'/measurement/page-counts';old_zip=record['bundle']['zipSha256']
    send('/__qa/lose-registration','POST',json.dumps({'collectionId':record['pageCounting']['id']}))
    page.reload();new_item=page.get_by_role('article',name=f'A/B test: Counted UI package {width}',exact=True);new_item.get_by_role('button',name='Open measurement',exact=True).click()
    expect(counts()).to_contain_text('Registration unconfirmed');expect(count_button('Complete page-count setup')).to_be_enabled();shot('registration-missing',counts())
    expect(counts()).to_contain_text('Received totals are unavailable');expect(counts().get_by_role('row',name='Received assignments 0 0',exact=True)).to_have_count(0);check(f'{width}: missing registration is unavailable rather than fabricated zero totals',True)
    check(f'{width}: reloading an unregistered package only reads its status',not any(item['method']=='POST' and item['path']==new_count_path+'/register' for item in requests))
    for kind in ['html','malformed','foreign','unregistered']:
     mode['action200']=('register',kind);count_button('Complete page-count setup').click();expect(counts().get_by_role('alert')).to_contain_text('Page-count setup is unconfirmed.')
     expect(counts()).to_contain_text('Registration unconfirmed');expect(count_button('Complete page-count setup')).to_be_enabled();expect(counts()).not_to_contain_text('Page-count setup completed for this saved package.')
     check(f'{width}: {kind}200 setup response cannot confirm registration',True)
    mode['registerFault']=True;count_button('Complete page-count setup').click();expect(counts().get_by_role('alert')).to_contain_text('Synthetic setup response lost')
    mode['hold']=('POST',new_count_path+'/register');count_button('Complete page-count setup').click();expect(counts().get_by_text('Completing page-count setup…',exact=True)).to_be_visible();expect(count_button('Complete page-count setup')).to_be_disabled();pending,snapshot=take_held(page);fulfill(pending,snapshot)
    expect(counts()).to_contain_text('Page-count setup completed for this saved package.');expect(count_button('Complete page-count setup')).to_have_count(0)
    after=json.loads(base64.b64decode(send(record_path)['body']))['record'];check(f'{width}: setup after lost registration/ACK is explicit, idempotent and keeps exact ZIP',after['bundle']['zipSha256']==old_zip and after['pageCounting']==record['pageCounting'])
    new_item.get_by_role('button',name='Close measurement',exact=True).click()
    # Original assignment remains4/4 across no-fill/errors/fallback/pending.
    mode['hold']=('GET',path);article(alpha).get_by_role('button',name='Open measurement',exact=True).click()
    expect(counts().get_by_text('Loading received page counts…',exact=True)).to_be_visible();expect(count_button('Refresh page counts')).to_be_disabled();shot('count-loading',counts())
    pending,snapshot=take_held(page);fulfill(pending,snapshot)
    expect(counts().get_by_role('row',name='Received assignments 4 4',exact=True)).to_be_visible();expect(counts().get_by_role('row',name='Executed script A 2 1',exact=True)).to_be_visible()
    expect(counts().get_by_role('row',name='Execution not observed 2 1',exact=True)).to_be_visible();expect(counts().get_by_role('row',name='Fallback to script A 0 1',exact=True)).to_be_visible();shot('count-results',counts())
    check(f'{width}: no-fill, failed script andB-to-A stay in assigned cohort',True)
    # Read failure preserves last good totals and remains recoverable.
    mode['fail']=('GET',path);count_button('Refresh page counts').click();expect(counts().get_by_role('alert')).to_contain_text('Synthetic count read unavailable');expect(counts().get_by_role('row',name='Received assignments 4 4',exact=True)).to_be_visible();shot('count-error',counts())
    count_button('Refresh page counts').click();expect(counts().get_by_role('alert')).to_have_count(0)
    mode['foreign']=True;count_button('Refresh page counts').click();expect(counts().get_by_role('alert')).to_contain_text('does not match this saved package');expect(counts().get_by_role('row',name='Received assignments 4 4',exact=True)).to_be_visible();count_button('Refresh page counts').click();expect(counts().get_by_role('alert')).to_have_count(0)
    mode['saturated']=True;count_button('Refresh page counts').click();expect(counts().get_by_role('alert')).to_contain_text('Collection limit reached on 2026-11-29');expect(counts()).to_contain_text('these days are incomplete.');shot('count-limited',counts());count_button('Refresh page counts').click();expect(counts().get_by_role('alert')).to_have_count(0)
    check(f'{width}: collection cap is visible without inventing complete coverage',True)
    mode['cleanupBacklog']=True;count_button('Refresh page counts').click();expect(counts()).to_contain_text('Physical cleanup is still pending');expect(counts().get_by_role('row',name='Received assignments 4 4',exact=True)).to_be_visible();check(f'{width}: expired-data cleanup backlog is disclosed separately from retained totals',True)
    with page.expect_download() as event:count_button('Export page counts JSON').click()
    exported=json.loads(Path(event.value.path()).read_text());check(f'{width}: exported received totals retain unknown coverage/no revenue',exported['collection']['id']==alpha['collectionId'] and exported['totals']['A']['received']==4 and exported['totals']['B']['received']==4 and exported['coverage']=='unknown' and not exported['revenueReady'])
    for kind in ['html','malformed','foreign','active']:
     mode['action200']=('stop',kind);count_button('Stop page counting').click();expect(counts().get_by_role('alert')).to_contain_text('Collection stop is unconfirmed.')
     expect(counts()).to_contain_text('Ready to receive counts');expect(count_button('Stop page counting')).to_be_enabled();expect(counts()).not_to_contain_text('Page-count collection stopped.');expect(counts().get_by_role('row',name='Received assignments 4 4',exact=True)).to_be_visible()
     check(f'{width}: {kind}200 stop response cannot falsely stop collection',True)
    mode['pendingStop']=True;count_button('Refresh page counts').click();expect(counts()).to_contain_text('Stop requested · confirmation pending');expect(counts()).not_to_contain_text('Collection stopped · refresh pending');expect(count_button('Retry page-count stop')).to_be_enabled();shot('count-stop-pending',counts())
    count_button('Retry page-count stop').click();expect(counts()).to_contain_text('Page-count collection stopped. Ads and A/B script delivery were not changed.')
    expect(count_button('Stop page counting')).to_be_disabled();expect(counts().get_by_role('row',name='Received assignments 4 4',exact=True)).to_be_visible();shot('count-stopped',counts())
    check(f'{width}: stop requires confirmation and preserves counts without stopping ads','Ads and A/B script delivery keep running' in dialogs[-1])
    # Reopen and hold one site's response, then switch sites before it completes.
    mode['hold']=('GET',path);count_button('Refresh page counts').click();pending,snapshot=take_held(page)
    choose('beta-site');article(beta).get_by_role('button',name='Open measurement',exact=True).click();expect(counts().get_by_role('row',name='Received assignments 4 4',exact=True)).to_be_visible()
    fulfill(pending,snapshot);page.wait_for_timeout(75);expect(counts()).to_contain_text(beta['testId']);expect(counts()).not_to_contain_text(alpha['testId']);expect(count_button('Stop page counting')).to_be_enabled();shot('beta-counts',counts())
    check(f'{width}: late response cannot cross site/test identity',True)
    article(beta).get_by_role('button',name='Close measurement',exact=True).click();earlier=fixture['experiments']['beta-site']['earlier'];article(earlier).get_by_role('button',name='Review GAM report',exact=True).click()
    expect(page.get_by_role('region',name='Received page assignments',exact=True)).to_have_count(0);check(f'{width}: earlier package is not retrofitted with collection',True)
    inspect=json.loads(base64.b64decode(send('/__qa/inspect')['body']));check(f'{width}: existing app and package data preserved',inspect['applicationDataUnchanged'] and inspect['originalObjectsUnchanged'] and inspect['outboundRequests']==0)
    page.close()
  finally:browser.close()
 assert not external,external
 assert not errors,errors
 (OUT/'result.json').write_text(json.dumps({'passed':True,'count':len(checks),'checks':checks,'requests':requests,'externalRequests':external,'pageErrors':errors,'dialogs':dialogs,'scope':fixture['scope']},indent=2)+'\n')
 print(json.dumps({'passed':True,'checks':len(checks),'output':str(OUT)}))
except Exception as error:
 (OUT/'failure.json').write_text(json.dumps({'passed':False,'error':str(error),'checks':checks,'externalRequests':external,'pageErrors':errors},indent=2)+'\n')
 raise
finally:
 process.stdin.close();process.terminate();process.wait(timeout=20)
