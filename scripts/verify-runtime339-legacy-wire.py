"""Unchanged 339 package bytes with the pinned actual GPT SDK, fully intercepted.

Reuses the preceding wire-size/lifecycle checks unchanged. A test-only diagnostic
getter bridges its old inspector name to the new generic API; neither generated
program nor SDK behavior is replaced. Special publisher paths are decoded from
real serialized gampad requests in four additional mobile/desktop cases.
"""
import argparse,hashlib,importlib.util,json,os,sys,traceback
from pathlib import Path
from urllib.parse import parse_qs,urlsplit
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('wire3373',ROOT/'scripts/verify-runtime3373-gpt-wire.py')
previous=importlib.util.module_from_spec(spec);spec.loader.exec_module(previous)
BRIDGE=r'''(()=>{let old;Object.defineProperty(window,'__AD_NOVOSTI_READINESS',{
 configurable:true,get:()=>window.__AD_LAYOUT_READINESS||old,set:value=>{old=value;}
});})();'''
previous.SETUP+='\n'+BRIDGE
EXPECTED={'Adhesion':'/34670701/novosti.rs/Sticky','Citulje_P1':'/34670701/citulje.novosti.rs/P1'}
sha=lambda data:hashlib.sha256(data).hexdigest()

def decode(request):
    query=parse_qs(urlsplit(request.url).query,keep_blank_values=True)
    if request.method=='POST'and request.post_data:query.update(parse_qs(request.post_data,keep_blank_values=True))
    if 'enc_prev_ius'in query:
        parts=query['iu_parts'][0].split(',')
        paths=['/'+'/'.join(parts[int(index)]for index in value.split('/')if index)for value in query['enc_prev_ius'][0].split(',')]
        ids,sizes=query['dids'][0].split('~'),query['prev_iu_szs'][0].split(',')
    else:paths,ids,sizes=query.get('iu',[]),query.get('dids',query.get('div_id',[''])),query.get('sz',[''])
    assert len(paths)==len(ids)==len(sizes)
    return {'method':request.method,'query':query,'slots':[{'id':id,'path':path,'sizes':size}for id,path,size in zip(ids,paths,sizes)]}

def paths_case(browser,source,program,width,gpt,css):
    origin='https://publisher-special-paths.fixture.invalid'
    row={'program':program,'case':'saved-special-paths','viewport':width,'scriptSha256':sha(source),'wire':[],'blocked':[],'http':[],'errors':[],'checks':[],'passed':False}
    context=browser.new_context(viewport={'width':width,'height':950},service_workers='block',timezone_id='UTC')
    page=context.new_page();page.on('pageerror',lambda error:row['errors'].append(str(error)))
    html='<!doctype html><meta name="viewport"content="width=device-width,initial-scale=1"><link rel="icon"href="data:,"><style>body{margin:0}.obituary-slider{display:flex;justify-content:center}.obituary-item.banner .banner-wrapper{width:300px}'+css+'</style><script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script><script defer src="/ads.js"></script><div class="obituary-slider"><div class="obituary-item banner"><div class="banner-wrapper"><div id="Citulje_P1"class="wrapperAd lazyAd"></div></div></div></div><div id="Adhesion"class="wrapperAd"></div>'
    def route(request_route):
        url=request_route.request.url;row['http'].append(url)
        if url==origin+'/':request_route.fulfill(content_type='text/html',body=html)
        elif url==origin+'/ads.js':request_route.fulfill(content_type='application/javascript',body=source)
        elif url in gpt:request_route.fulfill(content_type='application/javascript',body=gpt[url])
        elif '/gampad/ads'in url:row['wire'].append(decode(request_route.request));request_route.fulfill(status=204,body='')
        else:row['blocked'].append(url);request_route.abort()
    def check(ok,label):row['checks'].append({'passed':bool(ok),'label':label});assert ok,label
    context.route('**/*',route);page.add_init_script(previous.SETUP)
    page.clock.install(time=previous.NOW-previous.timedelta(days=1));page.clock.pause_at(previous.NOW)
    try:
        page.goto(origin+'/',wait_until='domcontentloaded')
        previous.pump(page,lambda:page.evaluate("!!window.__AD_LAYOUT_READINESS&&typeof window.__AD_LAYOUT_READINESS.inspect==='function'"),'New target generic readiness inspector missing')
        previous.pump(page,lambda:set(EXPECTED)<={slot['id']for request in row['wire']for slot in request['slots']},'Native special-path requests missing')
        previous.advance(page,1200)
        slots=[slot for request in row['wire']for slot in request['slots']]
        check(len(slots)==2,'Exactly one initial serialized request per original physical div')
        check({slot['id']:slot['path']for slot in slots}==EXPECTED,'Real GPT serialized paths preserve both full saved bindings')
        row['nativeSlots']=page.evaluate('googletag.pubads().getSlots().map(s=>({id:s.getSlotElementId(),path:s.getAdUnitPath(),position:s.getTargeting("position")}))')
        check({slot['id']:slot['path']for slot in row['nativeSlots']}==EXPECTED,'Native GPT slot getters agree with actual wire paths')
        check({slot['id']:slot['position']for slot in row['nativeSlots']}=={'Adhesion':['Adhesion'],'Citulje_P1':['citulje']},'Original position targeting remains present')
        row['events']=page.evaluate('__wireFixture.events')
        check({event['id']for event in row['events']if event['type']=='slotRequested'}==set(EXPECTED),'Actual SDK slotRequested events cover both physical divs')
        check(not row['errors'],'No uncaught browser error')
        check(page.evaluate('__wireFixture.forbidden.length')==0,'No Prebid auction/queue call')
        check(not any('currency'in url.lower()for url in row['http']),'No currency conversion HTTP attempt')
        row['passed']=True
    except Exception as error:row.update(error=str(error),traceback=traceback.format_exc())
    finally:context.close()
    print(json.dumps({key:row.get(key)for key in ['program','case','viewport','passed','error']}),flush=True)
    return row

