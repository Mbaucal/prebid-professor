"""Offline R01/R03 regression on unchanged 3.40.0 display ZIPs (or expanded folders).

The 3.39 threshold probe measured the reserved div. This suite keeps that case and
also tests the actual creative boundary, which differs on tall reservations.
"""
import argparse
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = ROOT / 'tests/support/runtime339-reference'


def reference(publisher):
    relative = 'biz/biz_qa/verify_biz.py' if publisher == 'biz' else 'alo/tests/verify_alo.py'
    spec = importlib.util.spec_from_file_location('reference_' + publisher, REFERENCE / relative)
    harness = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(harness)
    harness.COMPAT = True
    harness.TAG_MODE = 'compatible'
    return harness


h = reference('biz')
URL = 'https://offline.invalid/'
HTML = """<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0}iframe{display:block;border:none}#P1{width:300px;min-height:250px}</style></head>
<body><div style="height:40px"></div><div data-dom="P1" data-copy="active">
<div id="P1" class="wrapperAd"></div></div><div style="height:3000px"></div></body></html>"""
PROBE = """() => {
  const visible = el => {
    const {width,height,top,bottom,left,right}=el.getBoundingClientRect();
    const area=Math.max(0,Math.min(innerWidth,right)-Math.max(left,0)) *
               Math.max(0,Math.min(innerHeight,bottom)-Math.max(top,0));
    return {width,height,top,pct:100*area/(width*height)};
  };
  window.capture=()=>({host:visible(P1),creative:visible(P1.querySelector('iframe')),at:Date.now()});
  const service=googletag.pubads(), send=service.refresh;
  window.delivery=[];
  service.refresh=function(slots,opts){
    if(!Array.isArray(slots)||slots.length!==1) throw Error('Unexpected or empty GPT list');
    if(delivery.length)delivery.push(capture());
    else delivery.push({at:Date.now()});
    return send.call(this,slots,opts);
  };
  window.moveAd=(mode,pct,event=true)=>{
    const node=mode==='reserve'?P1:P1.querySelector('iframe');
    const box=node.getBoundingClientRect();
    if(mode==='side')node.style.transform='translateX(-1500px)';
    else scrollTo(0,scrollY+box.top+Math.ceil(box.height*(100-pct)/100)+(pct===0?300:0));
    if(event)__emitGpt('slotVisibilityChanged',{slot:__fixture.slots[0],inViewPercentage:pct});
    return capture();
  };
}"""


def digest(data):
    return hashlib.sha256(data).hexdigest()


def programs(path):
    if path.is_dir():
        return {name: (path / name).read_bytes() for name in ['ads.js', 'ads.min.js']}
    with ZipFile(path) as z:
        assert z.testzip() is None
        manifest = json.loads(z.read('manifest.json'))
        assert manifest['runtime']['runtimeVersion'] == '3.40.0'
        for key, meta in manifest['files'].items():
            data = z.read(key)
            assert digest(data) == meta['sha256'] and len(data) == meta['byteSize']
        return {name: z.read(name) for name in ['ads.js', 'ads.min.js']}


