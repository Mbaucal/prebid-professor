"""Fail-closed native evidence gates; input attestation alone is never acceptance."""
from collections import Counter,defaultdict,deque
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
import json
import re

from artifact_attestation import (AttestationError, BASE_CASES, COMMIT, attest_fixtures,
                                  check, exact, git, public_artifact, read_file, record,
                                  parsed, resolve_path, same, schema_one, sha256, valid_hash)
from synthetic_responses import gam_wire_id, gam_wire_path

ENGINES = frozenset(['chromium', 'firefox', 'webkit'])
PROGRAMS = frozenset(['ads.js', 'ads.min.js'])
MINIMUM_CASES = BASE_CASES | {'inactive-only-no-requests'}
NAMESPACE = re.compile(r'^(net|user):\[\d+\]$')
MAX_EVIDENCE_BYTES=128*1024*1024

# These are release obligations, not optional fixture-authored coverage labels.
# Each named native scenario must acquire its own evidence validator when its
# real driver is added; unknown scenarios cannot pass the minimum gate.
RELEASE_NATIVE_COHORTS = {
    'refresh': frozenset(['refresh-before-auction-hidden', 'refresh-after-auction-hidden',
        'refresh-after-targeting-hidden', 'refresh-tab-switch', 'refresh-consent-change']),
    'identity': frozenset(['identity-cross-namespace', 'identity-retirement', 'identity-late-old-epoch']),
    'sticky': frozenset(['sticky-only-refresh', 'sticky-hidden-early', 'sticky-cmp-delayed',
        'sticky-empty-retry-close', 'sticky-close-during-auction']),
    'cache': frozenset(['cache-expiry', 'cache-context', 'cache-targeted-consumed', 'cache-cancelled-accounting']),
    'bidding-policy': frozenset(['bidder-overrides-rules', 'price-floors-currency',
        'user-id-schain', 'deals', 'native-feedback-v1']),
    'consent-recovery': frozenset(['cmp-missing-late', 'cmp-unknown-error', 'cmp-api-replacement']),
    'formats': frozenset(['takeover-off-fallback', 'takeover-on', 'outstream-hybrid-off',
        'inactive-only-no-requests', 'outstream-video-on']),
    'sdk-startup': frozenset(['startup-cross-origin', 'startup-sri-failure',
        'startup-foreign-sdk', 'startup-replaced-sdk']),
    'ab': frozenset(['ab-plain', 'ab-counted', 'ab-fallback', 'ab-reserved-identity-hold', 'ab-foreign-lease']),
}


def source_identity(attestation):
    source = attestation['source']
    return {'runtimeId':source['pin']['runtimeId'], 'version':source['pin']['runtimeVersion'],
            'runtimeSha256':source['runtimeSha256'], 'sourceHead':source['sourceHead']}


def case_binding(artifact, program):
    return {'artifactKey':artifact['key'], 'runtimeSha256':artifact['runtimeSha256'],
            'sourceKind':artifact['sourceKind'], 'mode':artifact['mode'],
            'effectiveConfigSha256':artifact['effectiveConfigSha256'],
            'originalSnapshotSha256':artifact['originalSnapshotSha256'],
            'sdkSha256':artifact['sdkSha256'], 'program':program,
            'programSha256':artifact['programHashes'][program]}


def harness_files(root):
    root = Path(root)
    paths = list((root/'scripts').glob('verify-runtime341-*.py'))
    paths += [root/'scripts/check-runtime341-native-qualification.py',root/'scripts/seal-runtime341-native.py']
    paths += list((root/'tests/runtime341').glob('*.py'))
    paths += list((root/'tests/runtime341').glob('*.js'))
    paths += list((root/'tests/runtime341').glob('*.mjs'))
    return {path.relative_to(root).as_posix():sha256(read_file(path)) for path in sorted(paths)}


