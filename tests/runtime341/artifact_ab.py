"""Bounded original A/B loader execution over real private-loopback HTTP.

The root loader, minified arms and SDK are original ZIP bytes. Only the page,
one deliberately failed arm transport, CMP input and remote synthetic demand
are controlled. Native randomness, methods, leases and results stay native.
"""
import copy
import io
import json
import re
import time
import uuid
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

from artifact_attestation import attest_fixtures, read_file, sha256
from artifact_browser import fixture_page
from native_assets import load_gpt
from native_browser import CONSENT, OBSERVER, advance, until
from native_http import LoopbackAssetServer
from native_qualification import _logical_slot, _native_ledger, case_binding
from synthetic_responses import (bind_gam_wire, decode_gam_request,
                                 filled_gam_response, ortb_banner_response, ortb_request)

CASES = ('forced-A', 'forced-B', 'unforced-positive', 'arm-failure-fallback', 'reserved-identity-hold', 'foreign-sdk', 'counted-audience')
LOADER_PINS = {
    '1.7.0': '192929a269724e3b17b73a576111e0438998ee4bac5e7401c170a29b0f2576b7',
    '1.7.1': 'a53395fb19cbb45f5b63cb13a2622d9a79d67f9031217b08d6e1b2b0a8bc6be4',
}
AB_OBSERVER = r'''(() => {
  const q=window.__qa341AbHttp={loads:[],errors:[],exceptions:[]};
  addEventListener('error',e=>{if(e.error)q.exceptions.push({message:String(e.error.message),stack:e.error.stack||null});});
  for(const [event,key] of [['load','loads'],['error','errors']])document.addEventListener(event,e=>{
    const s=e.target;if(s instanceof HTMLScriptElement)q[key].push({src:s.src,
      integrity:s.integrity,crossOrigin:s.crossOrigin,nonce:s.nonce});
  },true);
})();'''


def _path(base, relative):
    result = (base / relative).resolve()
    assert result.is_relative_to(base.resolve()), 'A/B evidence path escapes its root'
    return result


def attest_ab_fixtures(path, *, private_reference_zip=None):
    """Independently bind original ZIPs, records, loader templates and saved arms."""
    path = Path(path).resolve()
    raw = read_file(path)
    envelope, base = json.loads(raw), path.parent
    assert envelope['schemaVersion'] == 1 and envelope['kind'] == 'runtime341-native-ab-fixtures'
    arm_ref = envelope['armFixtures']
    arm_path = _path(base, arm_ref['path'])
    read_file(arm_path, expected=arm_ref['sha256'])
    arms = attest_fixtures(arm_path, private_reference_zip=private_reference_zip)
    assert envelope['source'] == json.loads(read_file(arm_path))['source']
    by_key = {row['key']: row for row in arms['artifacts']}
    assert len(envelope['abBundles']) == len({row['key'] for row in envelope['abBundles']})
    bundles = []
    for bundle in envelope['abBundles']:
        acquisitions = bundle['acquisition']
        record_raw = read_file(_path(base, acquisitions['record']['path']), expected=acquisitions['record']['sha256'])
        zip_raw = read_file(_path(base, acquisitions['zip']['path']), expected=acquisitions['zip']['sha256'])
        record = json.loads(record_raw)
        assert sha256(zip_raw) == record['bundle']['zipSha256']
        with zipfile.ZipFile(io.BytesIO(zip_raw)) as archive:
            assert archive.testzip() is None, 'Original A/B ZIP failed CRC verification'
            names = archive.namelist()
            assert len(names) == len(set(names)) and all(not n.startswith('/') and '..' not in Path(n).parts for n in names)
            original = {name: archive.read(name) for name in names}
        expected = {row['path']: row for row in record['bundle']['files']}
        assert set(original) == set(expected) and len(expected) == len(record['bundle']['files'])
        for name, data in original.items():
            assert sha256(data) == expected[name]['sha256'] and len(data) == expected[name]['bytes']
            assert data == read_file(_path(base, bundle['filesDir'] + '/' + name))
        version = record['loader']['version']
        assert record['loader'] == {'version': version, 'sha256': LOADER_PINS[version]}
        assert bundle['loader']['version'] == version and bundle['loader']['sha256'] == LOADER_PINS[version]
        template = read_file(_path(base, bundle['loader']['template']['path']), expected=LOADER_PINS[version]).decode()
        match = re.search(r'\}\)\((\{.*\})\);\s*$', original['ads.js'].decode(), re.S)
        assert match and template.count('__AD_AB_CONFIG__') == 1
        config = json.loads(match.group(1))
        assert template.replace('__AD_AB_CONFIG__', match.group(1)).encode() == original['ads.js']
        for key in ('id', 'site', 'testId', 'name', 'trafficBPercent', 'arms', 'loader', 'nativeBootstrap'):
            assert config[key] == record[key]
        assert config.get('pageCounting') == record.get('pageCounting')
        assert bundle['rootEntry'] == {'memberPath': 'ads.js', 'sha256': sha256(original['ads.js'])}
        selected = {}
        for side, role in [('A', 'control'), ('B', 'treatment')]:
            binding = bundle['arms'][role]
            artifact = by_key[binding['artifactKey']]
            arm = record['arms'][side]
            assert binding['memberPath'] == arm['path'] and binding['program'] == 'ads.min.js'
            assert sha256(original[arm['path']]) == binding['programSha256'] == artifact['programHashes']['ads.min.js']
            assert record['sources'][side]['requestedSnapshotSha256'] == artifact['originalSnapshotSha256']
            assert record['sources'][side]['effectiveConfigSha256'] == artifact['effectiveConfigSha256']
            selected[side] = artifact
        assert selected['A']['mode'] == selected['B']['mode'] and selected['A']['logicalBindings'] == selected['B']['logicalBindings']
        if bundle['mode'] == 'ON':
            assert original['prebid.js'] == selected['A']['sdk'].data == selected['B']['sdk'].data
            assert record['nativeBootstrap'] == selected['A']['nativeBootstrap'] == selected['B']['nativeBootstrap']
        else:
            assert bundle['mode'] == 'OFF' and record['nativeBootstrap'] is None and 'prebid.js' not in original
        bundles.append({'metadata': bundle, 'base': str(base), 'record': record, 'original': original, 'arms': selected,
                        'zipSha256': sha256(zip_raw), 'recordSha256': sha256(record_raw)})
    return {'fixturesPath': str(path), 'fixturesSha256': sha256(raw), 'arms': arms, 'bundles': bundles}


