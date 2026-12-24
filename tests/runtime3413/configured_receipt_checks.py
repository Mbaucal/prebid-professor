"""Independent raw configured-500 control reader; no Automatic thresholds."""
import re
from receipt_checks import (require, checkpoint, owner, same_owner, initial_sequence,
                            slots, entries, identity, positive_id, number, visible_dom_owner, counter_delta, validate_native_events)


def margin(cp, far=False):
    g = cp['geometry']
    require(g['ratio'] == 0 and (g['top'] > g['viewportHeight'] + 500 if far else
            g['viewportHeight'] < g['top'] < g['viewportHeight'] + 500), 'Configured 500px raw geometry differs')


def validate_row(row):
    validate_native_events(row['final'])
    require(row['case'] == 'configured-recovery' and row.get('scenario') == 'configured-500'
            and row['mode'] == 'off' and row['projection'] == 'gam-only',
            'Foreign configured case/mode')
    initial = checkpoint(row, 'configured-initial-zero', peer_count=0, primary_count=1, zero=True, visible=(0, 0))
    far = checkpoint(row, 'configured-restored-far', peer_count=0, primary_count=1, visible=(0, 0))
    refused = checkpoint(row, 'configured-zero-at-margin', peer_count=0, primary_count=1, zero=True, visible=(0, 0))
    first = checkpoint(row, 'configured-first-request', peer_count=1, primary_count=1, visible=(0, 0))
    replacement_zero = checkpoint(row, 'configured-replacement-zero', peer_count=1, primary_count=1, zero=True, visible=(0, 0))
    replacement = checkpoint(row, 'configured-replacement-request', peer_count=2, primary_count=1, visible=(0, 0))
    duplicate = checkpoint(row, 'configured-hidden-duplicate', peer_count=3, primary_count=1, visible=(0, 0))
    margin(initial, far=True)
    margin(far, far=True)
    for cp in (refused, first, replacement_zero, replacement, duplicate):
        margin(cp)
    require(initial['geometry']['hostToken'] == owner(far)[0], 'Initial restoration changed authored host')
    require(initial['geometry']['scrollY'] == far['geometry']['scrollY'], 'Initial configured restoration required another scroll')
    same_owner(far, refused, first)
    require(refused['geometry']['scrollY'] == first['geometry']['scrollY'] == replacement_zero['geometry']['scrollY']
            == replacement['geometry']['scrollY'] == duplicate['geometry']['scrollY'],
            'Configured restoration required another scroll')
    generations = (first, replacement, duplicate)
    require(owner(first)[0] != owner(replacement)[0] == owner(duplicate)[0]
            and len({owner(cp)[1] for cp in generations}) == 3
            and replacement_zero['geometry']['hostToken'] == owner(replacement)[0],
            'Configured replacement/migration reused retired GPT or authored generations')
    require(owner(first)[2] == owner(replacement)[2] == 'publisher-peer'
            and re.fullmatch(r'ad-publisher-slot-[1-9][0-9]*', owner(duplicate)[2]),
            'Configured inherited direct-to-unique-child migration differs')
    initial_sequence(row, [owner(cp)[1] for cp in generations])
    require(all(entry.get('targeting', {}).get('refresh_count') == ['0'] for entry in entries(row, role='Peer')),
            'Configured raw wire consumed a refresh counter')
    requests = row.get('domRequests')
    require(isinstance(requests, list) and len(requests) == 3, 'Missing configured DOM request evidence')
    for index, (cp, request, slot) in enumerate(zip(generations, requests, slots(row['final'], 'Peer'))):
        host_count = 2 if index == 2 else 1
        visible_dom_owner(cp.get('dom'), owner(cp), host_count=host_count)
        visible_dom_owner(request, owner(cp), host_count=host_count)
        require(cp.get('domRequests') == requests[:index+1], 'Configured checkpoint DOM request prefix differs')
        require(positive_id(request.get('slotObject')) and request['slotObject'] == identity(slot) == owner(cp)[1]
                and number(request.get('at')) and request['at'] >= 0 and request.get('path') == slot['path']
                and request['nativeToken'] == cp['dom']['nativeToken'], 'Configured request GPT/DOM binding differs')
        require(slot.get('ancestorIds') == ([slot['nativeId'], 'publisher-peer'] if index == 2 else ['publisher-peer'])
                and slot.get('targeting', {}).get('refresh_count') == ['0'], 'Configured initial ancestry/counter differs')
    require(not first['dom']['isChild'] and not replacement['dom']['isChild'] and duplicate['dom']['isChild']
            and len({cp['dom']['nativeToken'] for cp in generations}) == 3,
            'Configured native DOM generation ownership differs')
    for before, after, accepted in ((far, refused, 0), (refused, first, 1), (first, replacement_zero, 0),
                                     (replacement_zero, replacement, 1), (replacement, duplicate, 1)):
        counter_delta(before['state'], after['state'], accepted)
