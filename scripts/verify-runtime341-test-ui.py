"""Actual TEST UI -> local IPC -> authenticated Worker -> SQLite/private R2 fixture.

Desktop and narrow action/loading/error/recovery and original ZIP checks only;
no hosted TEST, native SDK execution or ad delivery claim.
"""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit
import zipfile
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parent.parent
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--plan-only',action='store_true',help='Run the retained preparation and explicit SDK replacement regression only.')
args=parser.parse_args()
out = root / os.environ.get('TESSERA341_TEST_UI_OUT','.generated/runtime341-test-plan-ui' if args.plan_only else '.generated/runtime341-test-ui')
out.mkdir(parents=True, exist_ok=True)
hostname = 'prebid-professor-test.mbaucal.workers.dev'
origin = 'https://' + hostname
sdk = root / 'vendor/prebid/ad-viewability-11.34.0-1/prebid.js'
sdk_hash = hashlib.sha256(sdk.read_bytes()).hexdigest()
checks, events, external, page_errors = [], [], [], []
source_head = subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()

def check(name, value):
    assert value, name
    checks.append({'name': name, 'passed': True})

def save_mode(page, enabled):
    page.locator('#enable-prebid').set_checked(enabled)
    page.locator('#ack').check()
    page.locator('#save-prebid').click()
    expect(page.locator('#message')).to_contain_text('Prebid settings saved', timeout=30000)
    expect(page.locator('#save-prebid')).to_be_disabled()
    page.reload()
    expect(page.locator('#enable-prebid')).to_be_enabled()
    expect(page.locator('#enable-prebid')).to_be_checked(checked=enabled)

def package(page, width, label, expected_count):
    page.goto(origin + '/')
    page.locator('#generate').click()
    expect(page.locator('#review')).to_be_visible(timeout=90000)
    expect(page.locator('#review-summary')).to_contain_text('3.41.0 · ' + str(expected_count) + ' files')
    source = page.locator('#source').text_content()
    page.locator('#ack').check()
    page.locator('#note').fill('Local 341 ' + label)
    page.locator('#save').click()
    expect(page.locator('#message')).to_contain_text('saved', timeout=90000)
    expect(page.locator('#save')).to_be_enabled(timeout=90000)
    with page.expect_download(timeout=90000) as pending:
        page.locator('#releases article').filter(has=page.get_by_text('Local 341 ' + label, exact=True)).get_by_role('link', name='Download saved ZIP').click()
    raw = Path(pending.value.path()).read_bytes()
    target = out / f'original-{label}-{width}.zip'
    target.write_bytes(raw)
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        check(f'{width} {label} exact original inventory', len(archive.namelist()) == expected_count)
        check(f'{width} {label} reviewed source unchanged', archive.read('ads.js').decode() == source)
        manifest = json.loads(archive.read('manifest.json'))
        check(f'{width} {label} exact runtime identity', manifest['runtime']['runtimeId'] == 'ad-runtime-3.41.0')
        if expected_count == 13:
            check(f'{width} {label} original SDK unchanged', archive.read('prebid.js') == sdk.read_bytes())
        else:
            check(f'{width} {label} no inactive Prebid files', 'prebid.js' not in archive.namelist() and 'deals-plan.json' not in archive.namelist() and manifest['nativeBootstrap'] is None)
    page.screenshot(path=str(out / f'generated-{label}-{width}.png'), full_page=True)
    return {'path': str(target.relative_to(root)), 'sha256': hashlib.sha256(raw).hexdigest(), 'fileCount': expected_count}

