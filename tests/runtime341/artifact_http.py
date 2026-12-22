"""Original registered wrapper startup over genuine two-origin HTTP transport.

Only the surrounding page and remote synthetic demand transport are controlled.
The wrapper, native SDK, descriptors and every original package member stay
unchanged. This produces bounded observations, not release qualification.
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import MappingProxyType
from urllib.parse import urlsplit
import copy
import json
import uuid

from artifact_attestation import read_file, sha256
from artifact_browser import fixture_page
from native_assets import load_gpt
from native_browser import CONSENT, OBSERVER, advance, until
from native_http import CASES, LoopbackAssetServer
from native_qualification import case_binding
from synthetic_responses import (bind_gam_wire, decode_gam_request,
                                 filled_gam_response, ortb_banner_response, ortb_request)

HTTP_OBSERVER = r'''(() => {
  const state=window.__qa341HttpStartup={loads:[],errors:[]};
  for(const [event,key] of [['load','loads'],['error','errors']])document.addEventListener(event,value=>{
    const script=value.target;
    if(script instanceof HTMLScriptElement)state[key].push({src:script.src,
      integrity:script.integrity,crossOrigin:script.crossOrigin});
  },true);
})();'''


def original_http_page(raw, program, bindings, wrapper_url):
    page = fixture_page(raw, program, bindings)
    marker = 'src="./' + program + '"'
    if page.count(marker) != 1:
        raise AssertionError('Original example must have one canonical wrapper tag')
    return page.replace(marker, 'src=' + json.dumps(wrapper_url))


def run_artifact_http_case(browser, root, artifact, program, name, engine, scenario=None):
    """Optional independently owned scenarios reuse real transport and observers.

    A scenario exposes name, prepare_page(html, context), after_pending(...),
    after_initial(...), and validate(row, artifact, check). It cannot replace a
    mounted original member. Its validator supplements the common original-byte
    and pending-CMP checks; it is not a release qualification flag.
    """
    assert (name in CASES or scenario is not None and scenario.name == name) and program in ('ads.js', 'ads.min.js')
    assert artifact['mode']['effectivePrebid'] is True and not artifact['inactiveOnly']
    files = Path(artifact['filesDir'])
    original = {member: read_file(files / member, expected=proof['sha256'])
                for member, proof in artifact['files'].items()}
    assert original['prebid.js'] == artifact['sdk'].data
    descriptor = artifact['nativeBootstrap']
    gpt, gpt_pin = load_gpt(root)
    transport_name = name if scenario is None else getattr(scenario, 'transport', 'cross-origin-cors')
    assert transport_name in CASES
    case_name = name if scenario is None else scenario.name
    success = transport_name in ('same-origin', 'cross-origin-cors')
    response_bytes = original['prebid.js'] + b'\n' if transport_name == 'cross-origin-sri-tamper' else original['prebid.js']
    row = {
        'schemaVersion': 1, 'kind': 'runtime341-original-http-startup-case',
        'runtime341Qualified': False, 'fullAcceptance': False,
        'scope': 'Original wrapper HTTP startup and CMP-respecting native/fallback delivery only',
        'runId': str(uuid.uuid4()), 'engine': engine, 'program': program, 'case': case_name,
        'transportCase': transport_name,
        'binding': case_binding(artifact, program), 'passed': False, 'checks': [],
        'resources': [], 'bidderRequests': [], 'wire': [], 'blocked': [], 'errors': [],
        'securityMessages': [], 'failedRequests': [], 'continuedRequests': [], 'gptPin': gpt_pin,
        'nativeBootstrap': descriptor,
        'expectedSdkExecution': success if scenario is None else None, 'sdkResponseSha256': sha256(response_bytes),
        'sdkResponseByteSize': len(response_bytes),
        'originalPackage': {'files': artifact['files'], 'allBytesUnchanged': False},
    }

    def check(value, message):
        row['checks'].append({'passed': bool(value), 'message': message})
        if not value:
            raise AssertionError(message)

    def resource(kind, url, data):
        row['resources'].append({'kind': kind, 'url': url, 'sha256': sha256(data), 'byteSize': len(data)})

    with LoopbackAssetServer() as page_server, LoopbackAssetServer() as cdn_server:
        wrapper_server = page_server if transport_name == 'same-origin' else cdn_server
        wrapper_url = wrapper_server.origin + '/original/' + program
        sdk_url = wrapper_server.origin + '/original/prebid.js'
        page_url = page_server.origin + '/original/implementation.html'
        cors = () if transport_name in ('same-origin', 'cross-origin-no-cors') else (
            ('Access-Control-Allow-Origin', page_server.origin),)
        local_assets = {}
        for member, data in original.items():
            if member == 'implementation.html':
                continue
            headers = cors if member == 'prebid.js' else (('Access-Control-Allow-Origin', page_server.origin),)
            content_type = ('application/javascript' if member.endswith('.js') else
                            'text/css' if member.endswith('.css') else 'application/json')
            wrapper_server.mount('/original/' + member,
                                 response_bytes if member == 'prebid.js' else data,
                                 content_type=content_type, headers=headers)
            local_assets[wrapper_server.origin + '/original/' + member] = {
                'kind': 'sdk' if member == 'prebid.js' else 'wrapper' if member == program else 'package-asset',
                'data': response_bytes if member == 'prebid.js' else data}
        html = original_http_page(original['implementation.html'], program,
                                  artifact['logicalBindings'], wrapper_url)
        if scenario is not None:
            def mount_alias(path, data, kind='foreign-sdk'):
                assert isinstance(kind, str) and kind not in ('sdk', 'wrapper'), 'An alias cannot impersonate an original member'
                wrapper_server.mount(path, data, headers=(('Access-Control-Allow-Origin', page_server.origin),))
                url = wrapper_server.origin + path
                assert url not in local_assets
                local_assets[url] = {'kind': kind, 'data': data}
                return url
            html = scenario.prepare_page(html, {
                'original': MappingProxyType(original), 'page_origin': page_server.origin,
                'wrapper_origin': wrapper_server.origin, 'wrapper_url': wrapper_url,
                'sdk_url': sdk_url, 'mount_alias': mount_alias, 'program': program,
                'native_bootstrap': MappingProxyType(descriptor)})
            assert isinstance(html, str)
            row['scenario'] = {'name': scenario.name, 'transport': transport_name}
        page_server.mount('/original/implementation.html', html.encode(), content_type='text/html; charset=utf-8')
        row.update(pageOrigin=page_server.origin, wrapperOrigin=wrapper_server.origin,
                   wrapperUrl=wrapper_url, sdkUrl=sdk_url,
                   fixturePage={'originalHtmlSha256': sha256(original['implementation.html']),
                                'servedHtmlSha256': sha256(html.encode()),
                                'changes': ['select-original-program', 'synthetic-container-geometry',
                                            'absolute-wrapper-origin-for-http-startup']
                                           + (['scenario-page-setup'] if scenario is not None else [])})
        context = browser.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block')
        page = context.new_page()

        def route(intercepted):
            request, url = intercepted.request, intercepted.request.url
            parsed = urlsplit(url)
            if url == page_url or url in local_assets:
                check(parsed.scheme == 'http' and parsed.hostname == '127.0.0.1', 'Only literal loopback assets continue to TCP')
                row['continuedRequests'].append({'url': url, 'method': request.method})
                asset = local_assets.get(url)
                if asset:
                    resource(asset['kind'], url, asset['data'])
                intercepted.continue_()
            elif url in gpt:
                resource('gpt', url, gpt[url])
                intercepted.fulfill(content_type='application/javascript', body=gpt[url])
            elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
                headers = {'access-control-allow-origin': page_server.origin,
                           'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*',
                           'access-control-allow-methods': 'POST'}
                if request.method == 'OPTIONS':
                    intercepted.fulfill(status=204, headers=headers)
                    return
                body = ortb_request(request)
                bidder = 'openx' if 'openx.net' in url else 'pubmatic'
                row['bidderRequests'].append({'bidder': bidder, 'requestId': body.get('id'),
                    'impressionIds': [value['id'] for value in body['imp']]})
                intercepted.fulfill(content_type='application/json', headers=headers,
                    body=json.dumps(ortb_banner_response(body, bidder=bidder,
                        price=1.5 if bidder == 'openx' else 1.25)))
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
                    responses.append(filled_gam_response([native_id],
                        paths={native_id: captured[native_id]['path']}, ad_ids={native_id: ad_id}, sizes={native_id: size}))
                intercepted.fulfill(status=200, content_type='text/plain; charset=utf-8',
                    headers={'access-control-allow-origin': page_server.origin, 'access-control-allow-credentials': 'true'},
                    body=''.join(responses))
            elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file') or url == artifact['config'].get('options', {}).get('currencyConversion', {}).get('url'):
                intercepted.fulfill(content_type='application/json', headers={'access-control-allow-origin': '*'},
                    body=json.dumps({'dataAsOf': '2026-12-21', 'conversions': {
                        'EUR': {'EUR': 1, 'USD': 1.2}, 'USD': {'USD': 1, 'EUR': 1 / 1.2}}}))
            else:
                row['blocked'].append({'host': parsed.hostname, 'path': parsed.path})
                intercepted.abort()

        def console(message):
            if any(value in message.text.lower() for value in ('cors', 'cross-origin', 'integrity', 'digest', 'access-control')):
                row['securityMessages'].append({'type': message.type, 'text': message.text[:1500]})

        context.route('**/*', route)
        if hasattr(context, 'route_web_socket'):
            context.route_web_socket('**/*', lambda connection: connection.close())
        page.on('console', console)
        page.on('pageerror', lambda error: row['errors'].append(str(error)[:1000]))
        page.on('requestfailed', lambda request: row['failedRequests'].append({'url': request.url, 'error': request.failure}))
        context.add_init_script(CONSENT + '\n__qa341SetConsent(false);')
        context.add_init_script(OBSERVER)
        context.add_init_script(HTTP_OBSERVER)
        now = datetime(2026, 12, 21, 12, tzinfo=timezone.utc)
        page.clock.install(time=now)
        page.clock.pause_at(now + timedelta(seconds=1))
        try:
            page.goto(page_url, wait_until='domcontentloaded')
            advance(page, 500)
            row['pending'] = {'state': page.evaluate('__qa341.read()'), 'wire': copy.deepcopy(row['wire']),
                              'resources': copy.deepcopy(row['resources']),
                              'httpRequests': {'pageOrigin': page_server.snapshot(), 'secondOrigin': cdn_server.snapshot()}}
            pending = row['pending']['state']
            check(not pending['calls'] and not pending['auctions'] and not pending['gamCalls']
                  and not row['wire'] and not any(value['kind'] == 'sdk' for value in row['resources']),
                  'Actual pending CMP callback gates SDK HTTP load, auctions and GAM')
            if scenario is not None:
                scenario.after_pending(page, row, artifact, check)
            page.evaluate('__qa341SetConsent(true)')
            until(page, lambda: page.evaluate('''() => {
              const q=__qa341.read(),slots=q.nativeSlots;
              return slots.length>0&&slots.every(s=>q.gptEvents.some(e=>e.type==='slotRenderEnded'&&e.slot.nativeId===s.nativeId));
            }'''), 'Actual original wrapper did not complete native GAM render outcomes', limit=15000)
            advance(page, 500)
            if scenario is not None:
                row['initial'] = {'state': page.evaluate('__qa341.read()'), 'wire': copy.deepcopy(row['wire']),
                                  'resources': copy.deepcopy(row['resources'])}
                scenario.after_initial(page, row, artifact, check)
            row['state'] = page.evaluate('__qa341.read()')
            row['httpEvents'] = page.evaluate('({loads:__qa341HttpStartup.loads.slice(),errors:__qa341HttpStartup.errors.slice()})')
            row['sdkState'] = page.evaluate('''() => ({libLoaded:window.pbjs?.libLoaded===true,
              version:window.pbjs?.version??null,requestBids:typeof window.pbjs?.requestBids,
              setConfig:typeof window.pbjs?.setConfig,onEvent:typeof window.pbjs?.onEvent})''')
            row['httpRequests'] = {'pageOrigin': page_server.snapshot(), 'secondOrigin': cdn_server.snapshot()}
            state = row['state']
            lease = (state.get('runtime', {}).get('readiness') or {}).get('sdk')
            row['lease'] = lease
            expected_error = 'Cross-origin script load denied by Cross-Origin Resource Sharing policy.'
            row['expectedLoadErrors'] = [value for value in row['errors']
                if name == 'cross-origin-no-cors' and value == expected_error]
            check(not [value for value in row['errors'] if value not in row['expectedLoadErrors']] and not state['errors'],
                  'Only expected browser policy errors occurred')
            wrapper = [value for value in row['resources'] if value['kind'] == 'wrapper']
            sdk = [value for value in row['resources'] if value['kind'] == 'sdk']
            requests = [value for server in row['httpRequests'].values() for value in server]
            served_sdk = [value for value in requests if value['path'] == '/original/prebid.js']
            check(len(wrapper) == 1 and wrapper[0]['sha256'] == artifact['programHashes'][program],
                  'Exactly one original wrapper executed without rewriting its bytes')
            check(all(sha256(read_file(files / member)) == proof['sha256'] for member, proof in artifact['files'].items()),
                  'Every original packaged byte is unchanged after execution')
            row['originalPackage']['allBytesUnchanged'] = True
            if scenario is not None:
                scenario.validate(row, artifact, check)
                row['passed'] = True
                return row
            check(len(sdk) == len(served_sdk) == 1 and sdk[0]['url'] == sdk_url,
                  'Exactly one SDK request reached the actual HTTP server adjacent to the wrapper origin')
            check(served_sdk[0]['sha256'] == row['sdkResponseSha256'], 'HTTP server served the intended SDK response bytes')
            check(lease and lease['url'] == sdk_url and lease['requests'] == 1 and lease['transport'] == 'adjacent-url'
                  and lease['sha256'] == artifact['sdkSha256'] and lease['integrity'] == descriptor['integrity'],
                  'Actual wrapper SDK lease retains its adjacent URL, selected SHA/SRI and one request')
            events = row['httpEvents']['loads' if success else 'errors']
            check(any(value['src'] == sdk_url and value['integrity'] == descriptor['integrity']
                      and value['crossOrigin'] == 'anonymous' for value in events),
                  'Actual SDK element produced its native load/error event with unchanged SRI/CORS attributes')
            check(state['gamCalls'] and row['wire'] and state['gptReady'], 'Actual pinned GPT made CMP-permitted fallback/native requests')
            check(all(value.get('returned') and not value.get('error') for value in state['gamCalls']), 'Actual native GPT handoffs returned')
            check(any(value['type'] == 'slotRenderEnded' and value['empty'] is False for value in state['gptEvents']),
                  'Actual pinned GPT accepted a synthetic filled response')
            if success:
                check(lease['status'] == 'ready' and row['sdkState']['libLoaded']
                      and row['sdkState']['version'] in (descriptor['version'], 'v' + descriptor['version']),
                      'Original selected SDK initialized and the actual wrapper lease is ready')
                check(state['instrumentation']['requestHook'] == 'actual-native-before'
                      and state['instrumentation']['nativeRequestPointerUnchanged'] is True,
                      'Actual native before-hook observed demand without replacing the SDK method')
                check(state['calls'] and state['auctions'] and state['ends'] and row['bidderRequests'],
                      'Original wrapper performed real SDK auctions and SSP adapter exchanges')
                targeted = {entry['targeting'].get('hb_adid', [None])[0] for wire in row['wire'] for entry in wire['entries']}
                native_rendered = {value['adId'] for value in state['seenNativeBids'] if value.get('status') == 'rendered'}
                rendered = {value['adId'] for value in state['renders']}
                check((targeted - {None}) & native_rendered & rendered,
                      'Actual rendered native adId/status matches the GAM-targeted original SDK bid')
            else:
                check(lease['status'] == 'unavailable' and lease['reason'] == 'load-error'
                      and not row['sdkState']['libLoaded'], 'Browser policy failure makes the actual wrapper SDK lease unavailable')
                check(not state['calls'] and not state['auctions'] and not state['responses'] and not row['bidderRequests'],
                      'Rejected SDK never became a native auction or bidder request')
                check(all(not any(key.startswith('hb_') for key in entry['targeting'])
                          for wire in row['wire'] for entry in wire['entries']),
                      'Actual CMP-permitted GAM fallback carries no rejected SDK targeting')
                messages = ' '.join(value['text'].lower() for value in row['securityMessages'])
                if name == 'cross-origin-no-cors':
                    check(served_sdk[0]['sha256'] == artifact['sdkSha256']
                          and served_sdk[0]['accessControlAllowOrigin'] is None
                          and any(value in messages for value in ('cors', 'cross-origin', 'access-control')),
                          'Actual browser rejected unchanged SDK bytes because ACAO was absent')
                else:
                    check(served_sdk[0]['sha256'] != artifact['sdkSha256']
                          and served_sdk[0]['accessControlAllowOrigin'] == page_server.origin
                          and ('integrity' in messages or 'digest' in messages),
                          'Actual browser rejected only the intentionally mismatched HTTP response under valid CORS')
            row['passed'] = True
        except Exception as error:
            row['error'] = str(error)
            row['httpRequests'] = {'pageOrigin': page_server.snapshot(), 'secondOrigin': cdn_server.snapshot()}
            try:
                row['failureState'] = page.evaluate('__qa341.read()')
                row['failureHttpEvents'] = page.evaluate('__qa341HttpStartup')
            except Exception as capture:
                row['captureError'] = str(capture)
        finally:
            context.close()
    return row
