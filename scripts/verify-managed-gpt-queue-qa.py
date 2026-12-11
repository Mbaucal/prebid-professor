"""Independent native GPT submission ownership, using source-bound monetization fixtures.

Only GPT's own CMP consumer is delayed. The wrapper and native Prebid receive
the same valid EU decision immediately. Every HTTP request is fulfilled/aborted.
"""
import argparse,gzip,hashlib,importlib.util,json,traceback
from datetime import datetime,timezone,timedelta
from pathlib import Path
from urllib.parse import parse_qs,urlsplit
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
ORIGIN='https://gpt-queue.example.invalid'
NOW=datetime(2026,12,11,12,tzinfo=timezone.utc)
CASES=['initial-control','initial-delay','refresh-after-delay','refresh-native-update','dispose-queued','route-queued','signals-pending-queued','signals-changed-queued']

def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
TC=load('gpt_queue_tcf',ROOT/'scripts/verify-managed-adversarial.py').tc_string()
SETUP=r'''(()=>{
 const f=window.fixture={raw:[],events:[],bids:[],auctions:[],cmp:[],held:[],nativeListeners:[],serial:0,depth:0,holdNative:window.__QA_CASE!=='initial-control',keywords:{route_name:'A',control_mode:'regular'}};
 const identities=new WeakMap();let cmpSerial=0;
 const purpose=Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,true])),vendor=Object.fromEntries(Array.from({length:1000},(_,i)=>[i+1,true]));
 const decision=()=>({gdprApplies:true,cmpStatus:'loaded',eventStatus:'tcloaded',listenerId:1,tcString:window.__QA_TC,purpose:{consents:purpose,legitimateInterests:purpose},vendor:{consents:vendor,legitimateInterests:vendor}});
 window.__tcfapi=(command,version,callback,id)=>{
  const caller=(new Error().stack||'').split('\n')[2]||'',native=/pubads_impl|\/gpt\.js/.test(caller),serial=++cmpSerial;
  f.cmp.push({command,native,serial,at:performance.now(),caller});
  if(command==='ping'){callback({cmpLoaded:true,cmpStatus:'loaded',gdprApplies:true,apiVersion:'2.2'},true);return;}
  if(command==='removeEventListener'){callback(true);return;}
  if(command!=='addEventListener'&&command!=='getTCData'){callback(false);return;}
  const data={...decision(),listenerId:serial};if(native&&command==='addEventListener')f.nativeListeners.push(callback);
  const send=()=>callback(data,true);if(native&&f.holdNative)f.held.push(send);else send();
 };
 f.release=()=>{f.holdNative=false;const pending=f.held;f.held=[];pending.forEach(fn=>fn());};
 f.nativeUpdate=()=>{f.holdNative=true;for(const callback of f.nativeListeners){callback({...decision(),cmpStatus:'loading',eventStatus:'cmpuishown',tcString:''},true);f.held.push(()=>callback(decision(),true));}};
 window.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'known',country:'RS',source:'cloudflare'}),ready:()=>Promise.resolve(__AD_GEO.getSnapshot())};
 window.adsKeywords=f.keywords;
 window.googletag={cmd:[()=>{
  const service=googletag.pubads(),define=googletag.defineSlot,refresh=service.refresh;
  googletag.defineSlot=function(){const slot=define.apply(this,arguments);if(slot)identities.set(slot,++f.serial);return slot;};
  service.refresh=function(list,options){f.raw.push({at:performance.now(),phase:adRuntime.inspect().phase,slots:(list||service.getSlots()).map(slot=>({id:slot.getSlotElementId(),serial:identities.get(slot),targeting:slot.getConfig('targeting').targeting})),options:options||{}});f.depth++;try{return refresh.apply(this,arguments);}finally{f.depth--;}};
  for(const type of ['slotRequested','slotRenderEnded','impressionViewable'])service.addEventListener(type,e=>f.events.push({type,at:performance.now(),serial:identities.get(e.slot),id:e.slot.getSlotElementId(),inNativeRefresh:f.depth>0,empty:e.isEmpty??null}));
 }]};
 window.pbjs={que:[()=>{const request=pbjs.requestBids;pbjs.requestBids=function(input){f.auctions.push({at:performance.now(),codes:(input.adUnits||[]).map(unit=>unit.code)});return request.apply(this,arguments);};pbjs.setBidderConfig({bidders:['pubmatic'],config:{pubmatic:{gzipEnabled:false}}});pbjs.onEvent('bidResponse',bid=>f.bids.push({at:performance.now(),adId:bid.adId,code:bid.adUnitCode,auctionId:bid.auctionId}));}]};
 f.mount=(name='A')=>{f.keywords={route_name:name,control_mode:'regular'};f.page=adRuntime.beginPage({key:name,keywords:f.keywords,signalsReady:true});f.element=document.createElement('div');f.element.id='P1';f.element.className='wrapperAd';f.element.style.cssText='width:300px;height:250px';document.body.append(f.element);f.slot=adRuntime.registerSlot(f.page,{id:'P1',element:f.element});};
 f.unmount=()=>{adRuntime.disposePage(f.page);f.element.remove();};
 f.signals=ready=>{f.keywords={route_name:'B',control_mode:'regular'};adRuntime.setSignals(f.page,{keywords:f.keywords,signalsReady:ready});};
 f.snapshot=()=>({at:performance.now(),inspect:adRuntime.inspect(),raw:f.raw,events:f.events,bids:f.bids,auctions:f.auctions,cmp:f.cmp,held:f.held.length,slots:googletag.pubads().getSlots().map(slot=>({id:slot.getSlotElementId(),serial:identities.get(slot),targeting:slot.getConfig('targeting').targeting}))});
})();'''

