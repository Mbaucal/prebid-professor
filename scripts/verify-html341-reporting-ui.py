"""Actual React with controlled API responses; no native or hosted acceptance."""
import copy,json,os
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
from playwright.sync_api import expect,sync_playwright

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.generated/html341-reporting-ui'
fixtures=json.loads((OUT/'fixtures.json').read_text())
checks,errors,external=[],[],[]
def check(name,ok=True):
 assert ok,name
 checks.append(name)
with sync_playwright() as pw:
 launch={'headless':True,'args':['--no-sandbox','--disable-dev-shm-usage']}
 if os.environ.get('CHROMIUM_PATH'):launch['executable_path']=os.environ['CHROMIUM_PATH']
 browser=pw.chromium.launch(**launch)
 for width in [1440,390]:
  for mode in ['off','on']:
   fixture=copy.deepcopy(fixtures['cases'][mode=='on']);site=fixture['site'];base='/api/publishers/'+site
   record_map={r['id']:r for r in fixture['records']}
   flags={'holdList':True,'failSave':True,'holdSave':False,'failImplementation':True,'failRevenueSave':True}
   held=[];writes=[]
   revenue={'revision':'controlled-revision-0','validationIssue':None,'adUnits':[{'code':'Banner','type':'BTF','enabled':True,'sticky':False,'baseLazy':True,'baseDistance':300}], 'settings':{'schemaVersion':1,'scopes':{}}}
   def listing():
    return {'supported':True,'site':site,'testOnly':False,'defaults':{'trafficBPercent':50},'proposedTestId':'ui341_new','current':fixture['versions'][0]['id'],'versions':fixture['versions'],
     'tests':[{**r,'prebidVersion':'11.11.0' if mode=='on' else None,'zipSha256':r['bundle']['zipSha256'],'fileCount':0,'deletedAt':None} for r in record_map.values()], 'deleted':[],'limits':{'name':120,'tests':50}}
   page=browser.new_page(viewport={'width':width,'height':1000});page.set_default_timeout(8000)
   page.on('pageerror',lambda e:errors.append(str(e)))
   def route_request(route):
    req=route.request;url=urlsplit(req.url);path=url.path
    if url.netloc!='controlled341.fixture.invalid':external.append(req.url);route.abort();return
    if path=='/':route.fulfill(content_type='text/html',body='<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>');return
    if path in ['/fixture.js','/fixture.css']:route.fulfill(path=str(OUT/path[1:]));return
    if path==base+'/ab-tests':
     if req.method=='GET':
      if flags['holdList']:flags['holdList']=False;held.append(route);return
      route.fulfill(json=listing());return
     writes.append({'path':path,'body':req.post_data_json})
     if flags['failSave']:flags['failSave']=False;route.fulfill(status=503,json={'error':'Controlled save unavailable. Retry.'});return
     if flags['holdSave']:flags['holdSave']=False;held.append(route);return
     route.fulfill(json={'created':False,'record':{'name':'Controlled retry','id':fixture['records'][0]['id']}});return
    if path==base+'/ab-tests/check':route.fulfill(json={'compatible':True,'warnings':[],'checks':[],'configDiff':[]});return
    if path.startswith(base+'/ab-tests/') and path.rsplit('/',1)[-1] in record_map:route.fulfill(json={'record':record_map[path.rsplit('/',1)[-1]],'recordSha256':'f'*64,'events':[],'deletedAt':None});return
    if path==base+'/revenue-optimization':
     if req.method=='PUT':
      writes.append({'path':path,'body':req.post_data_json})
      if flags['failRevenueSave']:flags['failRevenueSave']=False;route.fulfill(status=503,json={'error':'Controlled revenue save unavailable. Retry.'});return
      revenue['settings']=req.post_data_json['settings'];revenue['revision']='controlled-revision-1'
     route.fulfill(json=revenue);return
    if path==base+'/ad-units':route.fulfill(json={'adUnits':[]});return
    if path==base+'/prebid-mode':route.fulfill(json={'prebidMode':{'enabled':mode=='off'}});return
    if path==base+'/prebid-builds':route.fulfill(json={'builds':[]});return
    if path==base+'/releases':
     urls={k:'' for k in ['adsJs','adsMinJs','prebidJs','config','manifest','css','stickyCss','divCsv','implementation']};urls.update({'config':'/saved/config.json','manifest':'/saved/manifest.json','implementation':'/saved/implementation.html','adsJs':'/saved/ads.js'})
     route.fulfill(json={'ok':True,'releases':[{'id':fixture['exportReleaseId'],'version':fixture['exportReleaseId'],'publisherId':site,'status':'production','notes':None,'createdAt':'2026-12-20T12:00:00.000Z','publishedAt':None,'urls':urls}],'channels':{'current':{'config.json':urls['config'],'manifest.json':urls['manifest'],'implementation.html':urls['implementation'],'ads.js':urls['adsJs']},'staging':{}}});return
    if path in ['/saved/config.json','/saved/manifest.json']:route.fulfill(content_type='application/json',body=fixture['exportFiles'][path.rsplit('/',1)[-1]]);return
    if path=='/saved/implementation.html':
     if flags['failImplementation']:flags['failImplementation']=False;route.fulfill(status=503,body='Controlled saved implementation unavailable');return
     route.fulfill(content_type='text/html',body=fixture['implementation']);return
    raise AssertionError('Unexpected controlled request '+path)
   page.route('**/*',route_request)
   def capture(name,locator=None):
    check(f'{width} {mode} {name} fits',page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
    if locator:locator.scroll_into_view_if_needed()
    page.screenshot(path=str(OUT/f'{name}-{mode}-{width}.png'))
   try:
    page.goto('https://controlled341.fixture.invalid/?mode='+mode,wait_until='domcontentloaded')
    expect(page.get_by_text('Loading A/B tests…',exact=True)).to_be_visible();capture('loading')
    held.pop().fulfill(json=listing())
    page.get_by_label('Version B',exact=True).select_option(fixture['versions'][1]['id'])
    expect(page.get_by_text('New packages use the GAM key VersionId.',exact=False)).to_be_visible()
    expect(page.get_by_text('Both versions need the same demand mode',exact=False)).to_be_visible()
    for title in ['HTML 341 plain','HTML 341 counted']:
     article=page.get_by_role('article',name='A/B test: '+title,exact=True)
     expect(article.get_by_text('GAM key',exact=False)).to_contain_text('VersionId')
     expect(article.get_by_text('HTML 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4 and 3.41.4 Preview2 use the saved demand mode.',exact=False)).to_be_visible()
    capture('ab341-guidance',page.locator('#ab-tests'))
    page.get_by_label('Test name',exact=True).fill('Controlled 341 proposed')
    page.get_by_role('button',name='Check compatibility',exact=True).click();expect(page.get_by_role('status').filter(has_text='Compatible.')).to_be_visible()
    page.get_by_role('button',name='Save A/B test',exact=True).click()
    expect(page.get_by_role('alert')).to_contain_text('Controlled save unavailable')
    expect(page.get_by_label('Test name',exact=True)).to_have_value('Controlled 341 proposed');capture('ab-save-error',page.locator('form.ab-tests-form'))
    flags['holdSave']=True;page.get_by_role('button',name='Save A/B test',exact=True).click()
    expect(page.get_by_label('Test name',exact=True)).to_be_disabled()
    held.pop().fulfill(json={'created':False,'record':{'name':'Controlled retry'}})
    expect(page.get_by_role('status').filter(has_text='already saved')).to_be_visible()
    check(f'{width} {mode} explicit new VersionId request preserved',writes[-1]['body']['reportingKey']=='VersionId')
    page.get_by_role('button',name='Export',exact=True).click()
    expect(page.get_by_role('alert')).to_contain_text('selected CMP implementation could not be loaded');capture('export-error')
    page.get_by_role('button',name='Refresh',exact=True).click()
    expect(page.get_by_text('Saved CMP startup instructions for script 3.41.0.',exact=False)).to_be_visible()
    expect(page.locator('pre').filter(has_text='Controlled saved 3.41 implementation')).to_have_text(fixture['implementation'])
    expect(page.get_by_text('Do not add a separate Prebid script tag.',exact=False)).to_be_visible()
    facts=page.locator('.export-facts').filter(has=page.get_by_text('Demand',exact=True))
    expect(facts).to_contain_text('GAM + Prebid' if mode=='on' else 'GAM / AdX only')
    check(f'{width} {mode} saved package mode beats opposite current intent',True);capture('export-recovered')
    page.get_by_role('button',name='Revenue',exact=True).click()
    expect(page.get_by_text('With Prebid enabled, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 and 3.41.4 Preview4 recheck eligibility',exact=False)).to_be_visible()
    page.get_by_label('Refresh batch window',exact=False).select_option('500')
    page.get_by_role('button',name='Save revenue settings',exact=True).click()
    expect(page.get_by_role('alert')).to_contain_text('Controlled revenue save unavailable')
    expect(page.get_by_label('Refresh batch window',exact=False)).to_have_value('500');capture('revenue-save-error')
    page.get_by_role('button',name='Save revenue settings',exact=True).click()
    expect(page.get_by_role('status').filter(has_text='Revenue settings saved.')).to_contain_text('3.41.1')
    page.get_by_role('button',name='Reload saved settings',exact=True).click();expect(page.get_by_label('Refresh batch window',exact=False)).to_have_value('500')
    check(f'{width} {mode} revenue save recovery and reopen',True)
    page.get_by_role('button',name='Review',exact=True).click()
    if mode=='on':expect(page.get_by_text('SSP revenue is not reconciled here.',exact=False)).to_be_visible();expect(page.get_by_text('AdX revenue comparison · 3.41.0',exact=True)).to_have_count(0)
    else:expect(page.get_by_text('AdX revenue comparison · 3.41.0',exact=True)).to_be_visible()
    capture('revenue-review')
   except Exception:
    page.screenshot(path=str(OUT/f'failure-{mode}-{width}.png'),full_page=True)
    print(json.dumps({'pageErrors':errors,'external':external,'body':page.locator('body').inner_text()[:3000]}))
    raise
   finally:page.close()
 browser.close()
check('No page errors or external requests',not errors and not external)
(OUT/'result.json').write_text(json.dumps({'passed':True,'checks':checks,'errors':errors,'external':external,'scope':__doc__},indent=2)+'\n')
print(json.dumps({'passed':True,'checks':len(checks),'evidence':str(OUT)}))
