"""Bounded complete generated 3.28 regression, paired with frozen3.27.

Real pinned GPT serializes local intercepted requests. Native Prebid uses
synthetic demand. This is neither live ad traffic nor GAM report acceptance.
The reentry scenarios preserve the publisher-listener construction that exposed
two `first` values in the superseded pending-event implementation.
"""
import argparse
import ast
import gzip
import hashlib
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ORIGIN = 'https://reporting.example.invalid'
BID = ORIGIN + '/synthetic-bid'
NOW = datetime(2026, 12, 6, 12, tzinfo=timezone.utc)
VERSIONS = ['3.27.0', '3.28.0']


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('fixtures', type=Path)
    parser.add_argument('--out', type=Path)
    return parser.parse_args()


def inherited_setup():
    # Reuse the existing controlled CMP, IO and native adapter fixture without
    # importing its executable verifier or modifying generated/SRI bytes.
    tree = ast.parse((ROOT / 'scripts/verify-runtime325-browser.py').read_text())
    matches = [node.value for node in ast.walk(tree)
               if isinstance(node, ast.Constant) and isinstance(node.value, str)
               and 'window.__recordGpt=()=>{' in node.value]
    assert len(matches) == 1, 'The shared native fixture contract changed.'
    setup = matches[0].replace('%BID%', BID)

    def replace_once(before, after):
        nonlocal setup
        assert setup.count(before) == 1, ('Shared native fixture insertion changed', before)
        setup = setup.replace(before, after)

    replace_once("document.currentScript?.src.includes('/loader/')",
                 "document.currentScript?.src===location.origin+'/ads.js'")
    replace_once("if(options.kind==='gam'||options.scenario==='library-unavailable')",
                 "if(options.kind==='gam'||options.kind.endsWith('-gam'))")
    replace_once('  const refresh=service.refresh;', r'''
  const refresh=service.refresh;
  window.__priorReentrant=0;
  if(options.scenario==='reentrant-public'||options.scenario==='reentrant-raw'){
   // This listener precedes the generated runtime's own listeners/wrappers.
   service.addEventListener('slotRequested',event=>{
    if(event.slot.getSlotElementId()==='Billboard'&&!__priorReentrant){
     __priorReentrant++;
     if(options.scenario==='reentrant-raw')refresh.call(service,[event.slot]);
     else service.refresh([event.slot]);
    }
   });
  }
''')
    replace_once('   return refresh.call(this,slots,settings);', r'''
   const returned=refresh.call(this,slots,settings);
   // Real GPT coalesces this second invocation and can cancel the marked one.
   // The marker must preserve that behavior and disclose lost coverage.
   if(options.scenario==='immediate-repeat'&&!window.__didImmediate&&slots.length){
    window.__didImmediate=true;service.refresh([slots[0]]);
   }
   return returned;
''')
    replace_once("aq_consent_wait:'forged'}", "aq_consent_wait:'forged',aq_page_request:'forged_page'}")
    return setup


SETUP = inherited_setup()


def decode_gam(url):
    query = parse_qs(urlsplit(url).query)
    ids = query.get('dids', [''])[0].split('~')
    fields = query.get('prev_scp', [''])[0].split('|')
    return {'page': parse_qs(query.get('cust_params', [''])[0]),
            'slots': {ids[i]: parse_qs(value) for i, value in enumerate(fields) if i < len(ids)}}


def advance(page, milliseconds):
    while milliseconds > 0:
        step = min(milliseconds, 250)
        page.clock.run_for(step)
        milliseconds -= step
        now = page.evaluate('performance.now()')
        pending = page._qa_pending_bids
        for due, route, payload in pending[:]:
            if now >= due:
                route.fulfill(content_type='application/json', body=json.dumps({'bids': payload}))
                pending.remove((due, route, payload))
        page.wait_for_timeout(2)
        if not pending:
            for _ in range(500):
                if page.evaluate('window.__inflight||0') == 0:
                    break
                page.wait_for_timeout(2)


def require(result, label, condition):
    result['checks'].append({'label': label, 'passed': bool(condition)})
    assert condition, label