def seal_harness(root, destination):
    """Freeze committed QA bytes before starting any acceptance process."""
    root=Path(root).resolve()
    head=git(root,'rev-parse','HEAD').decode().strip()
    check(COMMIT.fullmatch(head), 'A committed native harness is required')
    files=harness_files(root)
    for name,digest in files.items():
        check(sha256(git(root,'show',head+':'+name))==digest,
              'Commit the calibrated native harness before sealing: '+name)
    seal={'schemaVersion':1,'kind':'runtime341-native-harness-seal','sourceRoot':str(root),
          'sourceHead':head,'sealedAt':datetime.now(timezone.utc).isoformat(),'files':files}
    destination=Path(destination)
    destination.parent.mkdir(parents=True,exist_ok=True)
    with destination.open('x') as output:output.write(json.dumps(seal,indent=2)+'\n')
    _seal({'path':str(destination.resolve()),'sha256':sha256(read_file(destination))},destination.parent)
    return seal


def _seal(reference, base):
    exact(reference, ['path', 'sha256'], 'Native harness seal reference')
    path = resolve_path(reference['path'], base)
    raw = read_file(path, expected=reference['sha256'])
    seal = record(parsed(raw, 'Native harness seal'), 'Native harness seal')
    check(schema_one(seal.get('schemaVersion')) and seal.get('kind') == 'runtime341-native-harness-seal',
          'A frozen native harness seal is required')
    root = resolve_path(seal.get('sourceRoot'), path.parent)
    head = seal.get('sourceHead')
    check(isinstance(head, str) and COMMIT.fullmatch(head), 'Harness needs a committed source witness')
    files = record(seal.get('files'), 'Sealed native harness files')
    check(files == harness_files(root), 'Current harness differs from the pre-execution seal')
    check({'tests/runtime341/artifact_attestation.py', 'tests/runtime341/native_qualification.py',
           'tests/runtime341/native_observer.js', 'tests/runtime341/native_browser.py'} <= set(files),
          'The harness seal omits a required observer or evidence gate')
    for name, digest in files.items():
        check(not PurePosixPath(name).is_absolute() and '..' not in PurePosixPath(name).parts and valid_hash(digest),
              'Unsafe sealed harness path/checksum')
        check(sha256(git(root, 'show', head + ':' + name)) == digest,
              'Harness source witness differs for ' + name)
    try:
        datetime.fromisoformat(seal['sealedAt'])
    except (KeyError, TypeError, ValueError) as error:
        raise AttestationError('Harness seal time is invalid') from error
    return seal, {'path':str(path), 'sha256':sha256(raw)}


def _isolation(value):
    value = record(value, 'Completed process isolation')
    parent = record(value.get('parent'), 'Parent namespace proof')
    before, after = record(value.get('before'), 'Before isolation proof'), record(value.get('after'), 'After isolation proof')
    for kind in ['networkNamespace', 'userNamespace']:
        prefix='net:' if kind=='networkNamespace' else 'user:'
        check(isinstance(parent.get(kind), str) and NAMESPACE.fullmatch(parent[kind]) and parent[kind].startswith(prefix), 'Parent namespace identity missing')
        check(isinstance(before.get(kind), str) and NAMESPACE.fullmatch(before[kind]) and before[kind].startswith(prefix) and
              before[kind] == after.get(kind) and before[kind] != parent[kind],
              'Native process did not retain a distinct fresh namespace')
    for sample in [before, after]:
        check(sample.get('interfaces') == ['lo'], 'Native process has an external network interface')
        rows = [line.split() for line in str(sample.get('routes', '')).splitlines() if line.strip()]
        check(not rows or len(rows) == 1 and rows[0][0] == 'Iface', 'Native process has an external route')
        check(sample.get('loopbackUp') is False and type(sample.get('loopbackFlags')) is int and
              sample['loopbackFlags'] & 8 and not sample['loopbackFlags'] & 1,
              'The route-fulfilled native cohort must keep loopback DOWN')


