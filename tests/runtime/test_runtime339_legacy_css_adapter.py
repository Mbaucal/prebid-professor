"""The 339 parser precondition must not alter frozen geometry/consent code."""
import importlib.util
import inspect
import json
from pathlib import Path
import textwrap
import unittest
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
    def test_only_the_native_parser_precondition_differs_from_frozen_open(self):
        selected = adapter.templates_class(legacy, 'firefox')
        old = textwrap.dedent(inspect.getsource(legacy.Templates.open))
        expected = old.replace("check(style.evaluate('e=>e.sheet.cssRules.length')==4207,'Original CSS is incomplete')", 'self.css_parser.validate(browser,style)')
        self.assertNotEqual(old, expected)
        self.assertEqual(textwrap.dedent(inspect.getsource(selected.open)), expected)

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
