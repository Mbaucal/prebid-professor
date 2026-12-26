"""Controller controls only; no browser, GPT/SDK substitute or release proof."""
import unittest
from late_startup_precondition import settle_initial_native


def ready():
    return {'gptReady': True, 'gptObserverReady': True, 'sdkObserverReady': True,
            'sdkStatus': 'ready', 'sdkRequests': 1, 'consentReady': True, 'cacheStatus': 'active',
            'auctions': 1, 'calls': 1, 'ends': 1, 'gamCalls': 1, 'wireRequests': 1, 'errors': 0}


class SetupControls(unittest.TestCase):
    def run_setup(self, read, polls=500):
        self.virtual, self.real, self.steps = 0, 0, []
        def advance(milliseconds):
            self.virtual += milliseconds
            self.steps.append(milliseconds)
        def settle(milliseconds):
            self.real += milliseconds
        return settle_initial_native(lambda: read(self.virtual, self.real), advance, settle, polls=polls)

    def test_ready_setup_keeps_the_complete_original_five_second_window(self):
        result = self.run_setup(lambda _v, _r: ready())
        self.assertEqual(self.virtual, 5000)
        self.assertEqual(self.steps, [50] * 100)
        self.assertEqual(result['gptVirtualMs'], 0)
        self.assertEqual(result['initialWindowMs'], 5000)
        self.assertEqual(result['settled'], ready())

    def test_async_gpt_io_later_than_the_old_300_ms_yield_gets_its_own_barrier(self):
        def observe(_virtual, real):
            value = ready()
            if real < 700:
                value.update(gptReady=False, gptObserverReady=False, sdkObserverReady=False,
                             sdkStatus='idle', sdkRequests=0, cacheStatus='waiting-prebid',
                             auctions=0, calls=0, ends=0, gamCalls=0, wireRequests=0)
            return value
        result = self.run_setup(observe)
        self.assertEqual(result['gptPolls'], 71)
        self.assertEqual(result['gptVirtualMs'], 700)
        self.assertEqual(self.virtual, 5700)
        self.assertEqual(result['initialWindowMs'], 5000)

    def test_real_native_completion_can_settle_after_the_initial_window_while_clock_is_paused(self):
        def observe(_virtual, real):
            value = ready()
            if real < 1300:
                value.update(sdkObserverReady=False, sdkStatus='loading', cacheStatus='waiting-prebid',
                             ends=0, gamCalls=0, wireRequests=0)
            return value
        result = self.run_setup(observe)
        self.assertEqual(self.virtual, 5000)
        self.assertEqual(result['completionPolls'], 31)

    def test_missing_native_gpt_fails_and_cannot_advance_into_the_refresh_period(self):
        with self.assertRaisesRegex(AssertionError, 'Native GPT setup'):
            self.run_setup(lambda _v, _r: {**ready(), 'gptReady': False})
        self.assertEqual(self.virtual, 2000)
        self.assertEqual(self.real, 5000)

    def test_observer_flags_are_not_substitutes_for_the_real_native_api(self):
        with self.assertRaisesRegex(AssertionError, 'Native GPT setup'):
            self.run_setup(lambda _v, _r: {**ready(), 'gptReady': 'true'}, polls=2)

    def test_native_sdk_cache_consent_end_and_handoff_fail_closed_independently(self):
        for field, value in [('sdkObserverReady', False), ('sdkStatus', 'idle'), ('sdkRequests', 0),
                             ('consentReady', False), ('cacheStatus', 'waiting-prebid'),
                             ('auctions', 0), ('calls', 0), ('ends', 0), ('gamCalls', 0), ('wireRequests', 0)]:
            with self.subTest(field=field), self.assertRaisesRegex(AssertionError, 'initial auction/cache'):
                self.run_setup(lambda _v, _r: {**ready(), field: value}, polls=3)
            self.assertEqual(self.virtual, 5000)

    def test_repeated_initial_work_is_never_hidden_by_waiting(self):
        for field in ('auctions', 'calls', 'ends', 'gamCalls', 'wireRequests'):
            with self.subTest(field=field), self.assertRaisesRegex(AssertionError, 'Repeated native initial'):
                self.run_setup(lambda virtual, _r: {**ready(), field: 2 if virtual >= 100 else 1})
            self.assertEqual(self.virtual, 100)

    def test_native_errors_and_invalid_counters_never_become_ready(self):
        for change in [{'errors': 1}, {'auctions': True}, {'calls': -1}, {'wireRequests': '1'}]:
            with self.subTest(change=change), self.assertRaises(AssertionError):
                self.run_setup(lambda _v, _r: {**ready(), **change})

    def test_the_setup_poll_budget_cannot_be_made_unbounded(self):
        for budget in (0, 501, True, 1.5):
            with self.subTest(budget=budget), self.assertRaises(ValueError):
                self.run_setup(lambda _v, _r: ready(), polls=budget)


if __name__ == '__main__':
    unittest.main()