def _logical_slot(slot, artifact, context):
    slot = record(slot, 'Actual native slot')
    native_id, path = slot.get('nativeId'), slot.get('path')
    check(isinstance(native_id, str) and native_id and isinstance(path, str), 'Native getter identity is incomplete')
    bindings = artifact['logicalBindings']
    by_dom = {row['domId']:row for row in bindings.values()}
    ancestors = slot.get('ancestorIds')
    check(isinstance(ancestors, list) and all(isinstance(value, str) for value in ancestors), 'Native handoff lacks real DOM ancestry')
    authored = next((by_dom[value] for value in ancestors if value in by_dom), None)
    if authored is not None:
        check(path == authored['gamPath'], 'Native handoff GAM path differs from original binding')
        return authored['code']
    publisher = context.get('publisher') if isinstance(context, dict) else None
    static = [row for row in (publisher or {}).get('slots', []) if row.get('static') is True and
              row.get('nativeId') == native_id and row.get('current') is True]
    takeover = artifact['roles'].get('takeoverLogicalId')
    if len(static) == 1 and static[0].get('logicalId') == takeover and takeover in bindings:
        check(static[0].get('domId') in ancestors and path == bindings[takeover]['gamPath'],
              'Static TakeOver host/path does not bind its saved policy')
        return takeover
    definitions=context.get('nativeDefinitions',[])if isinstance(context,dict)else[]
    oop=[row for row in definitions if row.get('kind')=='out-of-page' and row.get('object')==slot.get('object') and
         row.get('nativeId')==native_id and row.get('path')==path]
    if takeover in bindings and len(oop)==1 and type(slot.get('object'))is int and slot['object']>0 and artifact.get('fallbackGamPath')==path:
        check(slot.get('targeting',{}).get('takeover_fallback')==['1'] and not ancestors,
              'Owned Interstitial fallback lacks its actual native guard targeting/shape')
        return takeover
    raise AttestationError('A native handoff is not bound to an authored or captured owned position')


def _ad_selectors(targeting):
    result={}
    for key,values in targeting.items():
        if key!='hb_adid'and not key.startswith('hb_adid_'):continue
        check(isinstance(values,list)and len(values)<=1 and all(isinstance(value,str)and value for value in values),
              'Native bid selection keys require actual nonempty string adIds')
        if values:result[key]=tuple(values)
    return result


def _selected_native_authority(state,call,slot,bid,logical):
    identity=[bid.get(key)for key in ['requestId','auctionId','bidder']]
    check(all(isinstance(value,str)and value for value in identity),'Selected native bid request/account identity is missing')
    requested=[event for event in state.get('bidRequests',[])if event.get('auctionId')==bid['auctionId']and
               event.get('bidder')==bid['bidder']and any(value.get('bidId')==bid['requestId']and
               value.get('nativeId')==slot['nativeId']for value in event.get('bids',[]))]
    check(len(requested)==1,'Selected native bid differs from its actual bidRequested N/account/auction')
    context=call.get('context',{});consent=(context.get('readiness')or{}).get('consent')or{}
    check(consent.get('ready')is True and type(consent.get('epoch'))is int and
          ((context.get('readiness')or{}).get('sdk')or{}).get('status')=='ready',
          'Selected native handoff lacks current CMP/SDK authority before GAM')
    owners=[value for value in (context.get('publisher')or{}).get('slots',[])if value.get('nativeId')==slot['nativeId']and
            value.get('logicalId')==logical and value.get('current')is True]
    records=[value for value in (context.get('operations')or{}).get('requests',[])if value.get('requestId')==bid['requestId']]
    check(len(owners)==len(records)==1 and type(owners[0].get('generation'))is int and owners[0]['generation']>0,
          'Selected native handoff has no unique current generation/request context')
    request=records[0]
    check(request.get('auctionId')==bid['auctionId']and request.get('nativeId')==slot['nativeId']and
          request.get('logicalId')==logical and request.get('generation')==owners[0]['generation']and
          request.get('consentEpoch')==consent['epoch']and request.get('ambiguous')is False,
          'Selected native bid carries a stale/ambiguous epoch or retired generation at GAM handoff')


