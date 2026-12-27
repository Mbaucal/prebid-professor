"""Actual minified GAM panel and real handler with local fake GAM only."""
import argparse
import json
import os
import select
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent)
args = parser.parse_args()
root = args.root.resolve()
out = root / '.generated/qa-gam-reporting-inactive-ui'
out.mkdir(parents=True, exist_ok=True)
origin = 'http://127.0.0.1:4490'
server = None
def launch_server(prior_verified):
    process = subprocess.Popen(['node', 'scripts/gam-reporting-inactive-ui-fixture.mjs'],
                               cwd=root, stdout=subprocess.PIPE, text=True,
                               env={**os.environ, 'GAM_REPORTING_PRIOR_VERIFIED': '1' if prior_verified else '0'})
    try:
        assert select.select([process.stdout], [], [], 45)[0], 'Local GAM fixture startup timed out'
        assert 'fixture' in process.stdout.readline(), 'Local GAM fixture did not start'
        return process
    except BaseException:
        process.terminate()
        process.wait(timeout=15)
        raise
checks, errors, external, mutations = [], [], [], []


def check(name, condition=True):
    assert condition, name
    checks.append(name)
    print('PASS ' + name, flush=True)


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH'),
                                     args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            for prior_verified in [False, True]:
                for width in [1440, 390]:
                    # Each scenario/viewport gets an isolated store. The second
                    # scenario first verifies IDs before external deactivation.
                    server = launch_server(prior_verified)
                    scenario = 'prior-confirmed' if prior_verified else 'initial-inactive'
                    context = browser.new_context(viewport={'width': width, 'height': 1000})
                    try:
                        page = context.new_page()
                        page.on('pageerror', lambda error: errors.append(str(error)))

                        def route(request_route):
                            request = request_route.request
                            if not request.url.startswith(origin + '/'):
                                external.append(request.url)
                                request_route.abort()
                                return
                            if request.method != 'GET':
                                mutations.append({'url': request.url, 'method': request.method,
                                                  'body': request.post_data})
                            request_route.continue_()

                        page.route('**/*', route)
                        assert page.request.post(origin + '/__fixture__/reset').ok
                        baseline = page.request.get(origin + '/__fixture__/state').json()
                        job_id = baseline['id']
                        assert baseline['key']['status'] == baseline['value']['status'] == 'INACTIVE'
                        assert baseline['writes'] == []
                        page.goto(origin + '/')
                        review = page.locator('.gam-li-review')
                        retry = review.get_by_role('button', name='Ponovi proveru istog posla', exact=True)
                        expect(retry).to_be_visible()
                        conflict = review.locator('.gam-message.error')
                        expect(conflict).to_contain_text('variant')
                        expect(conflict).to_contain_text('CACHED')
                        expect(conflict).to_contain_text('aq_bid_origin')
                        for row in [baseline['key'], baseline['value']]:
                            expect(conflict).to_contain_text('GAM ID ' + row['id'])
                        expect(conflict).to_contain_text('INACTIVE')
                        expect(conflict).to_contain_text('aktivirajte postojeću stavku u GAM-u')
                        expect(conflict).to_contain_text('Ponovi proveru istog posla')
                        expect(conflict).not_to_contain_text('uskladite plan')
                        expect(review.get_by_role('button', name='Kreiraj potvrđenu postavku', exact=True)).to_have_count(0)
                        expect(review.get_by_role('checkbox')).to_have_count(0)
                        conflict.scroll_into_view_if_needed()
                        page.screenshot(path=str(out / f'{scenario}-inactive-{width}.png'))
                        check(f'{scenario} {width}: inactive case-folded key/value identify exact GAM entities and safe recovery')

                        assert page.request.post(origin + '/__fixture__/fail-next-review').ok
                        retry.click()
                        # The real component exposes the current phase while the fixture delays the read.
                        expect(page.get_by_role('button', name='Pauziraj posle tekućeg koraka', exact=True)).to_be_visible()
                        page.screenshot(path=str(out / f'{scenario}-loading-{width}.png'))
                        failure = page.get_by_text('Synthetic GAM review unavailable; saved job retained.', exact=True)
                        expect(failure).to_be_visible()
                        expect(retry).to_be_visible()
                        expect(conflict).to_contain_text('INACTIVE')
                        expect(review.get_by_role('button', name='Kreiraj potvrđenu postavku', exact=True)).to_have_count(0)
                        page.screenshot(path=str(out / f'{scenario}-read-error-{width}.png'))
                        check(f'{scenario} {width}: failed review reports error, keeps saved job and remains blocked')

                        before_retry = len(mutations)
                        assert page.request.post(origin + '/__fixture__/activate').ok
                        if prior_verified:
                            assert page.request.post(origin + '/__fixture__/fail-next-targeting-read').ok
                            retry.click()
                            pause = page.get_by_role('button', name='Pauziraj posle tekućeg koraka', exact=True)
                            expect(pause).to_be_visible()
                            pause.click()
                            resume = review.get_by_role('button', name='Nastavi posao', exact=True)
                            expect(resume).to_be_visible(timeout=10000)
                            paused = page.request.get(origin + '/__fixture__/state').json()
                            paused_job = paused['jobs'][0]
                            assert paused_job['phase'] == 'order', paused_job
                            assert paused_job['refs']['key:Variant']['state'] == 'unverified'
                            assert not paused_job.get('error')
                            page.screenshot(path=str(out / f'{scenario}-paused-{width}.png'))
                            check(f'{scenario} {width}: pending later checks permit pause/resume without losing same-job IDs')
                            resume.click()
                            expect(review.get_by_text('Provera GAM-a nije završena', exact=False)).to_be_visible(timeout=15000)
                            expect(retry).to_be_visible()
                            expect(resume).to_have_count(0)
                            expect(review.get_by_role('button', name='Kreiraj potvrđenu postavku', exact=True)).to_have_count(0)
                            failed = page.request.get(origin + '/__fixture__/state').json()
                            assert failed['jobs'][0]['phase'] == 'key'
                            assert failed['jobs'][0]['error']
                            assert sum(row['failed'] for row in failed['reads']) == 1
                            assert failed['writes'] == []
                            page.screenshot(path=str(out / f'{scenario}-targeting-error-{width}.png'))
                            check(f'{scenario} {width}: actual current targeting read failure stops review and keeps start blocked')
                        retry.click()
                        start = review.get_by_role('button', name='Kreiraj potvrđenu postavku', exact=True)
                        expect(start).to_be_visible(timeout=30000)
                        expect(start).to_be_disabled()
                        expect(conflict).to_have_count(0)
                        confirm = review.get_by_role('checkbox')
                        expect(confirm).to_have_count(1)
                        confirm.check()
                        expect(start).to_be_enabled()
                        start.scroll_into_view_if_needed()
                        page.screenshot(path=str(out / f'{scenario}-reviewed-{width}.png'))
                        state = page.request.get(origin + '/__fixture__/state').json()
                        assert state['id'] == job_id and len(state['jobs']) == 1
                        assert state['key']['id'] == baseline['key']['id']
                        assert state['value']['id'] == baseline['value']['id']
                        assert state['writes'] == []
                        saved = state['jobs'][0]
                        assert saved['refs']['key:Variant']['id'] == baseline['key']['id']
                        assert saved['refs']['key:Variant']['state'] == 'existing'
                        assert saved['refs']['value:aq_bid_origin:cached']['id'] == baseline['value']['id']
                        assert saved['refs']['value:aq_bid_origin:cached']['state'] == 'existing'
                        assert saved['status'] == 'ready'
                        retry_requests = mutations[before_retry:]
                        assert retry_requests and all(f'/jobs/{job_id}/review' in request['url'] for request in retry_requests)
                        assert not any(request['url'].endswith(('/start', '/step', '/preview')) for request in mutations)
                        check(f'{scenario} {width}: manual fake activation + retry reuse same job/IDs; confirmation needed and zero GAM writes')
                        check(f'{scenario} {width}: no horizontal overflow', page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'))
                    finally:
                        context.close()
                        server.terminate()
                        server.wait(timeout=15)
                        server = None
        finally:
            browser.close()
    check('No browser errors or external requests', not errors and not external)
    (out / 'result.json').write_text(json.dumps({'passed': True, 'checks': checks, 'pageErrors': errors,
                                               'externalRequests': external, 'requests': mutations,
                                               'scope': 'Local synthetic GAM only; no start/create action'}, indent=2) + '\n')
except Exception as error:
    (out / 'failure.json').write_text(json.dumps({'error': repr(error), 'checks': checks,
                                                'pageErrors': errors, 'externalRequests': external}, indent=2) + '\n')
    raise
finally:
    if server:
        server.terminate()
        server.wait(timeout=15)
