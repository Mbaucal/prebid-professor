"""Exercise the real MAIN config form and authenticated Worker on local SQLite.
Chromium requests are intercepted. No traffic reaches hosted accounts or ads.
"""
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '.generated/revenue-controls340-ui'
OUT.mkdir(parents=True, exist_ok=True)
HOST = 'https://main-ab.fixture.invalid'
BASE = '/api/publishers/alpha-site/'
ENDPOINT = BASE + 'revenue-optimization'
entry = """
import {createRoot} from 'react-dom/client';
import './src/dashboard-styles';
import RuntimeControlsPanel from './src/components/RuntimeControlsPanel';
const send = window.fetch.bind(window);
window.fetch = async (...args) => {
  const response = await send(...args);
  if (response.url.endsWith('/revenue-optimization') && window.holdNext) {
    window.holdNext = false;
    await new Promise(done => { window.release = () => { window.release=null; done(); }; });
  }
  return response;
};
window.saves = 0;
createRoot(document.getElementById('fixture')).render(
  <main className="site-runtime-panel" style={{maxWidth:1000,margin:'20px auto',padding:'0 16px'}}>
    <RuntimeControlsPanel publisherId="alpha-site" onChanged={()=>{window.saves++;}} />
  </main>);
"""
subprocess.run(['tools/node_modules/esbuild/bin/esbuild', '--loader=tsx', '--jsx=automatic', '--bundle',
                '--define:process.env.NODE_ENV="production"', '--outfile=' + str(OUT / 'panel.js')],
               input=entry, text=True, check=True, cwd=ROOT)
bridge = """
import {createInterface} from 'node:readline';
import {revenueFixture} from './tests/support/revenue-controls340.mjs';
globalThis.fetch=()=>{throw Error('No external requests in MAIN revenue tests');};
const h=await revenueFixture();
try {
  for await (const line of createInterface({input:process.stdin})) {
    const {path,method,body,conflict}=JSON.parse(line);
    if(conflict)h.db.prepare("UPDATE unit_rules SET rule_json='{}' WHERE publisher_id='alpha-site' AND rule_key='Article'").run();
    const result=await h.request(path,{method,...(body?{body}:{})});
    console.log(JSON.stringify({status:result.status,body:await result.json()}));
  }
  if(h.r2.log.puts.length||h.r2.log.gets.length)throw Error('Unexpected object storage operation');
} finally { h.close(); }
"""


