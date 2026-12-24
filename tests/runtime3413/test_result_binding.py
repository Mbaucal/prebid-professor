"""Receipt tamper controls only; these are not browser evidence."""
import copy
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('runtime3413_lazy_verifier', ROOT / 'scripts/verify-runtime3413-lazy.py')
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)
from native_admission import validate_result_scope, validate_binding


class ResultBindingTests(unittest.TestCase):
    def setUp(self):
        self.admission = {'artifactSourceHead': 'a' * 40, 'runtimeSha256': 'b' * 64}
        self.artifacts = [{'key': 'lazy-off', 'mode': 'off', 'scenario': 'lazy-lifecycle', 'projection': 'gam-only',
                           'zipSha256': 'c' * 64, 'files': {p: {'sha256': 'd' * 64} for p in ('ads.js', 'ads.min.js')}}]
        rows = []
        for program in ('ads.js', 'ads.min.js'):
            for case in verifier.lazy.cases(self.artifacts[0]):
                rows.append({'key': 'lazy-off', 'program': program, 'case': case, 'mode': 'off', 'projection': 'gam-only',
                    'zipSha256': 'c' * 64, 'engine': 'chromium', 'status': 'PASS', 'checks': [{'passed': True}],
                    'pageErrors': [], 'final': {'errors': [], 'gamCalls': [{'returned': True, 'error': None,
                        'slots': [{'nativeId': 'publisher-peer'}]}], 'calls': [], 'auctions': [], 'prebidVersion': None},
                    'resources': [{'kind': 'wrapper', 'member': program, 'sha256': 'd' * 64}],
                    'bidderRequests': [], 'checkpoints': {'fixture': {}},
                    'wire': [{'entries': [{'wireId': 'publisher-peer', 'wirePath': '/synthetic/CustomPeer'}]}]})
        self.result = {'kind': 'runtime3413-original-zip-lazy-lifecycle', 'engine': 'chromium',
            'sourceHead': self.admission['artifactSourceHead'], 'runtimeSha256': self.admission['runtimeSha256'],
            'completed': True, 'status': 'PASS', 'admission': copy.deepcopy(self.admission),
            'admissionAfter': copy.deepcopy(self.admission), 'rows': rows}

    def validate(self):
        verifier.validate(self.result, self.artifacts, self.admission)

    def test_complete_bound_reader_fixture(self):
        self.validate()

    def test_coherent_receipt_cannot_witness_its_own_foreign_source(self):
        self.result['sourceHead'] = 'e' * 40
        for key in ('admission', 'admissionAfter'):
            self.result[key]['artifactSourceHead'] = 'e' * 40
        with self.assertRaisesRegex(AssertionError, 'source header'):
            self.validate()

    def test_foreign_runtime_or_changed_harness_is_rejected(self):
        for mutation in ('runtime', 'harness'):
            result = copy.deepcopy(self.result)
            if mutation == 'runtime':
                result['runtimeSha256'] = 'e' * 64
            else:
                result['admissionAfter']['files'] = {}
            with self.assertRaises(AssertionError):
                verifier.validate(result, self.artifacts, self.admission)

    def test_ordinary_off_cannot_omit_redraw_width_or_cmp_cases(self):
        for case in ('redraw', 'zero-at-entry', 'initial-zero', 'consent-recovery'):
            result = copy.deepcopy(self.result)
            result['rows'] = [row for row in result['rows'] if row['case'] != case]
            with self.assertRaisesRegex(AssertionError, 'Missing/duplicate'):
                verifier.validate(result, self.artifacts, self.admission)

    def test_duplicate_program_case_or_engine_is_rejected(self):
        for mutation in ('duplicate', 'engine'):
            result = copy.deepcopy(self.result)
            if mutation == 'duplicate':
                result['rows'].append(copy.deepcopy(result['rows'][0]))
            else:
                result['rows'][0]['engine'] = 'webkit'
            with self.assertRaises(AssertionError):
                verifier.validate(result, self.artifacts, self.admission)

    def test_foreign_zip_or_executed_program_is_rejected(self):
        for mutation in ('zip', 'program'):
            result = copy.deepcopy(self.result)
            if mutation == 'zip':
                result['rows'][0]['zipSha256'] = 'e' * 64
            else:
                result['rows'][0]['resources'][0]['sha256'] = 'e' * 64
            with self.assertRaises(AssertionError):
                verifier.validate(result, self.artifacts, self.admission)

    def test_no_io_cannot_be_relabelled_native_acceptance(self):
        self.result['kind'] = 'runtime3413-missing-io-wrapper-resilience'
        with self.assertRaisesRegex(AssertionError, 'scope'):
            self.validate()

    def test_off_sdk_activity_and_unmatched_wire_are_rejected(self):
        for mutation in ('sdk', 'wire'):
            result = copy.deepcopy(self.result)
            if mutation == 'sdk':
                result['rows'][0]['bidderRequests'] = [{}]
            else:
                result['rows'][0]['wire'][0]['entries'].append({'wireId': 'retired', 'wirePath': '/synthetic/CustomPeer'})
            with self.assertRaises(AssertionError):
                verifier.validate(result, self.artifacts, self.admission)

    def test_supported_inventory_is_exactly44_native_rows_per_engine(self):
        from native_admission import required_artifacts
        rows = [{'key': key, 'mode': role[0], 'scenario': role[2]} for key, role in required_artifacts().items()]
        self.assertEqual(sum(len(verifier.lazy.cases(row)) * 2 for row in rows if verifier.lazy.selected(row)), 44)
        self.assertEqual(sum(len(verifier.lazy.resilience_cases(row)) * 2 for row in rows), 6)


if __name__ == '__main__':
    unittest.main()
