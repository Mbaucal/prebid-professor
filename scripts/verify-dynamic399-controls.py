"""Actual minified controls UI/API; synthetic local stores, all HTTP intercepted."""
import base64
import json
import os
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parent.parent
out = root / '.generated/dynamic399-controls-evidence'
out.mkdir(parents=True, exist_ok=True)
origin = 'https://dynamic-controls.fixture.invalid'
results = []

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), args=['--no-sandbox'])
    for width in [1440, 390]:
        proc = subprocess.Popen(['node', 'scripts/dynamic399-controls-fixture.mjs'], cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        assert json.loads(proc.stdout.readline())['ready']
        page = browser.new_page(viewport={'width': width, 'height': 1000})
        errors, writes, pending = [], [], []
        fault = {'method': None, 'kind': None, 'hold': None}
        page.on('pageerror', lambda error: errors.append(str(error)))

        def send(path, method='GET', body=None):
            proc.stdin.write(json.dumps({'path': path, 'method': method, 'body': None if body is None else json.dumps(body)}) + '\n')
            proc.stdin.flush()
            value = json.loads(proc.stdout.readline())
            assert 'error' not in value, value
            return value

        def data(path):
            value = send(path)
            assert value['status'] == 200, value
            return json.loads(base64.b64decode(value['body']))

        def fulfill(route, value):
            route.fulfill(status=value['status'], headers=value['headers'], body=base64.b64decode(value['body']))

        def route(r):
            request, url = r.request, urlsplit(r.request.url)
            assert url.netloc == 'dynamic-controls.fixture.invalid', request.url
            controls = url.path.endswith('/runtime-controls')
            body = json.loads(request.post_data) if request.post_data else None
            if controls and request.method == 'PUT':
                writes.append(body)
            if controls and fault['method'] == request.method:
                kind, fault['method'] = fault['kind'], None
                if kind == 'network':
                    r.abort('failed')
                else:
                    r.fulfill(status=kind, content_type='application/json', body=json.dumps({'error': f'Synthetic {kind} recovery'}))
                return
            value = send(url.path, request.method, body)
            if controls and fault['hold'] == request.method:
                fault['hold'] = None
                pending.append((r, value))
                return
            fulfill(r, value)

        page.route('**/*', route)
        main = lambda: page.get_by_role('checkbox', name='Use dynamic floor model', exact=False)
        endpoint = lambda: page.get_by_role('textbox', name='HTTPS model endpoint', exact=True)
        save = lambda: page.get_by_role('button', name='Save runtime controls', exact=True)
        status = lambda: page.get_by_role('status').filter(has_text='Runtime controls saved')

        def reset():
            assert not pending
            send('/__fixture/reset', 'POST')
            fault.update({'method': None, 'kind': None, 'hold': None})
            page.goto(origin, wait_until='domcontentloaded')
            expect(main()).to_be_visible()

        def screen(name):
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Horizontal overflow'
            page.locator('.runtime-dynamic-floors').scroll_into_view_if_needed()
            page.screenshot(path=str(out / f'{name}-{width}.png'), full_page=True)

        try:
            reset()
            expect(main()).not_to_be_checked()
            expect(main()).to_be_enabled()
            endpoint().fill('https://publisher.fixture.invalid/floors.json?version=two')
            main().check()
            fault['hold'] = 'PUT'
            save().click()
            expect(page.get_by_role('button', name='Saving…', exact=True)).to_be_disabled()
            expect(endpoint()).to_be_disabled()
            assert len(pending) == 1
            fulfill(*pending.pop())
            expect(status()).to_be_visible()
            assert data('/__fixture/snapshot')['a']['dynamicFloors'] == {'enabled': True, 'endpoint': 'https://publisher.fixture.invalid/floors.json?version=two'}
            page.reload(wait_until='domcontentloaded')
            expect(main()).to_be_checked()
            expect(endpoint()).to_have_value('https://publisher.fixture.invalid/floors.json?version=two')
            screen('saved-model')
            results.append({'width': width, 'case': 'default-off-save-loading-reopen', 'pass': True})

            before = len(writes)
            endpoint().fill('http://publisher.fixture.invalid/invalid.json')
            save().click()
            expect(page.get_by_role('alert')).to_contain_text('HTTPS')
            expect(endpoint()).to_have_value('http://publisher.fixture.invalid/invalid.json')
            assert len(writes) == before

            for kind in [422, 409, 500, 'network']:
                reset()
                endpoint().fill('https://publisher.fixture.invalid/retry.json')
                main().check()
                fault.update({'method': 'PUT', 'kind': kind})
                save().click()
                expect(page.get_by_role('alert')).to_be_visible()
                expect(main()).to_be_checked()
                expect(endpoint()).to_have_value('https://publisher.fixture.invalid/retry.json')
                expect(save()).to_be_enabled()
                save().click()
                expect(status()).to_be_visible()
                expect(page.get_by_role('alert')).to_have_count(0)
            results.append({'width': width, 'case': 'invalid-endpoint-and-save-errors-preserve-retry', 'pass': True})

            reset()
            endpoint().fill('https://publisher.fixture.invalid/unsaved.json')
            fault.update({'method': 'GET', 'kind': 500})
            page.get_by_role('button', name='Refresh', exact=True).click()
            expect(page.get_by_role('alert')).to_be_visible()
            expect(endpoint()).to_have_value('https://publisher.fixture.invalid/unsaved.json')
            save().click()
            expect(status()).to_be_visible()
            assert data('/__fixture/snapshot')['a']['dynamicFloors']['endpoint'].endswith('/unsaved.json')

            raw = {'enabled': True, 'endpoint': 'http://old.fixture.invalid/model.json', 'unknownSavedField': 'preserve'}
            send('/__fixture/settings', 'POST', {'dynamicFloors': raw})
            page.reload(wait_until='domcontentloaded')
            expect(page.get_by_text('Unedited settings are kept when you save other controls.', exact=False)).to_be_visible()
            page.get_by_role('spinbutton', name='Global hard floor', exact=True).fill('0.12')
            save().click()
            expect(status()).to_contain_text('Review the marked settings')
            assert 'dynamicFloors' not in writes[-1]
            assert data('/__fixture/snapshot')['a']['dynamicFloors'] == raw
            screen('saved-settings-recovery')
            page.get_by_role('button', name='Reset dynamic floor settings to off', exact=True).click()
            save().click()
            expect(status()).to_be_visible()
            assert data('/__fixture/snapshot')['a']['dynamicFloors'] == {'enabled': False, 'endpoint': ''}
            expect(page.get_by_role('button', name='Reset dynamic floor settings to off', exact=True)).to_have_count(0)
            results.append({'width': width, 'case': 'failed-refresh-and-malformed-saved-recovery', 'pass': True})

            reset()
            send('/__fixture/settings', 'POST', {'runtimeSupported': False, 'dynamicFloors': {'enabled': True, 'endpoint': 'https://publisher.fixture.invalid/keep.json'}})
            page.reload(wait_until='domcontentloaded')
            expect(main()).to_be_checked()
            expect(main()).to_be_enabled()
            main().uncheck()
            save().click()
            expect(status()).to_be_visible()
            assert data('/__fixture/snapshot')['a']['dynamicFloors'] == {'enabled': False, 'endpoint': 'https://publisher.fixture.invalid/keep.json'}

            reset()
            endpoint().fill('https://publisher.fixture.invalid/old-response.json')
            fault['hold'] = 'PUT'
            save().click()
            expect(page.get_by_role('button', name='Saving…', exact=True)).to_be_visible()
            page.get_by_role('button', name='Site B', exact=True).click()
            expect(endpoint()).to_have_value('https://publisher.fixture.invalid/site-b.json')
            page.get_by_role('button', name='Site A', exact=True).click()
            expect(endpoint()).to_have_value('https://publisher.fixture.invalid/old-response.json')
            endpoint().fill('https://publisher.fixture.invalid/new-unsaved.json')
            fulfill(*pending.pop())
            expect(endpoint()).to_have_value('https://publisher.fixture.invalid/new-unsaved.json')
            expect(save()).to_be_enabled()
            results.append({'width': width, 'case': 'unsupported-off-recovery-and-late-site-response', 'pass': True})

            reset()
            fault.update({'method': 'GET', 'kind': 500})
            page.reload(wait_until='domcontentloaded')
            expect(page.get_by_role('button', name='Retry', exact=True)).to_be_visible()
            page.get_by_role('button', name='Retry', exact=True).click()
            expect(main()).to_be_visible()
            assert not errors, errors
        finally:
            page.close()
            proc.stdin.close()
            proc.wait(timeout=10)
    browser.close()

(out / 'results.json').write_text(json.dumps(results, indent=2) + '\n')
print(json.dumps({'passed': len(results), 'results': results, 'evidence': str(out)}, indent=2))