def advance(page,ms):
    while ms>0:
        step=min(100,ms);page.clock.run_for(step);page.wait_for_timeout(3);ms-=step
def until(page,predicate,limit=12000):
    for _ in range(limit//100):
        if page.evaluate(predicate):return
        advance(page,100)
    raise AssertionError('Milestone missing: '+predicate)
def check(row,label,value):row['checks'].append({'label':label,'passed':bool(value)})
def decode(request):
    q=parse_qs(urlsplit(request.url).query)
    if request.method=='POST'and request.post_data:q.update(parse_qs(request.post_data))
    return {'query':q,'page':parse_qs(q.get('cust_params',[''])[0]),'slot':parse_qs(q.get('prev_scp',q.get('scp',['']))[0].split('|')[0])}
def filled(ad_id):
    meta=[None]*34;meta[5]=250;meta[6]=300;meta[7]=False;meta[33]='synthetic-queue'
    html='<html><body style="margin:0;width:300px;height:250px;background:#bcd">Synthetic GPT queue creative</body></html>'
    if ad_id:html='<html><body style="margin:0"><script>parent.pbjs.renderAd(document,'+json.dumps(ad_id)+');</script></body></html>'
    return json.dumps({'/12345/managed-monetization/P1':meta},separators=(',',':'))+'\n'+html.replace('\\','\\\\').replace('\n','\\n')+'\n'

def run(browser,folder,manifest,case,program,demand):
    variant='gam-only'if demand=='gam'else'cache-on';package=next(p for p in manifest['packages']if p['variant']==variant and p['program']==program)
    row={'case':case,'program':program,'demand':demand,'checks':[],'wire':[],'bidderWire':[],'errors':[],'blocked':[],'passed':False,'networkPassThrough':0}
    context=browser.new_context(viewport={'width':1280,'height':900},service_workers='block');page=context.new_page();page.on('pageerror',lambda e:row['errors'].append(str(e)))
    gpt={entry['url']:(ROOT/'vendor/gpt/m202611120201'/entry['file']).read_bytes()for entry in manifest['gpt']['files']}
    for entry in manifest['gpt']['files']:assert hashlib.sha256(gpt[entry['url']]).hexdigest()==entry['sha256']
    def route(r):
        request=r.request;url=request.url
        if url==ORIGIN+'/':r.fulfill(content_type='text/html',body='<!doctype html><html><head><link rel="icon" href="data:,"><script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'+('<script src="/prebid.js"></script>'if demand=='prebid'else'')+'<script defer src="/ads.js"></script></head><body style="margin:0"></body></html>')
        elif url==ORIGIN+'/ads.js':r.fulfill(content_type='application/javascript',body=(folder/package['path']).read_bytes())
        elif url==ORIGIN+'/prebid.js':r.fulfill(content_type='application/javascript',body=(folder/'prebid.js').read_bytes())
        elif url in gpt:r.fulfill(content_type='application/javascript',body=gpt[url])
        elif '/gampad/ads?'in url:
            data=decode(request);data['at']=page.evaluate('performance.now()');row['wire'].append(data);r.fulfill(status=200,content_type='text/plain; charset=utf-8',headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body=filled(data['slot'].get('hb_adid',[None])[0]))
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs')or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            if request.method=='OPTIONS':r.fulfill(status=204,headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'});return
            raw=request.post_data_buffer or b'';data=json.loads(gzip.decompress(raw)if raw[:2]==b'\x1f\x8b'else raw);row['bidderWire'].append(data)
            bids=[{'id':'synthetic-'+imp['id'],'impid':imp['id'],'price':2.5,'w':300,'h':250,'adm':'<div style="width:300px;height:250px">Synthetic Prebid creative</div>','crid':'synthetic','mtype':1,'adomain':['example.invalid'],'ext':{'prebid':{'type':'banner'}}}for imp in data['imp']]
            r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body=json.dumps({'id':data['id'],'cur':'EUR','seatbid':[{'bid':bids}]}))
        elif 'cdn.jsdelivr.net/gh/prebid/currency-file'in url:r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps({'conversions':{'EUR':{'EUR':1,'USD':1},'USD':{'USD':1,'EUR':1}}}))
        else:row['blocked'].append(url);r.abort()
    context.route('**/*',route);page.add_init_script('window.__QA_TC='+json.dumps(TC)+';window.__QA_CASE='+json.dumps(case)+';');page.add_init_script(SETUP);page.clock.install(time=NOW-timedelta(days=1));page.clock.pause_at(NOW)
    try:
        page.goto(ORIGIN+'/',wait_until='domcontentloaded');until(page,'window.adRuntime?.protocol==="managed-display-v1"&&window.googletag?.apiReady');page.evaluate('fixture.mount()')
        if case=='initial-control':
            advance(page,3000);check(row,'immediate native consent makes one submission and one GAM request',len(page.evaluate('fixture.raw'))==1 and len(row['wire'])==1)
        else:
            until(page,'fixture.held.length>0&&fixture.raw.length>0');row['queued']=page.evaluate('fixture.snapshot()')
            old_bids={b['adId']for b in row['queued']['bids']}
            if case=='dispose-queued':page.evaluate('fixture.unmount()')
            elif case=='route-queued':page.evaluate("fixture.unmount();fixture.mount('B')")
            elif case=='signals-pending-queued':page.evaluate('fixture.signals(false)')
            elif case=='signals-changed-queued':page.evaluate('fixture.signals(true)')
            advance(page,2000);row['beforeRelease']=page.evaluate('fixture.snapshot()')
            expected_calls=2 if case in ['route-queued','signals-changed-queued']else 1
            check(row,'each current lease owns one unacknowledged native submission',len(row['beforeRelease']['raw'])==expected_calls)
            check(row,'native GPT decision is actually pending before release',not row['wire']and row['beforeRelease']['held']>0)
            page.evaluate('fixture.release()');advance(page,1500);row['afterRelease']=page.evaluate('fixture.snapshot()')
            if case in ['dispose-queued','signals-pending-queued']:
                check(row,'retired or business-pending native slots send no queued request',not row['wire'])
                if case=='signals-pending-queued':
                    check(row,'unknown business status remains explicit',row['afterRelease']['inspect']['phase']=='signals-pending');page.evaluate('fixture.signals(true)');advance(page,2000)
                    check(row,'business readiness resumes exactly one current request',len(row['wire'])==1 and row['wire'][0]['page'].get('route_name')==['B'])
            else:
                check(row,'one current lease creates exactly one GAM request',len(row['wire'])==1)
                expected_route='B'if case in ['route-queued','signals-changed-queued']else'A'
                check(row,'queued wire contains current page targeting only',all(w['page'].get('route_name')==[expected_route]for w in row['wire']))
            if demand=='prebid'and case in ['route-queued','signals-pending-queued','signals-changed-queued']:
                check(row,'retired bid targeting cannot reach the replacement native request',all(w['slot'].get('hb_adid',[None])[0]not in old_bids for w in row['wire']))
            if case in ['refresh-after-delay','refresh-native-update']:
                first_sent=page.evaluate('fixture.events.find(e=>e.type==="slotRequested").at');advance(page,max(0,29000-int(page.evaluate('performance.now()')-first_sent)))
                if case=='refresh-native-update':page.evaluate('fixture.nativeUpdate()')
                advance(page,2500);row['refreshPending']=page.evaluate('fixture.snapshot()')
                if case=='refresh-native-update':page.evaluate('fixture.release()');advance(page,1000)
                check(row,'automatic refresh after the delayed decision submits once',len(page.evaluate('fixture.raw'))==2 and len(row['wire'])==2)
                advance(page,32000);check(row,'a later refresh proves no stuck or reentrant submission lock',len(page.evaluate('fixture.raw'))==3 and len(row['wire'])==3)
                row['nativeSynchronousEventObserved']=any(e['type']=='slotRequested'and e['inNativeRefresh']for e in page.evaluate('fixture.events'))
        row['state']=page.evaluate('fixture.snapshot()')
        expected_auctions=0 if demand=='gam'else 3 if case in ['refresh-after-delay','refresh-native-update']else 2 if case in ['route-queued','signals-pending-queued','signals-changed-queued']else 1
        check(row,'native Prebid auctions match current page and refresh work only',len(row['state']['auctions'])==expected_auctions)
        check(row,'runtime inspector identifies the fixture version',row['state']['inspect']['runtimeVersion']==manifest['runtimeVersion'])
        check(row,'no uncaught browser exceptions',not row['errors']);row['firstMarkerWireCount']=sum(w['slot'].get('aq_page_request')==['first']for w in row['wire']);row['passed']=all(c['passed']for c in row['checks'])
    except Exception as e:
        row['error']=repr(e);row['traceback']=traceback.format_exc()
        try:row['state']=page.evaluate('fixture.snapshot()')
        except Exception:pass
    finally:context.close()
    return row

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--fixtures',type=Path,required=True);parser.add_argument('--out',type=Path,required=True);parser.add_argument('--mode',choices=['baseline','fixed'],required=True);parser.add_argument('--require-registered',action='store_true');parser.add_argument('--case',action='append');parser.add_argument('--demand',choices=['gam','prebid','both'],default='both');args=parser.parse_args();manifest_bytes=(args.fixtures/'manifest.json').read_bytes();manifest=json.loads(manifest_bytes)
    assert manifest['kind']=='independent-managed-monetization-qa'
    assert manifest['files']['prebid.js']==manifest['nativeBuild']['buildSha256']
    if args.require_registered:
        assert manifest['registered']is True and manifest['candidateDirty']is False
        registration=manifest['registration']
        for key in ['descriptor','release']:
            assert registration[key]['version']==manifest['runtimeVersion']
            assert registration[key]['codeSha256']==manifest['source']['codeSha256']
        assert registration['nativeProof']['sha256']==manifest['files']['prebid.js']
    for name,digest in manifest['files'].items():assert hashlib.sha256((args.fixtures/name).read_bytes()).hexdigest()==digest,name
    cases=args.case or CASES;assert len(cases)==len(set(cases))and all(c in CASES for c in cases);demands=['gam','prebid']if args.demand=='both'else[args.demand]
    report={'kind':'independent-managed-gpt-queue-qa','mode':args.mode,'registered':manifest['registered'],'runtimeVersion':manifest['runtimeVersion'],'source':manifest['source'],'registration':manifest.get('registration'),'fixtureManifestSha256':hashlib.sha256(manifest_bytes).hexdigest(),'fixtureFiles':manifest['files'],'runnerSha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'tcfFixtureSourceSha256':hashlib.sha256((ROOT/'scripts/verify-managed-adversarial.py').read_bytes()).hexdigest(),'prebidSha256':manifest['files']['prebid.js'],'gpt':manifest['gpt'],'distinctScenarios':len(cases),'demands':demands,'programs':2,'expectedExecutions':len(cases)*len(demands)*2,'cases':[],'productionReady':False,'networkPassThrough':0,'scope':'Actual pinned native GPT and Prebid; independently delayed GPT CMP consumer with the same valid EU decision, locally intercepted transport. Synchronous fake-native reentrancy remains separate unit evidence.'}
    with sync_playwright()as p:
        browser=p.chromium.launch(headless=True);report['browser']=browser.version
        for program in ['ads.js','ads.min.js']:
            for demand in demands:
                for case in cases:
                    row=run(browser,args.fixtures,manifest,case,program,demand);report['cases'].append(row);print(json.dumps({'case':case,'demand':demand,'program':program,'passed':row['passed'],'failures':[c['label']for c in row['checks']if not c['passed']],'error':row.get('error')}),flush=True)
        browser.close()
    report['executions']=len(report['cases']);report['assertions']=sum(len(r['checks'])for r in report['cases']);report['passed']=report['executions']==report['expectedExecutions']and all(r['passed']for r in report['cases']);args.out.parent.mkdir(parents=True,exist_ok=True);assert not args.out.exists();args.out.write_text(json.dumps(report,indent=2)+'\n');return 0 if args.mode=='baseline'or report['passed']else 1
if __name__=='__main__':raise SystemExit(main())
