"""Exact generated 3.31 + production SDK and adapters, controlled GPT boundary.

Every HTTP request is intercepted. GPT dispatch/render/viewability is controlled;
the native auction, response objects, creative renderer, canonical CMP readiness,
compiled ownership hook and frozen A/B loader remain real and unmodified.
"""
import argparse
import gzip
import hashlib
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright


ROOT=Path(__file__).resolve().parents[2]
ORIGIN='https://placement.example.invalid'
NOW=datetime(2026,12,7,12,tzinfo=timezone.utc)
REFUSAL_TC='CQu4j2AQu4j2AABABAENABEgAAAAAAAAACKQAmgAAAAAAAAAAAAACaAAAAAAAAAAAAAAA'
CASES=[('readable','A','fresh'),('minified','A','fresh'),('minified','A','pubmatic-render'),
       ('readable','B','cache'),('minified','B','cache'),
       ('minified','A','off'),('minified','B','off'),
       ('minified','B','unrelated-render'),('minified','B','old-render'),
       ('minified','B','cmp-refusal'),('minified','B','activity-denied')]


SETUP=r"""(()=>{
  const options=%OPTIONS%,f=window.fixture={responses:[],renders:[],viewable:[],dispatch:[],inflight:0,phase:'pending'};
  const refs=new Map();
  const fetch=window.fetch.bind(window);window.fetch=(...args)=>{f.inflight++;return fetch(...args).finally(()=>f.inflight--);};
  const send=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.send=function(...args){f.inflight++;this.addEventListener('loadend',()=>f.inflight--,{once:true});return send.apply(this,args);};
  const random=crypto.getRandomValues.bind(crypto);crypto.getRandomValues=function(values){
    if(values instanceof Uint32Array&&values.length===1&&document.currentScript?.src===location.origin+'/ads.js'){
      values[0]=options.arm==='A'?0:4294967295;return values;
    }return random(values);
  };
  window.adsKeywords={publisher_key:'preserved'};
  window.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'known',country:'RS',source:'cloudflare'}),ready:()=>Promise.resolve(__AD_GEO.getSnapshot())};
  window.__qaIo=[];window.IntersectionObserver=class{
    constructor(callback,options){this.callback=callback;this.options=options;__qaIo.push(this);}
    observe(){}unobserve(){}disconnect(){}
  };
  let ready=false,refused=false;const listeners=[];
  const zero=n=>Object.fromEntries(Array.from({length:n},(_,i)=>[i+1,false]));
  const denial={gdprApplies:true,listenerId:1,eventStatus:'useractioncomplete',cmpStatus:'loaded',tcString:%REFUSAL%,
    tcfPolicyVersion:4,cmpId:1,cmpVersion:1,isServiceSpecific:true,purposeOneTreatment:false,publisherCC:'RS',
    purpose:{consents:zero(24),legitimateInterests:zero(24)},vendor:{consents:zero(77),legitimateInterests:zero(77)},
    specialFeatureOptins:zero(12),publisher:{consents:zero(24),legitimateInterests:zero(24),restrictions:{}}};
  const data=()=>refused?denial:ready?{gdprApplies:false,listenerId:1,eventStatus:'useractioncomplete',cmpStatus:'loaded'}:
    {gdprApplies:true,listenerId:1,eventStatus:'cmpuishown',cmpStatus:'loaded'};
  window.__tcfapi=(command,version,callback)=>{
    if(command==='addEventListener'){listeners.push(callback);callback(data(),true);}
    else if(command==='getTCData')callback(data(),true);
    else if(command==='ping')callback({cmpLoaded:true,gdprApplies:refused||!ready,cmpStatus:'loaded'},true);
    else callback(true);
  };
  f.release=()=>{ready=true;for(const callback of listeners)callback({...data()},true);};
  f.refuse=()=>{ready=true;refused=true;for(const callback of listeners)callback({...data()},true);};
  // This dispatcher is controlled. It never claims to be a real GAM response.
  const p=__testAds.service,pageKeys={};
  p.setTargeting=(key,value)=>{pageKeys[key]=Array.isArray(value)?value:[String(value)];return p;};
  p.clearTargeting=key=>{if(key===undefined){for(const name of Object.keys(pageKeys))delete pageKeys[name];}else delete pageKeys[key];return p;};
  p.getTargeting=key=>pageKeys[key]||[];p.getTargetingKeys=()=>Object.keys(pageKeys);
  p.getConfig=()=>({targeting:pageKeys});p.getTargetingMap=()=>pageKeys;
  googletag.setConfig=value=>{for(const[key,entry]of Object.entries(value?.targeting||{}))p.setTargeting(key,entry);};
  p.refresh=function(slots){
    for(const slot of slots||[]){
      const keys=Object.fromEntries(slot.getTargetingKeys().map(key=>[key,slot.getTargeting(key)]));
      f.dispatch.push({code:slot.getSlotElementId(),phase:f.phase,keys,at:Date.now()});
      __testAds.observations.requests.push({id:slot.getSlotElementId(),at:Date.now()});
      __testAds.emit('slotRequested',{slot});
    }
  };
  f.slot=code=>__testAds.slots.find(slot=>slot.getSlotElementId()===code);
  f.render=(adId,unrelated=false)=>{
    const frame=document.createElement('iframe');frame.dataset.nativeQa='1';frame.width='300';frame.height='250';
    document.getElementById(unrelated?'unowned':'Billboard').append(frame);
    f.frame=frame;pbjs.renderAd(frame.contentDocument,adId);
  };
  f.signal=()=>{
    const slot=f.slot('Billboard');
    __testAds.emit('slotRenderEnded',{slot,isEmpty:false,isBackfill:false,size:[300,250],lineItemId:1,creativeId:2});
    __testAds.emit('impressionViewable',{slot});
  };
  f.snapshot=()=>({responses:f.responses,renders:f.renders,viewable:f.viewable,dispatch:f.dispatch,
    viewability:window.__AD_VIEWABILITY?.snapshot()||null,readiness:window.__AD_READINESS?.snapshot()||null,
    cache:window.__AD_BID_CACHE?.snapshot()||null,assignment:window.AdVariant?.snapshot()||null,
    auctions:window.pbjs?.getEvents?.().filter(event=>event.eventType==='auctionInit').length||0});
  window.pbjs={que:[()=>{
    pbjs.setBidderConfig({bidders:['pubmatic'],config:{pubmatic:{gzipEnabled:false}}});
    pbjs.onEvent('bidResponse',bid=>{
      refs.set(bid.adId,bid);
      f.responses.push({adId:bid.adId,auctionId:bid.auctionId,bidder:bid.bidder,code:bid.adUnitCode,cpm:bid.cpm,phase:f.phase});
    });
    pbjs.onEvent('adRenderSucceeded',event=>f.renders.push({adId:event.adId,
      sameResponseObject:refs.get(event.adId)===event.bid,docAvailable:!!event.doc,code:event.bid?.adUnitCode}));
    pbjs.onEvent('bidViewable',bid=>f.viewable.push({adId:bid.adId,auctionId:bid.auctionId,
      sameResponseObject:refs.get(bid.adId)===bid,code:bid.adUnitCode}));
  }]};
})();"""