def exercise(page, width, fixture):
    page.goto(origin + '/')
    page.locator('#initialize').click()
    expect(page.locator('#generator')).to_be_visible()
    page.goto(origin + '/runtime-selection')
    expect(page.locator('#runtime')).to_be_enabled()
    options = page.locator('#runtime option').evaluate_all('(rows)=>rows.map(row=>({text:row.textContent,value:row.value}))')
    chosen = [row for row in options if row['text'].startswith('3.41.0 ·')]
    check(f'{width} exactly one 341 version', len(chosen) == 1)
    page.locator('#runtime').select_option(chosen[0]['value'])
    page.locator('#allow-preview').check()
    page.locator('#save-selection').click()
    expect(page.locator('#message')).to_contain_text('Runtime selection saved')
    check(f'{width} selection no horizontal overflow', page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    page.screenshot(path=str(out / f'selection-{width}.png'), full_page=True)

    page.goto(origin + '/site-workspace#versions')
    setup=page.get_by_role('region',name='Script setup')
    expect(setup.get_by_role('combobox',name='Script version')).to_be_enabled()
    setup.get_by_role('radio',name='GAM + Prebid',exact=False).check()
    setup.get_by_role('button',name='Save script setup',exact=True).click()
    expect(setup.get_by_role('status').filter(has_text='Script setup saved.')).to_contain_text('Complete your Prebid setup')
    page.reload()
    expect(setup.get_by_role('radio',name='GAM + Prebid',exact=False)).to_be_checked()
    check(f'{width} shared Script setup saves and reopens pending ON',True)
    check(f'{width} shared Script setup no overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    page.screenshot(path=str(out / f'shared-pending-on-{width}.png'),full_page=True)
    setup.get_by_role('radio',name='GAM / AdX only',exact=False).check()
    setup.get_by_role('button',name='Save script setup',exact=True).click()
    expect(setup.get_by_role('status').filter(has_text='Script setup saved.')).to_contain_text('generate your script')
    page.reload()
    expect(setup.get_by_role('radio',name='GAM / AdX only',exact=False)).to_be_checked()
    check(f'{width} shared Script setup saves and reopens OFF',True)
    def loading(route):
        if route.request.method == 'GET':
            expect(page.locator('#enable-prebid')).to_be_disabled()
            check(f'{width} loading blocks save', page.locator('#save-prebid').is_disabled())
            page.screenshot(path=str(out / f'loading-{width}.png'), full_page=True)
        route.fallback()
    page.route('**/test-api/prebid-settings', loading)
    page.goto(origin + '/prebid-settings')
    expect(page.locator('#enable-prebid')).to_be_enabled()
    page.unroute('**/test-api/prebid-settings', loading)
    page.locator('#plan-version').fill('11.34.0')
    save_mode(page, True)
    check(f'{width} incomplete ON intent survives reopen', page.locator('#build').input_value() == '')
    expect(page.locator('#message')).to_have_class('message error')
    page.screenshot(path=str(out / f'pending-{width}.png'), full_page=True)

    page.locator('#upload-file').set_input_files(str(sdk))
    page.locator('#upload').click()
    expect(page.locator('#message')).to_contain_text('File stored', timeout=30000)
    expect(page.locator('#build')).to_have_value('')
    page.locator('#build').select_option('test-pb-' + sdk_hash)
    page.locator('#add-bidder').click()
    row = page.locator('#bidders .bidder').last
    row.locator('[data-field="bidder"]').select_option('pubmatic')
    row.locator('[data-field="params"]').fill('{"publisherId":"synthetic","adSlot":"synthetic"}')
    save_mode(page, True)
    check(f'{width} chosen build restored', page.locator('#build').input_value() == 'test-pb-' + sdk_hash)

    # A controlled transient response checks uncertainty handling without changing
    # the authenticated service, its CSP, stored data or revision rules.
    def fail_once(route):
        if route.request.method == 'POST':
            route.fulfill(status=503, content_type='application/json', body='{"error":"Temporary local save failure. Reload saved settings."}')
        else:
            route.fallback()
    page.route('**/test-api/prebid-settings', fail_once)
    page.locator('#enable-prebid').uncheck()
    page.locator('#ack').check()
    page.locator('#save-prebid').click()
    expect(page.locator('#message')).to_contain_text('Temporary local save failure')
    expect(page.locator('#save-prebid')).to_be_disabled()
    check(f'{width} failed save retains entered mode/build', not page.locator('#enable-prebid').is_checked() and page.locator('#build').input_value() == 'test-pb-' + sdk_hash)
    page.screenshot(path=str(out / f'error-{width}.png'), full_page=True)
    page.unroute('**/test-api/prebid-settings', fail_once)
    page.locator('#reload-prebid').click()
    expect(page.locator('#enable-prebid')).to_be_enabled()
    expect(page.locator('#enable-prebid')).to_be_checked()
    check(f'{width} recovery restores saved mode/build', page.locator('#build').input_value() == 'test-pb-' + sdk_hash)
    check(f'{width} bidder editor no overflow', page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    page.screenshot(path=str(out / f'recovered-{width}.png'), full_page=True)
    artifacts = [package(page, width, 'on', 13)]
    page.goto(origin + '/prebid-settings')
    expect(page.locator('#enable-prebid')).to_be_enabled()
    save_mode(page, False)
    check(f'{width} OFF retains bidder and SDK choice', page.locator('#bidders .bidder').count() == 1 and page.locator('#build').input_value() == 'test-pb-' + sdk_hash)
    artifacts.append(package(page, width, 'off', 11))
    page.goto(origin + '/prebid-settings')
    expect(page.locator('#enable-prebid')).to_be_enabled()
    save_mode(page, True)
    check(f'{width} final ON retains bidder parameters', json.loads(page.locator('#bidders [data-field="params"]').input_value()) == {'publisherId':'synthetic','adSlot':'synthetic'})
    page.screenshot(path=str(out / f'reopened-on-{width}.png'), full_page=True)
    fixture.stdin.write(json.dumps({'kind':'drop-current-sdk'})+'\n');fixture.stdin.flush()
    assert json.loads(fixture.stdout.readline())['droppedCurrentSdk']
    page.reload()
    expect(page.locator('#enable-prebid')).to_be_enabled()
    expect(page.locator('#build')).to_have_value('test-pb-' + sdk_hash)
    expect(page.locator('#build option:checked')).to_have_text('Saved build unavailable · review before Generate')
    expect(page.locator('#file-detail')).to_contain_text('Your saved build choice is retained.')
    save_mode(page,False)
    check(f'{width} unavailable build intent survives OFF save and reopen',page.locator('#build').input_value()=='test-pb-'+sdk_hash)
    save_mode(page,True)
    check(f'{width} unavailable build stays pending ON without replacement',page.locator('#build').input_value()=='test-pb-'+sdk_hash)
    check(f'{width} unavailable build screen no overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    page.screenshot(path=str(out / f'unavailable-build-{width}.png'),full_page=True)
    return artifacts

def exercise_plan(page,width,fixture):
    page.goto(origin+'/')
    page.locator('#initialize').click()
    expect(page.locator('#generator')).to_be_visible()
    page.goto(origin+'/runtime-selection')
    expect(page.locator('#runtime')).to_be_enabled()
    options=page.locator('#runtime option').evaluate_all('(rows)=>rows.map(row=>({text:row.textContent,value:row.value}))')
    page.locator('#runtime').select_option(next(row['value'] for row in options if row['text'].startswith('3.41.0 ·')))
    page.locator('#allow-preview').check();page.locator('#save-selection').click()
    expect(page.locator('#message')).to_contain_text('Runtime selection saved')
    page.goto(origin+'/prebid-settings')
    expect(page.locator('#enable-prebid')).to_be_enabled()
    page.locator('#plan-version').fill('11.34.0')
    page.locator('#add-bidder').click()
    row=page.locator('#bidders .bidder').last
    row.locator('[data-field="bidder"]').select_option('pubmatic')
    params={'publisherId':'synthetic','adSlot':'planned-slot'}
    row.locator('[data-field="params"]').fill(json.dumps(params))
    page.locator('#override-section > summary').click();page.locator('#add-override').click()
    override=page.locator('#overrides .override').last
    override.locator('[data-field="scopeType"]').select_option('device')
    override.locator('[data-field="scopeKey"]').select_option('mobile')
    override.locator('[data-field="params"]').fill('{"adSlot":"mobile-planned-slot"}')
    def preparation():
        if page.locator('#save-later').get_attribute('open') is None:
            page.locator('#save-later > summary').click()
        page.locator('#save-plan').click()
        expect(page.locator('#message')).to_contain_text('Build preparation saved')
    preparation();page.reload()
    expect(page.locator('#enable-prebid')).not_to_be_checked()
    expect(page.locator('#build')).to_have_value('')
    check(f'{width} plan-before-upload keeps saved OFF mode and planned parameters',json.loads(page.locator('#bidders [data-field="params"]').input_value())==params)
    page.screenshot(path=str(out/f'plan-before-upload-{width}.png'),full_page=True)
    def bind(path):
        digest=hashlib.sha256(path.read_bytes()).hexdigest()
        page.locator('#upload-file').set_input_files(str(path));page.locator('#upload').click()
        expect(page.locator('#message')).to_contain_text('File stored',timeout=30000)
        page.locator('#build').select_option('test-pb-'+digest)
        save_mode(page,True)
        expect(page.locator('#build')).to_have_value('test-pb-'+digest)
        check(f'{width} explicit SDK {digest[:8]} survives retained plan reopen',True)
        return digest
    a=bind(sdk)
    preparation();page.reload()
    expect(page.locator('#build')).to_have_value('test-pb-'+a)
    replacement=root/'vendor/prebid/tanjug-11.34.0/prebid.js'
    b=bind(replacement);assert a!=b
    # This is the exact previously failing user action: the plan was saved with
    # A, then B was explicitly selected, then the reopened form saved OFF/ON.
    for enabled in [False,True]:
        save_mode(page,enabled)
        expect(page.locator('#build')).to_have_value('test-pb-'+b)
        check(f'{width} retained plan never rolls B back to A on mode {enabled}',True)
    page.locator('#ack').check();page.locator('#save-prebid').click()
    expect(page.locator('#message')).to_contain_text('already saved')
    page.reload();expect(page.locator('#build')).to_have_value('test-pb-'+b)
    expect(page.locator('#enable-prebid')).to_be_checked()
    check(f'{width} unrelated Save retains explicit B and planned bidder parameters',json.loads(page.locator('#bidders [data-field="params"]').input_value())==params)
    expect(page.locator('#plan-version')).to_have_value('11.34.0')
    if page.locator('#override-section').get_attribute('open') is None:
        page.locator('#override-section > summary').click()
    expect(page.locator('#overrides [data-field="scopeType"]')).to_have_value('device')
    expect(page.locator('#overrides [data-field="scopeKey"]')).to_have_value('mobile')
    check(f'{width} planned override values survive SDK replacement',json.loads(page.locator('#overrides [data-field="params"]').input_value())=={'adSlot':'mobile-planned-slot'})
    expect(page.locator('#account-scripts')).to_contain_text('The selected script applies')
    check(f'{width} retained plan screen has no horizontal overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    page.screenshot(path=str(out/f'replacement-b-retained-{width}.png'),full_page=True)
    return []

artifacts = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'))
    try:
        for width in [1440,390]:
            process = subprocess.Popen(['node','--experimental-strip-types','--experimental-loader','./tests/support/ts-extension-loader.mjs','scripts/runtime341-test-ui-fixture.mjs'],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
            ready = json.loads(process.stdout.readline())
            assert ready['ready']
            context = browser.new_context(viewport={'width':width,'height':900},accept_downloads=True,service_workers='block')
            cookie_name, cookie_value = ready['cookie'].split('=',1)
            context.add_cookies([{'name':cookie_name,'value':cookie_value,'url':origin,'httpOnly':True,'secure':True,'sameSite':'Strict'}])
            try:
                def route(request):
                    req = request.request
                    if not req.url.startswith(origin+'/'):
                        external.append(req.url)
                        request.abort()
                        return
                    process.stdin.write(json.dumps({'path':urlsplit(req.url).path,'method':req.method,'headers':req.all_headers(),'bodyBase64':base64.b64encode(req.post_data_buffer or b'').decode()})+'\n')
                    process.stdin.flush()
                    result = json.loads(process.stdout.readline())
                    assert 'error' not in result,result
                    request.fulfill(status=result['status'],headers=result['headers'],body=base64.b64decode(result['body']))
                context.route('**/*',route)
                page = context.new_page()
                page.on('pageerror',lambda error:page_errors.append(str(error)))
                page.on('response',lambda response:events.append({'path':urlsplit(response.url).path,'method':response.request.method,'status':response.status}))
                artifacts.extend((exercise_plan if args.plan_only else exercise)(page,width,process))
            except Exception:
                if 'page' in locals():
                    page.screenshot(path=str(out/f'failure-{width}.png'),full_page=True)
                raise
            finally:
                context.close()
                process.stdin.close()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill(); process.wait()
    finally:
        browser.close()
check('No external requests or page errors',not external and not page_errors)
report={'schemaVersion':1,'kind':'runtime341-test-plan-ui' if args.plan_only else 'runtime341-test-ui','status':'PASS','completed':True,'scope':'actual TEST plan/selection UI over IPC to authenticated Worker; SDK bytes checked but not executed; no package/native/hosted claim' if args.plan_only else 'actual-TEST-UI-over-IPC-to-authenticated-Worker-and-original-ZIP; no HTTP transport/native execution/hosted claim','checks':checks,'artifacts':artifacts,'http':events,'externalRequests':external,'pageErrors':page_errors}
report['source']={'runtimeId':ready['runtime']['id'],'version':ready['runtime']['version'],'runtimeSha256':ready['runtime']['codeSha256'],'sourceHead':source_head}
report['harness']={'sourceRoot':str(root),'sourceHead':source_head,'files':{name:hashlib.sha256((root/name).read_bytes()).hexdigest() for name in ['scripts/verify-runtime341-test-ui.py','scripts/runtime341-test-ui-fixture.mjs','worker/test-workspace/prebid-page.mjs','worker/test-workspace/runtime-selection-page.mjs','src/download/saved-package.mjs','src/components/ScriptSetupPanel.tsx','src/site-workspace/runtime-labels.ts','worker/site-runtime/service.mjs','worker/site-runtime/setup-state.mjs']}}
(out/'receipt.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({'passed':len(checks),'artifacts':len(artifacts),'receipt':str(out/'receipt.json')}))
