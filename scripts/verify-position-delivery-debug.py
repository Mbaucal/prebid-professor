"""Existing position diagnostics actions on desktop/narrow; every request stays offline."""
import argparse
import base64
import json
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
 window.adopsDebug={state:{},slot:reject('adopsDebug.slot')};
 for(const name of ['fetch','XMLHttpRequest','__tcfapi','__gpp','__uspapi'])window[name]=reject(name);
 navigator.sendBeacon=reject('sendBeacon');
 for(const name of ['getItem','setItem','removeItem'])Object.defineProperty(Storage.prototype,name,{value:reject('Storage.'+name),configurable:true});
 window.__fixtureEffects=effects;
 window.__fixtureListenerCount=()=>[...listeners.values()].reduce((n,set)=>n+set.size,0);
 window.__emitPosition=(type,position,detail={})=>{const slot=slots.find(s=>s.getSlotElementId()===position);for(const fn of [...(listeners.get(type)||[])])fn({slot,...detail});};
}'''


def verify(browser, width):
    log = (OUT / f'fixture-{width}.log').open('w')
    process = subprocess.Popen(['node', 'scripts/position-delivery-debug-fixture.mjs'], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True)
    ready = json.loads(process.stdout.readline())
    assert ready['ready'], ready
    origin, site = ready['origin'], ready['site']
    endpoint = '/api/publishers/' + site + '/ad-units'
    errors, external, requests, checks, held = [], [], [], [], []
    mode = {'hold': True}
    page = None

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
        page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{if(window.clipboardBlocked)throw Error('Synthetic clipboard blocked');if(window.holdCopy)return new Promise(resolve=>{window.finishCopy=()=>{window.copiedCommand=value;resolve();};});window.copiedCommand=value;}}});")
        page.goto(origin + '/')
        expect(page.get_by_text('Loading Debug Console…', exact=True)).to_be_visible()
        shot('loading')
        assert len(held) == 1
        held.pop().fulfill(status=503, content_type='application/json', body=json.dumps({'error': 'Synthetic positions unavailable'}))
        expect(page.get_by_text('Synthetic positions unavailable', exact=True)).to_be_visible()
        shot('read-error')
        page.get_by_role('button', name='Reload options', exact=True).click()
        expect(page.get_by_label('Ad unit scope', exact=True)).to_be_visible()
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
        page.get_by_label('Ad unit scope', exact=True).select_option('Billboard')
        page.get_by_label('Bidder scope', exact=True).select_option('openx')
        page.evaluate('window.clipboardBlocked=true')
        snapshot_card.get_by_role('button', name='Copy command', exact=True).click()
        expect(page.get_by_text('Clipboard access was blocked. Open the command preview and copy it manually.', exact=True)).to_be_visible()
        shot('copy-error', snapshot_card)
        page.evaluate('window.clipboardBlocked=false')
        snapshot_code = command_checks(snapshot_card)
        expect(page.get_by_text('Clipboard access was blocked. Open the command preview and copy it manually.', exact=True)).to_have_count(0)
        capture_code = command_checks(observe_card)
        shot('selected-snapshot', snapshot_card)
        shot('selected-observer', observe_card)
        # A copied old scope finishing asynchronously must not label a new scope as copied.
        page.evaluate('window.holdCopy=true')
        snapshot_card.get_by_role('button', name='Copy command', exact=True).click()
        page.get_by_label('Ad unit scope', exact=True).select_option('P1')
        page.evaluate('window.finishCopy();window.holdCopy=false;')
        expect(snapshot_card.get_by_role('button', name='✓ Copied', exact=True)).to_have_count(0)
        new_code = copied(snapshot_card)
        check('position change regenerates code', new_code != snapshot_code)
        # Offline execution and passive event assertions are appended once the engine contract is available.
        execution = {'snapshot': snapshot_code, 'capture': capture_code, 'newPosition': new_code}
        page.get_by_label('Bidder scope', exact=True).select_option('criteo')
        filtered_code = copied(snapshot_card)
        check('bidder change regenerates code', filtered_code != new_code)
        page.get_by_label('Ad unit scope', exact=True).select_option('__custom__')
        expect(snapshot_card.get_by_role('button', name='Copy command', exact=True)).to_be_disabled()
        page.get_by_label('Custom ad unit code / div ID', exact=True).fill('InText_7')
        expect(snapshot_card.get_by_role('button', name='Copy command', exact=True)).to_be_enabled()
        shot('custom-position', snapshot_card)
        check('no external requests, writes or browser errors', not external and not errors and all(r['method'] == 'GET' for r in requests))
        return {'width': width, 'passed': True, 'checks': checks, 'requests': requests, 'external': external, 'errors': errors, 'scope': ready['scope']}
    except Exception as error:
        if page is not None:
            page.screenshot(path=str(OUT / f'failure-{width}.png'))
        (OUT / f'failure-{width}.json').write_text(json.dumps({'error': str(error), 'checks': checks, 'requests': requests, 'errors': errors, 'external': external}, indent=2))
        raise
    finally:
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
