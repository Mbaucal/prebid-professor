"""Do not let browser/closed-launcher processes inherit parent credentials."""
import importlib.util
import sys
import unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'tests/runtime341'))
sys.path.insert(0, str(Path(__file__).parent))
spec = importlib.util.spec_from_file_location('hosted343_runner', ROOT/'scripts/run-hosted343-native.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class ClosedEnvironmentTests(unittest.TestCase):
    def test_explicit_allowlist_drops_all_credentials_and_sessions(self):
        value = {'PATH': '/usr/bin', 'HOME': '/owned-home', 'PLAYWRIGHT_BROWSERS_PATH': '/owned-cache',
                 'TEST_TRANSFER_SECRET': 'private', 'GITHUB_TOKEN': 'private', 'GH_READ_TOKEN': 'private',
                 'CLOUDFLARE_API_TOKEN': 'private', 'OTHER_SECRET': 'private', 'HTTPS_PROXY': 'private',
                 'DISPLAY': 'foreign', 'DBUS_SESSION_BUS_ADDRESS': 'foreign', 'XAUTHORITY': 'foreign',
                 'WAYLAND_DISPLAY': 'foreign', 'PYTHONDONTWRITEBYTECODE': '0'}
        actual = runner.closed_environment(value)
        self.assertEqual(actual, {'PATH': '/usr/bin', 'HOME': '/owned-home', 'PLAYWRIGHT_BROWSERS_PATH': '/owned-cache',
                                  'PYTHONDONTWRITEBYTECODE': '1'})
        self.assertEqual(value['TEST_TRANSFER_SECRET'], 'private')


if __name__ == '__main__':
    unittest.main()
