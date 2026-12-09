"""Check the actual production native module without enabling an owner or demand."""
import argparse
import hashlib
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright


def run(browser, source, mode):
    context = browser.new_context()
    network = []
    errors = []
    context.route('**/*', lambda route: route.fulfill(content_type='text/html', body='<!doctype html><html><body></body></html>')
                  if route.request.url == 'https://off401.example.invalid/' else (network.append(route.request.url), route.abort()))
    page = context.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        page.goto('https://off401.example.invalid/')
        result = page.evaluate("""async ({source,mode}) => {
          const added=[], observers=[];
          const add=window.addEventListener.bind(window), Observer=window.MutationObserver;
          window.addEventListener=(name,...args)=>{added.push(name);return add(name,...args);};
          window.MutationObserver=function(...args){observers.push(1);return new Observer(...args);};
          window.MutationObserver.prototype=Observer.prototype;
          if(mode==='no-weakref') window.WeakRef=undefined;
          if(mode==='no-observer') window.MutationObserver=undefined;
          const queued=[];
          window.googletag={cmd:{push(callback){queued.push(callback);}}};
          window.eval(source);
          await new Promise(resolve=>setTimeout(resolve,25));
          const api=window.pbjs.adViewability, descriptor=Object.getOwnPropertyDescriptor(window.pbjs,'adViewability');
          const emitted=[];window.pbjs.onEvent('bidViewable',value=>emitted.push(value));
          if(window.pbjs.viewability401Qa!==undefined) throw Error('Synthetic audit API leaked into production');
          if(!api || api.protocol!=='ad-viewability-1' || api.prebidVersion!=='11.34.0') throw Error('Missing native protocol');
          if(!Object.isFrozen(api) || descriptor.writable || descriptor.configurable || descriptor.enumerable) throw Error('Mutable public protocol');
          if(mode!=='off' && api.createOwner({siteId:'synthetic-site',firePixels:false,getConsent:()=>({ready:true,epoch:1})})!==null) throw Error('Unsupported browser created an owner');
          await new Promise(resolve=>setTimeout(resolve,25));
          if(queued.length || added.includes('pagehide') || observers.length || emitted.length) throw Error('Inert path installed feature work');
          return {mode,protocol:api.protocol,queuedGptCallbacks:queued.length,mutationObservers:observers.length,
            pagehideListeners:added.filter(name=>name==='pagehide').length,localViewabilityEvents:emitted.length,passed:true};
        }""", {'source': source, 'mode': mode})
        assert not errors and not network, {'errors': errors, 'network': network}
        return result | {'errors': errors, 'unexpectedNetwork': network}
    finally:
        context.close()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prebid', type=Path, required=True)
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    source=args.prebid.read_text()
    manifest=json.loads(args.manifest.read_text())
    report={'passed':False,'cases':[],'scope':'Actual production module; no owner, auction, publisher activation or paid traffic.'}
    try:
        assert hashlib.sha256(source.encode()).hexdigest()==manifest['buildSha256']
        assert manifest['kind']=='ad-prebid-build-candidate' and 'viewability401Qa' not in manifest['modules']
        with sync_playwright() as playwright:
            browser=playwright.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
            try:
                report['cases']=[run(browser,source,mode) for mode in ['off','no-weakref','no-observer']]
            finally:
                browser.close()
        report['passed']=all(case['passed'] for case in report['cases']) and len(report['cases'])==3
    except Exception as error:
        import traceback
        report.update(error=repr(error),traceback=traceback.format_exc())
    (args.out/'report.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':report['passed'],'cases':len(report['cases']),'report':str(args.out/'report.json')}))
    return 0 if report['passed'] else 1


if __name__=='__main__':
    raise SystemExit(main())
