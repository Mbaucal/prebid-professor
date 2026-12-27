"""Independent registered hidden-layout and CMP timing audit, synthetic HTTP only."""
import argparse,gzip,hashlib,importlib.util,json,traceback
from datetime import datetime,timezone,timedelta
from pathlib import Path
from urllib.parse import parse_qs,urlsplit
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent.parent
ORIGIN='https://visibility-consent.example.invalid'
NOW=datetime(2026,12,11,12,tzinfo=timezone.utc)
CASES=['hidden-ancestor-lazy','hidden-ancestor-btf','hidden-ancestor-atf','zero-layout-lazy','zero-height-control','below-fold-control','hidden-prebid-prefetch','pending-prebid-hidden','pending-native-hidden','cmp-long-wait','cmp-short-wait','cmp-deadline-under','cmp-deadline-exact','business-only-control','cmp-before-eligibility','cmp-drop-resume']
KNOWN_FAILURES={
 'hidden-ancestor-lazy':{'hidden or layoutless inventory creates no demand'},
 'hidden-ancestor-btf':{'hidden or layoutless inventory creates no demand'},
 'hidden-ancestor-atf':{'hidden or layoutless inventory creates no demand'},
 'zero-layout-lazy':{'hidden or layoutless inventory creates no demand'},
 'hidden-prebid-prefetch':{'hidden or layoutless inventory creates no demand'},
 'pending-prebid-hidden':{'queued work cannot send GAM after its layout becomes hidden'},
 'pending-native-hidden':{'queued work cannot send GAM after its layout becomes hidden'},
 'cmp-long-wait':{'outgoing GAM request contains the actual configured CMP-wait bucket'},
 'cmp-short-wait':{'outgoing GAM request contains the actual configured CMP-wait bucket'},
 'cmp-deadline-under':{'outgoing GAM request contains the actual configured CMP-wait bucket'},
 'cmp-deadline-exact':{'outgoing GAM request contains the actual configured CMP-wait bucket'},
 'cmp-drop-resume':{'outgoing GAM request contains the actual configured CMP-wait bucket'},
}
spec=importlib.util.spec_from_file_location('visibility_tcf',ROOT/'scripts/verify-managed-adversarial.py');tc=importlib.util.module_from_spec(spec);spec.loader.exec_module(tc);TC=tc.tc_string()
SETUP=r'''(()=>{
 const f=window.fixture={raw:[],events:[],auctions:[],cmp:[],nativeHeld:[],nativeListeners:[],mode:window.__QA_CMP_PENDING?'pending':'eu',nativeHold:window.__QA_NATIVE_DELAY};
 const purposes=Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,true])),vendors=Object.fromEntries(Array.from({length:1000},(_,i)=>[i+1,true]));let serial=0;const listeners=new Map();
 function data(id){return {gdprApplies:true,eventStatus:f.mode==='pending'?'cmpuishown':'tcloaded',cmpStatus:'loaded',listenerId:id,tcString:f.mode==='pending'?'':window.__QA_TC,purpose:{consents:purposes,legitimateInterests:purposes},vendor:{consents:vendors,legitimateInterests:vendors}};}
 window.__tcfapi=(cmd,version,callback,id)=>{const caller=(new Error().stack||'').split('\n')[2]||'',native=/pubads_impl|\/gpt\.js/.test(caller),n=++serial;f.cmp.push({cmd,native,at:performance.now()});
  if(cmd==='ping'){callback({cmpLoaded:true,cmpStatus:'loaded',gdprApplies:true,apiVersion:'2.2'},true);return;}
  if(cmd==='removeEventListener'){callback(listeners.delete(id));return;}
  if(cmd==='addEventListener')listeners.set(n,callback);
  if(cmd==='addEventListener'||cmd==='getTCData'){if(native&&f.nativeHold)f.nativeHeld.push(()=>callback(data(n),true));else callback(data(n),true);}else callback(false);
 };
 f.consent=mode=>{f.mode=mode;for(const[id,callback]of listeners)callback(data(id),true);};
 f.releaseNative=()=>{f.nativeHold=false;const held=f.nativeHeld;f.nativeHeld=[];held.forEach(cb=>cb());};
 window.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'known',country:'RS',source:'cloudflare'}),ready:()=>Promise.resolve(__AD_GEO.getSnapshot())};
 window.googletag={cmd:[()=>{const service=googletag.pubads(),refresh=service.refresh;service.refresh=function(slots,options){f.raw.push({at:performance.now(),ids:(slots||service.getSlots()).map(s=>s.getSlotElementId())});return refresh.apply(this,arguments);};for(const type of ['slotRequested','slotRenderEnded'])service.addEventListener(type,e=>f.events.push({type,at:performance.now(),id:e.slot.getSlotElementId(),empty:e.isEmpty??null}));}]};
 window.pbjs={que:[()=>{pbjs.setBidderConfig({bidders:['pubmatic'],config:{pubmatic:{gzipEnabled:false}}});const request=pbjs.requestBids;pbjs.requestBids=function(input){f.auctions.push({at:performance.now(),ids:(input.adUnits||[]).map(u=>u.code)});return request.apply(this,arguments);};}]};
 f.mount=(kind,ready=true)=>{f.page=adRuntime.beginPage({key:'A',keywords:{route_name:'A',control_mode:'regular'},signalsReady:ready});f.outer=document.createElement('div');f.outer.style.cssText='position:absolute;left:0;top:'+(kind==='below'?3000:0)+'px';if(kind==='hidden')f.outer.style.display='none';f.element=document.createElement('div');f.element.id='P1';f.element.style.cssText='width:300px;min-height:250px';if(kind==='zero')f.element.style.cssText='width:0;height:0;min-height:0;overflow:hidden';if(kind==='zero-height')f.element.style.cssText='width:300px;height:0;min-height:0';f.outer.append(f.element);document.body.append(f.outer);f.slot=adRuntime.registerSlot(f.page,{id:'P1',element:f.element});f.mountedAt=performance.now();};
 f.ready=ready=>adRuntime.setSignals(f.page,{keywords:{route_name:'A',control_mode:'regular'},signalsReady:ready});
 f.hide=()=>{f.outer.style.display='none';};f.reveal=()=>{f.outer.style.display='block';f.element.style.cssText='width:300px;min-height:250px';f.outer.style.top='0px';};
 f.snapshot=()=>({at:performance.now(),inspect:adRuntime.inspect(),raw:f.raw,events:f.events,auctions:f.auctions,cmp:f.cmp,nativeHeld:f.nativeHeld.length,mode:f.mode,mountedAt:f.mountedAt,rect:(()=>{const r=f.element.getBoundingClientRect();return {top:r.top,width:r.width,height:r.height,boxes:f.element.getClientRects().length};})(),slots:googletag.pubads().getSlots().map(s=>({id:s.getSlotElementId(),path:s.getAdUnitPath()}))});
})();'''
def advance(page,ms):
    while ms>0:
        step=min(100,ms);page.clock.run_for(step);page.wait_for_timeout(5);ms-=step
