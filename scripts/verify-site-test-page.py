"""CI browser regression: real compiled package, synthetic GPT, zero live ads."""
import base64
import hashlib
import json
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs,urlsplit
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).resolve().parent.parent
out=root/'.generated/test-page-evidence'
headers=json.loads((out/'headers.json').read_text())
mock=(root/'tests/runtime/mock-ad-libraries.js').read_text()
gpt='''(()=>{const pending=window.googletag.cmd.slice();window.__testOptions={allEmpty:true};
'''+mock+'''
googletag.apiReady=true;googletag.openConsole=()=>{window.__consoleOpened=true};
pending.forEach(fn=>fn());})();'''
results=[]
clipboard_fallback="Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('Fixture clipboard unavailable');}}})"
prerequisites_only="--consent-prerequisites-only" in sys.argv
manual_only="--manual-consent-only" in sys.argv
paths_only="--publisher-paths-only" in sys.argv
cmp_only="--cmp-startup-only" in sys.argv
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['SITE_TEST_PAGE_CHROMIUM']} if os.environ.get('SITE_TEST_PAGE_CHROMIUM') else {}))
 for width in (() if prerequisites_only or manual_only or paths_only or cmp_only else (1440,390)):
    context=browser.new_context(viewport={'width':width,'height':900})
    context.add_init_script(clipboard_fallback)
    context.add_cookies([{'name':'admin-fixture','value':'must-not-be-readable','url':'https://tessera.fixture.invalid'}])
    page=context.new_page();errors=[];external=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def route(r):
        if r.request.url=='https://tessera.fixture.invalid/test-page?googfc':
            r.fulfill(status=200,headers=headers,body=(out/'page.html').read_text())
        elif r.request.url=='https://securepubads.g.doubleclick.net/tag/js/gpt.js':
            external.append(r.request.url)
            r.fulfill(status=200,headers={'content-type':'application/javascript','access-control-allow-origin':'*'},body=gpt)
        else:
            raise AssertionError('Unexpected request: '+r.request.url)
    page.route('**/*',route)
    try:
     page.goto('https://tessera.fixture.invalid/test-page?googfc')
     assert page.locator('[data-metric="dom"]').inner_text()=='4 / 4'
     assert not external,'Scripts loaded without Start'
     assert page.evaluate('''()=>{try{document.cookie;return false}catch(e){return e.name==='SecurityError'}}''')
     assert page.evaluate('''()=>{try{localStorage.getItem('admin');return false}catch(e){return e.name==='SecurityError'}}''')
     page.get_by_role('button',name='Start test',exact=True).click()
     expect(page.locator('[data-metric="gpt"]')).to_have_text('4 / 4',timeout=15000)
     expect(page.locator('[data-asset="ads"]')).to_have_text('ads: ready')
     expect(page.locator('[data-consent]')).to_have_text('Consent diagnostics unavailable')
     assert len(external)==1
     assert page.locator('[data-metric="active"]').inner_text()==('4 / 4' if width>=1300 else '3 / 4')
     assert page.evaluate('__testAds.observations.requests.every(r=>r.path.startsWith("/123/test/"))')
     live=page.locator('[data-sticky-live="Sticky"]')
     expect(live).to_contain_text('Empty — OK for this test',timeout=15000)
     expect(live).to_contain_text('Hidden')
     expect(page.locator('body > #Sticky')).to_have_css('position','fixed')
     expect(page.locator('body > #Sticky')).to_have_css('bottom','0px')
     actual_before=page.locator('body > #Sticky').evaluate('(n)=>n.outerHTML')
     request_count=page.evaluate('__testAds.observations.requests.length')
     page.get_by_role('button',name='Show Sticky CSS preview',exact=True).click()
     preview=page.locator('[data-sticky-css-preview="Sticky"] #Sticky')
     expect(preview).to_have_css('position','fixed')
     expect(preview).to_have_css('visibility','visible')
     expect(preview).to_have_css('opacity','1')
     expect(preview).to_have_css('bottom','0px')
     expect(preview.locator('[data-preview-label]')).to_contain_text('970×90' if width>=1300 else '320×50')
     assert page.evaluate('document.querySelectorAll("#Sticky").length')==1
     assert page.locator('body > #Sticky').evaluate('(n)=>n.outerHTML')==actual_before
     assert page.evaluate('__testAds.observations.requests.length')==request_count
     page.evaluate('scrollTo(0,500)')
     assert abs(preview.evaluate('(n)=>innerHeight-n.getBoundingClientRect().bottom'))<1
     page.screenshot(path=str(out/('sticky-preview-desktop.png' if width>=1300 else 'sticky-preview-mobile.png')))
     page.get_by_role('button',name='Google Publisher Console',exact=True).click()
     assert page.evaluate('window.__consoleOpened')
     expect(page.locator('[data-sticky-css-preview]')).to_have_count(0)
     expect(page.locator('[data-sticky-before="Sticky"]')).to_contain_text('Hidden')
     # A real filled response exercises the archived runtime's visibility and close behavior.
     page.evaluate('''()=>{window.__testOptions.allEmpty=false;__testAds.service.refresh([__testAds.slots.find(s=>s.id==='Sticky')]);}''')
     expect(live).to_contain_text('Visible · Ad',timeout=10000)
     expect(page.locator('body > #Sticky')).to_have_css('opacity','1')
     page.evaluate('scrollTo(0,900)')
     assert abs(page.locator('body > #Sticky').evaluate('(n)=>innerHeight-n.getBoundingClientRect().bottom'))<1
     expect(page.get_by_role('button',name='Show Sticky CSS preview',exact=True)).to_be_disabled()
     # Simulate an external style change while opening the console; compare before/live,
     # without claiming that Google's current hosted UI performs this particular change.
     page.evaluate('''()=>{googletag.openConsole=(id)=>{window.__consoleSlot=id;const n=document.getElementById(id);n.style.top='0px';n.style.bottom='auto';};}''')
     page.get_by_role('button',name='Inspect Sticky in GAM',exact=True).click()
     assert page.evaluate('window.__consoleSlot')=='Sticky'
     expect(page.locator('[data-sticky-before="Sticky"]')).to_contain_text('bottom: 0px')
     expect(live).to_contain_text('top: 0px; bottom:')
     assert page.locator('body > #Sticky').evaluate('(n)=>n.getBoundingClientRect().top')==0
     page.evaluate('''()=>{const n=document.getElementById('Sticky');n.style.removeProperty('top');n.style.removeProperty('bottom');}''')
     expect(page.locator('body > #Sticky')).to_have_css('bottom','0px')
     page.locator('body > #Sticky #close_sticky_ad').click()
     expect(live).to_contain_text('Hidden · Ad',timeout=10000)
     page.evaluate('window.__testOptions.allEmpty=true')
     page.get_by_role('button',name='Scroll through positions',exact=True).click()
     lazy_row=page.locator('[data-rows] tr').filter(has=page.get_by_role('button',name='P1',exact=True))
     expect(lazy_row.locator('td').nth(4)).to_have_text('1',timeout=12000)
     page.get_by_role('button',name='Stop scrolling',exact=True).click()
     page.get_by_role('button',name='↑ Results',exact=True).click()
     page.get_by_role('button',name='Copy report',exact=True).click()
     page.locator('[data-report]').wait_for(state='visible')
     report=json.loads(page.locator('[data-report]').input_value())
     assert report['consent']=={'status':'unavailable','phase':None,'ready':None,'epoch':None}
     assert len(report['units'])==4
     assert all(u['slotCount']==1 and u['pathOk'] for u in report['units'])
     assert any(u['response']=='Empty — OK for this test' for u in report['units'])
     assert not report['cssPreviews']
     assert report['consoleSnapshot']['units'][0]['visible']
     assert report['consoleSnapshot']['units'][0]['layout']['bottom']=='0px'
     sticky=next(u for u in report['units'] if u['id']=='Sticky')
     assert not sticky['visible'] and not sticky['layout']['loaded']
     assert not report['errors'],report['errors']
     assert not errors,errors
     assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
     page.screenshot(path=str(out/('desktop.png' if width>=1300 else 'mobile.png')),full_page=True)
     results.append({'width':width,'passed':True,'interceptedGptRequests':len(external),'liveAdRequests':0,'report':report})
    except Exception:
     page.screenshot(path=str(out/('failure-'+str(width)+'.png')),full_page=True)
     print(json.dumps({'width':width,'pageErrors':errors,'scriptErrors':page.locator('[data-errors]').inner_text(),'summary':page.locator('[data-summary]').inner_text()}))
     raise
    context.close()
 # Use the actual compiled Worker response, including archived binding data and
 # the rebuilt browser bundle. Only synthetic GPT observations are changed.
 for width in (() if prerequisites_only or manual_only or cmp_only else (1440,390)):
  for kind in ('publisher-paths','legacy-root'):
   context=browser.new_context(viewport={'width':width,'height':900})
   context.add_init_script(clipboard_fallback)
   if kind=='publisher-paths':
    context.add_init_script("window.__tcfapi=(command,version,callback)=>{if(command==='addEventListener'||command==='getTCData')callback({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown',listenerId:1},true)}")
   page=context.new_page();errors=[];http=[];blocked=[]
   page.on('pageerror',lambda error:errors.append(str(error)))
   document_url='https://tessera.fixture.invalid/path-test'
   fixture=out/('publisher-paths.html' if kind=='publisher-paths' else 'page.html')
   path_gpt=gpt.replace('const pending=','const fixtureCMP=window.__tcfapi;const pending=').replace('googletag.apiReady=true;','if(fixtureCMP)window.__tcfapi=fixtureCMP;googletag.apiReady=true;')
   def route_paths(r):
    http.append(r.request.url)
    if r.request.url==document_url:r.fulfill(status=200,headers=headers,body=fixture.read_text())
    elif r.request.url=='https://securepubads.g.doubleclick.net/tag/js/gpt.js':r.fulfill(status=200,headers={'content-type':'application/javascript','access-control-allow-origin':'*'},body=path_gpt)
    else:blocked.append(r.request.url);r.abort('blockedbyclient')
   context.route('**/*',route_paths)
   def path_row(id):return page.locator('[data-rows] tr').filter(has=page.get_by_role('button',name=id,exact=True))
   def path_report():
    page.locator('[data-action="copy"]').focus();page.keyboard.press('Enter')
    field=page.locator('[data-report]');expect(field).to_be_visible()
    return json.loads(field.input_value())
   def refresh_paths():page.evaluate("dispatchEvent(new Event('resize'))")
   try:
    page.goto(document_url)
    model=page.locator('[data-test-model]').evaluate('(n)=>JSON.parse(n.textContent)');count=len(model['units'])
    expected={u['id']:u['expectedGamPath']for u in model['units']}
    if kind=='publisher-paths':
     assert expected=={'Billboard':'/34670701/novosti.rs/Billboard','Adhesion':'/34670701/novosti.rs/Sticky','Citulje_P1':'/34670701/citulje.novosti.rs/P1'}
    else:assert all(path==model['adUnitPath']+id for id,path in expected.items())
    for id in expected:expect(path_row(id).locator('td').nth(2)).to_have_text('Waiting for GPT')
    assert len(http)==1,'Saved scripts must not run before Start'
    page.get_by_role('button',name='Start test',exact=True).click()
    expect(page.locator('[data-metric="gpt"]')).to_have_text(f'{count} / {count}',timeout=15000)
    for id,path in expected.items():
     cell=path_row(id).locator('td').nth(2);expect(cell).to_have_text('Registered')
     expect(cell).to_have_attribute('title',f'Expected GAM path: {path}\nObserved GAM path: {path}')
    correct=path_report();assert all(u['pathOk']and u['path']==u['expectedGamPath']==expected[u['id']]for u in correct['units'])
    # Freeze timer-driven runtime scans after real initialization. Resizing now
    # refreshes the diagnostic table synchronously without replacing SDK slots.
    page.clock.install()
    if kind=='publisher-paths':
     expect(page.locator('[data-summary]')).to_contain_text('waiting for a CMP decision')
     assert not page.evaluate('__testAds.observations.requests.length')
     page.evaluate("()=>{for(const s of __testAds.slots)s.__savedPath=s.getAdUnitPath;for(const id of ['Adhesion','Citulje_P1'])__testAds.slots.find(s=>s.id===id).getAdUnitPath=()=>'/34670701/novosti.rs/'+id;}");refresh_paths()
     for id in ('Adhesion','Citulje_P1'):
      cell=path_row(id).locator('td').nth(2);expect(cell).to_have_text('Wrong GAM path')
      expect(cell).to_have_attribute('title',f'Expected GAM path: {expected[id]}\nObserved GAM path: /34670701/novosti.rs/{id}')
     expect(page.locator('[data-metric="gpt"]')).to_have_text('1 / 3')
     wrong=path_report();assert all(not u['pathOk']for u in wrong['units']if u['id']!='Billboard')
     page.evaluate("()=>{for(const s of __testAds.slots)s.getAdUnitPath=s.__savedPath;window.__pathBaseSlots=__testAds.slots.slice();window.__pathGetSlots=__testAds.service.getSlots;window.__extraPathSlot=googletag.defineSlot('/34670701/novosti.rs/Adhesion',[[320,50]],'Adhesion');}")
     duplicate_states=[]
     for reverse in (False,True):
      page.evaluate("reverse=>{__testAds.service.getSlots=()=>reverse?[__extraPathSlot,...__pathBaseSlots]:[...__pathBaseSlots,__extraPathSlot]}",reverse);refresh_paths()
      expect(path_row('Adhesion').locator('td').nth(2)).to_have_text('Duplicate slot')
      duplicate=next(u for u in path_report()['units']if u['id']=='Adhesion');assert duplicate['slotCount']==2 and duplicate['pathOk']is(not reverse)
      duplicate_states.append(duplicate)
     page.evaluate("()=>{googletag.destroySlots([__extraPathSlot]);__testAds.service.getSlots=()=>__pathBaseSlots.filter(s=>s.id!=='Citulje_P1')}");refresh_paths()
     cell=path_row('Citulje_P1').locator('td').nth(2);expect(cell).to_have_text('Waiting')
     expect(cell).to_have_attribute('title',f"Expected GAM path: {expected['Citulje_P1']}\nObserved GAM path: Not registered")
     waiting=next(u for u in path_report()['units']if u['id']=='Citulje_P1');assert waiting['slotCount']==0 and waiting['path']is None and not waiting['pathOk']
     page.evaluate('__testAds.service.getSlots=__pathGetSlots');refresh_paths()
     expect(page.locator('[data-metric="gpt"]')).to_have_text('3 / 3')
     expect(page.locator('[data-summary]')).to_contain_text('Registered positions do not confirm consent')
     assert not page.evaluate('__testAds.observations.requests.length')
    else:
     id=model['units'][0]['id']
     page.evaluate("id=>{const e=document.createElement('div');e.id=id;e.className='wrapperAd';e.dataset.pathDuplicate='';document.body.appendChild(e)}",id);refresh_paths()
     expect(path_row(id).locator('td').nth(1)).to_have_text('Duplicate ID')
     expect(path_row(id).locator('td').nth(2)).to_have_text('Registered')
     assert 'All 'not in page.locator('[data-summary]').inner_text()
     page.evaluate("document.querySelector('[data-path-duplicate]').remove()");refresh_paths()
    final=path_report();assert all(u['pathOk']and u['slotCount']==1 for u in final['units'])
    assert not errors and not blocked and not final['errors'],(errors,blocked,final['errors'])
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    page.screenshot(path=str(out/f'publisher-paths-{kind}-{width}.png'),full_page=True)
    results.append({'scenario':'saved-publisher-paths','kind':kind,'width':width,'passed':True,'expectedPaths':expected,'correct':correct,'wrong':wrong if kind=='publisher-paths'else None,'duplicates':duplicate_states if kind=='publisher-paths'else [],'waiting':waiting if kind=='publisher-paths'else None,'final':final,'savedAdsSha256':hashlib.sha256(base64.b64decode(model['assets']['ads'])).hexdigest(),'httpRequests':http,'networkPassThrough':0,'liveAdRequests':0})
   except Exception:
    page.screenshot(path=str(out/f'failure-publisher-paths-{kind}-{width}.png'),full_page=True)
    print(json.dumps({'kind':kind,'width':width,'errors':errors,'blocked':blocked,'summary':page.locator('[data-summary]').inner_text()}));raise
   finally:context.close()
 # Consent UI uses the unchanged 3.14 GAM-only archive from the compiled Worker.
 # The existing generic GPT double includes a CMP; remove that synthetic CMP
 # synchronously, before queued callbacks, so missing really means missing.
 consent_gpt=gpt.replace('const pending=','const fixtureCMP=window.__tcfapi;const pending=').replace(
    'googletag.apiReady=true;',
    "if(fixtureCMP)window.__tcfapi=fixtureCMP;else delete window.__tcfapi;googletag.apiReady=true;")
 for width in (() if manual_only or paths_only or cmp_only else (1440,390)):
  for scenario in (('prebid-error','prebid-timeout') if prerequisites_only else ('missing-late-decision','script-error','gpt-error','prebid-error','prebid-timeout')):
   context=browser.new_context(viewport={'width':width,'height':900})
   context.add_init_script(clipboard_fallback)
   page=context.new_page();errors=[];external=[];fail_gpt=[scenario=='gpt-error'];consent_evidence={}
   page.on('pageerror',lambda error:errors.append(str(error)))
   def route_consent(r):
    if r.request.url=='https://tessera.fixture.invalid/consent-test':
     r.fulfill(status=200,headers=headers,body=(out/('readiness-prebid.html' if scenario.startswith('prebid-') else 'readiness.html')).read_text())
    elif r.request.url=='https://securepubads.g.doubleclick.net/tag/js/gpt.js':
     external.append(r.request.url)
     if fail_gpt[0]:
      fail_gpt[0]=False
      r.abort('failed')
     else:
      r.fulfill(status=200,headers={'content-type':'application/javascript','access-control-allow-origin':'*'},body=consent_gpt)
    else:
     r.abort('blockedbyclient')
     raise AssertionError('Unexpected consent fixture request: '+r.request.url)
   page.route('**/*',route_consent)
   def copy_report():
    button=page.get_by_role('button',name='Copy report',exact=True)
    if not button.count(): button=page.get_by_role('button',name='Copy selected report (Ctrl/Cmd+C)',exact=True)
    button.focus();page.keyboard.press('Enter')
    field=page.locator('[data-report]');expect(field).to_be_visible();expect(field).to_be_focused()
    return json.loads(field.input_value())
   try:
    page.goto('https://tessera.fixture.invalid/consent-test')
    expect(page.locator('[data-consent]')).to_be_hidden()
    if scenario in ('script-error','prebid-error'):
     # Browser-only fault injection; do not alter the archived script or CSP.
     page.evaluate('''()=>{const append=Element.prototype.appendChild;Element.prototype.appendChild=function(n){
       if(n.tagName==='SCRIPT' && n.src.startsWith('data:application/javascript;')){queueMicrotask(()=>n.onerror(new Event('error')));return n;}
       return append.call(this,n);};}''')
    if scenario=='prebid-timeout':
     page.clock.install()
     page.evaluate('''()=>{const append=Element.prototype.appendChild;Element.prototype.appendChild=function(n){
       if(n.tagName==='SCRIPT' && n.src.startsWith('data:application/javascript;'))return n;
       return append.call(this,n);};}''')
    if scenario=='missing-late-decision':
     page.evaluate('''()=>{const append=Element.prototype.appendChild;Element.prototype.appendChild=function(n){
       if(n.tagName==='SCRIPT' && n.src.startsWith('data:application/javascript;')){window.__releaseScript=()=>append.call(this,n);return n;}
       return append.call(this,n);};}''')
    start=page.get_by_role('button',name='Start test',exact=True)
    start.focus();page.keyboard.press('Enter')
    if scenario=='prebid-timeout':
     expect(page.locator('[data-asset="prebid"]')).to_have_text('prebid: loading')
     expect(page.locator('[data-consent]')).to_have_text('Checking consent status')
     page.clock.fast_forward(21000)
    if scenario=='missing-late-decision':
     expect(page.locator('[data-consent]')).to_have_text('Checking consent status')
     assert not external
     page.screenshot(path=str(out/f'consent-loading-{width}.png'),full_page=True)
     page.evaluate('window.__releaseScript()')
    if scenario!='missing-late-decision':
     expect(page.locator('[data-summary]')).to_contain_text('A required script failed to load',timeout=10000)
     report=copy_report();assert report['errors']
     failed_asset='prebid' if scenario.startswith('prebid-') else 'ads' if scenario=='script-error' else 'gpt'
     assert report['assets'][failed_asset]=='failed'
     if scenario.startswith('prebid-'):
      assert report['assets']['ads']=='not started' and report['assets']['gpt']=='not started'
      assert report['consent']=={'status':'unavailable','phase':None,'ready':None,'epoch':None}
      expect(page.locator('[data-consent]')).to_have_text('Consent diagnostics unavailable')
      expect(page.locator('[data-consent-detail]')).to_contain_text('Prebid could not load')
      assert not external
      consent_evidence['failedPrerequisite']={'assets':report['assets'],'consent':report['consent']}
     elif scenario=='gpt-error':
      assert report['consent']['status']=='available' and report['consent']['phase']=='cmp-missing'
     if scenario in ('script-error','prebid-error'): assert report['consent']['status']=='unavailable'
     assert not page.evaluate('window.__testAds?.observations.requests.length || 0')
     page.screenshot(path=str(out/f'consent-{scenario}-{width}.png'),full_page=True)
     restart=page.get_by_role('button',name='Restart test',exact=True)
     restart.focus();page.keyboard.press('Enter')
     expect(page.get_by_role('button',name='Start test',exact=True)).to_be_enabled()
     expect(page.locator('[data-errors]')).to_have_text('No errors recorded.')
     page.get_by_role('button',name='Start test',exact=True).click()
    expect(page.locator('[data-asset="gpt"]')).to_have_text('gpt: ready',timeout=10000)
    expect(page.locator('[data-consent]')).to_have_text('Waiting for publisher consent',timeout=10000)
    expect(page.locator('[data-consent-detail]')).to_contain_text('does not load the publisher CMP')
    assert page.evaluate('typeof window.__tcfapi')=='undefined'
    if scenario.startswith('prebid-'):
     expect(page.locator('[data-asset="prebid"]')).to_have_text('prebid: ready')
     assert page.evaluate('window.__fixturePrebidLoaded')
     recovered=copy_report()
     assert recovered['consent']=={'status':'available','phase':'cmp-missing','ready':False,'epoch':0}
     assert not recovered['errors']
     consent_evidence['afterRestart']={'assets':recovered['assets'],'consent':recovered['consent']}
    assert not page.evaluate('__testAds.observations.requests.length')
    assert 'All ' not in page.locator('[data-summary]').inner_text()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
    if scenario=='missing-late-decision':
     page.clock.install();page.clock.fast_forward(33000)
     assert not page.evaluate('__testAds.observations.requests.length')
     report=copy_report()
     assert report['consent']=={'status':'available','phase':'cmp-missing','ready':False,'epoch':0}
     consent_evidence['missingAfter33Seconds']={'consent':report['consent'],'dispatches':page.evaluate('__testAds.observations.requests.length')}
     page.screenshot(path=str(out/f'consent-missing-{width}.png'),full_page=True)
     page.evaluate('''()=>{window.__fixtureCmpListeners=[];window.__tcfapi=(command,version,callback)=>{
       if(command==='addEventListener'){window.__fixtureCmpListeners.push(callback);callback({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown',listenerId:1},true);}
     };}''')
     page.clock.fast_forward(1500)
     expect(page.locator('[data-consent]')).to_have_text('Waiting for user decision')
     assert not page.evaluate('__testAds.observations.requests.length')
     page.screenshot(path=str(out/f'consent-user-decision-{width}.png'),full_page=True)
     # A valid rejection is deliberately used: ready must never mean accepted.
     page.evaluate('''()=>{for(const callback of window.__fixtureCmpListeners)callback({gdprApplies:true,cmpStatus:'loaded',eventStatus:'useractioncomplete',tcString:'synthetic-decision-no-real-user',purpose:{consents:{}},vendor:{consents:{}},listenerId:1},true);}''')
     page.clock.fast_forward(2000)
     expect(page.locator('[data-consent]')).to_have_text('CMP decision ready')
     expect(page.locator('[data-consent-detail]')).to_contain_text('can include rejection')
     assert 'Consent accepted' not in page.locator('body').inner_text()
     assert page.evaluate('__testAds.observations.requests.length')>0
     # Export an allowlist even if a future runtime exposes more fields.
     page.evaluate('''()=>{const snapshot=window.__tesseraReadiness.snapshot;window.__tesseraReadiness.snapshot=()=>{
       const state=snapshot();state.consent.tcString='private-tc';state.consent.vendor={consents:{1:true}};state.events=[{identity:'private-id'}];return state;};}''')
     report=copy_report();assert report['consent']=={'status':'available','phase':'decision-ready','ready':True,'epoch':1}
     consent_evidence['lateDecision']={'consent':report['consent'],'dispatches':page.evaluate('__testAds.observations.requests.length')}
     assert all(value not in json.dumps(report) for value in ('private-tc','private-id','tcString','synthetic-decision-no-real-user','vendor'))
     page.screenshot(path=str(out/f'consent-ready-{width}.png'),full_page=True)
     # Diagnostics fail closed in the UI and can recover without a page reload.
     page.evaluate('''()=>{window.__savedSnapshot=window.__tesseraReadiness.snapshot;window.__tesseraReadiness.snapshot=()=>{throw Error('private-error');};}''')
     page.clock.fast_forward(1000)
     expect(page.locator('[data-consent]')).to_have_text('Consent diagnostics unavailable')
     assert copy_report()['consent']['ready'] is None
     page.evaluate('window.__tesseraReadiness.snapshot=window.__savedSnapshot')
     page.clock.fast_forward(1000)
     expect(page.locator('[data-consent]')).to_have_text('CMP decision ready')
    assert not errors,errors
    results.append({'width':width,'scenario':scenario,'passed':True,'liveAdRequests':0,'interceptedGptRequests':len(external),'consentEvidence':consent_evidence})
   except Exception:
    page.screenshot(path=str(out/f'failure-consent-{scenario}-{width}.png'),full_page=True)
    print(json.dumps({'scenario':scenario,'width':width,'errors':errors,'summary':page.locator('[data-summary]').inner_text()}))
    raise
   finally:
    context.close()
 if not prerequisites_only and not paths_only and not cmp_only:
  # Unmodified native GPT proves serialized paths/sizes. Every HTTP exchange is
  # fulfilled locally or aborted; no Google, bidder or publisher writes occur.
  pin_dir=root/'vendor/gpt/m202611120201'
  pin=json.loads((pin_dir/'manifest.json').read_text());native_gpt={}
  for entry in pin['files']:
   data=(pin_dir/entry['file']).read_bytes()
   assert hashlib.sha256(data).hexdigest()==entry['sha256']
   native_gpt[entry['url']]=data
  def decode_wire(url):
   q=parse_qs(urlsplit(url).query,keep_blank_values=True)
   ids=q.get('dids',[''])[0].split('~');parts=q['iu_parts'][0].split(',')
   paths=['/'+'/'.join(parts[int(index)] for index in value.split('/') if index) for value in q['enc_prev_ius'][0].split(',')]
   sizes=[sorted(value.split('|')) for value in q['prev_iu_szs'][0].split(',')]
   assert len(ids)==len(paths)==len(sizes)
   return {'query':q,'slots':[{'id':id,'path':path,'sizes':size} for id,path,size in zip(ids,paths,sizes)]}
  for width in (1440,390):
   for kind,checked in [('legacy',False),('legacy',True),('managed',False),('managed',True),('prebid-error',True)]:
    managed_case=kind=='managed';failure_case=kind=='prebid-error'
    fixture=root/'.generated/managed-test-page-evidence/page.html' if managed_case else out/('readiness-prebid.html' if failure_case else 'readiness.html')
    document_url='https://tessera.fixture.invalid'+('/test-api/site-test-page/builtin-draft-'+'b'*64 if managed_case else '/api/publishers/saved-fixture/builtin-releases/builtin-release-'+'a'*64+'/test-page')
    context=browser.new_context(viewport={'width':width,'height':900})
    context.add_init_script(clipboard_fallback)
    page=context.new_page();errors=[];wire=[];http=[];blocked=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    def route_manual(r):
     url=r.request.url;http.append(url)
     if url==document_url:r.fulfill(status=200,headers=headers,body=fixture.read_text())
     elif url in native_gpt:r.fulfill(status=200,headers={'content-type':'application/javascript','access-control-allow-origin':'*'},body=native_gpt[url])
     elif '/gampad/ads?' in url:wire.append(decode_wire(url));r.fulfill(status=204,body='')
     else:blocked.append(url);r.abort('blockedbyclient')
    context.route('**/*',route_manual)
    def manual_report():
     page.locator('[data-action="copy"]').focus();page.keyboard.press('Enter')
     field=page.locator('[data-report]');expect(field).to_be_visible()
     return json.loads(field.input_value())
    def assert_override(report,active,requested):
     assert report['manualTestConsent']=={'requested':requested,'active':active,'mode':'test-page-only-override' if active else 'publisher-cmp','synthetic':active,'publisherConsentVerified':False}
    try:
     page.goto(document_url)
     model=page.locator('[data-test-model]').evaluate('(node)=>JSON.parse(node.textContent)')
     choice=page.get_by_role('checkbox',name='Skip CMP check for this test',exact=True)
     expect(choice).not_to_be_checked();expect(choice).to_be_enabled()
     expect(page.locator('[data-manual-consent-warning]')).to_be_hidden()
     assert page.evaluate('origin')=='null' and page.evaluate('typeof __tcfapi')=='undefined'
     assert len(http)==1 and not wire
     if checked:
      choice.focus();page.keyboard.press('Space');expect(choice).to_be_checked()
     assert_override(manual_report(),False,False)
     # Observe the handoff before the very first saved dependency is appended.
     page.evaluate('''failure=>{const append=Element.prototype.appendChild;window.__beforeSavedAssets=[];
      Element.prototype.appendChild=function(node){if(node.tagName==='SCRIPT'&&node.src.startsWith('data:application/javascript;')){
       window.__beforeSavedAssets.push(typeof window.__tcfapi==='function');
       if(failure){queueMicrotask(()=>node.onerror(new Event('error')));return node;}}
       return append.call(this,node);};}''',failure_case)
     page.get_by_role('button',name='Start test',exact=True).focus();page.keyboard.press('Enter')
     expect(choice).to_be_disabled()
     if failure_case:
      expect(page.locator('[data-asset="prebid"]')).to_have_text('prebid: failed')
      expect(page.locator('[data-consent]')).to_have_text('Consent diagnostics unavailable')
      expect(page.locator('[data-consent-detail]')).to_contain_text('Prebid could not load')
      report=manual_report();assert_override(report,True,True)
      assert report['assets']['ads']==report['assets']['gpt']=='not started'
      assert page.evaluate('__beforeSavedAssets')==[True] and len(http)==1 and not wire
     else:
      expect(page.locator('[data-asset="gpt"]')).to_have_text('gpt: ready',timeout=15000)
      assert all(value==checked for value in page.evaluate('__beforeSavedAssets'))
      if managed_case:
       expect(page.locator('[data-consent]')).to_have_text('Waiting for business signals')
       expect(page.locator('[data-managed-ready]')).not_to_be_checked()
       assert page.evaluate('adRuntime.inspect().totals.requests')==0 and not wire
       page.locator('[data-managed-ready]').check()
       page.get_by_role('button',name='Apply test signals',exact=True).click()
      if checked:
       expect(page.locator('[data-consent]')).to_have_text('Managed display test ready' if managed_case else 'Synthetic CMP test status',timeout=15000)
       active=[]
       for unit in model['units']:
        rules=sorted(model['maps'][unit['sizeMapName']],key=lambda row:(row['viewport'][0],row['viewport'][1]),reverse=True)
        sizes=next((rule['sizes'] for rule in rules if width>=rule['viewport'][0] and 900>=rule['viewport'][1]),[])
        if not sizes:continue
        active.append({'id':unit['id'],'path':model['adUnitPath']+unit['id'],'sizes':sorted('x'.join(map(str,size)) for size in sizes)})
        if not unit['sticky']:page.locator('[id="'+unit['id']+'"]').scroll_into_view_if_needed()
        page.wait_for_timeout(500)
       expect(page.locator('[data-metric="requests"]')).to_have_text(str(len(active))+' / '+str(len(active)),timeout=15000)
       observed=[slot for request in wire for slot in request['slots']]
       assert observed and {slot['id'] for slot in observed}=={slot['id'] for slot in active},(active,wire)
       assert all(slot in active for slot in observed),(active,wire)
       report=manual_report();assert_override(report,True,True)
       assert 'CMP decision ready' not in page.locator('[data-consent]').inner_text()
      else:
       expect(page.locator('[data-consent]')).to_have_text('Waiting for publisher consent',timeout=15000)
       page.clock.install();page.clock.fast_forward(33000)
       assert not wire and page.evaluate('typeof __tcfapi')=='undefined'
       report=manual_report();assert_override(report,False,False)
       if managed_case:assert report['managed']['phase']=='cmp-missing'
       else:assert report['consent']=={'status':'available','phase':'cmp-missing','ready':False,'epoch':0}
     warning=page.locator('[data-manual-consent-warning]')
     if checked:
      expect(warning).to_be_visible();expect(warning).to_contain_text('not publisher consent')
      page.locator('[data-action="top"]').focus();page.keyboard.press('Enter')
     else:expect(warning).to_be_hidden()
     assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
     page.screenshot(path=str(out/f'manual-{kind}-{checked}-{width}.png'),full_page=True)
     result={'kind':kind,'checked':checked,'width':width,'passed':True,'browserVersion':browser.version,'savedAdsSha256':hashlib.sha256(base64.b64decode(model['assets']['ads'])).hexdigest(),'report':report,'wire':wire[:],'httpRequests':http[:],'blockedRequests':blocked[:],'networkPassThrough':0,'liveAdRequests':0,'gptPin':pin}
     if checked:
      page.get_by_role('button',name='Restart test',exact=True).focus();page.keyboard.press('Enter')
      expect(page.get_by_role('button',name='Start test',exact=True)).to_be_enabled()
      expect(choice).not_to_be_checked();expect(choice).to_be_enabled()
      expect(warning).to_be_hidden();assert page.evaluate('typeof __tcfapi')=='undefined'
      assert_override(manual_report(),False,False)
      result['restartReset']=True
     assert not errors,errors
     results.append(result)
    except Exception:
     page.screenshot(path=str(out/f'failure-manual-{kind}-{checked}-{width}.png'),full_page=True)
     print(json.dumps({'kind':kind,'checked':checked,'width':width,'errors':errors,'wire':wire,'summary':page.locator('[data-summary]').inner_text(),'scriptErrors':page.locator('[data-errors]').inner_text()}))
     raise
    finally:context.close()
 if cmp_only or not (prerequisites_only or manual_only or paths_only):
  # Actual compiled saved-package HTML, with the original wrapper bytes. SDKs
  # are local doubles; this proves prerequisite order and fail-closed loading,
  # not native consent processing or publisher ad delivery.
  for width in (1440,390):
   for name in ('cmp-gam','cmp-managed','cmp-static','readiness-prebid'):
    for fail_prebid in ((False,) if name=='cmp-gam' else (False,True)):
     context=browser.new_context(viewport={'width':width,'height':900})
     context.add_init_script('''window.__cmpStartupOrder=[];window.__fixtureStartupApi=(command,version,callback)=>{
       if(command==='addEventListener'||command==='getTCData')callback({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown',listenerId:1},true);
       else if(command==='ping')callback({cmpStatus:'loaded',cmpLoaded:true,apiVersion:'2.2'},true);else callback(true);
      };window.__tcfapi=window.__fixtureStartupApi;''')
     context.add_init_script('''(()=>{const append=HTMLHeadElement.prototype.appendChild;HTMLHeadElement.prototype.appendChild=function(tag){
       if(tag.tagName==='SCRIPT'){
        const source=tag.src||'',model=JSON.parse(document.querySelector('[data-test-model]').textContent);
        const kind=source==='data:application/javascript;base64,'+model.assets.ads?'wrapper':source==='data:application/javascript;base64,'+model.assets.prebid?'prebid':source.includes('/tag/js/gpt.js')?'gpt':null;
        if(kind)window.__cmpStartupOrder.push(kind);
        if(kind==='prebid'&&window.__failStartupPrebid){setTimeout(()=>tag.onerror(new Event('error')),0);return tag;}
       }return append.call(this,tag);};})();''')
     page=context.new_page();errors=[];external=[]
     page.on('pageerror',lambda error:errors.append(str(error)))
     document_url='https://tessera.fixture.invalid/cmp-startup-test'
     def startup_route(request):
      if request.request.url==document_url:request.fulfill(status=200,headers=headers,body=(out/(name+'.html')).read_text())
      elif request.request.url=='https://securepubads.g.doubleclick.net/tag/js/gpt.js':
       external.append(request.request.url)
       request.fulfill(status=200,headers={'content-type':'application/javascript','access-control-allow-origin':'*'},body=consent_gpt)
      else:request.abort('blockedbyclient')
     page.route('**/*',startup_route)
     try:
      page.goto(document_url);page.evaluate('value=>window.__failStartupPrebid=value',fail_prebid)
      assert page.evaluate('__cmpStartupOrder')==[]
      page.get_by_role('button',name='Start test',exact=True).click()
      if fail_prebid:
       expect(page.locator('[data-asset="prebid"]')).to_have_text('prebid: failed')
       page.wait_for_timeout(100)
       expected=['prebid'] if name=='readiness-prebid' else ['wrapper','prebid']
       assert not external and page.evaluate('__cmpStartupOrder')==expected
       assert page.evaluate('typeof window.__fixturePrebidLoaded')=='undefined'
      else:
       page.wait_for_function("()=>window.__cmpStartupOrder.includes('gpt')&&googletag.apiReady===true")
       expected=['prebid','wrapper','gpt'] if name=='readiness-prebid' else ['wrapper','gpt'] if name=='cmp-gam' else ['wrapper','prebid','gpt']
       assert page.evaluate('__cmpStartupOrder')==expected
       assert page.evaluate('window.__tcfapi===window.__fixtureStartupApi')
       assert page.evaluate('__testAds.observations.requests.length')==0,'A visible user decision must not dispatch an ad'
       if name.startswith('cmp-'):assert page.evaluate('!!window.__AD_CMP&&window.__AD_CMP.snapshot().ready===false')
      assert not errors,errors
      results.append({'scenario':'saved-cmp-startup','archive':name,'width':width,'prebidFailure':fail_prebid,'order':expected,'passed':True,'networkPassThrough':0,'liveAdRequests':0})
     finally:context.close()
 browser.close()
(out/('startup-result.json' if cmp_only else 'paths-result.json' if paths_only else 'prerequisite-result.json' if prerequisites_only else 'manual-result.json' if manual_only else 'result.json')).write_text(json.dumps(results,indent=2))
print('PASS CMP wrapper-first saved HTML startup, legacy order and Prebid failure at 1440/390; zero live ads' if cmp_only else 'PASS saved publisher paths, legacy fallback, true mismatches, duplicate/waiting precedence at 1440/390; zero live ads' if paths_only else 'PASS Prebid prerequisite error/timeout/restart at 1440/390; zero live ads' if prerequisites_only else 'PASS isolated HTML tester at 1440/390; manual override, native pinned GAM wire, explicit managed signals and restart/error state; zero live ads')
