"""No-browser controls for the bounded CI launcher capability/argument surface."""
import argparse
import unittest
from pathlib import Path

from late_native_isolation import clean_environment, driver_command


class IsolationSurfaceTests(unittest.TestCase):
    def test_proxy_session_and_unreviewed_environment_values_are_dropped(self):
        source = {'PATH': '/usr/bin', 'HOME': '/home/runner', 'PLAYWRIGHT_BROWSERS_PATH': '/pinned',
                  'HTTPS_PROXY': 'sensitive', 'ALL_PROXY': 'sensitive', 'DISPLAY': ':1',
                  'DBUS_SESSION_BUS_ADDRESS': 'session', 'XDG_RUNTIME_DIR': '/run/user/1',
                  'LD_PRELOAD': '/unreviewed.so', 'NODE_OPTIONS': '--unreviewed', 'TMPDIR': '/artifact-upload'}
        self.assertEqual(clean_environment(source), {'PATH': '/usr/bin', 'HOME': '/home/runner',
                         'PLAYWRIGHT_BROWSERS_PATH': '/pinned', 'PYTHONDONTWRITEBYTECODE': '1'})

    def test_child_environment_is_idempotent(self):
        clean = clean_environment({'PATH': '/usr/bin', 'PYTHONDONTWRITEBYTECODE': '0'})
        self.assertEqual(clean_environment(clean), clean)
        self.assertEqual(clean['PYTHONDONTWRITEBYTECODE'], '1')

    def test_driver_receives_exact_private_paths_and_supported_case_arguments(self):
        args = argparse.Namespace(engine='webkit', inputs=Path('/sealed/inputs.json'), only='late-cache-off', case='after-end-before-gam')
        command = driver_command(args, Path('/receipt'), Path('/tmp/test/cert.pem'), Path('/tmp/test/key.pem'))
        self.assertEqual(command[3:], ['--engine', 'webkit', '--inputs', '/sealed/inputs.json',
                         '--parent-snapshot', '/receipt/parent-before.json', '--tls-cert', '/tmp/test/cert.pem',
                         '--tls-key', '/tmp/test/key.pem', '--only', 'late-cache-off', '--case', 'after-end-before-gam'])

    def test_complete_cohort_is_not_accidentally_reduced_to_diagnostic(self):
        args = argparse.Namespace(engine='chromium', inputs=Path('/sealed/inputs.json'), only=None, case=None)
        command = driver_command(args, Path('/receipt'), Path('/tmp/cert'), Path('/tmp/key'))
        self.assertNotIn('--only', command)
        self.assertNotIn('--case', command)


if __name__ == '__main__':
    unittest.main()
