"""Native GPT and Prebid size checks. All network traffic stays inside Playwright."""
import argparse
import gzip
import hashlib
import importlib.util
import json
import os
from datetime import timedelta
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'https://width.example.invalid'
CORS = {'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Credentials': 'true'}
WIDE = ['300x250', '728x90']
NARROW = ['300x250']

# Reuse native event observers and synthetic responses. The GPT/Prebid APIs
# still run inside the browser and all assertions inspect the actual wires.
spec = importlib.util.spec_from_file_location('native', ROOT / 'scripts/verify-managed-monetization-qa.py')
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)


def measure(browser, folder, manifest, gpt, case, program):
    auction = case in ('replace-route', 'shrink-during-bid')
    profile = 'control' if case == 'control' else 'auction' if auction else 'display'
    version = manifest['profiles'][profile]['runtimeVersion']
    delayed = case in ('slow-second-render', 'pending-second-render')
    react = case == 'react' or auction or delayed
    row = {'case': case, 'version': version, 'program': program, 'gam': [], 'bidders': [], 'errors': []}
    held = []
    context = browser.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block')
    page = context.new_page()
    page.on('pageerror', lambda error: row['errors'].append(str(error)))

    def asset(name):
        return (folder / profile / name).read_bytes()

    def route(r):
        request = r.request
        url = request.url
        if url == ORIGIN + '/':
            html = (b'<!doctype html><link rel="stylesheet" href="/min-height.css">'
                    b'<main id="app"></main><script src="/react-client.js"></script>') if react else asset('implementation.html')
            r.fulfill(content_type='text/html', body=html)
        elif url == ORIGIN + '/min-height.css':
            r.fulfill(content_type='text/css', body=asset('min-height.css'))
        elif url in gpt:
            r.fulfill(content_type='application/javascript', body=gpt[url])
        elif url in [ORIGIN + '/' + file for file in ('ads.js', 'integration/shared/ad-runtime-loader.js', 'react-client.js', 'prebid.js')]:
            name = url[len(ORIGIN) + 1:]
            r.fulfill(content_type='application/javascript', body=asset(program if name == 'ads.js' else name))
        elif '/gampad/ads?' in url:
            gam = native.decode(request)
            query = gam['query']
            row['gam'].append({
                'at': int(query['dt'][0]),
                'measured': query['msz'][0],
                'sizes': sorted((query.get('prev_iu_szs') or query['sz'])[0].split('|')),
                'route': gam['page']['route_name'][0],
                'slot': gam['slots']['P1'],
            })
            if delayed and len(row['gam']) == 2:
                held.append(r)
                return
            r.fulfill(content_type='text/plain', headers=CORS, body=native.filled_response(['P1']))
        elif url.startswith(('https://rtb.openx.net/openrtbb/prebidjs', 'https://hbopenbid.pubmatic.com/translator')):
            if request.method == 'OPTIONS':
                r.fulfill(status=204, headers={**CORS, 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST'})
                return
            raw = request.post_data_buffer
            data = json.loads(gzip.decompress(raw) if raw.startswith(b'\x1f\x8b') else raw)
            row['bidders'].append(data['imp'][0]['banner'])
            if not row.get('released'):
                held.append((r, data, 'openx' if 'openx.net' in url else 'pubmatic'))
            else:
                r.fulfill(status=204, headers=CORS)
        elif 'cdn.jsdelivr.net/gh/prebid/currency-file' in url:
            r.fulfill(content_type='application/json', headers=CORS, body='{"conversions":{"EUR":{"USD":1},"USD":{"EUR":1}}}')
        else:
            r.abort()

    def show(key, width, ready=True):
        page.evaluate('(args) => show(...args)', [key, width, ready])

    def set_tab_hidden(hidden):
        # Synthetic visibility transitions on the real React document.
        page.evaluate("""hidden => {
            Object.defineProperties(document, {
              visibilityState: {configurable: true, value: hidden ? 'hidden' : 'visible'},
              hidden: {configurable: true, value: hidden},
            });
            document.dispatchEvent(new Event('visibilitychange'));
        }""", hidden)

    def sizes():
        return [item['sizes'] for item in row['gam']]

    def tick(milliseconds):
        page.clock.run_for(milliseconds)
        page.wait_for_timeout(25)

    def rendered(count):
        native.until(page, f'fixture.events.filter(e=>e.type==="slotRenderEnded" && e.empty===false).length === {count}')
        tick(300)

    context.route('**/*', route)
    page.add_init_script(native.SETUP + '\nwindow.errors=[];')
    page.clock.install(time=native.NOW - timedelta(days=1))
    page.clock.pause_at(native.NOW)
    try:
        page.goto(ORIGIN + '/', wait_until='domcontentloaded')
        if react:
            native.until(page, '!!window.show')
            show('A', 250)
        native.until(page, '!!window.adRuntime && adRuntime.inspect().resources.activeSlots===1')
        assert page.evaluate('adRuntime.inspect().runtimeVersion') == version
        if not react:
            page.evaluate("""() => {
                P1.style.width = "450px";
                updatePublisherAdSignals({keywords:{route_name:"A"},signalsReady:true});
            }""")
            rendered(1)
            # Under identical desktop constraints the old registered output
            # demonstrably requests the 728 while the new one must not.
            assert sizes() == [WIDE if case == 'control' else NARROW]
            assert row['gam'][0]['measured'] == '450x250'
        else:
            tick(3000)
            assert not row['gam'] and not row['bidders'] and not page.evaluate('fixture.calls.length')
            assert page.evaluate('adRuntime.inspect().widthBlockedPositions') == ['P1']
            if delayed:
                # Hold the first refresh at the HTTP boundary. Observe the
                # actual GPT render event, independently of request timing.
                page.evaluate('''() => {
                    fixture.renderTimes = [];
                    googletag.pubads().addEventListener('slotRenderEnded', event => {
                        if (event.slot.getSlotElementId() === 'P1')
                            fixture.renderTimes.push(Date.now());
                    });
                }''')
                show('A', 450)
                rendered(1)
                tick(31000)
                assert len(held) == 1 and sizes() == [NARROW, NARROW]
                if case == 'slow-second-render':
                    tick(12000)
                    assert page.evaluate('fixture.renderTimes.length') == 1
                    held.pop().fulfill(content_type='text/plain', headers=CORS, body=native.filled_response(['P1']))
                    rendered(2)
                    row['renderAt'] = page.evaluate('fixture.renderTimes[1]')
                    assert row['renderAt'] - row['gam'][1]['at'] >= 12000
                    tick(28000)
                    assert sizes() == [NARROW, NARROW]
                    rendered(3)
                    assert sizes() == [NARROW, NARROW, NARROW]
                    row['secondDwellMs'] = row['gam'][2]['at'] - row['renderAt']
                    assert 30000 <= row['secondDwellMs'] < 32000
                    assert row['gam'][2]['slot']['refresh_count'] == ['2']
                else:
                    tick(35000)
                    assert page.evaluate('fixture.renderTimes.length') == 1
                    assert page.evaluate('fixture.requests.length') == 2
                    assert sizes() == [NARROW, NARROW]
                    show(None, 0)
                    tick(500)
                    # Settle the held HTTP response only once its owner is gone.
                    held.pop().fulfill(content_type='text/plain', headers=CORS, body=native.filled_response(['P1']))
                    tick(500)
                    assert page.evaluate('googletag.pubads().getSlots().length') == 0
                    assert page.evaluate('adRuntime.inspect().resources.activeTimers') == 0
                assert [g['slot']['refresh_count'] for g in row['gam'][:2]] == [['0'], ['1']]
                assert page.evaluate('fixture.events.filter(e=>e.type==="slotRequested").every(e=>e.serial===1)')
            elif case == 'react':
                # Neither a disabled viewport row nor a hidden tab can be
                # overridden by an otherwise large enough host.
                page.set_viewport_size({'width': 550, 'height': 900})
                show('A', 450)
                tick(2000)
                assert not row['gam']
                set_tab_hidden(True)
                page.set_viewport_size({'width': 1280, 'height': 900})
                tick(2000)
                assert not row['gam']
                set_tab_hidden(False)
                rendered(1)
                assert sizes() == [NARROW]
                assert page.evaluate('adRuntime.inspect().widthBlockedPositions') == []
                show('A', 450)
                show('B', 450, False)
                tick(3000)
                assert sizes() == [NARROW]
                show('B', 800)
                rendered(2)
                assert sizes() == [NARROW, WIDE]
                assert [g['route'] for g in row['gam']] == ['A', 'B']
                # The configured refresh threshold is 50% for entry/exit.
                # At 124 of 250 visible pixels no refresh should accrue.
                page.evaluate('P1.style.cssText="position:absolute;left:0;width:800px;top:-126px"')
                assert page.evaluate('P1.getBoundingClientRect().bottom') == 124
                tick(32000)
                assert sizes() == [NARROW, WIDE]
                page.evaluate('P1.style.top="-125px"')
                tick(25000)
                assert sizes() == [NARROW, WIDE]
                rendered(3)
                assert row['gam'][2]['slot']['refresh_count'] == ['1']
                assert row['gam'][2]['route'] == 'B'
                assert sizes() == [NARROW, WIDE, WIDE]
                show(None, 0)
                tick(32000)
                assert page.evaluate('googletag.pubads().getSlots().length') == 0
                resources = page.evaluate('adRuntime.inspect().resources')
                assert resources['activeSlots'] == resources['observedElements'] == 0
                assert resources['activeTimers'] == 0
                assert len(row['gam']) == 3
            else:
                show('A', 800)
                native.until(page, 'fixture.calls.length===1')
                for _ in range(120):
                    page.wait_for_timeout(15)
                    if len(held) == 2:
                        break
                assert len(held) == 2
                route_key = 'A' if case == 'shrink-during-bid' else 'B'
                show(route_key, 250 if case == "replace-route" else 450)
                row['released'] = True
                for pending, data, bidder in held:
                    # A real bid response for the old geometry must never
                    # reach GAM or become an eligible cached 728 on retry.
                    bid = {'id': bidder, 'impid': data['imp'][0]['id'], 'price': 5,
                           'w': 728, 'h': 90, 'mtype': 1, 'adm': '<div>Local 728</div>',
                           'crid': 'synthetic', 'adomain': ['example.invalid'],
                           'ext': {'prebid': {'type': 'banner'}}}
                    pending.fulfill(headers=CORS, json={'id': data['id'], 'cur': 'EUR',
                                     'seatbid': [{'seat': bidder, 'bid': [bid]}]})
                native.until(page, 'fixture.responses.length>0')
                row['lateBids'] = page.evaluate('fixture.responses.filter(r=>r.auctionId===fixture.calls[0].auctionId).length')
                assert row['lateBids'] > 0
                if case == 'replace-route':
                    tick(3000)
                    assert not row['gam'] and len(row['bidders']) == 2
                    show(route_key, 450)
                rendered(1)
                assert sizes() == [NARROW] and row['gam'][0]['route'] == route_key
                assert row['gam'][0]['slot']['aq_bid_origin'] == ['none']
                assert 'hb_adid' not in row['gam'][0]['slot']
                calls = page.evaluate('fixture.calls.map(c=>c.adUnits[0].mediaTypes.banner.sizes)')
                row['prebidSizes'] = calls
                assert sorted(calls[0]) == [[300, 250], [728, 90]]
                assert calls[1:] == [[[300, 250]]]
                assert len(row['bidders']) == 4
                for banner in row['bidders'][2:]:
                    formats = banner.get('format') or [banner]
                    assert [(f['w'], f['h']) for f in formats] == [(300, 250)]

        if case == 'refresh':
            page.evaluate('P1.style.width="800px"')
            tick(25000)
            assert sizes() == [NARROW]
            rendered(2)
            assert sizes() == [NARROW, WIDE]
            page.evaluate('P1.style.width="450px"')
            tick(25000)
            assert sizes() == [NARROW, WIDE]
            rendered(3)
            assert sizes() == [NARROW, WIDE, NARROW]
            assert [g['measured'] for g in row['gam']] == ['450x250', '800x250', '450x250']
            assert [g['slot']['refresh_count'] for g in row['gam']] == [['0'], ['1'], ['2']]
            assert all(30000 <= b['at'] - a['at'] < 32000 for a, b in zip(row['gam'], row['gam'][1:]))
            assert page.evaluate('fixture.events.filter(e=>e.type==="slotRequested").every(e=>e.serial===1)')
        row['errors'].extend(page.evaluate('window.errors'))
        assert not row['errors']
        row['passed'] = True
    except Exception as exc:
        row['passed'] = False
        row['error'] = repr(exc)
        row['line'] = exc.__traceback__.tb_lineno
        row['inspect'] = page.evaluate('window.adRuntime?.inspect()')
    finally:
        if delayed and held:
            held.pop().abort()
        context.close()
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixtures', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--version', choices=['336', '3361'], default='336')
    args = parser.parse_args()
    target = {'336': '3.36.0', '3361': '3.36.1'}[args.version]
    manifest = json.loads((args.fixtures / 'manifest.json').read_bytes())
    assert {k: p['runtimeVersion'] for k, p in manifest['profiles'].items()} == {
        'control': '3.35.4', 'display': target, 'auction': target,
    }
    for name, digest in manifest['files'].items():
        assert hashlib.sha256((args.fixtures / name).read_bytes()).hexdigest() == digest
    assert manifest['gpt'] == json.loads((ROOT / 'vendor/gpt/m202611120201/manifest.json').read_bytes())
    gpt = {}
    for script in manifest['gpt']['files']:
        payload = (ROOT / 'vendor/gpt/m202611120201' / script['file']).read_bytes()
        assert hashlib.sha256(payload).hexdigest() == script['sha256']
        gpt[script['url']] = payload

    report = {'cases': [], 'productionReady': False, 'profiles': manifest['profiles']}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None)
        report['browser'] = browser.version
        cases = ['control', 'refresh', 'react', 'replace-route', 'shrink-during-bid']
        if args.version == '3361':
            cases.extend(['slow-second-render', 'pending-second-render'])
        for program in ('ads.js', 'ads.min.js'):
            for case in cases:
                result = measure(browser, args.fixtures, manifest, gpt, case, program)
                report['cases'].append(result)
                print(json.dumps(result), flush=True)
        browser.close()
    report['passed'] = all(case['passed'] for case in report['cases'])
    with args.out.open('x') as handle:
        json.dump(report, handle, indent=2)
    return 0 if report['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
