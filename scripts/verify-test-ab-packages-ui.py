"""Real compiled TEST A/B panel, controlled loopback API, no external requests.

Run directly after the locked tool bootstrap. This script compiles its own fixture
and writes all assets, screenshots, downloads and reports under
.generated/test-ab-packages-ui. This is UI evidence, not hosted or Worker evidence.
CHROMIUM_PATH selects an installed Chromium; otherwise Playwright's default is used.
"""
import argparse
import hashlib
import io
import json
import os
import subprocess
import threading
import traceback
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent)
root = parser.parse_args().root.resolve()
out = root / '.generated/test-ab-packages-ui'
out.mkdir(parents=True, exist_ok=True)
subprocess.run(['node', 'scripts/prepare-test-ab-packages-ui.mjs'], cwd=root, check=True)
build = json.loads((out / 'build.json').read_text())

ARM_A = 'builtin-draft-' + 'a' * 64
ARM_B = 'builtin-draft-' + 'b' * 64
SAVED_ID = 'abx-' + 'c' * 64
EXPECTED_POST = {
    'name': 'Preserved QA name', 'testId': 'test_qa_1',
    'releaseA': ARM_B, 'releaseB': ARM_A,
    'trafficBPercent': 63, 'pageCounting': True,
}
ENDPOINT = '/test-api/ab-packages'
RUNTIME = os.environ.get('TEST_AB_RUNTIME_VERSION', '3.40.1')
assert RUNTIME in ('3.40.1', '3.41.0')
LOADER = '1.7.1' if RUNTIME == '3.41.0' else '1.6.3'


class ControlledApi:
    def __init__(self):
        blob = io.BytesIO()
        with zipfile.ZipFile(blob, 'w') as archive:
            member = zipfile.ZipInfo('controlled-fixture.txt', (2026, 12, 21, 14, 0, 0))
            archive.writestr(member, 'Server-owned immutable download bytes')
        self.zip_bytes = blob.getvalue()
        self.record = {
            'id': SAVED_ID, 'name': 'Preserved QA name', 'testId': 'test_qa_1',
            'trafficBPercent': 63, 'createdAt': '2026-12-21T14:00:00Z',
            'loaderVersion': LOADER, 'pageCounting': True,
            'zipSha256': hashlib.sha256(self.zip_bytes).hexdigest(),
        }
        self.fail_get = False
        self.fail_post = True
        self.saved = False
        self.remove_a = False
        self.proposed = 'qa_ab_1'
        self.get_gate = threading.Event()
        self.post_gate = threading.Event()
        self.requests = []
        self.posts = []
        self.errors = []

    def dispatch(self, handler):
        path = urlsplit(handler.path).path
        request = {'path': path, 'method': handler.command}
        self.requests.append(request)

        def respond(status, data, content_type='application/json', filename=None):
            request['status'] = status
            if content_type == 'application/json':
                data = json.dumps(data).encode()
            elif isinstance(data, str):
                data = data.encode()
            handler.send_response(status)
            handler.send_header('Content-Type', content_type)
            handler.send_header('Content-Length', str(len(data)))
            if filename:
                handler.send_header('Content-Disposition', 'attachment; filename="' + filename + '"')
            handler.end_headers()
            handler.wfile.write(data)

        try:
            if handler.command == 'GET' and path in ('/', '/ui.js', '/ui.css'):
                name = 'index.html' if path == '/' else path[1:]
                mime = {'index.html': 'text/html', 'ui.js': 'application/javascript', 'ui.css': 'text/css'}[name]
                return respond(200, (out / name).read_bytes(), mime)
            if path == ENDPOINT and handler.command == 'GET':
                assert self.get_gate.wait(20), 'Timed out waiting for the controlled GET release'
                if self.fail_get:
                    return respond(503, {'error': 'Temporary TEST list failure. Reload the packages.'})
                arms = [
                    {'id': ARM_A, 'name': '3.40.1 QA - Sticky refresh only - original 1 with a long version name', 'runtimeVersion': RUNTIME},
                    {'id': ARM_B, 'name': '3.40.1 QA - Mixed display and Sticky refresh - original 2', 'runtimeVersion': RUNTIME},
                ]
                if self.remove_a:
                    arms = arms[1:]
                return respond(200, {
                    'siteId': 'test-site', 'arms': arms,
                    'tests': [self.record] if self.saved else [], 'proposedTestId': self.proposed,
                })
            if path == ENDPOINT and handler.command == 'POST':
                payload = json.loads(handler.rfile.read(int(handler.headers['Content-Length'])))
                self.posts.append(payload)
                assert handler.headers.get('Content-Type') == 'application/json'
                assert payload == EXPECTED_POST, payload
                assert self.post_gate.wait(20), 'Timed out waiting for the controlled POST release'
                if self.fail_post:
                    return respond(409, {'error': 'Saved versions are not compatible. Reload packages and choose two 3.40.1 versions.'})
                existed = self.saved
                self.saved = True
                return respond(200 if existed else 201, {'created': not existed, 'test': self.record})
            if path == ENDPOINT + '/' + SAVED_ID + '/download' and handler.command == 'GET':
                return respond(200, self.zip_bytes, 'application/zip', 'server-owned-ab.zip')
            if path == ENDPOINT + '/' + SAVED_ID + '/record' and handler.command == 'GET':
                return respond(200, self.record, filename='server-owned-ab.json')
            raise AssertionError('Unexpected loopback request: ' + handler.command + ' ' + handler.path)
        except Exception as error:
            self.errors.append(str(error))
            respond(500, {'error': str(error)})


