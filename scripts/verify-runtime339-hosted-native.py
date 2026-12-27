"""Native GPT proof over unchanged JavaScript/config/manifest from an extracted package.

No generation or post-processing occurs. One saved binding is present per page;
every HTTP request is fulfilled locally or aborted. Creative dimensions are chosen
only from the actual native GAM request and checked against the saved active map.
This geometry fixture is not a publisher-layout, campaign or CSP qualification.
"""
from __future__ import annotations
import argparse, hashlib, importlib.util, json, os, re, traceback
from html import escape
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
ORIGIN='https://hosted-package-native.fixture.invalid'
NONCE='offline-hosted-native339'
PROPERTIES=('display','position','marginTop','marginRight','marginBottom','marginLeft','transform','minHeight')
CASES=[('left-geometry','left','geometry'),('right-geometry','right','geometry'),('center-geometry','center','geometry'),
       ('left-auto-fixed','left','auto'),('right-auto-fixed','right','auto'),('explicit-zero','left','zero'),
       ('hidden-reveal','left','hidden'),('repeated-init','center','repeat'),('no-fill','left','empty')]
sha=lambda data:hashlib.sha256(data).hexdigest()
def require(value,message):
    if not value:raise AssertionError(message)

def sdk():
    helper=ROOT/'scripts/verify-runtime339-generic.py';spec=importlib.util.spec_from_file_location('hosted339_pinned_sdk',helper)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    gpt,response,record=module.load_sdk();record['loaderHelperSha256']=sha(helper.read_bytes());return gpt,response,record

def binding(config,code,role):
    values=[dict(value) for value in config['publisherBindings'].values() if value['code']==code]
    require(len(values)==1,'Expected one saved publisher binding for logical unit '+code)
    result=values[0];result.update(logicalCode=code,role=role,alignment={'left':'right','right':'left','center':'center'}[role])
    units=[unit for unit in config['core']['explicitUnits'] if unit['id']==result['domId']]
    require(len(units)==1,'Saved physical unit definition is missing for '+result['domId'])
    result['unit']=units[0];return result

def allowed_sizes(config,target,width,height):
    unit=target['unit'];name=unit.get('sizeMapName')
    if not name:return unit.get('sizes',[])
    rows=config['core']['sizeMapsRaw'][name]
    active=[row for row in rows if row['viewport'][0]<=width and row['viewport'][1]<=height]
    return max(active,key=lambda row:(row['viewport'][0],row['viewport'][1]))['sizes'] if active else []

def decode(request):
    query=parse_qs(urlsplit(request.url).query,keep_blank_values=True)
    if request.method=='POST' and request.post_data:query.update(parse_qs(request.post_data,keep_blank_values=True))
    if 'enc_prev_ius' in query:
        parts=query['iu_parts'][0].split(',')
        paths=['/'+'/'.join(parts[int(index)] for index in item.split('/') if index)for item in query['enc_prev_ius'][0].split(',')]
        ids=query.get('dids',[''])[0].split('~');sizes=query.get('prev_iu_szs',[''])[0].split(',')
    else:
        paths=query.get('iu',[]);ids=query.get('dids',query.get('div_id',['']));sizes=query.get('sz',query.get('iu_szs',['']))
    require(len(paths)==len(ids)==len(sizes)==1,'Fixture expected exactly one native GAM slot per request')
    tokens=sizes[0].split('|');formats=[]
    for token in tokens:
        match=re.fullmatch(r'(\d+)x(\d+)',token)
        if match:formats.append([int(match[1]),int(match[2])])
        else:require(token=='fluid','Unrecognized native advertised size token: '+token)
    return dict(method=request.method,path=paths[0],div=ids[0],advertisedRaw=sizes[0],advertisedFormats=formats,
                advertisedTokens=tokens,query=query,requestIdentifiers={key:values for key,values in query.items()if key in ('correlator','pvsid','ifi','ucis','adks','adfs')or re.search('nonce|token',key,re.I)})