def no_fill_refit_case(browser,source,program,gpt):
    origin='https://empty-native-slot.fixture.invalid'
    row={'program':program,'case':'native-no-fill-space-shrink-and-refit','scriptSha256':sha(source),'wire':[],'blocked':[],'errors':[],'checks':[],'passed':False}
    context=browser.new_context(viewport={'width':390,'height':950},service_workers='block',timezone_id='UTC')
    page=context.new_page();page.on('pageerror',lambda error:row['errors'].append(str(error)))
    html='<!doctype html><meta name="viewport"content="width=device-width,initial-scale=1"><link rel="icon"href="data:,"><style>body{margin:0}.fit-box{width:340px;margin:auto;overflow:hidden}.bnr{display:flex;justify-content:center}</style><script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script><script defer src="/ads.js"></script><div class="fit-box"><div class="bnr"><div><div id="Billboard"class="wrapperAd"></div></div></div></div>'
    def route(request_route):
        url=request_route.request.url
        if url==origin+'/':request_route.fulfill(content_type='text/html',body=html)
        elif url==origin+'/ads.js':request_route.fulfill(content_type='application/javascript',body=source)
        elif url in gpt:request_route.fulfill(content_type='application/javascript',body=gpt[url])
        elif '/gampad/ads'in url:row['wire'].append(decode(request_route.request));request_route.fulfill(status=204,body='')
        else:row['blocked'].append(url);request_route.abort()
    def check(ok,label):row['checks'].append({'passed':bool(ok),'label':label});assert ok,label
    context.route('**/*',route);page.add_init_script(previous.SETUP)
    page.clock.install(time=previous.NOW-previous.timedelta(days=1));page.clock.pause_at(previous.NOW)
    try:
        page.goto(origin+'/',wait_until='domcontentloaded')
        previous.pump(page,lambda:page.evaluate("__wireFixture.events.some(e=>e.type==='slotRenderEnded'&&e.empty===true)"),'Native SDK synthetic no-fill did not complete')
        check(len(row['wire'])==1,'No-fill produced more than one initial native request')
        page.evaluate('window.__firstNativeSlot=googletag.pubads().getSlots()[0]')
        row['emptyDom']=page.evaluate("()=>{const e=document.getElementById('Billboard');return {html:e.innerHTML,childIds:[...e.children].map(n=>n.id),width:e.getBoundingClientRect().width};}")
        page.evaluate("document.querySelector('.fit-box').style.width='250px'");previous.advance(page,1200)
        row['shrunk']=page.evaluate("__AD_LAYOUT_READINESS.inspect('Billboard')")
        check(not row['shrunk']['admitted'],'Narrow no-fill carrier did not hold fixed-size admission')
        page.evaluate("document.querySelector('.fit-box').style.width='0px'");previous.advance(page,1200)
        row['zeroSpace']=page.evaluate("__AD_LAYOUT_READINESS.inspect('Billboard')")
        check(not row['zeroSpace']['admitted'],'Zero-width parent did not hold fixed-size admission')
        page.evaluate("document.querySelector('.fit-box').style.width='340px'")
        previous.pump(page,lambda:page.evaluate("__AD_LAYOUT_READINESS.inspect('Billboard').admitted.length>0"),'No-fill slot did not recover fitting admission')
        previous.advance(page,1000)
        check(len(row['wire'])==1,'Space refit retried an already requested no-fill slot')
        check(page.evaluate('googletag.pubads().getSlots().length===1&&googletag.pubads().getSlots()[0]===__firstNativeSlot'),'Temporary no-fit replaced the existing native no-fill slot')
        row['restored']=page.evaluate("__AD_LAYOUT_READINESS.inspect('Billboard')")
        check(not row['errors'],'No uncaught browser error')
        check(page.evaluate('__wireFixture.forbidden.length')==0,'No Prebid call')
        row['passed']=True
    except Exception as error:row.update(error=str(error),traceback=traceback.format_exc())
    finally:context.close()
    print(json.dumps({key:row.get(key)for key in ['program','case','passed','error']}),flush=True)
    return row

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('package',type=Path);parser.add_argument('--inputs',type=Path);parser.add_argument('--json',type=Path,required=True)
    parser.add_argument('--include-no-fill-refit',action='store_true');parser.add_argument('--browser',choices=['chromium','firefox','webkit'],default='chromium');args=parser.parse_args()
    manifest=json.loads((args.package/'manifest.json').read_text());assert manifest['runtime']['runtimeId']=='ad-runtime-3.39.0'and manifest['runtime']['runtimeVersion']=='3.39.0'
    if args.inputs:assert json.loads(args.inputs.read_text())['runtime']['runtimeSha256']==manifest['runtime']['runtimeSha256']
    names=['manifest.json',*manifest['files']];before={name:sha((args.package/name).read_bytes())for name in names}
    for name,entry in manifest['files'].items():assert before[name]==entry['sha256']and(args.package/name).stat().st_size==entry['byteSize']
    config=json.loads((args.package/'config.json').read_text())
    for id,path in EXPECTED.items():assert config['publisherBindings'][id]['gamPath']==path
    pin_root=ROOT/'vendor/gpt/m202611120201';pin=json.loads((pin_root/'manifest.json').read_text());gpt={}
    for entry in pin['files']:
        data=(pin_root/entry['file']).read_bytes();assert sha(data)==entry['sha256']and len(data)==entry['bytes'];gpt[entry['url']]=data
    css=(args.package/'min-height.css').read_text()+'\n'+(args.package/'sticky.css').read_text()
    report={'scope':__doc__,'network':'Every HTTP request is locally fulfilled or aborted; no live or paid GAM delivery.','runtime':manifest['runtime'],'sdk':pin,'files':before,'cases':[],'passed':False}
    try:
        with sync_playwright()as playwright:
            launch={'headless':True}
            if args.browser=='chromium':launch.update(executable_path=os.getenv('CHROMIUM_PATH')or('/tmp/chromium'if Path('/tmp/chromium').exists()else None),args=['--no-sandbox','--disable-dev-shm-usage'])
            browser=getattr(playwright,args.browser).launch(**launch);report['browser']=args.browser;report['browserVersion']=browser.version
            for program in ['ads.js','ads.min.js']:
                source=(args.package/program).read_bytes()
                for case in ['resize-before-standard-refresh','held-no-fit-to-fit']:report['cases'].append(previous.run(browser,source,program,case,gpt))
                for width in [390,1440]:report['cases'].append(paths_case(browser,source,program,width,gpt,css))
                if args.include_no_fill_refit:report['cases'].append(no_fill_refit_case(browser,source,program,gpt))
            browser.close()
        report['passed']=len(report['cases'])==(10 if args.include_no_fill_refit else 8)and all(case['passed']for case in report['cases'])
    finally:
        report['packageBytesUnchanged']=before=={name:sha((args.package/name).read_bytes())for name in names}
        report['passed']=report['passed']and report['packageBytesUnchanged'];args.json.parent.mkdir(parents=True,exist_ok=True);args.json.write_text(json.dumps(report,indent=2)+'\n')
    return 0 if report['passed']else 1

if __name__=='__main__':raise SystemExit(main())
