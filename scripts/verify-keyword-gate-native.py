"""Execute exact 3.33 programs with pinned GPT and native Prebid adapters.

All HTTP requests are locally fulfilled or aborted. This is not publisher,
GAM campaign selection, SSP acceptance or production-memory verification.
"""
import argparse
import gzip
import hashlib
import importlib.util
import json
import os
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ORIGIN = 'https://keyword.example.invalid'
NOW = datetime(2026, 12, 10, 12, tzinfo=timezone.utc)
PINS = {'11.11.0': '0f6ba177203d5f63e0a11453ed0c887fcf5efe33',
        '11.34.0': '195e0c6069928ed906bde550cb4e4183d1dc8474'}
spec = importlib.util.spec_from_file_location('keyword_native_setup', ROOT / 'scripts/verify-runtime331-browser.py')
prior = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prior)


def require(result, label, condition):
    result['checks'].append({'label': label, 'passed': bool(condition)})
    assert condition, label


def advance(page, milliseconds):
    while milliseconds > 0:
        step = min(milliseconds, 500)
        page.clock.run_for(step)
        milliseconds -= step
        page.wait_for_timeout(2)
        for _ in range(500):
            if page.evaluate('window.__inflight||0') == 0:
                break
            page.wait_for_timeout(2)
        else:
            raise AssertionError('Locally intercepted native demand did not settle')


def decode_gam(request):
    query = parse_qs(urlsplit(request.url).query)
    if request.method == 'POST' and request.post_data:
        query.update(parse_qs(request.post_data))
    ids = query.get('dids', [''])[0].split('~')
    fields = query.get('prev_scp', [''])[0].split('|')
    page = parse_qs(query.get('cust_params', [''])[0])
    return {'page': page, 'slots': {ids[i]: parse_qs(value) for i, value in enumerate(fields) if i < len(ids)},
            'paths': query.get('iu', []) or query.get('prev_iu_szs', [])}


def slot_fields(row):
    return [dict(row['page'], **fields) for fields in row['slots'].values()] or [row['page']]


def no_bid_targeting(row):
    return all(not any(key.startswith('hb_') and value for key, value in fields.items()) for fields in slot_fields(row))


def sticky_empty_resume(page, result):
    """An empty Sticky's one-shot retry must survive a paused opportunity."""
    def sticky_requests():
        return [row for row in result['gamWire'] if 'Sticky' in row['slots']]
    initial = sticky_requests()
    require(result, 'empty Sticky made exactly one initial real GAM request', len(initial) == 1)
    require(result, 'empty Sticky initial request starts at refresh count zero', initial[0]['slots']['Sticky'].get('refresh_count') == ['0'])
    before_native = page.evaluate('__native.filter(row=>row.code==="Sticky").length')
    require(result, 'empty Sticky initial request used actual native adapters', before_native == 2)
    before_wire = len(result['wire'])
    page.evaluate("window.__phase='sticky-paused';window.adsKeywords.control_mode='promo'")
    # Cross two stock30s empty-retry deadlines. A refused opportunity must not
    # spend the sole configured retry step or convert it to a forced request.
    advance(page, 65000)
    require(result, 'matching pause issues no additional empty Sticky GAM request', len(sticky_requests()) == 1)
    require(result, 'matching pause starts no new bidder demand', len(result['wire']) == before_wire
            and page.evaluate('__native.filter(row=>row.code==="Sticky").length') == before_native)
    page.evaluate("window.__phase='sticky-resumed';window.adsKeywords.control_mode='regular'")
    advance(page, 35000)
    resumed = [row for row in sticky_requests() if row['phase'] == 'sticky-resumed']
    require(result, 'empty Sticky resumes at its next existing natural retry', len(resumed) == 1)
    require(result, 'paused empty retry did not consume a reporting refresh count', resumed[0]['slots']['Sticky'].get('refresh_count') == ['1'])
    native = page.evaluate('__native.filter(row=>row.code==="Sticky"&&row.phase==="sticky-resumed")')
    require(result, 'resumed empty Sticky makes fresh native demand through both adapters',
            len(native) == 2 and {row['bidder'] for row in native} == {'openx', 'pubmatic'})
    require(result, 'empty Sticky resumes without stale promo targeting', all(fields.get('control_mode') == ['regular']
            for row in resumed for fields in slot_fields(row)))


