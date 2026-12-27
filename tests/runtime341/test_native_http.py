"""Isolation policy controls; actual CORS/SRI behavior requires the browser lane."""
import copy
import unittest
from native_http import assert_private_network, HttpAsset


class PrivateHttpPolicy(unittest.TestCase):
    def setUp(self):
        self.parent = {'networkNamespace': 'net:[1]', 'userNamespace': 'user:[1]'}
        self.private = {'networkNamespace': 'net:[2]', 'userNamespace': 'user:[2]',
                        'interfaces': ['lo'], 'routes': 'Iface\tDestination\n',
                        'ipv6Routes': '', 'loopbackFlags': 8, 'loopbackUp': False}

    def test_parent_or_non_loopback_state_is_refused_before_enable(self):
        assert_private_network(self.private, self.parent, loopback_up=False)
        for patch in ({'networkNamespace': 'net:[1]'}, {'userNamespace': 'user:[1]'},
                      {'interfaces': ['lo', 'eth0']}, {'loopbackFlags': 73, 'loopbackUp': True},
                      {'routes': 'Iface\tDestination\nlo 00000000\n'},
                      {'routes': 'Iface\tDestination\neth0 0000007F\n'},
                      {'ipv6Routes': '00000000000000000000000000000000 00 0 00 0 0 0 0 00000001 lo\n'},
                      {'ipv6Routes': '00000000000000000000000000000000 00 0 00 1 0 0 0 00200200 lo\n'}):
            with self.subTest(patch=patch), self.assertRaises(AssertionError):
                assert_private_network({**copy.deepcopy(self.private), **patch}, self.parent,
                                       loopback_up=False)

    def test_only_private_loopback_route_is_accepted_after_enable(self):
        value = {**self.private, 'loopbackFlags': 73, 'loopbackUp': True,
                 'routes': 'Iface\tDestination\nlo 0000007F\n',
                 'ipv6Routes': ('00000000000000000000000000000000 00 0 00 0 0 0 0 00200200 lo\n'
                                '00000000000000000000000000000001 80 0 00 0 0 0 0 80200001 lo\n')}
        assert_private_network(value, self.parent, loopback_up=True)

    def test_response_repr_never_dumps_sdk_bytes(self):
        self.assertNotIn('ORIGINAL SDK SOURCE', repr(HttpAsset(b'ORIGINAL SDK SOURCE')))


if __name__ == '__main__':
    unittest.main()
