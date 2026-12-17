"""Native DOM/CSS and request-boundary regressions; local synthetic GPT/CMP only."""
import json
import os
import pathlib
import runpy
import sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FIXTURE = runpy.run_path(str(ROOT / 'scripts/verify-runtime337-novosti.py'))
STUB, DECIDED = FIXTURE['STUB'], FIXTURE['DECIDED']
HTML = '''<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{margin:0}.wrapperAd,.copies{width:300px}.desktop-copy{display:none}
@media(min-width:768px){.desktop-copy{display:block}.mobile-copy{display:none}}
</style></head><body></body></html>'''


def start(browser, source, dom_id, duplicate=False):
    context = browser.new_context(viewport={'width': 390, 'height': 1000})
    page, attempts = context.new_page(), []
    page.route('**/*', lambda route: (attempts.append(route.request.url), route.abort()))
    page.set_content(HTML)
    page.evaluate('''({id,duplicate})=>{
      for(const copy of duplicate?['desktop','mobile']:['single']){
        const parent=document.createElement('section');parent.className=duplicate?'copies '+copy+'-copy':'copies';parent.dataset.copy=copy;
        const node=document.createElement('div');node.id=id;node.className='wrapperAd publisher-preserved';parent.appendChild(node);document.body.appendChild(parent);
      }
    }''', {'id': dom_id, 'duplicate': duplicate})
    original = page.evaluate('(id)=>[...document.querySelectorAll("[id]")].filter(n=>n.id===id).map(n=>({id:n.id,classes:n.className,style:n.getAttribute("style")}))', dom_id)
    page.clock.install()
    page.add_script_tag(content=STUB)
    page.add_script_tag(content="let adsKeywords={category:'Sport'};window.adsKeywords={pageType:'WRONG'};")
    page.add_script_tag(content=source)
    return context, page, attempts, original


def clean(page, attempts):
    assert page.evaluate('__fixture.errors') == [], page.evaluate('__fixture.errors')
    assert page.evaluate('__fixture.forbidden') == []
    assert page.evaluate('pbjs===__publisherPb')
    assert attempts == [], attempts


def rows(page):
    return page.evaluate('__fixture.wire.map(({slot,...row})=>row)')