def run(browser, fixture, gpt, program, case):
    manifest, read = fixture
    variant = {'off': 'off', 'matched-refresh': 'refresh', 'takeover': 'takeover', 'uncached': 'uncached'}.get(case, 'pause')
    meta = next(row for row in manifest['packages'] if row['variant'] == variant and row['program'] == program)
    seed = ['other', 'promo'] if case == 'matched-array' else 'promo' if case in [
        'off', 'matched', 'matched-array', 'matched-refresh', 'resume-normal', 'pending-cmp', 'takeover', 'uncached'] else 'regular'
    initial_keywords = {'publisher_key': 'preserved'}
    if case != 'missing':
        initial_keywords['control_mode'] = seed
    result = {'name': case, 'program': program, 'variant': variant, 'checks': [], 'wire': [], 'gamWire': [],
              'blocked': [], 'errors': [], 'served': [], 'nativePrebid': manifest['prebid']['version']}
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, timezone_id='UTC', service_workers='block')
    page = context.new_page()
    page.on('pageerror', lambda error: result['errors'].append(str(error)))
    rounds = {}

    def route(route):
        request, url = route.request, route.request.url
        path = urlsplit(url).path.lstrip('/')
        if url == ORIGIN + '/fixture':
            route.fulfill(content_type='text/html', body='<!doctype html><html><head>'
                '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">'
                '<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'
                '<script src="/prebid.js"></script><script defer src="/ads.js"></script></head><body style="margin:0">'
                '<div id="Billboard" class="wrapperAd" style="height:250px"></div>'
                '<div id="P1" class="wrapperAd lazyAd" style="height:250px"></div><main style="height:2000px"></main></body></html>')
        elif url == ORIGIN + '/ads.js':
            result['served'].append(meta['path'])
            route.fulfill(content_type='application/javascript', body=read(meta['path']))
        elif url == ORIGIN + '/prebid.js':
            result['served'].append('prebid.js')
            route.fulfill(content_type='application/javascript', body=read('prebid.js'))
        elif url in gpt:
            route.fulfill(content_type='application/javascript', body=gpt[url])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            if request.method == 'OPTIONS':
                route.fulfill(status=204, headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true',
                    'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'})
                return
            raw = request.post_data_buffer or b''
            body = json.loads(gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw)
            bidder = 'openx' if 'openx.net' in url else 'pubmatic'
            phase = page.evaluate('window.__phase')
            result['wire'].append({'bidder': bidder, 'phase': phase, 'method': request.method, 'body': body})
            if case == 'late-match' and not page.evaluate('window.__flipped||false'):
                page.evaluate("window.__flipped=true;window.adsKeywords.control_mode='promo';window.__phase='late-matched'")
            if case == 'late-refresh' and page.evaluate('window.__flipOnNextBid===true'):
                page.evaluate("window.__flipOnNextBid=false;window.__flipped=true;window.adsKeywords.control_mode='promo';window.__phase='late-auto-matched'")
            bids = []
            for imp in body['imp']:
                key = bidder + ':' + imp['id']
                rounds[key] = rounds.get(key, 0) + 1
                prices = [10, 9, 8] if bidder == 'openx' else [7, 6, 5]
                for index, price in enumerate(prices):
                    bids.append({'id': f'{bidder}-{imp["id"]}-{rounds[key]}-{index}', 'impid': imp['id'], 'price': price,
                        'w': 300, 'h': 250, 'mtype': 1, 'adm': '<div>Locally fulfilled keyword gate native bid</div>',
                        'crid': 'local-' + bidder, 'adomain': ['example.invalid'], 'ext': {'prebid': {'type': 'banner'}}})
            route.fulfill(content_type='application/json', headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true'},
                body=json.dumps({'id': body.get('id', 'synthetic'), 'cur': 'EUR', 'seatbid': [{'seat': bidder, 'bid': bids}]}))
        elif '/gampad/ads?' in url:
            result['gamWire'].append({'phase': page.evaluate('window.__phase'), **decode_gam(request)})
            route.fulfill(status=204, body='')
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file@1/latest.json'):
            route.fulfill(content_type='application/json', headers={'access-control-allow-origin': '*'},
                body=json.dumps({'conversions': {'EUR': {'EUR': 1, 'USD': 1}, 'USD': {'USD': 1, 'EUR': 1}}}))
        else:
            result['blocked'].append(url)
            route.abort()

    setup = prior.SETUP.replace('%OPTIONS%', json.dumps({'arm': 'A'})).replace('%REFUSAL%', json.dumps(prior.REFUSAL_TC))
    setup += '\nwindow.adsKeywords=' + json.dumps(initial_keywords) + ';\n'
    # Observe the real public GPT setter, preserving its return/error behavior.
    # A publisher callback can change the CMS signal synchronously while the
    # wrapper writes reporting labels; the final native-call boundary owns it.
    setup += r'''googletag.cmd.push(()=>{
      const define=googletag.defineSlot;
      googletag.defineSlot=function(...args){
        const slot=define.apply(this,args);
        if(slot&&slot.setConfig){const set=slot.setConfig;
          slot.setConfig=function(config){const result=set.apply(this,arguments);
            if(window.__flipOnReporting===true&&config?.targeting&&Object.hasOwn(config.targeting,'refresh_bucket')){
              window.__flipOnReporting=false;window.__flipped=true;window.adsKeywords.control_mode='promo';window.__phase='late-reporting-matched';
            }return result;
          };
        }return slot;
      };
    });'''
    try:
        context.route('**/*', route)
        page.clock.install(time=NOW)
        page.clock.pause_at(NOW + timedelta(seconds=1))
        page.add_init_script(setup)
        page.goto(ORIGIN + '/fixture')
        page.wait_for_function('window.__AD_RUNTIME_STARTED')
        advance(page, 500)
        require(result, 'pending CMP starts neither SSP nor GAM', not result['wire'] and not result['gamWire'])
        if case == 'pending-cmp':
            advance(page, 15000)
            require(result, 'matching promo signal and elapsed CMP timeout grant no permission', not result['wire'] and not result['gamWire'])
        else:
            page.evaluate("window.__phase='initial';__setConsent(true)")
            advance(page, 2500)
            require(result, 'initial owned GPT request executes with real pinned GPT', bool(result['gamWire']))
            if case == 'sticky-empty-resume':
                sticky_empty_resume(page, result)
                result['state'] = page.evaluate('''()=>({native:__native,dispatch:__dispatch,gate:window.__AD_KEYWORD_GATE?.snapshot(),
                    cache:window.__AD_BID_CACHE?.snapshot(),readiness:window.__AD_READINESS?.snapshot()})''')
                require(result, 'empty Sticky recovery has no browser execution error', not result['errors'])
                result['passed'] = True
                return result
            if case == 'warm-cache':
                require(result, 'warm control has native unused bids available', page.evaluate('window.__AD_BID_CACHE?.snapshot().trackedBids||0') > 0)
                page.evaluate("""()=>{window.__phase='warm-promo';window.adsKeywords.control_mode='promo';
                    googletag.pubads().setTargeting('hb_stale_page','must-clear');
                    for(const slot of googletag.pubads().getSlots())slot.setTargeting('hb_stale_slot','must-clear');}""")
            elif case == 'resume-normal':
                page.evaluate("window.__phase='resume-normal';window.adsKeywords.control_mode='regular'")
            else:
                page.evaluate("window.__phase='lazy'")
            page.evaluate('__fireLazy()')
            advance(page, 2500)
            before = {'wire': len(result['wire']), 'gam': len(result['gamWire'])}
            if case == 'late-refresh':
                page.evaluate("window.__phase='automatic-start';window.__flipOnNextBid=true")
            elif case == 'late-reporting':
                page.evaluate("window.__phase='automatic-start';window.__flipOnReporting=true")
            else:
                page.evaluate("window.__phase='automatic'")
            if case in ['matched', 'matched-array', 'matched-refresh', 'warm-cache', 'late-refresh', 'late-reporting', 'resume-normal', 'takeover', 'uncached']:
                advance(page, 65000)
            if case in ['matched', 'matched-array', 'uncached', 'takeover']:
                require(result, 'matching initial and lazy route starts no native bidder request', not result['wire'])
                require(result, 'matching GAM-only route covers content, lazy and Sticky', {'Billboard', 'P1', 'Sticky'} <= {
                    code for row in result['gamWire'] for code in row['slots']})
                if case == 'takeover':
                    require(result, 'physical TakeOver and its fallback also execute without Prebid', any(
                        code == 'adsx-takeover-slot' for row in result['gamWire'] for code in row['slots']))
                require(result, 'matching automatic refresh sends no further GAM request', len(result['gamWire']) == before['gam'])
                require(result, 'matching GAM requests have no hb targeting', all(no_bid_targeting(row) for row in result['gamWire']))
            if case == 'matched-array':
                # GPT serializes multi-valued custom targeting as a comma-delimited
                # string on wire. Verify the source array separately, rather than
                # interpreting the decoded query's one string as one logical value.
                dispatch = page.evaluate('__dispatch')
                require(result, 'array match preserves both exact logical targeting values', all(
                    row['page'].get('control_mode') == ['other', 'promo'] and all(slot['keys'].get('control_mode') == ['other', 'promo'] for slot in row['slots'])
                    for row in dispatch))
                require(result, 'native GPT serializes both exact array values on wire', all(fields.get('control_mode') == ['other,promo'] for row in result['gamWire'] for fields in slot_fields(row)))
            if case == 'matched-refresh':
                require(result, 'explicit refresh opt-in retains GAM-only automatic requests', not result['wire'] and len(result['gamWire']) > before['gam'])
                require(result, 'refresh opt-in covers content and Sticky automatic schedules', {'Billboard', 'P1', 'Sticky'} <= {
                    code for row in result['gamWire'] if row['phase'] == 'automatic' for code in row['slots']})
                require(result, 'GAM-only refresh never reuses cached bid targeting', all(no_bid_targeting(row) for row in result['gamWire']))
            if case == 'warm-cache':
                rows = [row for row in result['gamWire'] if row['phase'] == 'warm-promo']
                require(result, 'warm cache bypass still lets lazy position reach GAM', bool(rows))
                require(result, 'warm cache and stale page/slot hb are cleared before wire', all(no_bid_targeting(row) for row in rows))
                require(result, 'matched automatic clock does not consume warm demand', len(result['wire']) == before['wire'] and len(result['gamWire']) == before['gam'])
            if case == 'late-match':
                require(result, 'policy changed while native response was pending', bool(result['wire']) and page.evaluate('window.__flipped===true'))
                require(result, 'late native responses cannot restore hb targeting', all(no_bid_targeting(row) for row in result['gamWire']))
                require(result, 'late GAM dispatch uses only current signal', all(fields.get('control_mode') == ['promo'] for row in result['gamWire'] for fields in slot_fields(row)))
            if case == 'late-refresh':
                require(result, 'automatic native auction encountered changed policy', page.evaluate('window.__flipped===true'))
                require(result, 'queued automatic result is discarded instead of refreshed as promo', len(result['gamWire']) == before['gam'])
            if case == 'late-reporting':
                require(result, 'actual public GPT reporting setter changed CMS signal', page.evaluate('window.__flipped===true'))
                require(result, 'change after initial gate check blocks the final native GPT call', len(result['gamWire']) == before['gam'])
                page.evaluate("window.__phase='reporting-recovered';window.adsKeywords.control_mode='regular'")
                advance(page, 35000)
                recovered = [row for row in result['gamWire'] if row['phase'] == 'reporting-recovered']
                require(result, 'later natural opportunity recovers after reporting-boundary refusal', bool(recovered))
                require(result, 'refused dispatch consumed neither wire request nor reporting refresh count', all(
                    fields.get('refresh_count') == ['1'] for row in recovered for fields in slot_fields(row)))
            if case == 'resume-normal':
                resumed = [row for row in result['gamWire'] if row['phase'] == 'resume-normal' or row['phase'] == 'automatic']
                require(result, 'natural requests resume native demand after CMS returns regular', bool(result['wire']) and bool(resumed))
                require(result, 'regular targeting replaces old promo without union', all(fields.get('control_mode') == ['regular'] for row in resumed for fields in slot_fields(row)))
            if case in ['off', 'normal', 'missing']:
                require(result, 'normal route still runs both unchanged native adapters', {row['bidder'] for row in result['wire']} == {'openx', 'pubmatic'})
                require(result, 'normal bids reach owned real GPT targeting', any(fields.get('hb_adid') for row in result['gamWire'] for fields in slot_fields(row)))
                require(result, 'unrelated publisher key stays intact', all(row['page'].get('publisher_key') == ['preserved'] for row in result['gamWire']))
            expected_chain = {'ver': '1.0', 'complete': 1, 'nodes': [{'asi': 'site.example.invalid', 'sid': 'site', 'hp': 1}]}
            for row in result['wire']:
                require(result, 'native bidder wire keeps saved SChain', row['body'].get('source', {}).get('ext', {}).get('schain') == expected_chain)
        result['state'] = page.evaluate('''()=>({native:__native,dispatch:__dispatch,gate:window.__AD_KEYWORD_GATE?.snapshot(),
            cache:window.__AD_BID_CACHE?.snapshot(),readiness:window.__AD_READINESS?.snapshot(),
            slots:googletag.pubads().getSlots().map(s=>({id:s.getSlotElementId(),targeting:Object.fromEntries(s.getTargetingKeys().map(k=>[k,s.getTargeting(k)]))}))})''')
        for bid in result['state']['native']:
            params = bid['params']
            require(result, 'exact configured bidder account params stay unchanged',
                params.get('unit') == '1' and params.get('delDomain') == 'synthetic.example.invalid' if bid['bidder'] == 'openx'
                else params.get('publisherId') == '1' and params.get('adSlot') == 'a')
        if case in ['matched', 'matched-array', 'uncached', 'takeover', 'warm-cache', 'late-refresh']:
            require(result, 'blocked automatic opportunities never increment refresh counters', all(
                not fields.get('refresh_count') or fields['refresh_count'] == ['0']
                for row in result['gamWire'] for fields in slot_fields(row)))
        require(result, 'readable/minified program has no browser execution error', not result['errors'])
        result['passed'] = True
    except Exception as error:
        result['passed'], result['failure'] = False, repr(error)
        try:
            result['failureState'] = page.evaluate('''()=>({phase:window.__phase,native:window.__native,dispatch:window.__dispatch,
                gate:window.__AD_KEYWORD_GATE?.snapshot(),cache:window.__AD_BID_CACHE?.snapshot(),readiness:window.__AD_READINESS?.snapshot()})''')
        except Exception:
            pass
    finally:
        context.close()
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixtures', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--case', action='append', choices=['off', 'normal', 'missing', 'matched', 'matched-array', 'matched-refresh',
        'warm-cache', 'late-match', 'late-refresh', 'late-reporting', 'resume-normal', 'pending-cmp', 'takeover', 'uncached', 'sticky-empty-resume'])
    parser.add_argument('--program', choices=['ads.js', 'ads.min.js'])
    args = parser.parse_args()
    manifest = json.loads((args.fixtures / 'manifest.json').read_text())
    assert manifest['version'] == '3.33.0'
    def read(relative):
        path = args.fixtures / relative
        return gzip.decompress(Path(str(path) + '.gz').read_bytes()) if manifest['storage'].get(relative) == 'gzip' else path.read_bytes()
    for relative, digest in manifest['files'].items():
        assert hashlib.sha256(read(relative)).hexdigest() == digest, ('Changed fixture', relative)
    version = manifest['prebid']['version']
    assert manifest['nativeBuild']['sourceCommit'] == PINS[version]
    assert manifest['nativeBuild']['buildSha256'] == hashlib.sha256(read('prebid.js')).hexdigest()
    gpt = {entry['url']: (ROOT / 'vendor/gpt/m202611120201' / entry['file']).read_bytes() for entry in manifest['gpt']['files']}
    for entry in manifest['gpt']['files']:
        assert hashlib.sha256(gpt[entry['url']]).hexdigest() == entry['sha256']
    report = {'scope': manifest['scope'], 'networkPassThrough': 0, 'productionReady': False, 'nativePrebid': version,
        'runtime': manifest['packages'][0]['runtime'],
        'sdkSha256': hashlib.sha256(read('prebid.js')).hexdigest(), 'fixtureManifestSha256': hashlib.sha256((args.fixtures / 'manifest.json').read_bytes()).hexdigest(),
        'limitations': ['All endpoint responses are intercepted synthetic demand, including unfilled GAM 204.',
            'No real GAM campaign selection, publisher CMS integration, SSP acceptance or identity/user-sync suppression is claimed.'], 'cases': []}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            for program in ([args.program] if args.program else ['ads.js', 'ads.min.js']):
                for case in (args.case or ['off', 'normal', 'missing', 'matched', 'matched-array', 'matched-refresh', 'warm-cache',
                    'late-match', 'late-refresh', 'late-reporting', 'resume-normal', 'pending-cmp', 'takeover', 'uncached', 'sticky-empty-resume']):
                    row = run(browser, (manifest, read), gpt, program, case)
                    report['cases'].append(row)
                    print(json.dumps({'program': program, 'case': case, 'passed': row['passed'], 'failure': row.get('failure')}), flush=True)
        finally:
            browser.close()
    normal = [row for row in report['cases'] if row['name'] in ['off', 'normal', 'missing'] and row['passed']]
    report['normalRouteCounts'] = {row['program'] + ':' + row['name']: dict(Counter(bid['bidder'] + ':' + bid['code'] for bid in row['state']['native'])) for row in normal}
    if len(normal) > 1:
        report['normalCountsEqual'] = all(value == next(iter(report['normalRouteCounts'].values())) for value in report['normalRouteCounts'].values())
    report['passed'] = bool(report['cases']) and all(row['passed'] for row in report['cases']) and report.get('normalCountsEqual', True)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'passed': report['passed'], 'cases': len(report['cases']), 'out': str(args.out)}))
    return 0 if report['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
