"""Supplemental native-GPT ownership transitions over unchanged generic 339 artifacts.

One logical Rectangle is requested in each document. All HTTP is locally fulfilled
or aborted. Tests retain actual native slot/node references across retirement, so
fresh physical hosts can be distinguished from revived stale frames. Foreign DOM
is placed outside GPT's ad host, where native GPT has no reason to clear it.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import traceback

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HELPER = ROOT / 'scripts/verify-runtime339-generic.py'
spec = importlib.util.spec_from_file_location('generic339_ownership_helpers', HELPER)
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)
CASES = ('active-copy-switch', 'same-id-host-replacement')
PATH = g.GAM_ROOT + 'RectC'
PROPERTIES = ('margin-left', 'margin-right', 'text-align')


def sha(data):
    return hashlib.sha256(data).hexdigest()


def require(value, message):
    if not value:
        raise AssertionError(message)


OBSERVERS = r"""
window.__ownershipSlots=[];window.__ownershipEvents=[];window.__nativeOriginalStyles=[];window.__ownershipNativeRoots=new Map();
window.__inlineProperties=node=>Object.fromEntries(['margin-left','margin-right','text-align','outline'].map(property=>[property,{value:node?.style.getPropertyValue(property)??null,priority:node?.style.getPropertyPriority(property)??null}]));
window.__foreignRefs=[...document.querySelectorAll('[data-foreign-preserve]')].map(node=>({node,parent:node.parentNode}));
window.__captureForeign=()=>__foreignRefs.map(ref=>({id:ref.node.id,connected:ref.node.isConnected,sameNode:document.getElementById(ref.node.id)===ref.node,sameParent:ref.node.parentNode===ref.parent,inlineStyle:ref.node.getAttribute('style'),srcdoc:ref.node.getAttribute('srcdoc'),text:ref.node.tagName==='IFRAME'?null:ref.node.textContent}));
window.__foreignBaseline=__captureForeign();
googletag.cmd.push(()=>{
  const service=googletag.pubads();
  for(const type of ['slotRequested','slotRenderEnded'])service.addEventListener(type,event=>{
    const slot=event.slot;let ordinal=__ownershipSlots.indexOf(slot);if(ordinal<0){ordinal=__ownershipSlots.length;__ownershipSlots.push(slot)}
    const host=document.getElementById(slot.getSlotElementId()),frame=host?.querySelector('iframe[id^="google_ads_iframe_"]'),root=frame?document.getElementById(frame.id+'__container__'):null;
    __ownershipEvents.push({type,ordinal,path:slot.getAdUnitPath(),div:slot.getSlotElementId(),isEmpty:event.isEmpty??null,size:event.size??null,targeting:Object.fromEntries(slot.getTargetingKeys().map(k=>[k,slot.getTargeting(k)])),widthAtEvent:host?.getBoundingClientRect().width??null,frame:frame?.id??null});
    if(type==='slotRenderEnded'&&root){__ownershipNativeRoots.set(ordinal,root);__nativeOriginalStyles.push({ordinal,rootId:root.id,frameId:frame.id,properties:__inlineProperties(root)})}
  });
});
window.__outerBaseline=[...document.querySelectorAll('[data-test-instance]')].map(carrier=>{const host=carrier.querySelector('.promo-carrier'),s=getComputedStyle(host);return{instance:carrier.dataset.testInstance,styles:Object.fromEntries(['display','position','marginTop','marginRight','marginBottom','marginLeft','transform','minHeight','width'].map(k=>[k,s[k]]))}});
window.__ownershipState=()=>{
  const rect=node=>{const r=node.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};
  const carriers=[...document.querySelectorAll('[data-test-instance]')].map(carrier=>{const host=carrier.querySelector('.promo-carrier'),frame=host?.querySelector('iframe[id^="google_ads_iframe_"]'),root=frame?document.getElementById(frame.id+'__container__'):null,s=host?getComputedStyle(host):null;return{instance:carrier.dataset.testInstance,hidden:carrier.hidden,host:host?{id:host.id,rect:rect(host),styles:Object.fromEntries(['display','position','marginTop','marginRight','marginBottom','marginLeft','transform','minHeight','width'].map(k=>[k,s[k]]))}:null,frames:[...host?.querySelectorAll('iframe[id^="google_ads_iframe_"]')||[]].map(f=>({id:f.id,rect:rect(f),oldFrame:f===window.__oldFrame})),nativeRoot:root?{id:root.id,rect:rect(root),properties:__inlineProperties(root)}:null}});
  const oldRoot=window.__oldNative,oldHost=window.__oldActualHost,oldFrame=window.__oldFrame;
  return{carriers,foreign:__captureForeign(),old:oldRoot?{rootConnected:oldRoot.isConnected,properties:__inlineProperties(oldRoot),hostConnected:oldHost?.isConnected??null,frameConnected:oldFrame?.isConnected??null}:null,nativeSlots:googletag.apiReady?googletag.pubads().getSlots().map(slot=>({ordinal:__ownershipSlots.indexOf(slot),div:slot.getSlotElementId(),path:slot.getAdUnitPath()})):[]};
};
"""


def html(case):
    def carrier(instance):
        island = (f'<span data-foreign-preserve id="island-{instance}" style="position:absolute;top:635px;left:8px;display:block;margin:2px 5px 4px 3px;transform:translateX(3px)">Publisher note '
                  f'<iframe data-foreign-preserve id="island-frame-{instance}" title="Publisher-owned frame" style="width:50px;height:16px;display:inline-block;margin:0 2px;transform:translateX(1px)" srcdoc="publisher-owned"></iframe></span>')
        return f'<section class="ownership-carrier ownership-{instance}" data-test-instance="{instance}"><div class="promo-carrier" id="story-box"></div>{island}</section>'
    markup = carrier('primary') + (carrier('secondary') if case == 'active-copy-switch' else '')
    css = (g.CSS + '\n.ownership-carrier{position:fixed;top:30px;width:560px;min-height:680px}.ownership-primary{left:80px}.ownership-secondary{right:80px}'
           '\n.promo-carrier [id^="google_ads_iframe_"][id$="__container__"]{width:300px}')
    setup = g.SETUP.replace('CMP_READY', 'false') + OBSERVERS
    return '<!doctype html><link rel="icon" href="data:,"><style>' + css + '</style>' + markup + '<script>' + setup + '</script><script src="/ads.js"></script><script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'


def state(page):
    return page.evaluate('__ownershipState()')


def events(page, kind):
    return page.evaluate('__ownershipEvents').copy() if kind is None else [event for event in page.evaluate('__ownershipEvents') if event['type'] == kind]


def wait_render(page, count, instance):
    page.wait_for_function('(count)=>__ownershipEvents.filter(event=>event.type==="slotRenderEnded").length>=count', arg=count, timeout=15000)
    page.wait_for_selector(f'[data-test-instance="{instance}"] .promo-carrier iframe[id^="google_ads_iframe_"]', state='attached', timeout=15000)
    page.wait_for_timeout(250)


def check_foreign(baseline, current):
    require(len(baseline) == len(current), 'Foreign publisher DOM count changed')
    for before, after in zip(baseline, current):
        require(after['connected'] and after['sameNode'] and after['sameParent'], 'Foreign publisher DOM was removed, replaced or reparented')
        for key in ('id', 'inlineStyle', 'srcdoc', 'text'):
            require(before[key] == after[key], 'Foreign publisher DOM ' + key + ' changed')


def check_active(current, instance, baseline):
    active = next(carrier for carrier in current['carriers'] if carrier['instance'] == instance)
    require(not active['hidden'] and len(active['frames']) == 1, 'Expected exactly one filled active physical copy')
    require(not active['frames'][0]['oldFrame'], 'Retired native creative frame was revived')
    host, frame = active['host']['rect'], active['frames'][0]['rect']
    require(abs(host['width'] - 500) <= g.TOLERANCE, 'Authored host width changed')
    require(abs(frame['width'] - 120) <= g.TOLERANCE and abs(frame['height'] - 600) <= g.TOLERANCE, 'Native creative dimensions differ')
    require(abs((frame['x'] + frame['width'] / 2) - (host['x'] + host['width'] / 2)) <= g.TOLERANCE, 'Actual active-copy creative is not centered')
    require(frame['x'] >= host['x'] - g.TOLERANCE and frame['right'] <= host['right'] + g.TOLERANCE, 'Active creative extends horizontally outside host')
    expected = next(item['styles'] for item in baseline if item['instance'] == instance)
    for key, value in expected.items():
        require(active['host']['styles'][key] == value, 'Authored physical-host style changed: ' + key)
    return dict(instance=instance, host=host, frame=frame, nativeRoot=active['nativeRoot'])


def run(browser, source, program, case, gpt, response):
    row = dict(program=program, case=case, scriptSha256=sha(source), passed=False, wire=[], aborted=[], pageErrors=[], phases={})
    context = browser.new_context(offline=False, service_workers='block', viewport=dict(width=1920, height=950))
    page = context.new_page()
    page.on('pageerror', lambda error: row['pageErrors'].append(str(error)))
    body = html(case)
    def route(route):
        request = route.request
        if request.url == g.ORIGIN + '/':
            route.fulfill(content_type='text/html', body=body)
        elif request.url == g.ORIGIN + '/ads.js':
            route.fulfill(content_type='application/javascript', body=source)
        elif request.url in gpt:
            route.fulfill(content_type='application/javascript', body=gpt[request.url])
        elif '/gampad/ads' in request.url:
            row['wire'].append(dict(url=request.url, method=request.method, postData=request.post_data))
            route.fulfill(content_type='text/plain; charset=utf-8', headers={'access-control-allow-origin': g.ORIGIN, 'access-control-allow-credentials': 'true'}, body=response(PATH, 120, 600))
        else:
            row['aborted'].append(request.url)
            route.abort()
    context.route('**/*', route)
    if hasattr(context, 'route_web_socket'):
        context.route_web_socket('**/*', lambda socket: socket.close())
    try:
        page.goto(g.ORIGIN + '/', wait_until='domcontentloaded')
        baseline = page.evaluate('__outerBaseline')
        foreign = page.evaluate('__foreignBaseline')
        row['outerBaseline'], row['foreignBaseline'] = baseline, foreign
        page.wait_for_function('window.googletag?.apiReady===true&&window.__ADS_GPT_SERVICES_ENABLED===true&&window.googletag.pubadsReady===true', timeout=15000)
        require(not events(page, 'slotRequested') and not row['wire'], 'Demand began before the explicit settled decision')
        row['centeringControl'] = page.evaluate('()=>{googletag.pubads().setCentering(false);return{apiReady:googletag.apiReady,pubadsReady:googletag.pubadsReady,sourceServicesEnabled:__ADS_GPT_SERVICES_ENABLED,requestedGlobalCentering:false}}')
        page.evaluate('__decide()')
        wait_render(page, 1, 'primary')
        row['phases']['firstRender'] = state(page)
        requested = events(page, 'slotRequested')
        require(len(requested) == len(row['wire']) == 1, 'Expected exactly one initial native request for the first physical host')
        require(requested[0]['path'] == PATH, 'Initial GAM binding differs')
        originals = page.evaluate('__nativeOriginalStyles')
        row['nativeBeforePolicy'] = originals
        original = next(item for item in originals if item['ordinal'] == requested[0]['ordinal'])
        for prop in PROPERTIES:
            require(original['properties'][prop] == dict(value='', priority=''), 'Could not establish native global-false ownership control for ' + prop)
        first = row['phases']['firstRender']['carriers'][0]
        require(first['nativeRoot'] is not None, 'Missing actual native creative container')
        for prop, value in [('margin-left', 'auto'), ('margin-right', 'auto'), ('text-align', 'center')]:
            require(first['nativeRoot']['properties'][prop] == dict(value=value, priority=''), 'Runtime did not own the expected centered property ' + prop)
        if case == 'active-copy-switch':
            require([len(carrier['frames']) for carrier in row['phases']['firstRender']['carriers']] == [1, 0], 'Initially visible duplicate produced extra demand')
        row['publisherEdits'] = page.evaluate('''(replace)=>{
          const ordinal=__ownershipEvents.find(event=>event.type==='slotRequested').ordinal;
          window.__oldNative=__ownershipNativeRoots.get(ordinal);window.__oldFrame=__oldNative.querySelector('iframe[id^="google_ads_iframe_"]');
          window.__oldActualHost=document.getElementById(__ownershipSlots[ordinal].getSlotElementId());window.__oldOuter=document.querySelector('[data-test-instance="primary"] .promo-carrier');
          __oldNative.style.setProperty('outline','3px solid rgb(7,8,9)','important');
          if(replace)__oldNative.style.setProperty('margin-left','17px','important');
          const edits=__inlineProperties(__oldNative);
          if(replace){const next=document.createElement('div');next.className='promo-carrier';next.id='story-box';window.__newOuter=next;__oldOuter.replaceWith(next)}
          else{document.querySelector('[data-test-instance="primary"]').hidden=true;document.querySelector('[data-test-instance="secondary"]').hidden=false}
          dispatchEvent(new Event('resize'));return edits;
        }''', case == 'same-id-host-replacement')
        active = 'secondary' if case == 'active-copy-switch' else 'primary'
        wait_render(page, 2, active)
        page.wait_for_timeout(450)
        row['phases']['afterTransition'] = state(page)
        requested = events(page, 'slotRequested')
        require(len(requested) == len(row['wire']) == 2, 'Physical transition did not produce exactly one new initial native request')
        require(requested[0]['ordinal'] != requested[1]['ordinal'], 'Physical transition reused a retired native slot object')
        if case == 'active-copy-switch':
            require(requested[0]['div'] != requested[1]['div'], 'Duplicate-copy switch did not use a new native physical slot ID')
            require([len(carrier['frames']) for carrier in row['phases']['afterTransition']['carriers']] == [0, 1], 'Retired duplicate copy retained or revived a native frame')
        else:
            require(requested[0]['div'] == requested[1]['div'] == 'story-box', 'Replacement did not exercise reuse of the same physical DOM ID')
            require(page.evaluate('!__oldOuter.isConnected&&document.getElementById("story-box")===__newOuter'), 'Physical host node was not actually replaced')
        old = row['phases']['afterTransition']['old']
        require(old is not None and not old['rootConnected'] and not old['hostConnected'] and not old['frameConnected'], 'Retired native nodes are still connected')
        for prop in PROPERTIES:
            expected = row['publisherEdits'][prop] if case == 'same-id-host-replacement' and prop == 'margin-left' else original['properties'][prop]
            require(old['properties'][prop] == expected, 'Conditional cleanup changed a publisher edit or retained an owned property: ' + prop)
        require(old['properties']['outline'] == row['publisherEdits']['outline'], 'Cleanup overwrote a publisher-owned unrelated property')
        row['activeGeometry'] = check_active(row['phases']['afterTransition'], active, baseline)
        check_foreign(foreign, row['phases']['afterTransition']['foreign'])
        page.evaluate('dispatchEvent(new Event("resize"));dispatchEvent(new Event("resize"))')
        page.wait_for_timeout(700)
        row['phases']['afterResize'] = state(page)
        require(len(events(page, 'slotRequested')) == len(row['wire']) == 2, 'Wake/resize duplicated a transition request')
        require(not row['phases']['afterResize']['old']['frameConnected'], 'Resize revived a stale native frame')
        check_active(row['phases']['afterResize'], active, baseline)
        check_foreign(foreign, row['phases']['afterResize']['foreign'])
        current_slots = row['phases']['afterResize']['nativeSlots']
        require(len(current_slots) == 1 and current_slots[0]['ordinal'] == requested[1]['ordinal'], 'Native GPT still contains a retired slot')
        for event in requested:
            require(event['path'] == PATH and event['targeting'].get('position') == ['story'], 'GAM namespace/position changed during transition')
            require(event['targeting'].get('refresh_count') == ['0'] and event['targeting'].get('refresh_bucket') == ['initial'], 'Transition request was not a fresh initial request')
            require(event['widthAtEvent'] > 0, 'Transition requested a zero-width native host')
        row['browserErrors'] = page.evaluate('__browserErrors')
        row['forbidden'] = page.evaluate('__forbidden')
        require(not row['pageErrors'] and not row['browserErrors'] and not row['forbidden'], 'Page error or forbidden Prebid activity')
        row['passed'] = True
    except Exception as error:
        row.update(error=str(error), traceback=traceback.format_exc())
        try:
            row['failureState'] = state(page)
        except Exception:
            pass
    finally:
        try:
            row['events'] = page.evaluate('__ownershipEvents')
            row['nativeBeforePolicy'] = page.evaluate('__nativeOriginalStyles')
            row['readiness'] = page.evaluate('window.__AD_CONTAINER_READINESS?.inspect?.()||null')
        except Exception:
            pass
        context.close()
    print(program, case, 'PASS' if row['passed'] else 'FAIL ' + row.get('error', ''), flush=True)
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('package', type=Path)
    parser.add_argument('--browser', choices=('chromium', 'firefox', 'webkit'), default='chromium')
    parser.add_argument('--json', type=Path, required=True)
    parser.add_argument('--case', choices=CASES)
    parser.add_argument('--file', choices=('ads.js', 'ads.min.js'))
    parser.add_argument('--evidence-label', default='Supplemental local native ownership qualification; hosted ZIP qualification is separate')
    args = parser.parse_args()
    names = ('ads.js', 'ads.min.js')
    before = {name: sha((args.package / name).read_bytes()) for name in names}
    manifest_bytes = (args.package / 'manifest.json').read_bytes()
    manifest = json.loads(manifest_bytes)
    config_bytes = (args.package / 'config.json').read_bytes()
    config = json.loads(config_bytes)
    for name in names:
        require(manifest['files'][name]['sha256'] == before[name], 'Generated JavaScript manifest hash differs')
    require(manifest['files']['config.json']['sha256'] == sha(config_bytes), 'Public config manifest hash differs')
    require(manifest['runtime'] == config['runtime'], 'Runtime pins differ')
    gpt, response, sdk = g.load_sdk()
    cases = (args.case,) if args.case else CASES
    report = dict(scope=__doc__, evidenceLabel=args.evidence_label, browser=args.browser, runnerSha256=sha(Path(__file__).read_bytes()),
                  genericHelperSha256=sha(HELPER.read_bytes()), fixtureRuntime=manifest['runtime'], fixtureManifestSha256=sha(manifest_bytes), fixtureConfigSha256=sha(config_bytes),
                  hashesBefore=before, sdk=sdk, cases=[], networkPolicy='Every HTTP request fulfilled locally or aborted; no route.continue; WebSockets closed.',
                  limits=['Foreign DOM is outside native GPT ad hosts; GPT itself may clear existing children inside a host.',
                          'Retired native node properties are observed through retained real node references; no fake render events are injected.'])
    try:
        with sync_playwright() as playwright:
            launch = dict(headless=True)
            if args.browser == 'chromium':
                launch.update(executable_path=os.getenv('CHROMIUM_PATH') or ('/tmp/chromium' if Path('/tmp/chromium').is_file() else None), args=['--disable-dev-shm-usage', '--disable-gpu'])
            browser = getattr(playwright, args.browser).launch(**launch)
            report['browserVersion'] = browser.version
            for name in names:
                if args.file and name != args.file:
                    continue
                source = (args.package / name).read_bytes()
                for case in cases:
                    report['cases'].append(run(browser, source, name, case, gpt, response))
            browser.close()
    except Exception as error:
        report.update(startupError=str(error), traceback=traceback.format_exc())
    report['hashesAfter'] = {name: sha((args.package / name).read_bytes()) for name in names}
    report['programBytesUnchanged'] = report['hashesAfter'] == before
    report['expectedCases'] = len(cases) * (1 if args.file else 2)
    report['total'] = len(report['cases'])
    report['passed'] = sum(row['passed'] for row in report['cases'])
    report['complete'] = report['total'] == report['expectedCases'] and report['passed'] == report['total'] and report['programBytesUnchanged'] and 'startupError' not in report
    args.json.parent.mkdir(parents=True, exist_ok=True)
    args.json.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')
    print(json.dumps({key: report[key] for key in ['passed', 'total', 'expectedCases', 'programBytesUnchanged', 'complete']}))
    return int(not report['complete'])


if __name__ == '__main__':
    raise SystemExit(main())
