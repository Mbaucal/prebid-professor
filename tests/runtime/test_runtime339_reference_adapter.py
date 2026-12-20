"""Exercise the real launch adapter without running captured publisher programs."""
import ast
import os
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'tests/support/runtime339-reference-adapter.py'
LEGACY_SOURCE = ROOT / 'scripts/verify-runtime339-legacy.py'


def launch_adapter(engine, browser_type, source=SOURCE):
    # Execute the source definitions, rather than a copied launch policy. The
    # adapter's top-level CLI/runpy code must not execute in this unit harness.
    tree = ast.parse(source.read_text(), filename=str(source))
    definitions = [node for node in ast.walk(tree)
                   if isinstance(node, ast.ClassDef) and node.name in ('SafeBrowser', 'Kind')]
    assert len(definitions) == 2
    namespace = {'a': SimpleNamespace(browser=engine), 'engine': engine, 'os': os}
    exec(compile(ast.Module(body=definitions, type_ignores=[]), str(source), 'exec'), namespace)
    return namespace['Kind'](browser_type)


class BrowserType:
    def __init__(self, reject_explicit=False):
        self.calls = []
        self.reject_explicit = reject_explicit
        self.browser = object()

    def launch(self, **kwargs):
        self.calls.append(kwargs)
        if self.reject_explicit and 'executable_path' in kwargs:
            raise OSError('Explicit browser path cannot be launched')
        return self.browser


class ChromiumLaunch(unittest.TestCase):
    source = SOURCE

    def adapter(self, engine, browser_type):
        return launch_adapter(engine, browser_type, self.source)

    def test_missing_and_none_allow_pinned_browser_discovery(self):
        for arguments in ({}, {'executable_path': None}):
            with self.subTest(arguments=arguments):
                browser_type = BrowserType()
                wrapped = self.adapter('chromium', browser_type).launch(headless=True, **arguments)
                self.assertIs(wrapped.browser, browser_type.browser)
                self.assertEqual(browser_type.calls, [{'headless': True}])

    def test_empty_env_and_inherited_empty_path_allow_pinned_discovery(self):
        for value in ('', '.', Path('')):
            with self.subTest(value=value), patch.dict(os.environ, {'CHROMIUM_PATH': ''}):
                browser_type = BrowserType()
                arguments = {'headless': True, 'args': ['--disable-dev-shm-usage'],
                             'ignore_default_args': ['--enable-automation']}
                self.adapter('chromium', browser_type).launch(executable_path=value, **arguments)
                self.assertEqual(browser_type.calls, [arguments])

    def test_inherited_empty_path_without_environment_uses_pinned_discovery(self):
        with patch.dict(os.environ):
            os.environ.pop('CHROMIUM_PATH', None)
            browser_type = BrowserType()
            self.adapter('chromium', browser_type).launch(executable_path=Path(''))
            self.assertEqual(browser_type.calls, [{}])

    def test_nonempty_environment_keeps_explicit_dot_invalid(self):
        for value in ('.', '/tmp/chromium', '/missing/chromium', ' '):
            with self.subTest(environment=value), patch.dict(os.environ, {'CHROMIUM_PATH': value}):
                browser_type = BrowserType(reject_explicit=True)
                with self.assertRaisesRegex(OSError, 'Explicit browser path cannot be launched'):
                    self.adapter('chromium', browser_type).launch(executable_path='.')
                self.assertEqual(browser_type.calls, [{'executable_path': '.'}])

    def test_valid_explicit_browser_path_is_preserved(self):
        for value in ('/tmp/chromium', Path('/opt/browser/chromium')):
            with self.subTest(value=value):
                browser_type = BrowserType()
                self.adapter('chromium', browser_type).launch(executable_path=value, headless=True)
                self.assertEqual(browser_type.calls, [{'executable_path': value, 'headless': True}])

    def test_nonempty_invalid_paths_still_fail_without_fallback(self):
        for value in ('/missing/chromium', './missing-browser', ' ', Path('/missing/chromium')):
            with self.subTest(value=value):
                browser_type = BrowserType(reject_explicit=True)
                with self.assertRaisesRegex(OSError, 'Explicit browser path cannot be launched'):
                    self.adapter('chromium', browser_type).launch(executable_path=value)
                self.assertEqual(browser_type.calls, [{'executable_path': value}])

    def test_other_engine_launch_contract_is_unchanged(self):
        for engine in ('firefox', 'webkit'):
            with self.subTest(engine=engine):
                browser_type = BrowserType(reject_explicit=True)
                self.adapter(engine, browser_type).launch(
                    executable_path='/tmp/chromium', args=['--disable-gpu'],
                    ignore_default_args=['--enable-automation'], headless=True)
                self.assertEqual(browser_type.calls, [{'headless': True}])


class LegacyChromiumLaunch(ChromiumLaunch):
    source = LEGACY_SOURCE


if __name__ == '__main__':
    unittest.main()
