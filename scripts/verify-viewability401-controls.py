"""Real minified React/API contract checks, local SQLite/R2 only; all HTTP intercepted."""
import base64
import json
import os
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parent.parent
out = root / '.generated/viewability401-controls-evidence'
out.mkdir(parents=True, exist_ok=True)
origin = 'https://viewability-controls.fixture.invalid'
results = []

with sync_playwright() as pw:
    launch = {'headless': True, 'args': ['--no-sandbox']}
    if os.environ.get('CHROMIUM_PATH'):
        launch['executable_path'] = os.environ['CHROMIUM_PATH']
    browser = pw.chromium.launch(**launch)
    for width in [1440, 390]:
        proc = subprocess.Popen(['node', 'scripts/viewability401-controls-fixture.mjs'], cwd=root,
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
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
            assert value['status'] == 200
            return json.loads(base64.b64decode(value['body']))

        def set_config(site='a', **values):
            assert send('/__fixture/settings', 'POST', {'site': site, **values})['status'] == 200

        def fulfill(route, value):
            route.fulfill(status=value['status'], headers=value['headers'], body=base64.b64decode(value['body']))

        def route(r):
            request = r.request
            url = urlsplit(request.url)
            assert url.netloc == 'viewability-controls.fixture.invalid', request.url
            method = request.method
            controls = url.path.endswith('/runtime-controls')
            body = json.loads(request.post_data) if request.post_data else None
            if controls and method == 'PUT':
                writes.append({'path': url.path, 'body': body})
            if controls and fault['method'] == method:
                kind = fault['kind']
                fault['method'] = None
                if kind == 'network':
                    r.abort('failed')
                    return
                r.fulfill(status=kind, content_type='application/json', body=json.dumps({'ok': False, 'error': f'Synthetic {kind} recovery'}))
                return
            value = send(url.path + ('?' + url.query if url.query else ''), method, body)
            if controls and fault['hold'] == method:
                fault['hold'] = None
                pending.append((r, value))
                return
            fulfill(r, value)

        page.route('**/*', route)
        main = lambda: page.get_by_role('checkbox', name='Report Prebid bid viewability', exact=False)
        pixels = lambda: page.get_by_role('checkbox', name='Allow viewability tracking pixels', exact=False)
        save = lambda: page.get_by_role('button', name='Save runtime controls', exact=True)
        refresh = lambda: page.get_by_role('button', name='Refresh', exact=True)

        def screen(name):
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Horizontal overflow'
            card = page.get_by_role('heading', name='Bid viewability feedback', exact=True).locator('..').locator('..').locator('..')
            assert card.locator('input[type=checkbox]').count() == 2
            card.scroll_into_view_if_needed()
            page.screenshot(path=str(out / f'{name}-{width}.png'), full_page=True)

        def reset_page():
            assert not pending
            send('/__fixture/reset', 'POST')
            fault.update({'method': None, 'kind': None, 'hold': None})
            page.goto(origin, wait_until='domcontentloaded')
            expect(main()).to_be_visible()

        try:
            reset_page()
            expect(main()).not_to_be_checked()
            expect(pixels()).not_to_be_checked()
            expect(pixels()).to_be_disabled()
            main().check()
            expect(pixels()).to_be_enabled()
            save().click()
            expect(page.get_by_role('status').filter(has_text='Runtime controls saved')).to_be_visible()
            assert data('/__fixture/snapshot')['a']['flags'] == {'enabled': True, 'firePixels': False}
            page.reload(wait_until='domcontentloaded')
            expect(main()).to_be_checked()
            expect(pixels()).not_to_be_checked()
            pixels().check()
            save().click()
            expect(page.get_by_role('status').filter(has_text='Runtime controls saved')).to_be_visible()
            page.reload(wait_until='domcontentloaded')
            expect(main()).to_be_checked()
            expect(pixels()).to_be_checked()
            screen('saved-feedback-and-trackers')
            results.append({'width': width, 'case': 'default-off-and-independent-save-reopen', 'pass': True})

            for kind in [422, 409, 500, 'network']:
                reset_page()
                main().check()
                pixels().check()
                fault.update({'method': 'PUT', 'kind': kind})
                save().click()
                expect(page.get_by_role('alert')).to_be_visible()
                expect(page.get_by_role('alert')).to_be_focused()
                assert page.get_by_role('alert').evaluate('(node) => {const r=node.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}')
                expect(main()).to_be_checked()
                expect(pixels()).to_be_checked()
                expect(save()).to_be_enabled()
                assert data('/__fixture/snapshot')['a']['flags'] == {'enabled': False, 'firePixels': False}
                save().click()
                expect(page.get_by_role('status').filter(has_text='Runtime controls saved')).to_be_visible()
                expect(page.get_by_role('alert')).to_have_count(0)
                results.append({'width': width, 'case': f'put-{kind}-edits-and-retry', 'pass': True})

            reset_page()
            main().check()
            fault.update({'method': 'GET', 'kind': 503})
            refresh().click()
            expect(page.get_by_role('alert')).to_contain_text('503 recovery')
            expect(main()).to_be_checked()
            screen('refresh-error-preserves-edits')
            save().click()
            expect(page.get_by_role('status').filter(has_text='Runtime controls saved')).to_be_visible()
            results.append({'width': width, 'case': 'failed-refresh-preserves-edit-and-save', 'pass': True})

            send('/__fixture/reset', 'POST')
            fault.update({'method': 'GET', 'kind': 503, 'hold': None})
            page.goto(origin, wait_until='domcontentloaded')
            expect(page.get_by_text('Synthetic 503 recovery', exact=True)).to_be_visible()
            expect(main()).to_have_count(0)
            page.get_by_role('button', name='Retry', exact=True).click()
            expect(main()).to_be_visible()
            expect(main()).not_to_be_checked()
            results.append({'width': width, 'case': 'initial-read-error-and-retry', 'pass': True})

            reset_page()
            set_config(runtimeSupported=False, flags={'enabled': True, 'firePixels': True})
            page.reload(wait_until='domcontentloaded')
            expect(main()).to_be_checked()
            expect(pixels()).to_be_checked()
            expect(page.get_by_role('status').filter(has_text='Saved feedback needs review')).to_be_visible()
            page.get_by_label('Global hard floor', exact=True).fill('0.12')
            save().click()
            expect(page.get_by_role('status').filter(has_text='Runtime controls saved')).to_be_visible()
            assert data('/__fixture/snapshot')['a']['flags'] == {'enabled': True, 'firePixels': True}
            screen('saved-unsupported-visible')
            main().uncheck()
            expect(pixels()).not_to_be_checked()
            save().click()
            expect(page.get_by_role('status').filter(has_text='Runtime controls saved')).to_be_visible()
            expect(main()).to_be_disabled()
            expect(pixels()).to_be_disabled()
            results.append({'width': width, 'case': 'unsupported-on-preserved-and-explicit-off', 'pass': True})

            reset_page()
            set_config(flags={'enabled': False, 'firePixels': True})
            page.reload(wait_until='domcontentloaded')
            expect(main()).not_to_be_checked()
            expect(main()).to_be_disabled()
            expect(pixels()).to_be_checked()
            expect(pixels()).to_be_enabled()
            pixels().uncheck()
            save().click()
            expect(page.get_by_role('status').filter(has_text='Runtime controls saved')).to_be_visible()
            assert data('/__fixture/snapshot')['a']['flags'] == {'enabled': False, 'firePixels': False}
            results.append({'width': width, 'case': 'invalid-saved-tracker-only-explicit-recovery', 'pass': True})

            # Hold the first A response, then create a new A instance through B.
            reset_page()
            fault['hold'] = 'GET'
            refresh().click()
            expect(page.get_by_text('Loading runtime controls…', exact=True)).to_be_visible()
            assert len(pending) == 1
            page.get_by_role('button', name='Site B', exact=True).click()
            expect(main()).to_be_checked()
            set_config(flags={'enabled': True, 'firePixels': True})
            page.get_by_role('button', name='Site A', exact=True).click()
            expect(main()).to_be_checked()
            expect(pixels()).to_be_checked()
            held, value = pending.pop()
            with page.expect_request_finished(lambda request: request.url == held.request.url and request.method == held.request.method):
                fulfill(held, value)
            page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
            expect(main()).to_be_checked()
            expect(pixels()).to_be_checked()
            results.append({'width': width, 'case': 'a-b-a-old-load-ignored', 'pass': True})

            reset_page()
            fault['hold'] = 'GET'
            refresh().click()
            expect(page.get_by_text('Loading runtime controls…', exact=True)).to_be_visible()
            assert len(pending) == 1
            page.get_by_role('button', name='Site B', exact=True).click()
            expect(main()).to_be_checked()
            held, _value = pending.pop()
            failure = {'status': 500, 'headers': {'content-type': 'application/json'},
                       'body': base64.b64encode(b'{"ok":false,"error":"old-site read failure"}').decode()}
            with page.expect_request_finished(lambda request: request.url == held.request.url and request.method == held.request.method):
                fulfill(held, failure)
            page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
            expect(main()).to_be_checked()
            expect(pixels()).not_to_be_checked()
            expect(page.get_by_role('alert')).to_have_count(0)
            results.append({'width': width, 'case': 'old-site-get-error-ignored', 'pass': True})

            for kind in ['success', 'failure']:
                reset_page()
                main().check()
                fault['hold'] = 'PUT'
                save().click()
                expect(page.get_by_role('button', name='Saving…', exact=True)).to_be_disabled()
                expect(main()).to_be_disabled()
                expect(pixels()).to_be_disabled()
                expect(refresh()).to_be_disabled()
                assert len(pending) == 1
                page.get_by_role('button', name='Site B', exact=True).click()
                expect(main()).to_be_checked()
                expect(pixels()).not_to_be_checked()
                held, value = pending.pop()
                if kind == 'failure':
                    value = {'status': 500, 'headers': {'content-type': 'application/json'},
                             'body': base64.b64encode(b'{"ok":false,"error":"old-site failure"}').decode()}
                with page.expect_request_finished(lambda request: request.url == held.request.url and request.method == held.request.method):
                    fulfill(held, value)
                page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
                expect(main()).to_be_checked()
                expect(pixels()).not_to_be_checked()
                expect(page.get_by_role('alert')).to_have_count(0)
                expect(page.get_by_role('status').filter(has_text='Runtime controls saved')).to_have_count(0)
                assert page.evaluate('window.__VIEWABILITY_CONTROLS_CHANGED ?? []') == []
                assert data('/__fixture/snapshot')['b']['auditCount'] == 0
                results.append({'width': width, 'case': f'old-site-put-{kind}-ignored', 'pass': True})

            assert not errors, errors
            screen('final-ready-site-b')
        except Exception:
            page.screenshot(path=str(out / f'failure-{width}.png'), full_page=True)
            raise
        finally:
            for held, _value in pending:
                try:
                    held.abort('failed')
                except Exception:
                    pass
            pending.clear()
            page.close()
            proc.stdin.close()
            proc.wait(timeout=10)
    browser.close()

(out / 'results.json').write_text(json.dumps({'scope': 'Real minified React and local actual handlers with test-owned catalog/native proof; no hosted/native claim', 'cases': results}, indent=2))
print(f'{len(results)} desktop/narrow controls scenarios passed; no escaped network or browser errors.')