def run(browser, fixture, gpt, version, case):
    manifest, folder, read = fixture
    meta = next(row for row in manifest['packages'] if row['version'] == version
                and row['kind'] == case['kind'] and row['program'] == case['program'])
    context = browser.new_context(viewport={'width': case['width'], 'height': 900},
                                  timezone_id='UTC', service_workers='block')
    page = context.new_page()
    page._qa_pending_bids = []
    result = {**case, 'version': version, 'meta': meta, 'checks': [],
              'wire': [], 'http': [], 'blocked': [], 'served': [], 'errors': []}
    page.on('pageerror', lambda error: result['errors'].append(str(error)))

    def route(request):
        url = request.request.url
        path = urlsplit(url).path.lstrip('/')
        relative = f"{meta['folder']}/{path}"
        if url == ORIGIN + '/fixture':
            tags = '<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'
            if f"{meta['folder']}/prebid.js" in manifest['files']:
                tags += '<script src="/prebid.js"></script>'
            tags += '<script defer src="/ads.js"></script>'
            lazy = ' lazyAd' if case['kind'] == 'takeover-lazy-gam' else ''
            body = ('<div id="Billboard" class="wrapperAd" style="height:250px"></div>'
                    f'<div id="P1" class="wrapperAd{lazy}" style="height:250px"></div>'
                    '<main style="height:2000px"></main>')
            request.fulfill(content_type='text/html', body='<!doctype html><html><head>'
                            '<meta name="viewport" content="width=device-width,initial-scale=1">'
                            '<link rel="icon" href="data:,">' + tags + '</head><body style="margin:0">'
                            + body + '</body></html>')
        elif url.startswith(ORIGIN + '/') and relative in manifest['files']:
            result['served'].append(path)
            request.fulfill(content_type='application/javascript', body=read(relative))
        elif url.startswith(BID + '?'):
            query = parse_qs(urlsplit(url).query)
            payload, codes = json.loads(query['payload'][0]), json.loads(query['codes'][0])
            if case['scenario']=='owned-pressure' and payload:
                payload=[{**payload[0], 'creativeId':'pressure-'+str(i), 'cpm':10+(4097-i)/1000000} for i in range(4097)]
            result['http'].append({'type': 'ssp', 'bidder': query['bidder'][0], 'codes': codes})
            # Only synthetic response ordering is controlled; neither runtime's
            # ad scheduler nor generated program is edited.
            delay = 200 if 'P1' in codes else 0
            if delay:
                page._qa_pending_bids.append((page.evaluate('performance.now()') + delay, request, payload))
            else:
                request.fulfill(content_type='application/json', body=json.dumps({'bids': payload}))
        elif url in gpt:
            request.fulfill(content_type='application/javascript', body=gpt[url])
        elif '/gampad/ads?' in url:
            wire = decode_gam(url)
            result['wire'].append(wire)
            result['http'].append({'type': 'gam', 'codes': list(wire['slots'])})
            request.fulfill(status=204, body='')
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file@1/latest.json'):
            request.fulfill(content_type='application/json', headers={'access-control-allow-origin': '*'},
                            body=json.dumps({'conversions': {'EUR': {'EUR': 1, 'USD': 1}, 'USD': {'USD': 1, 'EUR': 1}}}))
        else:
            # No request is allowed to escape to Google, an SSP or any host.
            result['blocked'].append(url)
            request.abort()

    try:
        context.route('**/*', route)
        page.clock.install(time=NOW)
        page.clock.pause_at(NOW + timedelta(seconds=1))
        options = {**case, 'delay': 0, 'gpt': 'real', 'prebidVersion': manifest['prebid']['version']}
        page.add_init_script(SETUP.replace('%OPTIONS%', json.dumps(options)))
        page.goto(ORIGIN + '/fixture')
        page.wait_for_function('window.__TESSERA_RUNTIME_STARTED')
        advance(page, 2500)
        if case['scenario'] == 'specials-first-lazy':
            result['specialBeforeRegular'] = json.loads(json.dumps(result['wire']))
            special_codes = {code for wire in result['wire'] for code in wire['slots']}
            require(result, 'both actual special format requests precede display',
                    special_codes == {'adsx-takeover-slot', 'gpt_unit_/999/reporting/Inters'})
            if version in VERSIONS:
                result['beforeDisplay'] = page.evaluate('window.__AD_PAGE_REQUEST.snapshot()')
                require(result, 'special formats leave the ordinary-display attempt unclaimed',
                        result['beforeDisplay']['claimed'] is False)
                require(result, 'special formats carry other', all(fields.get('aq_page_request') == ['other']
                        for wire in result['wire'] for fields in wire['slots'].values()))
            page.evaluate('__fireLazy()')
            advance(page, 2500)
        elif case['scenario'] == 'standard':
            advance(page, 68000)

        result['state'] = page.evaluate('({dispatch:__dispatch, nativeBids:__wire, '
                                       'marker:window.__AD_PAGE_REQUEST?.snapshot(), '
                                       'assignment:window.__tesseraAbLoader?.snapshot(), '
                                       'proof:window.__AD_BID_ORIGIN?.snapshot(), nativePoolCount:window.pbjs?.getBidResponsesForAdUnitCode?Math.max(...[\"Billboard\",\"P1\"].map(c=>pbjs.getBidResponsesForAdUnitCode(c).length)):0, reentrant:window.__priorReentrant})')
        require(result, 'native GAM wire observed', bool(result['wire']))
        require(result, 'no browser errors', not result['errors'])
        require(result, 'generic loader selected the requested arm',
                result['state']['assignment']['variant'] == case['arm']
                and result['state']['assignment']['armStatus'] == 'loaded')
        for wire in result['wire']:
            for fields in wire['slots'].values():
                effective = {**wire['page'], **fields}
                require(result, 'VersionId, Variant and publisher targeting preserved on every request',
                        effective.get('VersionId') == ['origin_328']
                        and effective.get('Variant') == [case['arm']]
                        and effective.get('publisher_key') == ['preserved'])
        if case['scenario'].startswith('reentrant-'):
            require(result, 'the earlier publisher listener actually reentered once', result['state']['reentrant'] == 1)
            require(result, 'reentered Billboard request is still delivered',
                    sum('Billboard' in wire['slots'] for wire in result['wire']) == 2)
        if case['scenario'] == 'standard':
            require(result, 'native Prebid supplied controlled demand', bool(result['state']['nativeBids']))
            require(result, 'natural refresh was exercised', len(result['state']['dispatch']) > 2)

        if case['scenario']=='owned-pressure':
            first={slot['code']:slot for slot in result['state']['dispatch'][0]['slots']}
            require(result,'actual native returned more than4096 owned identities',bool(first) and result['state']['nativePoolCount']>4096)
            for code,slot in first.items():
                if slot['keys'].get('hb_adid'):
                    require(result,'native primary survives unchanged with accurate bounded origin',
                            slot['keys'].get('aq_bid_origin')==(['fresh'] if version=='3.28.0' else None))
            if version=='3.28.0':
                require(result,'one bounded coalesced pressure scan recorded',result['state']['proof']['weakScans']>0
                        and result['state']['proof']['weakHandles']>4096 and not result['state']['proof']['limited'])

        result['firstCount'] = sum(fields.get('aq_page_request') == ['first']
                                   for wire in result['wire'] for fields in wire['slots'].values())
        if version in VERSIONS:
            marker = result['state']['marker']
            require(result, 'no page-scope marker can leak across SRA siblings',
                    all('aq_page_request' not in wire['page'] for wire in result['wire']))
            require(result, 'the attempt is claimed without claiming server receipt or complete coverage',
                    marker['claimed'] is True and marker['coverage'] == 'unknown' and marker['serverReceipt'] is False)
            require(result, 'native dispatch and marker APIs succeeded even when coalescing loses coverage',
                    marker['nativeReturned'] is True and not any(marker[field]
                    for field in ['nativeError', 'taggingFailed', 'resetFailed']))
            require(result, 'owned slots always serialize explicit first/other values',
                    all(fields.get('aq_page_request') in (['first'], ['other'])
                        for wire in result['wire'] for fields in wire['slots'].values()))
            if case['scenario'] == 'immediate-repeat':
                result['knownCoverageLimit'] = 'Real GPT cancels the marked initial request; a later request is never relabeled to repair coverage.'
                require(result, 'explicit coalescing counterexample honestly produces zero marked requests', result['firstCount'] == 0)
            else:
                require(result, 'exactly one first across the full wire', result['firstCount'] == 1)
            if case['scenario'] == 'specials-first-lazy':
                require(result, 'the later regular lazy display gets first',
                        any(wire['slots'].get('P1', {}).get('aq_page_request') == ['first'] for wire in result['wire']))
        result['passed'] = True
    except Exception as error:
        result['passed'], result['failure'] = False, repr(error)
    finally:
        context.close()
    return result


