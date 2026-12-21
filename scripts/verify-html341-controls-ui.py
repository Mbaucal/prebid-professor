"""Minified React and actual controls HTTP/SQLite with a development catalog.

Only intent editing/preservation and UI recovery are qualified here. No source,
native SDK, auction or hosted/runtime readiness claim is made.
"""
import base64
import json
import os
import subprocess
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'.generated/html341-controls-ui'
OUT.mkdir(parents=True,exist_ok=True)
checks,errors,external=[],[],[]
def check(name,condition=True):
    assert condition,name
    checks.append(name)

with sync_playwright() as playwright:
    launch={'headless':True,'args':['--no-sandbox','--disable-dev-shm-usage']}
    if os.environ.get('CHROMIUM_PATH'):launch['executable_path']=os.environ['CHROMIUM_PATH']
    browser=playwright.chromium.launch(**launch)
    browser_version=browser.version
    for width in [1440,390]:
        for mode in ['off','pending-on','absent-feedback','invalid-feedback']:
            command=['node','--experimental-strip-types','scripts/html341-controls-ui-fixture.mjs']
            if mode!='off':command.append('--'+mode)
            proc=subprocess.Popen(command,cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
            fixture=json.loads(proc.stdout.readline());assert fixture['ready']
            origin,base=fixture['origin'],fixture['base']
            page=browser.new_page(viewport={'width':width,'height':1000})
            page.on('pageerror',lambda error:errors.append(str(error)))
            held,puts=[],[]
            flags={'holdGet':True,'holdPut':False,'failPut':False}
            def send(path,method='GET',body=None):
                proc.stdin.write(json.dumps({'path':path,'method':method,'body':body})+'\n');proc.stdin.flush()
                value=json.loads(proc.stdout.readline());assert 'error' not in value,value
                return value
            def fulfill(route,value):
                route.fulfill(status=value['status'],headers=value['headers'],body=base64.b64decode(value['body']))
            def route_request(route):
                req,url=route.request,urlsplit(route.request.url)
                if url.netloc!=urlsplit(origin).netloc:
                    external.append(req.url);route.abort();return
                if url.path==base and req.method=='GET' and flags['holdGet']:
                    flags['holdGet']=False;held.append(route);return
                if url.path==base and req.method=='PUT':
                    puts.append(json.loads(req.post_data))
                    if flags['failPut']:
                        flags['failPut']=False
                        route.fulfill(status=503,content_type='application/json',body=json.dumps({'error':'Synthetic save unavailable. Retry.'}));return
                    if flags['holdPut']:
                        flags['holdPut']=False;held.append(route);return
                fulfill(route,send(url.path,req.method,req.post_data))
            def state():
                value=send('/__fixture/config');assert value['status']==200
                return json.loads(base64.b64decode(value['body']))
            def capture(name,locator=None):
                check(f'{width} {mode} {name} no horizontal overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
                if locator is None:page.screenshot(path=str(OUT/f'{name}-{mode}-{width}.png'))
                else:locator.screenshot(path=str(OUT/f'{name}-{mode}-{width}.png'))
            page.route('**/*',route_request)
            try:
                page.goto(origin+'/',wait_until='domcontentloaded')
                expect(page.get_by_text('Loading runtime controls…',exact=True)).to_be_visible()
                capture('loading');assert len(held)==1
                fulfill(held.pop(),send(base))
                keyword=page.locator('.runtime-keyword-gate')
                feedback=page.locator('article').filter(has=page.get_by_role('heading',name='Bid viewability feedback',exact=True))
                dynamic=page.locator('.runtime-dynamic-floors')
                save=page.get_by_role('button',name='Save runtime controls',exact=True)
                key=keyword.get_by_label('Publisher key',exact=True)
                values=keyword.get_by_label('Matching values',exact=True)
                feedback_toggle=feedback.get_by_role('checkbox',name='Report Prebid bid viewability',exact=False)
                pixel_toggle=feedback.get_by_role('checkbox',name='Allow viewability tracking pixels',exact=False)
                dynamic_toggle=dynamic.get_by_role('checkbox',name='Use dynamic floor model',exact=False)
                expect(keyword.get_by_role('checkbox',name='Enable key-value Prebid rule',exact=False)).to_be_enabled()
                expect(feedback_toggle).to_be_enabled();expect(dynamic_toggle).to_be_enabled()
                capture('keyword-loaded',keyword);capture('feedback-loaded',feedback);capture('dynamic-loaded',dynamic)
                original=state()['config']
                if mode in ['off','pending-on']:
                    expect(feedback_toggle).to_be_checked();expect(pixel_toggle).to_be_enabled()
                    expect(dynamic_toggle).to_be_checked()
                    if mode=='off':
                        check(f'{width} OFF cards are neutral inactive, not needs-review',keyword.locator('.needs-review').count()==0 and feedback.locator('.needs-review').count()==0 and dynamic.locator('.needs-review').count()==0)
                        expect(keyword.get_by_role('status')).to_contain_text('Inactive while Prebid is off')
                    else:
                        expect(keyword.get_by_role('status')).to_contain_text('Choose a Prebid build')
                        check(f'{width} pending ON readiness warning stays visible',keyword.locator('.needs-review').count()==1)
                    key.fill('audience');values.fill('new\nwelcome')
                    keyword.get_by_role('checkbox',name='Pause automatic refresh while matched',exact=False).check()
                    dynamic.get_by_label('HTTPS model endpoint',exact=True).fill('https://publisher.fixture.invalid/updated.json')
                    pixel_toggle.check()
                    flags['failPut']=True;save.click()
                    expect(page.get_by_role('alert')).to_contain_text('Synthetic save unavailable')
                    expect(values).to_have_value('new\nwelcome');expect(pixel_toggle).to_be_checked()
                    capture('save-error')
                    flags['holdPut']=True;save.click()
                    expect(page.get_by_role('button',name='Saving…',exact=True)).to_be_disabled();expect(key).to_be_disabled()
                    capture('saving');assert len(held)==1
                    route=held.pop();fulfill(route,send(base,'PUT',route.request.post_data))
                    expect(page.get_by_role('status').filter(has_text='Runtime controls saved.')).to_be_visible()
                    if mode=='off':expect(page.get_by_role('status').filter(has_text='Runtime controls saved.')).to_contain_text('Prebid options stay inactive')
                    else:expect(page.get_by_role('status').filter(has_text='Runtime controls saved.')).to_contain_text('Review the marked settings')
                    current=state()['config']
                    check(f'{width} {mode} exact typed values saved',current['runtimeControls']['keywordGate']=={'enabled':True,'key':'audience','values':['new','welcome'],'pauseRefresh':True})
                    check(f'{width} {mode} dynamic prerequisites retained as pending intent',current['runtimeControls']['floors']['enabled'] is False and current['runtimeControls']['floors']['currency']=='GBP')
                    check(f'{width} {mode} exact endpoint saved',current['runtimeControls']['dynamicFloors']['endpoint']=='https://publisher.fixture.invalid/updated.json')
                    check(f'{width} {mode} feedback pixels saved',current['runtimeControls']['bidViewability']=={'enabled':True,'firePixels':True})
                    page.get_by_role('button',name='Refresh',exact=True).click()
                    expect(values).to_have_value('new\nwelcome');expect(pixel_toggle).to_be_checked()
                    capture('saved-reopened',keyword)
                elif mode=='absent-feedback':
                    expect(feedback_toggle).not_to_be_checked()
                    save.click();expect(page.get_by_role('status').filter(has_text='Runtime controls saved.')).to_be_visible()
                    check(f'{width} unrelated save omits absent feedback', 'bidViewability' not in puts[-1] and 'bidViewability' not in state()['config']['runtimeControls'])
                    feedback_toggle.check();pixel_toggle.check();save.click()
                    expect(page.get_by_role('status').filter(has_text='Runtime controls saved.')).to_be_visible()
                    check(f'{width} explicit feedback edit persists only requested value',state()['config']['runtimeControls']['bidViewability']=={'enabled':True,'firePixels':True})
                    capture('explicit-feedback-saved',feedback)
                else:
                    expect(feedback.get_by_role('status')).to_contain_text('Saved bid viewability feedback settings need review')
                    save.click();expect(page.get_by_role('status').filter(has_text='Runtime controls saved.')).to_contain_text('Review')
                    check(f'{width} unrelated save preserves malformed raw feedback', 'bidViewability' not in puts[-1] and state()['config']['runtimeControls']['bidViewability']['unknown']=='keep')
                    feedback.get_by_role('button',name='Reset bid viewability to off',exact=True).click();save.click()
                    expect(page.get_by_role('status').filter(has_text='Runtime controls saved.')).to_be_visible()
                    check(f'{width} explicit feedback reset recovers',state()['config']['runtimeControls']['bidViewability']=={'enabled':False,'firePixels':False})
                    expect(feedback_toggle).not_to_be_checked();capture('feedback-reset',feedback)
                final=state()
                check(f'{width} {mode} script/build intent unchanged',final['config']['builtinRuntimeSelection']==original['builtinRuntimeSelection'])
                check(f'{width} {mode} missing userSync and unrelated false preserved','userSync' not in final['config'] and final['config']['unchangedFalse'] is False and final['config']['unchanged']==original['unchanged'])
                check(f'{width} {mode} no build reads or artifacts',final['buildReads']==0 and not final['puts'])
            finally:
                page.close();proc.stdin.close();proc.terminate();proc.wait(timeout=15)
    browser.close()
check('No browser errors or external requests',not errors and not external)
report={'passed':True,'checks':checks,'errors':errors,'external':external,'scope':__doc__,'browserVersion':browser_version,'browserExecutable':os.environ.get('CHROMIUM_PATH','playwright-default')}
(OUT/'result.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({'passed':True,'checks':len(checks),'evidence':str(OUT)}))
