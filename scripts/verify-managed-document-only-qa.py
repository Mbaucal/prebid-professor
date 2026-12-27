"""Native document formats with zero ordinary slots, HTML and actual React.

Every HTTP request is locally fulfilled or aborted. No publisher or paid traffic.
"""
import argparse,gzip,hashlib,importlib.util,json,traceback
from datetime import datetime,timezone,timedelta
from pathlib import Path
from urllib.parse import parse_qs,urlsplit
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
ORIGIN='https://managed-document.example.invalid'
NOW=datetime(2026,12,11,12,tzinfo=timezone.utc)
CASES=['filled-takeover-gam','filled-takeover-prebid','empty-fallback','cmp-pending']
spec=importlib.util.spec_from_file_location('special_native_helpers',ROOT/'scripts/verify-managed-special-formats-qa.py')
special=importlib.util.module_from_spec(spec);spec.loader.exec_module(special)
tc_spec=importlib.util.spec_from_file_location('document_tcf',ROOT/'scripts/verify-managed-adversarial.py');tc_module=importlib.util.module_from_spec(tc_spec);tc_spec.loader.exec_module(tc_module);TC=tc_module.tc_string()
SETUP=r'''(()=>{
 const f=window.fixture={enable:[],events:[],raw:[],defines:[],heldCmp:[],bids:[],won:[],auctions:[],cmp:[]};
 window.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'known',country:'RS',source:'cloudflare'}),ready:()=>Promise.resolve(__AD_GEO.getSnapshot())};
 const purpose=Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,true])),vendor=Object.fromEntries(Array.from({length:1000},(_,i)=>[i+1,true]));
 function decision(){return {gdprApplies:window.__QA_EU,eventStatus:'tcloaded',cmpStatus:'loaded',listenerId:1,...(window.__QA_EU?{tcString:window.__QA_TC,purpose:{consents:purpose,legitimateInterests:purpose},vendor:{consents:vendor,legitimateInterests:vendor}}:{})};}
 window.__tcfapi=(cmd,version,callback)=>{f.cmp.push({cmd,at:performance.now()});if(cmd==='ping')callback({cmpLoaded:!window.__QA_CMP_PENDING,cmpStatus:window.__QA_CMP_PENDING?'loading':'loaded',gdprApplies:window.__QA_EU},true);else if(cmd==='addEventListener'||cmd==='getTCData'){if(window.__QA_CMP_PENDING)f.heldCmp.push(callback);else callback(decision(),true);}else callback(true);};
 f.releaseCmp=()=>{window.__QA_CMP_PENDING=false;const list=f.heldCmp;f.heldCmp=[];list.forEach(cb=>cb(decision(),true));};
 window.googletag={cmd:[()=>{const enable=googletag.enableServices,define=googletag.defineSlot,oop=googletag.defineOutOfPageSlot,service=googletag.pubads(),refresh=service.refresh;
  googletag.enableServices=function(){f.enable.push({at:performance.now(),phase:window.adRuntime?.inspect().phase});return enable.apply(this,arguments);};
  googletag.defineSlot=function(){const slot=define.apply(this,arguments);if(slot)f.defines.push({id:slot.getSlotElementId(),path:slot.getAdUnitPath()});return slot;};
  googletag.defineOutOfPageSlot=function(){const slot=oop.apply(this,arguments);if(slot)f.defines.push({id:slot.getSlotElementId(),path:slot.getAdUnitPath()});return slot;};
  service.refresh=function(slots,options){f.raw.push({at:performance.now(),ids:(slots||service.getSlots()).map(s=>s.getAdUnitPath()),options:options||{}});return refresh.apply(this,arguments);};
  for(const type of ['slotRequested','slotRenderEnded','slotOnload','impressionViewable'])service.addEventListener(type,e=>f.events.push({type,at:performance.now(),id:e.slot.getSlotElementId(),path:e.slot.getAdUnitPath(),empty:e.isEmpty??null}));
 }]};
 window.pbjs={que:[()=>{pbjs.setBidderConfig({bidders:['pubmatic'],config:{pubmatic:{gzipEnabled:false}}});const request=pbjs.requestBids;pbjs.requestBids=function(options){f.auctions.push({at:performance.now(),ids:(options.adUnits||[]).map(u=>u.code)});return request.apply(this,arguments);};pbjs.onEvent('bidResponse',bid=>f.bids.push({code:bid.adUnitCode,adId:bid.adId}));pbjs.onEvent('bidWon',bid=>f.won.push({code:bid.adUnitCode,adId:bid.adId}));}]};
 f.ready=value=>{if(window.__QA_HOST==='react')__reactApi.ready(value);else if(f.page)adRuntime.setSignals(f.page,{keywords:{route_name:'B'},signalsReady:value});else updatePublisherAdSignals({keywords:{route_name:'A'},signalsReady:value});};
 f.navigate=value=>{if(window.__QA_HOST==='react')__reactApi.navigate('B',value);else{window[Symbol.for('ad.runtime.html-signals.v2')].dispose?.();f.page=adRuntime.beginPage({key:'B',keywords:{route_name:'B'},signalsReady:value});}};
 f.cleanup=()=>{if(window.__QA_HOST==='react')__reactApi.unmount();else if(f.page)adRuntime.disposePage(f.page);else window[Symbol.for('ad.runtime.html-signals.v2')].dispose?.();};
 f.snapshot=()=>({inspect:adRuntime.inspect(),enable:f.enable,events:f.events,raw:f.raw,defines:f.defines,bids:f.bids,won:f.won,auctions:f.auctions,cmp:f.cmp,heldCmp:f.heldCmp.length,ordinaryDOM:document.querySelectorAll('[data-ad-position],#Billboard,#P1,#P2').length,react:window.__reactState||null,slots:googletag.pubads().getSlots().map(s=>({id:s.getSlotElementId(),path:s.getAdUnitPath()})),visible:!!document.getElementById('adsx-takeover-overlay')?.classList.contains('is-visible')});
})();'''