def until(page,test,limit=12000):
    for _ in range(limit//100):
        if page.evaluate(test):return
        advance(page,100)
    raise AssertionError('Missing native milestone: '+test)
def check(row,label,value):row['checks'].append({'label':label,'passed':bool(value)})
def filled(ad_id=None):
    metadata=[None]*34;metadata[5]=250;metadata[6]=300;metadata[7]=False;metadata[33]='synthetic-audit'
    html='<html><body style="margin:0;width:300px;height:250px;background:#bad">Synthetic visibility audit</body></html>'
    if ad_id:html='<html><body><script>parent.pbjs.renderAd(document,'+json.dumps(ad_id)+');</script></body></html>'
    return json.dumps({'/12345/managed-monetization/P1':metadata},separators=(',',':'))+'\n'+html+'\n'
def run(browser,folder,manifest,case,program):
    prebid=case in ['hidden-prebid-prefetch','pending-prebid-hidden'];variant='prebid-lazy'if prebid else'gam-lazy'if case in ['hidden-ancestor-lazy','zero-layout-lazy','below-fold-control','cmp-before-eligibility']else'gam-btf'if case=='hidden-ancestor-btf'else'gam-only'
    row={'case':case,'program':program,'variant':variant,'checks':[],'wire':[],'bidderWire':[],'errors':[],'blocked':[],'networkPassThrough':0,'passed':False};held=[]
    context=browser.new_context(viewport={'width':1280,'height':900},service_workers='block');page=context.new_page();page.on('pageerror',lambda e:row['errors'].append(str(e)))
    gpt={e['url']:(ROOT/'vendor/gpt/m202611120201'/e['file']).read_bytes()for e in manifest['gpt']['files']}
    def route(r):
        request=r.request;url=request.url
        if url==ORIGIN+'/':r.fulfill(content_type='text/html',body='<!doctype html><html><head><link rel="icon"href="data:,"><script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'+('<script src="/prebid.js"></script>'if prebid else'')+'<script defer src="/ads.js"></script></head><body style="margin:0;min-height:6000px"></body></html>')
        elif url==ORIGIN+'/ads.js':r.fulfill(content_type='application/javascript',body=(folder/variant/program).read_bytes())
        elif url==ORIGIN+'/prebid.js':r.fulfill(content_type='application/javascript',body=(folder/'prebid.js').read_bytes())
        elif url in gpt:r.fulfill(content_type='application/javascript',body=gpt[url])
        elif '/gampad/ads?'in url:
            q=parse_qs(urlsplit(url).query)
            if request.method=='POST'and request.post_data:q.update(parse_qs(request.post_data))
            slots=parse_qs(q.get('prev_scp',q.get('scp',['']))[0].split('|')[0]);row['wire'].append({'at':page.evaluate('performance.now()'),'query':q,'page':parse_qs(q.get('cust_params',[''])[0]),'slot':slots});r.fulfill(status=200,content_type='text/plain; charset=utf-8',headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body=filled(slots.get('hb_adid',[None])[0]))
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs')or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            if request.method=='OPTIONS':r.fulfill(status=204,headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'});return
            raw=request.post_data_buffer or b'';data=json.loads(gzip.decompress(raw)if raw[:2]==b'\x1f\x8b'else raw);row['bidderWire'].append(data)
            bids=[{'id':'synthetic-'+i['id'],'impid':i['id'],'price':2.5,'w':300,'h':250,'adm':'<div style="width:300px;height:250px">Synthetic hidden-layout bid</div>','crid':'synthetic','mtype':1,'adomain':['example.invalid'],'ext':{'prebid':{'type':'banner'}}}for i in data['imp']]
            body=json.dumps({'id':data['id'],'cur':'EUR','seatbid':[{'bid':bids}]})
            if case=='pending-prebid-hidden'and not row.get('biddersReleased'):held.append((r,body))
            else:r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body=body)
        elif 'cdn.jsdelivr.net/gh/prebid/currency-file'in url:r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps({'conversions':{'EUR':{'EUR':1,'USD':1},'USD':{'USD':1,'EUR':1}}}))
        else:row['blocked'].append(url);r.abort()
    pending=case.startswith('cmp-');context.route('**/*',route);page.add_init_script('window.__QA_TC='+json.dumps(TC)+';window.__QA_CMP_PENDING='+json.dumps(pending)+';window.__QA_NATIVE_DELAY='+json.dumps(case=='pending-native-hidden')+';');page.add_init_script(SETUP);page.clock.install(time=NOW-timedelta(days=1));page.clock.pause_at(NOW)
    try:
        page.goto(ORIGIN+'/',wait_until='domcontentloaded');until(page,'window.adRuntime?.protocol==="managed-display-v1"&&window.googletag?.apiReady')
        hidden=case.startswith('hidden-');kind='hidden'if hidden else'zero'if case=='zero-layout-lazy'else'zero-height'if case=='zero-height-control'else'below'if case in ['below-fold-control','cmp-before-eligibility']else'visible'
        page.evaluate('(a)=>fixture.mount(a.kind,a.ready)',{'kind':kind,'ready':case!='business-only-control'})
        if hidden or case=='zero-layout-lazy':
            advance(page,10000);row['beforeReveal']=page.evaluate('fixture.snapshot()');check(row,'hidden or layoutless inventory creates no demand',not row['wire']and not row['bidderWire']);page.evaluate('fixture.reveal()');advance(page,4000)
            check(row,'revealed inventory sends exactly one native request and filled render',len(row['wire'])==1 and any(e['type']=='slotRenderEnded'and e['empty']is False for e in page.evaluate('fixture.events')))
        elif case=='zero-height-control':
            advance(page,4000);check(row,'positive-width genuine zero-height inventory remains initially eligible',len(row['wire'])==1)
        elif case=='below-fold-control':
            advance(page,10000);check(row,'far below-fold inventory sends no early request',not row['wire']);page.evaluate('fixture.reveal()');advance(page,4000);check(row,'fetch margin becomes eligible after actual geometry changes',len(row['wire'])==1)
        elif case in ['pending-prebid-hidden','pending-native-hidden']:
            until(page,'fixture.auctions.length>0'if prebid else'fixture.raw.length>0&&fixture.nativeHeld.length>0');advance(page,100);page.evaluate('fixture.hide()');advance(page,500);row['hiddenPending']=page.evaluate('fixture.snapshot()')
            if prebid:
                row['biddersReleased']=True
                for r,body in held:r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body=body)
                held.clear()
            else:page.evaluate('fixture.releaseNative()')
            advance(page,4000);row['afterHiddenCompletion']=page.evaluate('fixture.snapshot()');check(row,'queued work cannot send GAM after its layout becomes hidden',not row['wire']);page.evaluate('fixture.reveal()');advance(page,4000);check(row,'revealed current instance recovers exactly one native request',len(row['wire'])==1)
        else:
            expected='lt_500'
            if case=='business-only-control':
                advance(page,62000);check(row,'business-only wait sends no request',not row['wire']);page.evaluate('fixture.ready(true)')
            elif case=='cmp-before-eligibility':
                advance(page,62000);check(row,'ineligible below-fold CMP wait sends no request',not row['wire']);page.evaluate("fixture.consent('eu')");advance(page,1000);page.evaluate('fixture.reveal()')
            elif case=='cmp-drop-resume':
                advance(page,62000);check(row,'timeout never grants CMP permission',not row['wire']);page.evaluate("fixture.ready(false);fixture.consent('eu')");advance(page,1000);check(row,'dropping business readiness keeps requests paused',not row['wire']);page.evaluate("fixture.consent('pending');fixture.ready(true)");advance(page,800);page.evaluate("fixture.consent('eu')");expected='500_999'
            else:
                delay=62000 if case=='cmp-long-wait'else 1499 if case=='cmp-deadline-under'else 1500 if case=='cmp-deadline-exact'else 800;advance(page,delay);row['duringWait']=page.evaluate('fixture.snapshot()');check(row,'timeout never grants CMP permission',not row['wire']);page.evaluate("fixture.consent('eu')");expected='timeout'if case in ['cmp-long-wait','cmp-deadline-exact']else'1000_1499'if case=='cmp-deadline-under'else'500_999'
            advance(page,4000);check(row,'actual CMP and business decisions resume exactly one request',len(row['wire'])==1);row['expectedConsentBucket']=expected;check(row,'outgoing GAM request contains the actual configured CMP-wait bucket',len(row['wire'])==1 and row['wire'][0]['page'].get('aq_consent_wait')==[expected])
        row['state']=page.evaluate('fixture.snapshot()');check(row,'selected immutable runtime identifies itself',row['state']['inspect']['runtimeVersion']==manifest['runtimeVersion']);check(row,'no uncaught browser exception',not row['errors']);row['passed']=all(c['passed']for c in row['checks'])
    except Exception as e:
        row['error']=repr(e);row['traceback']=traceback.format_exc()
        try:row['state']=page.evaluate('fixture.snapshot()')
        except Exception:pass
    finally:
        for r,_ in held:
            try:r.abort()
            except Exception:pass
        context.close()
    return row

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--fixtures',type=Path,required=True);p.add_argument('--out',type=Path,required=True);p.add_argument('--mode',choices=['baseline','fixed'],required=True);p.add_argument('--case',action='append');args=p.parse_args();raw=(args.fixtures/'manifest.json').read_bytes();manifest=json.loads(raw)
    for path,digest in manifest['files'].items():assert hashlib.sha256((args.fixtures/path).read_bytes()).hexdigest()==digest,path
    for entry in manifest['gpt']['files']:assert hashlib.sha256((ROOT/'vendor/gpt/m202611120201'/entry['file']).read_bytes()).hexdigest()==entry['sha256']
    cases=args.case or CASES;assert len(cases)==len(set(cases))and all(case in CASES for case in cases)
    report={k:manifest[k]for k in ['runtimeVersion','registered','registration','source','nativeBuild','gpt','candidateCommit']};report.update({'kind':'independent-managed-visibility-consent-qa','mode':args.mode,'baseManifestSha256':hashlib.sha256(raw).hexdigest(),'fixtureFiles':manifest['files'],'runnerSha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'tcfFixtureSourceSha256':hashlib.sha256((ROOT/'scripts/verify-managed-adversarial.py').read_bytes()).hexdigest(),'scenarios':len(cases),'programs':2,'expectedExecutions':len(cases)*2,'networkPassThrough':0,'productionReady':False,'cases':[]})
    with sync_playwright()as p:
        browser=p.chromium.launch(headless=True);report['browser']=browser.version
        for program in ['ads.js','ads.min.js']:
            for case in cases:
                row=run(browser,args.fixtures,manifest,case,program);failed={c['label']for c in row['checks']if not c['passed']};expected=KNOWN_FAILURES.get(case,set());row['expectedFailedChecks']=sorted(expected);row['expectedOutcome']='known-regression'if args.mode=='baseline'and expected else'control-pass';row['observedOutcome']='pass'if row['passed']else'reproduced-known-regression'if args.mode=='baseline'and not row.get('error')and failed==expected else'unexpected-failure';report['cases'].append(row);print(json.dumps({'case':case,'program':program,'passed':row['passed'],'observed':row['observedOutcome'],'failures':sorted(failed),'error':row.get('error')}),flush=True)
        browser.close()
    report['executions']=len(report['cases']);report['assertions']=sum(len(r['checks'])for r in report['cases']);complete=report['executions']==report['expectedExecutions'];report['passed']=complete and all(r['passed']for r in report['cases']);report['correctedAcceptance']=args.mode=='fixed'and report['passed'];report['baselineAccepted']=args.mode=='baseline'and complete and all(r['observedOutcome']==('reproduced-known-regression'if r['expectedFailedChecks']else'pass')for r in report['cases']);args.out.parent.mkdir(parents=True,exist_ok=True);assert not args.out.exists();args.out.write_text(json.dumps(report,indent=2)+'\n');return 0 if report['correctedAcceptance']or report['baselineAccepted']else 1
if __name__=='__main__':raise SystemExit(main())
