"""Strict controls for unsupported-native resilience, never native acceptance."""
import copy
import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'runtime341'))

from lazy_lifecycle_native import cases, resilience_cases
from missing_io_resilience import DISPOSITION, GPT_URL, KIND, MESSAGES, validate_errors, validate_handoffs, validate_result


class MissingIoTests(unittest.TestCase):
    def setUp(self):
        self.engine = 'chromium'
        self.observation = {'capabilityAtInit': 'undefined', 'errors': [{
            'kind': 'unhandledrejection', 'name': 'InputError', 'message': MESSAGES[self.engine],
            'stack': 'Error: ' + MESSAGES[self.engine] + '\n at EW (' + GPT_URL + ':23:2459)'}]}
        self.page_errors = ['EW']
        self.page_details = [{'name': 'InputError', 'message': 'EW', 'stack': ''}]
        self.observer_errors = ['InputError: ' + MESSAGES[self.engine]]

    def verify(self):
        validate_errors(self.engine, self.observation, self.page_errors, self.page_details, self.observer_errors)

    def test_exact_recorded_vendor_dependency_is_accepted_only_as_resilience(self):
        self.verify()

    def test_unknown_error_message_is_rejected(self):
        self.observation['errors'][0]['message'] = 'unexpected error'
        with self.assertRaisesRegex(AssertionError, 'Unexpected native'):
            self.verify()

    def test_missing_error_stack_is_rejected(self):
        self.observation['errors'][0]['stack'] = ''
        with self.assertRaisesRegex(AssertionError, 'lacks its original stack'):
            self.verify()

    def test_wrapper_or_sdk_stack_cannot_be_classified_as_gpt_dependency(self):
        original = self.observation['errors'][0]['stack']
        for url in ['https://lazy3412.example.invalid/ads.js', 'https://lazy3412.example.invalid/prebid.js']:
            with self.subTest(url=url):
                self.observation['errors'][0]['stack'] = original + '\n at changed (' + url + ':1:1)'
                with self.assertRaisesRegex(AssertionError, 'exact pinned GPT'):
                    self.verify()

    def test_unknown_or_extra_page_errors_are_rejected(self):
        self.page_errors.append('unexplained')
        with self.assertRaisesRegex(AssertionError, 'Unexplained or missing'):
            self.verify()

    def test_real_io_present_cannot_cover_missing_io_resilience(self):
        self.observation['capabilityAtInit'] = 'function'
        with self.assertRaisesRegex(AssertionError, 'not actually absent'):
            self.verify()

    def test_unknown_observer_error_is_rejected(self):
        self.observer_errors[0] = 'unknown rejection'
        with self.assertRaisesRegex(AssertionError, 'Unknown page/observer'):
            self.verify()

    def test_protocol_presentation_is_separate_from_native_error(self):
        self.engine = 'firefox'
        self.page_errors = ['Object']
        self.page_details = [{'name': 'uncaught exception', 'message': 'Object', 'stack': 'original protocol stack'}]
        self.verify()

    def test_webkit_known_coalescing_retains_all_original_error_ledgers(self):
        self.engine = 'webkit'
        self.observation['errors'] *= 2
        for error in self.observation['errors']:
            error['message'] = MESSAGES['webkit']
        message = 'InputError: ' + MESSAGES['webkit']
        self.observer_errors = [message, message]
        self.page_errors = [message]
        self.page_details = [{'name': 'Unhandled Promise Rejection', 'message': message, 'stack': ''}]
        self.verify()

    def test_unknown_protocol_presentation_is_rejected(self):
        self.page_details[0]['name'] = 'TypeError'
        with self.assertRaisesRegex(AssertionError, 'Unknown browser protocol'):
            self.verify()

    def handoffs(self):
        paths = {'Primary': '/123/site/Primary', 'Peer': '/123/site/Peer'}
        slots = [{'nativeId': name, 'path': path} for name, path in {**paths, 'Overlay': '/123/site/Overlay'}.items()]
        row = {'final': {'positions': slots[:2], 'gamCalls': [{'slots': slots, 'returned': True, 'error': None}]},
               'wire': [{'pathEncoding': 'literal', 'entries': [{'wireId': slot['nativeId'], 'wirePath': slot['path']} for slot in slots]}]}
        return row, set(slot['path'] for slot in slots), paths

    def test_configured_special_handoffs_do_not_change_healthy_initial_counts(self):
        validate_handoffs(*self.handoffs())

    def test_duplicate_native_handoff_is_rejected(self):
        row, allowed, roles = self.handoffs()
        row['final']['gamCalls'].append(copy.deepcopy(row['final']['gamCalls'][0]))
        with self.assertRaisesRegex(AssertionError, 'Repeated native'):
            validate_handoffs(row, allowed, roles)

    def test_unconfigured_special_path_is_rejected(self):
        row, allowed, roles = self.handoffs()
        row['final']['gamCalls'][0]['slots'][-1]['path'] = '/123/site/Unconfigured'
        with self.assertRaisesRegex(AssertionError, 'Unconfigured GAM'):
            validate_handoffs(row, allowed, roles)

    def test_native_supported_and_resilience_inventories_are_disjoint(self):
        native, resilience = [], []
        for mode in ['on', 'off-extended', 'off']:
            artifact = {'mode': mode}
            self.assertFalse(set(cases(artifact)) & set(resilience_cases(artifact)))
            native += [(mode, program, case) for program in ['ads.js', 'ads.min.js'] for case in cases(artifact)]
            resilience += [(mode, program, case) for program in ['ads.js', 'ads.min.js'] for case in resilience_cases(artifact)]
        self.assertEqual(len(native), 22)
        self.assertEqual(len(resilience), 6)

    def test_resilience_receipt_cannot_claim_native_pass(self):
        value = {'kind': 'runtime3412-original-zip-lazy-lifecycle', 'completed': True, 'status': 'PASS', 'nativeAcceptance': True}
        with self.assertRaisesRegex(AssertionError, 'Foreign or incomplete'):
            validate_result(value, [], {}, resilience_cases)

    def test_top_source_header_cannot_be_relabelled(self):
        admission = {'artifactSourceHead': 'a' * 40, 'runtimeSha256': 'b' * 64}
        original = {'kind': KIND, 'status': DISPOSITION, 'completed': True, 'nativeAcceptance': False,
                    'sourceHead': admission['artifactSourceHead'], 'runtimeSha256': admission['runtimeSha256']}
        for field in ['sourceHead', 'runtimeSha256']:
            with self.subTest(field=field):
                value = copy.deepcopy(original)
                value[field] = '0' * len(value[field])
                with self.assertRaisesRegex(AssertionError, 'source header differs'):
                    validate_result(value, [], admission, resilience_cases)


if __name__ == '__main__':
    unittest.main()
