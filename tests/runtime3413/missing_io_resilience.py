"""Strict wrapper-flow resilience evidence, explicitly outside native support."""
import re
import json
import zipfile
from collections import Counter
from pathlib import Path

KIND = 'runtime3413-missing-io-wrapper-resilience'
DISPOSITION = 'EXPECTED_NATIVE_GPT_DEPENDENCY_UNAVAILABLE'
GPT_URL = 'https://securepubads.g.doubleclick.net/pagead/managed/js/gpt/m202611120201/pubads_impl.js'
MESSAGES = {'chromium': 'output error: IntersectionObserver is not defined',
            'firefox': 'output error: IntersectionObserver is not defined',
            'webkit': "output error: Can't find variable: IntersectionObserver"}

OBSERVE_ERRORS = r'''(() => {
  const q=window.__qa3413MissingIo={capabilityAtInit:typeof IntersectionObserver,errors:[]};
  function own(reason,key){const field=reason&&Object.getOwnPropertyDescriptor(reason,key);return field&&Object.prototype.hasOwnProperty.call(field,'value')&&typeof field.value==='string'?field.value:null;}
  function record(kind,reason){q.errors.push({kind,name:own(reason,'name'),message:own(reason,'message'),stack:own(reason,'stack')});}
  addEventListener('unhandledrejection',event=>record('unhandledrejection',event.reason));
  addEventListener('error',event=>record('error',event.error));
})();'''


def check(condition, message):
    if not condition:
        raise AssertionError(message)


def validate_errors(engine, observation, page_errors, page_details, observer_errors):
    check(engine in MESSAGES, 'Unknown resilience engine')
    check(observation.get('capabilityAtInit') == 'undefined', 'Missing-IO resilience input was not actually absent')
    errors = observation.get('errors', [])
    check(errors and len(errors) == len(observer_errors) and len(page_errors) == len(page_details) and page_errors and
          (1 <= len(page_errors) <= len(errors) if engine == 'webkit' else len(page_errors) == len(errors)),
          'Unexplained or missing native error observation')
    expected = 'InputError: ' + MESSAGES[engine]
    check(all(value == expected for value in observer_errors), 'Unknown page/observer error in missing-IO resilience')
    for error in errors:
        check(error.get('kind') == 'unhandledrejection' and error.get('name') == 'InputError'
              and error.get('message') == MESSAGES[engine], 'Unexpected native dependency error')
        stack = error.get('stack')
        check(isinstance(stack, str) and bool(stack), 'Native dependency failure lacks its original stack')
        urls = re.findall(r'https?://[^\s)]+', stack)
        urls = [re.sub(r':\d+(?::\d+)?$', '', value) for value in urls]
        check(urls and set(urls) == {GPT_URL}, 'Dependency stack is not confined to the exact pinned GPT implementation')
    # These are transport presentations, not the authoritative native Error.
    # WebKit coalesces identical rejections; both complete in-page ledgers above
    # retain every original rejection and its own data-property stack.
    name, message = {'chromium': ('InputError', 'EW'), 'firefox': ('uncaught exception', 'Object'),
                     'webkit': ('Unhandled Promise Rejection', expected)}[engine]
    check(all(value == message for value in page_errors) and
          all(detail.get('name') == name and detail.get('message') == message for detail in page_details),
          'Unknown browser protocol error presentation')


def original_inventory(artifact):
    with zipfile.ZipFile(Path(artifact['folder']) / 'original.zip') as archive:
        config = json.loads(archive.read('config.json'))
        source = archive.read('ads.js').decode()
    snapshot = json.loads((Path(artifact['folder']) / 'snapshot.json').read_text())
    requested = json.loads(snapshot['config']['config_json'])
    roles = {code: snapshot['site']['gam_path'].rstrip('/') + '/' + row['gamCode']
             for code,row in requested['runtimeControls']['publisherCompatibility']['units'].items()
             if code in ('Primary','Peer')}
    allowed = set(roles.values())
    if config.get('adPosition'):
        matches = re.findall(r'\bvar\s+TAKEOVER_CODELESS_AD_UNIT_PATH\s*=\s*("(?:[^"\\]|\\.)*")\s*;', source)
        check(len(matches) == 1, 'Configured special codeless path is ambiguous in the original')
        allowed.add(json.loads(matches[0]))
    return allowed, roles


