"""Real minified Generate UI; controlled API responses and synthetic ZIP contents."""
import base64
import json
import os
import subprocess
import zipfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / '.generated/integration-kit-generator-ui'
OUT.mkdir(parents=True, exist_ok=True)
checks, errors, external = [], [], []
releases=json.loads((ROOT/'worker/runtime/runtime-releases.json').read_text())
react_versions=['3.34.0','3.34.1','3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.36.0','3.36.1']

def setup_fixture(selected_version):
    choices=[]
    for version in ['3.33.0',*react_versions]:
        row=next(value for value in releases if value['id']=='ad-runtime-'+version and value['version']==version)
        choices.append({'version':version,'channel':row['channel'],'pin':{'schemaVersion':1,'runtimeId':row['id'],'runtimeVersion':version,'runtimeSha256':row['codeSha256'],'configSchemaVersion':row['configSchemaVersion'],'capabilities':row['capabilities']}})
    current=next(value for value in choices if value['version']=='3.36.1')
    # An explicitly unknown future profile must not gain a compatibility label
    # merely from a numeric version or its managed-display capability.
    future=json.loads(json.dumps(current));future.update(version='3.36.2',channel='stable');future['pin'].update(runtimeId='ad-runtime-3.36.2',runtimeVersion='3.36.2',runtimeSha256='f'*64);choices.append(future)
    return {'revision':'controlled-setup-revision','selected':next(value['pin']for value in choices if value['version']==selected_version),'enablePrebid':False,'validationIssue':None,'prebid':{'status':'off','message':'Prebid is disabled.'},'currentRuntime':current,'runtimes':choices,'history':[]}

def check(name, condition=True):
    assert condition, name
    checks.append(name)