def _snapshot(page):
    return page.evaluate('''() => ({state:__qa341.read(),ab:window.AdVariant?.snapshot(),
      measurement:window.AdVariant?.measurement(),http:__qa341AbHttp,
      root:window.__AD_AB_SDK_341?{baseUrl:__AD_AB_SDK_341.baseUrl,nonce:__AD_AB_SDK_341.nonce,
        frozen:Object.isFrozen(__AD_AB_SDK_341),lease:__AD_AB_SDK_341.rootLease.snapshot(),
        installedSame:__AD_AB_SDK_341.rootLease===window.__AD_SDK_LEASE_341}:null,
      serviceTargeting:window.googletag?.apiReady?Object.fromEntries(googletag.pubads().getTargetingKeys().map(k=>[k,googletag.pubads().getTargeting(k)])):null,
      nativeRefreshSource:window.googletag?.apiReady?Function.prototype.toString.call(googletag.pubads().refresh):null})''')


def run_artifact_ab_case(browser, root, bundle, name, engine):
    assert name in CASES and (name != 'foreign-sdk' or bundle['metadata']['mode'] == 'ON')
    assert name != 'counted-audience' or bundle['record']['loader']['version'] == '1.7.1'
    assert name not in ('unforced-positive', 'reserved-identity-hold', 'counted-audience') or bundle['record']['trafficBPercent'] in (0, 100), 'Unforced controls require genuine deterministic-weight original bundles'
    assert name != 'arm-failure-fallback' or bundle['record']['trafficBPercent'] == 100, 'Fallback requires a genuine100%-B original bundle'
    row = _run_once(browser, root, bundle, name, engine)
    row['nativeRandomSelectionRetries'] = []
    return row


