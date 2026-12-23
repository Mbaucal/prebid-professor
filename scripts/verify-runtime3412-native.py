#!/usr/bin/env python3
"""Fresh original 3.41.2 targeted regressions; no paid or external demand.

The neutral native asset/transport observer is shared with older QA. Original
programs and SDKs are never patched. This is not the older 850-row qualification.
"""
import argparse
import hashlib
import json
import os
import sys
import zipfile
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
sys.path.insert(0, str(ROOT / 'tests/runtime3412'))
from native_admission import admit, validate_result
from native_assets import load_gpt
from native_browser import CONSENT, OBSERVER, advance, until
from synthetic_responses import decode_gam_request, filled_gam_response, ortb_request, ortb_banner_response
from playwright.sync_api import sync_playwright

ORIGIN = 'https://qa3412.example.invalid'
sha = lambda body: hashlib.sha256(body).hexdigest()


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--engine', choices=['chromium', 'firefox', 'webkit'], required=True)
    parser.add_argument('--inputs', type=Path, default=ROOT / '.generated/runtime3412-qa/inputs.json')
    parser.add_argument('--only', help='Comma-separated fixture keys, otherwise every targeted case')
    args = parser.parse_args()
    inputs = json.loads(args.inputs.read_text())
    require(inputs['runtime']['version'] == '3.41.2', 'Fresh 3.41.2 originals required')
    admission = admit(ROOT, inputs)
    gpt, gpt_pin = load_gpt(ROOT)
    results, failed = [], False
    output = args.inputs.parent / ('native-' + args.engine + '.json')

    def persist():
        output.write_text(json.dumps({'schemaVersion': 1, 'kind': 'runtime3412-targeted-native', 'engine': args.engine,
            'sourceHead': inputs['sourceHead'], 'runtimeSha256': inputs['runtime']['codeSha256'],
            'gptPin': gpt_pin, 'admission': admission, 'admissionAfter': admit(ROOT, inputs) if len(results) == len(selected) * 2 else None, 'completed': len(results) == len(selected) * 2 and not args.only,
            'status': 'FAIL' if failed else 'DIAGNOSTIC' if args.only else 'PASS', 'rows': results,
            'limits': ['Fresh local original ZIP members, synthetic transport and geometry, controlled clock.',
                       'No hosted TEST acquisition, paid demand, revenue claim, or physical tab-switch qualification.']}, indent=2) + '\n')

    selected = [row for row in inputs['artifacts'] if row['scenario'] not in ('tabs','lazy-lifecycle') and (not args.only or row['key'] in args.only.split(','))]
    require(selected, 'No selected native cases')
    with sync_playwright() as pw:
        options = {}
        if args.engine == 'chromium' and os.environ.get('TESSERA_CHROMIUM_EXECUTABLE'):
            options = {'executable_path': os.environ['TESSERA_CHROMIUM_EXECUTABLE'], 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
        browser = getattr(pw, args.engine).launch(headless=True, **options)
        for artifact in selected:
            for program in ['ads.js', 'ads.min.js']:
                row = {'engine': args.engine, 'browserVersion': browser.version, 'key': artifact['key'],
                       'program': program, 'wire': [], 'bidderRequests': [], 'blocked': [], 'pageErrors': [], 'checkpoints': {}}
                folder = Path(artifact['folder'])
                with zipfile.ZipFile(folder / 'original.zip') as archive:
                    require(archive.testzip() is None and sha((folder / 'original.zip').read_bytes()) == artifact['zipSha256'], 'Original ZIP changed')
                    members = {name: archive.read(name) for name in archive.namelist()}
                for name, pin in artifact['files'].items():
                    require(sha(members[name]) == pin['sha256'] and len(members[name]) == pin['byteSize'], 'Original member changed')
                snapshot = json.loads((folder / 'snapshot.json').read_text())
                config = json.loads(snapshot['config']['config_json'])
                bindings = config['runtimeControls']['publisherCompatibility']['units']
                html = members['implementation.html'].decode().replace('./ads.min.js', './' + program)
                html = html.replace('</head>', '<style>body{margin:0}#publisher-primary,#publisher-peer{display:inline-block;vertical-align:top;width:500px;height:320px;min-height:320px}</style></head>')
                context = browser.new_context(viewport={'width': 1280, 'height': 1200}, service_workers='block')
                page = context.new_page()
                page.on('pageerror', lambda error: row['pageErrors'].append(str(error)))
                delayed = []
                scenario = artifact['scenario']

                def route(route):
                    request, url = route.request, route.request.url
                    parsed = urlsplit(url)
                    if url == ORIGIN + '/implementation.html':
                        route.fulfill(content_type='text/html', body=html)
                    elif url in gpt:
                        route.fulfill(content_type='application/javascript', body=gpt[url])
                    elif url.startswith(ORIGIN + '/') and parsed.path.rsplit('/', 1)[-1] in members:
                        name = parsed.path.rsplit('/', 1)[-1]
                        if scenario == 'sdk-late' and name == 'prebid.js':
                            row['sdkRequestedAt'] = page.evaluate('Date.now()')
                            delayed.append(route)
                        else:
                            route.fulfill(content_type='application/javascript' if name.endswith('.js') else 'text/css', body=members[name])
                    elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
                        headers = {'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true',
                                   'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'}
                        if request.method == 'OPTIONS':
                            route.fulfill(status=204, headers=headers)
                            return
                        body = ortb_request(request)
                        bidder = 'openx' if 'openx.net' in url else 'pubmatic'
                        response = ortb_banner_response(body, bidder=bidder, price=3 if bidder == 'pubmatic' else 1.5)
                        if scenario == 'mixed-size' and bidder == 'pubmatic':
                            for seat in response['seatbid']:
                                for bid in seat['bid']:
                                    bid.update(w=1, h=1)
                        row['bidderRequests'].append({'at': page.evaluate('Date.now()'), 'bidder': bidder, 'request': body, 'response': response})
                        route.fulfill(content_type='application/json', headers=headers, body=json.dumps(response))
                    elif '/gampad/ads' in parsed.path:
                        wire = decode_gam_request(request)
                        wire['at'] = page.evaluate('Date.now()')
                        row['wire'].append(wire)
                        route.fulfill(content_type='text/html', body=filled_gam_response(wire['ids'],
                            paths={entry['wireId']: entry['wirePath'] for entry in wire['entries']},
                            sizes={entry['wireId']: ((320, 50) if entry['wirePath'].endswith('Sticky') else (300, 250)) for entry in wire['entries']}))
                    else:
                        row['blocked'].append({'host': parsed.hostname, 'path': parsed.path})
                        route.abort()

                context.route('**/*', route)
                if hasattr(context, 'route_web_socket'):
                    context.route_web_socket('**/*', lambda socket: socket.close())
                context.add_init_script(CONSENT + ('\n__qa341SetConsent(false);' if scenario == 'consent-late' else ''))
                context.add_init_script(OBSERVER)
                now = datetime(2026, 12, 22, 16, tzinfo=timezone.utc)
                page.clock.install(time=now)
                page.clock.pause_at(now + timedelta(seconds=1))
                try:
                    page.goto(ORIGIN + '/implementation.html', wait_until='domcontentloaded')
                    if scenario == 'sdk-late':
                        until(page, lambda: bool(delayed), 'Checked SDK request did not begin', limit=10000)
                        advance(page, 3500)
                    else:
                        advance(page, 5000)
                    if scenario == 'consent-late':
                        require(not row['wire'] and not row['bidderRequests'], 'Consent waiting made an ad request')
                        row['checkpoints']['cmp-wait'] = page.evaluate('__qa341.read()')
                        page.evaluate('__qa341SetConsent(true)')
                        advance(page, 5000)
                    if scenario == 'sdk-late':
                        row['checkpoints']['timeoutAt'] = page.evaluate('Date.now()')
                        require(len(delayed) == 1 and row['wire'], '3-second SDK timeout did not use consent-gated GAM fallback')
                        row['checkpoints']['timeout'] = page.evaluate('__qa341.read()')
                        require(not row['bidderRequests'], 'SDK timed out after auction already occurred')
                        advance(page, 1000)
                        row['sdkFulfilledAt'] = page.evaluate('Date.now()')
                        delayed[0].fulfill(content_type='application/javascript', body=members['prebid.js'])
                        advance(page, 1000)
                        require(not row['bidderRequests'], 'Late SDK onload started an unsolicited auction')
                        advance(page, 37000)
                        require(row['bidderRequests'], 'Late owned SDK did not recover at a natural eligible refresh')
                    if scenario == 'lazy':
                        for binding in bindings.values():
                            page.evaluate('id=>document.getElementById(id)?.scrollIntoView({block:"center"})', binding['domId'])
                            advance(page, 500)
                        advance(page, 2000)
                        require(any(entry['wirePath'].endswith('/CustomPeer') for wire in row['wire'] for entry in wire['entries']), 'BTF not requested')
                    if scenario in ['mixed-size', 'valid-size']:
                        entries = [entry for wire in row['wire'] for entry in wire['entries'] if entry['wirePath'].endswith('/CustomPrimary')]
                        require(entries, 'No initial GAM request for size control')
                        if scenario == 'mixed-size':
                            require(entries[0]['targeting'].get('hb_bidder') == ['openx'], 'Valid OpenX winner was lost')
                            require(not any(name.endswith('_pubmatic') for name in entries[0]['targeting']), 'Invalid bidder targeting survived')
                        require(len(page.evaluate('__qa341.read().auctions')) == 1, 'Size filtering repeated the initial auction')
                    if scenario.startswith('refresh-') or scenario.startswith('sticky-'):
                        initial = page.evaluate('__qa341.read()')
                        row['checkpoints']['initial'] = initial
                        row['wireBeforeRefresh'] = len(row['wire'])
                        page.evaluate('scenario=>{__qa341.phase=scenario;}', scenario)
                        if scenario == 'refresh-hidden-before':
                            page.evaluate('document.getElementById("publisher-primary").style.display="none"')
                        elif scenario in ['refresh-hidden-after', 'refresh-consent-after', 'sticky-close']:
                            page.evaluate('''scenario=>{let once=false;pbjs.onEvent('auctionEnd',()=>{
                              if(once||__qa341.phase!==scenario)return;once=true;__qa341.boundaryFired=true;
                              if(scenario==='refresh-hidden-after')document.getElementById('publisher-primary').style.display='none';
                              else if(scenario==='refresh-consent-after')__qa341SetConsent(false);
                              else document.getElementById('close_sticky_ad').click();
                            });}''', scenario)
                        advance(page, 37000)
                        later = [entry for wire in row['wire'][row['wireBeforeRefresh']:] for entry in wire['entries']]
                        if scenario in ['refresh-hidden-before', 'refresh-hidden-after']:
                            require(not any(entry['wirePath'].endswith('/CustomPrimary') for entry in later), 'Hidden position refreshed')
                            require(any(entry['wirePath'].endswith('/CustomPeer') for entry in later), 'Healthy peer was cancelled')
                        elif scenario == 'refresh-consent-after':
                            require(not later, 'Changed consent allowed refresh GAM handoff')
                        elif scenario == 'sticky-close':
                            require(not any(entry['wirePath'].endswith('/CustomSticky') for entry in later), 'Closed Sticky refreshed')
                        else:
                            require(later and all(entry['wirePath'].endswith('/CustomSticky') for entry in later), 'Sticky-only refresh lost independence')
                        if scenario in ['refresh-hidden-after', 'refresh-consent-after', 'sticky-close']:
                            require(page.evaluate('!!__qa341.boundaryFired'), 'Auction-end race boundary never fired')
                    row['final'] = page.evaluate('__qa341.read()')
                    if scenario in ['refresh-hidden-before', 'refresh-hidden-after', 'refresh-consent-after', 'sticky-close']:
                        first_counter = row['checkpoints']['initial']['runtime']['operations']['counters']['handed']
                        final_counter = row['final']['runtime']['operations']['counters']['handed']
                        expected_handoffs = 1 if scenario.startswith('refresh-hidden') else 0
                        require(final_counter == first_counter + expected_handoffs, 'Cancelled refresh changed handoff counters or affected a healthy peer')
                    require(not row['pageErrors'] and not row['final']['errors'], 'Page/observer error')
                    row['status'] = 'PASS'
                except Exception as error:
                    row['status'], row['error'], failed = 'FAIL', str(error), True
                    try:
                        row['final'] = page.evaluate('__qa341.read()')
                    except Exception:
                        pass
                context.close()
                results.append(row)
                persist()
                print(json.dumps({key: row.get(key) for key in ['engine', 'key', 'program', 'status', 'error']}), flush=True)
        browser.close()
    require(not failed, 'Native regressions failed; preserve raw rows')
    if not args.only:
        validate_result(json.loads(output.read_text()), expected_rows=len(selected) * 2, current_witness=admission)


if __name__ == '__main__':
    main()
