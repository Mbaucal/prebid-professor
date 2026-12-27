"""Counted complete MAIN3.25.1 packages with real Prebid and intercepted synthetic demand.

Uses the unchanged synthetic adapter/CMP initializer of the existing native
loader verifier. Every browser request is intercepted; no paid demand escapes.
"""
import ast
import hashlib
import io
import json
import sys
import urllib.parse
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
if len(sys.argv) != 2:
    sys.exit('Usage: python scripts/verify-ab-page-count-native.py <prepared fixture>')
OUT = Path(sys.argv[1]).resolve()
M = json.loads((OUT / 'manifest.json').read_text())
sha = lambda data: hashlib.sha256(data).hexdigest()
for name, digest in M['files'].items():
    assert sha((OUT / name).read_bytes()) == digest, name
record = json.loads((OUT / 'bundles/ab/record.json').read_text())
archive = (OUT / 'bundles/ab/bundle.zip').read_bytes()
assert sha(archive) == record['bundle']['zipSha256'] == M['bundles']['ab']['zipSha256']
LOADER = M.get('loaderVersion', '1.4.0')
assert LOADER in ('1.4.0', '1.4.1')
assert record['loader']['version'] == LOADER
REGISTRY = json.loads((ROOT / 'worker/experiments/ab-loader-registry.json').read_text())
assert record['loader']['sha256'] == REGISTRY[LOADER]['sha256']
with zipfile.ZipFile(io.BytesIO(archive)) as zipped:
    FILES = {name: zipped.read(name) for name in zipped.namelist()}
assert sorted(FILES) == [row['path'] for row in record['bundle']['files']]
for row in record['bundle']['files']:
    assert sha(FILES[row['path']]) == row['sha256'] and len(FILES[row['path']]) == row['bytes']
for side in ('A', 'B'):
    assert sha(FILES[record['arms'][side]['path']]) == M['versions'][side]['adsMinSha256']
assert sha(FILES['prebid.js']) == M['prebid']['sha256']
old_harness = ROOT / 'scripts/verify-ab-loader-main-browser.py'
tree = ast.parse(old_harness.read_text())
INIT = next(node.value for node in ast.walk(tree) if isinstance(node, ast.Constant)
            and isinstance(node.value, str) and 'window.__inflight = 0' in node.value
            and 'window.__fixtureGrantCmp' in node.value)
mock = (ROOT / 'tests/runtime/mock-gpt-page-targeting.js').read_text()
GPT = mock[:mock.index('  window.pbjs = {')] + mock[mock.index('  window.__testAds ='):]
PAGE = 'https://counted-page.example.invalid'
CDN = 'https://counted-cdn.example.invalid'
BID = 'https://bids.example.invalid/__synthetic-bid'
ENDPOINT = record['pageCounting']['endpoint']
NOW = datetime(2026, 11, 29, 12, tzinfo=timezone.utc)
assert record['pageCounting']['origins'] == [PAGE]
BIDS = {'pubmatic': [[10, 4], [1], [2], [12]], 'openx': [[0.5], [0.5], [0.5], [0.5]]}
SLOTS = '<div id="Billboard" class="wrapperAd" style="min-height:250px"></div><div id="P1" class="wrapperAd" style="min-height:250px"></div>'
READ = '''() => ({snapshot:__tesseraAbLoader.snapshot(), memory:__tesseraAbLoader.measurement(),
  gpt:__testAds.observations.requests, native:(pbjs.getEvents?.()||[]).filter(e=>e.eventType==='bidRequested').length,
  prebid:pbjs.version, started:!!window.__TESSERA_RUNTIME_STARTED})'''


