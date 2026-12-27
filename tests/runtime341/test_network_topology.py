"""Boundary tests for the narrow pure parent-topology v2 projection."""
import copy
import hashlib
import json
import unittest
from network_topology import NetworkTopologyError, canonical_network_topology, compare_parent_topology

HEADER = 'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n'
V4 = [
    'eth0\t00000000\t0100000A\t0003\t0\t0\t100\t00000000\t0\t0\t0\n',
    'lo\t0000007F\t00000000\t0001\t0\t0\t0\t000000FF\t0\t0\t0\n',
]
V6 = [
    '20010db8000000000000000000000000 40 00000000000000000000000000000000 00 fe800000000000000000000000000001 00000064 00000004 00000000 00000003     eth0\n',
    '00000000000000000000000000000001 80 00000000000000000000000000000000 00 00000000000000000000000000000000 00000000 00000002 00000000 80200001       lo\n',
]


def seal(value):
    for text, digest in [('routes','routesSha256'), ('ipv6Routes','ipv6RoutesSha256')]:
        value[digest] = hashlib.sha256(value[text].encode()).hexdigest()
    return value


def sample():
    return seal({
        'networkNamespace':'net:[4026531000]', 'userNamespace':'user:[4026532000]',
        'interfaces':['eth0','lo'], 'devicesSha256':'a'*64,
        'routes':HEADER+''.join(V4), 'ipv6Routes':''.join(V6), 'loopbackFlags':73, 'loopbackUp':True,
    })


def replace_column(value, family, row_index, column, token):
    key = 'routes' if family == 4 else 'ipv6Routes'
    rows = value[key].splitlines(keepends=True);index = row_index + (1 if family == 4 else 0)
    import re
    match = list(re.finditer(r'\S+', rows[index]))[column]
    rows[index] = rows[index][:match.start()]+token+rows[index][match.end():]
    value[key] = ''.join(rows);return seal(value)


