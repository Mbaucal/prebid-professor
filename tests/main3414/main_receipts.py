"""Independent fixed-cohort and native wire/ownership reader; private data only."""
from collections import Counter
import math
from main_admission import case_matrix, LATE_BRANDING_CASES, PROGRAMS, require, sha
from tcf import ACCEPT_SHA, REJECT_SHA
from synthetic_responses import gam_wire_id, gam_wire_path


def validate_owned_bids(row):
    state = row['final']
    auctions = {a['auctionId']: a for a in state['auctions']}
    bids = state['seenNativeBids']
    valid = 0
    for wire in row['wire']:
        for entry in wire['entries']:
            values = entry['targeting'].get('hb_adid', [])
            if not values:
                continue
            require(len(values) == 1, 'ONE_NATIVE_PRIMARY_ADID')
            matches = [b for b in bids if b.get('adId') == values[0]]
            require(len(matches) == 1, 'NATIVE_ADID_IDENTITY')
            bid = matches[0]
            auction = auctions.get(bid.get('auctionId'))
            require(auction and bid.get('nativeId') in auction['nativeIds']
                    and gam_wire_id(bid['nativeId']) == entry['wireId'], 'NATIVE_AUCTION_OWNER')
            require(type(bid.get('cpm')) in (int, float) and math.isfinite(bid['cpm']) and bid['cpm'] > 0
                    and isinstance(bid.get('currency'), str) and bid['currency']
                    and type(bid.get('width')) is int and bid['width'] > 0 and type(bid.get('height')) is int and bid['height'] > 0,
                    'VALID_NATIVE_BID')
            require(type(bid.get('responseTimestamp')) in (int, float) and type(bid.get('ttl')) in (int, float)
                    and type(wire.get('at')) in (int, float)
                    and all(math.isfinite(v) for v in (bid['responseTimestamp'], bid['ttl'], wire['at']))
                    and bid['ttl'] > 0 and bid['responseTimestamp'] <= wire['at'] <= bid['responseTimestamp'] + bid['ttl'] * 1000,
                    'NATIVE_BID_VALID_AT_GAM')
            valid += 1
    require(valid > 0, 'OWNED_PREBID_CANNOT_PASS_AS_ADX_ONLY_FALLBACK')
    return valid


def validate_ssp_consent(row):
    outside = row['case'] == 'outside-scope'
    require(row['bidderRequests'], 'NATIVE_SSP_TRANSPORT_REQUIRED')
    for event in row['bidderRequests']:
        require(event['bidder'] in ('openx', 'pubmatic'), 'DECLARED_SYNTHETIC_SSP')
        body = event['request']
        regs, user = body.get('regs', {}), body.get('user', {})
        # Explicit ORTB consent locations only. Reject conflicting duplicated
        # locations instead of searching arbitrary nested bidder parameters.
        flags = [node['gdpr'] for node in (regs, regs.get('ext', {})) if 'gdpr' in node]
        tokens = [node['consent'] for node in (user, user.get('ext', {})) if 'consent' in node]
        require(flags and all(type(value) is int and value == (0 if outside else 1) for value in flags), 'ACTUAL_SSP_GDPR_SCOPE')
        if outside:
            require(all(value in ('', None) for value in tokens), 'ACTUAL_SSP_OUTSIDE_TC')
        else:
            require(tokens and all(isinstance(value, str) and sha(value.encode()) == ACCEPT_SHA for value in tokens), 'ACTUAL_SSP_TCF_CORRELATION')
    return len(row['bidderRequests'])