def bind_webkit_guard_pairs(rows):
    """A WebKit minarm-only rethrow never stands alone as a passing control."""
    for negative in rows:
        evidence = negative.get('guardEvidence') or {}
        if not negative['passed'] or evidence.get('evidenceKind') != 'exact-root-gate-function-and-native-minarm-rethrow':
            continue
        binding = negative['binding']
        matches = []
        for positive in rows:
            other = positive['binding']
            if (negative.get('engine') != 'webkit' or positive.get('engine') != 'webkit'
                    or not positive['passed'] or positive['case'] not in ('unforced-positive', 'arm-failure-fallback')
                    or positive['transport'] != 'genuine-two-port-loopback-http'
                    or any(binding[key] != other[key] for key in ('zipSha256', 'recordSha256', 'rootSha256', 'experimentId', 'testId', 'executedArm'))
                    or binding['executedSource'] != other['executedSource']
                    or negative['rootGateProof'] != positive.get('rootGateProof')):
                continue
            state, ab = positive['observed']['state'], positive['observed']['ab']
            if (positive['wire'] and positive['nativeLedger']['handedSlots'] > 0 and state['gamCalls']
                    and all(call.get('returned') and not call.get('error') for call in state['gamCalls'])
                    and not ab['keyConflict'] and ab['exclusionReason'] is None
                    and all(wire['page'].get('Variant') == [ab['originalVariant']]
                            and wire['page'].get('VersionId') == [binding['testId']] for wire in positive['wire'])):
                matches.append(positive)
        ok = len(matches) == 1
        negative['checks'].append({'passed': ok, 'message': 'Distinct WebKit guard proof has one successful same-original unforced native minarm counterpart'})
        if not ok:
            negative['passed'] = False
            negative['error'] = 'Distinct WebKit guard proof lacks one exact same-original unforced positive counterpart'
        else:
            evidence['matchedPositiveRunId'] = matches[0]['runId']
            evidence['matchedPositiveWireSha256'] = sha256(json.dumps(matches[0]['wire'], sort_keys=True, separators=(',', ':')).encode())


