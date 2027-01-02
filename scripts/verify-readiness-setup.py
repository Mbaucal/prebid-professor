"""Explicit supported script versions in native MAIN React/Worker with SQLite/fake R2.

Includes the older 3.14 CMP/reporting regression. No hosted or paid traffic.
"""
import base64,json,os,subprocess,re,zipfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).resolve().parent.parent
out=root/'.generated/readiness-setup-evidence';out.mkdir(parents=True,exist_ok=True)
origin='https://main-revenue.fixture.invalid';endpoint='/api/publishers/main-site/builtin-site-settings'
current='3.21.2';checks=[]

def runtime_option_version(option):
 # Preview2, Preview3, Preview4 and their predecessor intentionally share the short 3.41.4 label.
 # The rendered option value retains the exact version/source pin.
 version,separator,source=option['value'].partition(':')
 assert separator and version and re.fullmatch(r'[a-f0-9]{64}',source),'Invalid rendered runtime pin: '+repr(option)
 return version

def runtime_option(options,version):
 matches=[item for item in options if item['value'] and 'Saved earlier build' not in item['label'] and runtime_option_version(item)==version]
 assert len(matches)==1,'Expected one exact selectable runtime '+version+': '+repr(matches)
 return matches[0]
with sync_playwright() as playwright:
 launch={'headless':True,'args':['--no-sandbox','--disable-dev-shm-usage']}
 executable=os.environ.get('CHROMIUM_EXECUTABLE_PATH') or os.environ.get('CHROMIUM_PATH')
 if executable:launch['executable_path']=executable
 browser=playwright.chromium.launch(**launch)
 try:
  for width in [1440,390]:
   for scenario in ['new','legacy','readiness','preview']:
    process=subprocess.Popen(['node','--experimental-strip-types','--experimental-loader','./tests/support/ts-extension-loader.mjs','scripts/main-revenue-browser-fixture.mjs','--script-setup='+scenario],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    ready=json.loads(process.stdout.readline());assert ready['ready'] and ready['setupScenario']==scenario
    errors,requests,pending=[],[],[]
    faults={'holdGet':scenario=='new','failPost':False,'invalidCurrent':False,'futureStable':False}
    page=browser.new_page(viewport={'width':width,'height':900})
    page.on('pageerror',lambda error:errors.append(str(error)))
    def send(path,body=None):
     process.stdin.write(json.dumps({'path':path,'method':'POST' if body is not None else 'GET','body':json.dumps(body) if body is not None else None})+'\n');process.stdin.flush()
     value=json.loads(process.stdout.readline());assert 'error' not in value,value;return value
    def data(path=endpoint,body=None):
     value=send(path,body);result=json.loads(base64.b64decode(value['body']));assert value['status']==200,result;return result
    def fulfill(route,failure=None):
     request=route.request;url=urlsplit(request.url)
     if failure:value={'status':503,'headers':{'content-type':'application/json'},'body':base64.b64encode(json.dumps({'error':failure}).encode()).decode()}
     else:
      process.stdin.write(json.dumps({'path':url.path,'method':request.method,'body':request.post_data})+'\n');process.stdin.flush()
      value=json.loads(process.stdout.readline());assert 'error' not in value,value
      if url.path==endpoint and request.method=='GET' and faults['invalidCurrent']:
       faults['invalidCurrent']=False;payload=json.loads(base64.b64decode(value['body']));payload.pop('currentRuntime')
       value['body']=base64.b64encode(json.dumps(payload).encode()).decode()
      if url.path==endpoint and request.method=='GET' and faults['futureStable']:
       payload=json.loads(base64.b64decode(value['body']));fixed=json.loads(json.dumps(payload['currentRuntime']));fixed.update(version='3.16.3',channel='stable');fixed['pin'].update(runtimeVersion='3.16.3',runtimeSha256='f'*64);payload['runtimes'].append(fixed)
       value['body']=base64.b64encode(json.dumps(payload).encode()).decode()
     body=json.loads(request.post_data) if request.post_data else None
     if url.path==endpoint and request.method=='POST':
      version=body['runtime']['runtimeVersion']
      expected=False if version=='3.16.3' else next(item['channel']!='stable' for item in data()['runtimes'] if item['pin']['runtimeVersion']==version)
      assert body['allowPreview'] is expected,'Wrong explicit preview opt-in contract'
     requests.append({'path':url.path,'method':request.method,'status':value['status'],'body':body})
     route.fulfill(status=value['status'],headers=value['headers'],body=base64.b64decode(value['body']))
    def route(request):
     url=urlsplit(request.request.url);assert url.netloc=='main-revenue.fixture.invalid','External request blocked'
     if url.path==endpoint and request.request.method=='GET' and faults['holdGet']:
      faults['holdGet']=False;pending.append(request)
     elif url.path==endpoint and request.request.method=='POST' and faults['failPost']:
      faults['failPost']=False;fulfill(request,'Synthetic save unavailable. Reload script setup and retry.')
     else:fulfill(request)
    page.route('**/*',route)
    panel=page.get_by_role('region',name='Script setup',exact=True);summary=panel.locator('.script-version-summary')
    save=panel.get_by_role('button',name='Save script setup',exact=True);upgrade=panel.get_by_role('button',name=re.compile(r'^Use stable version \d+\.\d+\.\d+$'))
    selector=panel.get_by_role('combobox',name='Script version',exact=True)
    reload=panel.get_by_role('button',name='Reload script setup',exact=True)
    gam=panel.get_by_role('radio',name='GAM / AdX only',exact=False);prebid=panel.get_by_role('radio',name='GAM + Prebid',exact=False)
    def screen(name):
     assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'Horizontal overflow'
     page.screenshot(path=str(out/f'{scenario}-{name}-{width}.png'),full_page=True)
    def saved():
     save.click();expect(panel.get_by_role('status')).to_contain_text('Script setup saved')
    def picker():
     expect(panel.locator('select')).to_have_count(1);expect(selector).to_be_visible()
     labels=selector.locator('option').all_text_contents()
     options=selector.locator('option').evaluate_all('(items)=>items.map(item=>({label:item.textContent,value:item.value}))')
     fresh=[runtime_option_version(item) for item in options if item['value'] and 'Saved earlier build' not in item['label']]
     assert fresh==['3.41.4-preview.4','3.41.4-preview.3','3.41.4-preview.2','3.41.4','3.41.3','3.41.2','3.41.1','3.41.0','3.40.1','3.40.0','3.39.0','3.37.4','3.37.3','3.37.2','3.37.1','3.37.0','3.35.4','3.35.3','3.35.2','3.35.1','3.35.0','3.34.1','3.34.0','3.33.0','3.32.0','3.31.0','3.30.4','3.30.3','3.30.2','3.30.1','3.30.0','3.29.0','3.28.0','3.27.0','3.26.0','3.25.1','3.25.0','3.24.0','3.23.0','3.22.2','3.22.1','3.22.0','3.21.2','3.21.1','3.21.0','3.20.1','3.20.0','3.19.1','3.19.0','3.18.0','3.17.0','3.16.2','3.16.1','3.16.0','3.14.0','3.13.0'],labels
     assert '3.41.4 · HTML · Preview3 · Sticky refresh fix' in labels,labels
     assert '3.41.4 · HTML · Preview4 · GPT targeting' in labels,labels
     assert '3.41.4 · HTML · Preview2' in labels,labels
     assert '3.41.4 · HTML · Preview · Limited' in labels,labels
     assert '3.41.3 · HTML · Preview · Limited' in labels,labels
     assert '3.41.2 · HTML · Preview · Limited' in labels,labels
     cmp_labels=[label for label in labels if re.match(r'^3\.38\.[012] ·',label)]
     assert cmp_labels==[], 'Internal CMP dependency profiles must not be offered for new MAIN packages: '+repr(cmp_labels)
     assert '3.39.0 · Branding, tags & CMP · GAM only · Preview' in labels,labels
     metadata=data();assert metadata['currentRuntime']['version']==current,'New Previews cannot replace the stable default'
     for version,prebid,managed,publisher in [('3.41.4-preview.4',True,False,True),('3.41.4-preview.3',True,False,True),('3.41.4-preview.2',True,False,True),('3.41.4',True,False,True),('3.41.3',True,False,True),('3.41.2',True,False,True),('3.41.1',True,False,True),('3.41.0',True,False,True),('3.40.1',False,False,True),('3.40.0',False,False,True),('3.39.0',False,False,True)]:
      offered=next(item for item in metadata['runtimes'] if item['version']==version);pin=offered['pin'];caps=pin['capabilities']
      assert offered['channel']=='preview' and pin['runtimeId']=='ad-runtime-'+version and pin['runtimeVersion']==version
      assert 'consent-lifecycle' in caps and 'consent-readiness' in caps
      assert ('prebid-deals' in caps)==prebid and ('outstream-pilot' in caps)==prebid and ('bid-cache' in caps)==prebid
      assert ('managed-display' in caps)==managed and ('publisher-compatibility' in caps)==publisher
     assert next(item for item in metadata['runtimes'] if item['version']=='3.41.4-preview.3')['pin']['runtimeSha256']=='baf7b1723f8b736c0f5dacd7357975b4204eb0c218e0cbfdb8397b1ed2420c8a'
     assert next(item for item in metadata['runtimes'] if item['version']=='3.41.4-preview.4')['pin']['runtimeSha256']=='2e797e772b4d5f0077119a91a0fa408a534dc956353baa81079ef11340a786ba'
     assert next(item for item in metadata['runtimes'] if item['version']=='3.41.4-preview.2')['pin']['runtimeSha256']=='523d0a0d01a49df0679157499da773780fb17d416393e77b6ba6958db149169a'
     assert next(item for item in metadata['runtimes'] if item['version']=='3.41.4')['pin']['runtimeSha256']=='443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8'
     expect(panel).not_to_contain_text('revenue.preview');expect(panel).not_to_contain_text('tessera-revenue-preview')
    def choose(version):
     expect(selector).to_be_visible()
     options=selector.locator('option').evaluate_all('(items)=>items.map(item=>({label:item.textContent,value:item.value}))')
     option=runtime_option(options,version)
     selector.select_option(option['value'])
    try:
     page.goto(origin+'/',wait_until='domcontentloaded')
     expect(page.get_by_role('navigation',name='Configuration groups',exact=True)).to_be_visible()
     if scenario=='new':
      expect(panel.get_by_text('Loading script setup…',exact=True)).to_be_visible();screen('loading');assert len(pending)==1
      fulfill(pending.pop(),'Synthetic setup unavailable. Reload script setup and retry.')
      expect(panel.get_by_role('alert')).to_contain_text('Synthetic setup unavailable');assert data()['selected'] is None;screen('load-error')
      reload.click();expect(summary).to_contain_text(current);expect(summary).to_contain_text('Current version for new scripts');expect(upgrade).to_have_count(0);picker()
      history=panel.locator('details.script-history');history.locator('summary').click()
      expect(history.locator('article')).to_have_count(len({re.sub(r'-(?:tessera|revenue)\.preview\.\d+$','',row['version']) for row in data()['history']}));expect(history.locator('article').filter(has=page.locator('strong').filter(has_text=re.compile(r'^3\.16\.0 ·')))).to_have_count(1);expect(history).not_to_contain_text('revenue.preview');expect(history.get_by_role('button')).to_have_count(0);expect(history.locator('select,input')).to_have_count(0)
      screen('public-history')
      history.screenshot(path=str(out/f'new-public-history-details-{width}.png'))
      history.locator('summary').click();gam.check()
      expect(panel.get_by_text('Waits for your CMP decision',exact=False)).to_be_visible();expect(panel.get_by_text('No Prebid auction values are sent',exact=False)).to_be_visible()
      screen('offered-current')
      assert data()['selected'] is None,'Opening or editing setup silently selected a runtime'
      faults['failPost']=True;save.click();expect(panel.get_by_role('alert')).to_contain_text('Synthetic save unavailable');expect(save).to_be_disabled();expect(selector).to_be_disabled()
      assert data()['selected'] is None;screen('save-error');reload.click();expect(prebid).to_be_checked();gam.check();saved()
      state=data();assert state['selected']==state['currentRuntime']['pin'] and state['enablePrebid'] is False
      page.reload();expect(summary).to_contain_text(current);expect(summary).to_contain_text('Current version');expect(upgrade).to_have_count(0);expect(gam).to_be_checked();expect(save).to_be_disabled();picker();screen('saved-current')
      expect(selector.locator('option').filter(has_text='3.30.2')).to_contain_text('HTML · No GEO · Modular')
      prebid.check();choose('3.30.2');expect(summary).to_contain_text('HTML · No GEO · Modular')
      expect(selector.locator('option:checked')).to_have_text('3.30.2 · HTML · No GEO · Preview')
      expect(panel).to_contain_text('automatically omits code for unused formats')
      expect(panel).to_contain_text('currency module and an external exchange rate feed')
      expect(panel).not_to_contain_text('Country detection supplies')
      screen('modular-prebid');gam.check()
      expect(panel).to_contain_text('no extra scripts or currency feed')
      expect(panel).not_to_contain_text('external exchange rate feed')
      assert data()['selected']==state['selected']
      saved();page.reload();expect(summary).to_contain_text('3.30.2');expect(gam).to_be_checked()
      assert data()['selected']['runtimeVersion']=='3.30.2'
      screen('modular-gam-saved')
      choose('3.30.3');expect(summary).to_contain_text('HTML · No GEO · Modular')
      expect(panel).to_contain_text('no extra scripts or currency feed')
      saved();page.reload();expect(summary).to_contain_text('3.30.3');expect(gam).to_be_checked()
      assert data()['selected']['runtimeVersion']=='3.30.3'
      screen('modular-display-saved')
      expect(selector.locator('option').filter(has_text='3.30.4')).to_contain_text('React · HTML divs · GAM only · No GEO')
      prebid.check();choose('3.30.4');expect(save).to_be_disabled();expect(panel).to_contain_text('Switch to GAM / AdX only')
      expect(panel).not_to_contain_text('current-auction bid counts');expect(panel).not_to_contain_text('Use the supplied integration kit')
      gam.check();saved();page.reload();expect(gam).to_be_checked()
      expect(summary).to_contain_text('3.30.4 · React · HTML divs · GAM only · No GEO')
      expect(selector.locator('option:checked')).to_have_text('3.30.4 · React · HTML divs · Preview')
      expect(panel).to_contain_text('automatically detects');expect(panel).to_contain_text('refresh_policy=user_action')
      assert data()['selected']['runtimeVersion']=='3.30.4'
      screen('react-divs-gam-saved');choose('3.30.1')
      expect(summary).to_contain_text('HTML · No GEO');expect(panel).not_to_contain_text('automatically omits code')
      upgrade.click();expect(summary).to_contain_text(current)
      expect(panel).not_to_contain_text('skips country lookup')
      saved();page.reload();expect(summary).to_contain_text(current);expect(gam).to_be_checked()
      pin=state['selected'];prebid.check();saved();assert data()['selected']==pin and data()['enablePrebid'] is True
      page.reload();expect(prebid).to_be_checked();expect(summary).to_contain_text(current)
      faults['invalidCurrent']=True;page.reload();expect(panel.get_by_role('alert')).to_contain_text('The current script version is unavailable');expect(save).to_be_disabled();expect(selector).to_be_disabled();screen('invalid-current')
      reload.click();expect(panel.get_by_role('alert')).to_have_count(0);expect(summary).to_contain_text(current)
      # Exercise the new opt-in without changing a saved 3.40.0 or the default.
      old_pin=data()['selected']
      choose('3.40.0');expect(summary).to_contain_text('Revenue optimization')
      expect(summary).not_to_contain_text('Sticky timer fix')
      choose('3.40.1');expect(summary).to_contain_text('Sticky timer fix · GAM only · Preview')
      expect(prebid).to_be_checked();expect(save).to_be_disabled()
      expect(panel.get_by_text('Switch to GAM / AdX only before saving.',exact=False)).to_be_visible()
      gam.check();expect(save).to_be_enabled()
      expect(panel.get_by_text('the Sticky timer now counts only time in the foreground',exact=False)).to_be_visible()
      assert data()['selected']==old_pin
      screen('sticky-timer-preview')
      faults['failPost']=True;save.click()
      expect(panel.get_by_role('alert')).to_contain_text('Synthetic save unavailable')
      expect(selector).to_be_disabled();assert data()['selected']==old_pin
      reload.click();expect(summary).to_contain_text(current);expect(prebid).to_be_checked()
      choose('3.40.1');gam.check();saved()
      page.reload();expect(summary).to_contain_text('3.40.1');expect(gam).to_be_checked()
      assert data()['selected']['runtimeId']=='ad-runtime-3.40.1' and data()['currentRuntime']['version']==current
      screen('sticky-timer-saved')
      upgrade.click();prebid.check();saved()
      assert data()['selected']==old_pin and data()['enablePrebid'] is True
      # A synthetic metadata-only next stable release proves the UI sends allowPreview:false without a version literal.
      saved_pin=data()['selected'];faults['futureStable']=True;page.reload();choose('3.16.3');expect(summary).to_contain_text('3.16.3');faults['failPost']=True
      save.click();expect(panel.get_by_role('alert')).to_contain_text('Synthetic save unavailable');assert requests[-1]['body']['allowPreview'] is False;assert data()['selected']==saved_pin
      screen('future-stable-metadata');faults['futureStable']=False;reload.click();expect(summary).to_contain_text(current)
     elif scenario in ['legacy','preview']:
      old_pin=data()['selected'];old_version='3.10.0-tessera.preview.1' if scenario=='legacy' else '3.16.0-revenue.preview.3';old_label='3.10.0' if scenario=='legacy' else '3.16.0';assert old_pin['runtimeVersion']==old_version
      expect(summary).to_contain_text(old_label);expect(summary).to_contain_text('Saved version');expect(upgrade).to_be_visible();picker()
      gam.check();saved();assert data()['selected']==old_pin and data()['enablePrebid'] is False
      page.reload();expect(summary).to_contain_text(old_label);posts=len([r for r in requests if r['method']=='POST'])
      screen('saved-legacy')
      upgrade.click();expect(summary).to_contain_text(current);expect(summary).to_contain_text('Unsaved version change')
      assert len([r for r in requests if r['method']=='POST'])==posts and data()['selected']==old_pin
      prebid.check();gam.check();expect(summary).to_contain_text(current);screen('explicit-upgrade')
      concurrent=data();data(body={'action':'setup','revision':concurrent['revision'],'runtime':old_pin,'allowPreview':True,'enablePrebid':True})
      save.click();expect(panel.get_by_role('alert')).to_contain_text('Site settings changed');expect(save).to_be_disabled();expect(selector).to_be_disabled();expect(upgrade).to_have_count(0)
      assert data()['selected']==old_pin and data()['enablePrebid'] is True;screen('stale-save')
      reload.click();expect(summary).to_contain_text(old_label);expect(prebid).to_be_checked();upgrade.click();gam.check();saved()
      page.reload();expect(summary).to_contain_text(current);expect(upgrade).to_have_count(0);assert data()['selected']==data()['currentRuntime']['pin'];expect(gam).to_be_checked();screen('upgraded-saved')
     else:
      old_pin=data()['selected'];expect(summary).to_contain_text('3.14.0');expect(panel.get_by_text('Waits for your CMP decision',exact=False)).to_be_visible()
      gam.check();expect(panel.get_by_text('No Prebid auction values are sent',exact=False)).to_be_visible();saved();page.reload()
      expect(summary).to_contain_text('3.14.0');expect(gam).to_be_checked();assert data()['selected']==old_pin
      prebid.check();expect(panel.get_by_text('Also includes current-auction bid counts and timeout.',exact=False)).to_be_visible();screen('cmp-reporting')
      saved();original=data();choose('3.13.0');expect(summary).to_contain_text('Unsaved version change');assert data()['selected']==old_pin;screen('selected-supported-older')
      saved();page.reload();expect(summary).to_contain_text('3.13.0');assert data()['selected']['runtimeVersion']=='3.13.0'
      choose('3.16.0');saved();page.reload();expect(summary).to_contain_text('3.16.0');assert data()['selected']['runtimeVersion']=='3.16.0'
      choose(current);saved();page.reload();expect(summary).to_contain_text(current);updated=data();assert updated['enablePrebid']==original['enablePrebid'] and updated['positions']==original['positions'];assert updated['prebid']==original['prebid'];screen('selected-current-saved')
      # Continue through the real complete MAIN package writer and browser ZIP downloader.
      page.get_by_role('button',name='Generate and releases',exact=True).click()
      page.get_by_label('Version name',exact=True).fill('Existing setup, selected fixed script')
      page.get_by_role('button',name='Generate and save package',exact=True).click();expect(page.get_by_role('status').filter(has_text='Package saved')).to_be_visible()
      with page.expect_download() as downloaded:
       page.get_by_role('button',name='Download saved ZIP',exact=True).click()
      with zipfile.ZipFile(downloaded.value.path()) as archive:
       manifest=json.loads(archive.read('manifest.json'));config=json.loads(archive.read('config.json'))
       assert manifest['runtime']['runtimeVersion']==current and config['runtime']==manifest['runtime']
       assert archive.read('prebid.js')==(root/'vendor/prebid/tanjug-11.34.0/prebid.js').read_bytes()
      screen('generated-new-version');page.get_by_role('button',name='Configuration',exact=True).click()
      # MBA-424: explicit MAIN selection, persisted Preview and its actual saved reporting ZIP.
      choose('3.25.1');saved();page.reload();expect(summary).to_contain_text('3.25.1')
      assert data()['selected']['runtimeVersion']=='3.25.1'
      screen('reporting-preview-saved')
      page.get_by_role('button',name='Generate and releases',exact=True).click()
      page.get_by_label('Version name',exact=True).fill('New request reporting Preview')
      page.get_by_role('button',name='Generate and save package',exact=True).click();expect(page.get_by_role('status').filter(has_text='Package saved')).to_be_visible()
      reporting_release=page.locator('article.runtime-release').filter(has=page.get_by_text('New request reporting Preview',exact=True))
      expect(reporting_release).to_have_count(1)
      with page.expect_download() as downloaded:
       reporting_release.get_by_role('button',name='Download saved ZIP',exact=True).click()
      with zipfile.ZipFile(downloaded.value.path()) as archive:
       manifest=json.loads(archive.read('manifest.json'));contract=json.loads(archive.read('gam-reporting.json'))
       assert manifest['runtime']['runtimeVersion']=='3.25.1'
       assert contract['keys']['aq_bid_origin']['values']==['fresh','cached','none']
       assert contract['keys']['aq_first_request']['scope']=='page'
       assert contract['keys']['aq_consent_wait']['scope']=='page'
      screen('reporting-preview-package');page.get_by_role('button',name='Configuration',exact=True).click();prebid.check()
      panel.get_by_role('button',name='Open Prebid.js',exact=True).click();expect(page.get_by_role('heading',name='Prebid.js destination',exact=True)).to_be_visible()
     assert not errors,errors
     assert not any(r['path'].startswith('/test-api/') for r in requests)
     checks.append({'width':width,'scenario':scenario,'passed':True,'pageErrors':errors,'requests':requests,'externalRequests':0,'scope':'Actual MAIN ConfigPanel and authenticated Worker; local SQLite/fake R2'})
     print('PASS explicit script version choice and native setup recovery',scenario,width)
    except Exception:
     screen('failure');raise
    finally:
     page.close();process.stdin.close();process.wait(timeout=10)
 finally:browser.close()
(out/'result.json').write_text(json.dumps({'passed':True,'checks':checks},indent=2))