def check(browser, width):
    process = subprocess.Popen(['node', '--experimental-strip-types', '--experimental-loader',
                                './tests/support/ts-extension-loader.mjs', '--input-type=module', '-e', bridge],
                               cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    calls, errors, cases = [], [], []
    fail_once, conflict = True, False

    def intercept(route):
        nonlocal fail_once, conflict
        req = route.request
        path = urlsplit(req.url).path
        if req.url.startswith(HOST+'/'):
            if path == '/':
                return route.fulfill(content_type='text/html', body='<link rel="stylesheet" href="/panel.css"><div id="fixture"></div><script src="/panel.js"></script>')
            if path in ('/panel.js', '/panel.css'):
                return route.fulfill(path=OUT/path[1:])
            if path == ENDPOINT and fail_once:
                fail_once = False
                return route.fulfill(status=503, json={'error':'Temporary failure.'})
            if ((path == ENDPOINT and req.method in ('GET','PUT')) or
                    (req.method == 'GET' and path in [BASE+k for k in ('runtime-controls','container-layout','publisher-compatibility')])):
                inject = path == ENDPOINT and req.method == 'PUT' and conflict
                if inject:
                    conflict = False
                process.stdin.write(json.dumps(dict(path=path, method=req.method, body=req.post_data, conflict=inject))+'\n')
                process.stdin.flush()
                response = json.loads(process.stdout.readline())
                calls.append((path, req.method, response['status']))
                return route.fulfill(status=response['status'], json=response['body'])
        errors.append(req.url)
        route.abort()

    page = browser.new_page(viewport={'width':width,'height':960})
    page.set_default_timeout(8000)
    page.route('**/*', intercept)
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    panel = page.get_by_role('article', name='Revenue optimization')
    button = lambda name: panel.get_by_role('button', name=name, exact=True)
    save, reload = button('Save revenue settings'), button('Reload saved settings')
    ids = panel.get_by_label('Exclude line item IDs')
    scope = panel.get_by_label('Apply to')
    window = panel.get_by_label('Refresh batch window')
    device = panel.get_by_role('combobox', name='Device', exact=True)
    latency = panel.get_by_label('Initial latency estimate')
    preview = panel.locator('.revenue340-preview').filter(has=page.get_by_text('Article', exact=True))

    def record(name, screenshot=False):
        assert not errors, errors
        assert panel.evaluate('el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1')
        if screenshot:
            block = 'start' if name == 'read-only-retry' else 'end'
            panel.evaluate('''(el,block)=>el.scrollIntoView({block,behavior:'instant'})''', block)
            page.screenshot(path=str(OUT/f'{name}-{width}.png'))
        cases.append(name)

    try:
        page.goto(HOST)
        expect(panel.get_by_role('alert')).to_contain_text('Temporary failure')
        button('Retry revenue settings').click()
        expect(save).to_be_disabled()
        expect(window).to_have_value('')
        assert all(method == 'GET' and status == 200 for _,method,status in calls)
        record('read-only-retry', True)
        window.select_option('250')
        ids.fill('abc')
        save.click()
        expect(panel.get_by_role('alert')).to_contain_text('positive GAM IDs')
        assert all(method == 'GET' for _,method,_ in calls)
        ids.fill('111, 222')
        scope.select_option('__BTF__')
        device.select_option('mobile')
        panel.get_by_label('Load mode').select_option('lazy')
        panel.get_by_label('GAM request distance').fill('500')
        panel.get_by_label('Adaptive BTF loading').select_option('true')
        panel.get_by_label('Maximum distance').fill('900')
        latency.fill('450')
        expect(preview).to_contain_text('Mobile Lazy 500 px up to 900 px')
        expect(preview).to_contain_text('450 ms estimate')
        expect(preview).to_contain_text('line items 111, 222')
        expect(panel.locator('.revenue340-preview').filter(has_text='Footer')).to_contain_text('Sticky')
        record('validation-and-inheritance')
        page.evaluate('window.holdNext=true')
        save.click()
        page.wait_for_function('!!window.release')
        expect(button('Saving…')).to_be_disabled()
        expect(ids).to_be_disabled()
        expect(reload).to_be_disabled()
        page.evaluate('window.release()')
        expect(panel.get_by_role('status')).to_contain_text('Revenue settings saved')
        assert page.evaluate('window.saves') == 1
        record('pending-save-locked')
        latency.fill('650')
        expect(preview).to_contain_text('450 ms estimate')
        expect(preview).to_contain_text('650 ms estimate')
        scope.select_option('__DEFAULT__')
        ids.fill('333, 444')
        expect(preview).to_contain_text('line items 111, 222')
        expect(preview).to_contain_text('line items 333, 444')
        record('same-count-replacement', True)
        page.evaluate('window.holdNext=true')
        reload.click()
        page.wait_for_function('!!window.release')
        for control in [ids, reload, save, window]:
            expect(control).to_be_disabled()
        page.evaluate('window.release()')
        expect(ids).to_have_value('111, 222')
        expect(save).to_be_disabled()
        record('pending-reload-locked')
        scope.select_option('Article')
        window.select_option('0')
        ids.fill('555')
        panel.get_by_text('Copy these overrides to selected ad units', exact=True).click()
        panel.get_by_role('checkbox', name='Billboard', exact=True).check()
        button('Preview copy (1)').click()
        target = panel.locator('.revenue340-preview').filter(has_text='Billboard')
        expect(target).to_contain_text('line items 111, 222, 555')
        expect(target).to_contain_text('0 ms')
        assert page.evaluate('window.saves') == 1
        save.click()
        expect(panel.get_by_role('status')).to_contain_text('Revenue settings saved')
        page.reload()
        expect(ids).to_have_value('111, 222')
        expect(window).to_have_value('250')
        scope.select_option('Billboard')
        expect(window).to_have_value('0')
        expect(ids).to_have_value('555')
        scope.select_option('__BTF__')
        device.select_option('mobile')
        expect(latency).to_have_value('450')
        record('copy-save-reopen')
        conflict = True
        latency.fill('760')
        save.click()
        expect(panel.get_by_role('alert')).to_contain_text('Site settings or ad units changed')
        expect(latency).to_have_value('760')
        assert page.evaluate('window.saves') == 0
        reload.click()
        expect(scope).to_have_value('__DEFAULT__')
        record('concurrent-write-recovery')
        button('Reset all overrides').click()
        expect(window).to_have_value('')
        save.click()
        expect(panel.get_by_role('status')).to_contain_text('Revenue settings saved')
        page.reload()
        expect(ids).to_have_value('')
        expect(window).to_have_value('')
        expect(save).to_be_disabled()
        assert [status for _,method,status in calls if method == 'PUT'] == [200,200,409,200]
        record('explicit-reset')
        return {'width':width, 'cases':cases}
    except Exception:
        print('Failed after', cases, errors, calls)
        page.screenshot(path=str(OUT/f'failure-{width}.png'),full_page=True)
        raise
    finally:
        page.close()
        process.stdin.close()
        assert process.wait(timeout=15) == 0


with sync_playwright() as p:
    options = {'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
    browser = p.chromium.launch(headless=True, **options)
    results = [check(browser, width) for width in (1440, 390)]
    browser.close()
(OUT/'results.json').write_text(json.dumps(results, indent=2)+'\n')
print('MAIN revenue controls:', sum(len(result['cases']) for result in results), 'passed', results)
