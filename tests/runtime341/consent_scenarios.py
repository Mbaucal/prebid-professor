"""Original HTML341 native TCF lifecycle observations; independent QA owns acceptance.

Only synthetic provider events and external response timing are inputs. No
runtime readiness token, native SDK/GPT result or out-of-scope GDPR flag is
manufactured. Every original program, SDK and packaged descriptor stays intact.
"""
import argparse
import copy
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import uuid
from urllib.parse import parse_qs, urlsplit

CASES = ('cmp-missing-late', 'cmp-unknown-error', 'cmp-api-replacement', 'cmp-revoked-deferred-auction', 'cmp-valid-denied-permissions')
HELPER_HEAD = 'c3f6b9b2b1ea04607b9405add129e752a2370697'
NOW = datetime(2026, 12, 21, 12, tzinfo=timezone.utc)
ORIGIN = 'https://qa341-consent.example.invalid'
PAGE = ORIGIN + '/original/implementation.html'


def admit_helper_head(actual, expected, modern=None):
    """Keep the historical default; new runs name a reviewed committed closure.

    The modern pin is a caller input, never taken from an observation receipt.
    main still verifies every helper against Git and captures it before launch;
    the independent reader independently rejoins that complete closure.
    """
    if modern is None:
        assert actual == expected == HELPER_HEAD, 'Use the exact historical helper witness'
        return 'historical-frozen-helper'
    assert isinstance(modern, str) and re.fullmatch(r'[a-f0-9]{40}', modern), 'Full reviewed modern helper commit required'
    assert modern != HELPER_HEAD and actual == expected == modern, 'Explicit modern helper witness differs'
    return 'modern-precommitted-helper'


def tc_string(revision=0):
    """Standard TCFv2 core layout already used by the pinned native QA vectors.

    Revisions0/1 grant purpose1..10, vendor1..1000 consent/LI and features1/2.
    Revision2 is a completed denial with every permission false. All use
    policy4, GVL100, service-specific scope and no publisher restrictions.
    """
    bits = []
    def field(value, width):
        assert type(value) is int and 0 <= value < 1 << width
        bits.append(format(value, '0'+str(width)+'b'))
    stamp = int(NOW.timestamp()*10)
    for value, width in ((2,6),(stamp,36),(stamp,36),(42,12),(1+revision,12),
                         (0,6),(4,6),(13,6),(100,12),(4,6),(1,1),(0,1)):
        field(value, width)
    granted=revision!=2
    bits.append(('11' if granted else '00')+'0'*10+('1'*10 if granted else '0'*10)+'0'*14+('1'*10 if granted else '0'*10)+'0'*14)
    field(0,1); field(6,6); field(1,6)
    for _ in range(2):
        field(1000,16); field(0,1); bits.append(('1' if granted else '0')*1000)
    field(0,12)
    raw = ''.join(bits); raw += '0'*(-len(raw)%6)
    alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    return ''.join(alphabet[int(raw[index:index+6],2)] for index in range(0,len(raw),6))


def decode_tc(value):
    """Read the actual core fields independently; no app or SDK codec import."""
    alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    raw = ''.join(format(alphabet.index(char),'06b') for char in value)
    offset = 0
    def read(width):
        nonlocal offset
        result = int(raw[offset:offset+width],2); offset += width; return result
    version, created, updated = read(6), read(36), read(36)
    cmp_id, cmp_version, screen = read(12), read(12), read(6)
    language = ''.join(chr(65+read(6)) for _ in range(2))
    gvl, policy, service, nonstandard = read(12), read(6), read(1), read(1)
    features = [read(1) for _ in range(12)]
    purposes = [read(1) for _ in range(24)]
    interests = [read(1) for _ in range(24)]
    treatment = read(1); country = ''.join(chr(65+read(6)) for _ in range(2))
    vendors = []
    for _ in range(2):
        maximum, ranged = read(16), read(1)
        assert ranged == 0
        vendors.append([read(1) for _ in range(maximum)])
    restrictions = read(12)
    assert set(raw[offset:]) <= {'0'}
    return {'version':version,'cmpId':cmp_id,'cmpVersion':cmp_version,'language':language,
        'gvl':gvl,'policy':policy,'serviceSpecific':bool(service),'nonstandard':bool(nonstandard),
        'specialFeatures':features,'purposes':purposes,'legitimateInterests':interests,
        'purposeOneTreatment':bool(treatment),'publisherCC':country,'vendorConsents':vendors[0],
        'vendorInterests':vendors[1],'publisherRestrictions':restrictions,'created':created,'updated':updated,'screen':screen}