SETUP=r"""
window.__events=[];window.__errors=[];window.__forbidden=[];window.__cmpReady=READY;window.__cmpListeners=[];
window.addEventListener('error',e=>__errors.push(String(e.error||e.message)));window.addEventListener('unhandledrejection',e=>__errors.push(String(e.reason)));
window.__tcfapi=(command,version,callback)=>{if(command==='ping')callback({cmpLoaded:__cmpReady,gdprApplies:__cmpReady?false:true,cmpStatus:__cmpReady?'loaded':'loading'},true);else if(command==='addEventListener'||command==='getTCData'){__cmpListeners.push(callback);callback(__cmpReady?{gdprApplies:false,cmpStatus:'loaded',eventStatus:'tcloaded',listenerId:__cmpListeners.length}:{gdprApplies:true,cmpStatus:'loading',eventStatus:'cmpuishown',listenerId:__cmpListeners.length},true)}else callback(true)};
window.__decide=()=>{__cmpReady=true;for(const callback of __cmpListeners)callback({gdprApplies:false,cmpStatus:'loaded',eventStatus:'tcloaded',listenerId:1},true)};
window.pbjs={que:{push(){__forbidden.push('Prebid queue')}},requestBids(){__forbidden.push('Prebid auction')}};
let adsKeywords={category:'package-native-proof',pageType:'article',articleId:339,articleTags:['Local','Native']};
window.googletag={cmd:[()=>{const service=googletag.pubads();for(const type of ['slotRequested','slotRenderEnded'])service.addEventListener(type,event=>{const slot=event.slot,host=document.getElementById(slot.getSlotElementId());__events.push({type,path:slot.getAdUnitPath(),div:slot.getSlotElementId(),size:event.size??null,isEmpty:event.isEmpty??null,widthAtEvent:host?.getBoundingClientRect().width??null,targeting:Object.fromEntries(slot.getTargetingKeys().map(key=>[key,slot.getTargeting(key)])),pageTargeting:Object.fromEntries(service.getTargetingKeys().map(key=>[key,service.getTargeting(key)]))})})}]};
"""
MEASURE=r"""()=>{const host=document.querySelector('[data-qa-host]'),carrier=host.parentElement,frame=host.querySelector('iframe[id^="google_ads_iframe_"]');const rect=node=>{const r=node.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};const style=getComputedStyle(host);return{viewport:{width:innerWidth,height:innerHeight,clientWidth:document.documentElement.clientWidth},host:{id:host.id,rect:rect(host),styles:Object.fromEntries(['display','position','marginTop','marginRight','marginBottom','marginLeft','transform','minHeight','textAlign','width'].map(key=>[key,style[key]]))},carrier:rect(carrier),frame:frame?{id:frame.id,rect:rect(frame)}:null,frameCount:host.querySelectorAll('iframe[id^="google_ads_iframe_"]').length}}"""

