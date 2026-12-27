"""Actual minified Debug UI and slot-height command; all browser traffic is synthetic."""
import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


parser = argparse.ArgumentParser()
parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent,
                    help='Repository root containing the built schain-debug-fixture')
args = parser.parse_args()
root = args.root.resolve()
fixture = root / '.generated/schain-debug-fixture'
out = root / '.generated/slot-height-debug-evidence'
out.mkdir(parents=True, exist_ok=True)
assert (fixture / 'app.js').exists(), 'Run node scripts/prepare-schain-debug-fixture.mjs first'

errors = []
requests = []
forbidden_requests = []
state = {'fail_options': False}
weird_id = 'ad:quo"te].slot'
recorded_at = '2026-11-30T09:56:38.639Z'
publisher_html = '''<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{margin:0}#parent-box{padding:18px 12px;border:4px solid #345;max-width:650px}
#Billboard{min-height:400px}.mobile-container{display:none}
.desktop-unit{box-sizing:content-box;width:600px;padding:10px 0;border:2px solid #678;margin:6px 0}
.mobile-unit{box-sizing:content-box;width:300px;padding:5px 0;border:1px solid #678}
iframe{display:block;border:0}#P1{height:0;min-height:0}
@media(max-width:700px){.desktop-container{display:none}.mobile-container{display:block}}
</style></head><body>
<div id="parent-box"><div class="desktop-container"><div id="Billboard" class="wrapperAd desktop-unit" style="min-height:250px">
<iframe width="580" height="200" title="Synthetic desktop ad frame" src="https://creative.fixture.invalid/desktop"></iframe>
</div></div><div class="mobile-container"><div id="Billboard" class="wrapperAd mobile-unit" style="min-height:80px">
<iframe width="280" height="60" title="Synthetic mobile ad frame" src="https://creative.fixture.invalid/mobile"></iframe>
</div></div></div><div id="P1" class="wrapperAd"></div>
<iframe id="context-check" title="Console context fixture" src="https://creative.fixture.invalid/context"></iframe>
</body></html>'''


def route_handler(route):
    req = route.request
    url = urlsplit(req.url)
    requests.append({'url': req.url, 'method': req.method})
    if req.method != 'GET':
        forbidden_requests.append({'url': req.url, 'method': req.method})
        route.abort()
        return
    if url.netloc == 'creative.fixture.invalid':
        route.fulfill(status=200, content_type='text/html',
                      body='<html><body style="margin:0">Synthetic creative fixture</body></html>')
        return
    if url.netloc == 'publisher.fixture.invalid':
        assert url.path == '/', req.url
        route.fulfill(status=200, content_type='text/html', body=publisher_html)
        return
    if url.netloc != 'tessera.fixture.invalid':
        forbidden_requests.append({'url': req.url, 'method': req.method})
        route.abort()
        return
    if url.path.startswith('/api/'):
        if state['fail_options']:
            route.fulfill(status=503, content_type='application/json',
                          body='{"error":"Options temporarily unavailable"}')
            return
        if url.path.endswith('/ad-units'):
            key = 'adUnits'
            data = [
                {'id': 'billboard', 'code': 'Billboard', 'enabled': True, 'type': 'ATF', 'sortOrder': 1},
                {'id': 'p1', 'code': 'P1', 'enabled': True, 'type': 'BTF', 'sortOrder': 2},
            ]
        elif url.path.endswith('/bidders'):
            key = 'bidders'
            data = [{'id': 'openx', 'bidder': 'openx', 'enabled': True}]
        else:
            raise AssertionError(url.path)
        route.fulfill(status=200, content_type='application/json', body=json.dumps({key: data}))
        return
    name = 'index.html' if url.path == '/' else url.path[1:]
    assert name in ['index.html', 'app.js', 'app.css'], name
    route.fulfill(path=str(fixture / name))


def selected_slot(report, slot_id='Billboard'):
    return next(row for row in report['slots'] if row['id'] == slot_id)


def assert_close(actual, expected):
    assert abs(actual - expected) < 0.1, (actual, expected)


