"""Execute original attested programs against real pinned SDK/GPT implementations.

Only the surrounding synthetic page geometry and remote transport are controlled.
The generated program, packaged SDK, native methods and callbacks are unchanged.
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
import copy
import json
import re
import uuid

from artifact_attestation import read_file, sha256
from native_assets import load_gpt
from native_browser import CONSENT, OBSERVER, advance, until
from native_qualification import _case, case_binding
from synthetic_responses import bind_gam_wire, decode_gam_request, filled_gam_response, ortb_banner_response, ortb_request

ORIGIN = 'https://qa341-artifact.example.invalid'
PAGE = ORIGIN + '/original/implementation.html'


from artifact_browser import fixture_page

CASES={'off-revenue-advertiser-exclusion':'off-refresh-exclude-advertiser',
 'off-revenue-line-item-exclusion':'off-refresh-exclude-line-item',
 'off-revenue-unknown-metadata':'off-refresh-exclude-advertiser'}
METADATA_FIELDS={'creativeId':14,'lineItemId':15,'advertiserId':16,'campaignId':17}

def metadata_response(response,values):
    # Calibrated real GPT response fields; no getter/event is replaced.
    assert set(values)==set(METADATA_FIELDS) and all(type(v)is int and 0<v<2**31 for v in values.values())
    lines=response.splitlines();assert len(lines)==2
    first=json.loads(lines[0]);assert len(first)==1
    meta=next(iter(first.values()));assert len(meta)==34
    for key,index in METADATA_FIELDS.items():meta[index]=[values[key]]
    return json.dumps(first,separators=(',',':'))+'\n'+lines[1]+'\n'

METADATA_OBSERVER = r'''(() => {
  window.googletag=window.googletag||{cmd:[]};
  googletag.cmd.push(()=>{const service=googletag.pubads(),getters=new Map();
    window.__qaRevenueMetadata=[];window.__qaRevenueGettersUnchanged=()=>[...getters].every(([slot,getter])=>slot.getResponseInformation===getter);
    service.addEventListener('slotRenderEnded',event=>{const slot=event.slot;if(!getters.has(slot))getters.set(slot,slot.getResponseInformation);
      __qaRevenueMetadata.push({at:Date.now(),nativeId:slot.getSlotElementId(),path:slot.getAdUnitPath(),empty:event.isEmpty,
        event:{advertiserId:event.advertiserId,lineItemId:event.lineItemId,campaignId:event.campaignId,creativeId:event.creativeId},response:slot.getResponseInformation()});});
  });
})();'''

def checkpoint(page,row):
    return {'at':page.evaluate('Date.now()'),'performanceNow':page.evaluate('performance.now()'),'state':page.evaluate('__qa341.read()'),'wire':copy.deepcopy(row['wire']),
            'metadata':page.evaluate('window.__qaRevenueMetadata||[]'),'bidderRequests':copy.deepcopy(row['bidderRequests'])}

def logical_calls(state,logical,artifact):
    binding=artifact['logicalBindings'][logical]
    return [(call,slot) for call in state['gamCalls']for slot in call['slots']if binding['domId']in slot['ancestorIds']and slot['path']==binding['gamPath']]

def cycles(state,logical,artifact):
    physical=artifact['logicalBindings'][logical]['domId']
    rows=[p for p in state['runtime']['revenue']['positions']if p['id']==physical]
    assert len(rows)==1
    return rows[0]['cycles']


def exercise(page,row,artifact,name,check):
    primary=artifact['roles']['primaryLogicalId'];peer=artifact['roles']['peerLogicalId']
    physical=lambda logical:artifact['logicalBindings'][logical]['domId']
    policies=artifact['config']['revenueOptimization']['units']
    expected=([424242],[])if name!='off-revenue-line-item-exclusion'else([],[515151])
    check((policies[physical(primary)]['advertiserIds'],policies[physical(primary)]['lineItemIds'])==expected and
          not policies[physical(peer)]['advertiserIds']and not policies[physical(peer)]['lineItemIds'],
          'Genuine OFF original retains only selected Primary exclusion with no Peer exclusion')
    initial=checkpoint(page,row);row['checkpoints']={'initial':initial};state=initial['state']
    check(all(len(logical_calls(state,key,artifact))==cycles(state,key,artifact)==1 for key in (primary,peer)),
          'Both OFF positions complete one actual initial GPT handoff/cycle')
    check(all(slot['nativeId']==physical(key)for key in (primary,peer)for _,slot in logical_calls(state,key,artifact)),
          'Actual OFF native getter remains authored D with independently saved L/GAM path')
    unknown=name=='off-revenue-unknown-metadata'
    if unknown:
        check(initial['metadata']and all(event['response'].get('advertiserId')in(None,0)and event['response'].get('lineItemId')in(None,0)for event in initial['metadata']),
              'Actual native unknown metadata remains unknown under configured advertiser exclusion')
    else:
        key,value=('advertiserId',424242)if name=='off-revenue-advertiser-exclusion'else('lineItemId',515151)
        records=[event for event in initial['metadata']if event['nativeId']==physical(primary)]
        check(records and all(event['response'][key]==event['event'][key]==value for event in records),
              'Actual initial GPT response-information and render event parse exact excluded metadata')
    page.evaluate('name=>{__qa341.phase=name}',name);advance(page,37000)
    final=checkpoint(page,row);row['checkpoints']['final']=final;current=final['state']
    if unknown:
        check(all(len(logical_calls(current,key,artifact))>1 and cycles(current,key,artifact)>cycles(state,key,artifact)for key in (primary,peer)),
              'Unknown metadata preserves both eligible OFF quality requests/cycles under saved exclusion')
    else:
        check(len(logical_calls(current,primary,artifact))==1 and cycles(current,primary,artifact)==cycles(state,primary,artifact),
              'Excluded OFF Primary sends no automatic GPT request and commits no refresh cycle')
        check(len(logical_calls(current,peer,artifact))>1 and cycles(current,peer,artifact)>cycles(state,peer,artifact),
              'Healthy OFF Peer continues actual quality requests/cycles independently')
    check(not any(resource['kind']=='sdk'for resource in row['resources'])and not row['bidderRequests']and
          not current['prebidVersion']and all(not current[key]for key in ['calls','auctions','bidRequests','responses','renders','seenNativeBids']),
          'OFF executes without an actual Prebid SDK, auction, SSP transport, native bid or SDK render')
    row['metadataEvents']=page.evaluate('window.__qaRevenueMetadata||[]')
    row['nativeMetadataGettersUnchanged']=page.evaluate('__qaRevenueGettersUnchanged()')
    check(row['nativeMetadataGettersUnchanged'],'Actual native response-information getter pointers stay unchanged')
    row['state']=current


def run_revenue_off_case(browser, root, artifact, program, name, engine):
    assert name in CASES and artifact['key']==CASES[name] and artifact['mode']['effectivePrebid'] is False
    files = Path(artifact['filesDir'])
    original = {member:read_file(files/member, expected=value['sha256'])
                for member,value in artifact['files'].items()}
    html = fixture_page(original['implementation.html'], program, artifact['logicalBindings'])
    gpt, gpt_pin = load_gpt(root)
    row = {'schemaVersion':1, 'kind':'runtime341-native-case', 'scope':'partial-native-revenue-off',
           'runId':str(uuid.uuid4()), 'engine':engine, 'program':program, 'case':name,
           'binding':case_binding(artifact, program), 'passed':False, 'checks':[], 'errors':[],
           'resources':[], 'bidderRequests':[], 'wire':[], 'blocked':[], 'gptPin':gpt_pin,'metadataResponses':[],
           'fixturePage':{'originalHtmlSha256':sha256(original['implementation.html']),
                          'servedHtmlSha256':sha256(html.encode()),
                          'changes':['select-original-readable-or-minified-program', 'synthetic-container-geometry']}}
    context = browser.new_context(viewport={'width':1280, 'height':900}, service_workers='block')
    page = context.new_page()
    page.on('pageerror', lambda error:row['errors'].append(str(error)))

    def check(value, message):
        row['checks'].append({'passed':bool(value), 'message':message})
        if not value:
            raise AssertionError(message)

    def resource(kind, url, body):
        row['resources'].append({'kind':kind, 'url':url, 'sha256':sha256(body), 'byteSize':len(body)})

    def route(intercepted):
        request, url = intercepted.request, intercepted.request.url
        parsed = urlsplit(url)
        if url == PAGE:
            intercepted.fulfill(content_type='text/html', body=html)
        elif url == ORIGIN + '/original/' + program:
            resource('wrapper', url, original[program])
            intercepted.fulfill(content_type='application/javascript', body=original[program])
        elif url == ORIGIN + '/original/prebid.js' and artifact['mode']['effectivePrebid']:
            resource('sdk', url, original['prebid.js'])
            intercepted.fulfill(content_type='application/javascript', body=original['prebid.js'])
        elif url in gpt:
            resource('gpt', url, gpt[url])
            intercepted.fulfill(content_type='application/javascript', body=gpt[url])
        elif url.startswith(ORIGIN + '/original/') and parsed.path.rsplit('/', 1)[-1] in original:
            member = parsed.path.rsplit('/', 1)[-1]
            resource('package-asset', url, original[member])
            intercepted.fulfill(content_type='text/css' if member.endswith('.css') else 'application/json', body=original[member])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            headers = {'access-control-allow-origin':ORIGIN, 'access-control-allow-credentials':'true',
                       'access-control-allow-headers':'*', 'access-control-allow-methods':'POST'}
            if request.method == 'OPTIONS':
                intercepted.fulfill(status=204, headers=headers)
                return
            body = ortb_request(request)
            bidder = 'openx' if 'openx.net' in url else 'pubmatic'
            row['bidderRequests'].append({'bidder':bidder, 'requestId':body.get('id'),
                'impressionIds':[value['id'] for value in body['imp']],
                'impressions':[{'id':value['id'], 'banner':value.get('banner'),
                                'bidfloor':value.get('bidfloor'), 'bidfloorcur':value.get('bidfloorcur')}
                               for value in body['imp']]})
            intercepted.fulfill(content_type='application/json', headers=headers,
                body=json.dumps(ortb_banner_response(body, bidder=bidder,
                    price=1.5 if bidder=='openx' else 1.25, empty=name=='initial-no-fill')))
        elif '/gampad/ads' in parsed.path:
            wire = decode_gam_request(request)
            row['wire'].append(wire)
            if name == 'initial-no-fill':
                intercepted.fulfill(status=204, body='')
                return
            # Native getters and actual target IDs are captured independently;
            # logical identity/path validation happens outside this transport.
            captured = page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>
              [s.getSlotElementId(), {path:s.getAdUnitPath(), sizes:s.getSizes().filter(z=>
                typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
            state = page.evaluate('__qa341.read()')
            bids = {value.get('adId'):value for value in state['seenNativeBids']}
            responses=[]
            for native_id,entry in bind_gam_wire(wire,captured):
                ad_id=entry['targeting'].get('hb_adid',[None])[0]
                bid=bids.get(ad_id)
                size=([bid['width'],bid['height']] if bid else next(iter(captured[native_id]['sizes']),[300,250]))
                response=filled_gam_response([native_id],paths={native_id:captured[native_id]['path']},ad_ids={native_id:ad_id},sizes={native_id:size})
                if name in ('off-revenue-advertiser-exclusion','off-revenue-line-item-exclusion'):
                    matches=[key for key,binding in artifact['logicalBindings'].items()if binding['gamPath']==captured[native_id]['path']]
                    assert len(matches)==1
                    primary=matches[0]==artifact['roles']['primaryLogicalId']
                    values={'creativeId':717171,'campaignId':616161,'advertiserId':424242 if primary else 424243,'lineItemId':515151 if primary else 515152}
                    response=metadata_response(response,values)
                    row['metadataResponses'].append({'nativeId':native_id,'path':captured[native_id]['path'],'values':values,'bodySha256':sha256(response.encode())})
                responses.append(response)
            intercepted.fulfill(status=200, content_type='text/plain; charset=utf-8',
                headers={'access-control-allow-origin':ORIGIN, 'access-control-allow-credentials':'true'},
                body=''.join(responses))
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file') or url == artifact['config'].get('options',{}).get('currencyConversion',{}).get('url'):
            intercepted.fulfill(content_type='application/json', headers={'access-control-allow-origin':'*'},
                body=json.dumps({'dataAsOf':'2026-12-21', 'conversions':{
                    'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}}))
        else:
            row['blocked'].append({'host':parsed.hostname, 'path':parsed.path})
            intercepted.abort()

    context.route('**/*', route)
    if hasattr(context, 'route_web_socket'):
        context.route_web_socket('**/*', lambda socket:socket.close())
    context.add_init_script(CONSENT + ('\n__qa341SetConsent(false);' if name=='pending-cmp' else ''))
    context.add_init_script(OBSERVER)
    context.add_init_script(METADATA_OBSERVER)
    now = datetime(2026,12,21,12,tzinfo=timezone.utc)
    page.clock.install(time=now)
    page.clock.pause_at(now+timedelta(seconds=1))
    try:
        page.goto(PAGE, wait_until='domcontentloaded')
        if name == 'pending-cmp':
            advance(page, 500)
            row['pending'] = {'state':page.evaluate('__qa341.read()'), 'wire':copy.deepcopy(row['wire']),
                              'resources':copy.deepcopy(row['resources'])}
            before = row['pending']['state']
            check(not before['gamCalls'] and not before['calls'] and not before['auctions'] and not row['wire'] and
                  not any(value['kind']=='sdk' for value in row['resources']),
                  'Pending actual CMP callback gates SDK, demand and GAM')
            page.evaluate('__qa341SetConsent(true)')
        if name == 'inactive-only-no-requests':
            advance(page, 12000)
        else:
            until(page, lambda:page.evaluate('__qa341.gptEvents.some(e=>e.type==="slotRenderEnded")'),
                  'Original program did not produce an actual native GAM render outcome', limit=15000)
            advance(page,500)
        exercise(page,row,artifact,name,check)
        row['state'] = page.evaluate('__qa341.read()')
        check(not row['errors'] and not row['state']['errors'], 'No uncaught browser error')
        check(all(sha256(read_file(files/member)) == value['sha256'] for member,value in artifact['files'].items()),
              'Every original packaged member is unchanged after execution')
        row['passed'] = True
        row['proof'] = _case(row,artifact,engine,allowed_cases=set(CASES))
        row.update(fullAcceptance=False,runtime341Qualified=False)
    except Exception as error:
        row['passed'] = False
        row['error'] = str(error)
        try:
            row['failureState'] = page.evaluate('__qa341.read()')
        except Exception as capture:
            row['captureError'] = str(capture)
    finally:
        context.close()
    return row