def main():
    directory = pathlib.Path(sys.argv[1])
    catalog = json.loads((directory / 'cases.json').read_text())
    assert len(catalog['controls']) == 4
    assert all(control['schemaAccepted'] and control['error'] for control in catalog['controls'])
    checks = []
    with sync_playwright() as playwright:
        launch = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
        executable = os.environ.get('CHROMIUM_EXECUTABLE_PATH') or os.environ.get('CHROMIUM_PATH')
        if executable:
            launch['executable_path'] = executable
        browser = playwright.chromium.launch(**launch)
        try:
            for program in ['ads.js', 'ads.min.js']:
                for case in catalog['cases'][1:]:
                    source = (directory / ('case-' + str(case['id'])) / program).read_text()
                    context, page, attempts, original = start(browser, source, case['domId'], duplicate=True)
                    try:
                        page.clock.run_for(1000)
                        assert len(rows(page)) == 0
                        metrics = page.evaluate('''()=>{
                          const slot=__fixture.slots[0],child=document.getElementById(slot.getSlotElementId()),outer=child.parentElement;
                          return {nativeId:child.id,id:outer.id,copy:child.closest('[data-copy]').dataset.copy,
                            childMin:parseFloat(getComputedStyle(child).minHeight),outerMin:parseFloat(getComputedStyle(outer).minHeight)};
                        }''')
                        assert metrics['id'] == case['domId'] and metrics['copy'] == 'mobile', (program, case, metrics)
                        assert metrics['nativeId'] != case['domId']
                        assert metrics['childMin'] > 0 and metrics['outerMin'] > 0, (program, case, 'CSS reservation', metrics)
                        page.evaluate("__emitCmp({cmpStatus:'loaded',eventStatus:'tcloaded',tcString:'unknown-scope'})")
                        page.clock.run_for(9000)
                        page.evaluate("__emitCmp({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'})")
                        page.clock.run_for(9000)
                        assert len(rows(page)) == 0, 'Missing or unfinished CMP must remain blocked'
                        page.evaluate('data=>__emitCmp(data)', DECIDED)
                        page.clock.run_for(3000)
                        first = rows(page)
                        assert len(first) == 1 and first[0]['path'] == case['path']
                        assert first[0]['targeting']['position'] == [case['position']]
                        assert first[0]['copy'] == 'mobile'
                        page.evaluate('window.__oldSlot=__fixture.wire[0].slot;window.__oldCreative=document.getElementById(__oldSlot.getSlotElementId()).querySelector("iframe[data-synthetic-creative]")')
                        page.set_viewport_size({'width': 1440, 'height': 1000})
                        page.evaluate("dispatchEvent(new Event('resize'))")
                        page.clock.run_for(3000)
                        current = rows(page)
                        assert len(current) == 2 and current[-1]['copy'] == 'desktop', (program, case, current)
                        assert current[-1]['nativeId'] != first[0]['nativeId']
                        assert current[-1]['path'] == case['path'] and current[-1]['targeting']['position'] == [case['position']]
                        assert page.evaluate('__fixture.destroyed.includes(__oldSlot)&&!__oldCreative.isConnected')
                        page.evaluate("__emitGpt('slotRenderEnded',{slot:__oldSlot,isEmpty:true,size:null});__emitGpt('slotVisibilityChanged',{slot:__oldSlot,inViewPercentage:0})")
                        page.clock.run_for(1000)
                        assert len(rows(page)) == 2
                        after = page.evaluate('(id)=>[...document.querySelectorAll("[id]")].filter(n=>n.id===id).map(n=>({id:n.id,classes:n.className,style:n.getAttribute("style")}))', case['domId'])
                        assert original == after, (original, after)
                        implementation = (directory / ('case-' + str(case['id'])) / 'implementation.html').read_text()
                        exported_ids = page.evaluate('(html)=>[...new DOMParser().parseFromString(html,"text/html").querySelectorAll("div[id]")].map(n=>n.id)', implementation)
                        assert exported_ids == [case['domId']], (program, case, exported_ids)
                        if case['id'] in (1, 4):
                            page.screenshot(path=str(directory / ('native-id-' + str(case['id']) + '-' + program.replace('.', '-') + '.png')), full_page=True)
                        clean(page, attempts)
                        checks.append({'program': program, 'case': 'DOM and CSS ' + str(case['id']), 'result': 'PASS'})
                    finally:
                        context.close()
                for control in (True, False):
                    source = (directory / ('control-' + program) if control else directory / 'case-0' / program).read_text()
                    context, page, attempts, _ = start(browser, source, 'P1')
                    try:
                        page.clock.run_for(1000)
                        page.evaluate("adsKeywords={category:'Sport',pageType:'Article Story'}")
                        page.clock.run_for(500)
                        assert page.evaluate("googletag.pubads().getTargeting('page_type')") == ([] if control else ['article_story'])
                        assert len(rows(page)) == 0
                        page.clock.run_for(10000)
                        page.evaluate("adsKeywords={category:'Sport',pageType:'Video News'}")
                        page.evaluate('data=>__emitCmp(data)', DECIDED)
                        page.clock.run_for(3000)
                        first = rows(page)
                        assert len(first) == 1 and first[0]['page']['pageType'] == ['Video News']
                        assert first[0]['page'].get('page_type', []) == ([] if control else ['video_news'])
                        page.evaluate("adsKeywords={category:'Sport',pageType:'Live Updates'}")
                        page.clock.run_for(1000)
                        assert len(rows(page)) == 1, 'Keyword change must not send a request'
                        for _ in range(90):
                            if len(rows(page)) >= 2:
                                break
                            page.clock.run_for(1000)
                        current = rows(page)
                        assert len(current) == 2, (program, control, current)
                        assert current[1]['page']['pageType'] == ['Live Updates']
                        assert current[1]['page'].get('page_type', []) == ([] if control else ['live_updates'])
                        assert current[1]['at'] - current[0]['at'] >= 30000
                        assert current[1]['targeting']['refresh_count'] == ['1']
                        clean(page, attempts)
                        checks.append({'program': program, 'case': ('frozen337 control' if control else '3371 corrected') + ' late pageType', 'result': 'PASS'})
                    finally:
                        context.close()
        finally:
            browser.close()
    report = {'runtime': catalog['runtime'], 'checks': len(checks), 'results': checks, 'oldDomControls': catalog['controls'], 'network': 'blocked', 'demand': 'synthetic', 'scope': 'local native Chromium, not publisher serving'}
    (directory / 'native-regressions.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