def run_viewport(browser, width):
    api = ControlledApi()
    evidence = {'width': width, 'passed': False, 'checks': [], 'requests': api.requests,
                'posts': api.posts, 'pageErrors': [], 'externalRequests': [], 'fixtureErrors': api.errors}

    def check(name, value):
        assert value, name
        evidence['checks'].append(name)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            api.dispatch(self)

        def do_POST(self):
            api.dispatch(self)

    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    origin = 'http://127.0.0.1:' + str(server.server_port)
    context = browser.new_context(
        viewport={'width': width, 'height': 900 if width == 1440 else 844},
        accept_downloads=True, service_workers='block',
    )
    page = context.new_page()
    page.set_default_timeout(10000)
    page.on('pageerror', lambda error: evidence['pageErrors'].append(str(error)))

    def local_only(route):
        if urlsplit(route.request.url).netloc != urlsplit(origin).netloc:
            evidence['externalRequests'].append(route.request.url)
            route.abort()
        else:
            route.continue_()

    page.route('**/*', local_only)
    try:
        page.goto(origin + '/', wait_until='domcontentloaded')
        region = page.get_by_role('region', name='A/B packages for isolated QA')
        expect(region.get_by_role('button', name='Loading A/B packages…', exact=True)).to_be_disabled()
        expect(region.get_by_role('button', name='Save A/B package', exact=True)).to_be_disabled()
        check('Initial loading state is visible and cannot save', not api.posts)
        page.screenshot(path=str(out / f'loading-{width}.png'), full_page=True)
        api.get_gate.set()
        expect(region.get_by_label('Version ID', exact=True)).to_have_value('qa_ab_1')
        expect(region.get_by_label('Include page-counting code for isolated QA')).not_to_be_checked()
        check('Opening loads the list without saving and counting defaults off', not api.posts)
        check('Only compatible version options are offered', region.get_by_label('Version A', exact=True).locator('option').count() == 3)
        check('Form limits match the bounded API contract',
              region.get_by_label('A/B test name', exact=True).get_attribute('maxlength') == '60'
              and region.get_by_label('Version ID', exact=True).get_attribute('maxlength') == '24'
              and region.get_by_label('Version ID', exact=True).get_attribute('pattern') == '[a-z0-9_]+')
        region.get_by_label('A/B test name', exact=True).fill(EXPECTED_POST['name'])
        region.get_by_label('Version ID', exact=True).fill(EXPECTED_POST['testId'])
        region.get_by_label('Version A', exact=True).select_option(ARM_B)
        region.get_by_label('Version B', exact=True).select_option(ARM_A)
        region.get_by_label('Traffic for version B (%)', exact=True).fill('63')
        region.get_by_label('Include page-counting code for isolated QA').check()

        def preserved():
            expect(region.get_by_label('A/B test name', exact=True)).to_have_value(EXPECTED_POST['name'])
            expect(region.get_by_label('Version ID', exact=True)).to_have_value(EXPECTED_POST['testId'])
            expect(region.get_by_label('Version A', exact=True)).to_have_value(ARM_B)
            expect(region.get_by_label('Version B', exact=True)).to_have_value(ARM_A)
            expect(region.get_by_label('Traffic for version B (%)', exact=True)).to_have_value('63')
            expect(region.get_by_label('Include page-counting code for isolated QA')).to_be_checked()

        region.get_by_role('button', name='Save A/B package', exact=True).click()
        expect(region.get_by_role('button', name='Saving A/B package…', exact=True)).to_be_disabled()
        for label in ('A/B test name', 'Version ID', 'Version A', 'Version B', 'Traffic for version B (%)', 'Include page-counting code for isolated QA'):
            expect(region.get_by_label(label, exact=True)).to_be_disabled()
        check('Saving visibly disables form controls and repeated submission', True)
        page.screenshot(path=str(out / f'saving-{width}.png'), full_page=True)
        api.post_gate.set()
        expect(region.get_by_role('alert')).to_contain_text('Saved versions are not compatible')
        preserved()
        check('Compatibility error keeps every entered value and sends the strict body', api.posts == [EXPECTED_POST])
        api.fail_get = True
        region.get_by_role('button', name='Reload A/B packages', exact=True).click()
        expect(region.get_by_role('alert').filter(has_text='Temporary TEST list failure')).to_be_visible()
        expect(region.get_by_role('button', name='Save A/B package', exact=True)).to_be_disabled()
        preserved()
        check('List failure disables Save and keeps every entered value', True)
        page.screenshot(path=str(out / f'error-{width}.png'), full_page=True)
        api.fail_get = False
        api.proposed = 'qa_ab_2'
        region.get_by_role('button', name='Reload A/B packages', exact=True).click()
        expect(region.get_by_role('alert').filter(has_text='Temporary TEST list failure')).to_have_count(0)
        preserved()
        check('Retry recovers without replacing entered values with new defaults', True)
        api.fail_post = False
        region.get_by_role('button', name='Save A/B package', exact=True).click()
        expect(region.get_by_role('status')).to_contain_text('A/B package saved')
        expect(region.get_by_role('heading', name=EXPECTED_POST['name'], exact=True)).to_be_visible()
        preserved()
        check('Successful save shows the immutable package and keeps the form', len(api.posts) == 2)
        with page.expect_download() as downloaded:
            region.get_by_role('link', name='Download A/B ZIP', exact=True).click()
        zip_path = out / f'download-{width}.zip'
        downloaded.value.save_as(str(zip_path))
        check('ZIP link downloads the exact server-owned bytes', zip_path.read_bytes() == api.zip_bytes)
        with page.expect_download() as downloaded:
            region.get_by_role('link', name='Download test record', exact=True).click()
        record_path = out / f'record-{width}.json'
        downloaded.value.save_as(str(record_path))
        check('Record link downloads the exact server-owned record', json.loads(record_path.read_text()) == api.record)
        region.get_by_role('button', name='Save A/B package', exact=True).click()
        expect(region.get_by_role('status')).to_contain_text('already saved')
        expect(region.locator('article')).to_have_count(1)
        preserved()
        check('Idempotent save keeps a single immutable package row', len(api.posts) == 3)
        page.screenshot(path=str(out / f'saved-{width}.png'), full_page=True)
        check('Saved layout fits the viewport', page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
        api.remove_a = True
        region.get_by_role('button', name='Reload A/B packages', exact=True).click()
        expect(region.get_by_label('Version B', exact=True).get_by_text('Previously selected version is unavailable', exact=True)).to_have_count(1)
        preserved()
        expect(region.get_by_role('button', name='Save A/B package', exact=True)).to_be_disabled()
        check('Missing selected arm stays visible and cannot be silently replaced or saved', True)
        region.get_by_label('Version ID', exact=True).fill('')
        region.get_by_role('button', name='Reload A/B packages', exact=True).click()
        expect(region.get_by_label('Version ID', exact=True)).to_have_value('')
        check('A deliberately cleared Version ID stays empty after reload', True)
        check('No page errors, external requests or fixture errors',
              not evidence['pageErrors'] and not evidence['externalRequests'] and not api.errors)
        evidence['passed'] = True
        return evidence
    except Exception:
        evidence['failure'] = traceback.format_exc()
        page.screenshot(path=str(out / f'failed-{width}.png'), full_page=True)
        raise
    finally:
        api.get_gate.set()
        api.post_gate.set()
        context.close()
        server.shutdown()
        server.server_close()
        worker.join(timeout=5)
        (out / f'viewport-{width}.json').write_text(json.dumps(evidence, indent=2) + '\n')


result = {
    'scope': 'Compiled TEST A/B React panel with controlled loopback API responses. Local UI action/loading/error/recovery/input-retention/server-owned-download checks. Not hosted, Worker, native-GPT or production evidence.',
    'build': build, 'passed': False, 'viewports': [],
}
try:
    with sync_playwright() as playwright:
        launch = {'headless': True, 'downloads_path': str(out / 'browser-downloads')}
        if os.environ.get('CHROMIUM_PATH'):
            launch['executable_path'] = os.environ['CHROMIUM_PATH']
        browser = playwright.chromium.launch(**launch)
        result['browserVersion'] = browser.version
        try:
            for viewport in (1440, 390):
                result['viewports'].append(run_viewport(browser, viewport))
        finally:
            browser.close()
    result['passed'] = True
except Exception:
    result['failure'] = traceback.format_exc()
    raise
finally:
    (out / 'result.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps({'passed': True, 'viewports': [run['width'] for run in result['viewports']],
                  'checks': sum(len(run['checks']) for run in result['viewports']),
                  'browser': result['browserVersion'], 'errors': 0, 'externalRequests': 0}))
