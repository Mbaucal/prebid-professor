"""Independent readers for recorded native checkpoints; no browser operations."""
from collections import Counter
import math
import re
import json
from pathlib import Path


def require(value, message):
    if not value:
        raise AssertionError(message)


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def positive_id(value):
    return type(value) is int and value > 0


def entries(row, count=None, role=None):
    wires = row['wire'] if count is None else row['wire'][:count]
    return [entry for wire in wires for entry in wire['entries']
            if role is None or entry['wirePath'].endswith('/Custom' + role)]


def slots(state, role=None):
    return [slot for call in state['gamCalls'] for slot in call['slots']
            if role is None or slot['path'].endswith('/Custom' + role)]


def identity(slot):
    require(isinstance(slot, dict) and positive_id(slot.get('object')) and
            isinstance(slot.get('nativeId'), str) and slot['nativeId'], 'Missing typed physical GPT slot identity')
    return slot['object']



def validate_native_events(state):
    require(isinstance(state.get('gptEvents'), list), 'Missing actual native GPT event ledger')
    key=lambda slot:(identity(slot),slot['nativeId'],slot['path'],tuple(slot.get('ancestorIds',[])))
    handed=Counter(key(slot) for slot in slots(state))
    requested=Counter(key(event['slot']) for event in state['gptEvents'] if event['type']=='slotRequested')
    require(handed==requested, 'Actual native slotRequested objects and accepted handoffs differ')

def stable_calls(state):
    return [(call['at'], call['returned'], call['error'],
             [(slot['object'], slot['nativeId'], slot['path']) for slot in call['slots']]) for call in state['gamCalls']]


def current_peer(state):
    found = [s for s in state['positions'] if s['path'].endswith('/CustomPeer')]
    require(len(found) <= 1, 'Ambiguous current peer position')
    return found[0] if found else None


def checkpoint(row, name, *, peer_count, primary_count, zero=False, visible=None, ready=True):
    require(name in row['checkpoints'], 'Missing required checkpoint: ' + name)
    cp = row['checkpoints'][name]
    require(isinstance(cp, dict) and isinstance(cp.get('state'), dict), 'Missing checkpoint state: ' + name)
    count = cp.get('wireCount')
    require(type(count) is int and 0 <= count <= len(row['wire']), 'Invalid checkpoint wire boundary: ' + name)
    require(len(entries(row, count, 'Peer')) == cp.get('peerWireCount') == peer_count and
            len(entries(row, count, 'Primary')) == cp.get('primaryWireCount') == primary_count,
            'Raw checkpoint wire prefix/count differs: ' + name)
    state = cp['state']
    validate_native_events(state)
    require(not state['errors'] and all(c['returned'] and not c['error'] for c in state['gamCalls']),
            'Checkpoint contains native errors: ' + name)
    require(stable_calls(state) == stable_calls(row['final'])[:len(state['gamCalls'])],
            'Checkpoint native handoff prefix differs: ' + name)
    require(Counter(s['nativeId'] for s in slots(state)) == Counter(e['wireId'] for e in entries(row, count)),
            'Checkpoint raw wire/native handoffs differ: ' + name)
    require(len(slots(state, 'Peer')) == peer_count and len(slots(state, 'Primary')) == primary_count,
            'Checkpoint accepted peer/primary handoffs differ: ' + name)
    require(isinstance(cp.get('consent'), dict) and cp['consent'].get('ready') is ready,
            'Checkpoint CMP authority differs: ' + name)
    g = cp.get('geometry')
    require(isinstance(g, dict) and positive_id(g.get('hostToken')) and
            all(number(g.get(key)) for key in ('width', 'height', 'top', 'bottom', 'ratio', 'viewportHeight', 'scrollY'))
            and g['height'] > 0 and g['viewportHeight'] > 0 and 0 <= g['ratio'] <= 1,
            'Missing typed authored geometry/identity: ' + name)
    require(g['width'] == 0 if zero else g['width'] > 0, 'Checkpoint width differs: ' + name)
    if visible is not None:
        require(visible[0] <= g['ratio'] <= visible[1], 'Checkpoint viewport ratio differs: ' + name)
    peer = current_peer(state)
    if peer is not None:
        identity(peer)
        require(g.get('slotObject') == peer['object'] and g.get('nativeId') == peer['nativeId'],
                'Geometry/current native slot binding differs: ' + name)
    else:
        require(zero or not ready, 'Checkpoint lost its current peer slot: ' + name)
        require(g.get('slotObject') is None and g.get('nativeId') is None, 'Unowned checkpoint geometry claims a native slot')
    return cp


