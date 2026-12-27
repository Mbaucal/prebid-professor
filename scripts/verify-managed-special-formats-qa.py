"""Independent special-format ownership QA, unmodified pinned GPT and Prebid.

All HTTP is synthetic/intercepted. A local BlueBillywig bootstrap stand-in proves
renderer dispatch and dimensions, not real vendor-player layout or paid delivery.
"""
import argparse,gzip,hashlib,json,time,traceback
from pathlib import Path
from datetime import datetime,timezone,timedelta
from urllib.parse import parse_qs,urlsplit
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
ORIGIN='https://managed-special.example.invalid'
NOW=datetime(2026,12,11,12,tzinfo=timezone.utc)
CASES=['sticky-desktop','sticky-mobile','sticky-after-close','sticky-empty-retry','takeover-desktop','takeover-mobile','takeover-pending-filled','takeover-pending-empty','interstitial-fallback','outstream-desktop','outstream-mobile','outstream-disabled','outstream-delayed-renderer']
SETUP=r'''(()=>{
const f=window.fixture={requests:[],events:[],defines:[],bids:[],native:[],played:[],errors:[],serial:0};const refs=new WeakMap();
window.adsKeywords={route_name:'A'};window.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'known',country:'RS',source:'cloudflare'}),ready:()=>Promise.resolve(__AD_GEO.getSnapshot())};
window.__tcfapi=(cmd,v,cb)=>{if(cmd==='addEventListener'||cmd==='getTCData')cb({gdprApplies:false,eventStatus:'tcloaded',cmpStatus:'loaded',listenerId:1},true);else if(cmd==='ping')cb({cmpLoaded:true,cmpStatus:'loaded',gdprApplies:false},true);else cb(true);};
window.googletag={cmd:[()=>{const service=googletag.pubads(),refresh=service.refresh,define=googletag.defineSlot,oop=googletag.defineOutOfPageSlot;
 googletag.defineSlot=function(){const slot=define.apply(this,arguments);if(slot){refs.set(slot,++f.serial);f.defines.push({id:slot.getSlotElementId(),path:slot.getAdUnitPath(),serial:f.serial});}return slot;};
 googletag.defineOutOfPageSlot=function(){const slot=oop.apply(this,arguments);if(slot){refs.set(slot,++f.serial);f.defines.push({id:slot.getSlotElementId(),path:slot.getAdUnitPath(),serial:f.serial});}return slot;};
 service.refresh=function(list,options){f.requests.push({at:performance.now(),slots:(list||service.getSlots()).map(slot=>({id:slot.getSlotElementId(),path:slot.getAdUnitPath(),serial:refs.get(slot),targeting:slot.getConfig('targeting').targeting})),options:options||{}});return refresh.apply(this,arguments);};
 for(const type of ['slotRequested','slotRenderEnded','slotOnload','impressionViewable'])service.addEventListener(type,e=>f.events.push({type,at:performance.now(),id:e.slot.getSlotElementId(),path:e.slot.getAdUnitPath(),serial:refs.get(e.slot),empty:e.isEmpty??null}));
}]};
window.pbjs={que:[()=>{pbjs.setBidderConfig({bidders:['pubmatic'],config:{pubmatic:{gzipEnabled:false}}});pbjs.onEvent('bidRequested',row=>f.native.push(JSON.parse(JSON.stringify(row))));pbjs.onEvent('bidResponse',bid=>f.bids.push({adId:bid.adId,code:bid.adUnitCode,width:bid.width,height:bid.height,playerWidth:bid.playerWidth,playerHeight:bid.playerHeight,mediaType:bid.mediaType,vastXml:bid.vastXml,vastUrl:bid.vastUrl}));}]};
f.begin=(key='A')=>adRuntime.beginPage({key,keywords:{route_name:key},signalsReady:true});
f.register=(page,id)=>{const element=document.createElement('div');element.id=id;element.className='wrapperAd';element.style.cssText='width:300px;min-height:250px';document.body.append(element);return {element,handle:adRuntime.registerSlot(page,{id,element})};};
f.mount=(key='A',ids=['Billboard','P1'])=>{window.__page=f.begin(key);window.__leases=ids.map(id=>f.register(__page,id));};
f.unmount=()=>{adRuntime.disposePage(__page);__leases.forEach(row=>row.element.remove());};
f.snapshot=()=>({inspect:adRuntime.inspect(),defines:f.defines,requests:f.requests,events:f.events,native:f.native,bids:f.bids,played:f.played,slots:googletag.pubads().getSlots().map(slot=>({id:slot.getSlotElementId(),path:slot.getAdUnitPath(),serial:refs.get(slot)})),ids:Array.from(document.querySelectorAll('[id]')).map(e=>e.id),html:document.body.innerHTML.slice(0,18000)});
})();'''