def advance(page, milliseconds):
    for _ in range(milliseconds // 100):
        page.clock.run_for(100)
        page.wait_for_timeout(3)


def drive(page, expression, limit=15000):
    for _ in range(limit // 100):
        if page.evaluate(expression):
            return
        advance(page, 100)
    raise AssertionError('Native fixture did not reach: ' + expression)


def run(browser, name, width, assigned='B', transport='ok', cmp='granted', fallback=False,
        refresh=False, duplicate=False, empty=False):
    context = browser.new_context(viewport={'width': width, 'height': 900}, service_workers='block')
    context.add_cookies([{'name': 'counter-cookie', 'value': 'must-not-send',
                         'domain': 'counts.example.invalid', 'path': '/', 'secure': True, 'sameSite': 'None'}])
    page = context.new_page()
    errors, escaped, receipts, native_responses, executions = [], [], [], [], []
    received = {}
    page.on('pageerror', lambda error: errors.append(str(error)))

    def route(handler):
        request, url = handler.request, handler.request.url
        if url == ENDPOINT:
            body = json.loads(request.post_data)
            assert set(body) == {'schemaVersion', 'collectionId', 'capability', 'pageId', 'assigned', 'assignedAt', 'sequence', 'observations'}
            assert body['assigned'] == assigned and body['collectionId'] == record['pageCounting']['id']
            assert set(body['observations']) == {'requestedA', 'requestedB', 'executed', 'fallback', 'loadError', 'excluded', 'terminalFailure'}
            assert request.headers.get('origin') == PAGE and not request.headers.get('referer')
            assert 'counter-cookie' not in request.headers.get('cookie', '')
            receipts.append(body)
            if transport == 'blocked':
                handler.abort()
                return
            old = received.get(body['pageId'])
            if old:
                assert old['assigned'] == body['assigned'] and old['assignedAt'] == body['assignedAt']
            if old is None or body['sequence'] > old['sequence']:
                received[body['pageId']] = body
            if transport == 'lost-ack' and len(receipts) == 1:
                handler.abort()
                return
            handler.fulfill(status=200, content_type='application/json',
                            headers={'access-control-allow-origin': PAGE, 'cache-control': 'no-store'},
                            body=json.dumps({'accepted': True, 'collectionId': body['collectionId'],
                                             'pageId': body['pageId'], 'sequence': body['sequence']}))
        elif url.startswith(CDN + '/'):
            path = urllib.parse.urlsplit(url).path.lstrip('/')
            if fallback and path == record['arms']['B']['path']:
                handler.fulfill(status=404, body='Synthetic unavailable B', headers={'access-control-allow-origin': '*'})
                return
            data = FILES.get(path)
            assert data is not None, path
            if path.startswith('r/'):
                executions.append(path)
            handler.fulfill(status=200, content_type='application/javascript', body=data,
                            headers={'access-control-allow-origin': '*', 'cache-control': 'no-store'})
        elif url.startswith(PAGE + '/'):
            tags = '<script src="' + CDN + '/prebid.js"></script><script defer src="' + CDN + '/ads.js"></script>'
            if duplicate:
                tags += '<script defer src="' + CDN + '/ads.js"></script>'
            handler.fulfill(status=200, content_type='text/html', body='<!doctype html><html><head>' + tags + '</head><body>' + SLOTS + '</body></html>')
        elif url.startswith(BID + '?'):
            rows = json.loads(urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)['payload'][0])
            native_responses.extend(rows)
            bids = [{**row, 'mediaType': 'banner', 'creativeId': 'counted-native', 'currency': 'EUR', 'netRevenue': True,
                     'ad': '<div>Synthetic counted native</div>', 'meta': {'advertiserDomains': ['example.invalid']}} for row in rows]
            handler.fulfill(status=200, content_type='application/json', body=json.dumps({'bids': bids}), headers={'access-control-allow-origin': '*'})
        elif url == 'https://prebid-professor.mbaucal.workers.dev/geo/v1/country':
            handler.fulfill(status=200, content_type='application/json', body=json.dumps({'known': True, 'country': 'RS', 'source': 'cloudflare'}), headers={'access-control-allow-origin': '*'})
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file@1/latest.json'):
            handler.fulfill(status=200, content_type='application/json', body=json.dumps({'conversions': {'EUR': {'EUR': 1, 'USD': 1}, 'USD': {'USD': 1, 'EUR': 1}}}), headers={'access-control-allow-origin': '*'})
        else:
            escaped.append(urllib.parse.urlsplit(url).hostname)
            handler.abort()

    context.route('**/*', route)
    init = INIT.replace('%DRAW%', '0' if assigned == 'A' else '4294967295').replace('%CMP%', json.dumps(cmp))
    init = init.replace('%SCRIPT%', json.dumps({'pubmatic': [[]], 'openx': [[]]} if empty else BIDS))
    init = init.replace('%LOADER%', CDN + '/ads.js').replace('%TC%', 'synthetic-counted-tc').replace('%BID%', BID)
    page.clock.install(time=NOW)
    page.clock.pause_at(NOW + timedelta(seconds=1))
    page.add_init_script(init + '\n' + GPT)
    result = {'case': name, 'width': width, 'transport': transport, 'cmp': cmp}
    try:
        page.goto(PAGE + '/page', wait_until='domcontentloaded')
        drive(page, '!!window.__TESSERA_RUNTIME_STARTED')
        if cmp == 'pending':
            advance(page, 3000)
            pending = page.evaluate(READ)
            assert pending['gpt'] == [] and pending['native'] == 0
            assert len(received) == 1, 'Explicit all-assigned counting includes pending ad consent'
            page.evaluate('__fixtureGrantCmp()')
        drive(page, '__testAds.observations.requests.length>=2')
        if refresh:
            for _ in range(3):
                advance(page, 36000)
        advance(page, 2500)
        state = page.evaluate(READ)
        assert state['prebid'].lstrip('v') == '11.34.0' and state['started']
        assert state['snapshot']['originalVariant'] == assigned
        actual = 'A' if fallback else assigned
        assert state['snapshot']['executionArm'] == actual
        assert state['snapshot']['reportingKey'] == 'VersionId'
        for request in state['gpt']:
            effective = {**request['page'], **request['slot']}
            assert effective.get('Variant') == [assigned] and effective.get('VersionId') == [record['testId']]
        for code in ('Billboard', 'P1'):
            values = [(r['slot'].get('hb_pb') or [None])[0] for r in state['gpt'] if r['id'] == code]
            expected = [None] if cmp == 'denied' or empty else (['10.00', '4.00', '2.00', '12.00'] if refresh else ['10.00'])
            assert values == expected, (name, code, values, expected)
        assert (state['native'] == 0) == (cmp == 'denied')
        assert len({r['pageId'] for r in receipts}) == 1 and 1 <= len(receipts) <= 8
        if transport == 'blocked':
            assert received == {} and state['snapshot']['pageCounting']['acknowledgedSequence'] is None
        else:
            assert len(received) == 1
            last = next(iter(received.values()))
            assert last['assigned'] == assigned and last['observations']['executed'] == actual
            assert last['observations']['fallback'] == fallback
        if transport == 'lost-ack':
            assert len(receipts) >= 2
        if duplicate:
            assert state['snapshot']['blockedDuplicateLoaders'] == 1
        assert not errors and not escaped, (errors, escaped)
        result.update(status='PASS', nativeBidEvents=state['native'], gamRequests=len(state['gpt']),
                      transportAttempts=len(receipts), receivedPages=len(received), loader=state['snapshot'],
                      receipts=receipts, sourceExecutions=executions)
    finally:
        context.close()
    return result


cases = []
with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    try:
        for width in (1440, 390):
            for arm in ('A', 'B'):
                cases.append(run(browser, 'native ' + arm, width, assigned=arm))
            cases.append(run(browser, 'blocked collector still serves', width, transport='blocked'))
            cases.append(run(browser, 'lost acknowledgment', width, transport='lost-ack'))
            cases.append(run(browser, 'B falls back to A', width, fallback=True))
            cases.append(run(browser, 'pending then granted CMP', width, cmp='pending'))
        cases.append(run(browser, 'cache with three fresh auctions', 1440, refresh=True))
        cases.append(run(browser, 'CMP rejected', 1440, assigned='A', cmp='denied'))
        cases.append(run(browser, 'empty native demand', 390, empty=True))
        cases.append(run(browser, 'duplicate insertion', 390, duplicate=True))
    finally:
        browser.close()
(OUT / 'native-report.json').write_text(json.dumps({'status': 'PASS', 'cases': cases,
    'scope': 'Complete frozen3.25.1 arms, real pinned Prebid11.34, synthetic GPT/CMP/demand; mocked intake ACK only, independent real SQL tests cover durable counting.',
    'sourceInitializerSha256': sha(old_harness.read_bytes()), 'recordId': record['id']}, indent=2) + '\n')
print(json.dumps({'status': 'PASS', 'cases': len(cases), 'output': str(OUT / 'native-report.json')}))
