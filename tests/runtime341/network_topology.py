"""Pure, narrow Linux /proc snapshot comparison. No collection or host changes.

Only the current IPv6 fib6_ref token (zero-based column6) is normalized.
Column7 is the current kernel's constant zero; IPv4 fields stay byte-strict.
The pre-existing v1 devicesSha256 exception is separate: without raw net/dev
text its digest can be retained/shape-checked, but cannot be independently
recomputed or described as a proven counter-only difference.
"""
import copy
import hashlib
import json
import re

SCHEMA_VERSION = 2
IPV6_SOURCE = (
    'https://kernel.googlesource.com/pub/scm/linux/kernel/git/torvalds/linux.git/'
    '+/627b7865c062ff642c0000f3a4775f1a44b986a4/net/ipv6/ip6_fib.c'
)
IPV6_SOURCE_FUNCTION = 'ipv6_route_native_seq_show'
IPV6_REFCOUNT_COLUMN = 6
REFCOUNT_MARKER = '<ipv6-fib6-ref>'
SNAPSHOT_KEYS = frozenset([
    'networkNamespace', 'userNamespace', 'interfaces', 'devicesSha256',
    'routesSha256', 'ipv6RoutesSha256', 'routes', 'ipv6Routes',
    'loopbackFlags', 'loopbackUp',
])
IPV4_HEADER = ('Iface', 'Destination', 'Gateway', 'Flags', 'RefCnt', 'Use',
               'Metric', 'Mask', 'MTU', 'Window', 'IRTT')
HASH = re.compile(r'[a-f0-9]{64}\Z')
HEX = re.compile(r'[a-fA-F0-9]+\Z')
DECIMAL = re.compile(r'(?:0|[1-9][0-9]{0,19})\Z')
INTERFACE = re.compile(r'[A-Za-z0-9_.:-]{1,15}\Z')
MAX_ROUTE_BYTES = 1024 * 1024
MAX_ROWS = 8192


class NetworkTopologyError(ValueError):
    pass


def require(value, message):
    if not value:
        raise NetworkTopologyError(message)


def _sha(raw):
    return hashlib.sha256(raw).hexdigest()


def _hex(value, width):
    return len(value) == width and HEX.fullmatch(value) is not None


def _interface(value):
    return isinstance(value, str) and value not in ('.', '..') and INTERFACE.fullmatch(value) is not None


def _route_text(text, claimed, label):
    require(isinstance(text, str) and text.isascii() and len(text) <= MAX_ROUTE_BYTES,
            label + ' must be bounded ASCII proc text')
    require(not re.search(r'[^\x09\x0a\x20-\x7e]', text), label + ' has unsupported control characters')
    require(isinstance(claimed, str) and HASH.fullmatch(claimed) and
            _sha(text.encode('ascii')) == claimed, label + ' claimed raw SHA256 differs')
    lines = text.splitlines(keepends=True)
    require(len(lines) <= MAX_ROWS and all(line.strip() for line in lines),
            label + ' has blank/too many rows')
    return lines


def _ipv4(text, claimed, interfaces):
    lines = _route_text(text, claimed, 'IPv4 routes')
    # c3 snapshots can contain exactly empty proc text in an offline namespace.
    # Any nonempty table must have the complete current header, even with0rows.
    if not lines:
        return
    require(tuple(lines[0].split()) == IPV4_HEADER, 'IPv4 proc header differs')
    for line in lines[1:]:
        columns = line.split()
        require(len(columns) == 11, 'IPv4 route needs exactly11 columns')
        require(_interface(columns[0]) and columns[0] in interfaces, 'IPv4 route has an unknown interface')
        require(all(_hex(columns[index], 8) for index in (1, 2, 7)), 'IPv4 address/mask needs8 hex digits')
        require(4 <= len(columns[3]) <= 8 and HEX.fullmatch(columns[3]), 'IPv4 flags need4..8 hex digits')
        require(all(DECIMAL.fullmatch(columns[index]) and int(columns[index]) <= 2**64-1
                    for index in (4, 5, 6, 8, 9, 10)), 'IPv4 numeric field grammar differs')


def _ipv6(text, claimed, interfaces):
    lines = _route_text(text, claimed, 'IPv6 routes')
    projected, counters = [], []
    for row_index, line in enumerate(lines):
        tokens = list(re.finditer(r'\S+', line))
        columns = [token[0] for token in tokens]
        require(len(columns) == 10, 'IPv6 route needs exactly10 columns')
        require(all(_hex(columns[index], 32) for index in (0, 2, 4)), 'IPv6 address needs32 hex digits')
        require(all(_hex(columns[index], 2) and int(columns[index], 16) <= 128 for index in (1, 3)),
                'IPv6 prefix needs2 hex digits in0..128')
        require(all(_hex(columns[index], 8) for index in (5, 6, 7, 8)), 'IPv6 metric/ref/zero/flags need8 hex digits')
        require(columns[7] == '00000000', 'Current IPv6 field7 must remain constant00000000')
        require(_interface(columns[9]) and columns[9] in interfaces, 'IPv6 route has an unknown interface')
        token = tokens[IPV6_REFCOUNT_COLUMN]
        # Preserve every other byte, including spacing, line endings, ordering
        # and row count. Never rewrite actual retained proc text or its hash.
        projected.append(line[:token.start()] + REFCOUNT_MARKER + line[token.end():])
        counters.append({'rowIndex':row_index, 'value':columns[IPV6_REFCOUNT_COLUMN]})
    return ''.join(projected), counters


