"""Deterministic clock-race counterexample and paused-driver control (no live ads).

Only the pinned Playwright clock scheduler is interleaved; generated application
bytes, scrolls, fourteen 10-second advances and the five-request requirement stay
unchanged. This reproduces a driver failure class, not the untraced 23 Nov event.
"""
import argparse
import ast
import hashlib
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright
from gam_reporting_driver import CLOCK_START, SNAPSHOT, install_clock


ROOT = Path(__file__).resolve().parent.parent


def fixture_literals():
    """Use the actual driver's literal page and bidder hook without running it."""
    result = {}
    tree = ast.parse((ROOT / 'scripts/verify-gam-reporting.py').read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and target.id in ['html', 'hook']:
                    result[target.id] = ast.literal_eval(node.value)
    assert set(result) == {'html', 'hook'}, 'Review changed reporting driver fixtures.'
    return result


SCHEDULE = r"""() => {
  const controller = window.__pwClock.controller;
  if (typeof controller._advanceNow !== 'function' ||
      typeof controller._embedder?.setTimeout !== 'function')
    throw new Error('Review changed pinned Playwright clock internals.');
  window.__clockProbe = {armed:false, held:false, release:[], rewinds:[], heldAt:null};
  const probe = __clockProbe;
  const timer = controller._embedder.setTimeout;
  controller._embedder.setTimeout = function(callback, delay) {
    // Establish this yield BEFORE any manual run_for call. In paused mode no
    // realtime scheduler exists, so the same hook never holds a manual yield.
    if (controller._realTime && probe.armed && !probe.held && delay === undefined) {
      probe.held = true;
      probe.heldAt = {ticks:controller._now.ticks, at:controller._now.time};
      probe.release.push(callback);
      return () => {};
    }
    return timer(callback, delay);
  };
  const advance = controller._advanceNow;
  controller._advanceNow = function(to) {
    if (to < this._now.ticks && probe.rewinds.length < 8)
      probe.rewinds.push({from:this._now.ticks, to, delta:to-this._now.ticks});
    return advance.call(this, to);
  };
}"""


def exercise(browser, fixtures, literals, engine, mode, result):
    program = fixtures / f'gam-overlay-{engine}.min.js'
    source = program.read_bytes()
    page = browser.new_page(viewport={'width':1280, 'height':900})
    errors, external, timeline = [], [], []
    result.update({'generatedSha256':hashlib.sha256(source).hexdigest(),
                   'timeline':timeline, 'errors':errors, 'external':external})
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/*', lambda route: (external.append(route.request.url), route.abort()))
    def record(label):
        timeline.append({'phase':label, **page.evaluate(SNAPSHOT)})
    try:
        if mode == 'paused':
            install_clock(page)
        else:
            # Counterfactual: correct epoch, but the original auto clock mode.
            page.clock.install(time=CLOCK_START)
        page.set_content(literals['html'])
        page.evaluate(SCHEDULE)
        page.evaluate("window.__mode='valid';window.__testOptions={takeoverResult:'filled'}")
        page.add_script_tag(content=(ROOT/'tests/runtime/mock-ad-libraries.js').read_text())
        page.add_script_tag(content=literals['hook'])
        page.add_script_tag(content=source.decode())
        page.clock.run_for(1800)
        page.wait_for_timeout(100)
        if page.locator('#adsx-takeover-close').is_visible():
            page.locator('#adsx-takeover-close').click()
        page.evaluate('scrollTo(0,1650)')
        page.wait_for_timeout(100)
        page.clock.run_for(500)
        page.evaluate('scrollTo(0,2600)')
        page.wait_for_timeout(100)
        page.clock.run_for(1000)
        page.evaluate('scrollTo(0,0)')
        page.wait_for_timeout(100)
        page.clock.run_for(200)
        page.evaluate("__testAds.emit('slotVisibilityChanged',{slot:adSlots.Billboard,inViewPercentage:100})")
        record('visible-before-dwell')
        # One ordinary zero-delay timer gives the realtime scheduler a callback.
        # Holding its native yield models a late continuation, without changing
        # any generated timer, visibility decision or ad request.
        page.evaluate('__clockProbe.armed=true;setTimeout(()=>{},0)')
        if mode == 'auto':
            page.wait_for_function('__clockProbe.held', polling=10, timeout=2000)
        for index in range(14):
            page.evaluate("document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}))")
            page.clock.run_for(10000)
            if index == 2:
                page.evaluate('__clockProbe.armed=false;__clockProbe.release.splice(0).forEach(callback=>callback())')
                page.wait_for_timeout(20)
            record('dwell-'+str(index+1))
        probe = page.evaluate('({held:__clockProbe.held,heldAt:__clockProbe.heldAt,rewinds:__clockProbe.rewinds})')
        count = len(timeline[-1]['requests'])
        elapsed = timeline[-1]['at'] - timeline[0]['at']
        result.update({'actualDwellMs':elapsed, 'nominalDwellMs':140000,
                       'billboardRequests':count, **probe})
        assert not errors and not external, {'errors':errors, 'external':external}
        if mode == 'auto':
            assert probe['held'] and probe['rewinds'], probe
            assert elapsed < 140000 and count == 4, {'elapsed':elapsed, 'requests':count}
        else:
            assert not probe['held'] and not probe['rewinds'], probe
            assert elapsed == 140000 and count >= 5, {'elapsed':elapsed, 'requests':count}
            assert all(right['at'] >= left['at'] for left,right in zip(timeline,timeline[1:]))
        result['passed'] = True
        return result
    except Exception as error:
        result['error'] = str(error)
        try:
            record('failure')
            result['probeAtFailure'] = page.evaluate('window.__clockProbe ? ({held:__clockProbe.held,heldAt:__clockProbe.heldAt,rewinds:__clockProbe.rewinds}) : null')
        except Exception as trace_error:
            result['traceError'] = str(trace_error)
        raise
    finally:
        page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixtures', type=Path, default=ROOT/'.generated/reporting-evidence')
    parser.add_argument('--out', type=Path, default=ROOT/'.generated/reporting-evidence/clock-regression')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    results = []
    report = {'scope':'Synthetic local Chromium; controlled Playwright scheduler ordering',
              'historicalCause':'Unknown: no original failing engine/timeline exists.',
              'results':results, 'passed':False}
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=True,
                executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox'])
            try:
                literals = fixture_literals()
                for engine in ['base', 'reporting']:
                    for mode in ['auto', 'paused']:
                        result = {'engine':engine, 'clock':mode, 'passed':False}
                        results.append(result)
                        exercise(browser,args.fixtures,literals,engine,mode,result)
                        print(f"PASS clock control {engine}/{mode}: {result['billboardRequests']} requests, {result['actualDwellMs']} ms", flush=True)
            finally:
                browser.close()
        report['passed'] = True
    except Exception as error:
        report['error'] = str(error)
        raise
    finally:
        (args.out/'results.json').write_text(json.dumps(report,indent=2)+'\n')


if __name__ == '__main__':
    main()
