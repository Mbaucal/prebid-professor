"""Offline qualification of original saved HTML A/B downloads with a deferred CMP."""
import argparse
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '.generated/ab340-browser'
ORIGIN = 'https://publisher.example/'
GPT = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js'
COLLECT = 'https://tessera.example/api/ab-page-counts/collect'
# Reuse only the GPT part of the shared stand-in. The CMP is owned by the
# publisher, and a GAM-only setup must work without even a stub of Prebid.
mock = (ROOT / 'tests/runtime/mock-gpt-page-targeting.js').read_text()
MOCK_GPT = (mock[:mock.index('  window.pbjs =')] +
            '  window.googletag.apiReady = true;\n' +
            mock[mock.index('  window.__testAds ='):])
STUB = """
window.cmpCallbacks = [];
window.__tcfapi = (command,v,callback) => {
  if(command === 'addEventListener') cmpCallbacks.push(callback);
  if(command === 'getTCData') callback({cmpStatus:'loading'},false);
};
window.decision = data => cmpCallbacks.slice().forEach(fn=>fn(data,true));
"""
DECIDED = {'gdprApplies': True, 'cmpStatus': 'loaded', 'eventStatus': 'useractioncomplete',
           'tcString': 'synthetic-reject', 'purpose': {'consents': {'1': False, '3': False, '4': False}},
           'vendor': {'consents': {'755': False}}}


def verify(browser, width, side, counted, fallback=False, runtime_version='3.40.0', fixture_dir=None):
    suffix = '3401' if runtime_version == '3.40.1' else '340'
    source = Path(fixture_dir).resolve() if fixture_dir else ROOT / ('.generated/ab' + suffix + '-browser')
    name = 'ab' + suffix + '_' + side.lower() + ('_counted' if counted else '')
    record = json.loads((source / (name + '.json')).read_text())
    with ZipFile(source / (name + '.zip')) as archive:
        files = {ORIGIN + key: archive.read(key) for key in archive.namelist()}
    arm = ORIGIN + record['arms'][side]['path']
    order, receipts, errors = [], [], []
    # Firefox's offline flag blocks even locally fulfilled navigation.
    # Intercept every request and socket, with no network passthrough.
    context = browser.new_context(offline=browser.browser_type.name=='chromium', service_workers='block', viewport={'width': width, 'height': 850})
    page = context.new_page()

    def route(r):
        url = r.request.url
        if url == COLLECT:
            receipts.append(json.loads(r.request.post_data))
            return r.abort()
        order.append(url)
        if url == GPT:
            return r.fulfill(content_type='text/javascript', headers={'Access-Control-Allow-Origin': '*'}, body=MOCK_GPT)
        if url == arm and fallback:
            return r.abort()
        if url in files:
            return r.fulfill(content_type='text/html' if url.endswith('.html') else 'text/javascript', body=files[url])
        errors.append(url)
        return r.abort()

    def reject(socket):
        errors.append(socket.url)
        socket.close()

    context.route('**/*', route)
    context.route_web_socket('**/*', reject)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script(script=STUB)
    page.clock.install(time=datetime(2026, 11, 29, 9, 59, tzinfo=timezone.utc))
    page.clock.pause_at(datetime(2026, 11, 29, 10, 0, tzinfo=timezone.utc))
    entry = ORIGIN + 'implementation.html'
    try:
        page.goto(entry, timeout=10000)
        path = [entry, ORIGIN + 'ads.js', arm]
        if fallback:
            path.append(ORIGIN + record['arms']['A']['path'])
        assert order == path + [GPT], (order, errors)
        assert page.evaluate("window.ADOPS_GENERATOR_PROFILE") == 'ad-runtime-' + runtime_version
        assert page.evaluate("typeof window.pbjs") == 'undefined'
        page.add_script_tag(content="let adsKeywords = Object.freeze({Variant:'publisher',VersionId:'publisher',articleTags:['foo','bar']});")
        page.evaluate("decision({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'})")
        page.clock.run_for(12000)
        assert not page.evaluate('__testAds.observations.requests'), 'Request before a terminal CMP response'
        page.evaluate('data=>decision(data)', DECIDED)
        page.clock.run_for(2000)
        requests = page.evaluate('__testAds.observations.requests')
        assert len(requests) == 2, (requests, page.evaluate('window.__AD_READINESS?.snapshot()'), errors)
        page.evaluate("""() => {
          for(const slot of __testAds.slots) {
            __testAds.emit('slotVisibilityChanged',{slot,inViewPercentage:100});
            __testAds.emit('impressionViewable',{slot});
          }
        }""")
        page.clock.run_for(36000)
        observations = page.evaluate('__testAds.observations')
        assert not observations['commandErrors'], observations
        assert len(observations['requests']) == 4, observations
        assert {req['path'] for req in requests} == {'/9876543/independent.example/' + code for code in ('IndependentGamCode','LazyGamCode')}
        for req in observations['requests']:
            assert req['page'].get('Variant') == [side], req
            assert req['page'].get('VersionId') == [name], req
            assert not {'Variant', 'VersionId'}.intersection(req['slot']), req
            assert req['page'].get('articleTags') == ['foo','bar'], req
        assert page.evaluate("adsKeywords.Variant === 'publisher' && adsKeywords.VersionId === 'publisher'")
        assert bool(receipts) == counted, receipts
        assert not errors and order == path + [GPT], (errors, order)
        print(name, width, 'fallback' if fallback else 'direct', 'PASS', flush=True)
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', choices=['chromium', 'firefox', 'webkit'], default='chromium')
    parser.add_argument('--out', type=Path)
    parser.add_argument('--runtime-version', choices=['3.40.0', '3.40.1'], default='3.40.0')
    parser.add_argument('--fixture-dir')
    args = parser.parse_args()
    results = []
    with sync_playwright() as pw:
        executable = os.getenv(args.browser.upper() + '_PATH') or None
        browser = getattr(pw, args.browser).launch(headless=True, executable_path=executable)
        for viewport in (390, 1366):
            for counted in (False, True):
                for variant, fallback in [('A',False), ('B',False), ('B',True)]:
                    row = {'viewport':viewport, 'counted':counted, 'assigned':variant, 'fallback':fallback}
                    try:
                        verify(browser, viewport, variant, counted, fallback, args.runtime_version, args.fixture_dir)
                        row['passed'] = True
                    except Exception as error:
                        row.update(passed=False, error=repr(error))
                        print('FAIL', str(row)[:900], flush=True)
                    results.append(row)
        version = browser.version
        browser.close()
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps({'browser':args.browser, 'version':version, 'checks':results},indent=2))
    assert all(row['passed'] for row in results)


if __name__ == '__main__':
    main()
