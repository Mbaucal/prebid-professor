"""Actual minified Debug card and passive bounded command on desktop/narrow screens."""
import base64
import json
import os
import subprocess
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '.generated/dynamic399-debug-evidence'
OUT.mkdir(parents=True, exist_ok=True)


def verify(browser, width):
    checks = []
    log = (OUT / f'fixture-{width}.log').open('w')
    process = subprocess.Popen(['node', 'scripts/position-delivery-debug-fixture.mjs'], cwd=ROOT,
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True)
    ready = json.loads(process.stdout.readline())
    assert ready['ready'], ready
    origin = ready['origin']

    def route(request):
        url = urlsplit(request.request.url)
        assert url.scheme + '://' + url.netloc == origin
        assert request.request.method == 'GET'
        process.stdin.write(json.dumps({'path': url.path}) + '\n')
        process.stdin.flush()
        response = json.loads(process.stdout.readline())
        assert 'error' not in response, response
        request.fulfill(status=response['status'], headers=response['headers'], body=base64.b64decode(response['body']))

    page = browser.new_page(viewport={'width': width, 'height': 1000}, accept_downloads=True)
    page.route('**/*', route)
    page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>{window.copiedCommand=v;}}});")
    try:
        page.goto(origin + '/')
        page.get_by_role('textbox', name='Find command').fill('Dynamic floor model inspect')
        card = page.get_by_role('article').filter(has=page.get_by_role('heading', name='Dynamic floor model inspect', exact=True))
        expect(card).to_be_visible()
        expect(card).to_contain_text('Does not fetch a model, change prices or start requests.')
        card.get_by_role('button', name='Copy command', exact=True).click()
        expect(card.get_by_role('button', name='✓ Copied', exact=True)).to_be_visible()
        code = page.evaluate('window.copiedCommand')
        card.get_by_text('Preview command', exact=True).click()
        assert card.locator('pre').text_content() == code
        with page.expect_download() as pending:
            card.get_by_role('button', name='Download .js', exact=True).click()
        assert Path(pending.value.path()).read_text() == code
        assert 'tessera' not in code.lower()
        checks.append('actual copy, preview and download are identical and neutral')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
        card.scroll_into_view_if_needed()
        page.screenshot(path=str(OUT / f'card-{width}.png'))
        checks.append('command fits desktop/narrow page without horizontal overflow')

        # Execute the copied production command in a separate synthetic publisher
        # page. Readiness, transport and all mutations remain unreachable.
        publisher = browser.new_page()
        publisher.evaluate("""() => {
          window.mutations=0;window.fetch=()=>{mutations++;throw Error('Unexpected fetch');};
          window.__AD_FLOORS={protocol:'ad-dynamic-floors-1',runtimeVersion:'3.32.0',snapshot:()=>({
            enabled:true,configured:true,phase:'ready',source:'model',modelVersion:'model-1',currency:'EUR',pending:false,
            endpoint:'private-endpoint',secret:'private-token',events:[{reason:'model-selected',source:'model',floor:0.5,rule:'banner|*',secret:'private-token'}]})};
        }""")
        result = publisher.evaluate(code)
        assert result['modelVersion'] == 'model-1' and result['events'][0]['floor'] == 0.5
        assert 'private-' not in json.dumps(result)
        assert publisher.evaluate('mutations') == 0
        publisher.evaluate('delete window.__AD_FLOORS')
        assert publisher.evaluate(code) is None
        publisher.close()
        checks.append('copied command is passive, excludes extra data and handles OFF/older pages')
    finally:
        page.close()
        process.stdin.close()
        process.wait(timeout=15)
        log.close()
    return {'width': width, 'checks': checks}


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True)
    try:
        results = [verify(browser, width) for width in [1440, 390]]
    finally:
        browser.close()
report = {'passed': True, 'checks': sum(len(row['checks']) for row in results), 'results': results}
(OUT / 'result.json').write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report))