def behavior(result):
    def keys(values):
        return {key: value for key, value in values.items()
                if key != 'aq_page_request' and (key != 'aq_bid_origin' or result['scenario'] != 'owned-pressure') and not key.startswith('hb_adid')}

    dispatch = [{'page': keys(row['page']), 'slots': [
        {'code': slot['code'], 'keys': keys(slot['keys']), 'bids': slot['bids']} for slot in row['slots']
    ]} for row in result['state']['dispatch']]
    # Normalize only simultaneous SSP permutations between GAM barriers.
    http, pending = [], []
    for item in result['http']:
        if item['type'] == 'ssp':
            pending.append(item)
        else:
            http.extend(sorted(pending, key=lambda value: json.dumps(value, sort_keys=True)))
            pending = []
            http.append(item)
    http.extend(sorted(pending, key=lambda value: json.dumps(value, sort_keys=True)))
    return {'dispatch': dispatch, 'http': http}


def main():
    args = arguments()
    folder = args.fixtures.resolve()
    manifest = json.loads((folder / 'manifest.json').read_text())
    assert manifest['versions'] == VERSIONS
    assert manifest['prebid']['version'] in ['11.11.0','11.34.0']

    def read(relative):
        path = folder / relative
        return (gzip.decompress(Path(str(path) + '.gz').read_bytes())
                if manifest['storage'].get(relative) == 'gzip' else path.read_bytes())

    for name, digest in manifest['files'].items():
        assert hashlib.sha256(read(name)).hexdigest() == digest, ('Changed generated bytes', name)
    gpt = {entry['url']: (ROOT / 'vendor/gpt/m202611120201' / entry['file']).read_bytes()
           for entry in manifest['gpt']['files']}
    for entry in manifest['gpt']['files']:
        assert hashlib.sha256(gpt[entry['url']]).hexdigest() == entry['sha256'], 'Changed pinned native GPT'

    plans = [dict(scenario='standard', kind='standard', program=program, width=width, arm=arm)
             for program in ['ads.js', 'ads.min.js'] for width, arm in [(1440, 'A'), (390, 'B')]]
    for scenario, kind in [('owned-pressure','standard'), ('reentrant-public', 'gam'), ('reentrant-raw', 'gam'),
                           ('immediate-repeat', 'gam'), ('specials-first-lazy', 'takeover-lazy-gam')]:
        plans.extend(dict(scenario=scenario, kind=kind, program=program, width=width, arm=arm)
                     for program, width, arm in [('ads.js', 1440, 'A'), ('ads.min.js', 390, 'B')])

    report = {'scope': manifest['scope'], 'cases': [], 'parity': [], 'productionReady': False}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            for case in plans:
                pair = []
                for version in VERSIONS:
                    row = run(browser, (manifest, folder, read), gpt, version, case)
                    report['cases'].append(row)
                    pair.append(row)
                    print(json.dumps({**case, 'version': version, 'passed': row['passed'],
                                      'firstCount': row.get('firstCount'), 'failure': row.get('failure')}), flush=True)
                    if not row['passed']:
                        break
                if len(pair) == 2 and all(row['passed'] for row in pair):
                    report['parity'].append({'case': case, 'passed': behavior(pair[0]) == behavior(pair[1])})
                if not all(row['passed'] for row in pair) or report['parity'] and not report['parity'][-1]['passed']:
                    break
        finally:
            browser.close()
    report['passed'] = (len(report['cases']) == 28 and len(report['parity']) == 14
                        and all(row['passed'] for row in report['cases']) and all(row['passed'] for row in report['parity']))
    output = args.out.resolve() if args.out else folder / 'browser-results.json'
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'passed': report['passed'], 'executions': len(report['cases']),
                      'parityPairs': len(report['parity']), 'output': str(output)}))
    return 0 if report['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
