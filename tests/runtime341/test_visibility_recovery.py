import copy
import json
import tempfile
import unittest
from pathlib import Path

from artifact_attestation import AttestationError, sha256
from visibility_qualification import (
    BASELINE_SHA, RECOVERY_BASELINE_SHA, RECOVERY_SOURCE_HEAD,
    RECOVERY_FIXTURES_SHA, RECOVERY_FUNCTIONS, RECOVERY_SLOT_FILTERS,
    _initial_policy_baseline, _policy_function, _recovered_baseline,
    _recovered_baseline_inputs,
)


class RecoveredBaselineTests(unittest.TestCase):
    def test_exact_complete_function_window_rejects_missing_duplicate_and_changed_body(self):
        body = b'function example() { return true; }'
        pin = {'name': 'example', 'header': 'function example() {',
               'bytes': len(body), 'sha256': sha256(body)}
        self.assertEqual(_policy_function(b'prefix\n' + body + b'\nsuffix', pin), body)
        for raw in [b'', body + body, body.replace(b'true', b'null'), body[:-1]]:
            with self.subTest(raw=raw), self.assertRaises(AttestationError):
                _policy_function(raw, pin)

    def test_unknown_receipt_bytes_are_never_an_implicit_recovery_exception(self):
        self.assertNotEqual(BASELINE_SHA, RECOVERY_BASELINE_SHA)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'comparison.json'
            path.write_text(json.dumps({'kind': 'runtime341-recovered-original-initial-policy'}))
            with self.assertRaises(AttestationError):
                _initial_policy_baseline(path, '4' * 64)

    def test_recovery_cannot_claim_recreated_legacy_bytes(self):
        baseline = {'schemaVersion': 1, 'kind': 'runtime341-recovered-original-initial-policy',
                    'recovery': {'lostComparisonSha256': BASELINE_SHA,
                                 'lostComparisonAvailable': False, 'oldBytesRecreated': False,
                                 'reason': 'execution-environment-filesystem-rollback'},
                    'actualArchived3401': {}, 'source': {}, 'fixture': {},
                    'criticalFunctionPins': RECOVERY_FUNCTIONS,
                    'initialSlotFilterPins': RECOVERY_SLOT_FILTERS,
                    'comparedOriginalKeys': ['off-refresh', 'off-sticky-global-off'],
                    'comparison': 'exact-pinned-function-body-bytes-with-explicit-Sticky-specialization',
                    'native3401ExecutionClaimed': False, 'policy': '', 'limits': []}
        for old_available, recreated in [(True, False), (False, True), (1, 0)]:
            altered = copy.deepcopy(baseline)
            altered['recovery'].update(lostComparisonAvailable=old_available, oldBytesRecreated=recreated)
            with self.subTest(old_available=old_available, recreated=recreated), \
                    self.assertRaisesRegex(AttestationError, 'impersonated legacy'):
                _recovered_baseline(altered)

    def test_recovery_cannot_adopt_another_source_or_fixture(self):
        baseline = {'source': {'runtimeId': 'ad-runtime-3.41.0', 'version': '3.41.0',
                              'runtimeSha256': '4' * 64, 'sourceHead': RECOVERY_SOURCE_HEAD},
                    'fixture': {'path': '/genuine/fixtures.json', 'sha256': RECOVERY_FIXTURES_SHA}}
        source = {'sourceHead': RECOVERY_SOURCE_HEAD, 'runtimeSha256': '4' * 64,
                  'pin': {'runtimeId': 'ad-runtime-3.41.0', 'runtimeVersion': '3.41.0'}}
        inputs = {'source': source, 'fixturesPath': '/genuine/fixtures.json',
                  'fixturesSha256': RECOVERY_FIXTURES_SHA, 'artifacts': []}
        for change in ['sourceHead', 'runtimeSha256', 'fixturesSha256', 'fixturesPath']:
            altered = copy.deepcopy(inputs)
            if change == 'sourceHead':
                altered['source'][change] = '2' * 40
            elif change == 'runtimeSha256':
                altered['source'][change] = '2' * 64
            else:
                altered[change] = '/foreign/fixtures.json' if change == 'fixturesPath' else '2' * 64
            with self.subTest(change=change), self.assertRaisesRegex(AttestationError, 'not bound'):
                _recovered_baseline_inputs(baseline, altered)


if __name__ == '__main__':
    unittest.main()
