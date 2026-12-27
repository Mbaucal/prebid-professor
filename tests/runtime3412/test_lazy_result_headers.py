"""Pure receipt-binding controls; these do not represent browser evidence."""
import copy
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('runtime3412_lazy_verifier', ROOT / 'scripts/verify-runtime3412-lazy.py')
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)


class LifecycleHeaderControls(unittest.TestCase):
    def setUp(self):
        self.admission = {'artifactSourceHead': 'a' * 40, 'runtimeSha256': 'b' * 64}
        self.artifacts = [{'key': 'lazy-off', 'mode': 'off'}]
        # The minimum ordinary parser fixture keeps the complete inventory and
        # existing native-row gates intact; only one binding changes per test.
        self.result = {
            'kind': 'runtime3412-original-zip-lazy-lifecycle', 'engine': 'chromium',
            'sourceHead': self.admission['artifactSourceHead'], 'runtimeSha256': self.admission['runtimeSha256'],
            'completed': True, 'status': 'PASS',
            'admission': copy.deepcopy(self.admission), 'admissionAfter': copy.deepcopy(self.admission),
            'rows': [{'key': 'lazy-off', 'program': program, 'case': case,
                      'engine': 'chromium', 'status': 'PASS', 'checks': [{'passed': True}],
                      'pageErrors': [], 'final': {'errors': []}, 'checkpoints': {'initial': {}},
                      'wire': [{'entries': [{'wirePath': '/synthetic/CustomPeer'}]}]}
                     for program in ('ads.js', 'ads.min.js') for case in ('offscreen', 'refresh')],
        }

    def validate(self):
        verifier.validate(self.result, self.artifacts, self.admission)

    def test_matching_headers_and_existing_scope_pass(self):
        self.validate()

    def test_foreign_source_rejected(self):
        self.result['sourceHead'] = 'c' * 40
        with self.assertRaisesRegex(AssertionError, 'source header differs'):
            self.validate()

    def test_missing_source_rejected(self):
        del self.result['sourceHead']
        with self.assertRaisesRegex(AssertionError, 'source header differs'):
            self.validate()

    def test_foreign_runtime_rejected(self):
        self.result['runtimeSha256'] = 'd' * 64
        with self.assertRaisesRegex(AssertionError, 'runtime header differs'):
            self.validate()

    def test_missing_runtime_rejected(self):
        del self.result['runtimeSha256']
        with self.assertRaisesRegex(AssertionError, 'runtime header differs'):
            self.validate()

    def test_coherently_changed_source_is_not_its_own_witness(self):
        self.result['sourceHead'] = 'c' * 40
        for field in ('admission', 'admissionAfter'):
            self.result[field]['artifactSourceHead'] = 'c' * 40
        with self.assertRaisesRegex(AssertionError, 'source header differs'):
            self.validate()

    def test_coherently_changed_runtime_is_not_its_own_witness(self):
        self.result['runtimeSha256'] = 'd' * 64
        for field in ('admission', 'admissionAfter'):
            self.result[field]['runtimeSha256'] = 'd' * 64
        with self.assertRaisesRegex(AssertionError, 'runtime header differs'):
            self.validate()

    def test_resilience_cannot_be_relabeled_supported(self):
        self.result['kind'] = 'runtime3412-missing-io-wrapper-resilience'
        with self.assertRaisesRegex(AssertionError, 'result scope differs'):
            self.validate()

    def test_wrong_row_engine_stays_rejected(self):
        self.result['rows'][0]['engine'] = 'firefox'
        with self.assertRaisesRegex(AssertionError, 'row engine differs'):
            self.validate()


if __name__ == '__main__':
    unittest.main()