def html(target,selector,mode):
    require(re.fullmatch(r'\.[-_A-Za-z][-_A-Za-z0-9]*',selector),'Native fixture currently supports one saved class selector: '+selector)
    center=target['role']=='center';empty=mode in ('auto','zero')
    position='width:900px;margin:40px auto;' if center else 'position:fixed;top:28px;overflow:hidden;'+('right:24px;'if target['role']=='right'else'left:24px;')+('width:0;'if mode=='zero'else'width:auto;'if empty else'width:400px;')
    host_css=('display:block;position:relative;width:auto;margin:0;transform:none;'if empty else'display:block;position:relative;width:'+('600'if center else'360')+'px;min-height:620px;margin:3px 13px 5px 11px;transform:translateX(7px);')+'text-align:'+('left'if center else target['alignment'])+';'
    css='html{overflow-y:scroll;scrollbar-gutter:stable}body{margin:0;min-height:1600px}.qa-carrier{'+position+'}.qa-host{'+host_css+'}iframe{border:0}'
    if center:css+='.qa-host>div[id$="__container__"]{width:400px}'
    hidden=' style="display:none"'if mode=='hidden'else''
    markup='<section class="qa-carrier"'+hidden+'><div data-qa-host class="qa-host '+escape(selector[1:],quote=True)+'" id="'+escape(target['domId'],quote=True)+'"></div></section>'
    setup=SETUP.replace('READY','false'if center else'true')
    baseline='window.__initialMeasurement=('+MEASURE+')();window.__baseline=__initialMeasurement;window.__selectorMatches=document.querySelector("[data-qa-host]").matches('+json.dumps(selector)+');'
    if mode=='hidden':baseline+='(()=>{const carrier=document.querySelector(".qa-carrier");carrier.style.display="block";window.__baseline=('+MEASURE+')();carrier.style.display="none"})();'
    nonce=escape(NONCE,quote=True)
    return '<!doctype html><link rel="icon"href="data:,"><style>'+css+'</style>'+markup+'<script nonce="'+nonce+'">'+setup+baseline+'</script><script data-tested-program nonce="'+nonce+'"src="/ads.js"></script><script nonce="'+nonce+'"src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'

def event_rows(page,kind):return [event for event in page.evaluate('__events')if event['type']==kind]
def wait_render(page,count,empty=False):
    page.wait_for_function('(n)=>__events.filter(event=>event.type==="slotRenderEnded").length>=n',arg=count,timeout=20000)
    if not empty:page.wait_for_selector('[data-qa-host] iframe[id^="google_ads_iframe_"]',state='attached',timeout=15000)
    page.wait_for_timeout(200)

def geometry(measure,target,selected):
    require(measure['frameCount']==1 and measure['frame']is not None,'Expected one actual native creative iframe')
    host=measure['host']['rect'];frame=measure['frame']['rect'];carrier=measure['carrier'];w,h=selected
    require(abs(frame['width']-w)<=1.25 and abs(frame['height']-h)<=1.25,'Native frame dimensions differ from the locally returned advertised format')
    delta=(frame['x']+frame['width']/2)-(host['x']+host['width']/2)if target['alignment']=='center'else frame['right']-host['right']if target['alignment']=='right'else frame['x']-host['x']
    require(abs(delta)<=1.25,'Actual creative alignment error: '+str(delta)+'px')
    require(frame['x']>=host['x']-1.25 and frame['right']<=host['right']+1.25,'Creative extends horizontally outside its physical host')
    require(frame['x']>=carrier['x']-1.25 and frame['right']<=carrier['right']+1.25,'Creative is clipped horizontally by its fixture carrier')
    require(frame['y']>=carrier['y']-1.25 and frame['bottom']<=carrier['bottom']+1.25,'Creative is clipped vertically by its fixture carrier')
    require(frame['x']>=-1.25 and frame['right']<=measure['viewport']['width']+1.25,'Creative extends outside viewport')
    return dict(alignment=target['alignment'],alignmentErrorPx=delta,returnedAdvertisedFormat=selected,frame=frame,host=host)

def preserve(baseline,current,mode):
    for key in PROPERTIES:
        if key=='minHeight'and mode in ('auto','zero'):continue
        require(current['host']['styles'][key]==baseline['host']['styles'][key],'Publisher physical-host style changed: '+key)