def scenario(browser, source, case, threshold, report):
    ctx = browser.new_context(service_workers='block', viewport={'width': 1366, 'height': 920})
    page = ctx.new_page()

    def handle(route):
        if route.request.url == URL and route.request.is_navigation_request() and route.request.frame == page.main_frame:
            return route.fulfill(content_type='text/html', body=HTML.replace('min-height:250px', 'min-height:600px') if case == 'reserve' else HTML)
        report['networkAttempts'] += 1
        route.abort()

    def reject(ws):
        report['networkAttempts'] += 1
        ws.close()

    ctx.route('**/*', handle)
    ctx.route_web_socket('**/*', reject)
    page.on('pageerror', lambda err: report['errors'].append(str(err)[:240]))
    try:
        page.goto(URL, wait_until='domcontentloaded')
        clock = dt.datetime(2026, 12, 20, 12, tzinfo=dt.timezone.utc)
        page.clock.install(time=clock)
        page.clock.pause_at(clock + dt.timedelta(minutes=1))
        page.add_script_tag(content=h.STUB)
        page.evaluate(PROBE)
        page.add_script_tag(content='let adsKeywords={category:"QA",pageType:"article",articleTags:["A","B"]};')
        page.add_script_tag(content=source)
        page.clock.run_for(1500)
        page.evaluate('()=>__emitCmp({cmpStatus:"loaded",eventStatus:"cmpuishown",gdprApplies:true,tcString:""})')
        page.clock.run_for(500)
        assert page.evaluate('__fixture.cmp.length>0 && delivery.length===0')
        page.evaluate('tc=>__emitCmp(tc)', h.DECIDED)
        page.clock.run_for(2100)
        assert page.evaluate('delivery.length===1 && __fixture.wire.length===1')
        origin = page.evaluate('()=>moveAd("creative",100)')
        assert origin['creative']['pct'] == 100
        report['t0'] = origin['at']
        if case in ('reserve', 'threshold', 'after-exit', 'within-band'):
            kind = 'reserve' if case == 'reserve' else 'creative'
            if case == 'after-exit':
                report['exit'] = page.evaluate('()=>moveAd("creative",0)')
                assert report['exit']['creative']['pct'] == 0
                page.clock.run_for(1500)
            report['below'] = page.evaluate('([kind,pct])=>moveAd(kind,pct)', [kind, threshold-1])
            if case in ('within-band', 'after-exit'):
                assert 10 < report['below']['creative']['pct'] < threshold
            page.clock.run_for(40000)
            assert page.evaluate('delivery.length===1')
            at = report['threshold'] = page.evaluate('([kind,pct])=>moveAd(kind,pct)', [kind, threshold])
            if case != 'reserve':
                assert abs(at['creative']['pct']-threshold) < 0.01
            else:
                assert abs(at['host']['pct']-threshold) < 0.01
                assert at['host']['height'] == 600 and at['creative']['height'] == 250
                assert at['creative']['pct'] < threshold
            page.clock.run_for(36000)
            expected = 1 if case == 'reserve' else 3 if case == 'within-band' else 2
        else:
            elapsed = 0
            if case != 'stay':
                elapsed = 20000 if case == 'early' else 30600
                page.clock.run_for(elapsed)
                assert page.evaluate('delivery.length===1')
                report['exit'] = page.evaluate('c=>moveAd(c,0,c!=="side" && c!=="silent")', case)
                assert report['exit']['creative']['pct'] == 0
            page.clock.run_for(38000-elapsed)
            expected = 2 if case == 'stay' else 1
        report['sent'] = page.evaluate('delivery')
        report['counts'] = page.evaluate('__fixture.wire.map(row=>row.targeting.refresh_count[0])')
        assert len(report['sent']) == expected, report['sent']
        assert report['counts'] == [str(i) for i in range(expected)], report['counts']
        assert all(r['creative']['pct'] >= threshold for r in report['sent'][1:])
        if case == 'stay':
            assert 32000 <= report['sent'][1]['at'] - origin['at'] <= 32030
        if case in ('within-band', 'after-exit'):
            # An active timer continues between exit and entry. A fresh one
            # must first reach entry. Both must meet entry at the actual send.
            first = report['sent'][1]['at'] - report['threshold']['at']
            if case == 'within-band':
                assert 2000 <= first <= 3100
                assert 32000 <= report['sent'][2]['at'] - report['sent'][1]['at'] <= 32100
            else:
                assert 31900 <= first <= 32100
        h.clean(page, report)
        assert not report['errors'] and report['networkAttempts'] == 0
    finally:
        ctx.close()


def controlled_billboard(qa, ctx, source, result):
    """Keep the reference's visibility window independent of runner CPU time."""
    initialize = qa.initial
    clock_type = type(ctx.clock)
    install = clock_type.install
    page = None

    def install_paused(timer):
        # Pause before any wrapper, CMP or creative is loaded. Pausing after
        # an iframe starts its own clock can race the host under CI load.
        origin = dt.datetime(2026, 12, 20, 12, tzinfo=dt.timezone.utc)
        install(timer, time=origin)
        timer.pause_at(origin + dt.timedelta(minutes=1))

    def before_exposure(*args):
        nonlocal page
        # The historical fixture installs a running clock. Six 30s dwells,
        # 2s batches and 20ms simulated renders leave <1s of headroom in
        # its 192.8s visible window. Only run_for advances simulated time.
        with patch.object(clock_type, 'install', install_paused):
            page = initialize(*args)
        result['exposureStart'] = page.evaluate('Date.now()')
        return page

    qa.initial = before_exposure
    try:
        qa.billboard(ctx, source, result)
        result['exposureMs'] = page.evaluate('Date.now()') - result['exposureStart']
        assert result['exposureMs'] == 192800, result['exposureMs']
    finally:
        qa.initial = initialize


