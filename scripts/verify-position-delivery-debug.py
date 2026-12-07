"""Existing position diagnostics actions on desktop/narrow; every request stays offline."""
import argparse
import base64
import json
import hashlib
import os
import re
import subprocess
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser()
parser.add_argument('--out', type=Path, default=ROOT / '.generated/position-delivery-debug-evidence')
args = parser.parse_args()
OUT = args.out.resolve()
OUT.mkdir(parents=True, exist_ok=True)
(OUT / 'result.json').unlink(missing_ok=True)
SEED = r'''() => {
 const privateValue='private-user-token-never-export';
 const effects={mutations:[],listenerAdds:0,listenerRemoves:0};
 const listeners=new Map();
 const auctionId='synthetic-auction';
 const units=['Billboard','P1'].map(code=>({code,mediaTypes:{banner:{sizes:code==='Billboard'?[[970,250]]:[[300,250]]}},bids:[{bidder:'openx',params:{unit:'synthetic-'+code}}],ortb2Imp:{ext:{gpid:'inventory/'+code,data:{adslot:code}}}}));
 const events=[{eventType:'auctionInit',args:{auctionId,timestamp:Date.now()-1000,adUnits:units}}];
 for(const unit of units){
  events.push({eventType:'bidRequested',args:{auctionId,bidderCode:'openx',bids:[{bidId:'bid-'+unit.code,auctionId,adUnitCode:unit.code,ortb2Imp:unit.ortb2Imp}],ortb2:{source:{ext:{schain:{ver:'1.0',complete:1,nodes:[{asi:'seller.example.invalid',sid:'synthetic-seller',hp:1}]}}},user:{id:privateValue,ext:{eids:[{source:'private.example.invalid',uids:[{id:privateValue}]}]}}},refererInfo:{page:'https://publisher.example.invalid/?private='+privateValue}}});
  events.push({eventType:'bidResponse',args:{auctionId,bidderCode:'openx',bidder:'openx',requestId:'bid-'+unit.code,adUnitCode:unit.code,cpm:1.2,currency:'EUR',width:unit.code==='Billboard'?970:300,height:250,timeToRespond:50,ad:privateValue,userId:{id5id:privateValue},consentString:privateValue}});
 }
 window.pbjs={version:'11.34.0',adUnits:units,getEvents:()=>events,getConfig:()=>({userSync:{userIds:[{id:privateValue}]}})};
 const reject=name=>(...unused)=>{effects.mutations.push(name);throw Error('Forbidden diagnostic effect: '+name);};
 for(const name of ['requestBids','getHighestCpmBids','getAdserverTargeting','getAdserverTargetingForAdUnitCode','setTargetingForGPTAsync'])window.pbjs[name]=reject(name);
 const slots=units.map(unit=>({getSlotElementId:()=>unit.code,getAdUnitPath:()=>'/123/synthetic/'+unit.code,getSizes:()=>unit.mediaTypes.banner.sizes,getResponseInformation:()=>({lineItemId:101,creativeId:202,advertiserId:303}),getTargetingMap:reject('slot-targeting')}));
 const service={getSlots:()=>slots,refresh:reject('refresh'),addEventListener(name,fn){effects.listenerAdds++;if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},removeEventListener(name,fn){effects.listenerRemoves++;listeners.get(name)?.delete(fn);}};
 window.googletag={apiReady:true,pubads:()=>service,display:reject('display')};
 window.adopsDebug={state:()=>({events:[]}),slot:reject('adopsDebug.slot')};
 window.__AD_BIDDER_RULES={snapshot:()=>({events:units.map(unit=>({auctionId,code:unit.code,bidder:'openx',allowed:true,reason:'allowed',ruleId:'synthetic-rule'}))})};
 window.__AD_BIDDER_ACCOUNTS={snapshot:()=>({accounts:[{bidder:'openx',baseAdapter:'openx',mode:'custom',status:'configured',schain:{nodes:[{asi:'seller.example.invalid',sid:'synthetic-seller',hp:1}]},user:privateValue}]})};
 window.__AD_PLACEMENT={snapshot:()=>({positions:units.map(unit=>({code:unit.code,gpid:'inventory/'+unit.code}))})};
 window.__AD_CONTEXT={snapshot:()=>({enabled:true,outputs:[{destination:'openx',private:privateValue}]})};
 for(const name of ['fetch','XMLHttpRequest','__tcfapi','__gpp','__uspapi'])window[name]=reject(name);
 navigator.sendBeacon=reject('sendBeacon');
 for(const name of ['getItem','setItem','removeItem'])Object.defineProperty(Storage.prototype,name,{value:reject('Storage.'+name),configurable:true});
 window.__fixtureEffects=effects;
 window.__fixtureListenerCount=()=>[...listeners.values()].reduce((n,set)=>n+set.size,0);
 window.__emitPosition=(type,position,detail={})=>{const slot=slots.find(s=>s.getSlotElementId()===position);for(const fn of [...(listeners.get(type)||[])])fn({slot,...detail});};
}'''