def _run_once(browser, root, bundle, name, engine):
    meta, record, original = bundle['metadata'], bundle['record'], bundle['original']
    artifact = bundle['arms']['B' if name == 'forced-B' else 'A']
    is_on = meta['mode'] == 'ON'
    declared_audience = name == 'counted-audience'
    native_timers = engine == 'webkit' and name == 'reserved-identity-hold'
    gpt, gpt_pin = load_gpt(root)
    row = {'schemaVersion': 1, 'kind': 'runtime341-original-ab-native-case',
           'runtime341Qualified': False, 'fullAcceptance': False, 'scope': 'partial-original-ab-native',
           'runId': str(uuid.uuid4()), 'engine': engine, 'case': name, 'bundleKey': meta['key'], 'mode': meta['mode'],
           'binding': {'source': case_binding(artifact, 'ads.min.js'), 'zipSha256': bundle['zipSha256'],
                       'recordSha256': bundle['recordSha256'], 'rootSha256': meta['rootEntry']['sha256'],
                       'loader': record['loader'], 'experimentId': record['id'], 'testId': record['testId']},
           'passed': False, 'checks': [], 'resources': [], 'bidderRequests': [], 'wire': [],
           'blocked': [], 'errors': [], 'nativePageErrors': [], 'nativeGuardErrors': [], 'gptPin': gpt_pin,
           'timerTransport': 'unmodified-browser-wall-clock' if native_timers else 'playwright-clock',
           'continuedRequests': [], 'transportFailures': [], 'countingRequests': [],
           'countingScope': ('Actual browser emission at the declared synthetic HTTPS audience; synthetic204 response, no registered collector acceptance.'
                             if declared_audience else 'Forced visits are excluded; loopback audience is not the prepared counting audience. No positive collection assertion.')}

    def check(value, message):
        row['checks'].append({'passed': bool(value), 'message': message})
        if not value:
            raise AssertionError(message)

    with LoopbackAssetServer() as page_server, LoopbackAssetServer() as cdn_server:
        page_origin = record['pageCounting']['origins'][0] if declared_audience else page_server.origin
        wrapper_origin = page_origin if declared_audience else cdn_server.origin
        base = wrapper_origin + '/original/'
        wrapper_url = base + 'ads.js'
        page_url = page_origin + '/original/implementation.html'
        forced = ('B' if name == 'forced-B' else 'A') if name in ('forced-A', 'forced-B', 'foreign-sdk') else None
        nonce = 'qa341-original-ab-' + name
        assets = {}
        for member, data in original.items():
            if member == 'implementation.html':
                continue
            cdn_server.mount('/original/' + member, data,
                             headers=(('Access-Control-Allow-Origin', page_server.origin),))
            assets[base + member] = {'member': member, 'data': data,
                                    'kind': 'root' if member == 'ads.js' else 'sdk' if member == 'prebid.js' else 'arm'}
        html = fixture_page(original['implementation.html'], 'ads.js', artifact['logicalBindings'])
        assert html.count('src="./ads.js"') == 1
        html = html.replace('src="./ads.js"', 'nonce=' + json.dumps(nonce) + ' src=' + json.dumps(wrapper_url))
        alias_url = None
        before = ('<script>history.replaceState(null,"",location.pathname+"?ad_variant=' + forced + '");</script>') if forced else ''
        if name == 'foreign-sdk':
            alias_url = cdn_server.origin + '/foreign/prebid.js'
            cdn_server.mount('/foreign/prebid.js', original['prebid.js'], headers=(('Access-Control-Allow-Origin', page_server.origin),))
            assets[alias_url] = {'member': '/foreign/prebid.js', 'data': original['prebid.js'], 'kind': 'foreign-sdk'}
            before += ('<script src=' + json.dumps(alias_url) + ' integrity=' + json.dumps(record['nativeBootstrap']['integrity']) +
                      ' crossorigin="anonymous"></script><script>window.__qa341ForeignNative=window.pbjs;</script>')
        elif name == 'reserved-identity-hold':
            before = ('<script>window.googletag=window.googletag||{cmd:[]};googletag.cmd.push(()=>{'
                      'googletag.pubads().setTargeting("VersionId",' + json.dumps(record['testId']) + ');'
                      'window.__qa341InheritedTargeting=googletag.pubads().getTargeting("VersionId");});</script>'
                      '<script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>')
        marker = '<script data-ad-gpt="after-wrapper"'
        assert html.count(marker) == 1
        html = html.replace(marker, before + marker)
        page_server.mount('/original/implementation.html', html.encode(), content_type='text/html; charset=utf-8')
        row.update(pageOrigin=page_origin, wrapperOrigin=wrapper_origin, wrapperUrl=wrapper_url,
                   sdkUrl=base + 'prebid.js' if is_on else None, nonce=nonce,
                   transport='strict-offline-synthetic-https-fulfill' if declared_audience else 'genuine-two-port-loopback-http',
                   collectorRegistered=False, collectorAcceptanceQualified=False,
                   fixturePage={'originalHtmlSha256': sha256(original['implementation.html']),
                                'servedHtmlSha256': sha256(html.encode()),
                                'changes': ['synthetic-container-geometry', 'absolute-root-wrapper-url', 'root-script-nonce'] +
                                           (['native-history-supported-variant-query'] if forced else []) +
                                           ([name] if name in ('foreign-sdk', 'reserved-identity-hold') else [])})
        context = browser.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block')
        page = context.new_page()

        def route(intercepted):
            request, url = intercepted.request, intercepted.request.url
            parsed = urlsplit(url)
            if url == page_url or url in assets:
                asset = assets.get(url)
                if asset:
                    row['resources'].append({'kind': asset['kind'], 'member': asset['member'],
                                             'url': url, 'sha256': sha256(asset['data']), 'byteSize': len(asset['data'])})
                    if name == 'arm-failure-fallback' and asset['member'] == record['arms']['B']['path']:
                        row['transportFailures'].append({'member': asset['member'], 'url': url, 'input': 'actual-arm-network-abort'})
                        intercepted.abort('failed')
                        return
                if declared_audience:
                    assert parsed.scheme == 'https' and parsed.netloc == urlsplit(page_origin).netloc
                    intercepted.fulfill(content_type='application/javascript' if asset else 'text/html',
                                        body=asset['data'] if asset else html.encode())
                else:
                    assert parsed.scheme == 'http' and parsed.hostname == '127.0.0.1'
                    row['continuedRequests'].append({'url': url, 'method': request.method})
                    intercepted.continue_()
            elif url in gpt:
                row['resources'].append({'kind': 'gpt', 'url': url, 'sha256': sha256(gpt[url]), 'byteSize': len(gpt[url])})
                intercepted.fulfill(content_type='application/javascript', body=gpt[url])
            elif declared_audience and url == record['pageCounting']['endpoint']:
                headers = {'access-control-allow-origin': page_origin, 'access-control-allow-methods': 'POST',
                           'access-control-allow-headers': 'content-type'}
                if request.method != 'OPTIONS':
                    row['countingRequests'].append({'url': url, 'method': request.method,
                        'origin': request.headers.get('origin'), 'payload': request.post_data_json,
                        'response': {'status': 204, 'synthetic': True, 'collectorRegistered': False}})
                intercepted.fulfill(status=204, headers=headers)
            elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
                headers = {'access-control-allow-origin': page_origin, 'access-control-allow-credentials': 'true',
                           'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'}
                if request.method == 'OPTIONS':
                    intercepted.fulfill(status=204, headers=headers)
                    return
                body = ortb_request(request)
                bidder = 'openx' if 'openx.net' in url else 'pubmatic'
                row['bidderRequests'].append({'bidder': bidder, 'requestId': body.get('id'),
                    'impressionIds': [value['id'] for value in body['imp']]})
                intercepted.fulfill(content_type='application/json', headers=headers,
                    body=json.dumps(ortb_banner_response(body, bidder=bidder, price=1.5 if bidder == 'openx' else 1.25)))
            elif '/gampad/ads' in parsed.path:
                wire = decode_gam_request(request)
                row['wire'].append(wire)
                captured = page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>
                  [s.getSlotElementId(),{path:s.getAdUnitPath(),sizes:s.getSizes().filter(z=>
                    typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
                state = page.evaluate('__qa341.read()')
                bids = {value.get('adId'): value for value in state['seenNativeBids']}
                responses = []
                for native_id, entry in bind_gam_wire(wire, captured):
                    ad_id = entry['targeting'].get('hb_adid', [None])[0]
                    bid = bids.get(ad_id)
                    size = ([bid['width'], bid['height']] if bid else next(iter(captured[native_id]['sizes']), [300, 250]))
                    responses.append(filled_gam_response([native_id], paths={native_id: captured[native_id]['path']},
                        ad_ids={native_id: ad_id}, sizes={native_id: size}))
                intercepted.fulfill(status=200, content_type='text/plain; charset=utf-8',
                    headers={'access-control-allow-origin': page_origin, 'access-control-allow-credentials': 'true'},
                    body=''.join(responses))
            elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file'):
                intercepted.fulfill(content_type='application/json', headers={'access-control-allow-origin': '*'},
                    body=json.dumps({'dataAsOf': '2026-12-21', 'conversions': {
                        'EUR': {'EUR': 1, 'USD': 1.2}, 'USD': {'USD': 1, 'EUR': 1 / 1.2}}}))
            else:
                row['blocked'].append({'host': parsed.hostname, 'path': parsed.path})
                intercepted.abort()

        context.route('**/*', route)
        if hasattr(context, 'route_web_socket'):
            context.route_web_socket('**/*', lambda connection: connection.close())
        def page_error(error):
            row['errors'].append(str(error))
            row['nativePageErrors'].append({'message': str(error), 'stack': getattr(error, 'stack', None)})
        page.on('pageerror', page_error)
        context.add_init_script(CONSENT + '\n__qa341SetConsent(false);')
        context.add_init_script(OBSERVER)
        context.add_init_script(AB_OBSERVER)
        now = datetime(2026, 12, 21, 12, tzinfo=timezone.utc)
        if not native_timers:
            page.clock.install(time=now)
            page.clock.pause_at(now + timedelta(seconds=1))

        def step(milliseconds):
            if native_timers:
                page.wait_for_timeout(milliseconds)
            else:
                advance(page, milliseconds)

        def wait(condition, message, limit=15000):
            if not native_timers:
                return until(page, condition, message, limit=limit)
            deadline = time.monotonic() + limit / 1000
            while time.monotonic() < deadline:
                if condition():
                    return
                page.wait_for_timeout(50)
            raise AssertionError(message)

        def actual_guard_stack(detail):
            guard_frame = r'\bverifyDispatch(?:\s*\(|@)' + re.escape(wrapper_url) + r':\d'
            refresh_frame = r'\b(?:[A-Za-z_$][\w$]*\.)?refresh(?:\s*\(|@)' + re.escape(wrapper_url) + r':\d'
            return (isinstance(detail, str) and 'A/B startup held: reserved targeting or native ownership conflict.' in detail
                    and re.search(guard_frame, detail) and re.search(refresh_frame, detail)
                    and base + record['arms']['A']['path'] + ':' in detail)

        try:
            pending_started = time.monotonic()
            page.goto(page_url, wait_until='domcontentloaded')
            step(500)
            row['pending'] = _snapshot(page)
            row['pendingElapsedWallClockMilliseconds'] = round((time.monotonic() - pending_started) * 1000)
            if native_timers:
                check(row['pendingElapsedWallClockMilliseconds'] >= 500,
                      'Unmodified browser timers preserve at least500ms of real pending-CMP elapsed time')
            pending = row['pending']['state']
            check(not pending['calls'] and not pending['auctions'] and not pending['gamCalls'] and not row['wire']
                  and not any(value['kind'] == 'sdk' for value in row['resources']),
                  'Actual pending CMP gates root SDK demand, auctions and GAM')
            page.evaluate('__qa341SetConsent(true)')
            if name == 'reserved-identity-hold':
                try:
                    wait(lambda: page.evaluate('''() => window.AdVariant?.snapshot().keyConflict===true &&
                        __qa341.read().nativeSlots.length>0 && __qa341.read().errors.some(e=>e.includes('startup held'))''')
                        or any('startup held' in value for value in row['errors']),
                        'Native reserved identity did not reach the real guarded dispatch', limit=15000)
                    step(500)
                except Exception as native_error:
                    detail = str(native_error)
                    # Native timers may throw directly through Playwright's
                    # clock rather than becoming pageerror/unhandledrejection.
                    # Accept only the real root guard's exact message+stack.
                    if not actual_guard_stack(detail):
                        raise
                    row['nativeGuardErrors'].append({'channel': 'native-timer-through-playwright-clock', 'error': detail})
            else:
                wait(lambda: page.evaluate('''() => {
                  const q=__qa341.read();return q.nativeSlots.length>0&&q.nativeSlots.every(s=>
                    q.gptEvents.some(e=>e.type==='slotRenderEnded'&&e.slot.nativeId===s.nativeId));
                }'''), 'Original A/B root did not complete actual native GAM outcomes', limit=15000)
                step(500)
            row['observed'] = _snapshot(page)
            observed, ab = row['observed']['state'], row['observed']['ab']
            selected = ab['executionArm']
            if name in ('unforced-positive', 'arm-failure-fallback', 'reserved-identity-hold', 'counted-audience'):
                check(ab['originalVariant'] == ('A' if record['trafficBPercent'] == 0 else 'B'),
                      'Actual unforced assignment follows the genuine original0/100 traffic weight without mocked randomness')
                # Extract the entire dispatch-gate expression from the exact
                # attested root, then compare native Function#toString bytes.
                # This is an exact expression comparison, not a name/substring
                # or a wrapper around the method under observation.
                expressions = re.findall(r'\bvar refresh = (function \(slots\) \{ verifyDispatch\(slots\); return nativeRefresh\.apply\(this, arguments\); \});',
                                         original['ads.js'].decode())
                check(len(expressions) == 1, 'Original root contains exactly one complete native dispatch-gate expression')
                expected_gate, actual_gate = expressions[0], row['observed']['nativeRefreshSource']
                check(actual_gate == expected_gate, 'Actual installed native-GPT refresh gate exactly matches the unchanged original root expression')
                literal = b'A/B startup held: reserved targeting or native ownership conflict.'
                counts = {member: data.count(literal) for member, data in original.items() if member.endswith('.js')}
                check(counts['ads.js'] == 1 and all(count == 0 for member, count in counts.items() if member != 'ads.js'),
                      'Exact native guard literal occurs once in the original root and zero times in original arms/SDK')
                row['rootGateProof'] = {'rootSha256': sha256(original['ads.js']),
                    'expectedExpression': expected_gate, 'actualExpression': actual_gate,
                    'expressionSha256': sha256(expected_gate.encode()), 'literalOccurrences': counts}
            check(selected in ('A', 'B') and ab['runtimeStarted'], 'Exactly one real minified arm claims native runtime startup')
            row['binding']['executedArm'] = selected
            row['binding']['executedSource'] = case_binding(bundle['arms'][selected], 'ads.min.js')
            executed_artifact = bundle['arms'][selected]
            if name == 'reserved-identity-hold':
                row['logicalPositions'] = sorted({_logical_slot(slot, executed_artifact, observed['runtime'])
                                                   for slot in observed['nativeSlots']})
            else:
                row['nativeLedger'] = _native_ledger(observed, row['wire'], executed_artifact)
            loads = row['observed']['http']['loads']
            arm_url = base + record['arms'][selected]['path']
            check(any(value['src'] == arm_url and value['integrity'] == record['arms'][selected]['integrity']
                      and value['crossOrigin'] == 'anonymous' and value['nonce'] == nonce for value in loads),
                  'Real selected minified arm loads from its original path with exact SRI, CORS and inherited nonce')
            roots = [value for value in row['resources'] if value['kind'] == 'root']
            check(len(roots) == 1 and roots[0]['sha256'] == meta['rootEntry']['sha256'], 'Exactly one unchanged original root loader executes')
            if name.startswith('forced-') or name == 'foreign-sdk':
                expected = 'B' if name == 'forced-B' else 'A'
                check(selected == expected and ab['variant'] == expected and ab['originalVariant'] is None,
                      'Supported ad_variant parameter selects the requested actual arm without random assignment')
                check(not any(event['type'] == 'assignment' for event in row['observed']['measurement']['events']),
                      'Forced visits stay outside random assignment measurement')
            if name == 'arm-failure-fallback':
                check(ab['originalVariant'] == 'B' and selected == 'A' and ab['fallback'] and ab['fallbackRequested'],
                      'Actual random-B arm network failure selects the original control fallback')
                check(len(row['transportFailures']) == 1 and any(event['type'] == 'arm-failed' and event['arm'] == 'B'
                      for event in row['observed']['measurement']['events']), 'Actual B transport error is observed by the unchanged loader')
            if declared_audience:
                counting = record['pageCounting']
                check(row['countingRequests'] and ab['originalVariant'] in ('A', 'B'),
                      'Actual unforced native assignment emits browser counting fetches at the declared audience')
                for request in row['countingRequests']:
                    payload = request['payload']
                    check(request['origin'] == page_origin and request['method'] == 'POST'
                          and payload['collectionId'] == counting['id'] and payload['capability'] == counting['capability']
                          and payload['pageId'] == row['observed']['measurement']['pageId']
                          and payload['assigned'] == ab['originalVariant'],
                          'Actual browser counting emission retains original capability, page and assignment lineage')
                check(ab['pageCounting']['acknowledgedSequence'] is None,
                      'Synthetic204 emission response is not presented as registered collector acceptance')
            if name == 'reserved-identity-hold':
                row['inheritedTargeting'] = page.evaluate('window.__qa341InheritedTargeting')
                for value in [*row['nativePageErrors'], *row['observed']['http']['exceptions']]:
                    detail = (value.get('message') or '') + '\n' + (value.get('stack') or '')
                    if actual_guard_stack(detail):
                        row['nativeGuardErrors'].append({'channel': 'native-browser-error-event', 'error': detail})
                if row['nativeGuardErrors']:
                    row['guardEvidence'] = {'fullRootStackAvailable': True, 'evidenceKind': 'exact-original-root-guard-stack'}
                elif native_timers:
                    details = [(value.get('message') or '') + '\n' + (value.get('stack') or '') for value in row['nativePageErrors']]
                    expected_message = 'A/B startup held: reserved targeting or native ownership conflict. Remove the conflicting integration and reload.'
                    matching = [detail for detail in details if detail.split('\n', 1)[0] == expected_message
                                and re.search(r'\bat dispatch \(' + re.escape(arm_url) + r':\d+:\d+\)', detail)]
                    check(matching and row['rootGateProof']['actualExpression'] == row['rootGateProof']['expectedExpression'],
                          'WebKit native original-minarm rethrow binds the exact original installed root gate and unique literal')
                    row['nativeGuardErrors'].append({'channel': 'native-webkit-minarm-rethrow', 'error': matching[0]})
                    row['guardEvidence'] = {'fullRootStackAvailable': False,
                        'evidenceKind': 'exact-root-gate-function-and-native-minarm-rethrow',
                        'matchedPositiveRequired': True, 'matchedPositiveRunId': None,
                        'limit': 'JavaScriptCore rethrow stack omits the original caught root frames; no stack is synthesized.'}
                check(row['nativeGuardErrors'], 'Actual negative guard retains independently bound native throw/rethrow provenance')
                check(row['inheritedTargeting'] == [record['testId']] and ab['keyConflict']
                      and ab['exclusionReason'] == 'excluded-key-conflict', 'Actual native GPT inherited exact experiment identity causes exclusion')
                check(not row['wire'] and all(not call.get('returned') for call in observed['gamCalls'])
                      and any('startup held' in value for value in [*observed['errors'], *row['errors'],
                          *(item['error'] for item in row['nativeGuardErrors'])]),
                      'Native guarded GPT dispatch blocks the inherited experiment identity before any GAM wire')
            else:
                check(observed['gamCalls'] and row['wire'] and all(call.get('returned') and not call.get('error') for call in observed['gamCalls']),
                      'Actual native GPT handoffs return and serialize GAM requests')
                check(any(event['type'] == 'slotRenderEnded' and event['empty'] is False for event in observed['gptEvents']),
                      'Actual pinned GPT renders a local filled response')
                if name in ('unforced-positive', 'arm-failure-fallback', 'counted-audience'):
                    check(not ab['keyConflict'] and ab['exclusionReason'] is None
                          and all(wire['page'].get('Variant') == [ab['originalVariant']]
                                  and wire['page'].get('VersionId') == [record['testId']] for wire in row['wire']),
                          'Actual unforced positive counterpart serializes its correct original page Variant/VersionId without collision')
            sdk_resources = [value for value in row['resources'] if value['kind'] == 'sdk']
            lease = (observed.get('runtime', {}).get('readiness') or {}).get('sdk')
            if is_on:
                root_context = row['observed']['root']
                check(root_context and root_context['baseUrl'] == wrapper_url and root_context['nonce'] == nonce
                      and root_context['frozen'] and root_context['installedSame'], 'Actual arm retains the immutable original root SDK lease and base URL')
                if name == 'foreign-sdk':
                    check(not sdk_resources and lease['status'] == 'unavailable' and lease['reason'] == 'foreign-sdk'
                          and not observed['calls'] and not observed['auctions'] and not row['bidderRequests'],
                          'Actual preloaded native SDK is foreign; root does not claim it or create an auction')
                    check(page.evaluate('window.pbjs===window.__qa341ForeignNative&&pbjs.libLoaded===true'),
                          'The actual foreign SDK namespace remains untouched')
                    selected_artifact = bundle['arms'][selected]
                    readable = read_file(Path(selected_artifact['filesDir']) / 'ads.js',
                                         expected=selected_artifact['programHashes']['ads.js']).decode()
                    literals = re.findall(r'\bvar PUC_VERSION\s*=\s*("[^"\r\n]+")\s*;', readable)
                    check(len(literals) == 1, 'Attested readable arm has one explicit native creative version literal')
                    puc = json.loads(literals[0])
                    # The native metadata is static, independent of a selected
                    # bid. The exact values must be derivable from the attested
                    # public config and actual selected original SDK version.
                    actual_version = page.evaluate('String(pbjs.version)')
                    check(puc == '1.17.2' and actual_version in (record['nativeBootstrap']['version'], 'v' + record['nativeBootstrap']['version']),
                          'Reviewed static metadata binds to the original creative literal and actual selected SDK')
                    for wire in row['wire']:
                        for entry in wire['entries']:
                            values = {k: v for k, v in entry['targeting'].items() if k.startswith('hb_')}
                            check(set(values) <= {'hb_ver', 'hb_version'}
                                  and all(v == ([actual_version] if k == 'hb_version' else [puc]) for k, v in values.items()),
                                  'Foreign-SDK GAM fallback contains only exact attested static metadata, no native bid-selection targeting')
                else:
                    check(len(sdk_resources) == 1 and sdk_resources[0]['url'] == base + 'prebid.js'
                          and sdk_resources[0]['sha256'] == record['nativeBootstrap']['sha256'],
                          'Exactly one original SDK request uses the root adjacent path instead of the nested arm path')
                    check(lease and lease['status'] == 'ready' and lease['requests'] == 1 and lease['url'] == base + 'prebid.js',
                          'Actual root-owned SDK lease becomes ready with one adjacent request')
                    check(any(value['src'] == base + 'prebid.js' and value['integrity'] == record['nativeBootstrap']['integrity']
                              and value['crossOrigin'] == 'anonymous' and value['nonce'] == nonce for value in loads),
                          'Real native SDK load event preserves original SRI/CORS and root nonce')
                    check(observed['instrumentation']['nativeRequestPointerUnchanged'] is True and observed['calls']
                          and observed['auctions'] and observed['ends'] and row['bidderRequests'],
                          'Actual native before-hook preserves the SDK method while real SSP auctions complete')
                    if name != 'reserved-identity-hold':
                        targeted = {entry['targeting'].get('hb_adid', [None])[0] for wire in row['wire'] for entry in wire['entries']}
                        rendered = {bid['adId'] for bid in observed['seenNativeBids'] if bid.get('status') == 'rendered'}
                        check((targeted - {None}) & rendered & {value['adId'] for value in observed['renders']},
                              'Actual rendered original native bid identity/status matches GAM targeting')
            else:
                check(not sdk_resources and row['observed']['root'] is None and not observed['calls']
                      and not observed['auctions'] and not row['bidderRequests'], 'OFF root and original arm create no SDK load or auction wait')
            expected_errors = [error for error in observed['errors'] if name == 'reserved-identity-hold' and 'startup held' in error]
            check(not [error for error in observed['errors'] if error not in expected_errors]
                  and not [error for error in row['errors'] if name != 'reserved-identity-hold' or 'startup held' not in error],
                  'Only the explicit native identity-hold error is allowed')
            row['passed'] = True
        except Exception as error:
            row['error'] = str(error)
            try:
                row['failureObserved'] = _snapshot(page)
            except Exception as capture:
                row['captureError'] = str(capture)
        finally:
            row['httpRequests'] = {'pageOrigin': page_server.snapshot(), 'secondOrigin': cdn_server.snapshot()}
            if not declared_audience:
                actual = row['httpRequests']['secondOrigin']
                for value in row['continuedRequests']:
                    asset = assets.get(value['url'])
                    if asset:
                        matching = [event for event in actual if event['path'] == urlsplit(value['url']).path]
                        if not matching or any(event['sha256'] != sha256(asset['data'])
                                               or event['accessControlAllowOrigin'] != page_server.origin for event in matching):
                            row['passed'] = False
                            row['error'] = 'An original root/arm/SDK continuation lacks exact actual HTTP server byte/CORS proof'
            row['originalBytesUnchanged'] = all(read_file(Path(bundle['base']) / meta['filesDir'] / name) == data
                                                for name, data in original.items())
            if not row['originalBytesUnchanged']:
                row['passed'] = False
                row['error'] = 'An original A/B ZIP member changed during execution'
            context.close()
    return row