def run(browser,source,program,case,target,mode,selector,config,gpt,response):
    row=dict(program=program,case=case,binding=target,scriptSha256=sha(source),wire=[],aborted=[],errors=[],routingErrors=[],phases={},passed=False,currentViewport=[1920,950])
    context=browser.new_context(offline=False,service_workers='block',viewport=dict(width=1920,height=950));page=context.new_page();page.on('pageerror',lambda error:row['errors'].append(str(error)))
    markup=html(target,selector,mode)
    def route(route):
        request=route.request;url=request.url
        if url==ORIGIN+'/':route.fulfill(content_type='text/html',body=markup)
        elif url==ORIGIN+'/ads.js':route.fulfill(content_type='application/javascript',body=source)
        elif url in gpt:route.fulfill(content_type='application/javascript',body=gpt[url])
        elif '/gampad/ads'in urlsplit(url).path:
            try:
                record=decode(request);record['url']=url;record['viewport']=list(row['currentViewport']);record['configuredActiveFormats']=allowed_sizes(config,target,*row['currentViewport'])
                row['wire'].append(record)
                require(record['path']==target['gamPath']and record['div']==target['domId'],'Native advertised path/div differs from saved binding')
                allowed=[size for size in record['configuredActiveFormats']if isinstance(size,list)and len(size)>=2 and all(isinstance(n,(int,float))for n in size[:2])]
                require(record['advertisedFormats']and all(size in allowed for size in record['advertisedFormats']),'Native request advertises a format outside the actual saved active map')
                fixed=record['advertisedFormats'];chosen=max(fixed,key=lambda size:(size[1]>=500,size[0]*size[1],size[0]))
                record['selectedResponseFormat']=chosen;record['response']='local204'if mode=='empty'else'local synthetic creative'
                if mode=='empty':route.fulfill(status=204,body='')
                else:route.fulfill(content_type='text/plain; charset=utf-8',headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true'},body=response(target['gamPath'],*chosen))
            except Exception as error:row['routingErrors'].append(str(error));route.abort()
        else:row['aborted'].append(url);route.abort()
    context.route('**/*',route)
    if hasattr(context,'route_web_socket'):context.route_web_socket('**/*',lambda socket:socket.close())
    try:
        page.goto(ORIGIN+'/',wait_until='domcontentloaded');baseline=page.evaluate('__baseline');row['baseline']=baseline;row['initialMeasurement']=page.evaluate('__initialMeasurement')
        require(page.evaluate('__selectorMatches'),'Fixture host does not match saved adContainerSelector')
        if mode in ('auto','zero'):
            require(row['initialMeasurement']['carrier']['width']==0,'Fixed parent did not start with zero width')
            if mode=='auto':require(row['initialMeasurement']['carrier']['height']==0,'Empty fixed parent did not start at 0x0')
        if target['role']=='center':
            page.wait_for_function('googletag.apiReady===true&&googletag.pubadsReady===true&&window.__ADS_GPT_SERVICES_ENABLED===true',timeout=15000)
            require(not row['wire']and not event_rows(page,'slotRequested'),'Centering challenge requested before a settled decision')
            row['centerControl']=page.evaluate('()=>{googletag.pubads().setCentering(false);return{apiReady:googletag.apiReady,pubadsReady:googletag.pubadsReady,sourceServicesEnabled:__ADS_GPT_SERVICES_ENABLED,externalGlobalCentering:false}}');page.evaluate('__decide()')
        if mode=='zero':
            page.wait_for_timeout(1800);require(not row['wire']and not event_rows(page,'slotRequested'),'Explicit-zero fixed parent requested an ad');row['phases']['blocked']=page.evaluate(MEASURE)
        else:
            if mode=='hidden':
                page.wait_for_timeout(1200);require(not row['wire']and not event_rows(page,'slotRequested'),'Hidden fixed parent requested an ad');page.evaluate('document.querySelector(".qa-carrier").style.display="block";dispatchEvent(new Event("resize"))')
            wait_render(page,1,mode=='empty');row['phases']['render']=page.evaluate(MEASURE);preserve(baseline,row['phases']['render'],mode)
            require(len(row['wire'])==len(event_rows(page,'slotRequested'))==1,'Initial request was missing or duplicated')
            require(event_rows(page,'slotRequested')[0]['targeting'].get('refresh_count')==['0'],'First native request did not retain initial refresh_count 0')
            if mode=='empty':require(event_rows(page,'slotRenderEnded')[-1]['isEmpty']is True,'Native synthetic no-fill did not complete')
            else:row['geometry']={'render':geometry(row['phases']['render'],target,row['wire'][-1]['selectedResponseFormat'])}
            if mode=='repeat':
                page.add_script_tag(content=source.decode());page.wait_for_timeout(1300);require(len(row['wire'])==len(event_rows(page,'slotRequested'))==1,'Repeated initialization duplicated the first native request')
            if mode=='geometry':
                row['currentViewport']=[1760,950];page.set_viewport_size(dict(width=1760,height=950));page.wait_for_timeout(450);row['phases']['resize']=page.evaluate(MEASURE);preserve(baseline,row['phases']['resize'],mode);row['geometry']['resize']=geometry(row['phases']['resize'],target,row['wire'][-1]['selectedResponseFormat']);require(len(row['wire'])==1,'Resize duplicated the initial request')
                page.evaluate('(path)=>{const slots=googletag.pubads().getSlots().filter(slot=>slot.getAdUnitPath()===path);if(slots.length!==1)throw Error("Expected one native slot");googletag.pubads().refresh(slots)}',target['gamPath']);wait_render(page,2);row['phases']['manualNativeRefresh']=page.evaluate(MEASURE);preserve(baseline,row['phases']['manualNativeRefresh'],mode);row['geometry']['manualNativeRefresh']=geometry(row['phases']['manualNativeRefresh'],target,row['wire'][-1]['selectedResponseFormat']);require(len(row['wire'])==len(event_rows(page,'slotRequested'))==2,'Manual native refresh did not add exactly one request');row['refreshKind']='Explicit native GPT refresh; does not claim scheduled-refresh behavior'
        row['events']=page.evaluate('__events')
        for event in event_rows(page,'slotRequested'):
            require(event['path']==target['gamPath']and event['div']==target['domId'],'Native getter binding differs')
            expected=[]if target.get('position')is None else[str(target['position'])];require(event['targeting'].get('position',[])==expected,'Native position differs from saved publisher binding');require(event['widthAtEvent']>0,'Native SDK requested a zero-width host')
        row['nonceObservation']=page.evaluate('()=>({fixtureProgramNonce:document.querySelector("[data-tested-program]").nonce,scripts:[...document.scripts].map(node=>({src:node.src,nonce:node.nonce})),styles:[...document.querySelectorAll("style")].map(node=>({id:node.id,nonce:node.nonce}))})')
        require(row['nonceObservation']['fixtureProgramNonce']==NONCE,'Fixture program nonce changed')
        row['readiness']=page.evaluate('window.__AD_CONTAINER_READINESS?.inspect?.()||null');row['browserErrors']=page.evaluate('__errors');row['forbidden']=page.evaluate('__forbidden')
        require(not row['routingErrors'],'Native request/response validation failed: '+str(row['routingErrors']));require(not row['errors']and not row['browserErrors']and not row['forbidden'],'Browser error or forbidden Prebid activity');row['passed']=True
    except Exception as error:
        row.update(error=str(error),traceback=traceback.format_exc())
        try:row['events']=page.evaluate('__events');row['failureMeasurement']=page.evaluate(MEASURE);row['readiness']=page.evaluate('window.__AD_CONTAINER_READINESS?.inspect?.()||null')
        except Exception:pass
    finally:context.close()
    print(program,case,'PASS'if row['passed']else'FAIL '+row.get('error',''),flush=True);return row

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('package',type=Path);parser.add_argument('--browser',choices=['chromium','firefox','webkit'],default='chromium');parser.add_argument('--json',type=Path,required=True);parser.add_argument('--left',default='Branding_Left');parser.add_argument('--right',default='Branding_Right');parser.add_argument('--center',default='P1');parser.add_argument('--case',choices=[case[0]for case in CASES]);parser.add_argument('--file',choices=['ads.js','ads.min.js']);parser.add_argument('--evidence-label',default='Extracted package bytes; origin/hosted-download provenance must be supplied by the owning ZIP receipt');args=parser.parse_args()
    folder=args.package.resolve();manifest_bytes=(folder/'manifest.json').read_bytes();config_bytes=(folder/'config.json').read_bytes();manifest=json.loads(manifest_bytes);config=json.loads(config_bytes)
    require(manifest['runtime']==config['runtime'],'Manifest and public config runtime pins differ');require(config['options']['enablePrebid']is False,'Expected GAM/AdX-only package')
    before={'manifest.json':sha(manifest_bytes)}
    for name,details in manifest['files'].items():
        path=(folder/name).resolve();require(path.is_relative_to(folder),'Manifest file escapes package directory');raw=path.read_bytes();require(sha(raw)==details['sha256'],'Manifest SHA differs: '+name);require(len(raw)==details.get('byteSize',details.get('size',len(raw))),'Manifest byte size differs: '+name);before[name]=sha(raw)
    targets={role:binding(config,getattr(args,role),role)for role in ['left','right','center']};selector=config.get('options',{}).get('adContainerSelector')or'.wrapperAd'
    for role,target in targets.items():
        policy=config.get('layoutPolicies',{}).get(target['logicalCode'],{});expected='center'if role=='center'else'publisher-css';require(policy.get('centering','inherit')==expected,'Saved centering selection differs for '+target['logicalCode'])
        if role!='center':require(policy.get('recoverEmptyFixedParent')is True,'Saved fixed-parent recovery is not enabled for '+target['logicalCode'])
    gpt,response,pin=sdk();cases=[case for case in CASES if not args.case or case[0]==args.case]
    report=dict(scope=__doc__,evidenceLabel=args.evidence_label,package=str(folder),browser=args.browser,runnerSha256=sha(Path(__file__).read_bytes()),runtime=manifest['runtime'],manifestSha256=sha(manifest_bytes),configSha256=sha(config_bytes),siteId=config['siteId'],logicalUnitCount=len(config['core']['explicitUnits']),mapCount=len(config['core']['sizeMapsRaw']),savedSelector=selector,bindings=targets,sdk=pin,hashesBefore=before,cases=[],networkPolicy='All HTTP locally fulfilled or aborted before navigation; WebSockets closed; no route.continue.',limits=['Simplified fixture CSS only; publisher-layout risk is checked by the independent original-model suite.','Script nonce and native request identifiers are recorded; this is not CSP enforcement qualification.','The loaded program/config/manifest bytes are never regenerated or edited.'])
    try:
        with sync_playwright()as pw:
            launch=dict(headless=True)
            if args.browser=='chromium':launch.update(executable_path=os.getenv('CHROMIUM_PATH')or('/tmp/chromium'if Path('/tmp/chromium').exists()else None),args=['--disable-dev-shm-usage','--disable-gpu'])
            browser=getattr(pw,args.browser).launch(**launch);report['browserVersion']=browser.version
            for name in ['ads.js','ads.min.js']:
                if args.file and args.file!=name:continue
                source=(folder/name).read_bytes()
                for case,role,mode in cases:report['cases'].append(run(browser,source,name,case,targets[role],mode,selector,config,gpt,response))
            browser.close()
    except Exception as error:report.update(startupError=str(error),traceback=traceback.format_exc())
    report['hashesAfter']={name:sha((folder/name).read_bytes())for name in before};report['packageBytesUnchanged']=report['hashesAfter']==before;report['expectedCases']=len(cases)*(1 if args.file else 2);report['total']=len(report['cases']);report['passed']=sum(case['passed']for case in report['cases']);report['complete']=report['total']==report['expectedCases']and report['passed']==report['total']and report['packageBytesUnchanged']and'startupError'not in report
    args.json.parent.mkdir(parents=True,exist_ok=True);args.json.write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n');print(json.dumps({key:report[key]for key in ['passed','total','expectedCases','packageBytesUnchanged','complete']}));return int(not report['complete'])
if __name__=='__main__':raise SystemExit(main())