def validate_handoffs(row, allowed, roles):
    from synthetic_responses import bind_gam_wire
    final = row['final']
    check(final['gamCalls'] and all(call['returned'] and not call['error'] for call in final['gamCalls']),
          'Original GAM call failed')
    slots = [slot for call in final['gamCalls'] for slot in call['slots']]
    check(all(slot['path'] in allowed for slot in slots), 'Unconfigured GAM special path in resilience flow')
    counts = Counter(slot['nativeId'] for slot in slots)
    check(all(count == 1 for count in counts.values()), 'Repeated native initial handoff in resilience flow')
    captured = {slot['nativeId']: {'path': slot['path']} for slot in slots}
    bound = [pair for wire in row['wire'] for pair in bind_gam_wire(wire, captured)]
    check(Counter(native for native, _ in bound) == counts, 'Native handoff/GAM wire count differs')
    for logical in ['Primary', 'Peer']:
        active = [slot for slot in final['positions'] if slot['path'] == roles[logical]]
        requested = [slot for slot in slots if slot['path'] == roles[logical]]
        check(len(active) == len(requested) == 1 and active[0]['nativeId'] == requested[0]['nativeId'] and
              sum(native == active[0]['nativeId'] for native, _ in bound) == 1,
              'Wrapper flow did not hand off exactly one current initial per healthy position')


def validate_row(row, artifact):
    check(row.get('status') == DISPOSITION and row.get('wrapperFlowPassed') is True and
          row.get('nativeAcceptance') is False and row.get('nativeGPTDependency') == 'unavailable',
          'Missing-IO row cannot claim native acceptance')
    check(row['checks'] and all(value['passed'] for value in row['checks']), 'Wrapper resilience assertion failed')
    check(row['zipSha256'] == artifact['zipSha256'] and row['mode'] == artifact['mode'] and
          row['projection'] == artifact['projection'], 'Resilience original ZIP/mode differs')
    final = row['final']
    validate_errors(row['engine'], row['missingIoObservation'], row['pageErrors'], row['pageErrorDetails'], final['errors'])
    entries = [entry for wire in row['wire'] for entry in wire['entries']]
    primary = [entry for entry in entries if entry['wirePath'].endswith('/CustomPrimary')]
    peer = [entry for entry in entries if entry['wirePath'].endswith('/CustomPeer')]
    check(len(primary) == len(peer) == 1, 'Healthy primary/peer wire count differs')
    validate_handoffs(row, *original_inventory(artifact))
    if row['case'] == 'no-observer':
        waiting = row['checkpoints']['no-observer-cmp-wait']
        check(waiting['wireCount'] == 0 and waiting['peerWireCount'] == 0 and
              not waiting['state']['auctions'] and not waiting['state']['calls'], 'No-IO initial bypassed CMP waiting')
    elif row['case'] == 'fullfetch-inflight':
        old = row['checkpoints']['old-generation-inflight']
        retired = row['checkpoints']['retired-completion']
        current = row['checkpoints']['current-generation-completion']
        check(old['peerWireCount'] == retired['peerWireCount'] == 0 and current['peerWireCount'] == 1 and
              old['geometry']['nativeId'] != current['geometry']['nativeId'] == peer[0]['wireId'],
              'Retired full-fetch flow consumed the current generation')
    else:
        raise AssertionError('Unknown missing-IO wrapper resilience case')
    if artifact['mode'] != 'on':
        check(not final['auctions'] and not final['calls'] and not row['bidderRequests'] and final['prebidVersion'] is None,
              'OFF resilience initialized native demand')
    else:
        sdk = final['runtime']['readiness']['sdk']
        check(sdk['requests'] == 1 and sdk['sha256'] == artifact['files']['prebid.js']['sha256'] and
              final['prebidVersion'].removeprefix('v') == sdk['version'], 'ON resilience SDK ownership differs')
        count = 3 if row['case'] == 'fullfetch-inflight' else 2
        check(len(final['auctions']) == len(final['calls']) == count and len(row['bidderRequests']) == count * 2,
              'Wrapper resilience repeated or lost a native request')


def validate_result(result, artifacts, admission, case_inventory):
    check(result.get('kind') == KIND and result.get('status') == DISPOSITION and result.get('completed') is True and
          result.get('nativeAcceptance') is False, 'Foreign or incomplete wrapper-resilience receipt')
    check(result.get('sourceHead') == admission['artifactSourceHead'] and
          result.get('runtimeSha256') == admission['runtimeSha256'], 'Resilience result source header differs')
    check(result.get('engine') in MESSAGES and all(row['engine'] == result['engine'] for row in result['rows']),
          'Resilience engine binding differs')
    expected = {(a['key'], p, c) for a in artifacts for p in ('ads.js', 'ads.min.js') for c in case_inventory(a)}
    actual = [(row['key'], row['program'], row['case']) for row in result['rows']]
    check(len(actual) == len(expected) and set(actual) == expected, 'Missing or foreign resilience case')
    check(result['admission'] == result['admissionAfter'] == admission, 'Resilience source/harness differs')
    by_key = {artifact['key']: artifact for artifact in artifacts}
    for row in result['rows']:
        validate_row(row, by_key[row['key']])