def advance(page,ms):
    while ms>0:
        step=min(100,ms);page.clock.run_for(step);page.wait_for_timeout(3);ms-=step
def until(page,predicate,limit=12000):
    for _ in range(limit//100):
        if page.evaluate(predicate):return
        advance(page,100)
    raise AssertionError('Missing milestone: '+predicate)
def check(row,label,condition):
    row['checks'].append({'label':label,'passed':bool(condition)})
def empty_sticky_observation(page):
    # Fake timer advancement does not advance Chromium's CSS compositor clock.
    # Keep virtual time paused before retry, and sample native state + CSS in one
    # browser task after the existing 350 ms visibility transition can settle.
    def sample():
        return page.evaluate("""(()=>{const n=document.getElementById('P1'),s=getComputedStyle(n);return {
          state:fixture.snapshot(),virtualTime:performance.now(),
          presentation:{visibility:s.visibility,display:s.display,loaded:n.classList.contains('ad-loaded'),opacity:Number(s.opacity)},
          animations:n.getAnimations().map(a=>({property:a.transitionProperty,state:a.playState,currentTime:a.currentTime,duration:a.effect.getTiming().duration}))
        };})()""")
    started=time.monotonic();before=sample();observed=before
    while not (observed['presentation']['visibility']=='hidden' and not observed['presentation']['loaded'] and observed['presentation']['opacity']==0) and time.monotonic()-started<2:
        page.wait_for_timeout(16)
        observed=sample()
    return observed,{'before':{key:value for key,value in before.items()if key!='state'},'after':{key:value for key,value in observed.items()if key!='state'},'elapsedRealMs':round((time.monotonic()-started)*1000,2),'nativeStateUnchanged':all(before['state'][key]==observed['state'][key]for key in ['requests','events','slots','defines'])}
def decode(request):
    q=parse_qs(urlsplit(request.url).query)
    if request.method=='POST'and request.post_data:q.update(parse_qs(request.post_data))
    return q
def creative_response(ids,width=300,height=250,ad_ids=None,viewport=1280):
    lines=[]
    for code in ids:
        creative_width,creative_height=((640,360)if viewport>=768 else(320,180))if code=='P2'else(width,height)
        ad_id=(ad_ids or{}).get(code)
        meta=[None]*34;meta[5]=creative_height;meta[6]=creative_width;meta[7]=False;meta[33]='synthetic-'+code
        html='<html><body style="margin:0;width:'+str(creative_width)+'px;height:'+str(creative_height)+'px;background:#bcd">Synthetic '+code+'</body></html>'
        if ad_id:html='<html><body style="margin:0"><script>parent.pbjs.renderAd(document,'+json.dumps(ad_id)+');</script></body></html>'
        lines.extend([json.dumps({'/12345/managed-special/'+code:meta},separators=(',',':')),html.replace('\\','\\\\').replace('\n','\\n')])
    return '\n'.join(lines)+'\n'

def run(browser,case,program,folder,manifest):
    variant='sticky-gam'if case.startswith('sticky-')else'takeover-gam'if case.startswith('takeover-')else'interstitial-gam'if case=='interstitial-fallback'else'outstream-prebid'
    width=390 if case.endswith('mobile')else 1920 if case=='outstream-disabled'else 1280
    row={'case':case,'program':program,'checks':[],'gam':[],'bidders':[],'blocked':[],'errors':[],'passed':False,'networkPassThrough':0,'vendorPlayerQualified':False}
    context=browser.new_context(viewport={'width':width,'height':900},service_workers='block');page=context.new_page();page.on('pageerror',lambda error:row['errors'].append(str(error)))
    gpt={entry['url']:(ROOT/'vendor/gpt/m202611120201'/entry['file']).read_bytes()for entry in manifest['gpt']['files']};held=[];held_gam=[]
    for entry in manifest['gpt']['files']:assert hashlib.sha256(gpt[entry['url']]).hexdigest()==entry['sha256']
    def route(r):
        request=r.request;url=request.url
        if url==ORIGIN+'/':
            pb='<script src="/prebid.js"></script>'if variant=='outstream-prebid'else''
            r.fulfill(content_type='text/html',body='<!doctype html><html><head><link rel="icon" href="data:,"><script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'+pb+'<script defer src="/ads.js"></script></head><body style="margin:0"></body></html>')
        elif url==ORIGIN+'/ads.js':r.fulfill(content_type='application/javascript',body=(folder/variant/program).read_bytes())
        elif url==ORIGIN+'/prebid.js':r.fulfill(content_type='application/javascript',body=(folder/'prebid.js').read_bytes())
        elif url in gpt:r.fulfill(content_type='application/javascript',body=gpt[url])
        elif '/gampad/ads?'in url:
            q=decode(request);raw_ids=[x for x in q.get('dids',[''])[0].split('~')if x]
            slots=page.evaluate("googletag.pubads().getSlots().map(slot=>({id:slot.getSlotElementId(),path:slot.getAdUnitPath()}))")
            ids=[next((s['path'].split('/')[-1]for s in slots if s['id']==code or s['id'].startswith(code)),code)for code in raw_ids]
            if not ids:ids=[q.get('iu',['/unknown'])[0].split('/')[-1]]
            row['gam'].append({'query':q,'ids':ids,'rawIds':raw_ids,'at':page.evaluate('performance.now()')})
            if case.startswith('takeover-pending-')and'Overlay'in ids:
                held_gam.append((r,ids));return
            if case=='interstitial-fallback'and'Overlay'in ids:r.fulfill(status=204,body='');return
            if case=='sticky-empty-retry'and'P1'in ids and sum('P1'in call['ids']for call in row['gam'])==1:
                r.fulfill(status=204,body='');return
            targets=q.get('prev_scp',[''])[0].split('|')if q.get('prev_scp')else q.get('scp',[''])
            ad_ids={code:parse_qs(targets[index]).get('hb_adid',[None])[0]for index,code in enumerate(ids)if code=='P2'and index<len(targets)}
            size=(800,600)if'Overlay'in ids and width>=1024 else(300,250)
            r.fulfill(status=200,content_type='text/plain; charset=utf-8',headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body=creative_response(ids,*size,ad_ids=ad_ids,viewport=width))
        elif url.startswith('https://hbopenbid.pubmatic.com/translator'):
            if request.method=='OPTIONS':r.fulfill(status=204,headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'*'});return
            raw=request.post_data_buffer or b'';data=json.loads(gzip.decompress(raw)if raw[:2]==b'\x1f\x8b'else raw);row['bidders'].append(data)
            bids=[]
            for imp in data['imp']:
                video=imp.get('video');w,h=(video['w'],video['h'])if video else(300,250)
                bids.append({'id':'synthetic-'+imp['id'],'impid':imp['id'],'price':2.5,'w':w,'h':h,'adm':'<VAST version="3.0"><Ad id="synthetic-'+str(len(row['bidders']))+'"></Ad></VAST>'if video else'<div>Synthetic banner</div>','crid':'synthetic','mtype':2 if video else 1,'ext':{'prebid':{'type':'video'if video else'banner'}}})
            r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body=json.dumps({'id':data['id'],'cur':'USD','seatbid':[{'bid':bids}]}))
        elif 'prebid.adnxs.com/pbc/v1/cache'in url:r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':ORIGIN},body=json.dumps({'responses':[{'uuid':'synthetic-special-cache'}]}))
        elif url=='https://pubmatic.bbvms.com/r/synthetic-au.js':
            script="window.bluebillywig={renderers:[{_id:'pubmatic-synthetic-au',bootstrap:function(config,element){fixture.played.push({code:config.code,elementId:element&&element.id,elementConnected:!!(element&&element.isConnected),hasVast:!!(config.vastXml||config.vastUrl),vast:config.vastXml||config.vastUrl});if(element)element.innerHTML='<div data-synthetic-player>Local renderer dispatch</div>';}}]};"
            if case=='outstream-delayed-renderer':held.append((r,script))
            else:r.fulfill(content_type='application/javascript',body=script)
        elif 'cdn.jsdelivr.net/gh/prebid/currency-file'in url:r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps({'conversions':{'USD':{'USD':1,'EUR':1},'EUR':{'USD':1,'EUR':1}}}))
        else:row['blocked'].append(url);r.abort()
    context.route('**/*',route);page.add_init_script(SETUP);page.clock.install(time=NOW-timedelta(days=1));page.clock.pause_at(NOW)
    try:
        page.goto(ORIGIN+'/',wait_until='domcontentloaded');until(page,'window.adRuntime?.protocol==="managed-display-v1"&&window.googletag?.apiReady')
        page.evaluate("fixture.mount('A',"+json.dumps(['P1']if case=='sticky-empty-retry'else['Billboard','P1','P2']if variant=='outstream-prebid'else['Billboard','P1'])+")")
        if case.startswith('takeover-pending-'):
            for _ in range(20):
                if held_gam:break
                advance(page,100)
        else:advance(page,6000)
        if case=='sticky-empty-retry':
            wire_before=len(row['gam']);observation,row['emptyStyleWait']=empty_sticky_observation(page)
            first=observation['state'];row['emptyPresentation']=observation['presentation']
            check(row,'CSS settlement keeps virtual time, native events, wire count and the original Sticky instance unchanged',row['emptyStyleWait']['before']['virtualTime']==row['emptyStyleWait']['after']['virtualTime']and row['emptyStyleWait']['nativeStateUnchanged']and len(row['gam'])==wire_before)
        else:first=page.evaluate('fixture.snapshot()')
        row['initial']=first
        if case=='sticky-empty-retry':
            initial=[event for event in first['events']if event['type']=='slotRenderEnded'and event['id']=='P1']
            check(row,'native first Sticky response is empty and has not been replaced',len(initial)==1 and initial[0]['empty']is True and sum('P1'in call['ids']for call in row['gam'])==1)
            check(row,'empty Sticky remains in its owned hidden presentation before retry',row['emptyPresentation']['visibility']=='hidden'and not row['emptyPresentation']['loaded'])
            check(row,'empty Sticky finishes its opacity transition before retry',row['emptyPresentation']['opacity']==0)
            until(page,"fixture.events.some(event=>event.type==='slotRenderEnded'&&event.id==='P1'&&event.empty===false)",90000)
            advance(page,500)
            second=page.evaluate('fixture.snapshot()');row['afterRetry']=second
            first_slot=next(slot for slot in first['slots']if slot['id']=='P1');latest_slot=next(slot for slot in second['slots']if slot['id']=='P1')
            check(row,'automatic empty retry reaches native GAM without redefining the Sticky slot',sum('P1'in call['ids']for call in row['gam'])>=2 and first_slot==latest_slot and len([slot for slot in second['defines']if slot['id']=='P1'])==1)
            check(row,'filled retry restores a visible loaded Sticky with one close control',page.evaluate("(()=>{const n=document.getElementById('P1'),s=getComputedStyle(n);return s.position==='fixed'&&s.visibility==='visible'&&n.classList.contains('ad-loaded')&&n.querySelectorAll('#close_sticky_ad').length===1;})()"))
            check(row,'retry never duplicates generated DOM ids',len(second['ids'])==len(set(second['ids'])))
            page.evaluate('fixture.unmount()');advance(page,1000);row['afterCleanup']=page.evaluate('fixture.snapshot()')
            check(row,'retiring the filled retry removes the owned Sticky GPT instance',not any(slot['id']=='P1'for slot in row['afterCleanup']['slots']))
        elif case.startswith('sticky-'):
            check(row,'configured sticky renders a nonempty native creative',any(e['type']=='slotRenderEnded'and e['id']=='P1'and e['empty']is False for e in first['events']))
            row['stickyState']=page.evaluate("({style:getComputedStyle(document.getElementById('P1')).position,parents:document.getElementById('P1').parentElement.outerHTML.slice(0,6000)})")
            check(row,'sticky renders fixed, visible, loaded with one attached close control',page.evaluate("(()=>{const n=document.getElementById('P1'),s=getComputedStyle(n);return s.position==='fixed'&&s.visibility==='visible'&&n.classList.contains('ad-loaded')&&n.querySelectorAll('#close_sticky_ad').length===1;})()"))
            if case=='sticky-after-close':page.evaluate("document.querySelector('#P1 #close_sticky_ad').click()")
            page.evaluate("fixture.unmount();fixture.mount('B')");advance(page,4000);second=page.evaluate('fixture.snapshot()');row['afterRoute']=second
            check(row,'route replacement leaves one current sticky GPT instance',len([s for s in second['slots']if s['id']=='P1'])==1 and next(s['serial']for s in second['slots']if s['id']=='P1')!=next(s['serial']for s in first['slots']if s['id']=='P1'))
            check(row,'route replacement never duplicates generated DOM ids',len(second['ids'])==len(set(second['ids'])))
            check(row,'new route owns a visible sticky presentation and new close control',page.evaluate("(()=>{const n=document.getElementById('P1'),s=getComputedStyle(n);return s.position==='fixed'&&s.visibility==='visible'&&n.classList.contains('ad-loaded')&&n.querySelectorAll('#close_sticky_ad').length===1;})()"))
        elif case.startswith('takeover-')or case=='interstitial-fallback':
            overlay=[s for s in first['slots']if s['path'].endswith('/Overlay')]
            check(row,'document TakeOver is defined exactly once outside page registration',len([s for s in first['defines']if s['path'].endswith('/Overlay')])==1)
            if case.startswith('takeover-pending-'):
                check(row,'business-pending scenario holds an actual document GAM response',len(held_gam)==1)
                page.evaluate("fixture.unmount();window.__page=adRuntime.beginPage({key:'B',keywords:{route_name:'B'},signalsReady:false});window.__leases=[]")
                for r,ids in held_gam:
                    if case.endswith('empty'):r.fulfill(status=204,body='')
                    else:r.fulfill(status=200,content_type='text/plain; charset=utf-8',headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body=creative_response(ids,800,600))
                held_gam.clear();advance(page,4000)
                row['duringBusinessWait']=page.evaluate('fixture.snapshot()');row['duringBusinessWait']['takeoverVisible']=page.evaluate("document.getElementById('adsx-takeover-overlay')?.classList.contains('is-visible')")
                check(row,'unknown current-page business status cannot show a held TakeOver',not page.evaluate("document.getElementById('adsx-takeover-overlay')?.classList.contains('is-visible')"))
                check(row,'unknown current-page business status cannot release Interstitial fallback',not any('Interstitial'in call['ids']for call in row['gam']))
                if case.endswith('empty'):
                    page.evaluate("adRuntime.setSignals(__page,{keywords:{route_name:'B'},signalsReady:true})");advance(page,4000)
                    check(row,'deferred no-fill fallback resumes once business signals become ready',sum('Interstitial'in call['ids']for call in row['gam'])==1)
            else:page.evaluate("fixture.unmount();fixture.mount('B')");advance(page,4000)
            second=page.evaluate('fixture.snapshot()');row['afterRoute']=second
            current_overlay=[s for s in second['slots']if s['path'].endswith('/Overlay')]
            check(row,'document ownership never creates a replacement TakeOver after route retirement',all(s in overlay for s in current_overlay)and len([s for s in second['defines']if s['path'].endswith('/Overlay')])==1)
            check(row,'native document Interstitial guard retains its identity',[s for s in second['slots']if s['path'].endswith('/Interstitial')]==[s for s in first['slots']if s['path'].endswith('/Interstitial')])
            check(row,'virtual navigation never resends document TakeOver',sum('Overlay'in call['ids']for call in row['gam'])==1)
            if case=='interstitial-fallback':check(row,'native Interstitial no-fill fallback reaches GAM once',sum('Interstitial'in call['ids']for call in row['gam'])==1)
            elif not case.startswith('takeover-pending-'):check(row,'document TakeOver receives a nonempty native render',any(e['type']=='slotRenderEnded'and e['path'].endswith('/Overlay')and e['empty']is False for e in first['events']))
        else:
            videos=[imp['video']for call in row['bidders']for imp in call['imp']if'imp' in call and'video'in imp]
            if case=='outstream-disabled':check(row,'disabled size-map breakpoint sends no video auction',not videos)
            else:
                expected=[320,180]if width<768 else[640,360]
                check(row,'native Prebid outstream dimensions match the selected breakpoint',bool(videos)and all([video['w'],video['h']]==expected for video in videos))
                if case=='outstream-delayed-renderer':check(row,'retired-video scenario actually holds a selected native renderer',len(held)==1 and not first['played'])
                else:check(row,'selected native video dispatches to the vendor bootstrap stand-in',bool(first['played'])and first['played'][0]['code']=='P2'and first['played'][0]['hasVast'])
                video_calls=len(videos)
                if case!='outstream-delayed-renderer':
                    advance(page,65000);after=page.evaluate('fixture.snapshot()');row['afterWait']=after
                    check(row,'outstream never auto-refreshes during visible dwell',len([imp['video']for call in row['bidders']for imp in call['imp']if'video'in imp])==video_calls)
                if case=='outstream-delayed-renderer':
                    page.evaluate("fixture.unmount();fixture.mount('B',['Billboard','P1','P2'])");advance(page,4000)
                    for r,script in held:r.fulfill(content_type='application/javascript',body=script)
                    held.clear();advance(page,4000);row['afterLateRenderer']=page.evaluate('fixture.snapshot()')
                    state=row['afterLateRenderer'];latest=next((b for b in reversed(state['bids'])if b['code']=='P2'),{})
                    check(row,'late retired renderer cannot render into replacement slot',len(state['played'])==1 and state['played'][0]['elementConnected']and state['played'][0]['vast']==(latest.get('vastXml')or latest.get('vastUrl')))
        row['state']=page.evaluate('fixture.snapshot()');check(row,'no uncaught browser exceptions',not row['errors']);row['passed']=all(c['passed']for c in row['checks'])
    except Exception as error:
        row['error']=repr(error);row['traceback']=traceback.format_exc()
        try:row['state']=page.evaluate('fixture.snapshot()')
        except Exception:pass
    finally:
        for r,ids in held_gam:
            try:r.fulfill(status=204,body='')
            except Exception:pass
        for r,script in held:
            try:r.fulfill(content_type='application/javascript',body=script)
            except Exception:pass
        context.close()
    return row

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--fixtures',type=Path,required=True);p.add_argument('--out',type=Path,required=True);p.add_argument('--case',action='append');args=p.parse_args();manifest=json.loads((args.fixtures/'manifest.json').read_text())
    for name,digest in manifest['files'].items():
        if name!='manifest.json':assert hashlib.sha256((args.fixtures/name).read_bytes()).hexdigest()==digest,name
    cases=args.case or CASES;assert all(c in CASES for c in cases);report={'source':manifest['source'],'version':manifest.get('version',manifest.get('runtime',{}).get('version')),'prebidBuild':manifest.get('prebidBuild'),'qualification':manifest.get('qualification','unregistered-development-candidate'),'registered':manifest.get('registered',False),'registeredSourceCommit':manifest.get('registeredSourceCommit'),'registeredSourceSha256':manifest.get('registeredSourceSha256'),'sourceCommit':manifest.get('sourceCommit'),'distinctScenarios':len(cases),'builds':2,'cases':[],'productionReady':False,'networkPassThrough':0,'vendorPlayerQualified':False}
    with sync_playwright()as p:
        b=p.chromium.launch(headless=True);report['browser']=b.version
        for program in ['ads.js','ads.min.js']:
            for case in cases:
                row=run(b,case,program,args.fixtures,manifest);report['cases'].append(row);print(json.dumps({'case':case,'program':program,'passed':row['passed'],'failures':[c['label']for c in row['checks']if not c['passed']],'error':row.get('error')}),flush=True)
        b.close()
    report['passed']=all(row['passed']for row in report['cases']);args.out.parent.mkdir(parents=True,exist_ok=True);assert not args.out.exists();args.out.write_text(json.dumps(report,indent=2)+'\n');return 0 if report['passed']else 1
if __name__=='__main__':raise SystemExit(main())