def owner(cp):
    g = cp['geometry']
    require(positive_id(g.get('hostToken')) and positive_id(g.get('slotObject')), 'Missing typed current physical generation')
    return (g['hostToken'], g['slotObject'], g['nativeId'])


def same_owner(*cps):
    require(len({owner(cp) for cp in cps}) == 1, 'Same physical host/slot generation changed')


def initial_sequence(row, expected):
    actual = [identity(slot) for slot in slots(row['final'], 'Peer')]
    require(actual == expected, 'Current/retired physical peer handoff sequence differs')
    primary = slots(row['final'], 'Primary')
    require(len(primary) == 1 and len(entries(row, role='Primary')) == 1, 'Healthy primary initial was lost or repeated')
    require(current_peer(row['final']) is not None and identity(current_peer(row['final'])) == expected[-1],
            'Final current peer differs from the accepted current generation')


def counter_delta(before, after, accepted):
    counters = lambda state: (state['runtime'].get('operations') or {}).get('counters', {}).get('handed')
    first, last = counters(before), counters(after)
    if first is not None or last is not None:
        require(type(first) is int and type(last) is int and last - first == accepted,
                'Checkpoint accepted slots/handed counter delta differs')


def offscreen(row):
    cps = [checkpoint(row, name, peer_count=count, primary_count=1, visible=ratio)
           for name, count, ratio in (
               ('far-offscreen', 0, (0, 0)), ('prefetch-only', 0, (0, 0)),
               ('below-display-threshold', 0, (.20, .30)), ('first-display', 1, (.70, .80)),
               ('same-host-resize', 1, (.70, .80)))]
    same_owner(*cps)
    far, near = cps[0]['geometry'], cps[1]['geometry']
    require(far['top'] > far['viewportHeight'] + 350 and
            near['viewportHeight'] < near['top'] < near['viewportHeight'] + 350,
            'Offscreen/prefetch raw geometry differs')
    if row['mode'] == 'on':
        native = cps[0]['geometry']['nativeId']
        auctions = lambda cp: [a for a in cp['state']['auctions'] if native in a['nativeIds']]
        require(not auctions(cps[0]) and len(auctions(cps[1])) == len(auctions(cps[-1])) == 1,
                'Native prefetch was lost or repeated on display')
    return cps[-1]



def requested_gam_paths(artifact):
    snapshot=json.loads((Path(artifact['folder'])/'snapshot.json').read_text())
    config=json.loads(snapshot['config']['config_json'])
    mappings=config['runtimeControls']['publisherCompatibility']['units']
    return {mappings.get(unit['code'],{}).get('gamPath') or snapshot['site']['gam_path'].rstrip('/')+'/'+
            mappings.get(unit['code'],{}).get('gamCode',unit['code'])
            for unit in snapshot['units'] if unit['enabled']==1 and unit['type']!='DRAFT'}


def visible_dom_owner(observation, expected, *, host_count):
    require(isinstance(observation, dict) and observation.get('nativeId') == expected[2]
            and positive_id(observation.get('nativeToken')) and positive_id(observation.get('ownerHostToken'))
            and positive_id(observation.get('selectedHostToken')) and observation.get('ownerHostToken') == expected[0]
            and observation.get('selectedHostToken') == expected[0] and observation.get('ownerVisible') is True
            and type(observation.get('nativeMatchCount')) is int and observation['nativeMatchCount'] == 1
            and type(observation.get('isChild')) is bool,
            'Native DOM host is not uniquely owned by the selected visible authored copy')
    hosts=observation.get('hosts')
    require(isinstance(hosts,list) and len(hosts)==host_count and
            all(positive_id(host.get('hostToken')) and type(host.get('visible')) is bool and
                type(host.get('containsNative')) is bool for host in hosts) and
            len({host['hostToken'] for host in hosts})==host_count,
            'Missing or ambiguous authored DOM copy evidence')
    require([host['hostToken'] for host in hosts if host['visible']]==[expected[0]] and
            [host['hostToken'] for host in hosts if host['containsNative']]==[expected[0]],
            'A hidden authored copy owns or receives the current native request')
    require(observation['isChild'] is (observation['nativeToken'] != expected[0]),
            'Native child and authored outer DOM identities disagree')


