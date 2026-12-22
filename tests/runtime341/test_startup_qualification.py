"""Constructed rejection controls; these rows never count as browser evidence."""
import copy
import unittest

from artifact_attestation import AttestationError, sha256
from startup_qualification import _local_origin, _network_sample, qualify_http_isolation


def sample(up=False):
    routes='Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\n'
    ipv6=('00000000000000000000000000000000 00 00000000000000000000000000000000 00 '
          '00000000000000000000000000000000 ffffffff 00000001 00000000 00200200 lo\n')
    return {'networkNamespace':'net:[22]','userNamespace':'user:[23]',
            'interfaces':['lo'],'loopbackFlags':73 if up else 8,'loopbackUp':up,
            'routes':routes,'routesSha256':sha256(routes.encode()),
            'ipv6Routes':ipv6,'ipv6RoutesSha256':sha256(ipv6.encode())}


def receipt():
    parent={'networkNamespace':'net:[1]','userNamespace':'user:[2]','interfaces':['lo','eth0']}
    return {'parentIsolation':{'before':parent,'after':copy.deepcopy(parent),'unchanged':True},
            'networkIsolation':{'before':sample(),'loopbackEnabled':sample(True),'after':sample(True)}}


class StartupTransportBoundaries(unittest.TestCase):
    def test_only_literal_private_loopback_origins_are_transport_proof(self):
        self.assertEqual(_local_origin('http://127.0.0.1:4567'),'http://127.0.0.1:4567')
        for origin in ['https://127.0.0.1:4567','http://localhost:4567','http://127.0.0.1',
                       'http://127.0.0.1:4567/','http://127.0.0.1:4567?x=1',
                       'http://user@127.0.0.1:4567','http://192.0.2.1:4567']:
            with self.subTest(origin=origin),self.assertRaises(AttestationError):_local_origin(origin)

    def test_fresh_private_namespace_and_reject_only_ipv6_default_are_accepted(self):
        self.assertTrue(qualify_http_isolation(receipt())['parentUnchanged'])

    def test_a_parent_change_or_reused_namespace_is_rejected(self):
        for mutate in [lambda r:r['parentIsolation']['after'].update(interfaces=['lo']),
                       lambda r:r['networkIsolation']['before'].update(networkNamespace='net:[1]'),
                       lambda r:r['networkIsolation']['after'].update(userNamespace='user:[999]'),
                       lambda r:r['parentIsolation']['before'].pop('networkNamespace'),
                       lambda r:r['networkIsolation']['before'].update(networkNamespace='net:[not-a-kernel-id]')]:
            r=receipt();mutate(r)
            with self.assertRaises(AttestationError):qualify_http_isolation(r)

    def test_external_ipv4_or_ipv6_routes_fail_even_with_coherent_checksums(self):
        for field,line in [('routes','eth0 00000000 0100000A 0003 0 0 0 00000000\n'),
                           ('routes','lo 00000000 00000000 0001 0 0 0 00000000\n'),
                           ('ipv6Routes','00000000000000000000000000000000 00 00000000000000000000000000000000 00 00000000000000000000000000000000 00000000 00000000 00000000 00000001 lo\n')]:
            s=sample(True);s[field]+=line;s[field+'Sha256']=sha256(s[field].encode())
            with self.subTest(route=line),self.assertRaises(AttestationError):_network_sample(s,True)

    def test_flags_interfaces_and_actual_route_hashes_are_required(self):
        for change in [{'loopbackFlags':8},{'loopbackUp':False},{'interfaces':['lo','eth0']},
                       {'routesSha256':'0'*64},{'ipv6RoutesSha256':'0'*64}]:
            with self.subTest(change=change),self.assertRaises(AttestationError):
                _network_sample({**sample(True),**change},True)


if __name__=='__main__':unittest.main()