def validate(value, artifacts, manifest_sha, engine, source, commit):
    require(value.get('kind') == 'tessera-hosted343-private-native' and value.get('completed') is True
            and value.get('status') == 'PASS' and value.get('engine') == engine
            and value.get('manifestSha256') == manifest_sha, 'RESULT_SCOPE')
    require(value.get('commit') == commit and value.get('runtimeSha256') == artifacts['off']['manifest']['runtime']['runtimeSha256'], 'RESULT_LABEL_BINDING')
    require(value.get('sourceComponents') == value.get('sourceComponentsAfter') == source, 'RESULT_SOURCE')
    expected_roles = set(artifacts) & {'on', 'off'}
    require(expected_roles in ({'off'}, {'on', 'off'}), 'RESULT_MODE_INVENTORY')
    cohort = 'adx-only' if expected_roles == {'off'} else 'dual-mode'
    require(value.get('requestedCohort') == cohort and value.get('modeCoverage') == {'adx': True, 'prebid': cohort == 'dual-mode'}
            and value.get('fullAcceptance') is False, 'RESULT_COHORT')
    expected = case_matrix(value,value['executionProfile'])
    rows = value.get('rows', [])
    require(len(rows) == len(expected) and {(r['role'], r['program'], r['case']) for r in rows} == expected, 'RESULT_MATRIX')
    unavailable = 0
    for row in rows:
        artifact = artifacts[row['role']]
        require(row['zipSha256'] == artifact['claim']['zipSha256'] and row['engine'] == engine, 'ROW_ORIGINAL_BINDING')
        if row['status'] == 'UNAVAILABLE_CONFIG':
            sticky_absent = row['case'] == 'sticky-close' and row.get('reason') == 'SAVED_STICKY_BINDING_ABSENT' and not any(
                b['code'] == 'Sticky' for b in artifact['config']['publisherBindings'].values())
            from browser import branding_targets
            branding_absent = row['case'] == 'novosti-branding-1899' and row.get('reason') == 'SAVED_CAPTURED_BRANDING160_PAIR_ABSENT' and len(branding_targets(artifact['config'])) != 2
            require(sticky_absent or branding_absent, 'UNAVAILABLE_CONFIG_SCOPE')
            unavailable += 1
            continue
        require(row['status'] == 'PASS' and row['checks'] and all(c['passed'] is True for c in row['checks']), 'ROW_CHECKS')
        require(row.get('nativeBrowserRetirement', {}).get('closed') is True, 'NATIVE_BROWSER_RETIREMENT')
        pending = row['checkpoints']['pending-consent']['state']
        require(not pending['gamCalls'] and not pending['calls'] and not pending['auctions'], 'PENDING_AUTHORITY')
        require(not row['checkpoints']['pending-consent']['bidderRequestCount']
                and not any(r['kind'] == 'sdk' for r in row['resources'][:row['checkpoints']['pending-consent']['resourceCount']]), 'PENDING_NATIVE_DEMAND')
        if row['case'].startswith('gpt-ready-') or row['case'] == 'foreign-sdk-late-cmp':
            require(row.get('preloadedGptReady') is True and pending['gptReady'] is True, 'ACTUAL_NATIVE_GPT_PRELOAD')
        final = row['final']
        require(not row['errors'] and not final['errors'], 'NATIVE_ERRORS')
        wrappers = [r for r in row['resources'] if r['kind'] == 'wrapper']
        require(len(wrappers) == 1 and wrappers[0]['sha256'] == sha(artifact['members'][row['program']]), 'ROW_PROGRAM')
        if row['case'] == 'gpt-ready-stub-blocked':
            require(row.get('expectedBlocked') is True and row.get('nativeAcceptance') is False
                    and not final['gamCalls'] and not final['calls'] and not final['auctions'] and not row['wire'], 'BLOCKED_STUB_CONTROL')
            lifecycle = row['checkpoints']['blocked-final'].get('cmpLifecycle', {})
            require(lifecycle.get('initialStubWitness') is True and lifecycle.get('startupHandoff') == 'verifying'
                    and lifecycle.get('ownedConsentConsumed') is False and lifecycle.get('reloadRequired') is False, 'BLOCKED_STUB_RUNTIME_WITNESS')
            continue
        require(row.get('nativeAcceptance') is True and final['gamCalls'] and row['wire'], 'NATIVE_POSITIVE')
        require(all(c['returned'] and not c['error'] for c in final['gamCalls']), 'NATIVE_HANDOFF')
        handed = Counter((gam_wire_id(s['nativeId']), s['path']) for c in final['gamCalls'] for s in c['slots'])
        wired = Counter()
        paths = {b['gamPath'] for b in artifact['config']['publisherBindings'].values()}
        for wire in row['wire']:
            for entry in wire['entries']:
                candidates = [p for p in paths if gam_wire_path(p, wire['pathEncoding']) == entry['wirePath']]
                require(len(candidates) == 1, 'WIRE_ORIGINAL_PATH')
                wired[(entry['wireId'], candidates[0])] += 1
        require(handed == wired, 'NATIVE_LEDGER')
        dom = row['domRequests']
        observed = Counter((gam_wire_id(r['nativeId']), r['path']) for r in dom)
        require(observed == handed and all(type(r['slotObject']) is int and r['slotObject'] > 0
                and type(r['nativeToken']) is int and r['nativeToken'] > 0 for r in dom), 'PUBLIC_NATIVE_REQUEST_IDENTITY')
        bindings = list(artifact['config']['publisherBindings'].values())
        sticky = next((b['gamPath'] for b in bindings if b['code'] == 'Sticky'), None)
        seen_sticky = set()
        for r in dom:
            initial_sticky = r['path'] == sticky and r['nativeId'] not in seen_sticky
            if r['path'] == sticky:
                seen_sticky.add(r['nativeId'])
            require(initial_sticky or r['visible'] is True and r['width'] > 0, 'NATIVE_HIDDEN_OR_ZERO_SEND')
        units = {u['id']: u for u in artifact['config']['core']['explicitUnits']}
        peers = [b for b in bindings if units.get(b['code'], units.get(b['domId'], {})).get('type') == 'BTF']
        require(peers, 'ORIGINAL_BTF_ROLE')
        peer_path = peers[0]['gamPath']
        def prefix_count(point):
            length = row['checkpoints'][point]['wireCount']
            return sum(e['wirePath'] == gam_wire_path(peer_path, w['pathEncoding'])
                       for w in row['wire'][:length] for e in w['entries'])
        if row['case'] in ('zero-recovery', 'cmp-recovery'):
            require(prefix_count('zero-refused') == 0 and prefix_count('initial') == 1, 'ZERO_RESTORE_BOUNDARY')
        if row['case'] in ('replacement', 'cmp-recovery'):
            require(prefix_count('replacement-zero') == 1 and prefix_count('final') == 2, 'REPLACEMENT_BOUNDARY')
            owner_rows = [r for r in dom if r['path'] == peer_path]
            require(len(owner_rows) == 2 and owner_rows[0]['ownerToken'] != owner_rows[1]['ownerToken']
                    and owner_rows[0]['slotObject'] != owner_rows[1]['slotObject'], 'PHYSICAL_GENERATION_CHANGE')
            if row['case'] == 'cmp-recovery':
                require(prefix_count('revoked-restored') == 1, 'REVOKED_RECOVERY_BOUNDARY')
        if row['case'] == 'duplicates':
            owner_rows = [r for r in dom if r['path'] == peer_path]
            require(len(owner_rows) == 2 and owner_rows[0]['ownerToken'] != owner_rows[1]['ownerToken'], 'VISIBLE_COPY_OWNERSHIP')
        if row['case'] == 'sticky-close':
            require(sticky is not None, 'STICKY_SAVED_BINDING')
            end = row['checkpoints']['sticky-closed']['wireCount']
            require(not any(e['wirePath'] == gam_wire_path(sticky, w['pathEncoding'])
                            for w in row['wire'][end:] for e in w['entries']), 'CLOSED_STICKY_WIRE')
        if row['case'] in LATE_BRANDING_CASES:
            late=row.get('lateGeometry',{})
            desktop=row['case']==LATE_BRANDING_CASES[0]
            require(late.get('viewport')=={'width':1899 if desktop else 480,'height':1080}
                    and late.get('template')=='long-article' and late.get('observationPolicy')=='event-ledgers-only-before-final','LATE_LAYOUT_POLICY')
            inputs=late.get('inputs',[])
            require(len(inputs)==2 and [i.get('action') for i in inputs]==['resize-scheduled','cmp-granted']
                    and inputs[1]['at']-inputs[0]['at']==300,'LATE_PUBLISHER_CMP_ORDER')
            if not desktop:
                hidden=row['checkpoints']['hidden-late-consent']['state']
                require(not hidden['gamCalls'] and not hidden['calls'] and not hidden['auctions']
                        and row['checkpoints']['hidden-late-consent']['wireCount']==0,'HIDDEN_LATE_CONSENT_BOUNDARY')
            require(late.get('brandingRequired') is desktop and late.get('brandingRequestCount')==(2 if desktop else 0)
                    and late.get('brandingDefinitionCount')==(2 if desktop else 0) and late.get('ordinaryInitialCount')==1,'LATE_BRANDING_AND_ORDINARY')
            require(all(r.get('geometryPhase')=='final-only' for r in dom),'DEFERRED_DOM_GEOMETRY')
            require(all(c.get('context')=={'observationPhase':'deferred-no-runtime-snapshot'} for c in final['calls'])
                    and all(c.get('context')=={'observationPhase':'deferred-no-runtime-snapshot'} for c in final['gamCalls']),'DEFERRED_NATIVE_HOOK_CONTEXTS')
            require(len({(r['slotObject'],r['nativeToken']) for r in dom})==len(dom),'LATE_PHYSICAL_INITIAL_UNIQUE')
            paths={b['gamPath'] for b in bindings if b['domId'] in ('Branding_Left','Branding_Right')}
            require(len(paths)==2 and sorted(paths)==late.get('brandingPaths'),'LATE_ORIGINAL_BRANDING_BINDINGS')
            brand_wires=[e for w in row['wire'] for e in w['entries'] if any(e['wirePath']==gam_wire_path(path,w['pathEncoding']) for path in paths)]
            require(len(brand_wires)==(2 if desktop else 0),'LATE_BRANDING_WIRE_RECEIPT')
            require(len(row.get('brandingGeometry',[]))==2 and (not desktop or all(g['width']>0 and g['height']>0 for g in row['brandingGeometry'])),'LATE_FINAL_BRANDING_GEOMETRY')
            controls=row.get('visibilityControls',[])
            require([c['action'] for c in controls]==([] if desktop else ['hide','show']),'LATE_NATIVE_TAB_TRANSITIONS')
            renders=late.get('renders',[])
            require(len(renders)==(2 if desktop else 0) and all(r['path'] in paths and r['size']==[160,600] and r['isEmpty'] is False for r in renders),'LATE_ORIGINAL_MAPPED_CREATIVE')
            require(not desktop or {r['path'] for r in renders}==paths,'LATE_RENDERED_ORIGINAL_PAIR')
            for control in controls:
                before,after=control['before'],control['after']
                require(not after['ownState'] and not after['ownHidden'] and before['getter']==after['getter']
                        and any(e['trusted'] and e['state']==after['state'] for e in after['events'][len(before['events']):]),'LATE_NATIVE_VISIBILITY_AUTHORITY')
        if row['case'] == 'novosti-branding-1899':
            require(len(row.get('brandingGeometry', [])) == 2 and all(r['width'] > 0 and r['height'] > 0 for r in row['brandingGeometry']), 'BRANDING_POSITIVE_GEOMETRY')
        if row['case'] == 'outside-scope':
            require(all(w['consent']['gdpr'] == ['0'] for w in row['wire']), 'OUTSIDE_SCOPE_WIRE')
        else:
            tc = REJECT_SHA if row['case'] == 'tcf-reject' else ACCEPT_SHA
            require(all(w['consent']['gdpr'] == ['1'] and w['consent']['tcStringSha256'] == [tc] for w in row['wire']), 'ACTUAL_TCF_WIRE_CORRELATION')
        if row['case'] == 'foreign-sdk-late-cmp':
            require(not final['calls'] and not final['auctions'] and not row['bidderRequests']
                    and not any(r['kind'] == 'sdk' for r in row['resources']) and row.get('nativePrebidQualified') is False, 'FOREIGN_SDK_NOT_ADOPTED')
            if row['role'] == 'on':
                sdk = final['runtime'].get('readiness', {}).get('sdk', {})
                require(sdk.get('status') == 'unavailable' and sdk.get('reason') == 'foreign-sdk', 'FOREIGN_DIAGNOSTIC')
        elif row['role'] == 'off':
            require(not final['calls'] and not final['auctions'] and not row['bidderRequests']
                    and final['prebidVersion'] is None and not any(r['kind'] == 'sdk' for r in row['resources']), 'OFF_NO_DEMAND')
        elif row['case'] == 'tcf-reject':
            sdks = [r for r in row['resources'] if r['kind'] == 'sdk']
            require(len(sdks) == 1 and sdks[0]['sha256'] == sha(artifact['members']['prebid.js'])
                    and final['instrumentation']['nativeRequestPointerUnchanged'] is True, 'NATIVE_DENIED_SDK')
            requested = {b for c in final['calls'] for u in c['units'] for b in u['bidders']}
            if not requested:
                requested = {b if isinstance(b, str) else b['bidder'] for b in artifact['config']['core']['bidders']}
            blocked = {b for e in row['nativeTcfEnforcement'] for b in e['biddersBlocked']}
            require(requested and requested <= blocked and not row['bidderRequests'] and not final['responses'] and not final['seenNativeBids']
                    and row.get('nativePrebidQualified') is False, 'REAL_NATIVE_TCF_ENFORCEMENT')
        else:
            sdks = [r for r in row['resources'] if r['kind'] == 'sdk']
            require(len(sdks) == 1 and sdks[0]['sha256'] == sha(artifact['members']['prebid.js'])
                    and final['calls'] and final['auctions'] and row['bidderRequests']
                    and final['instrumentation']['nativeRequestPointerUnchanged'] is True, 'NATIVE_OWNED_SDK')
            require(validate_owned_bids(row) == row.get('nativeCurrentTargetedBidCount'), 'NATIVE_TARGETED_BID_RECEIPT')
            require(validate_ssp_consent(row) == row.get('nativeConsentCorrelatedSspCount'), 'NATIVE_SSP_CONSENT_RECEIPT')
        if row['case'] == 'native-tab':
            controls = row.get('visibilityControls', [])
            require([c['action'] for c in controls] == ['hide', 'show']
                    and controls[0]['after']['state'] == 'hidden' and controls[1]['after']['state'] == 'visible', 'NATIVE_TAB_TRANSITIONS')
            for control in controls:
                before, after = control['before'], control['after']
                require(not after['ownState'] and not after['ownHidden'] and before['getter'] == after['getter']
                        and any(e['trusted'] and e['state'] == after['state'] for e in after['events'][len(before['events']):]), 'NATIVE_VISIBILITY_NOT_FORGED')
            initial, hidden = row['checkpoints']['initial']['state'], row['checkpoints']['hidden']['state']
            require(hidden['gamCalls'] == initial['gamCalls'] and hidden['calls'] == initial['calls']
                    and hidden['auctions'] == initial['auctions'], 'HIDDEN_NATIVE_DEMAND')
    return {'casesTotal': len(rows) - unavailable, 'casesPassed': len(rows) - unavailable, 'casesUnavailable': unavailable}
