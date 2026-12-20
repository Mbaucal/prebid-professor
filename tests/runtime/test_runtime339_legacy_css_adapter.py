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


if __name__ == '__main__':
    unittest.main()