def redraw_dom_evidence(row, first, redraw, duplicate, mobile, repeated, desktop):
    ordinary=row['mode']=='off'
    checkpoints=(first,redraw,duplicate,mobile,repeated,desktop)
    for index,cp in enumerate(checkpoints):
        visible_dom_owner(cp.get('dom'),owner(cp),host_count=1 if index<2 else 2)
        prefix=cp.get('domRequests')
        require(isinstance(prefix,list) and len(prefix)==cp['peerWireCount'] and
                prefix==row.get('domRequests',[])[:len(prefix)],
                'Checkpoint native DOM-request prefix/count differs')
        slot=current_peer(cp['state'])
        expected_ancestry=[slot['nativeId'],'publisher-peer'] if cp['dom']['isChild'] else ['publisher-peer']
        require(slot.get('ancestorIds')==expected_ancestry, 'Current native GPT ancestry differs from its authored owner')
    if ordinary:
        require(not first['dom']['isChild'] and not redraw['dom']['isChild'] and
                owner(first)[2]==owner(redraw)[2]=='publisher-peer',
                'Ordinary OFF direct authored identity changed before duplicate arrival')
        require(owner(duplicate)[0]==owner(redraw)[0] and owner(duplicate)[1]!=owner(redraw)[1],
                'Legacy duplicate migration changed the visible outer or reused its retired direct slot')
        migrated=(duplicate,mobile,desktop)
        require(all(cp['dom']['isChild'] and re.fullmatch(r'ad-publisher-slot-[1-9][0-9]*',owner(cp)[2]) for cp in migrated)
                and len({owner(cp)[2] for cp in migrated})==3,
                'Legacy duplicate migration did not own a fresh unique child for each responsive generation')
        generations=(first,redraw,duplicate,mobile,desktop)
    else:
        require(all(cp['dom']['isChild'] for cp in checkpoints), 'Existing native child ownership was lost')
        require(redraw['dom']['nativeToken']==duplicate['dom']['nativeToken'], 'Hidden copy replaced an existing native child')
        generations=(first,redraw,mobile,desktop)
    require(mobile['dom']['nativeToken']==repeated['dom']['nativeToken'], 'Same mobile generation changed its native DOM child')
    require(len({cp['dom']['nativeToken'] for cp in generations})==len(generations),
            'A retired native DOM host was reused by a later physical generation')
    requests=row.get('domRequests')
    accepted=slots(row['final'],'Peer')
    require(isinstance(requests,list) and len(requests)==len(generations)==len(accepted),
            'Missing or duplicate native DOM request evidence')
    for index,(request,cp,slot) in enumerate(zip(requests,generations,accepted)):
        visible_dom_owner(request,owner(cp),host_count=1 if index<2 else 2)
        require(positive_id(request.get('slotObject')) and number(request.get('at'))
                and request['at']>=0 and request['slotObject']==identity(slot)==owner(cp)[1] and request.get('nativeId')==slot['nativeId']
                and request.get('path')==slot['path'] and request['nativeToken']==cp['dom']['nativeToken'],
                'Native request does not bind the accepted current GPT/DOM generation')
        require(slot.get('targeting',{}).get('refresh_count')==['0'],
                'A current physical initial consumed a refresh counter')