def _validated(snapshot):
    require(isinstance(snapshot, dict) and set(snapshot) == SNAPSHOT_KEYS, 'Snapshot members differ from the supported c3 format')
    for key, prefix in [('networkNamespace', 'net'), ('userNamespace', 'user')]:
        require(isinstance(snapshot[key], str) and
                re.fullmatch(prefix + r':\[[1-9][0-9]*\]', snapshot[key]), 'Invalid ' + key)
    interfaces = snapshot['interfaces']
    require(isinstance(interfaces, list) and interfaces and all(_interface(item) for item in interfaces) and
            interfaces == sorted(set(interfaces)) and 'lo' in interfaces, 'Invalid/unsorted/duplicate interface inventory')
    require(isinstance(snapshot['devicesSha256'], str) and HASH.fullmatch(snapshot['devicesSha256']),
            'devicesSha256 needs a retained lowercase64hex digest')
    flags, up = snapshot['loopbackFlags'], snapshot['loopbackUp']
    require(type(flags) is int and 0 <= flags <= 0xffffffff and flags & 8 and type(up) is bool and up == bool(flags & 1),
            'Loopback flags/state are invalid or contradictory')
    _ipv4(snapshot['routes'], snapshot['routesSha256'], interfaces)
    normalized_ipv6, counters = _ipv6(snapshot['ipv6Routes'], snapshot['ipv6RoutesSha256'], interfaces)
    projection = {
        'schemaVersion':SCHEMA_VERSION,
        'networkNamespace':snapshot['networkNamespace'], 'userNamespace':snapshot['userNamespace'],
        'interfaces':list(interfaces), 'loopbackFlags':flags, 'loopbackUp':up,
        'routes':snapshot['routes'], 'ipv6Routes':normalized_ipv6,
    }
    return projection, counters


def canonical_network_topology(snapshot):
    """Validate claimed route hashes and project only the two named exceptions.

    IPv4, interfaces/namespaces/flags and every IPv6 byte outside field6 remain
    strict. Derived raw route hashes are validated before projection. This
    function does not attest the collector or read current host state.
    """
    return _validated(snapshot)[0]


def _projection_sha(value):
    return _sha(json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=True, allow_nan=False).encode())


def compare_parent_topology(before, after):
    """Return truthful raw and narrow projected equality; malformed input raises.

    topologyUnchanged can be false without an exception: a well-formed changed
    route/interface/namespace is a real failed comparison, not an invalid file.
    No topology-only success means whole-run/native/runtime qualification.
    """
    first, old_counts = _validated(before)
    last, new_counts = _validated(after)
    volatile = []
    if before['devicesSha256'] != after['devicesSha256']:
        volatile.append({
            'kind':'existing-v1-devices-digest-volatility', 'field':'devicesSha256',
            'before':before['devicesSha256'], 'after':after['devicesSha256'],
            'rawDeviceTextAvailable':False, 'independentlyRecomputed':False,
        })
    if first['ipv6Routes'] == last['ipv6Routes']:
        for old, new in zip(old_counts, new_counts):
            if old['value'] != new['value']:
                volatile.append({'kind':'ipv6-fib6-refcount', 'rowIndex':old['rowIndex'], 'columnIndex':6,
                                 'field':'fib6_ref', 'before':old['value'], 'after':new['value']})
    return {
        'schemaVersion':SCHEMA_VERSION, 'kind':'linux-proc-parent-network-topology-v2',
        'before':copy.deepcopy(before), 'after':copy.deepcopy(after),
        'rawUnchanged':before == after, 'topologyUnchanged':first == last,
        'normalizedTopology':{'before':first, 'after':last},
        'normalizedTopologySha256':{'before':_projection_sha(first), 'after':_projection_sha(last)},
        'rawRouteChecksumsIndependentlyVerified':True,
        'changedSnapshotFields':sorted(key for key in SNAPSHOT_KEYS if before[key] != after[key]),
        'namedVolatileChanges':volatile,
        'comparison':{
            'ipv4Policy':'all-fields-and-bytes-strict',
            'ipv6Policy':'current-format-only-field6-fib6_ref;field7-constant-zero',
            'devicesPolicy':'existing-v1-digest-only-exception;no-raw-dev-text',
            'source':{'url':IPV6_SOURCE, 'function':IPV6_SOURCE_FUNCTION,
                      'commit':'627b7865c062ff642c0000f3a4775f1a44b986a4'},
        },
        'limits':[
            'Current supported Linux proc grammar only; no IPv4 counter normalization or IPv6 field7 normalization.',
            'devicesSha256 is retained and shape-checked only: raw net/dev text is absent, so no independent rehash or counter-only claim.',
            'Pure comparison of supplied snapshots; no collection, host changes or native/runtime/release acceptance.',
        ],
    }