def codec_proof():
    result = []
    for revision in (0,1,2):
        value = tc_string(revision); decoded = decode_tc(value)
        assert decoded['version'] == 2 and decoded['cmpId'] == 42 and decoded['cmpVersion'] == 1+revision
        assert decoded['gvl'] == 100 and decoded['policy'] == 4 and decoded['serviceSpecific']
        granted=revision!=2
        assert decoded['purposes'] == decoded['legitimateInterests'] == ([1]*10+[0]*14 if granted else [0]*24)
        assert decoded['specialFeatures'] == ([1,1]+[0]*10 if granted else [0]*12)
        assert len(decoded['vendorConsents']) == len(decoded['vendorInterests']) == 1000
        assert decoded['vendorConsents'] == decoded['vendorInterests'] == [int(granted)]*1000
        assert all(decoded['vendorConsents'][vendor-1] == decoded['vendorInterests'][vendor-1] == int(granted) for vendor in (69,76,755))
        assert decoded['publisherRestrictions'] == 0 and decoded['publisherCC'] == 'GB'
        result.append({'revision':revision,'sha256':hashlib.sha256(value.encode()).hexdigest(),
            'version':2,'cmpId':42,'cmpVersion':1+revision,'gvl':100,'policy':4,
            'purposeConsents':list(range(1,11)) if granted else [],'vendorConsentSamples':{'69':granted,'76':granted,'755':granted},
            'independentlyDecoded':True})
    assert len({item['sha256'] for item in result})==3
    return result


def provider_source(initial):
    # Actual TCF API calls/events are the only connection to the wrapper and
    # native libraries. Private listener handles and TC strings never leave the
    # page through this observer. The stale path models a queued old callback.
    return r'''(() => {
      const tokens=%TOKENS%, apis=new Map(), trace=[];let current=null, next=0;
      const purpose=Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,i<10]));
      const vendor=Object.fromEntries(Array.from({length:1000},(_,i)=>[i+1,true]));
      const deniedPurpose=Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,false]));
      const deniedVendor=Object.fromEntries(Array.from({length:1000},(_,i)=>[i+1,false]));
      function summary(api,cmd,data,ok){trace.push({at:Date.now(),api:api.id,command:cmd,mode:api.mode,
        success:ok,gdprScope:Object.hasOwn(data||{},'gdprApplies')?String(data.gdprApplies):'unknown',
        cmpStatus:data&&data.cmpStatus,eventStatus:data&&data.eventStatus,
        token:data&&data.tcString?(api.mode==='denied'?'denied':api.mode==='grant2'?'grant2':'grant1'):'empty'});if(trace.length>500)trace.shift();}
      function data(api,id){
        const denied=api.mode==='denied',granted=api.mode==='grant1'||api.mode==='grant2',revision=denied?2:api.mode==='grant2'?1:0;
        const value={cmpId:42,cmpVersion:1+revision,tcfPolicyVersion:4,isServiceSpecific:true,
          purposeOneTreatment:false,publisherCC:'GB',cmpStatus:api.mode==='error'?'error':'loaded',
          eventStatus:api.mode==='pending'?'cmpuishown':denied||api.mode==='grant2'?'useractioncomplete':'tcloaded',
          listenerId:id,tcString:granted||denied?tokens[revision]:'',
          purpose:{consents:denied?deniedPurpose:purpose,legitimateInterests:denied?deniedPurpose:purpose},
          vendor:{consents:denied?deniedVendor:vendor,legitimateInterests:denied?deniedVendor:vendor},
          specialFeatureOptins:{1:!denied,2:!denied},publisher:{consents:denied?deniedPurpose:purpose,legitimateInterests:denied?deniedPurpose:purpose,
            customPurpose:{consents:{},legitimateInterests:{}}}};
        if(api.mode!=='unknown')value.gdprApplies=true;
        return value;
      }
      function deliver(api,cb,id,cmd){const value=data(api,id),ok=api.mode!=='error';summary(api,cmd,value,ok);cb(value,ok);}
      function install(id,mode){
        const api={id,mode,listeners:new Map(),history:[]};
        const fn=function(cmd,version,cb,id){
          if(cmd==='addEventListener'){const key=++next;api.listeners.set(key,cb);api.history.push({id:key,cb});deliver(api,cb,key,cmd);}
          else if(cmd==='getTCData')deliver(api,cb,0,cmd);
          else if(cmd==='removeEventListener'){const removed=api.listeners.delete(id);summary(api,cmd,null,removed);if(cb)cb(removed);}
          else if(cmd==='ping'){const value={cmpLoaded:api.mode!=='error',cmpStatus:api.mode==='error'?'error':'loaded',apiVersion:'2.2'};
            if(api.mode!=='unknown')value.gdprApplies=true;summary(api,cmd,value,true);cb(value,true);}
          else if(cb)cb(null,false);
        };
        api.fn=fn;apis.set(api.id,api);window.__tcfapi=fn;current=api.id;
        trace.push({at:Date.now(),command:'physical-api-install',api:id,mode,gdprScope:'not-a-decision'});
      }
      function emit(id,mode,stale=false){const api=apis.get(id);api.mode=mode;
        const listeners=stale?api.history:[...api.listeners].map(([id,cb])=>({id,cb}));
        for(const listener of listeners)deliver(api,listener.cb,listener.id,stale?'queued-former-api-callback':'provider-event');}
      window.__qa341Cmp={install,emit,snapshot:()=>({current,apis:[...apis.values()].map(api=>({id:api.id,mode:api.mode,
        current:window.__tcfapi===api.fn,listeners:api.listeners.size,registered:api.history.length})),trace:trace.slice()})};
      %INITIAL%
    })();'''.replace('%TOKENS%',json.dumps([tc_string(0),tc_string(1),tc_string(2)])).replace('%INITIAL%',
        '' if initial=='missing' else 'install("A",'+json.dumps(initial)+');')


