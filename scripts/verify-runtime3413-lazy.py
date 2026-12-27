#!/usr/bin/env python3
"""Original ZIP Automatic BTF lifecycle matrix; native SDK/GPT, synthetic wire.

Run only after source/harness admission and closed-network execution approval.
Never patches an original ads.js/ads.min.js, SDK byte, GPT byte or native method.
"""
import argparse
import hashlib
import json
import os
import sys
import zipfile
from datetime import datetime, timedelta, timezone
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
sys.path.insert(0, str(ROOT / 'tests/runtime3413'))
from native_admission import admit, validate_result_scope
from native_assets import load_gpt
from native_browser import CONSENT, OBSERVER, advance, until
from synthetic_responses import decode_gam_request, filled_gam_response, ortb_request, ortb_banner_response
import lazy_lifecycle_native as lazy
import configured_lifecycle_native as configured
import missing_io_resilience as resilience
from receipt_checks import validate_lifecycle_row, requested_gam_paths
from configured_receipt_checks import validate_row as validate_configured_row

ORIGIN = 'https://lazy3413.example.invalid'


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def sha(body):
    return hashlib.sha256(body).hexdigest()


def validate(result, artifacts, admission, *, configured_control=False):
    matrix = configured if configured_control else lazy
    validate_result_scope(result, 'configured' if configured_control else 'lazy')
    require(result.get('sourceHead') == admission['artifactSourceHead'], 'Raw lifecycle source header differs')
    require(result.get('runtimeSha256') == admission['runtimeSha256'], 'Raw lifecycle runtime header differs')
    expected = {(a['key'], program, case) for a in artifacts
                for program in ('ads.js', 'ads.min.js') for case in matrix.cases(a)}
    actual = {(row['key'], row['program'], row['case']) for row in result['rows']}
    require(result['completed'] and result['status'] == 'PASS', 'Incomplete Automatic BTF result')
    require(actual == expected and len(result['rows']) == len(expected), 'Missing/duplicate Automatic BTF native cases')
    require(result['admission'] == result['admissionAfter'] == admission, 'Executed source/harness changed')
    by_key = {a['key']: a for a in artifacts}
    for row in result['rows']:
        artifact = by_key[row['key']]
        require(row['zipSha256'] == artifact['zipSha256'] and row['mode'] == artifact['mode'] and row['projection'] == artifact['projection'], 'Native original ZIP/mode binding differs')
        require(row['status'] == 'PASS' and row['checks'] and all(check['passed'] for check in row['checks']),
                'Missing or failed native assertions')
        require(not row['pageErrors'] and not row['final']['errors'], 'Browser/observer errors')
        require(row['checkpoints'] and lazy.peer_entries(row), 'Missing viewport/raw native wire evidence')
        if configured_control:
            require(row.get('ruleControl') == artifact['ruleControl'], 'Configured original rule provenance differs')
            validate_configured_row(row)
        else:
            validate_lifecycle_row(row)
        wrapper = [r for r in row['resources'] if r['kind'] == 'wrapper']
        require(len(wrapper) == 1 and wrapper[0]['member'] == row['program'] and wrapper[0]['sha256'] == artifact['files'][row['program']]['sha256'], 'Executed original program differs')
        allowed_paths=requested_gam_paths(artifact)
        require(all(slot['path'] in allowed_paths for call in row['final']['gamCalls'] for slot in call['slots']), 'Native handoff path differs from requested original binding')
        calls = row['final']['gamCalls']
        require(calls and all(call['returned'] and not call['error'] for call in calls), 'Native GAM call failed')
        handed = Counter(slot['nativeId'] for call in calls for slot in call['slots'])
        wired = Counter(entry['wireId'] for wire in row['wire'] for entry in wire['entries'])
        require(handed == wired, 'Accepted native GAM handoffs and raw wire differ')
        if artifact['mode'] != 'on':
            require(not row['bidderRequests'] and not row['final']['calls'] and not row['final']['auctions']
                    and row['final']['prebidVersion'] is None and not any(r['kind']=='sdk' for r in row['resources']), 'OFF initialized native demand')
        else:
            sdk = [r for r in row['resources'] if r['kind'] == 'sdk']
            require(len(sdk) == 1 and sdk[0]['sha256'] == artifact['files']['prebid.js']['sha256'] and
                    row['final']['instrumentation']['nativeRequestPointerUnchanged'] is True, 'Native SDK lease/pointer differs')