def _native_ledger(state, wire, artifact):
    calls = state.get('gamCalls')
    events = state.get('gptEvents')
    check(isinstance(calls, list) and isinstance(events, list) and isinstance(wire, list), 'Native handoff/event/wire ledger is missing')
    handed = []
    logical = []
    primary_takeover=0
    for call in calls:
        check(call.get('returned') is True and call.get('error') is None, 'Native GAM call did not complete successfully')
        if artifact['mode']['effectivePrebid']:
            consent=((call.get('context',{}).get('readiness')or{}).get('consent')or{})
            check(consent.get('ready')is True and type(consent.get('epoch'))is int,
                  'Actual native GAM handoff occurred before a current CMP decision')
        for slot in call.get('slots', []):
            logical.append(_logical_slot(slot, artifact, call.get('context', {})))
            takeover=artifact['roles'].get('takeoverLogicalId')
            publisher=(call.get('context',{}).get('publisher')or{})
            if takeover and any(row.get('static') is True and row.get('current') is True and
                row.get('logicalId')==takeover and row.get('nativeId')==slot['nativeId']
                for row in publisher.get('slots',[])):
                primary_takeover+=1
            handed.append(slot['nativeId'])
    requested = [row['slot']['nativeId'] for row in events if row.get('type') == 'slotRequested']
    check(Counter(handed) == Counter(requested),
          'Native GAM handoff, slotRequested and serialized slot ledger differ')
    native_slots=[slot for call in calls for slot in call.get('slots',[])]
    native_identity=lambda slot:(slot.get('nativeId'),slot.get('path'),slot.get('object'),tuple(slot.get('ancestorIds',[])))
    check(Counter(native_identity(slot)for slot in native_slots)==Counter(native_identity(row['slot'])for row in events if row.get('type')=='slotRequested'),
          'Native GAM handoff and actual slotRequested object/path/ancestry ledger differ')
    bids=state.get('seenNativeBids',state.get('nativeBids',[]))
    selector_queues=defaultdict(deque)
    for call in calls:
        for slot in call.get('slots',[]):
            selected=_ad_selectors(slot.get('targeting',{}))
            selector_queues[(slot['nativeId'],slot['path'])].append(selected)
            for values in selected.values():
                for ad_id in values:
                    matches=[bid for bid in bids if bid.get('adId')==ad_id]
                    check(matches and all(bid.get('nativeId')==slot['nativeId']for bid in matches),
                          'Actual native bid selector belongs to another or unknown native position')
                    if artifact['mode']['effectivePrebid']:
                        for bid in matches:_selected_native_authority(state,call,slot,bid,_logical_slot(slot,artifact,call.get('context',{})))
    serialized=[]
    for row in wire:
        check(row.get('idEncoding')=='gpt-dom-id-utf16-prefix-30' and
              row.get('pathEncoding') in ['literal','gpt-sra-comma-to-colon'] and
              isinstance(row.get('entries'),list), 'Native GAM wire codec/path evidence is missing')
        for entry in row['entries']:
            candidates=[slot for slot in native_slots if gam_wire_id(slot['nativeId'])==entry.get('wireId') and
                        gam_wire_path(slot['path'],row['pathEncoding'])==entry.get('wirePath')]
            identities={(slot['nativeId'],slot['path'])for slot in candidates}
            check(len(identities)==1,'Native GAM wire token/path is ambiguous or not a captured native getter')
            identity=next(iter(identities))
            check(selector_queues[identity] and selector_queues[identity].popleft()==_ad_selectors(entry.get('targeting',{})),
                  'Native per-position bid selectors differ between actual handoff and serialized request order')
            serialized.append(identity[0])
    check(Counter(handed)==Counter(serialized),'Native GAM handoff, slotRequested and serialized slot ledger differ')
    check(set(logical).isdisjoint(artifact['mode']['inactiveFormats']), 'An inactive format was handed to native GAM')
    return {'handedSlots':len(handed), 'slotRequested':len(requested), 'serializedSlots':len(serialized),
            'logicalPositions':sorted(set(logical)),'primaryTakeoverSlots':primary_takeover}


