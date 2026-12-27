"""339 parser/trace diagnostics must preserve frozen geometry/consent/timing code."""
import contextlib
import importlib.util
import io
import inspect
import json
from pathlib import Path
import textwrap
import unittest
from unittest import mock
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


adapter = load('css339_test', ROOT / 'tests/support/runtime339-legacy-css-adapter.py')
legacy = load('legacy339_test', ROOT / 'scripts/verify-runtime3374-novosti.py').previous
directory = ROOT / 'tests/support/novosti-original-templates3372'
initial = load('initial_branding_test', ROOT / 'tests/support/branding-initial3373.py')


class CapturedCssTests(unittest.TestCase):
    def test_only_native_parser_guard_and_read_only_trace_differ_from_frozen_open(self):
        selected = adapter.templates_class(legacy, 'firefox')
        old = textwrap.dedent(inspect.getsource(legacy.Templates.open))
        expected = old.replace("check(style.evaluate('e=>e.sheet.cssRules.length')==4207,'Original CSS is incomplete')", 'self.css_parser.validate(browser,style)')
        self.assertNotEqual(old, expected)
        actual = textwrap.dedent(inspect.getsource(selected.open))
        observed_stages = []
        retained = []
        for line in actual.splitlines(keepends=True):
            if line.strip() == 'self.open_trace, self.open_trace_page = [], page':
                continue
            if line.strip().startswith('self.capture_branding_stage('):
                observed_stages.append(line.strip())
                continue
            retained.append(line)
        self.assertEqual(observed_stages, [
            "self.capture_branding_stage(page,'before-wrapper')",
            "self.capture_branding_stage(page,'after-wrapper-advance')",
            "self.capture_branding_stage(page,'after-publisher-resize-advance')",
            "self.capture_branding_stage(page,'before-cmp-response')",
            "self.capture_branding_stage(page,'after-cmp-checkpoint')",
        ])
        self.assertEqual(''.join(retained), expected)

    def test_exact_captured_css_identity_is_required(self):
        selected = adapter.templates_class(legacy, 'firefox')(directory)
        css = selected.css
        self.assertEqual(selected.css_parser.fingerprint({'cssText': css, 'ruleCount': 4215})['ruleCount'], 4215)
        for changed in [css[:-1], css + ' ', css.replace('display:flex', 'display:none', 1)]:
            with self.assertRaisesRegex(AssertionError, 'CSS text changed'):
                selected.css_parser.fingerprint({'cssText': changed, 'ruleCount': 4215})
        manifest = json.loads((directory / 'manifest.json').read_text())
        with self.assertRaisesRegex(AssertionError, 'Loaded CSS differs'):
            adapter.NativeCssBaseline(directory, manifest, css + ' ', 'firefox')

    def test_frozen_function_drift_is_rejected(self):
        class DifferentTemplates:
            def open(self):
                return None
        class Changed:
            Templates = DifferentTemplates
        with self.assertRaisesRegex(AssertionError, 'Frozen captured-template open function changed'):
            adapter.templates_class(Changed, 'firefox')

    def test_injected_sheet_must_match_the_same_native_engine_baseline(self):
        selected = adapter.templates_class(legacy, 'firefox')(directory)
        controller = selected.css_parser
        controller.proof = {'browserVersion': '153.0', 'ruleCount': 4215}
        browser = SimpleNamespace(version='153.0')
        style = SimpleNamespace(evaluate=lambda expression: {'cssText': selected.css, 'ruleCount': 4215})
        controller.validate(browser, style)
        wrong = SimpleNamespace(evaluate=lambda expression: {'cssText': selected.css, 'ruleCount': 4207})
        with self.assertRaisesRegex(AssertionError, 'native parse differs'):
            controller.validate(browser, wrong)
        with self.assertRaisesRegex(AssertionError, 'baseline browser changed'):
            controller.validate(SimpleNamespace(version='154.0'), style)