def fixture(path):
    manifest=json.loads((path/'manifest.json').read_text())
    assert manifest['version']=='3.31.0'
    assert manifest['nativeBuild']['kind']=='ad-prebid-build-candidate'
    assert 'adViewability' in manifest['prebid']['modules'] and 'viewability401Qa' not in manifest['prebid']['modules']
    files={}
    for name,digest in manifest['files'].items():
        if manifest.get('storage',{}).get(name)=='gzip':
            data=gzip.decompress((path/(name+'.gz')).read_bytes())
        else:data=(path/name).read_bytes()
        assert hashlib.sha256(data).hexdigest()==digest, name
        files[name]=data
    for package in manifest['packages']:
        assert package['config']['loader']['version']=='1.5.0'
        for arm in ['A','B']:
            arm_config=package['config']['arms'][arm]
            assert hashlib.sha256(files[package['folder']+'/'+arm_config['path']]).hexdigest()==arm_config['sha256']
        assert hashlib.sha256(files[package['folder']+'/prebid.js']).hexdigest()==manifest['nativeBuild']['buildSha256']
    return manifest,files


def advance(page,milliseconds):
    while milliseconds>0:
        step=min(milliseconds,500)
        page.clock.run_for(step)
        milliseconds-=step
        page.wait_for_timeout(2)
        for _ in range(300):
            if page.evaluate('fixture.inflight')==0:break
            page.wait_for_timeout(2)
        else:raise AssertionError('Synthetic native requests did not settle')


