"""Minified existing Debug Console: copy/download/recovery and passive private-data projection."""
import base64
import json
import os
import subprocess
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / '.generated/viewability401-debug-evidence'
OUT.mkdir(parents=True, exist_ok=True)


def verify(browser, width):
    checks, requests, failures = [], [], []
    log = (OUT / f'fixture-{width}.log').open('w')
    process = subprocess.Popen(['node', 'scripts/position-delivery-debug-fixture.mjs'], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True)
    ready = json.loads(process.stdout.readline())
    assert ready['ready'], ready
    origin, site = ready['origin'], ready['site']
    first = {'error': True}

    def check(name, value=True):
        assert value, name
        checks.append(name)

    def routing(route):
        request, url = route.request, urlsplit(route.request.url)
        assert url.scheme + '://' + url.netloc == origin, request.url
        assert request.method == 'GET', request.method
        requests.append(url.path)
        if first['error'] and url.path.endswith('/ad-units'):
            first['error'] = False
            route.fulfill(status=503, content_type='application/json', body=json.dumps({'error': 'Synthetic positions unavailable'}))
            return
        process.stdin.write(json.dumps({'path': url.path}) + '\n')
        process.stdin.flush()
        response = json.loads(process.stdout.readline())
        assert 'error' not in response, response
        route.fulfill(status=response['status'], headers=response['headers'], body=base64.b64decode(response['body']))

    page = browser.new_page(viewport={'width': width, 'height': 1000}, accept_downloads=True)
    page.route('**/*', routing)
    page.on('pageerror', lambda error: failures.append(str(error)))
    page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{if(window.clipboardBlocked)throw Error('Synthetic blocked');window.copiedCommand=value;}}});")
    publisher = None
    try:
        page.goto(origin + '/')
        expect(page.get_by_text('Synthetic positions unavailable', exact=True)).to_be_visible()
        page.get_by_role('button', name='Reload options', exact=True).click()
        expect(page.get_by_text('Synthetic positions unavailable', exact=True)).not_to_be_visible()
        check('options GET error recovers through existing Reload options')
        page.get_by_role('textbox', name='Find command').fill('Bid viewability inspect')
        card = page.get_by_role('article').filter(has=page.get_by_role('heading', name='Bid viewability inspect', exact=True))
        expect(card).to_be_visible()
        expect(card.locator('.debug-command-scope')).to_have_text('Entire pageAll bidders')
        expect(card).to_contain_text('Local events do not confirm SSP receipt or revenue.')
        expect(card).to_contain_text('Tracking pixels OFF does not guarantee zero')
        page.evaluate('window.clipboardBlocked=true')
        card.get_by_role('button', name='Copy command', exact=True).click()
        expect(page.get_by_text('Clipboard access was blocked. Open the command preview and copy it manually.', exact=True)).to_be_visible()
        card.scroll_into_view_if_needed()
        page.screenshot(path=str(OUT / f'clipboard-error-{width}.png'))
        card.get_by_text('Preview command', exact=True).click()
        expect(card.locator('pre')).to_be_visible()
        manual = card.locator('pre').text_content()
        check('clipboard denial preserves a visible manual command preview', '__AD_VIEWABILITY' in manual)
        page.evaluate('window.clipboardBlocked=false')
        card.get_by_role('button', name='Copy command', exact=True).click()
        expect(card.get_by_role('button', name='✓ Copied', exact=True)).to_be_visible()
        code = page.evaluate('window.copiedCommand')
        check('retry copies exact preview', code == manual)
        expect(page.get_by_text('Clipboard access was blocked. Open the command preview and copy it manually.', exact=True)).not_to_be_visible()
        with page.expect_download() as pending:
            card.get_by_role('button', name='Download .js', exact=True).click()
        check('download equals clipboard and preview', Path(pending.value.path()).read_text() == code)
        check('future command uses neutral names', 'tessera' not in code.lower())
        page.get_by_role('combobox', name='Ad unit scope').select_option('Billboard')
        page.get_by_role('combobox', name='Bidder scope').select_option('openx')
        expect(card.locator('.debug-command-scope')).to_have_text('Entire pageAll bidders')
        check('all-page command scope stays explicit when position and bidder selected')
        card.get_by_text('Preview command', exact=True).click()
        check('no horizontal overflow', page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
        card.scroll_into_view_if_needed()
        page.screenshot(path=str(OUT / f'command-card-{width}.png'))
        publisher = browser.new_page(viewport={'width': width, 'height': 1000})
        publisher.route('**/*', routing)
        publisher.goto(origin + '/publisher-fixture')
        publisher.evaluate('''() => {
          const privateValue='private-id-email-consent-never-export';
          window.fixtureEffects=[];window.fixtureGetters=0;window.fixtureCopies=[];
          const forbidden=name=>()=>{window.fixtureEffects.push(name);throw Error(name);};
          for(const name of ['fetch','XMLHttpRequest','Image','__tcfapi'])window[name]=forbidden(name);
          navigator.sendBeacon=forbidden('beacon');
          window.copy=value=>window.fixtureCopies.push(value);
          window.pbjs={requestBids:forbidden('auction'),getConfig:forbidden('prebid-config')};
          window.googletag={pubads:forbidden('gpt')};
          const snapshot={schemaVersion:1,enabled:true,available:true,phase:'observing',firePixels:false,
            events:[{reason:'module-unavailable',code:'Billboard',userId:privateValue}],
            native:{protocol:'ad-viewability-1',prebidVersion:'11.34.0',active:true,counts:{requests:4,localEvents:1,trackerDelegations:0},
              events:[{reason:'local-viewability-event',position:'Billboard',localEventEmitted:true,adId:privateValue,auctionId:privateValue,bidder:privateValue}]},
            config:{email:privateValue},consent:privateValue,toJSON(){throw Error(privateValue);}};
          Object.defineProperty(snapshot.native.counts,'notifyAttempts',{get(){window.fixtureGetters++;throw Error(privateValue);}});
          Object.defineProperty(window,'__AD_VIEWABILITY',{value:Object.freeze({protocol:'ad-viewability-runtime-1',runtimeVersion:'3.31.0',snapshot:()=>snapshot}),configurable:true});
        }''')
        report = publisher.evaluate('value=>eval(value)', code)
        check('actual minified copied command reads known root/native protocol', report['status'] == 'available' and report['native']['counts']['requests'] == 4)
        check('report strips identifiers, email, consent and raw config', 'private-id-email-consent-never-export' not in json.dumps(report))
        check('report does not invoke getters', publisher.evaluate('window.fixtureGetters') == 0)
        check('report has no auction, GPT, network or tracker effects', publisher.evaluate('window.fixtureEffects') == [])
        check('DevTools copy receives only safe report', json.loads(publisher.evaluate('window.fixtureCopies[0]')) == report)
        publisher.evaluate("Object.defineProperty(window,'__AD_VIEWABILITY',{value:{protocol:'foreign',snapshot(){throw Error('must not call');}},configurable:true})")
        report = publisher.evaluate('value=>eval(value)', code)
        check('foreign snapshot stays unavailable without execution', report['status'] == 'unavailable')
        check('browser has no uncaught errors', failures == [])
        return {'width': width, 'passed': True, 'checks': checks, 'requests': requests}
    finally:
        if publisher:
            publisher.close()
        page.close()
        process.stdin.close()
        process.wait(timeout=30)
        log.close()


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), args=['--no-sandbox'])
    try:
        results = [verify(browser, width) for width in [1440, 390]]
    finally:
        browser.close()
result = {'scope': 'Actual minified DebugConsolePanel; synthetic API and offline publisher data. Does not verify native compile/build approval or real SSP acceptance.', 'results': results}
(OUT / 'results.json').write_text(json.dumps(result, indent=2))
print(json.dumps({'passed': True, 'widths': [row['width'] for row in results], 'checks': sum(len(row['checks']) for row in results), 'evidence': str(OUT)}))
