import tempfile
import unittest
from pathlib import Path

from policy_qualification import helper_inventory


class HelperInventoryTests(unittest.TestCase):
    def test_modern_mjs_bytes_are_in_the_complete_inventory(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            paths = ['scripts/check-runtime341-native-qualification.py',
                     'scripts/seal-runtime341-native.py',
                     'scripts/verify-runtime341-bounded-native.py',
                     'tests/runtime341/neutral.py', 'tests/runtime341/observer.js',
                     'tests/runtime341/native_firefox_activity.mjs']
            for name in paths:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text('original\n')
            before = helper_inventory(root)
            self.assertEqual(set(before), set(paths))
            (root / paths[-1]).write_text('changed\n')
            after = helper_inventory(root)
            self.assertNotEqual(before[paths[-1]], after[paths[-1]])
            self.assertEqual({k: v for k, v in before.items() if k != paths[-1]},
                             {k: v for k, v in after.items() if k != paths[-1]})


if __name__ == '__main__':
    unittest.main()
