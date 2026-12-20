"""Offline device-specific request distances, adaptive bounds and local timings.

First run node scripts/prepare-loading340.mjs. Only synthetic CMP and GPT events
are used, and the browser executes the generated scripts without modifying them.
"""
import argparse
import datetime as dt
import hashlib
import json
import os
import time
from pathlib import Path
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = 'https://offline.invalid/'
GPT_URL = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js'
STUB = """
let adsKeywords = {articleTags:['private-publisher-value']};
window.listeners = [];
window.__tcfapi = (command,version,callback) => {
  if (command==='addEventListener') listeners.push(callback);
  else if (command==='getTCData') callback({cmpStatus:'loading'},false);
};
window.decide = data => listeners.slice().forEach(fn => fn(data,true));
"""
# Use synthetic GPT only, with a known 120 ms delay to observe both cold
# estimates and the local median after the third real simulated render.
mock = (ROOT / 'tests/runtime/mock-gpt-page-targeting.js').read_text()
GPT = (mock[:mock.index('  window.pbjs =')] + mock[mock.index('  window.__testAds ='):])
assert GPT.count('}, 10);') == 1
GPT = GPT.replace('}, 10);', '}, 120);')
DECISION = {'gdprApplies': True, 'cmpStatus': 'loaded', 'eventStatus': 'useractioncomplete',
            'tcString': 'synthetic-test-value', 'purpose': {'consents': {'1': False, '3': False, '4': False}},
            'vendor': {'consents': {'755': False}}}
ATF = 'article:rectangle'
STORY = 'story_lazy'
ADAPT = 'story_adaptive'
STUDY = ['study' + str(i) for i in range(4)]
CASES = {
    'desktop': (1366, {ATF: 20, STORY: 1400, 'eager': 3300}),
    'mobile': (390, {ATF: 20, STORY: 1400, 'eager': 3300}),
    'resize': (390, {ATF: 20, STORY: 1100, 'switch': 2850}),
    'viewport': (1680, {ATF: 20, STORY: 1100, 'switch': 2850}),
    'adaptive': (390, {ATF: 20, ADAPT: 1960, 'above': 1960, STUDY[0]: 1960}),
    'learned': (1366, {ATF: 20, 'switch': 4000, 'eager': 4500, **dict.fromkeys(STUDY, 1800)}),
    'empty': (1366, {ATF: 20}),
}


def html(positions):
    body = ''.join(f'<div id="{key}" style="top:{y}px" class="wrapperAd"></div>' for key, y in positions.items())
    return ('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<style>body{margin:0;height:6000px}.wrapperAd{position:absolute;width:300px;min-height:250px}</style>' + body)


