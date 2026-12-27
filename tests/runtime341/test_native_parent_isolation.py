"""Controlled parent-snapshot comparisons; no browser or historical requalification."""
import copy
import unittest

from early_tab_native import parent_topology_proof
from artifact_attestation import sha256
from network_topology import NetworkTopologyError
from test_network_topology import sample,replace_column


class ParentTopologyComparison(unittest.TestCase):
    def setUp(self):
        self.sample=sample()

    @staticmethod
    def rehash(sample):
        for digest,text in (('routesSha256','routes'),('ipv6RoutesSha256','ipv6Routes')):
            sample[digest]=sha256(sample[text].encode())

    def test_identical_snapshots_preserve_raw_and_topology_equality(self):
        proof=parent_topology_proof(self.sample,copy.deepcopy(self.sample))
        self.assertTrue(proof['rawUnchanged']);self.assertTrue(proof['topologyUnchanged'])
        self.assertEqual(proof['namedVolatileChanges'],[])
        self.assertEqual(proof['normalizedTopologySha256']['before'],proof['normalizedTopologySha256']['after'])

    def test_only_full_device_counter_digest_can_differ_and_difference_stays_honest(self):
        changed=copy.deepcopy(self.sample);changed['devicesSha256']='2'*64
        proof=parent_topology_proof(self.sample,changed)
        self.assertFalse(proof['rawUnchanged']);self.assertTrue(proof['topologyUnchanged'])
        self.assertEqual(proof['namedVolatileChanges'][0]['kind'],'existing-v1-devices-digest-volatility')
        self.assertFalse(proof['namedVolatileChanges'][0]['independentlyRecomputed'])
        self.assertEqual(proof['before']['devicesSha256'],'a'*64)
        self.assertEqual(proof['after']['devicesSha256'],'2'*64)
        self.assertEqual(proof['normalizedTopologySha256']['before'],proof['normalizedTopologySha256']['after'])

    def test_identity_routes_interfaces_and_flags_cannot_use_counter_exception(self):
        patches=[{'networkNamespace':'net:[103]'},{'userNamespace':'user:[103]'},
                 {'interfaces':['eth0','eth1','lo']},
                 {'routes':replace_column(copy.deepcopy(self.sample),4,0,6,'101')['routes']},
                 {'ipv6Routes':replace_column(copy.deepcopy(self.sample),6,0,5,'00000065')['ipv6Routes']},
                 {'loopbackFlags':8,'loopbackUp':False}]
        for patch in patches:
            changed=copy.deepcopy(self.sample);changed.update(patch);changed['devicesSha256']='2'*64
            self.rehash(changed)
            with self.subTest(patch=patch):
                proof=parent_topology_proof(self.sample,changed)
                self.assertFalse(proof['topologyUnchanged'])
                self.assertNotEqual(proof['normalizedTopologySha256']['before'],proof['normalizedTopologySha256']['after'])

    def test_unknown_fields_are_strictly_compared_too(self):
        before={**self.sample,'futureNetworkIdentity':'original'}
        after={**copy.deepcopy(before),'futureNetworkIdentity':'changed','devicesSha256':'2'*64}
        with self.assertRaises(NetworkTopologyError):parent_topology_proof(before,after)
        with self.assertRaises(NetworkTopologyError):parent_topology_proof(self.sample,after)

    def test_invalid_or_missing_evidence_never_becomes_topology_success(self):
        for patch in ({'networkNamespace':'unknown'},{'interfaces':['lo','eth0']},
                      {'interfaces':['lo','lo']},{'devicesSha256':'not-a-sha256'},
                      {'routesSha256':'0'*64},{'ipv6RoutesSha256':'0'*64},
                      {'loopbackFlags':True},{'loopbackUp':False}):
            changed=copy.deepcopy(self.sample);changed.update(patch)
            with self.subTest(patch=patch),self.assertRaises(NetworkTopologyError):
                parent_topology_proof(self.sample,changed)
        missing=copy.deepcopy(self.sample);del missing['routes']
        with self.assertRaises(NetworkTopologyError):parent_topology_proof(self.sample,missing)


if __name__=='__main__':unittest.main()
