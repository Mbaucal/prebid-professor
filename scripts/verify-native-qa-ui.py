"""TEST admin UI only: actual Worker/session/store with synthetic results.

All network acquisition is intercepted. No wrapper/SDK is executed and a mocked
three-engine result is never native qualification. Uses an already installed
Chromium when CHROMIUM_PATH is provided; this script installs nothing.
"""
import base64
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.generated/native-qa-ui-evidence'
OUT.mkdir(parents=True,exist_ok=True)
checks=[]
with sync_playwright() as playwright:
    launch={'headless':True,'args':['--no-sandbox','--disable-dev-shm-usage']}
    if os.environ.get('CHROMIUM_PATH'):launch['executable_path']=os.environ['CHROMIUM_PATH']
    browser=playwright.chromium.launch(**launch)
    try:
        for width in (1440,390):
            process=subprocess.Popen(['node','--experimental-strip-types','--experimental-loader','./tests/support/ts-extension-loader.mjs','tests/support/native-qa-browser-fixture.mjs'],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
            ready=json.loads(process.stdout.readline());assert ready['ready']
            origin=ready['origin'];errors=[];external=[];pending=[]
            faults={'hold':False,'stateError':False}
            page=browser.new_page(viewport={'width':width,'height':1000})
            page.on('pageerror',lambda error:errors.append(str(error)))
            def rpc(value):
                process.stdin.write(json.dumps(value)+'\n');process.stdin.flush()
                answer=json.loads(process.stdout.readline());assert 'fixtureError' not in answer,answer
                return answer
            def fulfill(route):
                request=route.request;url=urlsplit(request.url)
                if url.netloc!=urlsplit(origin).netloc:
                    external.append(url.netloc);route.abort();return
                if url.path=='/test-api/native-qa/state' and faults['hold']:
                    faults['hold']=False;pending.append(route);return
                if url.path=='/test-api/native-qa/state' and faults['stateError']:
                    faults['stateError']=False;route.fulfill(status=503,content_type='application/json',body=json.dumps({'error':'Synthetic status unavailable. Reload checks.'}));return
                raw=request.post_data_buffer
                result=rpc({'path':url.path,'method':request.method,'headers':request.all_headers(),
                    **({'bodyBase64':base64.b64encode(raw).decode()} if raw is not None else {})})
                route.fulfill(status=result['status'],headers=result['headers'],body=base64.b64decode(result['body']))
            page.route('**/*',fulfill)
            try:
                page.goto(origin+'/native-qa',wait_until='domcontentloaded')
                expect(page.get_by_role('heading',name='Sign in to test',exact=True)).to_be_visible()
                page.get_by_label('Email',exact=False).fill(ready['email'])
                page.get_by_label('Test password',exact=True).fill(ready['password'])
                page.get_by_role('button',name='Sign in',exact=True).click()
                faults['hold']=True
                page.goto(origin+'/native-qa',wait_until='domcontentloaded')
                expect(page.get_by_role('heading',name='Compatibility checks',exact=True)).to_be_visible()
                expect(page.get_by_role('button',name='Run checks',exact=True)).to_be_disabled()
                assert len(pending)==1
                route=pending.pop();result=rpc({'path':'/test-api/native-qa/state','headers':route.request.all_headers()})
                route.fulfill(status=result['status'],headers=result['headers'],body=base64.b64decode(result['body']))
                expect(page.get_by_role('status')).to_contain_text('Choose the unchanged ON and OFF')
                faults['stateError']=True
                page.get_by_role('button',name='Reload checks',exact=True).click()
                expect(page.get_by_role('status')).to_contain_text('Synthetic status unavailable')
                page.get_by_role('button',name='Reload checks',exact=True).click()
                expect(page.get_by_role('status')).to_contain_text('reloaded')
                originals=rpc({'op':'fixtures'})
                folder=OUT/str(width);folder.mkdir(exist_ok=True)
                for role,encoded in originals.items():(folder/(role+'.zip')).write_bytes(base64.b64decode(encoded))
                invalid=folder/'invalid.zip';invalid.write_bytes(b'Not a generated package')
                page.get_by_label('GAM + Prebid original ZIP',exact=True).set_input_files(str(invalid))
                page.get_by_label('GAM / AdX only original ZIP',exact=True).set_input_files(str(folder/'off.zip'))
                page.get_by_label('Run private compatibility checks for these original TEST ZIPs.',exact=True).check()
                page.get_by_role('button',name='Run checks',exact=True).click()
                expect(page.get_by_role('status')).to_contain_text('no matching recent compiler receipt')
                assert page.get_by_label('GAM + Prebid original ZIP',exact=True).evaluate('(node)=>node.files[0].name')=='invalid.zip'
                page.get_by_label('GAM + Prebid original ZIP',exact=True).set_input_files(str(folder/'on.zip'))
                page.get_by_role('button',name='Run checks',exact=True).click()
                expect(page.get_by_role('status')).to_contain_text('Compatibility request saved',timeout=20000)
                expect(page.get_by_role('heading',name='Queued',exact=True)).to_be_visible()
                page.screenshot(path=str(folder/'queued.png'),full_page=True)
                rpc({'op':'complete'})
                page.get_by_role('button',name='Reload checks',exact=True).click()
                expect(page.get_by_role('heading',name='Failed',exact=True)).to_be_visible()
                expect(page.get_by_text('firefox: fail · 5/6 checks',exact=False)).to_be_visible()
                expect(page.get_by_role('link',name='Download private evidence',exact=True)).to_have_count(3)
                page.screenshot(path=str(folder/'results.png'),full_page=True)
                page.get_by_role('radio',name='AdX-only package',exact=True).check()
                expect(page.get_by_label('GAM + Prebid original ZIP',exact=True)).to_be_hidden()
                assert page.get_by_label('GAM + Prebid original ZIP',exact=True).evaluate('(node)=>node.required') is False
                expect(page.get_by_label('Run private compatibility checks for these original TEST ZIPs.',exact=True)).not_to_be_checked()
                page.get_by_label('Run private compatibility checks for these original TEST ZIPs.',exact=True).check()
                page.get_by_role('button',name='Run checks',exact=True).click()
                expect(page.get_by_role('status')).to_contain_text('AdX-only compatibility request saved',timeout=20000)
                expect(page.get_by_text('Coverage: AdX only. Prebid was not checked.',exact=True)).to_be_visible()
                rpc({'op':'complete'})
                page.get_by_role('button',name='Reload checks',exact=True).click()
                expect(page.get_by_role('heading',name='Failed',exact=True)).to_have_count(2)
                page.screenshot(path=str(folder/'adx-only-results.png'),full_page=True)
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), 'Horizontal overflow'
                metrics=rpc({'op':'metrics'})
                assert metrics['githubCalls']==2 and metrics['qaPuts']>0
                assert metrics['publisherWrites'] is False and metrics['legacyPuts']==0
                assert not errors and not external,(errors,external)
                checks.append({'width':width,'passed':True,'checks':['loading','status-error-retry','invalid-original-file-retained','exact-original-ON-OFF-upload','one-dispatch-per-cohort','explicit-adx-only-without-ON-file-or-SDK','safe-status-and-private-evidence-links','no-publisher-writes','no-external-network'],
                    'pageErrors':errors,'externalRequests':0,'scope':'Actual TEST admin UI and Worker with synthetic credentials/store/results; no wrapper, SDK, native-ad or three-engine qualification'})
            finally:
                page.close();process.stdin.close();process.wait(timeout=20)
    finally:browser.close()
(OUT/'result.json').write_text(json.dumps({'scope':'TEST admin UI only','checks':checks,'passed':all(row['passed'] for row in checks)},indent=2)+'\n')
print(json.dumps({'scope':'TEST admin UI only; no native ad qualification','passed':len(checks),'widths':[row['width'] for row in checks]}))