with sync_playwright() as pw:
    launch = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
    if os.environ.get('CHROMIUM_PATH'):
        launch['executable_path'] = os.environ['CHROMIUM_PATH']
    browser = pw.chromium.launch(**launch)
    for width in [1440, 390]:
        for old,document_version in [(False,None),(True,None),(False,'3.35.3'),(False,'3.35.4'),(False,'3.36.0'),(False,'3.36.1')]:
            document_only=document_version is not None
            scenario='document-only-'+document_version if document_only else str(old)
            proc = subprocess.Popen(['node', 'scripts/integration-kit-generator-ui-fixture.mjs'] + (['--old'] if old else ['--document-only','--version',document_version] if document_only else []), cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
            fixture = json.loads(proc.stdout.readline())
            if document_only:assert fixture['runtimeVersion']==document_version
            origin, base = fixture['origin'], fixture['base']
            page = browser.new_page(viewport={'width': width, 'height': 1000}, accept_downloads=True)
            page.on('pageerror', lambda error: errors.append(str(error)))
            flags = {'holdGet': True, 'holdPost': False, 'failPost': False, 'holdSetup': True}
            held = []

            def send(path, method='GET', body=None):
                proc.stdin.write(json.dumps({'path': path, 'method': method, 'body': body}) + '\n')
                proc.stdin.flush()
                value = json.loads(proc.stdout.readline())
                assert 'error' not in value, value
                return value

            def fulfill(route, value):
                route.fulfill(status=value['status'], headers=value['headers'], body=base64.b64decode(value['body']))

            def intercept(route):
                req, url = route.request, urlsplit(route.request.url)
                if url.netloc != urlsplit(origin).netloc:
                    external.append(req.url); route.abort(); return
                if url.path=='/api/publishers/test-site/builtin-site-settings':
                    assert req.method=='GET','Compatibility markers must not save script setup.'
                    if flags['holdSetup']:
                        flags['holdSetup']=False;held.append(route);return
                    route.fulfill(content_type='application/json',body=json.dumps(setup_fixture(fixture['runtimeVersion'])));return
                if url.path == base and req.method == 'GET' and flags['holdGet']:
                    flags['holdGet'] = False; held.append(route); return
                if url.path == base and req.method == 'POST':
                    if flags['failPost']:
                        flags['failPost'] = False
                        route.fulfill(status=503, content_type='application/json', body=json.dumps({'error': 'Synthetic generation unavailable. Retry.'})); return
                    if flags['holdPost']:
                        flags['holdPost'] = False; held.append(route); return
                fulfill(route, send(url.path, req.method, req.post_data))

            def state():
                return json.loads(base64.b64decode(send('/__fixture/state')['body']))

            def screenshot(label):
                check(f'{width} {old} {label}: no horizontal overflow', page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'))
                page.screenshot(path=str(OUT / f'{label}-{width}-{scenario}.png'), full_page=True)

            page.route('**/*', intercept)
            try:
                page.goto(origin + '/', wait_until='domcontentloaded')
                expect(page.get_by_text('Loading saved packages…', exact=True)).to_be_visible()
                screenshot('loading')
                fulfill(held.pop(), send(base))
                button = page.get_by_role('button', name='Generate and save package', exact=True)
                expect(button).to_be_enabled()
                select = page.get_by_role('combobox', name='Integration kit', exact=True)
                notes = page.get_by_placeholder('For example: Bid cache on', exact=True)
                summary=page.locator('.script-version-summary')
                if old:expect(summary).not_to_contain_text('HTML + React')
                else:expect(summary).to_contain_text('HTML + React')
                if not old and not document_only:
                    page.get_by_role('button',name='Change script setup',exact=True).click()
                    setup=page.get_by_role('region',name='Script setup',exact=True)
                    expect(setup.get_by_text('Loading script setup…',exact=True)).to_be_visible()
                    check(f'{width} setup markers preserve loading state')
                    held.pop().fulfill(content_type='application/json',body=json.dumps(setup_fixture(fixture['runtimeVersion'])))
                    versions=setup.get_by_role('combobox',name='Script version',exact=True)
                    expect(versions).to_be_enabled()
                    options=versions.locator('option').evaluate_all('items=>items.map(item=>({text:item.textContent,value:item.value}))')
                    for version in [*react_versions,'3.33.0','3.36.2']:
                        option=next(item for item in options if item['text'].split(' · ')[0]==version)
                        check(f'{width} exact {version} compatibility marker',('HTML + React'in option['text'])==(version in react_versions))
                    current=next(item for item in options if item['text'].startswith('3.36.1 · '))
                    check(f'{width} compatibility marker preserves current and Preview labels','Current version'in current['text']and'Preview'in current['text'])
                    versions.select_option(current['value'])
                    expect(setup.locator('.script-version-summary')).to_contain_text('HTML + React')
                    expect(setup.get_by_role('note').filter(has_text='full ad wrapper')).to_contain_text('Prebid, Sticky')
                    screenshot('react-full-setup')
                    gam=next(item for item in options if item['text'].startswith('3.34.1 · '));versions.select_option(gam['value'])
                    expect(setup.get_by_role('note').filter(has_text='display pilot')).to_contain_text('GAM / AdX only and ordinary display positions')
                    expect(setup.get_by_role('note').filter(has_text='display pilot')).to_contain_text('Use the supplied integration kit')
                    screenshot('react-gam-setup')
                    future=next(item for item in options if item['text'].split(' · ')[0]=='3.36.2');versions.select_option(future['value'])
                    expect(setup.locator('.script-version-summary')).not_to_contain_text('HTML + React')
                    expect(setup.get_by_role('note').filter(has_text='supplied integration kit')).to_have_count(0)
                    page.get_by_role('button',name='Cancel setup changes',exact=True).click()
                    expect(button).to_be_enabled();check(f'{width} compatibility review does not save setup',state()['posts']==[])
                if old:
                    expect(select).to_have_count(0)
                    button.click()
                    expect(page.get_by_text('Package saved in Releases. Your settings are unchanged.', exact=True)).to_be_visible()
                    payload = state()['posts'][-1]
                    check(f'{width} legacy Generate keeps previous fields', set(payload) == {'action', 'revision', 'notes'})
                    screenshot('legacy')
                else:
                    expect(select).to_have_value('both')
                    check(f'{width} default contains both installation examples')
                    screenshot('loaded')
                    select.select_option('react'); notes.fill('React handoff')
                    flags['failPost'] = True; button.click()
                    expect(page.get_by_text('Synthetic generation unavailable. Retry.', exact=True)).to_be_visible()
                    expect(select).to_have_value('react'); expect(notes).to_have_value('React handoff')
                    check(f'{width} failed Generate preserves format and version name')
                    screenshot('error')
                    flags['holdPost'] = True; button.click()
                    expect(page.get_by_role('button', name='Working…', exact=True)).to_be_disabled()
                    expect(select).to_be_disabled()
                    check(f'{width} generation shows busy state and prevents format change')
                    screenshot('working')
                    pending = held.pop(); fulfill(pending, send(base, 'POST', pending.request.post_data))
                    expect(page.get_by_text('React integration package saved in Releases. Your settings are unchanged.', exact=True)).to_be_visible()
                    expect(page.get_by_text('React handoff', exact=True)).to_be_visible()
                    check(f'{width} retry sends selected format', state()['posts'][-1]['integrationKitFormat'] == 'react')
                    screenshot('saved')
                    page.reload(wait_until='networkidle')
                    expect(page.get_by_text('React handoff', exact=True)).to_be_visible()
                    with page.expect_download() as downloading:
                        page.get_by_role('button', name='Download saved ZIP', exact=True).click()
                    download = downloading.value
                    path = OUT / f'reopened-react-{width}-{scenario}.zip'; download.save_as(path)
                    with zipfile.ZipFile(path) as archive:
                        names = archive.namelist()
                        check(f'{width} saved download includes React source', 'integration/react/AdRuntime.tsx' in names)
                        check(f'{width} saved download excludes unselected HTML example', 'integration/html/index.html' not in names)
                        check(f'{width} reopening preserves selected package format', json.loads(archive.read('integration/manifest.json'))['format'] == 'react')
                        if document_only:
                            check(f'{width} saved loader matches '+document_version, (b'preloadScripts' in archive.read('integration/shared/ad-runtime-loader.js')) == (document_version in ['3.36.0','3.36.1']))
                            check(f'{width} document-only download has no fabricated React display position', json.loads(archive.read('integration/manifest.json'))['positions'] == [])
                            check(f'{width} document-only download preserves normalized document formats', json.loads(archive.read('config.json'))['managedDisplay']['documentUnits'] == [{'id':'Overlay','format':'takeover'},{'id':'Interstitial','format':'interstitial-fallback'}])
                            check(f'{width} document-only download retains selected runtime '+document_version, json.loads(archive.read('config.json'))['runtime']['runtimeVersion'] == document_version)
                    check(f'{width} generated choice does not mutate publisher settings', state()['settingsChanged'] is False)
                    screenshot('reopened')
            finally:
                page.close(); proc.stdin.close(); proc.wait(timeout=20)
    check('no browser execution errors', not errors)
    check('no external requests', not external)
    result = {'passed': True, 'checks': checks, 'count': len(checks), 'browser': browser.version, 'errors': errors, 'external': external,
              'scope': 'Actual minified Generate UI, controlled API responses and synthetic saved ZIPs; no hosted UI or real database claim.'}
    (OUT / 'result.json').write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps({'passed': True, 'checks': len(checks), 'browser': browser.version}))
    browser.close()