def validate_lifecycle_row(row):
    validate_native_events(row['final'])
    case = row['case']
    if case in ('offscreen', 'refresh', 'redraw'):
        first = offscreen(row)
        first_object = owner(first)[1]
    if case == 'offscreen':
        initial_sequence(row, [first_object])
    elif case == 'redraw':
        redraw = checkpoint(row, 'redrawn-display', peer_count=2, primary_count=1, visible=(.70, .80))
        duplicate_count=3 if row['mode']=='off' else 2
        hidden = checkpoint(row, 'hidden-duplicate', peer_count=duplicate_count, primary_count=1, visible=(.70, .80))
        mobile = checkpoint(row, 'mobile-copy-display', peer_count=duplicate_count+1, primary_count=1, visible=(.70, .80))
        repeated = checkpoint(row, 'mobile-same-host-resize', peer_count=duplicate_count+1, primary_count=1, visible=(.70, .80))
        desktop = checkpoint(row, 'desktop-return-display', peer_count=duplicate_count+2, primary_count=1, visible=(.70, .80))
        if row['mode']!='off':
            same_owner(redraw, hidden)
        same_owner(mobile, repeated)
        generations=(first,redraw,hidden,mobile,desktop) if row['mode']=='off' else (first,redraw,mobile,desktop)
        require(len({owner(cp)[1] for cp in generations}) == len(generations),
                'Redraw/responsive switch reused a retired physical GPT generation')
        require(len({owner(cp)[0] for cp in (first, redraw, mobile)}) == 3 and owner(desktop)[0] == owner(redraw)[0],
                'Authored responsive-copy DOM ownership differs')
        redraw_dom_evidence(row,first,redraw,hidden,mobile,repeated,desktop)
        initial_sequence(row, [owner(cp)[1] for cp in generations])
    elif case in ('zero-at-entry', 'initial-zero'):
        start_name, end_name = ('zero-at-entry', 'zero-entry-recovered') if case == 'zero-at-entry' else ('initial-zero', 'initial-zero-recovered')
        before = checkpoint(row, start_name, peer_count=0, primary_count=1, zero=True, visible=(0, 0))
        after = checkpoint(row, end_name, peer_count=1, primary_count=1, visible=(.70, .80))
        require(before['geometry']['hostToken'] == owner(after)[0], 'Width recovery replaced the authored DOM host')
        if case == 'zero-at-entry' or before['geometry'].get('slotObject') is not None:
            same_owner(before, after)
        if case == 'zero-at-entry':
            require(before['geometry']['scrollY'] == after['geometry']['scrollY'], 'Width recovery required another scroll')
        initial_sequence(row, [owner(after)[1]])
    elif case == 'consent-recovery':
        pending = checkpoint(row, 'pending-cmp-visible', peer_count=0, primary_count=0, visible=(.70, .80), ready=False)
        require(not pending['state']['calls'] and not pending['state']['auctions'] and pending['state']['prebidVersion'] is None,
                'Pending CMP initialized native demand')
        granted = checkpoint(row, 'consent-granted-initial', peer_count=1, primary_count=1, visible=(.70, .80))
        revoked = checkpoint(row, 'revoked-cmp-replacement', peer_count=1, primary_count=1, visible=(.70, .80), ready=False)
        restored = checkpoint(row, 'consent-recovered', peer_count=2, primary_count=1, visible=(.70, .80))
        require(granted['geometry']['hostToken'] != revoked['geometry']['hostToken'] == owner(restored)[0]
                and owner(granted)[1] != owner(restored)[1], 'CMP recovery did not own a new physical replacement')
        require(len(revoked['state']['gamCalls']) == len(granted['state']['gamCalls']), 'Revoked CMP dispatched a current replacement')
        initial_sequence(row, [owner(granted)[1], owner(restored)[1]])
    elif case == 'inflight':
        old = checkpoint(row, 'old-generation-inflight', peer_count=0, primary_count=1, visible=(.70, .80))
        retired = checkpoint(row, 'retired-completion', peer_count=0, primary_count=1, visible=(.70, .80))
        completed = checkpoint(row, 'current-generation-completion', peer_count=1, primary_count=1, visible=(.70, .80))
        same_owner(retired, completed)
        require(owner(old)[0] != owner(retired)[0] and owner(old)[1] != owner(retired)[1]
                and owner(old)[2] != owner(retired)[2], 'In-flight redraw reused the retired physical generation')
        old_auctions = [a for a in old['state']['auctions'] if owner(old)[2] in a['nativeIds']]
        require(len(old_auctions) == 1 and not any(a['auctionId'] == old_auctions[0]['auctionId'] for a in old['state']['ends'])
                and any(a['auctionId'] == old_auctions[0]['auctionId'] for a in retired['state']['ends']),
                'Retired native completion boundary was not actually observed')
        initial_sequence(row, [owner(completed)[1]])
    elif case == 'refresh':
        before = checkpoint(row, 'before-refresh', peer_count=1, primary_count=1, visible=(.99, 1))
        after = checkpoint(row, 'automatic-refresh', peer_count=2, primary_count=2, visible=(.99, 1))
        same_owner(first, before, after)
        require([identity(s) for s in slots(row['final'], 'Peer')] == [first_object] * 2,
                'Automatic refresh changed its physical peer owner or count')
        primary = slots(row['final'], 'Primary')
        require(len(primary) == 2 and identity(primary[0]) == identity(primary[1]), 'Healthy primary refresh ownership/count differs')
        counter_delta(before['state'], after['state'], 2)
    elif case == 'sticky-global-off':
        before = checkpoint(row, 'sticky-initial', peer_count=1, primary_count=1)
        after = checkpoint(row, 'sticky-refreshed', peer_count=1, primary_count=1)
        same_owner(before, after)
        require(len(entries(row, before['wireCount'], 'Sticky')) == 1 and len(entries(row, after['wireCount'], 'Sticky')) == 2,
                'Sticky raw wire did not refresh exactly once')
        sticky = slots(row['final'], 'Sticky')
        require(len(sticky) == 2 and identity(sticky[0]) == identity(sticky[1]), 'Sticky refresh physical ownership/count differs')
        initial_sequence(row, [owner(before)[1]])
        counter_delta(before['state'], after['state'], 1)
    else:
        raise AssertionError('Unknown native receipt case: ' + str(case))
