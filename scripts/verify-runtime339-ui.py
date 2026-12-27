"""Real compiled controls, desktop/mobile; synthetic revision-aware HTTP only."""
import functools
import json
import os
import re
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / '.generated/runtime339-ui'

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(OUT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'
results = []
try:
    with sync_playwright() as playwright:
        options = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
        if os.environ.get('CHROMIUM_PATH'):
            options['executable_path'] = os.environ['CHROMIUM_PATH']
        browser = playwright.chromium.launch(**options)
        for width in (1440, 390):
            context = browser.new_context(viewport={'width': width, 'height': 1000})
            page = context.new_page()
            page.set_default_timeout(8000)
            errors, blocked, cases = [], [], []
            page.on('pageerror', lambda error: errors.append(str(error)))
            def guard(route):
                url = urlsplit(route.request.url)
                if f'{url.scheme}://{url.netloc}' != origin or url.path not in ('/', '/index.html', '/bundle.js', '/bundle.css', '/favicon.ico'):
                    blocked.append(route.request.url)
                    route.abort('blockedbyclient')
                else:
                    route.continue_()
            context.route('**/*', guard)
            layout = page.get_by_role('article', name='Container layout', exact=True)
            publisher = page.get_by_role('article', name='Publisher integration', exact=True)
            save_layout = lambda: layout.get_by_role('button', name='Save container layout', exact=True)
            save_publisher = lambda: publisher.get_by_role('button', name='Save publisher integration', exact=True)
            recovery = lambda: layout.get_by_role('checkbox', name=re.compile(r'^Recover empty ad containers'))
            fixed = lambda: layout.get_by_role('checkbox', name='Recover empty fixed parent for Article', exact=False)
            centering = lambda: layout.get_by_role('combobox', name='Centering for Article', exact=False)
            tags = lambda: publisher.get_by_role('combobox', name='Article tag values', exact=False)
            fallback = lambda: publisher.get_by_role('checkbox', name='Use tags when articleTags is missing', exact=False)
            snapshot = lambda: page.evaluate('__ui339.snapshot()')
            def record(name, screenshot=False):
                assert not errors and not blocked, (errors, blocked)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Horizontal overflow'
                if screenshot:
                    page.screenshot(path=str(OUT / f'{name}-{width}.png'), full_page=True)
                cases.append(name)
            def saved(panel, text):
                expect(panel.get_by_role('status').filter(has_text=text)).to_be_visible()
            try:
                page.goto(origin)
                expect(recovery()).to_be_checked()
                expect(tags()).to_have_value('legacy')
                expect(fallback()).not_to_be_checked()
                expect(save_layout()).to_be_disabled()
                expect(save_publisher()).to_be_disabled()
                assert snapshot()['mutations'] == []
                assert all(r['path'].startswith('/test-api/config-controls/') for r in snapshot()['requests'])
                record('defaults-endpoint-injection', True)
                cmp_choice = page.get_by_role('combobox', name='When the CMP is unavailable', exact=True)
                cmp_choice.select_option('observe')
                page.get_by_role('button', name='Save supply & consent', exact=True).click()
                expect(page.get_by_role('status').filter(has_text='Supply-chain and consent settings saved.')).to_be_visible()
                assert snapshot()['saved']['runtime-integrations']['consentLifecycle']['mode'] == 'observe'
                page.get_by_role('button', name='Refresh', exact=True).click()
                expect(cmp_choice).to_have_value('observe')
                record('consent-injected-save-reopen')
                layout.get_by_text('Optional layout rules (3 ad units)', exact=True).click()
                layout.locator('summary').filter(has_text='Article · ATF · Centering:').click()
                expect(centering()).to_have_value('inherit')
                centering().select_option('publisher-css')
                fixed().check()
                recovery().uncheck()
                expect(fixed()).to_be_checked()
                expect(fixed()).to_be_disabled()
                page.evaluate("__ui339.hold('container-layout','PUT')")
                save_layout().click()
                page.wait_for_function('__ui339hold.started')
                expect(centering()).to_be_disabled()
                page.evaluate('__ui339hold.release()')
                saved(layout, 'Container layout settings saved.')
                state = snapshot()['saved']['container-layout']
                assert state['layoutPolicies']['Article']['centering'] == 'publisher-css'
                assert state['layoutPolicies']['Article']['recoverEmptyFixedParent'] is True
                assert state['containerRecovery']['enabled'] is False
                assert snapshot()['pin']['runtimeVersion'] == '3.38.0'
                centering().scroll_into_view_if_needed()
                page.screenshot(path=str(OUT / f'layout-controls-{width}.png'))
                record('per-unit-save-master-dependency', True)
                centering().select_option('center')
                layout.get_by_role('button', name='Reload saved layout settings', exact=True).click()
                expect(centering()).to_have_value('publisher-css')
                expect(fixed()).to_be_checked()
                expect(fixed()).to_be_disabled()
                expect(save_layout()).to_be_disabled()
                recovery().check()
                expect(fixed()).to_be_enabled()
                record('layout-reopen-retains-inactive-choice')
                centering().select_option('center')
                page.evaluate("__ui339.failNext('container-layout',500)")
                save_layout().click()
                expect(layout.get_by_role('alert')).to_contain_text('Synthetic save failure')
                expect(centering()).to_have_value('center')
                expect(save_layout()).to_be_enabled()
                save_layout().click()
                saved(layout, 'Container layout settings saved.')
                layout.get_by_role('button', name='Remove rules for Article', exact=True).click()
                expect(centering()).to_have_value('inherit')
                expect(fixed()).not_to_be_checked()
                save_layout().click()
                saved(layout, 'Container layout settings saved.')
                assert snapshot()['saved']['container-layout']['layoutPolicies'] == {}
                layout.get_by_role('button', name='Remove saved layout settings', exact=True).click()
                saved(layout, 'Saved container layout settings removed.')
                assert snapshot()['saved']['container-layout'] is None
                record('layout-error-retry-reset-remove', True)
                publisher.get_by_role('checkbox', name='Enable publisher compatibility', exact=False).uncheck()
                tags().select_option('multiple')
                fallback().check()
                page.evaluate("__ui339.hold('publisher-compatibility','PUT')")
                save_publisher().click()
                page.wait_for_function('__ui339hold.started')
                expect(tags()).to_be_disabled()
                page.evaluate('__ui339hold.release()')
                saved(publisher, 'Publisher integration settings saved.')
                state = snapshot()['saved']['publisher-compatibility']
                assert state['enabled'] is False
                assert state['articleTagsMode'] == 'multiple' and state['fallbackToTags'] is True
                assert state['units']['Article']['domId'] == 'existing-article'
                tags().select_option('legacy')
                publisher.get_by_role('button', name='Reload saved integration settings', exact=True).click()
                expect(tags()).to_have_value('multiple')
                expect(fallback()).to_be_checked()
                expect(save_publisher()).to_be_disabled()
                tags().scroll_into_view_if_needed()
                page.screenshot(path=str(OUT / f'tag-controls-{width}.png'))
                record('tags-save-reopen-preserves-mappings', True)
                tags().select_option('legacy')
                page.evaluate("__ui339.failNext('publisher-compatibility',409)")
                save_publisher().click()
                expect(publisher.get_by_role('alert')).to_contain_text('Site settings or ad units changed')
                expect(tags()).to_have_value('legacy')
                assert snapshot()['saved']['publisher-compatibility']['articleTagsMode'] == 'multiple'
                publisher.get_by_role('button', name='Reload saved integration settings', exact=True).click()
                expect(tags()).to_have_value('multiple')
                publisher.get_by_role('button', name='Reset article tag settings', exact=True).click()
                expect(tags()).to_have_value('legacy')
                expect(fallback()).not_to_be_checked()
                save_publisher().click()
                saved(publisher, 'Publisher integration settings saved.')
                assert snapshot()['saved']['publisher-compatibility']['units']['Article']['domId'] == 'existing-article'
                record('tags-conflict-reload-reset', True)
                page.goto(origin + '/?invalid=1')
                expect(layout.get_by_role('status').filter(has_text='Saved layout settings need review.')).to_be_visible()
                expect(recovery()).to_be_disabled()
                layout.get_by_role('button', name='Replace layout settings with defaults', exact=True).click()
                save_layout().click()
                saved(layout, 'Container layout settings saved.')
                expect(publisher.get_by_role('status').filter(has_text='Saved integration settings need review.')).to_be_visible()
                expect(tags()).to_be_disabled()
                publisher.get_by_role('button', name='Replace integration settings with defaults', exact=True).click()
                save_publisher().click()
                saved(publisher, 'Publisher integration settings saved.')
                expect(tags()).to_have_value('legacy')
                record('invalid-saved-explicit-reset')
                page.goto(origin + '/?load-error=1')
                expect(layout.get_by_role('alert')).to_contain_text('Synthetic load failure')
                layout.get_by_role('button', name='Retry container layout settings', exact=True).click()
                expect(recovery()).to_be_checked()
                record('load-error-retry')
                page.goto(origin + '/?default=1')
                expect(recovery()).to_be_checked()
                expect(tags()).to_have_value('legacy')
                assert all(r['path'].startswith('/api/publishers/generic-fixture/') for r in snapshot()['requests'])
                record('main-default-endpoints-unchanged')
                results.append({'width': width, 'passed': True, 'cases': cases, 'pageErrors': errors, 'blockedRequests': blocked, 'liveAdRequests': 0})
            except Exception:
                page.screenshot(path=str(OUT / f'failure-{width}.png'), full_page=True)
                print(json.dumps({'width': width, 'cases': cases, 'errors': errors, 'blocked': blocked}))
                raise
            finally:
                context.close()
        browser.close()
    (OUT / 'report.json').write_text(json.dumps({'passed': True, 'scope': 'Actual compiled forms with synthetic HTTP; no hosted data or ad requests', 'results': results}, indent=2) + '\n')
    print(json.dumps({'passed': True, 'widths': [1440, 390], 'cases': sum(len(r['cases']) for r in results)}))
finally:
    server.shutdown()
    server.server_close()