def main():
    from playwright.sync_api import sync_playwright
    parser = argparse.ArgumentParser()
    parser.add_argument('--engine', choices=['chromium', 'firefox', 'webkit'], required=True)
    parser.add_argument('--inputs', type=Path, default=ROOT / '.generated/runtime3413-qa/inputs.json')
    parser.add_argument('--only', help='Comma-separated artifact keys; diagnostic subset')
    parser.add_argument('--case', choices=['offscreen', 'redraw', 'refresh', 'zero-at-entry', 'initial-zero', 'consent-recovery', 'sticky-global-off', 'no-observer', 'inflight', 'fullfetch-inflight', 'configured-recovery'], help='Diagnostic case subset')
    parser.add_argument('--program', choices=['ads.js', 'ads.min.js'], help='Diagnostic original-program subset')
    parser.add_argument('--resilience', action='store_true', help='Separate missing-IO wrapper-flow evidence; never native browser support or acceptance')
    parser.add_argument('--configured', action='store_true', help='Separate configured500 archived-rule control; synthetic inventory, ordinary OFF')
    args = parser.parse_args()
    require(not (args.configured and args.resilience), 'Configured500 and missing-IO scopes are separate')
    matrix = configured if args.configured else lazy
    inputs = json.loads(args.inputs.read_text())
    require(inputs['runtime']['version'] == '3.41.3', 'Fresh admitted 3.41.3 ZIPs are required')
    admission = admit(ROOT, inputs)
    gpt, gpt_pin = load_gpt(ROOT)
    artifacts = [a for a in inputs['artifacts'] if matrix.selected(a) and
                 (not args.only or a['key'] in args.only.split(','))]
    require(artifacts, 'No Automatic BTF originals were selected')
    inventory = resilience_inventory = lazy.resilience_cases
    if not args.resilience:
        inventory = matrix.cases
    selected = [(a, p, c) for a in artifacts for p in ([args.program] if args.program else ('ads.js', 'ads.min.js')) for c in inventory(a)
                if not args.case or c == args.case]
    require(selected, 'No selected Automatic BTF native cases')
    rows = []
    diagnostic = bool(args.only or args.case or args.program)
    output = args.inputs.parent / (('configured-native-' if args.configured else 'missing-io-resilience-' if args.resilience else 'lazy-native-') + args.engine + ('-diagnostic' if diagnostic else '') + '.json')
    require(not output.exists(), 'Preserve existing raw result; use fresh originals for another diagnostic run')

    def persist():
        passed_status = resilience.DISPOSITION if args.resilience else 'PASS'
        failed = any(row['status'] != passed_status for row in rows)
        complete = len(rows) == len(selected)
        result = {'schemaVersion': 1, 'kind': configured.KIND if args.configured else resilience.KIND if args.resilience else 'runtime3413-original-zip-lazy-lifecycle',
                  'sourceHead': inputs['sourceHead'], 'runtimeSha256': inputs['runtime']['codeSha256'],
                  'gptPin': gpt_pin, 'admission': admission, 'admissionAfter': admit(ROOT, inputs) if complete else None,
                  'engine': args.engine, 'completed': complete and not diagnostic,
                  'status': 'FAIL' if failed else 'DIAGNOSTIC' if diagnostic else passed_status, 'rows': rows,
                  'limits': ['Original ZIP programs, native pinned SDK/GPT, actual IO and DOM/viewport, controlled clock and synthetic SSP/GAM transport.',
                             'Local source qualification only; hosted TEST acquisition and actual user tab switching are separate.']}
        if args.configured:
            result['limits'] += ['Synthetic configured500 inventories preserve the archived ALO/Novosti effective lazy-rule shapes; these are not current publisher source snapshots or full publisher templates.']
        if args.resilience:
            result['nativeAcceptance'] = False
            result['limits'] += ['The browser IO capability is deliberately absent. Wrapper-flow assertions do not qualify GPT creative delivery or missing-IO native support.',
                                 'Original pinned GPT dependency errors and complete in-page error stacks are retained; unexpected errors fail.']
        output.write_text(json.dumps(result, indent=2) + '\n')
        return result

    with sync_playwright() as pw:
        options = {}
        if args.engine == 'chromium' and os.environ.get('TESSERA_CHROMIUM_EXECUTABLE'):
            options = {'executable_path': os.environ['TESSERA_CHROMIUM_EXECUTABLE'],
                       'args': ['--no-sandbox', '--disable-dev-shm-usage']}
        browser = getattr(pw, args.engine).launch(headless=True, **options)
        for artifact, program, case in selected:
            folder = Path(artifact['folder'])
            require(sha((folder / 'original.zip').read_bytes()) == artifact['zipSha256'], 'Original ZIP changed')
            with zipfile.ZipFile(folder / 'original.zip') as archive:
                require(archive.testzip() is None, 'Original ZIP CRC mismatch')
                members = {name: archive.read(name) for name in archive.namelist()}
            require(set(members) == set(artifact['files']), 'Original member inventory changed')
            for name, pin in artifact['files'].items():
                require(sha(members[name]) == pin['sha256'] and len(members[name]) == pin['byteSize'], 'Original member changed: ' + name)
            role = {**artifact, 'scenario': 'lazy-' + case}
            html = matrix.decorate_html(members['implementation.html'].decode().replace('./ads.min.js', './' + program), role)
            row = {'engine': args.engine, 'browserVersion': browser.version, 'key': artifact['key'],
                   'mode': artifact['mode'], 'projection': artifact['projection'], 'program': program, 'case': case,
                   'scenario': 'configured-500' if args.configured else 'lazy-lifecycle', 'zipSha256': artifact['zipSha256'], 'wire': [],
                   'bidderRequests': [], 'blocked': [], 'pageErrors': [], 'checks': [], 'checkpoints': {}, 'resources': []}
            if args.configured:
                row['ruleControl'] = artifact['ruleControl']
            context = browser.new_context(viewport={'width': 1280, 'height': 1200}, service_workers='block')
            page = context.new_page()
            row['pageErrorDetails'] = []
            page.on('pageerror', lambda error: (row['pageErrors'].append(str(error)),
                row['pageErrorDetails'].append({'message': str(error), 'stack': error.stack, 'name': error.name})))
            held, holding = {}, {'group': None}

            def check(condition, message):
                row['checks'].append({'passed': bool(condition), 'message': message})
                require(condition, message)

            def hold(group):
                holding['group'] = group

            def release(group):
                for intercepted, headers, response in held.pop(group, []):
                    intercepted.fulfill(content_type='application/json', headers=headers, body=json.dumps(response))

            transport = {'hold': hold, 'release': release, 'pending': lambda group: len(held.get(group, []))}

            def route(intercepted):
                request, url = intercepted.request, intercepted.request.url
                parsed = urlsplit(url)
                if url == ORIGIN + '/implementation.html':
                    intercepted.fulfill(content_type='text/html', body=html)
                elif url in gpt:
                    row['resources'].append({'kind':'gpt','url':url,'sha256':sha(gpt[url]),'byteSize':len(gpt[url])})
                    intercepted.fulfill(content_type='application/javascript', body=gpt[url])
                elif url.startswith(ORIGIN + '/') and parsed.path.rsplit('/', 1)[-1] in members:
                    name = parsed.path.rsplit('/', 1)[-1]
                    row['resources'].append({'kind':'sdk' if name=='prebid.js' else 'wrapper' if name==program else 'asset','member':name,'sha256':sha(members[name]),'byteSize':len(members[name])})
                    intercepted.fulfill(content_type='application/javascript' if name.endswith('.js') else 'text/css', body=members[name])
                elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
                    headers = {'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true',
                               'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'}
                    if request.method == 'OPTIONS':
                        intercepted.fulfill(status=204, headers=headers)
                        return
                    body = ortb_request(request)
                    bidder = 'openx' if 'openx.net' in url else 'pubmatic'
                    response = ortb_banner_response(body, bidder=bidder, price=1.5 if bidder == 'openx' else 1.25)
                    row['bidderRequests'].append({'at': page.evaluate('Date.now()'), 'bidder': bidder,
                                                  'request': body, 'response': response, 'held': holding['group']})
                    if holding['group']:
                        held.setdefault(holding['group'], []).append((intercepted, headers, response))
                    else:
                        intercepted.fulfill(content_type='application/json', headers=headers, body=json.dumps(response))
                elif parsed.hostname in ('securepubads.g.doubleclick.net', 'pubads.g.doubleclick.net') and parsed.path == '/gampad/ads':
                    wire = decode_gam_request(request)
                    wire['at'] = page.evaluate('Date.now()')
                    wire['phase'] = page.evaluate('__qa341.phase')
                    row['wire'].append(wire)
                    intercepted.fulfill(content_type='text/plain; charset=utf-8',
                        headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true'},
                        body=filled_gam_response(wire['ids'], paths={entry['wireId']: entry['wirePath'] for entry in wire['entries']},
                            sizes={entry['wireId']: ((320, 50) if entry['wirePath'].endswith('/CustomSticky') else (300, 250)) for entry in wire['entries']},
                            ad_ids={entry['wireId']: entry['targeting'].get('hb_adid', [None])[0] for entry in wire['entries']}))
                elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file'):
                    intercepted.fulfill(content_type='application/json', headers={'access-control-allow-origin':'*'},
                        body=json.dumps({'dataAsOf':'2026-12-24','conversions':{'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}}))
                else:
                    row['blocked'].append({'host': parsed.hostname, 'path': parsed.path})
                    intercepted.abort()

            context.route('**/*', route)
            if hasattr(context, 'route_web_socket'):
                context.route_web_socket('**/*', lambda socket: socket.close())
            extra = ''
            if args.resilience:
                extra += '\n' + resilience.OBSERVE_ERRORS
            context.add_init_script(CONSENT + '\n' + OBSERVER + '\n' + matrix.init_script(role) + '\n' + extra)
            now = datetime(2026, 12, 23, 10, tzinfo=timezone.utc)
            page.clock.install(time=now)
            page.clock.pause_at(now + timedelta(seconds=1))
            try:
                page.goto(ORIGIN + '/implementation.html', wait_until='domcontentloaded')
                matrix.run(page, row, role, advance, until, check, transport=transport)
                row['final'] = lazy.state(page)
                row['domRequests'] = page.evaluate('__qa3413DOM.requests')
                lazy.check_no_demand(page, row, artifact, check)
                if artifact['mode']=='on':
                    check(len([r for r in row['resources'] if r['kind']=='sdk'])==1 and row['final']['instrumentation']['nativeRequestPointerUnchanged'] is True, 'One exact native SDK lease and native request pointer survive the lifecycle')
                if args.resilience:
                    row['missingIoObservation'] = page.evaluate('window.__qa3413MissingIo')
                    resilience.validate_errors(args.engine, row['missingIoObservation'], row['pageErrors'], row['pageErrorDetails'], row['final']['errors'])
                    row.update(status=resilience.DISPOSITION, wrapperFlowPassed=True, nativeAcceptance=False, nativeGPTDependency='unavailable')
                    resilience.validate_row(row, artifact)
                else:
                    check(not row['pageErrors'] and not row['final']['errors'], 'No native page/observer error')
                    row['status'] = 'PASS'
            except Exception as error:
                row['status'], row['error'] = 'FAIL', str(error)
                try:
                    row['final'] = lazy.state(page)
                    row['domRequests'] = page.evaluate('__qa3413DOM.requests')
                except Exception as capture:
                    row['captureError'] = str(capture)
            finally:
                context.close()
            rows.append(row)
            persist()
            print(json.dumps({key: row.get(key) for key in ['engine', 'key', 'program', 'case', 'status', 'error']}), flush=True)
        browser.close()
    result = persist()
    require(all(row['status'] == (resilience.DISPOSITION if args.resilience else 'PASS') for row in rows), 'Automatic BTF regressions failed; preserve raw rows')
    if not diagnostic:
        if args.resilience:
            resilience.validate_result(result, artifacts, admission, resilience_inventory)
        else:
            validate(result, artifacts, admission, configured_control=args.configured)


if __name__ == '__main__':
    main()