def _case(row, artifact, engine, *, allowed_cases=MINIMUM_CASES):
    check(schema_one(row.get('schemaVersion')) and row.get('kind') == 'runtime341-native-case' and
          row.get('engine') == engine and row.get('passed') is True, 'A completed successful native case is required')
    program, name = row.get('program'), row.get('case')
    check(program in PROGRAMS and name in allowed_cases, 'Native scenario has no independent evidence validator yet')
    check(same(row.get('binding'), case_binding(artifact, program)), 'Native case does not bind the exact original artifact')
    check(isinstance(row.get('runId'), str) and row['runId'], 'Native case run identity is missing')
    state = record(row.get('state'), 'Actual final native state')
    check(not row.get('errors') and not state.get('errors'), 'Native case has uncaught errors')
    checks = row.get('checks')
    check(isinstance(checks, list) and checks and all(item.get('passed') is True for item in checks),
          'Native scenario assertions did not all complete')
    resources = row.get('resources')
    check(isinstance(resources, list), 'Actual resource ledger is missing')
    programs = [value for value in resources if value.get('kind') == 'wrapper']
    check(len(programs) == 1 and programs[0].get('sha256') == artifact['programHashes'][program],
          'Actual wrapper resource differs from the original program')
    sdks = [value for value in resources if value.get('kind') == 'sdk']
    enabled = artifact['mode']['effectivePrebid']
    if enabled:
        check(len(sdks) == 1 and sdks[0].get('sha256') == artifact['sdkSha256'],
              'Actual native SDK resource differs or loaded more than once')
        version = artifact['nativeBootstrap']['version']
        check(state.get('prebidVersion') in [version, 'v' + version], 'Actual native SDK did not initialize')
        check(state.get('instrumentation',{}).get('requestHook')=='actual-native-before' and
              state['instrumentation'].get('nativeRequestPointerUnchanged') is True,
              'Native observer replaced or failed to observe the real SDK request method')
    else:
        check(not sdks and not state.get('calls') and not state.get('auctions') and not state.get('responses'),
              'OFF program loaded or invoked Prebid demand')
    if name == 'inactive-only-no-requests':
        check(artifact['inactiveOnly'] and not state.get('gamCalls') and not state.get('nativeSlots') and
              not state.get('gptEvents') and not row.get('wire') and not state.get('positions'),
              'Inactive-only OFF defined or requested an ad')
        ledger = {'handedSlots':0, 'slotRequested':0, 'serializedSlots':0, 'logicalPositions':[]}
    else:
        check(not artifact['inactiveOnly'], 'An inactive-only artifact cannot pass a filled positive case')
        ledger = _native_ledger(state, row.get('wire'), artifact)
        check(ledger['handedSlots'] > 0, 'Active initial scenario did not send any actual native request')
        takeover = artifact['roles'].get('takeoverLogicalId')
        if takeover:
            check(takeover in ledger['logicalPositions'] and ledger['primaryTakeoverSlots']>0,
                  'TakeOver case did not execute its configured primary format')
        rendered = [value for value in state.get('gptEvents', []) if value.get('type') == 'slotRenderEnded']
        check(rendered, 'Actual pinned GPT did not report a render outcome')
        if enabled:
            check(state.get('calls') and state.get('auctions') and state.get('ends') and row.get('bidderRequests'),
                  'Actual native auction/adapter exchange did not complete')
        if name == 'initial-no-fill':
            check(all(value.get('empty') is True for value in rendered) and not state.get('renders') and
                  not state.get('responses'), 'No-fill case invented a native bid or filled render')
        else:
            check(any(value.get('empty') is False for value in rendered), 'Filled case has no actual filled GPT render')
            if enabled:
                targeted = {entry.get('targeting',{}).get('hb_adid',[None])[0]
                            for wire in row['wire']for entry in wire.get('entries',[])}
                targeted.discard(None)
                rendered_ids = {value.get('adId') for value in state.get('renders', [])}
                native_rendered = {value.get('adId') for value in state.get('seenNativeBids', state.get('nativeBids', []))
                                   if value.get('status') == 'rendered'}
                check(targeted & rendered_ids & native_rendered,
                      'Filled native case did not render the actually targeted native adId/status')
        if name == 'pending-cmp':
            pending = record(row.get('pending'), 'Pending CMP checkpoint')
            before = record(pending.get('state'), 'Pending CMP native state')
            check(not before.get('gamCalls') and not before.get('calls') and not before.get('auctions') and
                  not pending.get('wire') and not [r for r in pending.get('resources', []) if r.get('kind') == 'sdk'],
                  'A pending CMP decision released SDK demand or a GAM handoff')
    return {'artifactKey':artifact['key'], 'engine':engine, 'program':program, 'case':name,
            'runId':row['runId'], 'binding':row['binding'], 'ledger':ledger}