with sync_playwright() as p:
    browser = p.chromium.launch()
    context = browser.new_context(viewport={'width': 1440, 'height': 1000}, accept_downloads=True)
    context.route('**/*', route_handler)
    context.on('page', lambda page: page.on('pageerror', lambda error: errors.append(str(error))))
    context.add_init_script('''window.__copied=[];
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
        if(window.__blockCopy)throw Error('blocked');window.__copied.push(text);
      }}});''')
    ui = context.new_page()
    ui.set_default_timeout(10000)
    ui.goto('https://tessera.fixture.invalid/')
    ui.get_by_role('heading', name='Debug Console', exact=True).wait_for()
    ui.get_by_label('Find command').fill('min-height')
    card = ui.locator('.debug-command-card').filter(
        has=ui.get_by_role('heading', name='Slot height and CSS reservation', exact=True))
    assert card.count() == 1
    assert 'not a creative size limit' in card.inner_text()
    unit_scope = ui.locator('label').filter(has=ui.get_by_text('Ad unit scope', exact=True)).locator('select')
    bidder_scope = ui.locator('label').filter(has=ui.get_by_text('Bidder scope', exact=True)).locator('select')
    unit_scope.select_option('Billboard')
    bidder_scope.select_option('openx')
    assert card.locator('.debug-command-scope').inner_text().splitlines() == ['Billboard', 'All bidders']
    card.get_by_role('button', name='Copy command', exact=True).click()
    copied_code = ui.evaluate('window.__copied.at(-1)')
    with ui.expect_download() as download:
        card.get_by_role('button', name='Download .js', exact=True).click()
    assert download.value.suggested_filename == 'debug-test-site-slot-height.js'
    download.value.save_as(out / 'debug-slot-height.js')
    assert (out / 'debug-slot-height.js').read_text() == copied_code

    publisher = context.new_page()
    publisher.set_default_timeout(10000)
    publisher.goto('https://publisher.fixture.invalid/?private=DO_NOT_EXPORT#DO_NOT_EXPORT')
    publisher.locator('iframe').first.wait_for()
    publisher.evaluate('''()=>{
      window.__forbiddenCalls=[];
      const forbidden=name=>(...args)=>{window.__forbiddenCalls.push(name);throw Error('Forbidden '+name)};
      window.fetch=forbidden('fetch');window.XMLHttpRequest=function(){
        window.__forbiddenCalls.push('XMLHttpRequest');throw Error('Forbidden XMLHttpRequest');
      };
      navigator.sendBeacon=forbidden('sendBeacon');
      window.pbjs={requestBids:forbidden('requestBids'),setConfig:forbidden('setConfig'),
        setTargetingForGPTAsync:forbidden('setTargetingForGPTAsync')};
      window.__tcfapi=forbidden('CMP');window.__gpp=forbidden('GPP');
      const weird=document.createElement('div');weird.id='ad:quo"te].slot';
      weird.style.minHeight='55px';weird.className='wrapperAd';document.body.appendChild(weird);
    }''')
    before = publisher.locator('body').inner_html()
    initial = publisher.evaluate(copied_code)
    assert initial['gpt']['status'] == 'unavailable'
    assert initial['scope']['adUnit'] == 'Billboard' and initial['scope']['bidder'] == 'not-applicable'
    billboard = selected_slot(initial)
    assert billboard['present'] and billboard['duplicateId'] and billboard['domMatchCount'] == 2
    assert len(billboard['elements']) == 2
    desktop, mobile = billboard['elements']
    assert desktop['computed']['minHeight'] == {'raw': '250px', 'px': 250}
    assert desktop['inline']['minHeight']['raw'] == '250px'
    assert_close(desktop['rect']['height'], 274)
    assert desktop['computed']['boxSizing'] == 'content-box'
    assert desktop['computed']['padding']['top'] == '10px'
    assert desktop['computed']['border']['top'] == '2px'
    assert desktop['iframes'][0]['evidence'] == 'iframe-element-bounds-only'
    assert_close(desktop['iframes'][0]['rect']['height'], 200)
    parent = next(row for row in desktop['ancestors'] if row['element']['id'] == 'parent-box')
    assert parent['computed']['padding']['top'] == '18px'
    assert parent['computed']['border']['top'] == '4px'
    assert not mobile['layout']['hasClientRects'] and mobile['layout']['hiddenByAncestor']
    assert_close(mobile['rect']['height'], 0)
    assert billboard['renderedCreative']['size'] is None
    assert publisher.locator('body').inner_html() == before
    assert 'DO_NOT_EXPORT' not in json.dumps(initial)
    assert any('not a maximum creative size' in note for note in initial['notes'])

    publisher.evaluate('''recordedAt=>{
      const forbidden=name=>()=>{window.__forbiddenCalls.push(name);throw Error('Forbidden '+name)};
      const makeSlot=(id,sizes)=>({getSlotElementId:()=>id,
        getAdUnitPath:()=>'/21831979902/republika/'+id,
        getSizes:(width,height)=>{window.__sizeViewport=[width,height];return sizes}});
      window.googletag={apiReady:true,pubadsReady:true,pubads:()=>({
        getSlots:()=>[makeSlot('Billboard',[[970,250],[970,400]]),makeSlot('P1',[[300,250]])],
        refresh:forbidden('refresh')}),display:forbidden('display')};
      window.adopsDebug={slot:id=>id==='Billboard'?{renderHistory:[{
        time:recordedAt,size:[600,400],isEmpty:false,isBackfill:true,secret:'DO_NOT_EXPORT'}]}:{state:{}}};
    }''', recorded_at)
    recorded = publisher.evaluate('window.__PP_DEBUG_SLOT_HEIGHT.snapshot()')
    billboard = selected_slot(recorded)
    assert recorded['gpt']['status'] == 'ready'
    assert billboard['renderedCreative']['size'] == [600, 400]
    assert billboard['renderedCreative']['recordedAt'] == recorded_at
    assert billboard['renderedCreative']['isBackfill'] is True
    assert billboard['gpt'][0]['path'] == '/21831979902/republika/Billboard'
    assert billboard['gpt'][0]['configuredSizesCurrentViewport'] == [[970, 250], [970, 400]]
    assert publisher.evaluate('window.__sizeViewport') == [1440, 1000]
    assert_close(billboard['elements'][0]['iframes'][0]['rect']['height'], 200)
    assert 'DO_NOT_EXPORT' not in json.dumps(recorded)
    assert any('previous outgoing GAM request' in note for note in recorded['notes'])

    # Snapshot remeasures the current viewport, preserving separately timestamped historical evidence.
    publisher.set_viewport_size({'width': 390, 'height': 844})
    narrow = publisher.evaluate('window.__PP_DEBUG_SLOT_HEIGHT.snapshot()')
    billboard = selected_slot(narrow)
    assert narrow['page']['viewport'] == {'width': 390, 'height': 844}
    assert publisher.evaluate('window.__sizeViewport') == [390, 844]
    desktop, mobile = billboard['elements']
    assert not desktop['layout']['hasClientRects'] and desktop['layout']['hiddenByAncestor']
    assert mobile['layout']['hasClientRects'] and not mobile['layout']['hiddenByAncestor']
    assert mobile['computed']['minHeight']['raw'] == '80px'
    assert_close(mobile['rect']['height'], 92)
    assert_close(mobile['iframes'][0]['rect']['height'], 60)
    assert billboard['renderedCreative']['size'] == [600, 400]
    assert billboard['renderedCreative']['recordedAt'] == recorded_at
    publisher.evaluate('document.querySelector(".mobile-unit").style.minHeight="120px"')
    changed = publisher.evaluate('window.__PP_DEBUG_SLOT_HEIGHT.snapshot()')
    assert selected_slot(changed)['elements'][1]['computed']['minHeight']['px'] == 120
    assert_close(selected_slot(changed)['elements'][1]['rect']['height'], 132)
    assert publisher.evaluate('window.__forbiddenCalls') == []

    # Scoped commands still operate without GPT readiness and safely accept punctuation in IDs.
    unit_scope.select_option('__custom__')
    custom = ui.get_by_placeholder('Billboard2_Homepage', exact=True)
    custom.fill('MissingSlot')
    card.get_by_role('button', name='Copy command', exact=True).click()
    missing = publisher.evaluate(ui.evaluate('window.__copied.at(-1)'))
    assert len(missing['slots']) == 1
    assert selected_slot(missing, 'MissingSlot')['present'] is False
    assert selected_slot(missing, 'MissingSlot')['elements'] == []
    custom.fill(weird_id)
    card.get_by_role('button', name='Copy command', exact=True).click()
    weird_code = ui.evaluate('window.__copied.at(-1)')
    weird = publisher.evaluate(weird_code)
    assert len(weird['slots']) == 1
    assert selected_slot(weird, weird_id)['elements'][0]['computed']['minHeight']['px'] == 55
    frame = publisher.locator('#context-check').element_handle().content_frame()
    frame.wait_for_selector('body')
    wrong_context = frame.evaluate(weird_code)
    assert wrong_context['status'] == 'wrong-console-context' and wrong_context['slots'] == []
    assert any('Choose top' in warning for warning in wrong_context['warnings'])

    unit_scope.select_option('__all__')
    card.get_by_role('button', name='Copy command', exact=True).click()
    all_code = ui.evaluate('window.__copied.at(-1)')
    all_report = publisher.evaluate(all_code)
    assert {'Billboard', 'P1', weird_id}.issubset({slot['id'] for slot in all_report['slots']})
    assert selected_slot(all_report, 'P1')['present']
    assert selected_slot(all_report, 'P1')['elements'][0]['rect']['height'] == 0
    publisher.evaluate('window.__PP_DEBUG_SLOT_HEIGHT.copy()')
    assert json.loads(publisher.evaluate('window.__copied.at(-1)'))['scope']['adUnit'] == 'all'
    with publisher.expect_download() as download:
        publisher.evaluate('window.__PP_DEBUG_SLOT_HEIGHT.download()')
    assert download.value.suggested_filename == 'slot-height-report.json'
    download.value.save_as(out / 'slot-height-report.json')
    exported = json.loads((out / 'slot-height-report.json').read_text())
    assert selected_slot(exported)['renderedCreative']['size'] == [600, 400]
    assert 'DO_NOT_EXPORT' not in json.dumps(exported)
    assert publisher.evaluate('window.__forbiddenCalls') == []

    # Actual UI at two viewports, then clipboard and option-loading recovery.
    card.get_by_text('Preview command', exact=True).click()
    assert '__PP_DEBUG_SLOT_HEIGHT' in card.locator('pre').inner_text()
    assert ui.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    ui.screenshot(path=str(out / 'desktop.png'), full_page=True)
    ui.set_viewport_size({'width': 390, 'height': 844})
    assert ui.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    ui.screenshot(path=str(out / 'mobile.png'), full_page=True)
    ui.evaluate('window.__blockCopy=true')
    card.get_by_role('button', name='Copy command', exact=True).click()
    ui.get_by_text('Clipboard access was blocked.', exact=False).wait_for()
    assert card.locator('pre').inner_text().rstrip() == all_code.rstrip()
    ui.evaluate('window.__blockCopy=false')
    state['fail_options'] = True
    ui.get_by_role('button', name='Reload options', exact=True).click()
    ui.locator('.debug-console-error').filter(has_text='temporarily unavailable').wait_for()
    state['fail_options'] = False
    ui.get_by_role('button', name='Reload options', exact=True).click()
    card.get_by_role('button', name='Copy command', exact=True).click()
    assert ui.evaluate('window.__copied.at(-1)') == all_code
    assert not errors, errors
    assert not forbidden_requests, forbidden_requests
    browser.close()

(out / 'result.json').write_text(json.dumps({
    'passed': True, 'browser': 'Chromium', 'requests': requests, 'errors': errors,
    'forbiddenRequests': forbidden_requests,
    'checks': ['actual minified UI command copy/download', 'bidder-independent scope',
               'computed vs inline min-height', 'border-box vs reservation vs iframe vs recorded creative',
               'parent padding and border', 'duplicate desktop/mobile IDs', 'viewport remeasurement',
               'no GPT required', 'missing slot and escaped custom ID', 'cross-origin top-context guidance',
               'report copy/download', 'desktop/narrow screenshots and no overflow',
               'clipboard fallback and option retry', 'no network/auction/refresh/CMP calls'],
}, indent=2))
print('PASS Slot height Debug: actual minified UI, standalone command, desktop/mobile, read-only synthetic DOM/GPT')
