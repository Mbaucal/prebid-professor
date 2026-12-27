"""Verify the actual publisher integration form against a synthetic localhost fixture.

Build first with: node scripts/qa-publisher-compatibility-ui.mjs
Uses an existing Chromium binary only; never downloads browsers or contacts ad services.
"""
import argparse
import functools
import json
import os
import shutil
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent.parent


def executable():
    configured = os.environ.get('CHROMIUM_PATH')
    if configured:
        candidate = shutil.which(configured)
        if candidate:
            return candidate
        raise RuntimeError('CHROMIUM_PATH does not name an executable Chromium binary.')
    for name in ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']:
        candidate = shutil.which(name)
        if candidate:
            return candidate
    raise RuntimeError('No Chromium binary found. Set CHROMIUM_PATH to an existing browser; this verifier does not download one.')


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def run_viewport(browser, origin, width, out, expect):
    context = browser.new_context(viewport={'width': width, 'height': 1000}, device_scale_factor=1)
    page = context.new_page()
    page.set_default_timeout(8000)
    errors, blocked, network, cases = [], [], [], []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def guard(route):
        url = urlsplit(route.request.url)
        allowed = (url.scheme in ['http', 'https'] and f'{url.scheme}://{url.netloc}' == origin
                   and url.path in ['/', '/index.html', '/bundle.js', '/bundle.css', '/favicon.ico'])
        if not allowed:
            blocked.append(route.request.url)
            route.abort('blockedbyclient')
            return
        network.append(route.request.url)
        route.continue_()

    context.route('**/*', guard)
    panel = page.get_by_role('article', name='Publisher integration', exact=True)
    enable = lambda: panel.get_by_role('checkbox', name='Enable publisher compatibility', exact=False)
    source = lambda: panel.get_by_label('Publisher targeting source', exact=False)
    duplicates = lambda: panel.get_by_label('Repeated container IDs', exact=False)
    position = lambda: panel.get_by_role('checkbox', name='Send position targeting', exact=False)
    buckets = lambda: panel.get_by_role('checkbox', name='Keep legacy refresh_bucket targeting', exact=False)
    save = lambda: panel.get_by_role('button', name='Save publisher integration', exact=True)
    reload_saved = lambda: panel.get_by_role('button', name='Reload saved integration settings', exact=True)
    container = lambda: panel.get_by_label('Page container ID for Billboard', exact=True)
    snapshot = lambda: page.evaluate('window.__publisherCompatibilityFixture.getSnapshot()')

    def screen(name):
        geometry = page.evaluate('({width:innerWidth,scrollWidth:document.documentElement.scrollWidth})')
        assert geometry['scrollWidth'] <= geometry['width'] + 1, f'Horizontal overflow: {geometry}'
        destination = out / f'{name}-{width}.png'
        page.screenshot(path=str(destination), full_page=True)
        return destination.name

    def record(name, screenshot=None):
        assert not errors, errors
        assert not blocked, f'Unexpected external/network requests: {blocked}'
        cases.append({'case': name, 'pass': True, **({'screenshot': screenshot} if screenshot else {})})

    def expect_saved(dom_id, count):
        expect(panel.get_by_role('status').filter(has_text='Publisher integration settings saved.')).to_be_visible()
        state = snapshot()
        assert len(state['mutations']) == count, state
        assert state['saved']['units']['Billboard']['domId'] == dom_id, state
        expect(save()).to_be_disabled()
        return state

    def reload_and_wait(expected_value):
        # A value already displayed before Reload cannot prove that its GET has
        # completed. Make restoration observable, then hold this fixture's next
        # GET until the real component's loading guards have been asserted.
        if container().input_value() == expected_value:
            container().fill(f'qa-unsaved-before-reload-{width}')
        expect(save()).to_be_enabled()
        expect(reload_saved()).to_be_enabled()
        page.evaluate("""() => {
          const original = window.fetch;
          const hold = window.__publisherCompatibilityReloadHold = {started:false, release:null};
          window.fetch = async function(...args) {
            const [input, options = {}] = args;
            const path = new URL(typeof input === 'string' ? input : input.url, location.href).pathname;
            if (path === '/api/publishers/novosti-fixture/publisher-compatibility'
                && (!options.method || options.method === 'GET')) {
              window.fetch = original;
              const gate = new Promise(resolve => { hold.release = resolve; });
              hold.started = true;
              await gate;
            }
            return original.apply(this, args);
          };
        }""")
        reload_saved().click()
        page.wait_for_function('window.__publisherCompatibilityReloadHold.started === true')
        try:
            expect(container()).to_be_disabled()
            expect(save()).to_be_disabled()
            expect(reload_saved()).to_be_disabled()
            expect(panel.get_by_role('status').filter(has_text='Loading publisher integration settings')).to_be_visible()
        finally:
            page.evaluate('window.__publisherCompatibilityReloadHold.release()')
        expect(container()).to_have_value(expected_value)
        expect(panel.get_by_role('status').filter(has_text='Loading publisher integration settings')).to_have_count(0)
        expect(container()).to_be_enabled()
        expect(reload_saved()).to_be_enabled()
        expect(save()).to_be_disabled()

    try:
        page.goto(origin + '/?empty=1', wait_until='domcontentloaded')
        expect(enable()).to_be_visible()
        expect(enable()).not_to_be_checked()
        expect(source()).to_have_value('window')
        expect(duplicates()).to_have_value('first')
        expect(position()).not_to_be_checked()
        expect(buckets()).not_to_be_checked()
        expect(save()).to_be_disabled()
        expect(panel.get_by_text('Ad unit mapping (28)', exact=True)).to_be_visible()
        assert snapshot()['mutations'] == []
        record('defaults-off-no-write', screen('defaults-off'))

        page.goto(origin + '/', wait_until='domcontentloaded')
        expect(enable()).to_be_checked()
        expect(source()).to_have_value('global-binding')
        expect(duplicates()).to_have_value('visible-only')
        expect(position()).to_be_checked()
        expect(buckets()).to_be_checked()
        panel.get_by_text('Ad unit mapping (28)', exact=True).click()
        panel.get_by_text('Billboard · ATF', exact=True).click()
        expect(container()).to_have_value('div-gpt-ad-Billboard')
        expect(panel.locator('summary')).to_have_count(29)
        record('saved-options-and-28-unit-mapping', screen('saved-options'))

        dom_id = f'qa-top-{width}'
        container().fill(dom_id)
        panel.get_by_label('GAM code for Billboard', exact=True).fill('Novosti_Billboard_QA')
        panel.get_by_label('Position value for Billboard', exact=True).fill(f'qa-billboard-{width}')
        source().select_option('window')
        duplicates().select_option('first')
        position().uncheck()
        buckets().uncheck()
        save().click()
        state = expect_saved(dom_id, 1)
        assert state['saved']['enabled'] is True
        assert state['saved']['keywordSource'] == 'window'
        assert state['saved']['duplicateDomIds'] == 'first'
        assert state['saved']['sendPosition'] is False
        assert state['saved']['legacyRefreshBucket'] is False
        assert state['saved']['units']['Billboard']['gamCode'] == 'Novosti_Billboard_QA'
        assert state['saved']['units']['Billboard']['position'] == f'qa-billboard-{width}'
        assert state['saved']['units']['Sticky']['position'] == 'sticky', 'Unedited mapping changed'
        reload_and_wait(dom_id)
        expect(source()).to_have_value('window')
        record('save-and-reopen-preserve-options', screen('saved-roundtrip'))

        error_value = f'qa-error-{width}'
        container().fill(error_value)
        expect(container()).to_have_value(error_value)
        expect(save()).to_be_enabled()
        page.get_by_role('button', name='Fail next save', exact=True).click()
        save().click()
        expect(panel.get_by_role('alert')).to_contain_text('Synthetic save failure')
        expect(container()).to_have_value(error_value)
        expect(save()).to_be_enabled()
        assert len(snapshot()['mutations']) == 1
        assert snapshot()['saved']['units']['Billboard']['domId'] == dom_id
        record('500-preserves-input-and-saved-values', screen('save-error-500'))
        save().click()
        expect_saved(error_value, 2)
        expect(panel.get_by_role('alert')).to_have_count(0)
        record('500-retry-recovers', screen('save-error-recovered'))

        conflict_value = f'qa-conflict-{width}'
        container().fill(conflict_value)
        expect(container()).to_have_value(conflict_value)
        expect(save()).to_be_enabled()
        page.get_by_role('button', name='Conflict on next save', exact=True).click()
        save().click()
        expect(panel.get_by_role('alert')).to_contain_text('Site settings or ad units changed')
        expect(container()).to_have_value(conflict_value)
        assert len(snapshot()['mutations']) == 2
        assert snapshot()['saved']['units']['Billboard']['domId'] == error_value
        record('409-preserves-input-without-writing', screen('save-conflict-409'))
        reload_and_wait(error_value)
        expect(panel.get_by_role('alert')).to_have_count(0)
        recovered_value = f'qa-recovered-{width}'
        container().fill(recovered_value)
        save().click()
        expect_saved(recovered_value, 3)
        record('409-explicit-reload-and-save-recovers', screen('conflict-recovered'))
        return {'width': width, 'pass': True, 'cases': cases, 'pageErrors': errors,
                'blockedRequests': blocked, 'resourceRequests': network, 'successfulWrites': len(snapshot()['mutations'])}
    except Exception as error:
        failure_image = out / f'failure-{width}.png'
        try:
            page.screenshot(path=str(failure_image), full_page=True)
        except Exception:
            pass
        ui_state = {}
        try:
            ui_state = {'containerValue': container().input_value() if container().count() else None,
                        'saveEnabled': save().is_enabled() if save().count() else None,
                        'loadingMessages': panel.get_by_role('status').filter(has_text='Loading publisher integration settings').count(),
                        'fixture': snapshot()}
        except Exception:
            pass
        return {'width': width, 'pass': False, 'cases': cases, 'error': str(error), 'uiState': ui_state,
                'pageErrors': errors, 'blockedRequests': blocked, 'resourceRequests': network,
                'screenshot': failure_image.name}
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixture', type=Path, default=ROOT / '.generated/publisher-compatibility-ui')
    parser.add_argument('--out', type=Path, default=ROOT / '.generated/publisher-compatibility-ui-evidence')
    args = parser.parse_args()
    fixture, out = args.fixture.resolve(), args.out.resolve()
    for file in ['index.html', 'bundle.js', 'bundle.css']:
        if not (fixture / file).is_file():
            parser.error(f'Missing fixture {file}. Run node scripts/qa-publisher-compatibility-ui.mjs first.')
    browser_path = executable()
    from playwright.sync_api import expect, sync_playwright
    out.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(QuietHandler, directory=str(fixture)))
    server.daemon_threads = True
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    origin = f'http://127.0.0.1:{server.server_port}'
    results = []
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=True, executable_path=browser_path,
                                                 args=['--no-sandbox', '--disable-dev-shm-usage'])
            try:
                for width in [1440, 390]:
                    results.append(run_viewport(browser, origin, width, out, expect))
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
    report = {'schemaVersion': 1, 'synthetic': True, 'browserExecutable': browser_path,
              'fixture': str(fixture), 'pass': len(results) == 2 and all(result['pass'] for result in results), 'viewports': results}
    destination = out / 'report.json'
    destination.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'pass': report['pass'], 'report': str(destination),
                      'cases': sum(len(result['cases']) for result in results)}))
    if not report['pass']:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