def verify(browser, width):
    for suffix in ['json', 'png']:
        (OUT / f'failure-{width}.{suffix}').unlink(missing_ok=True)
    log = (OUT / f'fixture-{width}.log').open('w')
    process = subprocess.Popen(['node', 'scripts/position-delivery-debug-fixture.mjs'], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True)
    ready = json.loads(process.stdout.readline())
    assert ready['ready'], ready
    origin, site = ready['origin'], ready['site']
    endpoint = '/api/publishers/' + site + '/ad-units'
    errors, external, requests, checks, held = [], [], [], [], []
    mode = {'hold': True}
    page = None
    publisher = None

    def check(name, condition=True):
        assert condition, name
        checks.append(name)

    def send(path, method='GET'):
        process.stdin.write(json.dumps({'path': path, 'method': method}) + '\n')
        process.stdin.flush()
        response = json.loads(process.stdout.readline())
        assert 'error' not in response, response
        return response

    def fulfill(route, response):
        route.fulfill(status=response['status'], headers=response['headers'], body=base64.b64decode(response['body']))

    def routing(route):
        request = route.request
        url = urlsplit(request.url)
        if url.scheme + '://' + url.netloc != origin:
            external.append(request.url)
            route.abort()
            return
        requests.append({'path': url.path, 'method': request.method})
        assert request.method == 'GET', requests[-1]
        if mode['hold'] and url.path == endpoint:
            mode['hold'] = False
            held.append(route)
            return
        fulfill(route, send(url.path))

    def shot(name, target=None):
        if target is not None:
            target.scroll_into_view_if_needed()
        check(name + ' has no horizontal overflow', page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
        page.screenshot(path=str(OUT / f'{name}-{width}.png'))

    def card(title):
        return page.get_by_role('article').filter(has=page.get_by_role('heading', name=title, exact=True))

    def copied(command_card):
        command_card.get_by_role('button', name='Copy command', exact=True).click()
        expect(command_card.get_by_role('button', name='✓ Copied', exact=True)).to_be_visible()
        return page.evaluate('window.copiedCommand')

    def command_checks(command_card):
        code = copied(command_card)
        check('copied command has neutral names', not re.search('tessera', code, re.I))
        command_card.get_by_text('Preview command', exact=True).click()
        expect(command_card.locator('pre')).to_have_text(code)
        with page.expect_download() as waiting:
            command_card.get_by_role('button', name='Download .js', exact=True).click()
        check('downloaded command equals preview and clipboard', Path(waiting.value.path()).read_text() == code)
        return code

    try:
        page = browser.new_page(viewport={'width': width, 'height': 1000}, accept_downloads=True)
        page.route('**/*', routing)
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{if(window.clipboardBlocked)throw Error('Synthetic clipboard blocked');if(window.holdCopy)return new Promise((resolve,reject)=>{window.finishCopy=()=>{window.copiedCommand=value;resolve();};window.failCopy=()=>reject(Error('Synthetic delayed clipboard rejection'));});window.copiedCommand=value;}}});")
        page.goto(origin + '/')
        expect(page.get_by_text('Loading Debug Console…', exact=True)).to_be_visible()
        shot('loading')
        assert len(held) == 1
        held.pop().fulfill(status=503, content_type='application/json', body=json.dumps({'error': 'Synthetic positions unavailable'}))
        expect(page.get_by_text('Synthetic positions unavailable', exact=True)).to_be_visible()
        shot('read-error')
        page.get_by_role('button', name='Reload options', exact=True).click()
        expect(page.get_by_role('combobox', name=re.compile(r'^Ad unit scope'))).to_be_visible()
        expect(page.get_by_text('Synthetic positions unavailable', exact=True)).to_have_count(0)
        page.get_by_label('Find command', exact=True).fill('position delivery')
        snapshot_card = card('Position delivery inspect')
        observe_card = card('Observe next position delivery')
        expect(snapshot_card).to_have_count(1)
        expect(observe_card).to_have_count(1)
        for command_card in [snapshot_card, observe_card]:
            expect(command_card.get_by_role('button', name='Copy command', exact=True)).to_be_disabled()
            expect(command_card.get_by_role('button', name='Download .js', exact=True)).to_be_disabled()
            expect(command_card.get_by_role('status')).to_contain_text('Choose one position in Ad unit scope above')
        shot('select-position', snapshot_card)
        page.get_by_role('combobox', name=re.compile(r'^Ad unit scope')).select_option('Billboard')
        page.get_by_role('combobox', name=re.compile(r'^Bidder scope')).select_option('openx')
        page.evaluate('window.clipboardBlocked=true')
        snapshot_card.get_by_role('button', name='Copy command', exact=True).click()
        expect(page.get_by_text('Clipboard access was blocked. Open the command preview and copy it manually.', exact=True)).to_be_visible()
        shot('copy-error', page.get_by_text('Clipboard access was blocked. Open the command preview and copy it manually.', exact=True))
        page.evaluate('window.clipboardBlocked=false')
        snapshot_code = command_checks(snapshot_card)
        expect(page.get_by_text('Clipboard access was blocked. Open the command preview and copy it manually.', exact=True)).to_have_count(0)
        capture_code = command_checks(observe_card)
        shot('selected-snapshot', snapshot_card)
        shot('selected-observer', observe_card)
        # A copied old scope finishing asynchronously must not label a new scope as copied.
        page.evaluate('window.holdCopy=true')
        snapshot_card.get_by_role('button', name='Copy command', exact=True).click()
        page.get_by_role('combobox', name=re.compile(r'^Ad unit scope')).select_option('P1')
        page.evaluate('async () => {window.finishCopy();window.holdCopy=false;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);}')
        expect(snapshot_card.get_by_role('button', name='✓ Copied', exact=True)).to_have_count(0)
        new_code = copied(snapshot_card)
        check('position change regenerates code', new_code != snapshot_code)
        page.get_by_role('combobox', name=re.compile(r'^Bidder scope')).select_option('criteo')
        page.evaluate('window.holdCopy=true')
        snapshot_card.get_by_role('button', name='Copy command', exact=True).click()
        page.get_by_role('combobox', name=re.compile(r'^Ad unit scope')).select_option('Billboard')
        page.evaluate('async () => {window.failCopy();window.holdCopy=false;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);}')
        expect(page.get_by_text('Clipboard access was blocked. Open the command preview and copy it manually.', exact=True)).to_have_count(0)
        check('obsolete clipboard rejection does not change the new scope error state')
        page.get_by_role('combobox', name=re.compile(r'^Ad unit scope')).select_option('P1')
        publisher = browser.new_page(viewport={'width': width, 'height': 900})
        publisher.route('**/*', routing)
        publisher.on('pageerror', lambda error: errors.append(str(error)))
        publisher.goto(origin + '/publisher-fixture')
        publisher.clock.install()
        publisher.evaluate(SEED)

        def execute(code):
            result = publisher.evaluate('''code => {
              const output=[],saved={};
              for(const name of ['log','table','group','groupEnd','info','warn','error']){saved[name]=console[name];console[name]=(...args)=>output.push(args);}
              let report;try{report=(0,eval)(code);}finally{for(const name in saved)console[name]=saved[name];}
              return {report,output,effects:window.__fixtureEffects,listeners:window.__fixtureListenerCount()};
            }''', code)
            check('executed summary excludes private payload canary', 'private-user-token-never-export' not in json.dumps(result))
            check('executed command leaves ad, cache-mutating and identity APIs untouched', result['effects']['mutations'] == [])
            return result

        first = execute(snapshot_code)
        report = first['report']
        check('copied snapshot executes for selected position and bidder', report['status'] == 'snapshot' and report['scope'] == {'adUnit':'Billboard','bidder':'openx'})
        check('snapshot has linked Prebid evidence and rule summary', len(report['bids']['requests']) == 1 and len(report['bids']['responses']) == 1 and len(report['rules']['events']) == 1)
        check('local Prebid evidence does not imply HTTP or SSP acceptance', report['signals']['schain']['prebid'] == 'present' and report['signals']['schain']['http'] == 'unknown' and report['signals']['schain']['ssp'] == 'unknown')
        check('snapshot installs no capture listeners', first['listeners'] == 0 and first['effects']['listenerAdds'] == 0)
        new_report = execute(new_code)['report']
        check('regenerated command executes only for the new position', new_report['scope'] == {'adUnit':'P1','bidder':'openx'} and all(slot['elementId']=='P1' for slot in new_report['gam']['slots']))
        # Reading a pre-existing, correctly linked HTTP receipt remains distinct from SSP acceptance.
        publisher.evaluate('''() => {window.__AD_REQUEST_DEBUG={snapshot:()=>({status:'matched',evidence:'captured-http-call',request:{adUnitCode:'Billboard',auctionId:'synthetic-auction',bidId:'bid-Billboard',bidder:'openx',schain:{nodes:[]},impression:{gpid:'inventory/Billboard'},endpoint:'https://ssp.example.invalid/bid?private=private-user-token-never-export',userId:'private-user-token-never-export'}})};}''')
        http_report = execute(snapshot_code)['report']
        check('linked existing HTTP evidence still leaves SSP acceptance unknown', http_report['signals']['schain']['http'] == 'present' and http_report['signals']['schain']['ssp'] == 'unknown' and http_report['http']['endpoint'] == 'https://ssp.example.invalid/bid')
        observed = execute(capture_code)
        check('only executing observer installs four bounded GPT listeners', observed['report']['status'] == 'observing' and observed['listeners'] == 4 and observed['report']['limits'] == {'events':100,'seconds':60})
        repeated = execute(capture_code)
        check('running observer twice replaces its own session without multiplying listeners', repeated['listeners'] == 4 and repeated['effects']['listenerAdds'] - repeated['effects']['listenerRemoves'] == 4)
        publisher.evaluate("__emitPosition('slotRequested','P1')")
        check('other position natural events are ignored', publisher.evaluate('__AD_POSITION_DEBUG.snapshot().events.length') == 0)
        publisher.evaluate('''() => {
          __emitPosition('slotRequested','Billboard');
          __emitPosition('slotResponseReceived','Billboard');
          __emitPosition('slotRenderEnded','Billboard',{isEmpty:false,size:[970,250],lineItemId:101,creativeId:202});
          __emitPosition('impressionViewable','Billboard');
        }''')
        natural = execute(snapshot_code)['report']
        (OUT / f'natural-snapshot-{width}.json').write_text(json.dumps({'report':natural,'capture':publisher.evaluate('__AD_POSITION_DEBUG.snapshot()'),'methods':publisher.evaluate('Object.entries(__AD_POSITION_DEBUG).filter(([,value])=>typeof value==="function").map(([key,value])=>({key,name:value.name}))')},indent=2))
        check('snapshot includes the selected natural request, response, render and viewability', natural['gam']['outcome'] == 'rendered' and all(natural['gam']['latest'][key] for key in ['request','response','render','viewable']))
        check('GAM event capture does not identify the native auction winner', natural['gam']['correlation']['status'] == 'unknown' and all(natural['signals'][key]['ssp'] == 'unknown' for key in ['schain','gpid','pps']))
        execute(capture_code)
        publisher.evaluate('''() => {
          __emitPosition('slotRequested','Billboard');
          __emitPosition('slotRequested','Billboard');
          __emitPosition('slotResponseReceived','Billboard');
          __emitPosition('slotRenderEnded','Billboard',{isEmpty:false,lineItemId:101,creativeId:202});
        }''')
        ambiguous = execute(snapshot_code)['report']
        check('overlapping natural requests remain ambiguous without a rendered-winner claim', ambiguous['gam']['outcome'] == 'unknown' and ambiguous['gam']['correlation']['status'] == 'unknown')
        publisher.evaluate('__AD_POSITION_DEBUG.stop()')
        check('manual stop removes all GPT listeners', publisher.evaluate('__fixtureListenerCount()') == 0)
        execute(capture_code)
        publisher.clock.fast_forward(60001)
        check('60 second deadline cleans listeners without a new ad request', publisher.evaluate('__AD_POSITION_DEBUG.snapshot().status') == 'expired' and publisher.evaluate('__fixtureListenerCount()') == 0)
        execute(capture_code)
        publisher.evaluate("() => {for(let index=0;index<101;index++)__emitPosition('slotRequested','Billboard');}")
        check('100 event limit stops capture and bounds its summary', publisher.evaluate('__AD_POSITION_DEBUG.snapshot().status') == 'limit' and publisher.evaluate('__AD_POSITION_DEBUG.snapshot().events.length') == 100 and publisher.evaluate('__fixtureListenerCount()') == 0)
        filtered_code = copied(snapshot_card)
        check('bidder change regenerates code', filtered_code != new_code)
        filtered = execute(filtered_code)['report']
        check('copied bidder filter is applied to the selected position', filtered['scope'] == {'adUnit':'P1','bidder':'criteo'} and filtered['bids']['requests'] == [])
        page.get_by_role('combobox', name=re.compile(r'^Ad unit scope')).select_option('__custom__')
        expect(snapshot_card.get_by_role('button', name='Copy command', exact=True)).to_be_disabled()
        page.get_by_label('Custom ad unit code / div ID', exact=True).fill('InText_7')
        expect(snapshot_card.get_by_role('button', name='Copy command', exact=True)).to_be_enabled()
        shot('custom-position', snapshot_card)
        check('no external requests, writes or browser errors', not external and not errors and all(r['method'] == 'GET' for r in requests))
        return {'width': width, 'passed': True, 'engineSha256':hashlib.sha256((ROOT / 'src/debug/position-delivery-inspect.mjs').read_bytes()).hexdigest(), 'uiSha256':hashlib.sha256((ROOT / 'src/components/DebugConsolePanel.tsx').read_bytes()).hexdigest(), 'commandSha256':{'snapshot':hashlib.sha256(snapshot_code.encode()).hexdigest(),'capture':hashlib.sha256(capture_code.encode()).hexdigest()}, 'checks': checks, 'requests': requests, 'external': external, 'errors': errors, 'scope': ready['scope']}
    except Exception as error:
        if page is not None:
            page.screenshot(path=str(OUT / f'failure-{width}.png'))
        (OUT / f'failure-{width}.json').write_text(json.dumps({'error': str(error), 'checks': checks, 'requests': requests, 'errors': errors, 'external': external}, indent=2))
        raise
    finally:
        if publisher is not None:
            publisher.close()
        if page is not None:
            page.close()
        process.stdin.close()
        process.terminate()
        process.wait(timeout=15)
        log.close()


with sync_playwright() as playwright:
    launch = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
    if os.environ.get('CHROMIUM_PATH'):
        launch['executable_path'] = os.environ['CHROMIUM_PATH']
    browser = playwright.chromium.launch(**launch)
    try:
        results = [verify(browser, width) for width in [1440, 390]]
        (OUT / 'result.json').write_text(json.dumps({'passed': True, 'results': results}, indent=2))
        print(json.dumps({'passed': True, 'checks': sum(len(r['checks']) for r in results), 'evidence': str(OUT)}))
    finally:
        browser.close()