class BrandingStageTraceControls(unittest.TestCase):
    def selected(self):
        selected = adapter.templates_class(legacy, 'chromium')(directory)
        selected.branding_trace_enabled = True
        return selected

    def test_missing_request_and_initial_opacity_are_retained_as_diagnostics(self):
        selected = self.selected()
        missing = {'fixture': {'slotCount': 0, 'requestCount': 0},
                   'branding': [{'code': 'Branding_Left', 'physical': [{'style': {'opacity': '0'}}],
                                 'recovery': {'candidates': [{'reason': 'hidden-parent', 'ownedMinWidth': True}]}}]}
        ready = {'fixture': {'slotCount': 2, 'requestCount': 2}}
        states = iter([missing, ready])
        page = SimpleNamespace(evaluate=lambda expression: next(states))
        selected.open_trace_page = page
        selected.capture_branding_stage(page, 'before-cmp-response')
        selected.capture_branding_stage(page, 'after-cmp-checkpoint')
        trace = selected.branding_trace(page)
        self.assertEqual([row['stage'] for row in trace], ['before-cmp-response', 'after-cmp-checkpoint'])
        self.assertIs(trace[0]['state'], missing)
        self.assertEqual(trace[0]['state']['fixture']['requestCount'], 0)
        self.assertEqual(trace[0]['state']['branding'][0]['physical'][0]['style']['opacity'], '0')
        self.assertEqual(trace[0]['state']['branding'][0]['recovery']['candidates'][0]['reason'], 'hidden-parent')
        self.assertIs(trace[1]['state'], ready)
        self.assertTrue(all(row['explicitClockAdvanceMs'] == 0 for row in trace))
        self.assertTrue(all('passed' not in row for row in trace), 'Diagnostics must not manufacture a verdict')

    def test_trace_errors_do_not_replace_the_original_geometry_assertion(self):
        selected = self.selected()
        def fail(_expression):
            raise RuntimeError('diagnostic unavailable')
        page = SimpleNamespace(evaluate=fail)
        selected.open_trace_page = page
        selected.capture_branding_stage(page, 'branding-assertion-failed')
        self.assertEqual(selected.branding_trace(page), [
            {'stage': 'branding-assertion-failed', 'explicitClockAdvanceMs': 0,
             'diagnosticError': 'diagnostic unavailable'}])

    def test_stale_page_cannot_reuse_another_cases_trace(self):
        selected = self.selected()
        page = SimpleNamespace(evaluate=lambda _: self.fail('No stale-page read'))
        selected.open_trace_page = object()
        selected.capture_branding_stage(page, 'before-wrapper')
        self.assertEqual(selected.branding_trace(page), [])
        self.assertEqual(selected.open_trace, [])

    def test_trace_is_opt_in_for_branding_and_does_not_read_other_scenarios(self):
        selected = adapter.templates_class(legacy, 'chromium')(directory)
        page = SimpleNamespace(evaluate=lambda _: self.fail('No diagnostic IPC outside Branding matrix'))
        selected.open_trace_page = page
        selected.capture_branding_stage(page, 'before-wrapper')
        self.assertFalse(selected.branding_trace_enabled)
        self.assertEqual(selected.branding_trace(page), [])

    def matrix_row(self, missing):
        class TraceTemplates:
            rows = {'long-article': {}}
            branding_trace_enabled = False
            def __init__(self):
                self.trace, self.closed = [], False
                self.page = SimpleNamespace(evaluate=lambda source: 1230 if 'jQuery(' in source else {})
            def open(self, *args):
                for name in ['before-wrapper', 'after-wrapper-advance', 'after-publisher-resize-advance',
                             'before-cmp-response', 'after-cmp-checkpoint']:
                    self.capture_branding_stage(self.page, name)
                return SimpleNamespace(close=lambda: setattr(self, 'closed', True)), self.page, [], []
            def capture_branding_stage(self, page, stage):
                if self.branding_trace_enabled:
                    self.trace.append({'stage': stage, 'state': {'requestCount': 0 if not self.trace else 2}})
            def branding_trace(self, page):
                return list(self.trace)
        templates = TraceTemplates()
        gutter = (1899 - 1230) / 2
        left = {'width': 480, 'height': 1080, 'x': gutter - 486, 'visibleWidth': gutter - 6}
        right = {'width': 480, 'height': 1080, 'visibleWidth': gutter - 10}
        def observed(page, path=None):
            if missing:
                return None
            return left if path.endswith('/Branding_Left') else right
        with mock.patch.object(legacy, 'BRANDING', ((1899, (480, 1080)),)), \
             mock.patch.object(legacy, 'measure', observed), \
             mock.patch.object(legacy, 'clean', lambda *args: None), \
             mock.patch.object(legacy.qa, 'request_rows', lambda *args: []), \
             contextlib.redirect_stdout(io.StringIO()):
            rows = legacy.branding_matrix(object(), 'unchanged program', 'ads.min.js', templates)
        self.assertTrue(templates.closed)
        self.assertFalse(templates.branding_trace_enabled, 'Other scenario timing must keep diagnostics disabled')
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['stageTrace'][0]['state']['requestCount'], 0)
        self.assertEqual(rows[0]['stageTrace'][-1]['state']['requestCount'], 2)
        return rows[0]

    def test_later_diagnostic_readiness_cannot_waive_the_missing_branding_assertion(self):
        row = self.matrix_row(missing=True)
        self.assertFalse(row['passed'])
        self.assertEqual(row['error'], 'Mapped Branding did not request')
        self.assertEqual(row['stageTrace'][-1]['stage'], 'branding-assertion-failed')

    def test_successful_original_geometry_keeps_initial_and_final_trace_without_new_verdict(self):
        row = self.matrix_row(missing=False)
        self.assertTrue(row['passed'])
        self.assertEqual(row['stageTrace'][-1]['stage'], 'after-cmp-checkpoint')

    def test_observation_expression_has_no_native_scheduling_or_mutation_api(self):
        for forbidden in ['setTimeout', 'setInterval', 'requestAnimationFrame', 'new MutationObserver',
                          'new ResizeObserver', 'new IntersectionObserver', 'addEventListener',
                          '.prepare(', '.wake(', '.start(', '.refresh(', '.display(', '.defineSlot(',
                          '.setProperty(', '.appendChild(', '.remove(', '.scrollTo(', '__emitCmp(']:
            self.assertNotIn(forbidden, adapter.BRANDING_STAGE_STATE)
        for required in ['opacity:s.opacity', 'inlineMinWidth', 'clientWidth', 'recovery:inspect(',
                         'readiness:inspect(', 'consent:snapshot(', 'publisher:snapshot(', 'fixture:']:
            self.assertIn(required, adapter.BRANDING_STAGE_STATE)
        selected = self.selected()
        controller = inspect.getsource(selected.capture_branding_stage)
        for forbidden in ['clock', 'wait_for_timeout', 'sleep', 'advance(', '.evaluate(',
                          '.set_viewport_size(', '.add_script_tag(']:
            if forbidden == '.evaluate(':
                self.assertEqual(controller.count(forbidden), 1, 'Exactly one read, no retry/settlement loop')
            else:
                self.assertNotIn(forbidden, controller)