def qualify_runtime341(fixtures_path, report_path, expected_artifact_keys, *, private_reference_zip=None):
    """Qualify exact generated rows under the explicitly limited parity minimum."""
    attestation = attest_fixtures(fixtures_path, private_reference_zip=private_reference_zip)
    by_key = {row['key']:row for row in attestation['artifacts']}
    check(not isinstance(expected_artifact_keys, str) and set(expected_artifact_keys) == set(by_key) and by_key,
          'Caller/fixture artifact scope differs or is empty')
    report_path = Path(report_path).resolve()
    report_raw = read_file(report_path)
    report = record(parsed(report_raw, 'Native aggregate report'), 'Native aggregate report')
    check(schema_one(report.get('schemaVersion')) and report.get('kind') == 'runtime341-native-acceptance' and
          report.get('status') == 'PASS' and report.get('runtime341Qualified') is True,
          'Calibration, pending or failed evidence cannot qualify generated programs')
    identity = source_identity(attestation)
    check(same(report.get('source'), identity) and report.get('fixturesSha256') == attestation['fixturesSha256'],
          'Native aggregate source/fixture identity differs')
    seal, seal_ref = _seal(report.get('harnessSeal'), report_path.parent)
    references = report.get('engines')
    check(isinstance(references, list) and len(references) == 3 and
          {row.get('engine') for row in references} == ENGINES, 'All three native browser engines are mandatory')
    coverage, used_runs = [], set()
    for reference in references:
        exact(reference, ['engine', 'path', 'sha256'], 'Native engine receipt reference')
        engine = reference['engine']
        path = resolve_path(reference['path'], report_path.parent)
        raw = read_file(path, expected=reference['sha256'],maximum=MAX_EVIDENCE_BYTES)
        receipt = record(parsed(raw, 'Native engine receipt'), 'Native engine receipt')
        check(schema_one(receipt.get('schemaVersion')) and receipt.get('kind') == 'runtime341-native-engine-acceptance' and
              receipt.get('status') == 'PASS' and receipt.get('runtime341Qualified') is True and
              receipt.get('engine') == engine and isinstance(receipt.get('browserVersion'), str),
              'Native engine did not complete successfully')
        check(same(receipt.get('source'), identity) and receipt.get('fixturesSha256') == attestation['fixturesSha256'] and
              receipt.get('harnessSealSha256') == seal_ref['sha256'] and same(receipt.get('harnessSha256'), seal['files']),
              'Native engine source, inputs or sealed harness differs')
        _isolation(receipt.get('networkIsolation'))
        check(receipt.get('completed') is True and type(receipt.get('processExitCode')) is int and receipt['processExitCode'] == 0,
              'Native engine process completion is missing')
        snapshot = resolve_path(receipt.get('harnessSnapshotDir'), path.parent)
        for name, digest in seal['files'].items():
            read_file(snapshot / name, expected=digest)
        rows = receipt.get('cases')
        check(isinstance(rows, list) and rows and type(receipt.get('total')) is int and type(receipt.get('passed')) is int and
              receipt['total'] == len(rows) == receipt['passed'],
              'Native engine case ledger is incomplete')
        actual = Counter()
        for row in rows:
            key = row.get('binding', {}).get('artifactKey')
            check(key in by_key, 'Native receipt refers to an unknown artifact')
            proof = _case(row, by_key[key], engine)
            check(proof['runId'] not in used_runs, 'Native case run was reused')
            used_runs.add(proof['runId']);coverage.append(proof)
            actual[(key,proof['program'],proof['case'])] += 1
        expected = Counter((artifact['key'],program,name) for artifact in by_key.values()
                           for program in PROGRAMS for name in artifact['requiredCases'])
        check(actual == expected, 'Native case coverage is missing, duplicated or unexpected')
    return {'kind':'runtime341-native-parity-qualification', 'schemaVersion':1, 'status':'PASS',
            'scope':'parity-minimum', 'fullAcceptance':False, 'source':identity,
            'fixturesSha256':attestation['fixturesSha256'], 'reportSha256':sha256(report_raw),
            'harnessSeal':seal_ref, 'artifacts':[public_artifact(row) for row in by_key.values()],
            'coverage':{'total':len(coverage),'engines':sorted(ENGINES),'rows':coverage},
            'limits':['Generated original rows have executed the validator-owned minimum. Whole-version refresh/Sticky/cache/identity/policy/AB/persistence qualification is separate.']}


