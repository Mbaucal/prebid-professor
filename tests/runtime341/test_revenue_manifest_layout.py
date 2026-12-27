import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from artifact_attestation import AttestationError
from revenue_qualification import _on_manifest_paths, qualify_runtime341_revenue


class RevenueManifestLayoutTests(unittest.TestCase):
    def test_historical_default_and_explicit_unified_counts_are_separate(self):
        self.assertEqual(len(_on_manifest_paths(['public', 'supplemental'], 'legacy-split-v1')), 2)
        self.assertEqual(len(_on_manifest_paths(['whole'], 'unified-original-manifest-v1')), 1)
        for paths, layout in [(['whole'], 'legacy-split-v1'), (['a', 'b'], 'unified-original-manifest-v1'),
                              ([], 'unified-original-manifest-v1'), (['a'], 'unknown'),
                              (['a'], True), ([True], 'unified-original-manifest-v1')]:
            with self.subTest(paths=paths, layout=layout), self.assertRaises(AttestationError):
                _on_manifest_paths(paths, layout)

    def test_canonical_aliases_cannot_impersonate_two_original_manifests(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'whole.json'
            with self.assertRaisesRegex(AttestationError, 'duplicated aliases'):
                _on_manifest_paths([path, path.parent / '.' / path.name], 'legacy-split-v1')

    def test_unified_layout_still_requires_every_material_native_original(self):
        source = {'pin': {'runtimeId': 'ad-runtime-3.41.0', 'runtimeVersion': '3.41.0'},
                  'runtimeSha256': '4' * 64, 'sourceHead': 'a' * 40, 'sourceRoot': '/constructed',
                  'sourceCommit': 'b' * 40, 'componentCount': 455, 'proofs': {}}
        fixture = {'source': source, 'fixturesSha256': 'c' * 64, 'artifacts': []}
        with patch('revenue_qualification.attest_fixtures', return_value=fixture), \
                self.assertRaisesRegex(AttestationError, 'required genuine active native originals missing'):
            qualify_runtime341_revenue(['whole'], [], '4' * 64, harness_root='/unused',
                harness_head='a' * 40, helper_root='/unused', helper_head='a' * 40,
                original_manifest_layout='unified-original-manifest-v1')

    def test_two_byte_identical_manifest_copies_are_not_a_historical_split(self):
        fixture = {'source': {}, 'fixturesSha256': 'c' * 64, 'artifacts': []}
        with patch('revenue_qualification.attest_fixtures', return_value=fixture), \
                self.assertRaisesRegex(AttestationError, 'identical copies'):
            qualify_runtime341_revenue(['one', 'two'], [], '4' * 64, harness_root='/unused',
                harness_head='a' * 40, helper_root='/unused', helper_head='a' * 40)


if __name__ == '__main__':
    unittest.main()