def run_case(browser,package,program,arm,scenario,mock):
    manifest,files=package
    meta=next(row for row in manifest['packages'] if row['folder']==program)
    context=browser.new_context(viewport={'width':1440,'height':1000},service_workers='block')
    page=context.new_page()
    wire=[];errors=[];blocked=[];served=[];rounds={}
    result={'program':program,'arm':arm,'scenario':scenario,'passed':False}
    page.on('pageerror',lambda error:errors.append(str(error)))
    def route(request):
        url=request.request.url
        path=url.removeprefix(ORIGIN+'/') if url.startswith(ORIGIN+'/') else ''
        relative=program+'/'+path
        if url==ORIGIN+'/fixture':
            request.fulfill(content_type='text/html',body='<!doctype html><html><head><link rel="icon" href="data:,"><script src="/prebid.js"></script><script defer src="/ads.js"></script></head><body style="margin:0"><div id="Billboard" class="wrapperAd" style="height:250px"></div><div id="P1" class="wrapperAd lazyAd" style="height:250px"></div><div id="unowned" style="height:250px"></div><main style="height:2000px"></main></body></html>')
        elif relative in files:
            served.append(path)
            request.fulfill(content_type='application/javascript',body=files[relative])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            if request.request.method=='OPTIONS':
                request.fulfill(status=204,headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true','access-control-allow-headers':'*','access-control-allow-methods':'POST'})
                return
            bidder='openx' if 'openx.net' in url else 'pubmatic'
            raw=request.request.post_data_buffer or b''
            if raw[:2]==b'\x1f\x8b':raw=gzip.decompress(raw)
            body=json.loads(raw);wire.append({'bidder':bidder,'body':body})
            bids=[]
            for imp in body['imp']:
                code=imp.get('ext',{}).get('divid') or imp.get('ext',{}).get('pbcode')
                key=bidder+':'+str(code);rounds[key]=rounds.get(key,0)+1
                prices=([10,9,8] if bidder=='openx' else [7,6,5]) if rounds[key]==1 else [1 if bidder=='openx' else .5]
                for index,price in enumerate(prices):
                    bids.append({'id':f'{bidder}-{code}-{rounds[key]}-{index}','impid':imp['id'],'price':price,
                      'w':300,'h':250,'mtype':1,'adm':'<div>Locally intercepted production native adapter</div>',
                      'crid':'local-'+bidder,'adomain':['example.invalid'],'ext':{'prebid':{'type':'banner'}}})
            request.fulfill(content_type='application/json',headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true'},
                body=json.dumps({'id':body.get('id','fixture'),'cur':'EUR','seatbid':[{'seat':bidder,'bid':bids}]}))
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file@1/latest.json'):
            request.fulfill(content_type='application/json',headers={'access-control-allow-origin':'*'},body=json.dumps({'conversions':{'EUR':{'EUR':1,'USD':1},'USD':{'USD':1,'EUR':1}}}))
        else:blocked.append(url);request.abort()
    try:
        context.route('**/*',route)
        page.clock.install(time=NOW)
        page.clock.pause_at(NOW+timedelta(seconds=1))
        page.add_init_script(mock+'\n'+SETUP.replace('%OPTIONS%',json.dumps({'arm':arm})).replace('%REFUSAL%',json.dumps(REFUSAL_TC)))
        page.goto(ORIGIN+'/fixture')
        page.wait_for_function('!!window.__AD_RUNTIME_STARTED',timeout=5000)
        advance(page,100)
        assert not wire and page.evaluate('fixture.dispatch.length')==0
        assert page.evaluate('window.pbjs.viewability401Qa===undefined')
        page.evaluate("fixture.phase='initial';fixture.release()")
        advance(page,2500)
        initial=page.evaluate('fixture.snapshot()')
        dispatched=[row for row in initial['dispatch'] if row['code']=='Billboard']
        assert len(dispatched)==1,initial
        assert initial['assignment']['executionArm']==arm and initial['assignment']['loader']=='1.5.0',initial
        ad_id=dispatched[0]['keys']['hb_adid_pubmatic' if scenario=='pubmatic-render' else 'hb_adid'][0]
        source=next(row for row in initial['responses'] if row['adId']==ad_id)
        assert source['cpm']==(7 if scenario=='pubmatic-render' else 10), source
        if scenario=='old-render':
            page.evaluate('(id)=>fixture.render(id)',ad_id)
        else:page.evaluate('({id,wrong})=>fixture.render(id,wrong)',{'id':ad_id,'wrong':scenario=='unrelated-render'})
        advance(page,100)
        rendered=page.evaluate('fixture.snapshot()')
        assert rendered['renders'] and rendered['renders'][-1]['sameResponseObject'] is True,rendered
        assert rendered['renders'][-1]['docAvailable'] is True
        if scenario=='cmp-refusal':page.evaluate('fixture.refuse()')
        if scenario=='activity-denied':page.evaluate("pbjs.setConfig({allowActivities:{reportAnalytics:{rules:[{allow:false}]}}})")
        before_signal=page.evaluate('fixture.snapshot()');wire_before=len(wire)
        page.evaluate('fixture.signal();fixture.signal()')
        advance(page,100)
        after=page.evaluate('fixture.snapshot()')
        positive=scenario in ['fresh','pubmatic-render','cache','old-render']
        assert len(after['viewable'])==(1 if positive else 0),after
        assert after['auctions']==before_signal['auctions'] and len(after['dispatch'])==len(before_signal['dispatch']) and len(wire)==wire_before,after
        if positive:assert after['viewable'][0]['adId']==ad_id and after['viewable'][0]['sameResponseObject'] is True,after
        if scenario in ['cache','old-render']:
            page.evaluate("fixture.phase='refresh'")
            advance(page,35000)
            warm=page.evaluate('fixture.snapshot()')
            refreshes=[row for row in warm['dispatch'] if row['code']=='Billboard' and row['phase']=='refresh']
            assert len(refreshes)==1,warm
            cached_id=refreshes[0]['keys']['hb_adid'][0]
            cached_source=next(row for row in initial['responses'] if row['adId']==cached_id)
            assert cached_source['cpm']==9 and cached_id!=ad_id,cached_source
            assert refreshes[0]['keys'].get('aq_bid_origin')==['cached'],refreshes[0]
            assert any(row['phase']=='refresh' and row['code']=='Billboard' and row['cpm']<9 for row in warm['responses']),warm
            page.evaluate('(id)=>fixture.render(id)',cached_id if scenario=='cache' else ad_id)
            advance(page,100)
            pre_refresh_signal=page.evaluate('fixture.snapshot()');wire_before=len(wire)
            page.evaluate('fixture.signal();fixture.signal()')
            advance(page,100)
            after=page.evaluate('fixture.snapshot()')
            assert len(after['viewable'])==(2 if scenario=='cache' else 1),after
            assert after['auctions']==pre_refresh_signal['auctions'] and len(after['dispatch'])==len(pre_refresh_signal['dispatch']) and len(wire)==wire_before,after
            if scenario=='cache':
                assert after['viewable'][-1]['adId']==cached_id and after['viewable'][-1]['sameResponseObject'] is True,after
        if scenario=='off':assert after['viewability'] is None,after
        else:
            assert after['viewability']['available'] is True,after
            native=after['viewability']['native']
            assert native['counts']['localEvents']==len(after['viewable'])
            assert native['counts']['trackerDelegations']==0 and native['counts']['deferredBillingDelegations']==0,native
            assert native['counts']['availableCallbackDelegations']==0,native
        assert not errors,errors
        assert not blocked,blocked
        assert not any('/gampad/ads?' in url for url in blocked)
        result.update(passed=True,initial=initial,beforeSignal=before_signal,after=after,wire=wire,served=served,blocked=blocked,browserErrors=errors)
    except Exception as error:
        import traceback
        result.update(error=repr(error),traceback=traceback.format_exc(),wire=wire,served=served,blocked=blocked,browserErrors=errors)
        try:result['failedSnapshot']=page.evaluate('fixture.snapshot()')
        except Exception:pass
    finally:context.close()
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--on',type=Path,required=True)
    parser.add_argument('--off',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--case',action='append')
    args=parser.parse_args()
    packages={'on':fixture(args.on),'off':fixture(args.off)}
    assert packages['on'][0]['feedback'] is True and packages['off'][0]['feedback'] is False
    mock=(ROOT/'tests/runtime/mock-ad-libraries.js').read_text()
    mock=mock[:mock.index('  window.pbjs = {')]+mock[mock.index('  window.__testAds ='):]
    args.out.mkdir(parents=True,exist_ok=True)
    report={'scope':'Exact generated readable/minified 3.31 arms and frozen1.5 loader, approved production native SDK, actual OpenX/PubMatic responses and native render identity. Controlled GPT event dispatcher; local BID_VIEWABLE only, no real GAM winning response/SSP receipt/revenue claim.',
      'productionBuildSha256':packages['on'][0]['nativeBuild']['buildSha256'],'cases':[],'passed':False}
    cases=[row for row in CASES if not args.case or row[2] in args.case]
    assert cases
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        report['browserVersion']=browser.version
        try:
            for program,arm,scenario in cases:
                result=run_case(browser,packages['off' if scenario=='off' else 'on'],program,arm,scenario,mock)
                report['cases'].append(result)
                print(json.dumps({'program':program,'arm':arm,'case':scenario,'passed':result['passed'],'error':result.get('error')}),flush=True)
        finally:browser.close()
    report['passed']=len(report['cases'])==len(cases) and all(row['passed'] for row in report['cases'])
    (args.out/'result.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':report['passed'],'passedCases':sum(row['passed'] for row in report['cases']),'cases':len(report['cases']),'report':str(args.out/'result.json')}))
    return 0 if report['passed'] else 1


if __name__=='__main__':raise SystemExit(main())