def check(browser, raw, case, arm=None):
    width, positions = CASES[case]
    # Firefox's offline flag blocks even locally fulfilled navigation.
    # Intercept every request and socket, with no network passthrough.
    context = browser.new_context(offline=browser.browser_type.name=='chromium', service_workers='block', viewport={'width': width, 'height': 800})
    page = context.new_page()
    errors, calls = [], []

    def handle(route):
        if route.request.url == URL and route.request.is_navigation_request() and route.request.frame == page.main_frame:
            body = html(positions)
            if arm:
                body += '<script data-ad-gpt="after-wrapper" src="/ads.js"></script>'
            return route.fulfill(content_type='text/html', body=body)
        if arm:
            scripts = {URL+'ads.js': raw, URL+arm[0]: arm[1], GPT_URL: GPT}
            if route.request.url in scripts:
                calls.append(route.request.url)
                return route.fulfill(content_type='text/javascript', headers={'Access-Control-Allow-Origin':'*'}, body=scripts[route.request.url])
        errors.append(route.request.url)
        route.abort()

    def reject(ws):
        errors.append(ws.url)
        ws.close()

    def advance(ms):
        page.clock.run_for(ms)
        # Flush native IntersectionObserver and resize notifications.
        page.wait_for_timeout(45)
        page.clock.run_for(32)

    def rendered_frame():
        # Native resize/IO delivery runs on the compositor, independently of
        # Playwright's paused clock. Wait for a real layout observation without
        # advancing any slot timers, issuing demand or testing for an ad call.
        page.evaluate("""() => {
          window.__layoutProbeDone = false;
          const probe = new IntersectionObserver(() => {
            probe.disconnect();
            window.__layoutProbeDone = true;
          });
          probe.observe(document.documentElement);
        }""")
        deadline = time.monotonic() + 3
        while not page.evaluate('window.__layoutProbeDone'):
            assert time.monotonic() < deadline, 'Browser did not complete a layout observation'
            page.wait_for_timeout(10)

    def resize(width):
        before = page.evaluate('Date.now()')
        page.set_viewport_size({'width': width, 'height': 800})
        rendered_frame()
        advance(900)
        rendered_frame()
        assert page.evaluate('Date.now()') - before == 932
        assert page.evaluate('innerWidth') == width

    def scroll(y):
        page.evaluate('y=>{scrollTo(0,y);dispatchEvent(new Event("scroll"))}', y)
        advance(32)

    def requests():
        return page.evaluate('__testAds.observations.requests.map(x=>x.id)')

    def debug():
        snapshot = page.evaluate('__AD_REVENUE.snapshot()')
        assert snapshot['scope'] == 'local' and snapshot['schemaVersion'] == 1
        assert 'private-publisher-value' not in json.dumps(snapshot)
        assert 'synthetic-test-value' not in json.dumps(snapshot)
        return snapshot

    def reasons(key):
        return [row['reason'] for row in debug()['events'] if row['id'] == key]

    context.route('**/*', handle)
    context.route_web_socket('**/*', reject)
    page.on('pageerror', lambda err: errors.append(str(err)))
    try:
        start = dt.datetime(2026, 12, 20, 12, tzinfo=dt.timezone.utc)
        page.clock.install(time=start)
        page.clock.pause_at(start + dt.timedelta(minutes=1))
        if arm:
            page.add_init_script(script=STUB)
            if case == 'empty':
                page.add_init_script(script='window.__testOptions = {allEmpty:true}')
        page.goto(URL)
        if arm:
            assert calls == [URL+'ads.js', URL+arm[0], GPT_URL], (calls, errors)
        else:
            page.add_script_tag(content=STUB)
            if case == 'empty':
                page.evaluate('window.__testOptions = {allEmpty:true}')
            page.add_script_tag(content=raw.decode())
            page.add_script_tag(content=GPT)
        page.evaluate("decide({gdprApplies:true,eventStatus:'cmpuishown',cmpStatus:'loaded'})")
        advance(1500)
        assert requests() == [], 'Ad request while decision is pending'
        page.evaluate('tc=>decide(tc)', DECISION)
        advance(1500)
        if case == 'viewport':
            # The >=1600 map intentionally admits no sizes. Wait for a real
            # viewport transition, then resume once, even with no ATF at boot.
            assert requests() == [], requests()
            resize(1366)
            assert set(requests()) == {ATF, STORY, 'switch'}, requests()
        initial = debug()
        state = {row['id']: row for row in initial['positions']}
        assert state[ATF]['cycles'] == 1, (requests(), state[ATF], errors)
        assert state[ATF]['device'] == ('desktop' if width > 767 else 'mobile')
        if case != 'learned':
            assert state[STUDY[-1]]['waiting'] == 'missing-container'
        atf = [row for row in initial['events'] if row['id'] == ATF]
        event = {row['reason']: row for row in atf}
        if case != 'viewport':
            assert event['first-request']['waitMs'] >= 1500 and event['consent-ready']['waitMs'] >= 1500, atf
        assert event['slotRequested']['cycle'] == 1
        assert event['slotResponseReceived']['latencyMs'] == 120
        if case == 'empty':
            assert 'no-fill' in event and 'slotRenderEnded' not in event, atf
            assert initial['requestToRender'] == {'samples': 0, 'p50': None, 'p95': None}
        else:
            assert event['slotRenderEnded']['latencyMs'] == 120, atf
            assert initial['requestToRender'] == {'samples': len(requests()), 'p50': 120, 'p95': 120}
        if case in ('desktop','mobile'):
            distance = 450 if case == 'desktop' else 180
            assert state[STORY]['waiting'] == 'lazy-distance' and state[STORY]['distancePx'] == distance, state[STORY]
            assert set(requests()) == {ATF, 'eager'} and state['eager']['load'] == 'immediate'
            scroll(600 - distance - 4)
            assert STORY not in requests()
            scroll(600 - distance + 4)
            assert requests().count(STORY) == 1, (requests(), reasons(STORY))
            scroll(0)
            scroll(1000)
            assert requests().count(STORY) == 1
        elif case == 'resize':
            assert requests() == [ATF]
            resize(1366)
            assert set(requests()) == {ATF, STORY, 'switch'}, (requests(), debug()['positions'])
            resize(390)
            assert len(requests()) == 3
        elif case == 'adaptive':
            assert requests() == [ATF]
            scroll(20)
            scroll(300)
            assert requests() == [ATF], 'Adaptive upper limit exceeded'
            scroll(680)
            assert requests() == [ATF, ADAPT], (requests(), reasons(ADAPT))
            assert 'adaptive-request' in reasons(ADAPT)
            assert 'adaptive-request' not in reasons('above') + reasons(STUDY[0])
            scroll(1120)
            assert set(requests()) == {ATF, ADAPT, 'above', STUDY[0]}
        elif case == 'learned':
            assert len(requests()) == 3
            scroll(100)
            scroll(420)
            observed = [key for key in STUDY if 'adaptive-request' in reasons(key)]
            assert len(observed) == 3, (observed, requests())
            scroll(940)
            assert set(requests()) == set(positions), requests()
        before = requests()
        # Snapshot callers receive copies. They cannot alter history or
        # dispatch extra requests by reading diagnostics repeatedly.
        page.evaluate("() => {const d=__AD_REVENUE.snapshot();d.events[0].reason='tampered';d.positions.length=0;}")
        advance(400)
        assert debug()['events'][0]['reason'] != 'tampered' and debug()['positions']
        assert requests() == before and len(set(before)) == len(before), requests()
        if arm:
            for req in page.evaluate('__testAds.observations.requests'):
                assert req['page']['Variant'] == ['B'] and req['page']['VersionId'] == ['load_340'], req
        assert not errors and not page.evaluate('__testAds.observations.commandErrors'), errors
        return {'case': case, 'requests': before, 'render': debug()['requestToRender']}
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=ROOT / '.generated/runtime340-acceptance/loading')
    parser.add_argument('--browser', choices=['chromium','firefox','webkit'], default='chromium')
    parser.add_argument('--case', choices=CASES)
    parser.add_argument('--out', type=Path)
    args = parser.parse_args()
    manifest = json.loads((args.root / 'manifest.json').read_text())
    assert manifest['runtime']['runtimeVersion'] == '3.40.0'
    results = []
    with sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(headless=True, executable_path=os.getenv(args.browser.upper() + '_PATH') or None)
        for name in ('ads.js','ads.min.js','device-test.zip'):
            raw = (args.root / name).read_bytes()
            arm = None
            if name.endswith('.zip'):
                record = json.loads((args.root / 'device-test.json').read_text())
                assert hashlib.sha256(raw).hexdigest() == record['bundle']['zipSha256']
                with ZipFile(args.root / name) as archive:
                    raw = archive.read('ads.js')
                    path = record['arms']['B']['path']
                    arm = (path, archive.read(path))
                    assert hashlib.sha256(arm[1]).hexdigest() == record['arms']['B']['sha256']
            else:
                assert hashlib.sha256(raw).hexdigest() == manifest['files'][name]['sha256']
            for case in ([args.case] if args.case else CASES):
                try:
                    results.append({'script':name, **check(browser, raw, case, arm)})
                    print(name, case, 'PASS', flush=True)
                except Exception as error:
                    results.append({'script':name, 'case':case, 'error':str(error)})
                    print(name, case, 'FAIL', str(error)[:800], flush=True)
        version = browser.version
        browser.close()
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps({'browser':args.browser,'version':version,'runtime':manifest['runtime'],'checks':results}, indent=2))
    assert all('error' not in row for row in results)


if __name__ == '__main__':
    main()