class ParentTopologyBoundaries(unittest.TestCase):
    def test_identical_retains_raw_and_has_deterministic_projection_hashes(self):
        before = sample();result = compare_parent_topology(before,copy.deepcopy(before))
        self.assertTrue(result['rawUnchanged']);self.assertTrue(result['topologyUnchanged'])
        self.assertEqual(result['before'],before);self.assertEqual(result['after'],before)
        self.assertEqual(result['namedVolatileChanges'],[])
        canonical = canonical_network_topology(before)
        self.assertEqual(result['normalizedTopology']['before'],canonical)
        expected = hashlib.sha256(json.dumps(canonical,sort_keys=True,separators=(',',':')).encode()).hexdigest()
        self.assertEqual(result['normalizedTopologySha256'],{'before':expected,'after':expected})

    def test_only_ipv6_refcount_can_differ(self):
        before = sample();after = replace_column(copy.deepcopy(before),6,0,6,'00000005')
        result = compare_parent_topology(before,after)
        self.assertFalse(result['rawUnchanged']);self.assertTrue(result['topologyUnchanged'])
        self.assertEqual(result['before']['ipv6Routes'],before['ipv6Routes'])
        self.assertEqual(result['after']['ipv6Routes'],after['ipv6Routes'])
        self.assertEqual(result['namedVolatileChanges'],[{'kind':'ipv6-fib6-refcount','rowIndex':0,'columnIndex':6,
                         'field':'fib6_ref','before':'00000004','after':'00000005'}])

    def test_device_digest_is_explicit_existing_exception_not_rehashed_or_counter_claim(self):
        before = sample();after = copy.deepcopy(before);after['devicesSha256'] = 'b'*64
        result = compare_parent_topology(before,after)
        self.assertFalse(result['rawUnchanged']);self.assertTrue(result['topologyUnchanged'])
        self.assertFalse(result['namedVolatileChanges'][0]['rawDeviceTextAvailable'])
        self.assertFalse(result['namedVolatileChanges'][0]['independentlyRecomputed'])
        self.assertEqual(result['namedVolatileChanges'][0]['kind'],'existing-v1-devices-digest-volatility')

    def test_both_named_exceptions_retain_every_raw_difference(self):
        before = sample();after = replace_column(copy.deepcopy(before),6,1,6,'00000003');after['devicesSha256'] = 'b'*64
        result = compare_parent_topology(before,after)
        self.assertTrue(result['topologyUnchanged']);self.assertFalse(result['rawUnchanged'])
        self.assertEqual(set(result['changedSnapshotFields']),{'devicesSha256','ipv6Routes','ipv6RoutesSha256'})
        self.assertEqual(len(result['namedVolatileChanges']),2)

    def test_ipv4_refcnt_and_use_remain_strict(self):
        for column in (4,5):
            with self.subTest(column=column):
                before = sample();after = replace_column(copy.deepcopy(before),4,0,column,'1')
                self.assertFalse(compare_parent_topology(before,after)['topologyUnchanged'])

    def test_ipv4_all_other_fields_are_strict(self):
        changes = {0:'lo',1:'00000001',2:'0200000A',3:'0001',6:'101',7:'000000FF',8:'1500',9:'1',10:'1'}
        for column, token in changes.items():
            with self.subTest(column=column):
                before = sample();after = replace_column(copy.deepcopy(before),4,0,column,token)
                self.assertFalse(compare_parent_topology(before,after)['topologyUnchanged'])

    def test_ipv6_addresses_prefixes_gateway_metric_flags_device_are_strict(self):
        changes = {0:'20010db9000000000000000000000000',1:'41',2:'00000000000000000000000000000001',
                   3:'01',4:'fe800000000000000000000000000002',5:'00000065',8:'00000001',9:'lo'}
        for column, token in changes.items():
            with self.subTest(column=column):
                before = sample();after = replace_column(copy.deepcopy(before),6,0,column,token)
                self.assertFalse(compare_parent_topology(before,after)['topologyUnchanged'])

    def test_current_ipv6_constant_zero_is_never_normalized(self):
        with self.assertRaises(NetworkTopologyError):
            canonical_network_topology(replace_column(sample(),6,0,7,'00000001'))

    def test_route_order_and_count_are_strict(self):
        for key,rows,prefix in [('routes',V4,HEADER),('ipv6Routes',V6,'')]:
            for changed in [list(reversed(rows)),rows[:1],rows+[rows[0]]]:
                with self.subTest(key=key,changed=changed):
                    before = sample();after = copy.deepcopy(before);after[key] = prefix+''.join(changed);seal(after)
                    self.assertFalse(compare_parent_topology(before,after)['topologyUnchanged'])

    def test_nonvolatile_whitespace_and_line_endings_are_not_normalized(self):
        for key in ('routes','ipv6Routes'):
            before = sample();after = copy.deepcopy(before);after[key] = after[key].replace(' ','  ',1);seal(after)
            self.assertFalse(compare_parent_topology(before,after)['topologyUnchanged'])
            after = copy.deepcopy(before);after[key] = after[key].rstrip('\n');seal(after)
            self.assertFalse(compare_parent_topology(before,after)['topologyUnchanged'])

    def test_namespaces_interfaces_flags_and_loopback_stay_strict(self):
        for key,value in [('networkNamespace','net:[4026531001]'),('userNamespace','user:[4026532001]'),
                          ('interfaces',['eth0','lo','veth0'])]:
            before = sample();after = copy.deepcopy(before);after[key] = value
            self.assertFalse(compare_parent_topology(before,after)['topologyUnchanged'])
        before = sample();after = copy.deepcopy(before);after.update(loopbackFlags=8,loopbackUp=False)
        self.assertFalse(compare_parent_topology(before,after)['topologyUnchanged'])

    def test_every_claimed_route_hash_is_recomputed_on_both_sides(self):
        for key in ('routesSha256','ipv6RoutesSha256'):
            for side in (0,1):
                values = [sample(),sample()];values[side][key] = 'f'*64
                with self.subTest(key=key,side=side),self.assertRaises(NetworkTopologyError):
                    compare_parent_topology(*values)

    def test_bad_header_or_column_count_is_rejected(self):
        variants = [sample()['routes'].replace('Iface','Device',1),
                    sample()['routes'].replace('RefCnt\tUse','Use\tRefCnt',1),
                    ''.join(V4), HEADER+V4[0].replace('\t0\n','\n'),
                    HEADER+V4[0].rstrip('\n')+'\t0\n', HEADER+'\n']
        for value in variants:
            with self.subTest(value=value),self.assertRaises(NetworkTopologyError):
                x = sample();x['routes'] = value;canonical_network_topology(seal(x))
        for value in [V6[0].rsplit(' ',1)[0]+'\n',V6[0].rstrip('\n')+' 0\n']:
            with self.subTest(value=value),self.assertRaises(NetworkTopologyError):
                x = sample();x['ipv6Routes'] = value;canonical_network_topology(seal(x))

    def test_hex_width_prefix_numeric_and_device_grammar_fail_closed(self):
        cases = [(4,1,'0000000g'),(4,2,'0000000'),(4,3,'003'),(4,4,'-1'),(4,5,'1.5'),(4,6,'+1'),(4,7,'xyz'),
                 (6,0,'0'*31),(6,1,'81'),(6,3,'ff'),(6,4,'g'*32),(6,5,'0000000'),
                 (6,6,'0'*9),(6,7,'0000000a'),(6,8,'0000000g'),(6,9,'unknown0')]
        for family,column,token in cases:
            with self.subTest(family=family,column=column,token=token),self.assertRaises(NetworkTopologyError):
                canonical_network_topology(replace_column(sample(),family,0,column,token))

    def test_snapshot_shape_types_and_contradictions_are_rejected(self):
        variants = [('devicesSha256','A'*64),('networkNamespace','user:[1]'),('interfaces',['lo','eth0']),
                    ('interfaces',['eth0','lo','lo']),('loopbackFlags',True),('loopbackUp',False)]
        for key,value in variants:
            x = sample();x[key] = value
            with self.subTest(key=key,value=value),self.assertRaises(NetworkTopologyError):
                canonical_network_topology(x)
        for action in ['missing','extra']:
            x = sample()
            if action == 'missing':del x['routesSha256']
            else:x['ignoredProof'] = True
            with self.assertRaises(NetworkTopologyError):canonical_network_topology(x)

    def test_empty_c3_proc_text_and_header_only_table_are_explicitly_valid(self):
        for routes in ('',HEADER):
            x = sample();x.update(routes=routes,ipv6Routes='');seal(x)
            self.assertTrue(compare_parent_topology(x,copy.deepcopy(x))['topologyUnchanged'])
        x = sample();x['routes'] = '\n'
        with self.assertRaises(NetworkTopologyError):canonical_network_topology(seal(x))

    def test_input_and_result_do_not_share_mutable_proof_objects(self):
        before = sample();original = copy.deepcopy(before);result = compare_parent_topology(before,before)
        result['before']['interfaces'].append('new0');result['normalizedTopology']['before']['interfaces'].append('new1')
        self.assertEqual(before,original);self.assertNotIn('new1',result['normalizedTopology']['after']['interfaces'])


if __name__ == '__main__':
    unittest.main()
