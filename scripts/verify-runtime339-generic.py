"""Exercise unchanged generic 339 compiler output with pinned native GPT and local creative responses.

Each case has one logical placement, so serialized single-slot requests and physical
creative bounds have an unambiguous owner. All HTTP is intercepted before navigation; unmatched requests are aborted. This proves local geometry/lifecycle behavior, not live GAM delivery.
The fixture disables scheduled refresh; geometry refresh checks explicitly call GPT.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import traceback
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'https://renamed-publisher.fixture.invalid'
GAM_ROOT = '/76543210/renamed-root/'
PLACEMENTS = {
    'left': dict(logical='Rail_A', dom='promo-left', gam='InventoryA', position='left-rail', align='right'),
    'right': dict(logical='Rail_B', dom='promo-right', gam='InventoryB', position='right-rail', align='left'),
    'rectangle': dict(logical='Rectangle', dom='story-box', gam='RectC', position='story', align='center'),
    'inherited': dict(logical='InheritedRectangle', dom='story-inherited', gam='InheritedD', position='inherited', align='left'),
}
CASES = [
    ('left-geometry', 'left', 'geometry'),
    ('right-geometry', 'right', 'geometry'),
    ('rectangle-geometry', 'rectangle', 'geometry'),
    ('center-external-globalfalse', 'rectangle', 'geometry-external-center'),
    ('inherit-external-globalfalse', 'inherited', 'geometry-external-inherit'),
    ('rectangle-minheight-class-200', 'rectangle', 'geometry-class-200'),
    ('rectangle-minheight-id-200', 'rectangle', 'geometry-id-200'),
    ('rectangle-minheight-inline-200', 'rectangle', 'geometry-inline-200'),
    ('rectangle-minheight-universal-200', 'rectangle', 'geometry-universal-200'),
    ('rectangle-minheight-layer-200', 'rectangle', 'geometry-layer-200'),
    ('left-empty-fixed', 'left', 'auto'),
    ('right-empty-fixed', 'right', 'auto'),
    ('left-effective-auto-override', 'left', 'auto-override'),
    ('right-effective-auto-override', 'right', 'auto-override'),
    ('explicit-width-zero', 'left', 'zero'),
    ('anonymous-import-zero', 'left', 'import-zero'),
    ('anonymous-import-zero-css-fallback', 'left', 'import-zero-fallback'),
    ('hidden-then-revealed', 'left', 'hidden'),
    ('visible-duplicate', 'left', 'duplicate'),
    ('repeated-initialization', 'rectangle', 'repeat'),
    ('foreign-iframe-preserved', 'left', 'foreign'),
    ('publisher-native-child-edit', 'right', 'author-edit'),
]
LIFECYCLE_CASES = [
    ('late-consent', 'rectangle', 'late'),
    ('no-fill', 'rectangle', 'empty'),
    ('closed-position', 'left', 'closed'),
]
STYLE_KEYS = ('display', 'position', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'transform', 'minHeight')
TOLERANCE = 1.25
ANONYMOUS_IMPORT_CSS = '#anonymous-owner#anonymous-owner { width:auto; height:auto; }'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def require(value, message):
    if not value:
        raise AssertionError(message)


def load_sdk():
    pin = ROOT / 'vendor/gpt/m202611120201'
    manifest_bytes = (pin / 'manifest.json').read_bytes()
    entries = json.loads(manifest_bytes)['files']
    gpt, records = {}, []
    for entry in entries:
        data = (pin / entry['file']).read_bytes()
        require(digest(data) == entry['sha256'], 'Pinned GPT digest differs: ' + entry['file'])
        require(len(data) == entry['bytes'], 'Pinned GPT length differs: ' + entry['file'])
        gpt[entry['url']] = data
        records.append(dict(file=entry['file'], url=entry['url'], sha256=digest(data), sizeBytes=len(data)))
    # Reuse only the reviewed, single-slot synthetic response protocol. Do not run
    # the exploratory probe or alter its bytes, generated programs, or the SDK.
    path = ROOT / 'scripts/probe-runtime339-gpt-centering.py'
    spec = importlib.util.spec_from_file_location('runtime339_gpt_response_protocol', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return gpt, module.response, dict(manifestSha256=digest(manifest_bytes), files=records,
                                      responseProtocolSha256=digest(path.read_bytes()))


MEASURE = r"""() => {
  const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};
  const styles=e=>{const s=getComputedStyle(e);return Object.fromEntries(['display','position','marginTop','marginRight','marginBottom','marginLeft','transform','minHeight','textAlign','width','minWidth'].map(k=>[k,s[k]]))};
  return [...document.querySelectorAll('[data-test-instance]')].map(carrier=>{
    const host=carrier.querySelector('.promo-carrier');
    return {instance:carrier.dataset.testInstance,viewport:{width:innerWidth,height:innerHeight,clientWidth:document.documentElement.clientWidth},carrier:rect(carrier),host:{id:host.id,rect:rect(host),styles:styles(host),inlineStyle:host.getAttribute('style')},
      nativeChildren:[...host.children].filter(e=>e.id.startsWith('google_ads_iframe_')).map(e=>({id:e.id,rect:rect(e),styles:styles(e),inlineStyle:e.getAttribute('style')})),
      frames:[...host.querySelectorAll('iframe')].filter(f=>f.id.startsWith('google_ads_iframe_')).map(f=>({id:f.id,rect:rect(f),styles:styles(f)})),
      foreignFrames:[...host.querySelectorAll('iframe')].filter(f=>!f.id.startsWith('google_ads_iframe_')).map(f=>({id:f.id,rect:rect(f),styles:styles(f),inlineStyle:f.getAttribute('style')}))};
  });
}"""

SETUP = r"""
window.__nativeEvents=[];window.__browserErrors=[];window.__forbidden=[];window.__foreignStyleChanges=[];
new MutationObserver(records=>{for(const record of records)if(record.target.id==='publisher-frame')__foreignStyleChanges.push({before:record.oldValue,after:record.target.getAttribute('style')})}).observe(document.querySelector('.promo-carrier'),{subtree:true,attributes:true,attributeFilter:['style'],attributeOldValue:true});
window.addEventListener('error',e=>__browserErrors.push(String(e.error||e.message)));
window.addEventListener('unhandledrejection',e=>__browserErrors.push(String(e.reason)));
window.__cmpReady=CMP_READY;window.__cmpListeners=[];
window.__tcfapi=(command,version,callback)=>{
  if(command==='ping')callback({cmpLoaded:__cmpReady,gdprApplies:__cmpReady?false:true,cmpStatus:__cmpReady?'loaded':'loading'},true);
  else if(command==='addEventListener'||command==='getTCData'){
    __cmpListeners.push(callback);
    callback(__cmpReady?{gdprApplies:false,cmpStatus:'loaded',eventStatus:'tcloaded',listenerId:__cmpListeners.length}:{gdprApplies:true,cmpStatus:'loading',eventStatus:'cmpuishown',listenerId:__cmpListeners.length},true);
  }else callback(true);
};
window.__decide=()=>{__cmpReady=true;for(const callback of __cmpListeners)callback({gdprApplies:false,cmpStatus:'loaded',eventStatus:'tcloaded',listenerId:1},true)};
window.pbjs={que:{push(){__forbidden.push('Prebid queue')}},requestBids(){__forbidden.push('Prebid auction')}};
window.googletag={cmd:[()=>{
  const service=googletag.pubads();
  for(const type of ['slotRequested','slotRenderEnded','slotOnload'])service.addEventListener(type,event=>{
    const slot=event.slot,host=document.getElementById(slot.getSlotElementId()),r=host?.getBoundingClientRect();
    __nativeEvents.push({type,path:slot.getAdUnitPath(),div:slot.getSlotElementId(),size:event.size??null,isEmpty:event.isEmpty??null,
      targeting:Object.fromEntries(slot.getTargetingKeys().map(k=>[k,slot.getTargeting(k)])),widthAtEvent:r?.width??null,at:performance.now()});
  });
}]};
let adsKeywords={category:'generic-geometry',pageType:'article',articleId:339,articleTags:['Local','Native'],publisher_extra:['retained']};
"""

CSS = r"""
html{overflow-y:scroll;scrollbar-gutter:stable}body{margin:0;min-height:1600px}
#editorial-copy{width:900px;margin:0 auto;padding-top:40px}
.floating-support{position:fixed;top:28px;width:340px;overflow:hidden}
.holder-left{left:24px}.holder-right{right:24px}
.promo-carrier{display:block;position:relative;width:300px;min-height:620px;margin:3px 13px 5px 11px;transform:translateX(7px)}
#promo-left{text-align:right}#promo-right{display:inline-block;text-align:left}
#story-box>div,#story-inherited>div{width:300px}
#story-box,#story-inherited{width:500px;min-height:620px;margin:7px 19px 9px 27px;transform:translateX(9px);text-align:left}
.auto-dimensions{width:auto;height:auto}
.auto-dimensions #promo-right{display:block}
.auto-dimensions .promo-carrier{display:block;width:auto;min-height:0;margin:0;transform:none}
.explicit-zero{width:0}
iframe{border:0}
"""


def html_for(placement, mode):
    dom = placement['dom']
    def carrier(instance):
        classes = 'floating-support holder-' + ('right' if dom == 'promo-right' else 'left')
        if mode in ('auto', 'zero', 'auto-override', 'import-zero', 'import-zero-fallback'):
            classes += ' auto-dimensions'
        if mode == 'zero':
            classes += ' explicit-zero'
        hidden = ' style="display:none"' if mode == 'hidden' else ' hidden' if mode == 'closed' else ''
        foreign = '<iframe id="publisher-frame" title="Publisher-owned unrelated frame" style="display:block;width:40px;height:30px;margin:2px 5px 4px 3px;transform:translateX(2px)" srcdoc="publisher content"></iframe>' if mode == 'foreign' else ''
        inline = ' style="min-height:200px"' if mode == 'geometry-inline-200' else ''
        host = f'<div class="promo-carrier" id="{dom}"{inline}>{foreign}</div>'
        if dom in ('story-box', 'story-inherited'):
            return f'<main id="editorial-copy" data-test-instance="{instance}"{hidden}>{host}</main>'
        owner_id = ' id="anonymous-owner"' if mode.startswith('import-zero') else ''
        return f'<aside class="{classes}"{owner_id} data-test-instance="{instance}"{hidden}>{host}</aside>'
    markup = carrier('primary') + (carrier('duplicate') if mode == 'duplicate' else '')
    setup = SETUP.replace('CMP_READY', 'false' if mode in ('late', 'foreign') or mode.startswith('geometry-external-') else 'true')
    setup += 'window.__typedOmDisabledForCase=false;window.__typedOmOriginalType=typeof document.querySelector(".promo-carrier").computedStyleMap;'
    if mode == 'import-zero-fallback':
        setup += 'Object.defineProperty(HTMLElement.prototype,"computedStyleMap",{value:undefined,configurable:true});window.__typedOmDisabledForCase=true;'
    # Keep genuine automatic sizing and effective cascade overrides as separate
    # positive regressions. The latter preserves the matched positive widths,
    # overridden by the later/more-specific automatic-size declarations.
    fixture_css = CSS
    if mode in ('auto', 'zero', 'auto-override', 'import-zero', 'import-zero-fallback'):
        fixture_css = fixture_css.replace('min-height:620px;', '').replace('min-height:0;', '')
        if mode != 'auto-override':
            fixture_css = fixture_css.replace('width:340px;', '').replace('width:300px;', '')
    if mode.startswith('import-zero'):
        fixture_css = '@import url("/anonymous-layer.css") layer;\n' + fixture_css + '\n#anonymous-owner{width:0}'
    if mode.startswith('geometry-') and mode.endswith('-200'):
        fixture_css = fixture_css.replace('min-height:620px;', '')
        declaration = {'geometry-class-200': '.promo-carrier{min-height:200px}',
                       'geometry-id-200': '#story-box{min-height:200px}',
                       'geometry-inline-200': '',
                       'geometry-universal-200': '*{min-height:200px}',
                       'geometry-layer-200': '@layer publisher-contract{.promo-carrier{min-height:200px}}'}[mode]
        fixture_css += declaration
    baseline = 'window.__initialMeasurement=(' + MEASURE + ')();window.__baseline=__initialMeasurement;'
    if mode in ('hidden', 'closed'):
        # Capture authored visible computed styles before any runtime/SDK code,
        # then restore the hidden initial state. Some engines return transform:none
        # for a descendant of display:none even when its authored transform is intact.
        baseline += '(()=>{const carrier=document.querySelector("[data-test-instance=primary]"),hidden=carrier.hidden,display=carrier.style.display;carrier.hidden=false;carrier.style.display="block";window.__baseline=(' + MEASURE + ')();carrier.hidden=hidden;carrier.style.display=display})();'
    return ('<!doctype html><html><head><link rel="icon" href="data:,"><style>' + fixture_css + '</style></head><body>'
            + markup + '<script>' + setup + baseline + '</script>'
            + '<script src="/ads.js"></script><script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script></body></html>')


def measurements(page):
    return page.evaluate(MEASURE)


def native_events(page, event_type=None):
    values = page.evaluate('window.__nativeEvents||[]')
    return values if event_type is None else [item for item in values if item['type'] == event_type]


def wait_render(page, expected=1, empty=False, timeout=15000):
    page.wait_for_function('(n)=>__nativeEvents.filter(e=>e.type==="slotRenderEnded").length>=n', arg=expected, timeout=timeout)
    if not empty:
        page.wait_for_selector('[data-test-instance="primary"] .promo-carrier iframe', state='attached', timeout=timeout)
    page.wait_for_timeout(180)


def check_styles(baseline, current, placement, preserve_min_height=True):
    require(len(current) == len(baseline), 'Physical carrier count changed')
    for before, after in zip(baseline, current):
        require(before['instance'] == after['instance'], 'Physical carrier order changed')
        for key in STYLE_KEYS:
            if key == 'minHeight' and not preserve_min_height:
                continue
            require(before['host']['styles'][key] == after['host']['styles'][key],
                    f"Publisher {key} changed on {after['instance']}: {before['host']['styles'][key]} -> {after['host']['styles'][key]}")
        if placement['align'] != 'center':
            require(before['host']['styles']['textAlign'] == after['host']['styles']['textAlign'], 'Publisher rail text alignment changed')


def check_geometry(current, placement):
    primary = current[0]
    if placement['dom'].startswith('story-'):
        require(len(primary['nativeChildren']) == 1, 'Expected one native GPT inner container')
        require(abs(primary['nativeChildren'][0]['rect']['width'] - 300) <= TOLERANCE, 'Rectangle did not exercise 500px host / 300px native inner / 120px creative')
        require(abs(primary['host']['rect']['width'] - 500) <= TOLERANCE, 'Rectangle host did not retain its authored 500px width')
    if placement['logical'] == 'InheritedRectangle':
        inner = primary['nativeChildren'][0]
        require(inner['styles']['textAlign'] == 'left', 'Inherited position acquired forced native-child centering')
        inline = (inner['inlineStyle'] or '').replace(' ', '').lower()
        require('text-align:center' not in inline and 'margin:auto' not in inline, 'Inherited position gained runtime centering declarations after the external global false setting')
    require(len(primary['frames']) == 1, 'Expected one actual creative iframe in the selected div')
    host, frame = primary['host']['rect'], primary['frames'][0]['rect']
    require(abs(frame['width'] - 120) <= TOLERANCE and abs(frame['height'] - 600) <= TOLERANCE,
            'Synthetic creative dimensions differ from the requested allowed 120x600 format')
    if placement['align'] == 'center':
        offset = (frame['x'] + frame['width'] / 2) - (host['x'] + host['width'] / 2)
    elif placement['align'] == 'right':
        offset = frame['right'] - host['right']
    else:
        offset = frame['x'] - host['x']
    require(abs(offset) <= TOLERANCE, f"Actual {placement['align']} creative alignment differs by {offset:.3f}px")
    require(frame['x'] >= host['x'] - TOLERANCE and frame['right'] <= host['right'] + TOLERANCE, 'Creative extends outside its host')
    require(frame['y'] >= host['y'] - TOLERANCE and frame['bottom'] <= host['bottom'] + TOLERANCE, 'Creative extends vertically outside its host')
    require(frame['x'] >= -TOLERANCE, 'Creative extends outside the viewport left edge')
    require(frame['right'] <= primary['viewport']['width'] + TOLERANCE, 'Creative extends outside the viewport right edge')
    carrier = primary['carrier']
    require(frame['x'] >= carrier['x'] - TOLERANCE and frame['right'] <= carrier['right'] + TOLERANCE, 'Creative extends outside its physical carrier horizontally')
    require(frame['y'] >= carrier['y'] - TOLERANCE and frame['bottom'] <= carrier['bottom'] + TOLERANCE, 'Creative extends outside its physical carrier vertically')
    return dict(alignment=placement['align'], alignmentErrorPx=offset, creative=frame, host=host)


def audit_check(row, label, action):
    try:
        return action()
    except AssertionError as error:
        row.setdefault('checkFailures', []).append(dict(check=label, error=str(error)))
        return None


def run_case(browser, source, program, case, placement_key, mode, gpt, response):
    placement = PLACEMENTS[placement_key]
    path = GAM_ROOT + placement['gam']
    row = dict(program=program, case=case, placement=placement, scriptSha256=digest(source), passed=False,
               syntheticCreative=[120, 600], network=[], aborted=[], pageErrors=[], phases={}, localStylesheets=[],
               authoredStyleProperties=[key for key in STYLE_KEYS if key != 'minHeight' or mode not in ('auto', 'zero', 'auto-override', 'import-zero', 'import-zero-fallback')],
               scope='Unchanged native compiler program, pinned real GPT, offline single-slot synthetic creative.')
    ctx = browser.new_context(offline=False, service_workers='block', viewport=dict(width=1920, height=950))
    page = ctx.new_page()
    page.on('pageerror', lambda error: row['pageErrors'].append(str(error)))
    html = html_for(placement, mode)
    def route(request_route):
        request = request_route.request
        url = request.url
        if url == ORIGIN + '/':
            request_route.fulfill(content_type='text/html', body=html)
        elif url == ORIGIN + '/ads.js':
            request_route.fulfill(content_type='application/javascript', body=source)
        elif url == ORIGIN + '/anonymous-layer.css':
            row['localStylesheets'].append(dict(url=url, sha256=digest(ANONYMOUS_IMPORT_CSS.encode())))
            request_route.fulfill(content_type='text/css', body=ANONYMOUS_IMPORT_CSS)
        elif url in gpt:
            request_route.fulfill(content_type='application/javascript', body=gpt[url])
        elif '/gampad/ads' in urlsplit(url).path:
            record = dict(url=url, method=request.method, postData=request.post_data,
                          query=parse_qs(urlsplit(url).query, keep_blank_values=True), response='local204' if mode == 'empty' else 'local120x600')
            row['network'].append(record)
            if mode == 'empty':
                request_route.fulfill(status=204, body='')
            else:
                request_route.fulfill(content_type='text/plain; charset=utf-8',
                                      headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true'},
                                      body=response(path, 120, 600))
        else:
            row['aborted'].append(url)
            request_route.abort()
    ctx.route('**/*', route)
    if hasattr(ctx, 'route_web_socket'):
        ctx.route_web_socket('**/*', lambda socket: socket.close())
    try:
        page.goto(ORIGIN + '/', wait_until='domcontentloaded')
        baseline = page.evaluate('__baseline')
        row['baseline'] = baseline
        if mode.startswith('geometry-') and mode.endswith('-200'):
            require(baseline[0]['host']['styles']['minHeight'] == '200px', 'Authored 200px minimum-height control did not apply before runtime')
        row['initialMeasurement'] = page.evaluate('__initialMeasurement')
        if mode.startswith('import-zero'):
            row['anonymousImportControl'] = page.evaluate('''()=>{let imported=null;for(const sheet of document.styleSheets){try{for(const rule of sheet.cssRules)if(rule.type===3&&rule.href.endsWith('/anonymous-layer.css'))imported=rule}catch(_){}}const owner=document.getElementById('anonymous-owner');return{found:!!imported,layerName:imported?.layerName??null,cssText:imported?.cssText??null,rules:imported?.styleSheet?[...imported.styleSheet.cssRules].map(rule=>rule.cssText):[],parentWidth:owner.getBoundingClientRect().width,parentTypedOmType:typeof owner.computedStyleMap,hostTypedOmType:typeof document.getElementById('promo-left').computedStyleMap,typedOmDisabledForCase:__typedOmDisabledForCase,originalHostTypedOmType:__typedOmOriginalType}}''')
            control = row['anonymousImportControl']
            require(control['found'] and control['layerName'] == '', 'The loaded stylesheet did not contain a real anonymous @import layer')
            require(any('#anonymous-owner#anonymous-owner' in rule and 'width: auto' in rule for rule in control['rules']), 'Higher-specificity imported auto declaration did not load')
            require(control['parentWidth'] == 0, 'Unlayered explicit zero did not win the actual CSS cascade')
            require(len(row['localStylesheets']) >= 1, 'Imported stylesheet was not locally fulfilled')
            require(all(entry['url'] == ORIGIN + '/anonymous-layer.css' and entry['sha256'] == digest(ANONYMOUS_IMPORT_CSS.encode()) for entry in row['localStylesheets']), 'Imported stylesheet fetches differ from the expected local URL and bytes')
            row['localStylesheetFetchCount'] = len(row['localStylesheets'])
            if mode == 'import-zero-fallback':
                require(control['typedOmDisabledForCase'] and control['parentTypedOmType'] == control['hostTypedOmType'] == 'undefined', 'CSSOM fallback capability control did not apply')
        if mode in ('auto', 'zero', 'auto-override', 'import-zero', 'import-zero-fallback'):
            require(baseline[0]['carrier']['width'] == 0, 'Fixed-parent model did not begin at automatic/explicit zero width')
            if mode in ('auto', 'auto-override'):
                require(baseline[0]['carrier']['height'] == 0, 'Empty automatic fixed-parent model did not begin at 0x0')
        if mode in ('zero', 'closed', 'import-zero', 'import-zero-fallback'):
            page.wait_for_timeout(1700)
            require(not native_events(page, 'slotRequested') and not row['network'], 'Explicit zero or closed placement requested an ad')
            row['phases']['blocked'] = measurements(page)
            row['readiness'] = page.evaluate('window.__AD_CONTAINER_READINESS?.inspect?.()||null')
            audit_check(row, 'publisher styles while blocked', lambda: check_styles(row['initialMeasurement'] if mode == 'closed' else baseline, row['phases']['blocked'], placement, preserve_min_height=mode not in ('auto', 'zero', 'auto-override', 'import-zero', 'import-zero-fallback')))
        else:
            if mode == 'hidden':
                page.wait_for_timeout(1200)
                require(not native_events(page, 'slotRequested') and not row['network'], 'Hidden ancestor requested an ad before reveal')
                row['phases']['hidden'] = measurements(page)
                page.evaluate('document.querySelector("[data-test-instance=primary]").style.display="block";dispatchEvent(new Event("resize"))')
            elif mode.startswith('geometry-external-'):
                page.wait_for_function('window.googletag?.apiReady===true&&window.__ADS_GPT_SERVICES_ENABLED===true&&window.googletag.pubadsReady===true', timeout=15000)
                require(not native_events(page, 'slotRequested') and not row['network'], 'The external-centering control requested before the genuine decision')
                row['externalGlobalCenteringChallenge'] = page.evaluate('''()=>{googletag.pubads().setCentering(false);return{apiReady:googletag.apiReady,pubadsReady:googletag.pubadsReady,sourceServicesEnabled:window.__ADS_GPT_SERVICES_ENABLED,nativeSlotCount:googletag.pubads().getSlots().length,requestedValue:false}}''')
                page.evaluate('__decide()')
            elif mode == 'foreign':
                page.wait_for_timeout(1200)
                require(not native_events(page, 'slotRequested') and not row['network'], 'Foreign-frame control unexpectedly requested before the explicit decision')
                row['phases']['beforeOwnRender'] = measurements(page)
                row['foreignFrameStyleMutationsBeforeRender'] = page.evaluate('__foreignStyleChanges')
                require(not row['foreignFrameStyleMutationsBeforeRender'], 'Unrelated publisher iframe styles changed before the owned render')
                before_foreign = baseline[0]['foreignFrames'][0]
                current_foreign = row['phases']['beforeOwnRender'][0]['foreignFrames']
                if current_foreign:
                    require(before_foreign['inlineStyle'] == current_foreign[0]['inlineStyle'] and before_foreign['styles'] == current_foreign[0]['styles'], 'Unrelated publisher iframe styles changed before the owned render')
                row['foreignFramePreservedBeforeOwnRender'] = True
                page.evaluate('__decide()')
            elif mode == 'late':
                page.wait_for_timeout(8500)
                require(not native_events(page, 'slotRequested') and not row['network'], 'A CMP timeout triggered demand before a settled signal')
                row['waitedWithoutConsentMs'] = 8500
                page.evaluate('__decide()')
            wait_render(page, empty=mode == 'empty')
            row['phases']['render'] = measurements(page)
            audit_check(row, 'publisher styles after render', lambda: check_styles(baseline, row['phases']['render'], placement, preserve_min_height=mode not in ('auto', 'zero', 'auto-override', 'import-zero', 'import-zero-fallback')))
            initial = native_events(page, 'slotRequested')
            require(len(initial) == 1, 'Expected exactly one native initial slot request')
            require(len(row['network']) == 1, 'Expected exactly one initial serialized native GPT request')
            require(initial[0]['path'] == path, 'GAM namespace/code mapping differs from generic fixture')
            require(initial[0]['targeting'].get('position') == [placement['position']], 'Mapped publisher position differs')
            require(initial[0]['widthAtEvent'] > 0, 'Native GPT requested a zero-width host')
            require(initial[0]['targeting'].get('refresh_count') == ['0'], 'Initial refresh counter differs')
            require(initial[0]['targeting'].get('refresh_bucket') == ['initial'], 'Initial refresh bucket differs')
            if mode == 'empty':
                ended = native_events(page, 'slotRenderEnded')
                require(ended[-1]['isEmpty'] is True, 'Synthetic no-fill did not produce an empty native render')
            else:
                row['geometry'] = dict(render=audit_check(row, 'actual creative geometry after render', lambda: check_geometry(row['phases']['render'], placement)))
            if mode == 'duplicate':
                require(len(row['phases']['render']) == 2, 'Visible duplicate fixture missing its second physical host')
                require([len(item['frames']) for item in row['phases']['render']] == [1, 0], 'Visible duplicate received an extra creative')
            if mode == 'foreign':
                require(len(baseline[0]['foreignFrames']) == 1, 'Foreign iframe control missing')
                row['foreignFrameStyleMutations'] = page.evaluate('__foreignStyleChanges')
                require(not row['foreignFrameStyleMutations'], 'Unrelated publisher iframe styles were overwritten')
                row['foreignFramesAfterNativeRender'] = len(row['phases']['render'][0]['foreignFrames'])
                row['foreignFrameLimit'] = 'Native GPT may clear existing host children while rendering; this case gates unrelated iframe style writes and pre-render ownership.'
            if mode == 'author-edit':
                page.evaluate('''()=>{const host=document.getElementById('promo-right'),inner=[...host.children].find(e=>e.id.startsWith('google_ads_iframe_'));if(!inner)throw Error('Missing native container');inner.style.margin='auto';inner.style.textAlign='center'}''')
                page.wait_for_timeout(100)
                page.set_viewport_size(dict(width=1760, height=950))
                page.wait_for_timeout(600)
                row['phases']['publisherEditResize'] = measurements(page)
                inner = row['phases']['publisherEditResize'][0]['nativeChildren'][0]
                require('auto' in inner['inlineStyle'] and inner['styles']['textAlign'] == 'center', 'Runtime overwrote a publisher native-child edit outside render')
                require('margin: auto' in inner['inlineStyle'], 'Publisher margin:auto edit was overwritten')
                audit_check(row, 'publisher styles after native-child edit', lambda: check_styles(baseline, row['phases']['publisherEditResize'], placement, preserve_min_height=mode not in ('auto', 'zero', 'auto-override', 'import-zero', 'import-zero-fallback')))
                row['publisherNativeChildEditPreserved'] = True
            if mode == 'repeat':
                page.add_script_tag(content=source.decode('utf-8'))
                page.wait_for_timeout(1300)
                require(len(native_events(page, 'slotRequested')) == 1 and len(row['network']) == 1, 'Repeated initialization duplicated the first request')
                row['phases']['repeat'] = measurements(page)
                audit_check(row, 'publisher styles after repeat initialization', lambda: check_styles(baseline, row['phases']['repeat'], placement, preserve_min_height=mode not in ('auto', 'zero', 'auto-override', 'import-zero', 'import-zero-fallback')))
                row['geometry']['repeat'] = audit_check(row, 'actual creative geometry after repeat initialization', lambda: check_geometry(row['phases']['repeat'], placement))
            if mode.startswith('geometry'):
                page.set_viewport_size(dict(width=1760, height=950))
                page.wait_for_timeout(450)
                row['phases']['resize'] = measurements(page)
                audit_check(row, 'publisher styles after resize', lambda: check_styles(baseline, row['phases']['resize'], placement, preserve_min_height=mode not in ('auto', 'zero', 'auto-override', 'import-zero', 'import-zero-fallback')))
                row['geometry']['resize'] = audit_check(row, 'actual creative geometry after resize', lambda: check_geometry(row['phases']['resize'], placement))
                require(len(native_events(page, 'slotRequested')) == 1 and len(row['network']) == 1, 'Resize duplicated the initial request')
                page.evaluate('(path)=>{const slots=googletag.pubads().getSlots().filter(slot=>slot.getAdUnitPath()===path);if(slots.length!==1)throw Error("Expected one native slot");googletag.pubads().refresh(slots)}', path)
                wait_render(page, expected=2)
                row['phases']['manualGptRefresh'] = measurements(page)
                audit_check(row, 'publisher styles after manual native GPT refresh', lambda: check_styles(baseline, row['phases']['manualGptRefresh'], placement, preserve_min_height=mode not in ('auto', 'zero', 'auto-override', 'import-zero', 'import-zero-fallback')))
                row['geometry']['manualGptRefresh'] = audit_check(row, 'actual creative geometry after manual native GPT refresh', lambda: check_geometry(row['phases']['manualGptRefresh'], placement))
                require(len(native_events(page, 'slotRequested')) == 2 and len(row['network']) == 2, 'Manual GPT refresh did not produce exactly one additional request')
                row['refreshKind'] = 'Explicit pubads().refresh; fixture scheduled refresh is disabled'
        row['events'] = native_events(page)
        row['readiness'] = page.evaluate('window.__AD_CONTAINER_READINESS?.inspect?.()||null')
        row['browserErrors'] = page.evaluate('__browserErrors')
        row['forbidden'] = page.evaluate('__forbidden')
        require(not row['pageErrors'] and not row['browserErrors'], 'Page JavaScript error')
        require(not row['forbidden'], 'Prebid was used by the AdX-only generic fixture')
        require(not row.get('checkFailures'), '; '.join(failure['check'] + ': ' + failure['error'] for failure in row.get('checkFailures', [])))
        row['passed'] = True
    except Exception as error:
        row.update(error=str(error), traceback=traceback.format_exc())
        try:
            row['events'] = native_events(page)
            row['failureMeasurement'] = measurements(page)
            row['readiness'] = page.evaluate('window.__AD_CONTAINER_READINESS?.inspect?.()||null')
        except Exception:
            pass
    finally:
        ctx.close()
    print(program, case, 'PASS' if row['passed'] else 'FAIL ' + row.get('error', ''), flush=True)
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('package', type=Path, nargs='?', default=ROOT / '.generated/runtime339-acceptance/generic')
    parser.add_argument('--browser', choices=('chromium', 'firefox', 'webkit'), default='chromium')
    parser.add_argument('--json', type=Path, required=True)
    parser.add_argument('--evidence-label', default='Local generated artifact; hosted ZIP qualification is separate')
    parser.add_argument('--case', choices=[case[0] for case in CASES + LIFECYCLE_CASES])
    parser.add_argument('--file', choices=('ads.js', 'ads.min.js'))
    parser.add_argument('--include-lifecycle', action='store_true', help='Also check late consent, no-fill and a closed position')
    args = parser.parse_args()
    files = ('ads.js', 'ads.min.js')
    before = {name: digest((args.package / name).read_bytes()) for name in files}
    gpt, response, pin = load_sdk()
    cases = CASES + (LIFECYCLE_CASES if args.include_lifecycle else [])
    if args.case:
        cases = [case for case in CASES + LIFECYCLE_CASES if case[0] == args.case]
    report = dict(scope=__doc__, runnerSha256=digest(Path(__file__).read_bytes()), browser=args.browser, artifactDirectory=str(args.package.resolve()),
                  hashesBefore=before, sdk=pin, cases=[], evidenceLabel=args.evidence_label,
                  networkPolicy='Every HTTP request intercepted before navigation, fulfilled locally or aborted; WebSockets closed; no route.continue().',
                  limits=['Synthetic creative responses are not campaign delivery.',
                          'Each case uses one logical placement; the duplicate case has two physical copies.',
                          'Manual native GPT refresh checks render geometry; scheduled refresh is disabled in this generic fixture.',
                          'Available-space fitting requires its own explicit fixture option and is not claimed by these cases.',
                          'Same-host replacement and active physical-duplicate switching remain separate acceptance cases.'])
    manifest = args.package / 'manifest.json'
    if manifest.exists():
        report['fixtureManifestSha256'] = digest(manifest.read_bytes())
        values = json.loads(manifest.read_bytes())
        report['fixtureRuntime'] = values.get('runtime')
        report['fixtureScope'] = values.get('scope') or values.get('kind')
        report['completeReleaseManifest'] = values.get('completeRelease')
        for name in files:
            require(values['files'][name]['sha256'] == before[name], 'Candidate differs from generated fixture manifest: ' + name)
        config_path = args.package / 'config.json'
        if config_path.exists():
            config_bytes = config_path.read_bytes()
            config = json.loads(config_bytes)
            require(values['files']['config.json']['sha256'] == digest(config_bytes), 'Public config differs from its artifact manifest')
            require(config['runtime'] == values['runtime'], 'Public config and manifest runtime pins differ')
            for placement in PLACEMENTS.values():
                binding = config['publisherBindings'].get(placement['dom'])
                require(binding == dict(code=placement['logical'], domId=placement['dom'], gamPath=GAM_ROOT + placement['gam'], position=placement['position']), 'Public binding differs from the independent generic namespace: ' + placement['logical'])
            inherited_policy = config.get('layoutPolicies', {}).get('InheritedRectangle')
            require(inherited_policy is None or inherited_policy.get('centering', 'inherit') == 'inherit', 'InheritedRectangle unexpectedly has an explicit centering policy')
            report['fixtureConfigSha256'] = digest(config_bytes)
            report['fixtureContract'] = dict(runtime=config['runtime'], bindings=config['publisherBindings'], layoutPolicies=config.get('layoutPolicies', {}))
    try:
        with sync_playwright() as playwright:
            launch = dict(headless=True)
            if args.browser == 'chromium':
                launch.update(executable_path=os.getenv('CHROMIUM_PATH') or ('/tmp/chromium' if Path('/tmp/chromium').is_file() else None), args=['--disable-dev-shm-usage', '--disable-gpu'])
            browser = getattr(playwright, args.browser).launch(**launch)
            report['browserVersion'] = browser.version
            for name in files:
                if args.file and args.file != name:
                    continue
                source = (args.package / name).read_bytes()
                for case, placement, mode in cases:
                    report['cases'].append(run_case(browser, source, name, case, placement, mode, gpt, response))
            browser.close()
    except Exception as error:
        report.update(startupError=str(error), traceback=traceback.format_exc())
    report['hashesAfter'] = {name: digest((args.package / name).read_bytes()) for name in files}
    report['programBytesUnchanged'] = report['hashesAfter'] == before
    report['passed'] = sum(row['passed'] for row in report['cases'])
    report['total'] = len(report['cases'])
    report['expectedCases'] = len(cases) * (1 if args.file else 2)
    report['complete'] = (report['total'] == report['expectedCases'] and report['passed'] == report['total']
                          and report['programBytesUnchanged'] and 'startupError' not in report)
    args.json.parent.mkdir(parents=True, exist_ok=True)
    args.json.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')
    print(json.dumps(dict(browser=report.get('browserVersion'), passed=report['passed'], total=report['total'],
                          expected=report['expectedCases'], programBytesUnchanged=report['programBytesUnchanged'], complete=report['complete'])))
    return int(not report['complete'])


if __name__ == '__main__':
    raise SystemExit(main())