def check(row,label,value):row['checks'].append({'label':label,'passed':bool(value)})

def run(browser,folder,manifest,case,host,program):
    prebid=case=='filled-takeover-prebid';variant='document-prebid'if prebid else'document-gam';prefix='prebid-host/'if prebid else''
    row={'case':case,'host':host,'program':program,'checks':[],'gam':[],'bidderWire':[],'blocked':[],'errors':[],'networkPassThrough':0,'passed':False};held=[]
    context=browser.new_context(viewport={'width':1280,'height':900},service_workers='block');page=context.new_page();page.on('pageerror',lambda e:row['errors'].append(str(e)))
    gpt={entry['url']:(ROOT/'vendor/gpt/m202611120201'/entry['file']).read_bytes()for entry in manifest['gpt']['files']}
    def response(r,ids,query):
        targeting=query.get('prev_scp',[''])[0].split('|')if query.get('prev_scp')else query.get('scp',[''])
        ad_ids={code:parse_qs(targeting[index]).get('hb_adid',[None])[0]for index,code in enumerate(ids)if index<len(targeting)}
        r.fulfill(status=200,content_type='text/plain; charset=utf-8',headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body=special.creative_response(ids,800,600,ad_ids=ad_ids))
    def route(r):
        request=r.request;url=request.url;path=urlsplit(url).path.lstrip('/')
        if url==ORIGIN+'/':r.fulfill(content_type='text/html',body='<!doctype html><html><head><link rel="icon"href="data:,"></head><body><div id="app"></div><script defer src="/'+('prebid-react-client.js'if prebid else'react-client.js')+'"></script></body></html>')
        elif url.startswith(ORIGIN+'/')and path.endswith('ads.js'):r.fulfill(content_type='application/javascript',body=(folder/variant/program).read_bytes())
        elif url.startswith(ORIGIN+'/')and path.endswith('prebid.js'):r.fulfill(content_type='application/javascript',body=(folder/'prebid.js').read_bytes())
        elif url.startswith(ORIGIN+'/')and path in manifest['files']:
            r.fulfill(content_type='text/html'if path.endswith('.html')else'application/javascript'if path.endswith('.js')else'text/plain',body=(folder/path).read_bytes())
        elif url.startswith(ORIGIN+'/')and path.endswith('.css'):r.fulfill(content_type='text/css',body='')
        elif url in gpt:r.fulfill(content_type='application/javascript',body=gpt[url])
        elif '/gampad/ads?'in url:
            query=special.decode(request);raw=[v for v in query.get('dids',[''])[0].split('~')if v];slots=page.evaluate('googletag.pubads().getSlots().map(s=>({id:s.getSlotElementId(),path:s.getAdUnitPath()}))')
            ids=[next((s['path'].split('/')[-1]for s in slots if s['id']==value or s['id'].startswith(value)),value)for value in raw]or[query.get('iu',['/unknown'])[0].split('/')[-1]]
            row['gam'].append({'ids':ids,'query':query,'at':page.evaluate('performance.now()')})
            if case=='cmp-pending'and'Overlay'in ids:held.append((r,ids,query))
            elif case=='empty-fallback'and'Overlay'in ids:r.fulfill(status=204,body='')
            else:response(r,ids,query)
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs')or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            if request.method=='OPTIONS':r.fulfill(status=204,headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'});return
            raw=request.post_data_buffer or b'';data=json.loads(gzip.decompress(raw)if raw[:2]==b'\x1f\x8b'else raw);row['bidderWire'].append(data);bids=[]
            for imp in data['imp']:
                size=imp.get('banner',{}).get('format',[{'w':800,'h':600}])[-1]
                bids.append({'id':'synthetic-'+imp['id'],'impid':imp['id'],'price':2.5,'w':size['w'],'h':size['h'],'adm':'<div style="width:800px;height:600px">Synthetic document Prebid creative</div>','crid':'synthetic-document','mtype':1,'adomain':['example.invalid'],'ext':{'prebid':{'type':'banner'}}})
            r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body=json.dumps({'id':data['id'],'cur':'EUR','seatbid':[{'bid':bids}]}))
        elif 'cdn.jsdelivr.net/gh/prebid/currency-file'in url:r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps({'conversions':{'EUR':{'EUR':1,'USD':1},'USD':{'USD':1,'EUR':1}}}))
        else:row['blocked'].append(url);r.abort()
    context.route('**/*',route);page.add_init_script('window.__QA_HOST='+json.dumps(host)+';window.__QA_CMP_PENDING='+json.dumps(case=='cmp-pending')+';window.__QA_EU='+json.dumps(case=='cmp-pending')+';window.__QA_TC='+json.dumps(TC)+';');page.add_init_script(SETUP)
    page.clock.install(time=NOW-timedelta(days=1));page.clock.pause_at(NOW)
    try:
        page.goto(ORIGIN+('/'if host=='react'else'/'+prefix+'integration/html/index.html'),wait_until='domcontentloaded')
        special.until(page,'window.adRuntime?.protocol==="managed-display-v1"&&window.googletag?.apiReady&&'+('window.__reactApi'if host=='react'else'typeof window.updatePublisherAdSignals==="function"'))
        special.advance(page,500);row['beforeBusinessReady']=page.evaluate('fixture.snapshot()')
        check(row,'unknown business policy enables no native service and sends no request',not row['beforeBusinessReady']['enable']and not row['gam'])
        page.evaluate('fixture.ready(true)')
        if case=='cmp-pending':
            special.advance(page,8000);row['duringCmpWait']=page.evaluate('fixture.snapshot()')
            check(row,'CMP wait beyond the timeout never enables services or sends a request',not row['duringCmpWait']['enable']and not row['gam']and row['duringCmpWait']['heldCmp']>0)
            page.evaluate('fixture.releaseCmp()');special.advance(page,2000)
            check(row,'document request resumes after the actual CMP decision',len(held)==1 and len(row['gam'])==1)
            page.evaluate('fixture.navigate(false)')
            for r,ids,query in held:response(r,ids,query)
            held.clear();special.advance(page,3000);row['retiredResponse']=page.evaluate('fixture.snapshot()')
            check(row,'retired filled response cannot present under unknown current business status',not row['retiredResponse']['visible']and row['retiredResponse']['inspect']['phase']=='signals-pending')
            check(row,'retired response cannot trigger a fallback while business status is unknown',not any('Interstitial'in call['ids']for call in row['gam']))
            page.evaluate('fixture.ready(true)');special.advance(page,2000)
        else:
            special.advance(page,6000);row['filled']=page.evaluate('fixture.snapshot()')
            if case=='empty-fallback':
                check(row,'empty TakeOver produces one native Interstitial fallback request',sum('Overlay'in call['ids']for call in row['gam'])==1 and sum('Interstitial'in call['ids']for call in row['gam'])==1)
                check(row,'fallback has an actual native render acknowledgement',any(e['type']=='slotRenderEnded'and e['path'].endswith('/Interstitial')for e in row['filled']['events']))
            else:
                check(row,'document TakeOver sends one GAM request and renders a filled native creative',sum('Overlay'in call['ids']for call in row['gam'])==1 and any(e['type']=='slotRenderEnded'and e['path'].endswith('/Overlay')and e['empty']is False for e in row['filled']['events'])and row['filled']['visible'])
            if prebid:
                check(row,'real Prebid auctions only the document position and supplies actual GAM bid targeting',len(row['filled']['auctions'])==1 and row['filled']['auctions'][0]['ids']==['Overlay']and bool(row['bidderWire'])and bool(row['filled']['bids'])and any('hb_adid='in'&'.join(call['query'].get('prev_scp',call['query'].get('scp',[])))for call in row['gam']))
                check(row,'the native friendly creative actually invokes Prebid rendering for its document bid',len(row['filled']['won'])==1 and row['filled']['won'][0]['code']=='Overlay'and row['filled']['won'][0]in row['filled']['bids'])
            count=len(row['gam']);page.evaluate('fixture.navigate(false)');special.advance(page,1500);row['afterRoute']=page.evaluate('fixture.snapshot()')
            check(row,'route retirement hides the old document presentation without replay',not row['afterRoute']['visible']and len(row['gam'])==count)
            page.evaluate('fixture.ready(true)');special.advance(page,1500)
            check(row,'current business readiness does not duplicate document requests',len(row['gam'])==count)
        page.evaluate('fixture.cleanup()');special.advance(page,1000);row['state']=page.evaluate('fixture.snapshot()')
        check(row,'document bootstrap enables native GPT services exactly once',len(row['state']['enable'])==1)
        check(row,'zero ordinary ad components or registered page positions are needed',row['state']['ordinaryDOM']==0 and row['state']['inspect']['totals']['registered']==0)
        check(row,'only configured document inventory is defined',bool(row['state']['defines'])and all(s['path'].endswith('/Overlay')or s['path'].endswith('/Interstitial')for s in row['state']['defines']))
        check(row,'runtime inspector identifies the selected immutable version',row['state']['inspect']['runtimeVersion']==manifest['version'])
        check(row,'no uncaught or provider integration errors',not row['errors']and not(row['state']['react']or{}).get('errors'))
        row['passed']=all(c['passed']for c in row['checks'])
    except Exception as e:
        row['error']=repr(e);row['traceback']=traceback.format_exc()
        try:row['state']=page.evaluate('fixture.snapshot()')
        except Exception:pass
    finally:
        for r,ids,query in held:
            try:r.fulfill(status=204,body='')
            except Exception:pass
        context.close()
    return row

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--fixtures',type=Path,required=True);p.add_argument('--out',type=Path,required=True);p.add_argument('--mode',choices=['fixed','baseline'],default='fixed');p.add_argument('--case',action='append');args=p.parse_args();manifest_bytes=(args.fixtures/'manifest.json').read_bytes();manifest=json.loads(manifest_bytes);assert manifest['suite']=='document-only'
    for name,digest in manifest['files'].items():assert hashlib.sha256((args.fixtures/name).read_bytes()).hexdigest()==digest,name
    cases=args.case or CASES;assert len(cases)==len(set(cases))and all(c in CASES for c in cases)
    report={k:manifest[k]for k in ['source','version','registered','qualification','registeredSourceCommit','registeredSourceSha256','sourceCommit','prebidBuild','gpt','react','reactPrebid']};report.update({'kind':'independent-managed-document-only-qa','mode':args.mode,'fixtureManifestSha256':hashlib.sha256(manifest_bytes).hexdigest(),'fixtureFiles':manifest['files'],'runnerSha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'specialHelperSha256':hashlib.sha256((ROOT/'scripts/verify-managed-special-formats-qa.py').read_bytes()).hexdigest(),'tcfFixtureSourceSha256':hashlib.sha256((ROOT/'scripts/verify-managed-adversarial.py').read_bytes()).hexdigest(),'distinctScenarios':len(cases),'hosts':['html','react'],'builds':2,'expectedExecutions':len(cases)*4,'cases':[],'productionReady':False,'networkPassThrough':0,'scope':__doc__})
    with sync_playwright()as p:
        browser=p.chromium.launch(headless=True);report['browser']=browser.version
        for program in ['ads.js','ads.min.js']:
            for host in ['html','react']:
                for case in cases:
                    row=run(browser,args.fixtures,manifest,case,host,program);report['cases'].append(row);print(json.dumps({'case':case,'host':host,'program':program,'passed':row['passed'],'failures':[c['label']for c in row['checks']if not c['passed']],'error':row.get('error')}),flush=True)
        browser.close()
    report['executions']=len(report['cases']);report['assertions']=sum(len(c['checks'])for c in report['cases']);report['passed']=report['executions']==report['expectedExecutions']and all(c['passed']for c in report['cases']);args.out.parent.mkdir(parents=True,exist_ok=True);assert not args.out.exists();args.out.write_text(json.dumps(report,indent=2)+'\n');return 0 if args.mode=='baseline'or report['passed']else 1
if __name__=='__main__':raise SystemExit(main())
