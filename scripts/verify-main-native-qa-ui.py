"""Actual admin page/session; synthetic API actions only, never native ad QA."""
import base64
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.generated/main-native-qa-ui-evidence'
OUT.mkdir(parents=True,exist_ok=True)
checks=[]
with sync_playwright() as playwright:
    launch={'headless':True,'args':['--no-sandbox','--disable-dev-shm-usage']}
    if os.environ.get('CHROMIUM_PATH'):launch['executable_path']=os.environ['CHROMIUM_PATH']
    browser=playwright.chromium.launch(**launch)
    try:
        for width in (1440,390):
            process=subprocess.Popen(['node','--experimental-strip-types','--experimental-loader','./tests/support/ts-extension-loader.mjs','tests/support/main-native-qa-browser-fixture.mjs'],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
            ready=json.loads(process.stdout.readline());assert ready['ready']
            origin=ready['origin'];errors=[];external=[];pending=[];faults={'hold':False,'stateError':False,'prepareError':False,'generateError':False}
            page=browser.new_page(viewport={'width':width,'height':1000},service_workers='block')
            page.on('pageerror',lambda error:errors.append(str(error)))
            def rpc(value):
                process.stdin.write(json.dumps(value)+'\n');process.stdin.flush()
                answer=json.loads(process.stdout.readline());assert 'fixtureError' not in answer,answer
                return answer
            def fulfill(route):
                request=route.request;url=urlsplit(request.url)
                if url.netloc!=urlsplit(origin).netloc:external.append(url.netloc);route.abort();return
                if url.path=='/test-api/main-native-qa/state':
                    if faults['hold']:faults['hold']=False;pending.append(route);return
                    if faults['stateError']:faults['stateError']=False;route.fulfill(status=503,content_type='application/json',body=json.dumps({'error':'Synthetic state unavailable. Reload checks.'}));return
                    route.fulfill(status=200,content_type='application/json',body=json.dumps(rpc({'op':'state'})));return
                if url.path in ('/test-api/main-native-qa/requests','/test-api/main-native-qa/generate'):
                    kind='prepare' if url.path.endswith('/requests') else 'generate'
                    if faults[kind+'Error']:faults[kind+'Error']=False;route.fulfill(status=409,content_type='application/json',body=json.dumps({'error':'Synthetic '+kind+' review conflict. Reload checks.'}));return
                    body=json.loads(request.post_data);assert body['acknowledge'] is True
                    route.fulfill(status=201,content_type='application/json',body=json.dumps(rpc({'op':kind,'body':body})));return
                raw=request.post_data_buffer
                result=rpc({'path':url.path,'method':request.method,'headers':request.all_headers(),**({'bodyBase64':base64.b64encode(raw).decode()} if raw is not None else {})})
                route.fulfill(status=result['status'],headers=result['headers'],body=base64.b64decode(result['body']))
            page.route('**/*',fulfill)
            try:
                page.goto(origin+'/main-native-qa',wait_until='domcontentloaded')
                expect(page.get_by_role('heading',name='Sign in to test',exact=True)).to_be_visible()
                page.get_by_label('Email',exact=False).fill(ready['email']);page.get_by_label('Test password',exact=True).fill(ready['password']);page.get_by_role('button',name='Sign in',exact=True).click()
                faults['hold']=True;page.goto(origin+'/main-native-qa',wait_until='domcontentloaded')
                expect(page.get_by_role('heading',name='MAIN browser checks',exact=True)).to_be_visible()
                expect(page.get_by_role('button',name='Prepare MAIN checks',exact=True)).to_be_disabled();assert len(pending)==1
                pending.pop().fulfill(status=200,content_type='application/json',body=json.dumps(rpc({'op':'state'})))
                expect(page.get_by_role('status')).to_contain_text('Review the prepared originals')
                expect(page.get_by_role('button',name='Generate candidate originals',exact=True)).to_be_hidden()
                faults['stateError']=True;page.get_by_role('button',name='Reload checks',exact=True).click();expect(page.get_by_role('status')).to_contain_text('Synthetic state unavailable')
                page.get_by_role('button',name='Reload checks',exact=True).click();expect(page.get_by_role('status')).to_contain_text('reloaded')
                ack=page.get_by_label('I have reviewed the ON, AdX-only OFF and reopened ON originals for these checks.',exact=True);ack.check()
                faults['prepareError']=True;page.get_by_role('button',name='Prepare MAIN checks',exact=True).click();expect(page.get_by_role('status')).to_contain_text('Synthetic prepare review conflict');expect(ack).to_be_checked()
                page.get_by_role('button',name='Prepare MAIN checks',exact=True).click();expect(page.get_by_role('status')).to_contain_text('Request prepared')
                expect(page.get_by_label('native_qa_manifest_sha256',exact=True)).to_have_value('b'*64)
                expect(page.get_by_role('link',name='Open GitHub workflow',exact=True)).to_have_count(1)
                folder=OUT/str(width);folder.mkdir(exist_ok=True);page.screenshot(path=str(folder/'prepared.png'),full_page=True)
                page.get_by_label('Prepared version',exact=True).select_option('syntheticCandidate');expect(ack).not_to_be_checked();expect(page.get_by_role('button',name='Generate candidate originals',exact=True)).to_be_visible()
                ack.check();faults['generateError']=True;page.get_by_role('button',name='Generate candidate originals',exact=True).click();expect(page.get_by_role('status')).to_contain_text('Synthetic generate review conflict')
                page.get_by_role('button',name='Generate candidate originals',exact=True).click();expect(page.get_by_role('status')).to_contain_text('Fresh original packages are ready')
                page.screenshot(path=str(folder/'candidate-ready.png'),full_page=True)
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),'Horizontal overflow'
                metrics=rpc({'op':'metrics'});assert metrics['actions']==2 and metrics['publisherWrites'] is False and metrics['legacyPuts']==0
                assert not errors and not external,(errors,external)
                checks.append({'width':width,'passed':True,'checks':['actual-session-page','loading','state-error-retry','prepare-error-retry','safe-manual-dispatch-fields','candidate-generate-error-retry','narrow-no-overflow','no-external-requests','no-publisher-writes'],'scope':'Synthetic UI API actions only; no compiler, wrapper, SDK or native ad qualification'})
            finally:page.close();process.stdin.close();process.wait(timeout=20)
    finally:browser.close()
(OUT/'result.json').write_text(json.dumps({'scope':'MAIN admin UI only','checks':checks,'passed':all(row['passed'] for row in checks)},indent=2)+'\n')
print(json.dumps({'scope':'MAIN admin UI only, not native ad QA','passed':len(checks),'widths':[row['width'] for row in checks]}))