def qualify_runtime341_release(release_report_path, expected_runtime_sha256, expected_source_head=None):
    """Whole-version gate stays closed until all independently checked cohorts exist."""
    path = Path(release_report_path).resolve()
    raw = read_file(path)
    report = record(parsed(raw, 'Whole-version qualification'), 'Whole-version qualification')
    check(schema_one(report.get('schemaVersion')) and report.get('kind') == 'runtime341-release-qualification' and
          report.get('status') == 'PASS' and report.get('fullAcceptance') is True,
          'A separate completed whole-version release qualification is required')
    source = record(report.get('source'), 'Whole-version source')
    check(source.get('runtimeId') == 'ad-runtime-3.41.0' and source.get('version') == '3.41.0' and
          source.get('runtimeSha256') == expected_runtime_sha256 and valid_hash(expected_runtime_sha256) and
          (expected_source_head is None or source.get('sourceHead') == expected_source_head),
          'Whole-version source differs from parity-qualified programs')
    # Until the actual registered scenario drivers and their validators land,
    # neither a list of claimed cohort names nor a PASS boolean is evidence.
    raise AttestationError('Whole-version native cohort validators are not complete; parity-only evidence cannot become full acceptance')


def qualify_runtime341_refresh_core(fixtures_path,report_path,expected_artifact_keys,*,private_reference_zip=None):
    """Check the bounded refresh geometry cohort, without promoting the version."""
    from refresh_scenarios import CASES,RefreshGeometryScenario
    attestation=attest_fixtures(fixtures_path,private_reference_zip=private_reference_zip)
    metadata=record(parsed(read_file(fixtures_path),'Native refresh cohort fixtures'),'Native refresh cohort fixtures')
    keys=record(record(metadata.get('cohorts'),'Native cohort mapping').get('refresh'),'Refresh cohort mapping').get('artifactKeys')
    check(isinstance(keys,list)and keys and len(keys)==len(set(keys)) and
          not isinstance(expected_artifact_keys,str) and set(keys)==set(expected_artifact_keys),
          'Native refresh caller/fixture scope differs')
    all_artifacts={row['key']:row for row in attestation['artifacts']}
    check(set(keys)<=set(all_artifacts),'Native refresh cohort refers to unknown originals')
    artifacts={key:all_artifacts[key]for key in keys}
    check({row['mode']['effectivePrebid']for row in artifacts.values()}=={True,False},
          'Native refresh cohort must cover original ON and OFF modes')
    path=Path(report_path).resolve();raw=read_file(path);report=record(parsed(raw,'Native refresh aggregate'),'Native refresh aggregate')
    check(schema_one(report.get('schemaVersion')) and report.get('kind')=='runtime341-native-cohort' and
          report.get('cohort')=='refresh-core' and report.get('status')=='PASS' and report.get('fullAcceptance') is False,
          'A completed bounded refresh cohort report is required')
    identity=source_identity(attestation)
    check(same(report.get('source'),identity) and report.get('fixturesSha256')==attestation['fixturesSha256'],
          'Native refresh source/fixture identity differs')
    seal,seal_ref=_seal(report.get('harnessSeal'),path.parent)
    references=report.get('engines')
    check(isinstance(references,list) and len(references)==3 and {row.get('engine')for row in references}==ENGINES,
          'All three native engines must execute refresh races')
    coverage=[];runs=set()
    for reference in references:
        exact(reference,['engine','path','sha256'],'Refresh native engine reference');engine=reference['engine']
        receipt_path=resolve_path(reference['path'],path.parent)
        receipt=record(parsed(read_file(receipt_path,expected=reference['sha256'],maximum=MAX_EVIDENCE_BYTES),'Refresh native engine'),'Refresh native engine')
        check(schema_one(receipt.get('schemaVersion')) and receipt.get('kind')=='runtime341-native-cohort-engine' and
              receipt.get('cohort')=='refresh-core' and receipt.get('engine')==engine and receipt.get('status')=='PASS' and
              receipt.get('runtime341Qualified') is False and receipt.get('fullAcceptance') is False and
              receipt.get('completed') is True and type(receipt.get('processExitCode'))is int and receipt['processExitCode']==0,
              'Refresh native engine did not complete the bounded cohort')
        check(same(receipt.get('source'),identity) and receipt.get('fixturesSha256')==attestation['fixturesSha256'] and
              receipt.get('harnessSealSha256')==seal_ref['sha256'] and same(receipt.get('harnessSha256'),seal['files']),
              'Refresh native engine source/input/seal differs')
        _isolation(receipt.get('networkIsolation'))
        snapshot=resolve_path(receipt.get('harnessSnapshotDir'),receipt_path.parent)
        for name,digest in seal['files'].items():read_file(snapshot/name,expected=digest)
        rows=receipt.get('cases')
        check(isinstance(rows,list)and rows and type(receipt.get('total'))is int and type(receipt.get('passed'))is int and
              receipt['total']==len(rows)==receipt['passed'],'Refresh native case ledger is incomplete')
        actual=Counter()
        for row in rows:
            key=row.get('binding',{}).get('artifactKey');check(key in artifacts,'Unknown refresh native artifact')
            check(row.get('case') in CASES,'Refresh scenario lacks an independent evidence validator')
            proof=RefreshGeometryScenario(row['case']).validate(row,artifacts[key],engine)
            check(proof['runId']not in runs,'Refresh native run was reused');runs.add(proof['runId'])
            coverage.append(proof);actual[(key,proof['program'],proof['case'])]+=1
        expected=Counter((key,program,name)for key,artifact in artifacts.items()for program in PROGRAMS
                         for name in (CASES if artifact['mode']['effectivePrebid']else {'refresh-before-auction-hidden'}))
        check(actual==expected,'Refresh native coverage is missing, duplicated or unexpected')
    return {'schemaVersion':1,'kind':'runtime341-native-refresh-core-qualification','status':'PASS',
            'scope':'partial-release-cohort','fullAcceptance':False,'source':identity,
            'fixturesSha256':attestation['fixturesSha256'],'reportSha256':sha256(raw),'harnessSeal':seal_ref,
            'artifacts':[public_artifact(row)for row in artifacts.values()],
            'coverage':{'total':len(coverage),'engines':sorted(ENGINES),'rows':coverage},
            'limits':['Bounded automatic refresh geometry races and eligible-peer/accounting controls only; all other mandatory release cohorts remain separate.']}
