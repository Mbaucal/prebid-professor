"""Focused actual MAIN placement editor, real CAS/SQLite, no generated ads or remote traffic."""
import argparse
import base64
import json
import os
import subprocess
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser()
parser.add_argument('--out', type=Path, default=ROOT / '.generated/placement-signals-ui')
args = parser.parse_args()
OUT = args.out.resolve()
OUT.mkdir(parents=True, exist_ok=True)
results = []


def verify(browser, width):
    log = (OUT / f'fixture-{width}.log').open('w')
    process = subprocess.Popen([
        'node', '--experimental-strip-types', '--experimental-loader',
        './tests/support/ts-extension-loader.mjs', 'scripts/placement-signals-ui-fixture.mjs',
    ], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True)
    ready = json.loads(process.stdout.readline())
    assert ready['ready'], ready
    origin = ready['origin']
    endpoint = '/api/publishers/alpha-site/builtin-site-settings'
    beta = '/api/publishers/beta-site/builtin-site-settings'
    errors, external, checks, requests, held = [], [], [], [], []
    mode = {'read': True, 'hold': False, 'invalid': False}
    page = None

    def send(path, method='GET', body=None):
        process.stdin.write(json.dumps({'path': path, 'method': method, 'body': body}) + '\n')
        process.stdin.flush()
        line = process.stdout.readline()
        assert line, f'Fixture stopped; inspect fixture-{width}.log'
        response = json.loads(line)
        assert 'error' not in response, response
        return response

    def data(path=endpoint, body=None):
        response = send(path, 'POST' if body is not None else 'GET', None if body is None else json.dumps(body))
        payload = json.loads(base64.b64decode(response['body']))
        assert response['status'] == 200, payload
        return payload

    def fulfill(route, response):
        route.fulfill(status=response['status'], headers=response['headers'], body=base64.b64decode(response['body']))

    def routing(route):
        request = route.request
        url = urlsplit(request.url)
        if url.scheme + '://' + url.netloc != origin:
            external.append(request.url)
            route.abort()
            return
        body = request.post_data
        settings = url.path.endswith('/builtin-site-settings')
        if settings and request.method == 'POST' and mode['invalid']:
            mode['invalid'] = False
            invalid = json.loads(body)
            invalid['position']['signals']['devices']['mobile'] = 2
            body = json.dumps(invalid)
        response = send(url.path, request.method, body)
        requests.append({'path': url.path, 'method': request.method, 'status': response['status']})
        if settings and request.method == 'GET' and mode['read']:
            mode['read'] = False
            held.append((route, response))
        elif settings and request.method == 'POST' and mode['hold']:
            mode['hold'] = False
            assert response['status'] == 200, response
            held.append((route, response))
        else:
            fulfill(route, response)

    def check(name, value=True):
        assert value, name
        checks.append(name)
        print(f'PASS {width}: {name}', flush=True)

    def screen(name):
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), name
        page.screenshot(path=str(OUT / f'{name}-{width}.png'), full_page=True)

    def configure():
        panel.get_by_role('button', name='Configure Billboard', exact=True).click()
        expect(panel.get_by_label('Ad position', exact=True)).to_be_visible()

    def reload():
        panel.get_by_role('button', name='Reload saved settings', exact=True).click()
        expect(panel.get_by_role('status')).to_have_text('Saved settings loaded.')
        configure()

    def save():
        panel.get_by_role('button', name='Save position settings', exact=True).click()
        expect(panel.get_by_role('status')).to_have_text('Position settings saved. They apply to the next generated package.')

    try:
        page = browser.new_page(viewport={'width': width, 'height': 900})
        page.route('**/*', routing)
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('dialog', lambda dialog: dialog.accept())
        page.goto(origin + '/')
        panel = page.get_by_role('region', name='Ad position display settings', exact=True)
        expect(panel.get_by_text('Loading saved site settings…', exact=True)).to_be_visible()
        check('loading shown before editable values', len(held) == 1)
        screen('loading')
        fulfill(*held.pop())
        configure()
        expect(panel.get_by_label('Ad position', exact=True)).to_have_value('0')
        expect(panel.get_by_text('Placement signals apply with script 3.29.0.', exact=False)).to_be_visible()
        check('older selection remains selected with honest unknown default', data()['selected']['runtimeVersion'] == '3.28.0')
        panel.get_by_label('Ad position', exact=True).select_option('1')
        panel.get_by_text('Device position overrides', exact=True).click()
        panel.get_by_label('Mobile ad position', exact=True).select_option('0')
        expect(panel.get_by_label('Desktop ad position', exact=True)).to_have_value('inherit')
        panel.get_by_text('Advanced placement identity', exact=True).click()
        panel.get_by_label('GPID override', exact=True).fill('/123/alpha/Billboard-exact')
        screen('edited')
        mode['hold'] = True
        panel.get_by_role('button', name='Save position settings', exact=True).click()
        expect(panel.get_by_role('button', name='Saving…', exact=True)).to_be_disabled()
        expect(panel.get_by_label('Ad position', exact=True)).to_be_disabled()
        expect(panel.get_by_role('status')).to_have_text('Saving position settings…')
        check('pending save disables editing and never claims success', len(held) == 1)
        screen('saving')
        route, _ = held.pop()
        route.fulfill(status=503, content_type='application/json', body=json.dumps({'error': 'Synthetic reply lost after committed save.'}))
        expect(panel.get_by_role('status')).to_contain_text('Your entries are kept')
        expect(panel.get_by_label('GPID override', exact=True)).to_have_value('/123/alpha/Billboard-exact')
        expect(panel.get_by_role('button', name='Save position settings', exact=True)).to_be_disabled()
        check('uncertain committed save keeps entries and requires read recovery', data()['positions'][0]['signals']['devices']['mobile'] == 0)
        screen('uncertain-save')
        reload()
        expect(panel.get_by_label('Ad position', exact=True)).to_have_value('1')
        panel.get_by_text('Device position overrides', exact=True).click()
        expect(panel.get_by_label('Mobile ad position', exact=True)).to_have_value('0')
        panel.get_by_text('Advanced placement identity', exact=True).click()
        expect(panel.get_by_label('GPID override', exact=True)).to_have_value('/123/alpha/Billboard-exact')
        panel.get_by_label('GPID override', exact=True).fill('')
        save()
        signals = data()['positions'][0]['signals']
        check('explicit GPID clear restores automatic while preserving mobile zero', signals == {'pos': 1, 'devices': {'mobile': 0}})
        configure()
        panel.get_by_text('Advanced placement identity', exact=True).click()
        panel.get_by_label('GPID override', exact=True).fill('unsaved-kept-after-422')
        before = data()['revision']
        mode['invalid'] = True
        panel.get_by_role('button', name='Save position settings', exact=True).click()
        expect(panel.get_by_role('status')).to_contain_text('mobile ad position must be')
        expect(panel.get_by_label('GPID override', exact=True)).to_have_value('unsaved-kept-after-422')
        check('real API422 leaves saved data intact and keeps the draft', data()['revision'] == before)
        screen('validation-error')
        reload()
        saved = data()
        data(body={'action': 'position', 'revision': saved['revision'], 'position': {'code': 'Billboard', 'display': 'standard', 'overlay': None, 'lazy': None, 'signals': {'pos': 3, 'devices': {'mobile': 0}}}})
        panel.get_by_label('Ad position', exact=True).select_option('6')
        panel.get_by_role('button', name='Save position settings', exact=True).click()
        expect(panel.get_by_role('status')).to_contain_text('Reload before saving')
        expect(panel.get_by_label('Ad position', exact=True)).to_have_value('6')
        expect(panel.get_by_role('button', name='Save position settings', exact=True)).to_be_disabled()
        check('real revision conflict preserves the unsaved choice', data()['positions'][0]['signals']['pos'] == 3)
        screen('conflict')
        reload()
        expect(panel.get_by_label('Ad position', exact=True)).to_have_value('3')
        panel.get_by_label('Ad position', exact=True).select_option('4')
        mode['hold'] = True
        panel.get_by_role('button', name='Save position settings', exact=True).click()
        expect(panel.get_by_role('button', name='Saving…', exact=True)).to_be_disabled()
        assert len(held) == 1
        page.get_by_role('button', name='Beta site', exact=True).click()
        expect(panel.get_by_text('Beta site · beta-site.example.invalid', exact=True)).to_be_visible()
        configure()
        expect(panel.get_by_label('Ad position', exact=True)).to_have_value('0')
        fulfill(*held.pop())
        expect(panel.get_by_label('Ad position', exact=True)).to_have_value('0')
        expect(panel.get_by_text('Beta site · beta-site.example.invalid', exact=True)).to_be_visible()
        check('late response cannot apply Alpha settings to Beta site', not any(row['path'] == beta and row['method'] == 'POST' for row in requests))
        screen('site-context')
        page.get_by_role('button', name='Alpha site', exact=True).click()
        expect(panel.get_by_text('Alpha site · alpha-site.example.invalid', exact=True)).to_be_visible()
        configure()
        expect(panel.get_by_label('Ad position', exact=True)).to_have_value('4')
        panel.get_by_role('button', name='Clear placement signals', exact=True).click()
        save()
        check('all-default clear removes metadata without changing the selected script', data()['positions'][0]['signals'] == {'pos': 0, 'devices': {}} and data()['selected']['runtimeVersion'] == '3.28.0')
        check('no horizontal overflow, browser errors or external requests', not errors and not external and page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'))
        return {'width': width, 'passed': True, 'checks': checks, 'pageErrors': errors, 'externalRequests': external, 'requests': requests, 'scope': ready['scope']}
    except Exception as error:
        if page:
            page.screenshot(path=str(OUT / f'failure-{width}.png'), full_page=True)
        (OUT / f'failure-{width}.json').write_text(json.dumps({'error': repr(error), 'checks': checks, 'pageErrors': errors, 'externalRequests': external, 'requests': requests}, indent=2) + '\n')
        raise
    finally:
        if page:
            page.close()
        process.stdin.close()
        process.wait(timeout=15)
        log.close()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox', '--disable-dev-shm-usage'])
    try:
        for width in [1440, 390]:
            results.append(verify(browser, width))
    finally:
        browser.close()
(OUT / 'result.json').write_text(json.dumps({'passed': True, 'results': results}, indent=2) + '\n')
print(json.dumps({'passed': True, 'viewports': len(results), 'checks': sum(len(row['checks']) for row in results)}), flush=True)
