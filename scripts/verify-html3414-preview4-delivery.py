"""MBA-534. Original saved wrapper bytes in each engine. All traffic intercepted.
The two delivery paths are AdX-only and native SDK load failure with GAM recovery.
No third-party code runs. The Node suite covers bid, no-bid and timeout events.
"""
import argparse
import hashlib
import json
import os
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
VERSION = '3.41.4-preview.4'
ORIGIN = 'https://publisher.fixture.invalid'
HTML = """<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><title>Targeting test</title>
<div class="wrapperAd" style="width:320px;height:250px" id="publisher-primary"></div>
<div class="wrapperAd" style="width:320px;height:250px" id="publisher-peer"></div>
<script src="/wrapper.js"></script><script src="/mock.js"></script>"""
CONSENT = """() => {
 const listeners = [];
 window.adsKeywords = {category:'News'};
 window.__tcfapi = (cmd, version, cb) => {
   if (cmd==='addEventListener') listeners.push(cb);
   else if(cmd==='ping') cb({cmpStatus:'loaded',cmpLoaded:true,apiVersion:'2.0'},true);
   else if(cmd==='removeEventListener') cb(true,true);
   else cb(null,false);
 };
 window.decide = () => listeners.forEach((cb,i)=>cb({listenerId:i+1,cmpStatus:'loaded',
   gdprApplies:false,eventStatus:'tcloaded'},true));
}"""
GPT = """(() => {
 const slots=[], g=window.googletag, commands=g.cmd.slice();
 const state=window.receipt={requests:[],settings:{},clears:0};
 function api(settings){
   const targeting={publisher_key:'retain'};
   return {
     setConfig(data){
       for (const [k,v] of Object.entries(data)){
         if(k!=='targeting'){settings[k]=v;continue;}
         if(v==null){state.clears++;continue;}
         for(const [key,item] of Object.entries(v)){
           if(item===null) delete targeting[key]; else targeting[key]=item;
         }
       }
     },
     getConfig(){return {targeting:{...targeting}};}
   };
 }
 const service={
   getSlots:()=>slots.slice(),addEventListener(){return this;},removeEventListener(){},
   setPrivacySettings(){},updateCorrelator(){},
   refresh(list){
     state.requests.push({settings:{...state.settings},page:g.getConfig('targeting').targeting,
       slots:list.map(s=>({id:s.getSlotElementId(),
         parent:document.getElementById(s.getSlotElementId()).closest('[id^="publisher-"]').id,
         path:s.getAdUnitPath(),keys:s.getConfig('targeting').targeting}))});
   }
 };
 Object.assign(g,api(state.settings),{apiReady:true,pubadsReady:true,pubads:()=>service,
   enableServices(){},display(){},destroySlots(){return true;},
   sizeMapping(){const items=[];return {addSize(a,b){items.push([a,b]);return this;},build:()=>items};},
   defineSlot(path,sizes,id){
     const slot={...api({}),addService(){return this;},defineSizeMapping(){return this;},
       getAdUnitPath:()=>path,getSlotElementId:()=>id,getSizes:()=>sizes,getResponseInformation:()=>null};
     slots.push(slot);return slot;
   }
 });
 g.cmd={push(fn){fn();return 1;}};
 for(const fn of commands) fn();
})();"""


def exercise(browser, archive, script, prebid):
    errors, blocked, sdk = [], [], []
    with zipfile.ZipFile(archive) as z:
        code = z.read(script)
        manifest = json.loads(z.read('manifest.json'))
        digest = hashlib.sha256(code).hexdigest()
        assert manifest['runtime']['runtimeVersion'] == VERSION
        assert manifest['files'][script]['sha256'] == digest
        assert ('prebid.js' in z.namelist()) == prebid
    context = browser.new_context(service_workers='block', viewport={'width': 1280, 'height': 850})
    try:
        def intercept(route):
            url = route.request.url
            if url == ORIGIN + '/':
                return route.fulfill(content_type='text/html', body=HTML)
            if url in (ORIGIN + '/wrapper.js', ORIGIN + '/mock.js'):
                return route.fulfill(content_type='application/javascript', body=code if url.endswith('wrapper.js') else GPT)
            if prebid and url == 'https://prebid-professor.mbaucal.workers.dev/geo/v1/country':
                return route.fulfill(headers={'access-control-allow-origin': '*'}, json={'country':'RS'})
            if url == ORIGIN + '/prebid.js':
                sdk.append(url)
            else:
                blocked.append(url)
            route.abort()

        context.route('**/*', intercept)
        context.route_web_socket('**/*', lambda ws: ws.close())
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script('(' + CONSENT + ')()')
        page.goto(ORIGIN + '/')
        page.wait_for_timeout(250)
        assert not errors and page.evaluate('receipt.requests.length===0'), errors
        page.evaluate('decide()')
        page.wait_for_function('receipt.requests.flatMap(req=>req.slots).length>=2', timeout=9000)
        page.wait_for_timeout(250)
        state = page.evaluate('receipt')
        assert not errors and not blocked and len(sdk) == int(prebid), (errors, blocked, sdk)
        assert state['clears'] == 0
        rows = []
        for request in state['requests']:
            assert request['page']['publisher_key'] == 'retain' and 'position' not in request['page']
            assert request['settings']['disableInitialLoad'] and request['settings']['singleRequest']
            for slot in request['slots']:
                keys = slot['keys']
                assert keys['publisher_key'] == 'retain'
                assert not any(k.startswith('hb_') for k in keys)
                rows.append((slot['parent'], slot['path'], keys['position'], keys['refresh_count']))
        assert sorted(rows) == sorted([('publisher-' + name.lower(), '/12345,45678/site/Custom' + name, name, '0')
                                      for name in ['Primary', 'Peer']]), rows
        return dict(name=script, sha256=digest, sdkFailure=prebid, requests=state['requests'])
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', choices=['chromium', 'firefox', 'webkit'], required=True)
    parser.add_argument('--fixture', type=Path, default=ROOT / '.generated/export-html341x')
    args = parser.parse_args()
    with sync_playwright() as p:
        launch = {}
        if args.browser == 'chromium' and os.environ.get('CHROMIUM_PATH'):
            launch['executable_path'] = os.environ['CHROMIUM_PATH']
        browser = getattr(p, args.browser).launch(**launch)
        try:
            rows = []
            for on in (False, True):
                archive = args.fixture / (VERSION + ('-on.zip' if on else '-off.zip'))
                for name in ['ads.js', 'ads.min.js']:
                    rows.append(exercise(browser, archive, name, on))
                    print(args.browser, archive.name, name, 'OK')
            out = args.fixture / args.browser
            out.mkdir(parents=True, exist_ok=True)
            (out / 'preview4-delivery.json').write_text(json.dumps(rows, indent=2) + '\n')
        finally:
            browser.close()


if __name__ == '__main__':
    main()