def additional(browser, engine, name, script, publisher):
    """Replay all other preserved additional tests. The reserve + threshold pair replaces the old host-only check."""
    qa = h if publisher == 'biz' else reference('alo')
    cases = [('hidden', w) for w in (390, 768, 1366)]
    cases += [('sticky', w) for w in (390, 1920)] + [('billboard', w) for w in (390, 1366)]
    actions = {'hidden': qa.hidden_late, 'sticky': qa.sticky_lifecycle, 'billboard': qa.billboard}
    if publisher == 'biz':
        cases += [('refresh', w) for w in (999, 1366)] + [('empty', w) for w in (390, 1920)]
        cases += [('branding', w) for w in (1600, 1899, 1900, 1920)]
        actions.update(empty=qa.empty, branding=qa.branding)
        refresh_layout = ('refresh', 'branding')
    else:
        actions['billboard'] = lambda ctx, source, result: controlled_billboard(qa, ctx, source, result)
        refresh_layout = ('wide', 'pixel', 'banner', 'empty')
        cases += [(mode, w) for mode in refresh_layout for w in (1201, 1920)]
    assert len(cases) == 15
    source = script.decode()
    for mode, width in cases:
        qa.LAYOUT = 'billboard' if mode == 'billboard' else 'refresh' if mode in refresh_layout else 'flex'
        result = dict(file=name, sha256=digest(script), case=mode, scenario=mode, width=width, networkAttempts=0,
                      errors=[], passed=False)
        ctx = browser.new_context(offline=engine == 'chromium', service_workers='block',
                                  viewport={'width': width, 'height': 1200})
        ctx.route('**/*', lambda route: route.abort())
        try:
            if mode in actions:
                actions[mode](ctx, source, result)
            else:
                qa.refresh(ctx, source, mode, result)
            assert result['networkAttempts'] == 0
            result['passed'] = True
        except Exception as exc:
            result['errors'].append(repr(exc)[:500])
        finally:
            ctx.close()
        print(name, mode, width, 'PASS' if result['passed'] else result['errors'], flush=True)
        yield result


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('package', type=Path)
    parser.add_argument('--inherited-hysteresis', action='store_true',
                        help='Bizportal TEST defaults: enter 70, exit 10, accumulate, 2s batch. Test warm and cold entry.')
    parser.add_argument('--also-additional', action='store_true',
                        help='Include 30 unchanged historical non-threshold cases for this publisher')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--browser', choices=['chromium', 'firefox', 'webkit'], default='chromium')
    parser.add_argument('--publisher', choices=['biz', 'alo'], default='biz')
    args = parser.parse_args()
    data = programs(args.package)
    reports = []
    output = {'browser': args.browser, 'publisher': args.publisher, 'syntheticDemand': True, 'cases': reports}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        kind = getattr(pw, args.browser)
        executable = os.getenv('CHROMIUM_PATH') if args.browser == 'chromium' else kind.executable_path
        browser = kind.launch(headless=True, executable_path=executable or None)
        output['version'] = browser.version
        cases = ['stay', 'early', 'late', 'silent', 'side', 'reserve', 'threshold']
        if args.inherited_hysteresis:
            assert args.publisher == 'biz'
            cases[-1:] = ['after-exit', 'within-band']
        for name, script in data.items():
            for case in cases:
                result = {'file': name, 'sha256': digest(script), 'scenario': case, 'networkAttempts': 0,
                          'errors': [], 'passed': False}
                reports.append(result)
                try:
                    scenario(browser, script.decode(), case, 70 if args.publisher == 'biz' else 60, result)
                    result['passed'] = True
                except Exception as exc:
                    result['errors'].append(repr(exc)[:500])
                print(name, case, 'PASS' if result['passed'] else result['errors'], flush=True)
                args.out.write_text(json.dumps(output, indent=2))
            if args.also_additional:
                reports.extend(additional(browser, args.browser, name, script, args.publisher))
                args.out.write_text(json.dumps(output, indent=2))
        browser.close()
    assert len(reports) == (44 if args.also_additional else 14) + (2 if args.inherited_hysteresis else 0)
    assert programs(args.package) == data
    assert all(row['passed'] for row in reports)


if __name__ == '__main__':
    run()
