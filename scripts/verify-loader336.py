"""Compare the two generated loaders with simulated libraries and intercepted HTTP."""
import asyncio
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
HOST = 'https://publisher.invalid/'
SOURCES = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', """
import {adRuntimeLoaderSource as v2} from './shared/integration-kit-v2/build.mjs';
import {adRuntimeLoaderSource as v3} from './shared/integration-kit-v3/build.mjs';
console.log(JSON.stringify({v2,v3}));
"""], cwd=ROOT))
LIBRARIES = {
    'gpt.js': 'window.googletag = {apiReady:true};',
    'prebid.js': 'window.pbjs = {version:"11.34.0", requestBids(){}, setConfig(){}, onEvent(){}};',
    'ads.js': '''window.adRuntime = {
      protocol:"managed-display-v1",beginPage(){},setSignals(){},registerSlot(){},
      disposeSlot(){},disposePage(){},subscribeStatus(){}
    };''',
}


async def exercise(browser, version, prebid=True, hints=True):
    context = await browser.new_context(service_workers='block')
    page = await context.new_page()
    errors, requests, blocked = [], [], []
    page.on('pageerror', lambda e: errors.append(str(e)))

    async def intercept(route):
        url = urlsplit(route.request.url)
        name = url.path[1:]
        if not route.request.url.startswith(HOST) or (name and name not in LIBRARIES):
            blocked.append(route.request.url)
            return await route.abort()
        if not name:
            return await route.fulfill(content_type='text/html', body='<!DOCTYPE html><link rel="icon" href="data:,">')
        requests.append(name)
        # Separate the network path from the execution path. Hints must never
        # execute even if the last dependency is first to finish downloading.
        await asyncio.sleep({'gpt.js': .32, 'prebid.js': .18, 'ads.js': .13}[name])
        await route.fulfill(content_type='application/javascript', headers={'Cache-Control': 'public, max-age=60'},
                            body=LIBRARIES[name] + 'window.order.push(' + json.dumps(name) + ');')

    await context.route('**/*', intercept)
    await page.goto(HOST)
    proof = await page.evaluate("""async ({source,prebid,hints}) => {
      const {loadAdRuntime} = await import(URL.createObjectURL(new Blob([source], {type:'text/javascript'})));
      window.order = [];
      const options = {runtimeUrl:'/ads.js?v=1',gptUrl:'/gpt.js',nonce:'n1'};
      if (prebid) Object.assign(options,{prebidUrl:'/prebid.js?v=2',prebidVersion:'11.34.0'});
      if (!hints) options.preloadScripts = false;
      const start = performance.now();
      const first = loadAdRuntime(options), second = loadAdRuntime(options);
      const preloads = Array.from(document.querySelectorAll('link[rel=preload]'),node=>node.href);
      const runtime = await first;
      return {ms: Math.round(performance.now()-start), preloads, order, same: first===second && runtime===window.adRuntime,
        cleanup: document.querySelectorAll('link[rel=preload]').length===0,
        scripts:Array.from(document.scripts, node=>({src:node.src,nonce:node.nonce})),
        resources:performance.getEntriesByType('resource').filter(e=>e.name.startsWith(location.origin))
          .map(e=>({path:new URL(e.name).pathname,start:e.startTime,end:e.responseEnd,type:e.initiatorType}))};
    }""", {'source': SOURCES[version], 'prebid': prebid, 'hints': hints})
    await context.close()
    expected = ['gpt.js', 'prebid.js', 'ads.js'] if prebid else ['gpt.js', 'ads.js']
    assert not errors and not blocked, (errors, blocked)
    assert sorted(requests) == sorted(expected), (requests, proof)
    assert proof['order'] == expected and proof['same'] and proof['cleanup'], proof
    assert all(row['nonce'] == 'n1' for row in proof['scripts']), proof
    hinted = version == 'v3' and hints
    assert proof['preloads'] == ([row['src'] for row in proof['scripts'][1:]] if hinted else []), proof
    by_path = {row['path']: row for row in proof['resources']}
    assert all((by_path['/' + key]['start'] < by_path['/gpt.js']['end']) == hinted for key in expected[1:]), proof
    return {'loader': version, 'prebid': prebid, 'hints': hinted, 'requests': requests, **proof}


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True)
        rows = [await exercise(browser, version, pb) for pb in (False, True) for version in ('v2', 'v3')]
        rows.append(await exercise(browser, 'v3', hints=False))
        print(json.dumps({'browser': browser.version, 'scope': 'Synthetic HTTP timings only', 'externalHTTP': 0, 'results': rows}))
        await browser.close()


if __name__ == '__main__':
    asyncio.run(main())