class InitialBrandingControls(unittest.TestCase):
    def state(self):
        return {'viewport':[1600,950],'scroll':[0,0],'visibility':'visible','gptReady':True,
                'slotCount':1,'requestCount':1,'errors':[],'forbidden':[],
                'slots':[{'id':'native-1','hostConnected':True,'wrapperCount':1,
                          'frames':[{'width':120,'height':600}]}]}

    def test_ready_owner_needs_no_io_or_virtual_clock_action(self):
        state=self.state()
        result=initial.settle_initial(lambda:state,lambda _:self.fail('No yield needed'))
        self.assertEqual(result['polls'],0)
        self.assertEqual(result['explicitClockAdvanceMs'],0)
        self.assertIs(result['initial'],state)

    def test_initial_missing_owner_is_retained_when_native_io_later_settles(self):
        missing={**self.state(),'slotCount':0,'requestCount':0,'slots':[]};yields=[]
        result=initial.settle_initial(lambda:missing if len(yields)<2 else self.state(),yields.append)
        self.assertEqual(yields,[25,25])
        self.assertIs(result['initial'],missing)
        self.assertEqual(result['last']['requestCount'],1)
        self.assertEqual(result['explicitClockAdvanceMs'],0)

    def test_missing_owned_request_or_creative_never_becomes_a_pass(self):
        for change in [{'slotCount':0,'slots':[]},{'requestCount':0},
                       {'slots':[{'id':'native-1','hostConnected':True,'wrapperCount':0,'frames':[]}]},
                       {'visibility':'hidden'},{'gptReady':False}]:
            state={**self.state(),**change};yields=[]
            with self.subTest(change=change),self.assertRaises(initial.BrandingInitialFailure)as caught:
                initial.settle_initial(lambda:state,yields.append,polls=2)
            self.assertIs(caught.exception.branding_diagnostics['initial'],state)
            self.assertEqual(yields,[25,25])

    def test_wrong_creative_size_is_not_manufactured(self):
        state=self.state();state['slots'][0]['frames'][0]['width']=90
        with self.assertRaises(initial.BrandingInitialFailure):
            initial.settle_initial(lambda:state,lambda _:None,polls=1)
        self.assertEqual(state['slots'][0]['frames'][0]['width'],90)

    def test_repeated_owned_request_or_slot_fails_immediately(self):
        for field in ['requestCount','slotCount']:
            with self.subTest(field=field),self.assertRaisesRegex(initial.BrandingInitialFailure,'repeated'):
                initial.settle_initial(lambda:{**self.state(),field:2},lambda _:self.fail('No retry'))

    def test_a_replacement_cannot_satisfy_the_first_owners_setup(self):
        first=self.state();first['slots'][0]['frames']=[];calls=[]
        second=self.state();second['slots'][0]['id']='native-2'
        with self.assertRaisesRegex(initial.BrandingInitialFailure,'replaced'):
            initial.settle_initial(lambda:first if not calls else second,calls.append)

    def test_publisher_changes_and_runtime_errors_fail_instead_of_waiting(self):
        first=self.state();first['slots'][0]['frames']=[]
        for change in [{'viewport':[1599,950]},{'scroll':[0,1]},{'errors':['native error']},{'forbidden':['Prebid']}]:
            calls=[]
            with self.subTest(change=change),self.assertRaises(initial.BrandingInitialFailure):
                initial.settle_initial(lambda:first if not calls else {**self.state(),**change},calls.append)

    def test_real_io_budget_is_bounded_and_no_clock_callback_is_accepted(self):
        missing={**self.state(),'slotCount':0,'slots':[]};calls=[]
        with self.assertRaises(initial.BrandingInitialFailure):initial.settle_initial(lambda:missing,calls.append)
        self.assertEqual(len(calls),60)
        self.assertEqual(sum(calls),1500)
        for budget in [0,61,True]:
            with self.assertRaises(ValueError):initial.settle_initial(self.state,calls.append,polls=budget)


if __name__ == '__main__':
    unittest.main()
