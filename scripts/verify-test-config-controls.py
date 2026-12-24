"""Real TEST handlers/SQLite and shared React controls. Every HTTP call is local.
This is not hosted TEST acceptance or publisher ad delivery.
"""
import base64,hashlib,io,json,os,re,subprocess,zipfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parent.parent
VERSION=os.environ.get('TEST_CONFIG_RUNTIME_VERSION','3.39.0')
REVENUE=VERSION in ('3.40.0','3.40.1')
SUFFIX={'3.40.0':'340','3.40.1':'3401'}.get(VERSION,'')
OUT=ROOT/'.generated'/('test-config-controls'+SUFFIX);OUT.mkdir(exist_ok=True)
process=subprocess.Popen(['node','--experimental-strip-types','--experimental-loader','./tests/support/ts-extension-loader.mjs','scripts/site-workspace-browser-fixture.mjs'],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
events=[];errors=[];receipts=[]
assert json.loads(process.stdout.readline())['ready']
def route(request):
    url=urlsplit(request.request.url)
    assert url.netloc=='tessera.fixture.invalid','External traffic is forbidden: '+url.netloc
    data={'path':url.path,'method':request.request.method,'body':request.request.post_data}
    process.stdin.write(json.dumps(data)+'\n');process.stdin.flush()
    result=json.loads(process.stdout.readline());assert 'error' not in result,result
    events.append({'path':url.path,'method':data['method'],'status':result['status'],**({'fixtureError':base64.b64decode(result['body']).decode()[:800]}if result['status']>=400 else{})})
    request.fulfill(status=result['status'],headers=result['headers'],body=base64.b64decode(result['body']))
def tab(page,name):page.get_by_role('navigation',name='Config sections').get_by_role('button',name=name,exact=True).click()
def screen(page,name):
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    page.screenshot(path=str(OUT/name),full_page=True)
try:
  with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['CHROMIUM_PATH']}if os.environ.get('CHROMIUM_PATH')else{}))
    page=browser.new_page(viewport={'width':1440,'height':900});page.route('**/*',route);page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('https://tessera.fixture.invalid/site-workspace#config')
    layout=page.get_by_role('article',name='Container layout');layout.get_by_role('button',name='Save container layout',exact=True).wait_for()
    assert all(row['method']=='GET'for row in events),'Reading Config must not save settings'
    screen(page,'layout-desktop.png')
    if VERSION in ('3.39.0','3.40.0','3.40.1'):
      layout.locator('summary').filter(has_text=re.compile('^Optional layout rules')).click()
      layout.locator('summary').filter(has_text=re.compile('^Billboard ·')).click()
      layout.get_by_role('combobox',name=re.compile('^Centering for Billboard',re.I)).select_option('publisher-css')
      layout.get_by_role('checkbox',name=re.compile('^Recover empty fixed parent for Billboard')).check()
    else:layout.get_by_role('checkbox',name=re.compile('^Recover empty ad containers')).uncheck()
    layout.get_by_role('button',name='Save container layout',exact=True).click();expect(layout).to_contain_text('Container layout settings saved')
    tab(page,'Publisher integration');publisher=page.locator('article').filter(has=page.get_by_role('heading',name='Publisher integration',exact=True)).first
    publisher.get_by_label('Enable publisher compatibility',exact=False).check();publisher.get_by_label('Send position targeting',exact=False).check()
    if VERSION in ('3.39.0','3.40.0','3.40.1'):
      publisher.get_by_role('combobox',name=re.compile('^Article tag values',re.I)).select_option('multiple')
      publisher.get_by_role('checkbox',name=re.compile('^Use tags when articleTags is missing')).check()
    publisher.get_by_role('button',name='Save publisher integration',exact=True).click();expect(publisher).to_contain_text('Publisher integration settings saved')
    screen(page,'publisher-desktop.png')
    if REVENUE:
      tab(page,'Revenue optimization');revenue=page.get_by_role('article',name='Revenue optimization')
      expect(revenue.get_by_label('Refresh batch window')).to_have_value('')
      revenue.get_by_label('Refresh batch window').select_option('250')
      revenue.get_by_label('Exclude advertiser IDs').fill('12345')
      revenue.get_by_label('Apply to').select_option('Billboard')
      revenue.get_by_label('Exclude advertiser IDs').fill('65432')
      revenue.get_by_label('Exclude line item IDs').fill('45678')
      revenue.get_by_label('Apply to').select_option('__ATF__')
      revenue.get_by_label('Exclude advertiser IDs').fill('56789')
      revenue.get_by_label('Exclude line item IDs').fill('33333, 45678')
      revenue.get_by_label('Refresh batch window').select_option('0')
      revenue.get_by_role('combobox',name='Device',exact=True).select_option('mobile')
      revenue.get_by_label('Load mode').select_option('lazy')
      revenue.get_by_label('GAM request distance').fill('500')
      revenue.get_by_text('Copy these overrides to selected ad units',exact=True).click()
      revenue.get_by_role('checkbox',name='Billboard',exact=True).check()
      revenue.get_by_role('button',name='Preview copy (1)',exact=True).click()
      revenue.get_by_role('button',name='Save revenue settings').click()
      expect(revenue.get_by_role('status')).to_contain_text('Revenue settings saved')
      screen(page,'revenue-desktop.png')
    tab(page,'Supply chain & consent');page.get_by_role('combobox',name=re.compile('when the cmp is unavailable',re.I)).select_option('observe')
    page.get_by_role('button',name='Save supply & consent',exact=True).click();expect(page.locator('.supply-consent-success')).to_contain_text('saved')
    screen(page,'consent-desktop.png')
    page.set_viewport_size({'width':390,'height':844});screen(page,'consent-mobile.png')
    if REVENUE:
      tab(page,'Revenue optimization')
      expect(revenue.get_by_label('Refresh batch window')).to_have_value('250')
      expect(revenue.get_by_label('Exclude advertiser IDs')).to_have_value('12345')
      revenue.get_by_label('Apply to').select_option('Billboard')
      expect(revenue.get_by_label('Refresh batch window')).to_have_value('0')
      expect(revenue.get_by_label('Exclude advertiser IDs')).to_have_value('56789, 65432')
      expect(revenue.get_by_label('Exclude line item IDs')).to_have_value('33333, 45678')
      revenue.get_by_role('combobox',name='Device',exact=True).select_option('mobile')
      expect(revenue.get_by_label('GAM request distance')).to_have_value('500')
      screen(page,'revenue-mobile.png')
    tab(page,'Publisher integration');expect(page.get_by_label('Send position targeting',exact=False)).to_be_checked();screen(page,'publisher-mobile.png')
    tab(page,'Container layout')
    if VERSION in ('3.39.0','3.40.0','3.40.1'):
      expect(page.get_by_role('checkbox',name=re.compile('^Recover empty ad containers'))).to_be_checked()
      page.locator('summary').filter(has_text=re.compile('^Optional layout rules')).click();page.locator('summary').filter(has_text=re.compile('^Billboard ·')).click()
      expect(page.get_by_role('combobox',name=re.compile('^Centering for Billboard',re.I))).to_have_value('publisher-css')
      expect(page.get_by_role('checkbox',name=re.compile('^Recover empty fixed parent for Billboard'))).to_be_checked()
    else:expect(page.get_by_role('checkbox',name=re.compile('^Recover empty ad containers'))).not_to_be_checked()
    screen(page,'layout-mobile.png')
    page.get_by_role('button',name='Script setup',exact=True).click()
    page.get_by_role('radio',name='GAM / AdX only',exact=False).check()
    selector=page.get_by_role('combobox',name='Script version',exact=True)
    options=selector.locator('option').evaluate_all('(rows)=>rows.map(row=>({text:row.textContent,value:row.value}))')
    offered=[row for row in options if row['text'].startswith(VERSION+' ')or row['text']==VERSION]
    assert len(offered)==1,{'requiredVersion':VERSION,'offered':options}
    selector.select_option(offered[0]['value'])
    if VERSION=='3.40.1':
      assert len([row for row in options if row['text'].startswith('3.40.0 ')])==1, options
      expect(page.locator('.script-version-summary')).to_contain_text('Sticky timer fix · GAM only · Preview')
      expect(page.get_by_text('the Sticky timer now counts only time in the foreground',exact=False)).to_be_visible()
      screen(page,'sticky-timer-mobile.png')
    page.get_by_role('button',name='Save script setup',exact=True).click()
    expect(page.get_by_role('button',name='Continue to Generate',exact=True)).to_be_visible()
    for name in ['Bridge original','Bridge unrelated change']:
      if name.endswith('change'):
        page.get_by_role('button',name='Config',exact=True).click();tab(page,'Publisher integration')
        page.get_by_label('Keep legacy refresh_bucket targeting',exact=False).check();page.get_by_role('button',name='Save publisher integration',exact=True).click();expect(page.locator('article').filter(has=page.get_by_role('heading',name='Publisher integration',exact=True)).first).to_contain_text('Publisher integration settings saved')
      page.get_by_role('button',name='Generate and releases',exact=True).click()
      page.get_by_label(re.compile(r'^(Version name|What changed\?)$')).fill(name)
      page.get_by_role('button',name='Generate and save package',exact=True).click();page.get_by_text(name,exact=True).wait_for()
      page.get_by_role('button',name='Reload releases',exact=True).click();page.get_by_text(name,exact=True).wait_for()
      # Each stored row has its own verified download action.
      row=page.locator('article').filter(has=page.get_by_text(name,exact=True))
      with page.expect_download()as download:row.get_by_role('button',name='Download saved ZIP',exact=True).click()
      raw=Path(download.value.path()).read_bytes()
      with zipfile.ZipFile(io.BytesIO(raw))as archive:
        manifest=json.loads(archive.read('manifest.json'));config=json.loads(archive.read('config.json'))
        assert manifest['runtime']['runtimeVersion']==VERSION
        if VERSION=='3.40.1':
          assert manifest['runtime']['runtimeId']=='ad-runtime-3.40.1'
          assert config['runtime']==manifest['runtime'] and config['core']['generatorProfileId']=='ad-runtime-3.40.1'
        for filename,entry in manifest['files'].items():assert hashlib.sha256(archive.read(filename)).hexdigest()==entry['sha256'],filename
        assert config['publisherCompatibility']['sendPosition']is True
        assert config['consentLifecycle']['mode']=='observe'
        if VERSION in ('3.39.0','3.40.0','3.40.1'):
          assert config['publisherCompatibility']['articleTagsMode']=='multiple' and config['publisherCompatibility']['fallbackToTags']is True
          assert config['containerRecovery']['enabled']is True
          assert config['layoutPolicies']['Billboard']['centering']=='publisher-css'
          assert config['layoutPolicies']['Billboard']['recoverEmptyFixedParent']is True
        if REVENUE:
          policy=config['revenueOptimization']
          assert policy['scopes']['__DEFAULT__']=={'refreshBatchWindowMs':250,'advertiserIds':[12345]}
          assert policy['units']['Billboard']['refreshBatchWindowMs']==0
          assert policy['scopes']['Billboard']['advertiserIds']==[56789,65432]
          assert policy['scopes']['Billboard']['lineItemIds']==[33333,45678]
          assert policy['units']['Billboard']['advertiserIds']==[12345,56789,65432]
          assert policy['units']['Billboard']['lineItemIds']==[33333,45678]
          assert policy['units']['Billboard']['mobile']=={'mode':'lazy','distancePx':500}
          assert 'prebid.js' not in archive.namelist()
        if name.endswith('change'):assert config['publisherCompatibility']['legacyRefreshBucket']is True
        receipts.append({'name':name,'zipSha256':hashlib.sha256(raw).hexdigest(),'runtime':manifest['runtime'],'manifestVerified':True,'consentMode':config['consentLifecycle']['mode']})
    assert not errors,errors
    assert all(row['path'].startswith(('/site-workspace','/test-api/'))for row in events)
    assert all(row['status']<400 for row in events),events
    screen(page,'saved-packages-mobile.png');browser.close()
  (OUT/'result.json').write_text(json.dumps({'passed':True,'scope':__doc__,'runtimeVersion':VERSION,'originalSavedZips':receipts,'requests':events,'errors':errors,'externalRequests':0},indent=2)+'\n')
  print(json.dumps({'passed':True,'runtimeVersion':VERSION,'savedZips':len(receipts),'requests':len(events),'externalRequests':0}))
except Exception:
  print(json.dumps({'requests':events,'errors':errors}))
  raise
finally:
  process.stdin.close();process.wait(timeout=10)
