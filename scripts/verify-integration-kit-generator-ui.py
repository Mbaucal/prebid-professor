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

def check(name, condition=True):
    assert condition, name
    checks.append(name)

with sync_playwright() as pw:
    launch = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
    if os.environ.get('CHROMIUM_PATH'):
        launch['executable_path'] = os.environ['CHROMIUM_PATH']
    browser = pw.chromium.launch(**launch)
    for width in [1440, 390]:
        for old,document_version in [(False,None),(True,None),(False,'3.35.3'),(False,'3.35.4')]:
            document_only=document_version is not None
            scenario='document-only-'+document_version if document_only else str(old)
            proc = subprocess.Popen(['node', 'scripts/integration-kit-generator-ui-fixture.mjs'] + (['--old'] if old else ['--document-only','--version',document_version] if document_only else []), cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
            fixture = json.loads(proc.stdout.readline())
            if document_only:assert fixture['runtimeVersion']==document_version
            origin, base = fixture['origin'], fixture['base']
            page = browser.new_page(viewport={'width': width, 'height': 1000}, accept_downloads=True)
            page.on('pageerror', lambda error: errors.append(str(error)))
            flags = {'holdGet': True, 'holdPost': False, 'failPost': False}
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
