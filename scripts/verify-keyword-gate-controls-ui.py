"""Actual minified controls UI and real API, with synthetic SQLite data only."""
import base64
import json
import os
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / '.generated/keyword-gate-controls-ui'
OUT.mkdir(parents=True, exist_ok=True)
checks, errors, external = [], [], []


def check(name, condition=True):
    assert condition, name
    checks.append(name)


with sync_playwright() as playwright:
    launch = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
    if os.environ.get('CHROMIUM_PATH'):
        launch['executable_path'] = os.environ['CHROMIUM_PATH']
    browser = playwright.chromium.launch(**launch)
    browser_version = browser.version
    for width in [1440, 390]:
        for mode in ['normal', 'old-on', 'invalid-saved']:
            command = ['node', '--experimental-strip-types', 'scripts/keyword-gate-controls-ui-fixture.mjs']
            if mode != 'normal':
                command.append('--' + mode)
            proc = subprocess.Popen(command, cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
            fixture = json.loads(proc.stdout.readline())
            assert fixture['ready']
            base, origin = fixture['base'], fixture['origin']
            page = browser.new_page(viewport={'width': width, 'height': 1000})
            page.on('pageerror', lambda error: errors.append(str(error)))
            held, puts = [], []
            flags = {'holdGet': True, 'holdPut': False, 'failPut': False}

            def send(path, method='GET', body=None):
                proc.stdin.write(json.dumps({'path': path, 'method': method, 'body': body}) + '\n')
                proc.stdin.flush()
                value = json.loads(proc.stdout.readline())
                assert 'error' not in value, value
                return value

            def fulfill(route, value):
                route.fulfill(status=value['status'], headers=value['headers'], body=base64.b64decode(value['body']))

            def route_request(route):
                req, url = route.request, urlsplit(route.request.url)
                if url.netloc != urlsplit(origin).netloc:
                    external.append(req.url)
                    route.abort()
                    return
                if url.path == base and req.method == 'GET' and flags['holdGet']:
                    flags['holdGet'] = False
                    held.append(route)
                    return
                if url.path == base and req.method == 'PUT':
                    puts.append(json.loads(req.post_data))
                    if flags['failPut']:
                        flags['failPut'] = False
                        route.fulfill(status=503, content_type='application/json', body=json.dumps({'error': 'Synthetic save unavailable. Retry.'}))
                        return
                    if flags['holdPut']:
                        flags['holdPut'] = False
                        held.append(route)
                        return
                fulfill(route, send(url.path, req.method, req.post_data))

            def config():
                value = send('/__fixture/config')
                assert value['status'] == 200
                return json.loads(base64.b64decode(value['body']))

            def screenshot(name):
                check(f'{width} {mode} {name} no horizontal overflow', page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'))
                page.screenshot(path=str(OUT / f'{name}-{mode}-{width}.png'), full_page=True)

            page.route('**/*', route_request)
            try:
                page.goto(origin + '/', wait_until='domcontentloaded')
                expect(page.get_by_text('Loading runtime controls…', exact=True)).to_be_visible()
                screenshot('loading')
                assert len(held) == 1
                fulfill(held.pop(), send(base))
                card = page.locator('.runtime-keyword-gate')
                expect(card.get_by_role('heading', name='Skip Prebid by key-value')).to_be_visible()
                toggle = card.get_by_role('checkbox', name='Enable key-value Prebid rule', exact=False)
                pause = card.get_by_role('checkbox', name='Pause automatic refresh while matched', exact=False)
                key, values = card.get_by_label('Publisher key', exact=True), card.get_by_label('Matching values', exact=True)
                save = page.get_by_role('button', name='Save runtime controls', exact=True)
                expect(pause).to_be_checked()
                card.scroll_into_view_if_needed()
                screenshot('loaded')
                if mode == 'normal':
                    expect(toggle).not_to_be_checked()
                    expect(toggle).to_be_enabled()
                    key.fill('audience')
                    values.fill('New\nNew')
                    toggle.check()
                    save.click()
                    expect(page.get_by_role('alert')).to_contain_text('Matching values must be unique')
                    expect(values).to_have_value('New\nNew')
                    check(f'{width} invalid edit blocked before PUT', not puts)
                    screenshot('validation-error')
                    values.fill('New\nWelcome')
                    pause.uncheck()
                    flags['failPut'] = True
                    save.click()
                    expect(page.get_by_role('alert')).to_contain_text('Synthetic save unavailable')
                    expect(key).to_have_value('audience')
                    expect(values).to_have_value('New\nWelcome')
                    expect(pause).not_to_be_checked()
                    screenshot('save-error')
                    flags['holdPut'] = True
                    save.click()
                    expect(page.get_by_role('button', name='Saving…', exact=True)).to_be_disabled()
                    expect(key).to_be_disabled()
                    screenshot('saving')
                    route = held.pop()
                    fulfill(route, send(base, 'PUT', route.request.post_data))
                    expect(page.get_by_role('status').filter(has_text='Runtime controls saved.')).to_be_visible()
                    saved = config()['config']['runtimeControls']['keywordGate']
                    check(f'{width} exact manual rule and pause persist', saved == {'enabled': True, 'key': 'audience', 'values': ['New', 'Welcome'], 'pauseRefresh': False})
                    page.get_by_role('button', name='Refresh', exact=True).click()
                    expect(values).to_have_value('New\nWelcome')
                    expect(toggle).to_be_checked()
                    expect(pause).not_to_be_checked()
                    screenshot('saved-reloaded')
                elif mode == 'old-on':
                    expect(toggle).to_be_checked()
                    expect(toggle).to_be_enabled()
                    expect(card.get_by_role('status')).to_contain_text('Choose and save a supported script with key-value controls before enabling this rule.')
                    save.click()
                    expect(page.get_by_role('status').filter(has_text='Runtime controls saved. Review')).to_be_visible()
                    check(f'{width} unrelated save omits untouched incompatible rule', 'keywordGate' not in puts[-1])
                    check(f'{width} saved unsupported ON retained', config()['config']['runtimeControls']['keywordGate']['enabled'])
                    toggle.uncheck()
                    save.click()
                    expect(page.get_by_role('status').filter(has_text='Runtime controls saved.')).to_be_visible()
                    expect(toggle).to_be_disabled()
                    check(f'{width} unsupported OFF recovery keeps manual values', config()['config']['runtimeControls']['keywordGate'] == {'enabled': False, 'key': 'audience', 'values': ['welcome'], 'pauseRefresh': True})
                    screenshot('unsupported-off-recovery')
                else:
                    expect(card.get_by_role('status')).to_contain_text('Saved key-value Prebid settings need review')
                    save.click()
                    expect(page.get_by_role('status').filter(has_text='Runtime controls saved. Review')).to_be_visible()
                    check(f'{width} malformed raw settings retained on unrelated save', config()['config']['runtimeControls']['keywordGate']['unknown'] == 'keep')
                    card.get_by_role('button', name='Reset key-value Prebid rule to off', exact=True).click()
                    save.click()
                    expect(page.get_by_role('status').filter(has_text='Runtime controls saved.')).to_be_visible()
                    check(f'{width} explicit reset recovers malformed rule', config()['config']['runtimeControls']['keywordGate'] == {'enabled': False, 'key': '', 'values': [], 'pauseRefresh': True})
                    screenshot('malformed-reset')
                check(f'{width} {mode} no artifact writes', not config()['puts'])
            finally:
                page.close()
                proc.stdin.close()
                proc.terminate()
                proc.wait(timeout=15)
    browser.close()
check('No browser errors or external requests', not errors and not external)
(OUT / 'result.json').write_text(json.dumps({'passed': True, 'checks': checks, 'errors': errors, 'external': external, 'scope': fixture['scope'], 'browserVersion': browser_version, 'browserExecutable': os.environ.get('CHROMIUM_PATH', 'playwright-default')}, indent=2))
print(json.dumps({'passed': True, 'checks': len(checks), 'evidence': str(OUT)}))