def selection_ids(value):
    """Read every creative selection key without collecting reporting values."""
    result=set()
    if isinstance(value,dict):
        for key,item in value.items():
            if key=='hb_adid' or key.startswith('hb_adid_'):
                result.update(str(entry) for entry in (item if isinstance(item,list) else [item]))
            result.update(selection_ids(item))
    elif isinstance(value,list):
        for item in value:result.update(selection_ids(item))
    return result


def run_case(browser, helper, artifact, program, name, engine):
    from artifact_attestation import read_file,sha256,check
    from artifact_browser import fixture_page
    from native_assets import load_gpt
    from native_browser import OBSERVER,advance,until
    from native_qualification import _case,case_binding
    from synthetic_responses import bind_gam_wire,decode_gam_request,filled_gam_response,ortb_banner_response,ortb_request
    assert name in CASES and (name!='cmp-revoked-deferred-auction' or artifact['mode']['effectivePrebid'])
    original={member:read_file(Path(artifact['filesDir'])/member,expected=proof['sha256']) for member,proof in artifact['files'].items()}
    html=fixture_page(original['implementation.html'],program,artifact['logicalBindings'])
    gpt,gpt_pin=load_gpt(helper);held_gpt=[];held_bidders=[];holding=False
    row={'schemaVersion':1,'kind':'runtime341-native-case','scope':'partial-consent-recovery-cohort',
        'runtime341Qualified':False,'fullAcceptance':False,'engine':engine,'program':program,'case':name,
        'runId':str(uuid.uuid4()),'binding':case_binding(artifact,program),'passed':False,'checks':[],
        'resources':[],'bidderRequests':[],'wire':[],'errors':[],'nativeErrorDetails':[],'blocked':[],
        'auxiliaryResponses':[],'gptPin':gpt_pin,'checkpoints':{},'actions':[]}
    context=browser.new_context(viewport={'width':1280,'height':900},service_workers='block');page=context.new_page()
    def page_error(error):
        row['errors'].append(str(error));row['nativeErrorDetails'].append({'message':str(error),'stack':getattr(error,'stack',None)})
    page.on('pageerror',page_error)
    def assertion(value,message):
        row['checks'].append({'passed':bool(value),'message':message})
        check(value,message)
    def resource(kind,url,data):row['resources'].append({'kind':kind,'url':url,'sha256':sha256(data),'byteSize':len(data)})
    def snapshot(label):
        value={'at':page.evaluate('Date.now()'),'state':page.evaluate('__qa341.read()'),
            'provider':page.evaluate('__qa341Cmp.snapshot()'),'nativeTcfEnforcement':page.evaluate('__qa341NativeTcf.slice()'),'wire':copy.deepcopy(row['wire']),
            'resources':copy.deepcopy(row['resources']),'bidderRequests':copy.deepcopy(row['bidderRequests'])}
        row['checkpoints'][label]=value;return value
    def pending(label):
        point=snapshot(label);state=point['state']
        assertion(not state['calls'] and not state['auctions'] and not state['gamCalls'] and not point['wire'] and
            not point['bidderRequests'] and not any(r['kind']=='sdk' for r in point['resources']),
            label+': actual pending/unknown CMP permits no SDK, demand or GAM')
        assertion(state['runtime']['readiness']['consent']['ready'] is False,label+': wrapper has no consent authority')
        return point
    def emit(api,mode,stale=False):
        row['actions'].append({'kind':'real-tcf-provider-event','api':api,'mode':mode,'staleQueuedCallback':stale,'at':page.evaluate('Date.now()')})
        page.evaluate('v=>__qa341Cmp.emit(v.api,v.mode,v.stale)',{'api':api,'mode':mode,'stale':stale})
    def install(api,mode):
        row['actions'].append({'kind':'physical-tcf-api-install','api':api,'mode':mode,'at':page.evaluate('Date.now()')})
        page.evaluate('v=>__qa341Cmp.install(v.api,v.mode)',{'api':api,'mode':mode})
    def release_gpt():
        row['actions'].append({'kind':'release-exact-pinned-gpt-response','count':len(held_gpt),'at':page.evaluate('Date.now()')})
        for route,data in held_gpt:route.fulfill(content_type='application/javascript',body=data)
        held_gpt.clear()
    def serve():
        until(page,lambda:page.evaluate('''() => {const q=__qa341.read();return q.nativeSlots.length===2&&q.nativeSlots.every(s=>
            q.gptEvents.some(e=>e.type==='slotRenderEnded'&&e.slot.nativeId===s.nativeId&&!e.empty));}'''),
            'Valid true-scope TCF decision did not serve both real native positions',limit=15000)
        advance(page,750)
    def route(intercepted):
        nonlocal holding
        request=intercepted.request;url=request.url;parsed=urlsplit(url)
        if url==PAGE:intercepted.fulfill(content_type='text/html',body=html)
        elif url==ORIGIN+'/original/'+program:
            resource('wrapper',url,original[program]);intercepted.fulfill(content_type='application/javascript',body=original[program])
        elif url==ORIGIN+'/original/prebid.js' and artifact['mode']['effectivePrebid']:
            resource('sdk',url,original['prebid.js']);intercepted.fulfill(content_type='application/javascript',body=original['prebid.js'])
        elif url in gpt:
            resource('gpt',url,gpt[url])
            if name in ('cmp-missing-late','cmp-api-replacement') and not row.get('gptReleased'):held_gpt.append((intercepted,gpt[url]))
            else:intercepted.fulfill(content_type='application/javascript',body=gpt[url])
        elif url.startswith(ORIGIN+'/original/') and parsed.path.rsplit('/',1)[-1] in original:
            member=parsed.path.rsplit('/',1)[-1];resource('package-asset',url,original[member])
            intercepted.fulfill(content_type='text/css' if member.endswith('.css') else 'application/json',body=original[member])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true',
                'access-control-allow-headers':'*','access-control-allow-methods':'POST'}
            if request.method=='OPTIONS':intercepted.fulfill(status=204,headers=headers);return
            body=ortb_request(request);bidder='openx' if 'openx.net' in url else 'pubmatic'
            token=body.get('user',{}).get('ext',{}).get('consent','')
            row['bidderRequests'].append({'phase':page.evaluate('__qa341.phase'),'at':page.evaluate('Date.now()'),
                'bidder':bidder,'requestId':body.get('id'),'impressionIds':[value['id'] for value in body['imp']],
                'gdpr':body.get('regs',{}).get('ext',{}).get('gdpr',body.get('regs',{}).get('gdpr')),
                'consentSha256':sha256(token.encode()) if isinstance(token,str) and token else None})
            response=json.dumps(ortb_banner_response(body,bidder=bidder,price=1.5 if bidder=='openx' else 1.25))
            if holding:held_bidders.append((intercepted,headers,response))
            else:intercepted.fulfill(content_type='application/json',headers=headers,body=response)
        elif '/gampad/ads' in parsed.path:
            wire=decode_gam_request(request)
            query=parse_qs(parsed.query,keep_blank_values=True)
            if request.method=='POST' and request.post_data:query.update(parse_qs(request.post_data,keep_blank_values=True))
            wire['consent']={'gdpr':query.get('gdpr',[]),'tcStringSha256':[sha256(value.encode()) for value in query.get('gdpr_consent',[])],
                'nonPersonalizedAds':query.get('npa',[]),'limitedAds':query.get('ltd',[])}
            row['wire'].append(wire)
            captured=page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>[s.getSlotElementId(),
                {path:s.getAdUnitPath(),sizes:s.getSizes().filter(z=>typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
            bids={value.get('adId'):value for value in page.evaluate('__qa341.read()')['seenNativeBids']};responses=[]
            for native_id,entry in bind_gam_wire(wire,captured):
                ad_id=entry['targeting'].get('hb_adid',[None])[0];bid=bids.get(ad_id)
                size=[bid['width'],bid['height']] if bid else next(iter(captured[native_id]['sizes']),[300,250])
                responses.append(filled_gam_response([native_id],paths={native_id:captured[native_id]['path']},ad_ids={native_id:ad_id},sizes={native_id:size}))
            intercepted.fulfill(status=200,content_type='text/plain; charset=utf-8',
                headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true'},body=''.join(responses))
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file'):
            intercepted.fulfill(content_type='application/json',headers={'access-control-allow-origin':'*'},
                body=json.dumps({'dataAsOf':'2026-12-21','conversions':{'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}}))
        elif parsed.hostname=='pagead2.googlesyndication.com' and parsed.path=='/pagead/gen_204' and request.method=='GET':
            # Pinned GPT xh/yh/XV reports genuine TCF errors through a no-cors
            # diagnostic fetch. Aborting that remote GET manufactures an
            # unhandled fetch rejection. A synthetic empty204 acknowledges
            # transport only; no native consent, auction or render is supplied.
            row['auxiliaryResponses'].append({'kind':'gpt-diagnostic-204','host':parsed.hostname,'path':parsed.path,
                'diagnosticId':parse_qs(parsed.query).get('id',[]),'method':'GET','status':204,'byteSize':0})
            intercepted.fulfill(status=204,body='')
        else:row['blocked'].append({'host':parsed.hostname,'path':parsed.path});intercepted.abort()
    context.route('**/*',route)
    if hasattr(context,'route_web_socket'):context.route_web_socket('**/*',lambda socket:socket.close())
    initial='missing' if name=='cmp-missing-late' else 'unknown' if name=='cmp-unknown-error' else 'pending'
    context.add_init_script(provider_source(initial));context.add_init_script(OBSERVER)
    context.add_init_script(r'''window.__qa341NativeTcf=[];window.pbjs.que.push(()=>pbjs.onEvent('tcf2Enforcement',value=>{
      const row={at:Date.now()};for(const key of ['storageBlocked','biddersBlocked','analyticsBlocked','ufpdBlocked','eidsBlocked','geoBlocked'])
        row[key]=Array.isArray(value[key])?value[key].filter(v=>typeof v==='string'):[];
      __qa341NativeTcf.push(row);
    }));''')
    page.clock.install(time=NOW);page.clock.pause_at(NOW+timedelta(seconds=1))
    try:
        page.goto(PAGE,wait_until='domcontentloaded');advance(page,2100);initial_point=pending('initial-pending')
        if name=='cmp-missing-late':
            assertion(page.evaluate('typeof __tcfapi')=='undefined','CMP is genuinely absent before late installation')
            health=initial_point['state']['runtime']['readiness']['consentLifecycle']
            assertion(health['stalled'] and health['waitMs']>=health['stallMs'] and not health['nativeLocked'],
                'Original lifecycle detects a genuinely missing/stalled CMP before native initialization')
            install('A','pending');advance(page,350);pending('late-api-still-pending')
        elif name=='cmp-unknown-error':
            emit('A','error');advance(page,1100);pending('error-callback')
            emit('A','empty');advance(page,1100);pending('true-scope-empty-tc')
        elif name=='cmp-api-replacement':
            install('B','pending');advance(page,350);replacement=pending('new-api-pending')
            assertion(replacement['state']['runtime']['readiness']['consentLifecycle']['replacements']>=1 and
                not replacement['state']['runtime']['readiness']['consentLifecycle']['nativeLocked'],
                'Actual pre-native physical API replacement remains recoverable')
            emit('A','grant1',True);advance(page,350);pending('former-api-stale-grant')
            assertion(page.evaluate('__qa341.read().runtime.readiness.consentLifecycle.staleCallbacks')>0,'Actual former-API callback is retired')
        api='B' if name=='cmp-api-replacement' else 'A'
        denied=name=='cmp-valid-denied-permissions'
        emit(api,'denied' if denied else 'grant1');row['gptReleased']=True;release_gpt();serve();snapshot('denied-completed-decision' if denied else 'healthy-first-decision')
        if denied:
            advance(page,2000);point=snapshot('denied-native-settled');state=point['state']
            expected=codec_proof()[2]['sha256']
            assertion(state['runtime']['readiness']['consent']['ready'] and
                any(event.get('mode')=='denied' and event.get('eventStatus')=='useractioncomplete' and event.get('success') is True
                    for event in point['provider']['trace']), 'A completed valid true-scope denial is distinct from pending/invalid authority')
            assertion(not row['bidderRequests'] and not state['responses'] and not state['seenNativeBids'],
                'Denied native vendors/purposes generate no OpenX/PubMatic SSP requests or native bids')
            if artifact['mode']['effectivePrebid']:
                blocked={bidder for event in point['nativeTcfEnforcement'] for bidder in event['biddersBlocked']}
                completed=all(any(end['auctionId']==call['auctionId'] and sorted(end['nativeIds'])==sorted(unit['nativeId'] for unit in call['units'])
                    and call['at']<=end['at'] for end in state['ends']) for call in state['calls'])
                assertion({'openx','pubmatic'}<=blocked and state['calls'] and completed and not state['bidRequests'],
                    'Actual native TCF control blocks both configured bidder vendors and ends the real request before bidder transport')
            assertion(row['wire'] and all(wire['consent']['gdpr']==['1'] and wire['consent']['tcStringSha256']==[expected] for wire in row['wire']),
                'Original GAM fallback serializes the actual completed gdpr=true denial decision')
            baseline={}
            if artifact['mode']['effectivePrebid']:
                values=re.findall(r'\bvar PUC_VERSION = ("[^"\n]+");',original['ads.js'].decode())
                assertion(len(values)==1,'Original readable wrapper has one exact static reporting-version baseline')
                baseline={'hb_ver':[json.loads(values[0])],'hb_version':[state['prebidVersion']]}
            targets=[entry['targeting'] for wire in row['wire'] for entry in wire['entries']]
            targets += [slot['targeting'] for call in state['gamCalls'] for slot in call['slots']]
            assertion(all(not key.startswith('hb_') or key in baseline and value==baseline[key]
                for targeting in targets for key,value in targeting.items()),
                'Denied-decision native handoff and wire contain only exact original static Prebid reporting versions')
            row['deniedStaticReportingBaseline']=baseline
        elif name=='cmp-api-replacement':
            before=snapshot('before-native-api-replacement');install('C','pending');advance(page,350)
            emit('C','grant2');emit('B','grant2',True);advance(page,37000)
            after=snapshot('native-api-replacement-held')
            health=after['state']['runtime']['readiness']['consentLifecycle']
            assertion(health['nativeLocked'] and health['reloadRequired'] and not health['ready'], 'Post-native API replacement explicitly requires reload')
            assertion(len(after['state']['gamCalls'])==len(before['state']['gamCalls']) and len(after['state']['calls'])==len(before['state']['calls'])
                and len(after['wire'])==len(before['wire']), 'A replacement API or former API cannot release a due native request after lock')
        elif name=='cmp-revoked-deferred-auction':
            baseline=snapshot('before-deferred-refresh');holding=True;page.evaluate("__qa341.phase='deferred-old-consent'")
            until(page,lambda:len(held_bidders)>=2,'Natural refresh did not reach deferred real SSP transport',limit=37000)
            deferred=snapshot('deferred-native-auction');stale_ids={event['auctionId'] for event in deferred['state']['auctions'][len(baseline['state']['auctions']):]}
            assertion(stale_ids and len(deferred['state']['calls'])>len(baseline['state']['calls']), 'A genuine native refresh request is in flight')
            emit('A','pending');advance(page,100);snapshot('consent-revoked')
            for intercepted,headers,response in held_bidders:intercepted.fulfill(content_type='application/json',headers=headers,body=response)
            held_bidders.clear();holding=False;advance(page,2000);cancelled=snapshot('old-responses-settled')
            assertion(len(cancelled['state']['gamCalls'])==len(baseline['state']['gamCalls']) and len(cancelled['wire'])==len(baseline['wire']), 'Old-consent responses cannot cause GAM handoff')
            old=baseline['state']['runtime']['operations']['counters'];current=cancelled['state']['runtime']['operations']['counters']
            assertion(current['handed']==old['handed'], 'Pending authority cannot commit refresh handoff accounting')
            from refresh_scenarios import revenue_cycles,handed
            for logical in artifact['logicalBindings']:
                assertion(revenue_cycles(cancelled['state'],logical,artifact)==revenue_cycles(baseline['state'],logical,artifact),
                    'Cancelled old-consent refresh preserves actual committed cycles: '+logical)
            assertion(handed(cancelled['state'],artifact)==handed(baseline['state'],artifact), 'No peer receives an old-consent GAM handoff')
            assertion(cancelled['state']['runtime']['readiness']['consent']['epoch']>baseline['state']['runtime']['readiness']['consent']['epoch'], 'Real consent event changes the wrapper epoch')
            row['staleAuctionIds']=sorted(stale_ids);emit('A','grant2');page.evaluate("__qa341.phase='fresh-consent-recovery'");advance(page,37000)
            recovered=snapshot('fresh-native-recovery')
            original_ops=deferred['state']['runtime']['operations']['operations']
            recovered_ops=recovered['state']['runtime']['operations']
            cancellations=[event for event in recovered_ops['events'] if event['phase']=='cancelled']
            assertion(original_ops and all(any(event['operationSeq']==operation['operationSeq'] and
                event['consentEpoch']==operation['consentEpoch'] and event['nativeId']==position['nativeId'] and
                event['generation']==position['generation'] and event['reason']=='consent' for event in cancellations)
                for operation in original_ops for position in operation['positions']),
                'A real later decision cancels every exact old-epoch reservation/native identity before fresh delivery')
            old_sequences={operation['operationSeq'] for operation in original_ops}
            assertion(not any(event['phase']=='handed' and event['operationSeq'] in old_sequences for event in recovered_ops['events']) and
                not any(operation['operationSeq'] in old_sequences for operation in recovered_ops['operations']),
                'Old-consent reservations leave no live locks or committed handoffs after recovery')
            assertion(len(recovered['state']['gamCalls'])>len(cancelled['state']['gamCalls']), 'A later real true-scope decision resumes native delivery')
            for logical in artifact['logicalBindings']:
                assertion(handed(recovered['state'],artifact)[logical]>handed(cancelled['state'],artifact)[logical],
                    'A healthy current peer resumes with fresh native consent: '+logical)
            stale_bids={bid['adId'] for bid in recovered['state']['seenNativeBids'] if bid['auctionId'] in stale_ids}
            targeted=selection_ids(recovered['wire'][len(baseline['wire']):])|selection_ids(recovered['state']['targeting'][len(baseline['state']['targeting']):])
            targeted |= selection_ids([call['slots'] for call in recovered['state']['gamCalls'][len(baseline['state']['gamCalls']):]])
            assertion(stale_bids.isdisjoint(targeted), 'Late old-epoch native bids never contaminate recovered targets or peers')
            row['staleNativeBidIds']=sorted(stale_bids)
        row['state']=page.evaluate('__qa341.read()');row['provider']=page.evaluate('__qa341Cmp.snapshot()')
        row['nativeTcfEnforcement']=page.evaluate('__qa341NativeTcf.slice()')
        assertion(all(event.get('gdprScope')!='false' for event in row['provider']['trace']), 'No synthetic out-of-scope GDPR permission was emitted')
        assertion(not row['errors'] and not row['state']['errors'], 'No uncaught native/browser error')
        assertion(all(sha256(read_file(Path(artifact['filesDir'])/member))==proof['sha256'] for member,proof in artifact['files'].items()), 'All original package bytes remain unchanged')
        if artifact['mode']['effectivePrebid'] and not denied:
            expected={proof['sha256'] for proof in codec_proof() if proof['purposeConsents']}
            assertion(row['bidderRequests'] and all(request['gdpr']==1 and request['consentSha256'] in expected for request in row['bidderRequests']), 'Actual native bidders receive true-scope valid TCF strings')
        row['passed']=True
        if denied:
            from native_qualification import _native_ledger
            wrappers=[value for value in row['resources'] if value['kind']=='wrapper']
            assertion(len(wrappers)==1 and wrappers[0]['sha256']==artifact['programHashes'][program], 'Denied case executes the exact original wrapper')
            sdks=[value for value in row['resources'] if value['kind']=='sdk'];state=row['state']
            if artifact['mode']['effectivePrebid']:
                assertion(len(sdks)==1 and sdks[0]['sha256']==artifact['sdkSha256'] and
                    state['prebidVersion'] in (artifact['nativeBootstrap']['version'],'v'+artifact['nativeBootstrap']['version']) and
                    state['instrumentation']['requestHook']=='actual-native-before' and state['instrumentation']['nativeRequestPointerUnchanged'] is True,
                    'Denied bidders are blocked by the exact actual native SDK with unchanged request pointer')
            else:assertion(not sdks and not state['calls'] and not state['auctions'] and not state['responses'], 'OFF denied case loads no Prebid demand')
            row['proof']={'artifactKey':artifact['key'],'engine':engine,'program':program,'case':name,'runId':row['runId'],
                'binding':row['binding'],'ledger':_native_ledger(state,row['wire'],artifact),'kind':'native-denied-tcf-original-gam-fallback'}
        else:row['proof']=_case(row,artifact,engine,allowed_cases=CASES)
    except Exception as error:
        row['passed']=False;row['error']=str(error)
        try:row['failureState']=page.evaluate('__qa341.read()');row['provider']=page.evaluate('__qa341Cmp.snapshot()')
        except Exception as capture:row['captureError']=str(capture)
    finally:
        for intercepted,_ in held_gpt:
            try:intercepted.abort()
            except Exception:pass
        for intercepted,_,_ in held_bidders:
            try:intercepted.abort()
            except Exception:pass
        context.close()
    return row


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--helpers-root',type=Path,required=True)
    parser.add_argument('--fixtures',type=Path,required=True)
    parser.add_argument('--expected-runtime-sha256',required=True)
    parser.add_argument('--expected-source-head',required=True)
    parser.add_argument('--expected-helper-head',default=HELPER_HEAD)
    parser.add_argument('--modern-helper-head',help='Explicit independently reviewed new helper commit; historical default stays unchanged')
    parser.add_argument('--engine',choices=('chromium','firefox','webkit'),required=True)
    parser.add_argument('--artifact-key',action='append',default=[])
    parser.add_argument('--case',choices=CASES,action='append',default=[])
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--inside',action='store_true',help=argparse.SUPPRESS)
    args=parser.parse_args();args.helpers_root=args.helpers_root.resolve();args.fixtures=args.fixtures.resolve();args.output=args.output.resolve()
    sys.path.insert(0,str(args.helpers_root/'tests/runtime341'))
    from artifact_attestation import attest_fixtures,read_file,sha256,git,public_artifact
    from native_http import network_snapshot,assert_private_network
    from native_qualification import harness_files,source_identity
    own=Path(__file__).resolve();own_root=own.parent.parent.parent
    helper_head=git(args.helpers_root,'rev-parse','HEAD').decode().strip()
    helper_generation=admit_helper_head(helper_head,args.expected_helper_head,args.modern_helper_head)
    helpers=harness_files(args.helpers_root)
    for path,digest in helpers.items():assert sha256(git(args.helpers_root,'show',helper_head+':'+path))==digest,'Uncommitted helper: '+path
    own_head=git(own_root,'rev-parse','HEAD').decode().strip();own_path=own.relative_to(own_root).as_posix()
    own_sha=sha256(read_file(own));assert sha256(git(own_root,'show',own_head+':'+own_path))==own_sha,'Commit the new consent runner before native execution'
    closure={'runner':{'sourceRoot':str(own_root),'sourceHead':own_head,'path':own_path,'sha256':own_sha},
        'helpers':{'sourceRoot':str(args.helpers_root),'sourceHead':helper_head,'files':helpers}}
    if not args.inside:
        args.output.mkdir(parents=True,exist_ok=False);before=network_snapshot()
        env=dict(os.environ,QA341_CMP_PARENT=json.dumps(before),QA341_CMP_CLOSURE=json.dumps(closure))
        code=subprocess.call(['unshare','--user','--map-root-user','--net',sys.executable,str(own),*sys.argv[1:],'--inside'],env=env)
        after=network_snapshot();unchanged=before==after
        path=args.output/'consent-native.json'
        result=json.loads(path.read_text()) if path.exists() else {'schemaVersion':1,'kind':'runtime341-consent-native-observations',
            'status':'FAIL','completed':False,'runtime341Qualified':False,'fullAcceptance':False,'error':'Child produced no consent evidence'}
        result['parentIsolation']={'before':before,'after':after,'unchanged':unchanged};result['processExitCode']=code
        if not unchanged:result['status']='FAIL';result['error']='Parent network namespace/interfaces/routes changed';code=code or 1
        path.write_text(json.dumps(result,indent=2)+'\n');return code
    parent=json.loads(os.environ['QA341_CMP_PARENT']);assert closure==json.loads(os.environ['QA341_CMP_CLOSURE'])
    before=network_snapshot();assert_private_network(before,parent,loopback_up=False)
    for path,digest in helpers.items():
        target=args.output/'harness-snapshot'/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(read_file(args.helpers_root/path,expected=digest))
    target=args.output/'harness-snapshot'/'consent-runner.py';target.write_bytes(read_file(own,expected=own_sha))
    attested=attest_fixtures(args.fixtures);source=source_identity(attested)
    assert source['runtimeSha256']==args.expected_runtime_sha256 and source['sourceHead']==args.expected_source_head,'Wrong original runtime source'
    keys=args.artifact_key or ['off-baseline','on-refresh'];assert keys and len(keys)==len(set(keys)) and set(keys)<= {'off-baseline','on-refresh'}
    selected=[artifact for artifact in attested['artifacts'] if artifact['key'] in keys];assert len(selected)==len(keys)
    assert len(args.case)==len(set(args.case));plan=[(artifact,program,name)for artifact in selected for program in ('ads.js','ads.min.js')
        for name in (args.case or CASES) if name!='cmp-revoked-deferred-auction' or artifact['mode']['effectivePrebid']]
    assert plan
    from playwright.sync_api import sync_playwright
    rows=[]
    with sync_playwright() as pw:
        launch={'headless':True}
        if args.engine=='chromium':launch.update(executable_path=os.environ.get('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
        browser=getattr(pw,args.engine).launch(**launch);version=browser.version
        for artifact,program,name in plan:
            row=run_case(browser,args.helpers_root,artifact,program,name,args.engine);row['browserVersion']=version;rows.append(row)
            print(json.dumps({'engine':args.engine,'artifact':artifact['key'],'program':program,'case':name,'passed':row['passed'],'error':row.get('error')}),flush=True)
            (args.output/'in-progress.json').write_text(json.dumps(rows,indent=2)+'\n')
        browser.close()
    after=network_snapshot();assert before==after;assert_private_network(after,parent,loopback_up=False)
    assert sha256(read_file(own))==own_sha and harness_files(args.helpers_root)==helpers,'Native runner/helper bytes changed'
    final=attest_fixtures(args.fixtures);assert source_identity(final)==source and final['fixturesSha256']==attested['fixturesSha256'],'Original runtime/fixtures changed'
    passed=len(rows)==len(plan) and all(row['passed'] for row in rows)
    result={'schemaVersion':1,'kind':'runtime341-consent-native-observations','scope':'partial-consent-recovery-cohort',
        'status':'PASS' if passed else 'FAIL','completed':True,'runtime341Qualified':False,'fullAcceptance':False,
        'source':source,'fixturesSha256':attested['fixturesSha256'],'artifacts':[public_artifact(artifact)for artifact in selected],
        'engine':args.engine,'browserVersion':version,'harness':closure,'helperGeneration':helper_generation,'tcCodecProof':codec_proof(),
        'networkIsolation':{'before':before,'after':after},'cases':rows,'total':len(rows),'passed':sum(row['passed']for row in rows),
        'limits':['Synthetic TCF provider events with genuine true GDPR scope and standard valid synthetic consent strings; no real user data.',
            'Exact original wrapper/SDK/GPT and native callbacks/results; external responses and their timing are controlled offline.',
            'A withheld exact GPT response exercises recoverable pre-native CMP binding; actual post-native replacement requires reload.',
            'No hosted TEST, publisher traffic, collector, revenue, UI or whole-version release qualification.']}
    (args.output/'consent-native.json').write_text(json.dumps(result,indent=2)+'\n');return 0 if passed else 1


if __name__=='__main__':raise SystemExit(main())
