"""Independent real-GPT/actual-React audit. Every HTTP request is intercepted.

Baseline mode records defects and never reports production acceptance. Fixed
mode requires every assertion. Filled native creative/physical BFCache are not
claimed by the 204 transport; those need separate explicit qualification.
"""
import argparse
import hashlib
import json
import os
import re
from datetime import datetime,timezone
from pathlib import Path
from urllib.parse import parse_qs,urlsplit
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
ORIGIN='https://managed-adversarial.example.invalid'
NOW=datetime(2026,12,11,12,tzinfo=timezone.utc)
CASES=['html-early-signals','html-partial-inventory','hidden-tab-dwell','react-activity',
 'react-ssr-hydration','react-transition','native-late-response','initial-sra',
 'gpt-auto-refresh-owner','eu-tcf','missing-cmp','business-pending-observable','lazy-fetch-margin']
CASES+=['sra-31-boundary','page-correlator','cmp-timeout-resume','promo-refresh-pause','foreign-enabled',
 'native-filled-viewability','native-filled-late-response','react-activity-filled']
HIGH=['html-early-signals','html-partial-inventory','hidden-tab-dwell','react-activity']

SETUP=r'''(()=>{
 window.__requests=[];window.__configCalls=[];window.__enableCalls=[];window.__events=[];window.__early=null;window.__slots=new Map();let serial=0;
 const identities=new WeakMap();let visibility=false;
 Object.defineProperty(document,'hidden',{configurable:true,get:()=>visibility});
 Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>visibility?'hidden':'visible'});
 window.__visibility=value=>{visibility=value;document.dispatchEvent(new Event('visibilitychange'));};
 const purpose=Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,true]));
 const vendors=Object.fromEntries(Array.from({length:1000},(_,i)=>[i+1,true]));
 let cmpMode=window.__ADV_CMP_MODE||'outside',listeners=new Map(),listener=0;
 function tc(mode,id){return {gdprApplies:mode==='outside'?false:true,eventStatus:mode==='pending'?'cmpuishown':'tcloaded',cmpStatus:'loaded',listenerId:id,
  tcString:mode==='eu'?window.__ADV_TC_STRING:'',isServiceSpecific:true,purpose:{consents:purpose,legitimateInterests:purpose},vendor:{consents:vendors,legitimateInterests:vendors},specialFeatureOptins:{1:true,2:true},publisher:{consents:purpose,legitimateInterests:purpose,customPurpose:{consents:{},legitimateInterests:{}}}};}
 if(cmpMode!=='missing')window.__tcfapi=(cmd,ver,cb,id)=>{
  if(cmd==='addEventListener'){const next=++listener;listeners.set(next,cb);cb(tc(cmpMode,next),true);}
  else if(cmd==='getTCData')cb(tc(cmpMode,0),true);
  else if(cmd==='removeEventListener')cb(listeners.delete(id));
  else if(cmd==='ping')cb({cmpLoaded:true,cmpStatus:'loaded',gdprApplies:cmpMode!=='outside',apiVersion:'2.2'},true);
  else cb(false);
 };
 window.__consent=mode=>{cmpMode=mode;for(const[id,cb]of listeners)cb(tc(mode,id),true);};
 const values=slot=>{try{const config=slot.getConfig?.('targeting');if(config?.targeting)return structuredClone(config.targeting);}catch{}return Object.fromEntries(slot.getTargetingKeys().map(key=>[key,slot.getTargeting(key)]));};
 window.googletag={cmd:[()=>{
  const service=googletag.pubads(),set=googletag.setConfig,enable=googletag.enableServices,define=googletag.defineSlot,refresh=service.refresh;
  googletag.setConfig=function(value){__configCalls.push({at:performance.now(),value:structuredClone(value)});return set.apply(this,arguments);};
  googletag.enableServices=function(){__enableCalls.push({at:performance.now(),configs:__configCalls.length});return enable.apply(this,arguments);};
  googletag.defineSlot=function(){const slot=define.apply(this,arguments);if(slot){identities.set(slot,++serial);__slots.set(serial,{id:slot.getSlotElementId(),slot});}return slot;};
  service.refresh=function(list,options){__requests.push({at:performance.now(),options:structuredClone(options||{}),slots:(list||service.getSlots()).map(slot=>({id:slot.getSlotElementId(),serial:identities.get(slot),targeting:values(slot)}))});return refresh.apply(this,arguments);};
  for(const type of ['slotRequested','slotResponseReceived','slotRenderEnded','slotVisibilityChanged','impressionViewable','slotOnload'])service.addEventListener(type,event=>__events.push({type,at:performance.now(),serial:identities.get(event.slot),id:event.slot.getSlotElementId(),empty:event.isEmpty??null,size:event.size??null,inView:event.inViewPercentage??null}));
  if(window.__ADV_FOREIGN_ENABLED){googletag.setConfig({disableInitialLoad:true});googletag.enableServices();}
 }]};
 window.__stats=()=>({inspect:window.adRuntime?.inspect(),configs:__configCalls,enables:__enableCalls,requests:__requests,events:__events,
  slots:googletag.pubadsReady?googletag.pubads().getSlots().map(slot=>({id:slot.getSlotElementId(),serial:identities.get(slot)})):[],ids:document.querySelectorAll('[id="P1"]').length,
  react:window.__adv?{state:__adv.getState(),errors:__adv.errors,statuses:__adv.statuses}:null,early:__early,hidden:document.hidden});
 window.__begin=(name='A')=>adRuntime.beginPage({key:name,keywords:{route_name:name,control_mode:'regular'},signalsReady:true});
 window.__register=(page,id='P1',top=0)=>{const element=document.createElement('div');element.id=id;element.style.cssText='width:728px;min-height:250px;position:absolute;top:'+top+'px';document.body.append(element);return {element,handle:adRuntime.registerSlot(page,{id,element})};};
})();'''

def tc_string():
    # TCFv2 core segment, service-specific, vendor/purpose consents granted.
    bits=''
    def field(value,width):
        nonlocal bits
        assert 0<=value<(1<<width)
        bits+=f'{value:0{width}b}'
    stamp=int(NOW.timestamp()*10)
    for value,width in [(2,6),(stamp,36),(stamp,36),(42,12),(1,12),(0,6),(4,6),(13,6),(100,12),(4,6),(1,1),(0,1)]:field(value,width)
    bits+='11'+'0'*10+'1'*10+'0'*14+'1'*10+'0'*14
    field(0,1);field(6,6);field(1,6)
    for _ in range(2):field(1000,16);field(0,1);bits+='1'*1000
    field(0,12)
    alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    bits+='0'*((-len(bits))%6)
    return ''.join(alphabet[int(bits[i:i+6],2)]for i in range(0,len(bits),6))

def advance(page,ms):
    start=page.evaluate('performance.now()')
    while page.evaluate('performance.now()')-start<ms:
        left=ms-(page.evaluate('performance.now()')-start)
        page.clock.run_for(min(500,left));page.wait_for_timeout(3)

def until(page,expression,limit=10000):
    for _ in range(limit//100):
        if page.evaluate(expression):return
        page.clock.run_for(100);page.wait_for_timeout(5)
    raise AssertionError('Readiness milestone missing: '+expression)

def check(result,label,condition):
    result['checks'].append({'label':label,'passed':bool(condition)})

def decode(request):
    query=parse_qs(urlsplit(request.url).query)
    if request.method=='POST' and request.post_data:query.update(parse_qs(request.post_data))
    ids=query.get('dids',[''])[0].split('~');data=query.get('prev_scp',[''])[0].split('|')
    return {'at':None,'query':query,'correlator':query.get('correlator'),'page':parse_qs(query.get('cust_params',[''])[0]),
      'slots':{ids[i]:parse_qs(value)for i,value in enumerate(data)if i<len(ids)}}

def filled_response(slot_ids):
    # Synthetic fixture for this pinned native SDK's newline-delimited protocol.
    # No creative or lifecycle event is fabricated in the SDK itself.
    lines=[]
    for slot_id in slot_ids:
        metadata=[None]*34;metadata[5]=90;metadata[6]=728;metadata[7]=False;metadata[33]='synthetic-'+slot_id
        creative='<!doctype html><html><head><style>html,body{margin:0;width:728px;height:90px;background:#96c}</style></head><body><div id="synthetic-creative">SYNTHETIC CREATIVE '+slot_id+'</div></body></html>'
        lines.extend([json.dumps({'/12345/managed-pilot/'+slot_id:metadata},separators=(',',':')),creative.replace('\\','\\\\').replace('\r','\\r').replace('\n','\\n')])
    return '\n'.join(lines)+'\n'

def run_case(browser,case,program,folder,manifest,mode):
    context=browser.new_context(viewport={'width':1280,'height':900},service_workers='block')
    page=context.new_page();result={'case':case,'program':program,'checks':[],'errors':[],'network':[],'wire':[],'blocked':[],'passed':False}
    page.on('pageerror',lambda error:result['errors'].append(str(error)))
    held_gpt=[];held_gam=[]
    document_path='/integration/html/index.html' if case.startswith('html-') else '/fixture'
    gpt={entry['url']:(ROOT/'vendor/gpt/m202611120201'/entry['file']).read_bytes()for entry in manifest['gpt']['files']}
    for entry in manifest['gpt']['files']:assert hashlib.sha256(gpt[entry['url']]).hexdigest()==entry['sha256']
    variant='lazy-'+program if case=='lazy-fetch-margin' else 'boundary-'+program if case=='sra-31-boundary'else'viewable-'+program if case.startswith('native-filled-')else program
    filled=case.startswith('native-filled-')or case=='react-activity-filled'
    def gam_fulfill(r,slot_ids):
        if filled:r.fulfill(status=200,content_type='text/plain; charset=utf-8',body=filled_response(slot_ids),headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'})
        else:r.fulfill(status=204,body='')
    early="<script>document.addEventListener('DOMContentLoaded',()=>{window.__early={type:typeof updatePublisherAdSignals};try{__early.accepted=updatePublisherAdSignals({keywords:{route_name:'HTML',control_mode:'regular'},signalsReady:true});}catch(error){__early.error=error.message;}});</script>"
    def route(r):
        request=r.request;url=request.url;result['network'].append(url)
        if url==ORIGIN+document_path:
            if case.startswith('html-'):
                html=(folder/'integration/html/index.html').read_text()
                if case=='html-partial-inventory':html=re.sub(r'<div\b[^>]*\bid="P2"[^>]*>.*?</div>','',html,flags=re.S)
                if case=='html-early-signals':html=html.replace('<head>','<head>'+early,1)
            else:
                markup=(folder/'ssr-markup.html').read_text()if case=='react-ssr-hydration'else''
                react='<div id="app">'+markup+'</div><script defer src="/react-client.js"></script>'if case.startswith('react-') or case=='business-pending-observable'else''
                html='<!doctype html><html><head><link rel="icon" href="data:,"><script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script><script defer src="/ads.js"></script></head><body style="margin:0">'+react+'</body></html>'
            r.fulfill(content_type='text/html',body=html)
        elif url==ORIGIN+'/ads.js':r.fulfill(content_type='application/javascript',body=(folder/variant).read_bytes())
        elif url==ORIGIN+'/min-height.css':r.fulfill(content_type='text/css',body=(folder/'min-height.css').read_bytes())
        elif url==ORIGIN+'/react-client.js':r.fulfill(content_type='application/javascript',body=(folder/'react-client.js').read_bytes())
        elif url.startswith(ORIGIN+'/integration/'):
            path=folder/urlsplit(url).path.lstrip('/')
            if path.is_file():r.fulfill(content_type='application/javascript'if path.suffix=='.js'else'text/html',body=path.read_bytes())
            else:result['blocked'].append(url);r.abort()
        elif url in gpt:
            if case=='html-early-signals' and url.endswith('/gpt.js'):held_gpt.append((r,gpt[url]))
            else:r.fulfill(content_type='application/javascript',body=gpt[url])
        elif '/gampad/ads?'in url:
            item=decode(request);item['at']=page.evaluate('performance.now()');result['wire'].append(item)
            if case in ['native-late-response','native-filled-late-response'] and len(result['wire'])==1:held_gam.append((r,list(item['slots'])))
            else:gam_fulfill(r,item['slots'])
        else:result['blocked'].append(url);r.abort()
    context.route('**/*',route)
    cmp='missing'if case=='missing-cmp'else'eu'if case=='eu-tcf'else'pending'if case=='cmp-timeout-resume'else'outside'
    page.add_init_script('window.__ADV_FOREIGN_ENABLED='+json.dumps(case=='foreign-enabled')+';window.__ADV_CMP_MODE='+json.dumps(cmp)+';window.__ADV_TC_STRING='+json.dumps(tc_string())+';window.__ADV_OPTIONS='+json.dumps({'activity':case in ['react-activity','react-activity-filled'],'hydrate':case=='react-ssr-hydration','ready':case!='business-pending-observable'})+';')
    page.add_init_script(SETUP);page.clock.install(time=NOW);page.clock.pause_at(NOW)
    try:
        page.goto(ORIGIN+document_path,wait_until='domcontentloaded')
        if case=='html-early-signals':
            result['earlyAtDcl']=page.evaluate('__early')
            for r,data in held_gpt:r.fulfill(content_type='application/javascript',body=data)
        until(page,'window.googletag?.apiReady===true&&window.adRuntime?.protocol==="managed-display-v1"')
        if case.startswith('html-'):
            if case=='html-partial-inventory':page.evaluate("typeof updatePublisherAdSignals==='function'&&updatePublisherAdSignals({keywords:{route_name:'HTML',control_mode:'regular'},signalsReady:true})")
            advance(page,10000)
            check(result,'publisher updater exists before library readiness',case!='html-early-signals'or result['earlyAtDcl'].get('type')=='function')
            check(result,'early publisher status never throws or needs a repeated call',case!='html-early-signals'or not result['earlyAtDcl'].get('error'))
            expected=['P1']if case=='html-partial-inventory'else['P1','P2']
            check(result,'every present configured position sends despite absent positions',set().union(*(set(row['slots'])for row in result['wire']))==set(expected)if result['wire']else False)
        elif case.startswith('react-')or case=='business-pending-observable':
            until(page,'window.__adv?.getState()!==null');advance(page,2500)
            initial=len(result['wire'])
            if case=='business-pending-observable':
                advance(page,60000)
                check(result,'unknown business status never falls back to monetization',not result['wire'])
                check(result,'business wait is surfaced through the generated adapter',any(row.get('waitingFor')=='business-signals'for row in page.evaluate('__adv.statuses')))
            else:
                check(result,'initial React page sends once',initial==1)
                page.evaluate("__adv.navigate('B',"+('true'if case=='react-transition'else'false')+")");advance(page,2500)
                after_b=len(result['wire']);page.evaluate("__adv.navigate('A',false)");advance(page,2500)
                check(result,'A to B to A obtains three clean requests',initial==1 and after_b==2 and len(result['wire'])==3)
                check(result,'only the active slot owns a DOM ID',page.evaluate('document.querySelectorAll("[id=P1]").length')==1)
                check(result,'no generated adapter or hydration errors',not page.evaluate('__adv.errors'))
                if filled:
                    events=page.evaluate('__stats().events')
                    check(result,'each mounted React route obtains a real nonempty native render and viewability',len({row['serial']for row in events if row['type']=='slotRenderEnded'and row['empty']is False})==3 and len({row['serial']for row in events if row['type']=='impressionViewable'})==3)
                page.evaluate('__adv.unmount()');advance(page,1000)
                check(result,'React unmount leaves no live GPT slots',not page.evaluate('__stats().slots'))
                check(result,'React unmount releases page, positions and observers',page.evaluate('(()=>{const r=adRuntime.inspect().resources;return r.activePages===0&&r.activeSlots===0&&r.observedElements===0;})()'))
        else:
            page.evaluate("window.__pageA=__begin('A')")
            if case=='sra-31-boundary':page.evaluate("window.__leases=Array.from({length:31},(_,i)=>__register(__pageA,'S'+(i+1),0))")
            else:page.evaluate("window.__lease=__register(__pageA,'P1',0)")
            if case=='initial-sra':page.evaluate("__register(__pageA,'P2',350)")
            if case=='lazy-fetch-margin':page.evaluate("adRuntime.disposeSlot(__lease.handle);__lease.element.remove();window.__lease=__register(__pageA,'P2',1250)")
            if case=='promo-refresh-pause':page.evaluate("adRuntime.setSignals(__pageA,{keywords:{control_mode:'promo',route_name:'A'},signalsReady:true})")
            advance(page,10000 if case in ['hidden-tab-dwell','missing-cmp'] else 2500)
            if case=='hidden-tab-dwell':
                visible_before=page.evaluate('performance.now()');initial=len(result['wire']);page.evaluate('__visibility(true)');advance(page,120000);page.evaluate('__visibility(false)');advance(page,1200)
                result['dwellProbe']={'visibleBeforeMs':visible_before,'hiddenMs':120000,'afterReturnMs':1200,'initialRequests':initial,'afterReturnRequests':len(result['wire'])}
                check(result,'ten visible seconds plus hidden time cannot satisfy thirty seconds dwell',initial==1 and len(result['wire'])==1)
                advance(page,21000);check(result,'refresh resumes after sufficient visible dwell',len(result['wire'])>=2)
            elif case in ['native-late-response','native-filled-late-response']:
                old=page.evaluate('__stats().slots');page.evaluate("adRuntime.disposePage(__pageA);__lease.element.remove();window.__pageB=__begin('B');window.__leaseB=__register(__pageB,'P1',0)");advance(page,2500)
                before=page.evaluate('__stats()')
                for held,ids in held_gam:gam_fulfill(held,ids)
                advance(page,2500);after=page.evaluate('__stats()')
                check(result,'response from disposed page never reattaches its GPT slot',len(old)==1 and len(after['slots'])==1 and after['slots'][0]['serial']!=old[0]['serial'])
                check(result,'replacement remains active after old HTTP response',before['slots']==after['slots']and len(result['wire'])==2)
                if filled:check(result,'new instance receives genuine filled native render and viewability',any(row['type']=='slotRenderEnded'and row['empty']is False and row['serial']==after['slots'][0]['serial']for row in after['events'])and any(row['type']=='impressionViewable'and row['serial']==after['slots'][0]['serial']for row in after['events']))
            elif case=='initial-sra':
                check(result,'two initial eligible positions share one GAM request',len(result['wire'])==1 and set(result['wire'][0]['slots'])=={'P1','P2'})
                marked=[slot.get('aq_page_request')for row in result['wire']for slot in row['slots'].values()]
                check(result,'SRA still marks exactly one first request slot',marked.count(['first'])==1)
            elif case=='gpt-auto-refresh-owner':
                state=page.evaluate('__stats()');configs=state['configs'];first_enable=state['enables'][0]if state['enables']else{'configs':0}
                before=configs[:first_enable['configs']]
                check(result,'GPT autonomous refresh is disabled before enabling services',any(row['value'].get('autoRefresh',{}).get('backForwardCache')is False and row['value'].get('autoRefresh',{}).get('heavyAds')is False for row in before))
            elif case=='eu-tcf':
                check(result,'EU consent decision permits a native request',len(result['wire'])==1)
                check(result,'GAM receives the valid EU TC string',bool(result['wire'])and result['wire'][0]['query'].get('gdpr')==['1']and result['wire'][0]['query'].get('gdpr_consent')==[tc_string()])
            elif case=='missing-cmp':
                advance(page,50000);check(result,'missing CMP remains fail closed',not result['wire']);check(result,'missing CMP is explicit',page.evaluate('adRuntime.inspect().phase')=='cmp-missing')
            elif case=='lazy-fetch-margin':check(result,'lazy request uses configured fetch margin before render margin',len(result['wire'])==1 and set(result['wire'][0]['slots'])=={'P2'})
            elif case=='sra-31-boundary':
                check(result,'all thirty-one slots dispatch once across bounded native batches',len(result['wire'])==2 and [len(row['slots'])for row in result['wire']]==[30,1]and len(set().union(*(set(row['slots'])for row in result['wire'])))==31)
                check(result,'bounded batches keep one virtual page correlator',len({str(row['correlator'])for row in result['wire']})==1)
            elif case=='page-correlator':
                page.evaluate("__register(__pageA,'P2',350)");advance(page,2500)
                page.evaluate("adRuntime.disposePage(__pageA);__lease.element.remove();document.getElementById('P2').remove();window.__pageB=__begin('B');window.__leaseB=__register(__pageB,'P1',0)");advance(page,2500)
                rows=result['wire'];check(result,'late position retains correlator, new virtual page changes it',len(rows)==3 and rows[0]['correlator']==rows[1]['correlator']and rows[0]['correlator']!=rows[2]['correlator'])
                check(result,'document first marker remains unique across virtual pages',sum(slot.get('aq_page_request')==['first']for row in rows for slot in row['slots'].values())==1)
            elif case=='cmp-timeout-resume':
                advance(page,60000);state=page.evaluate('adRuntime.inspect()');check(result,'CMP timeout never becomes advertising permission',not result['wire']and state['phase']=='user-decision')
                check(result,'CMP wait has bounded observable diagnostics',state.get('stalled')is True and state.get('waitingMs',0)>=60000)
                page.evaluate("__consent('eu')");advance(page,2500);check(result,'real CMP decision resumes without retrying publisher signal',len(result['wire'])==1)
                check(result,'elapsed configured CMP deadline is labeled timeout',bool(result['wire'])and result['wire'][0]['page'].get('aq_consent_wait')==['timeout'])
            elif case=='promo-refresh-pause':
                advance(page,60000);check(result,'self-promo signal pauses all automatic refresh',len(result['wire'])==1 and result['wire'][0]['page'].get('control_mode')==['promo'])
                page.evaluate("adRuntime.setSignals(__pageA,{keywords:{control_mode:'regular',route_name:'A'},signalsReady:true})");advance(page,1000);check(result,'monetization resumption starts fresh visible dwell',len(result['wire'])==1)
                advance(page,31000);check(result,'automatic refresh resumes with regular signal',len(result['wire'])>=2 and result['wire'][-1]['page'].get('control_mode')==['regular'])
            elif case=='foreign-enabled':check(result,'already-enabled foreign GPT is refused without ad traffic',not result['wire']and page.evaluate('adRuntime.inspect().failure?.code')=='gpt-ownership-error')
            elif case=='native-filled-viewability':
                advance(page,2500);events=page.evaluate('__stats().events')
                check(result,'actual native iframe renders the synthetic creative',any(frame.locator('#synthetic-creative').count()for frame in page.frames))
                check(result,'actual native SDK emits nonempty render, visible, impression-viewable events',any(row['type']=='slotRenderEnded'and row['empty']is False for row in events)and any(row['type']=='slotVisibilityChanged'and row['inView']==100 for row in events)and any(row['type']=='impressionViewable'for row in events))
                advance(page,31000);check(result,'viewability-required automatic refresh uses verified native viewability',len(result['wire'])>=2)
        result['state']=page.evaluate('__stats()')
        check(result,'no uncaught browser exceptions',not result['errors'])
        result['passed']=all(row['passed']for row in result['checks'])
    except Exception as error:
        import traceback
        result['error']=repr(error);result['traceback']=traceback.format_exc()
        try:result['state']=page.evaluate('__stats()')
        except Exception:pass
    finally:
        for held,ids in held_gam:
            try:gam_fulfill(held,ids)
            except Exception:pass
        context.close()
    result['highSeverityBaselineReproduced']=case in HIGH and not result['passed'] and not result.get('error') and bool(result['checks'])
    return result

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--fixtures',type=Path,required=True);parser.add_argument('--out',type=Path,required=True);parser.add_argument('--mode',choices=['baseline','fixed'],required=True);parser.add_argument('--case',action='append');parser.add_argument('--browser',choices=['chromium','firefox','webkit'],default='chromium');args=parser.parse_args()
    manifest=json.loads((args.fixtures/'manifest.json').read_text())
    for name,pin in manifest['files'].items():assert hashlib.sha256((args.fixtures/name).read_bytes()).hexdigest()==pin['sha256'],name
    cases=args.case or CASES;assert all(case in CASES for case in cases)
    report={'runtimeVersion':manifest['runtimeVersion'],'qualification':manifest['qualification'],'runtime':manifest['runtime'],'integrationKitSha256':manifest.get('kitSha256'),'integrationMatchesRuntimeClosure':manifest.get('integrationMatchesRuntimeClosure'),'mode':args.mode,'distinctScenarios':len(cases),'builds':2,'cases':[],'networkPassThrough':0,'productionReady':False,'nativeFilledCreativeQualified':False,'physicalBfCacheQualified':False,'visibilitySimulation':'Controlled document.hidden/visibilityState and real visibilitychange; physical background-tab throttling not qualified.','scope':manifest['scope'],'browserName':args.browser}
    with sync_playwright()as p:
        try:browser=getattr(p,args.browser).launch(headless=True,timeout=30000)
        except Exception as error:report['launchError']=repr(error);browser=None
        if browser:
            report['browser']=browser.version
            for program in ['ads.js','ads.min.js']:
                for case in cases:
                    result=run_case(browser,case,program,args.fixtures,manifest,args.mode);report['cases'].append(result);print(json.dumps({'case':case,'program':program,'passed':result['passed'],'failures':[row['label']for row in result['checks']if not row['passed']],'error':result.get('error')}),flush=True)
            browser.close()
    report['executedBrowserCases']=len(report['cases']);report['passed']=len(report['cases'])==len(cases)*2 and all(row['passed']for row in report['cases']);report['highSeverityReproductions']=[{'case':row['case'],'program':row['program']}for row in report['cases']if row['highSeverityBaselineReproduced']]
    native_filled=[row for row in report['cases']if row['case']=='native-filled-viewability'];report['nativeFilledCreativeQualified']=len(native_filled)==2 and all(row['passed']for row in native_filled)
    args.out.parent.mkdir(parents=True,exist_ok=True);assert not args.out.exists(),'Preserve prior receipts';args.out.write_text(json.dumps(report,indent=2)+'\n')
    return 0 if (args.mode=='baseline'and not report.get('launchError'))or report['passed']else 1

if __name__=='__main__':raise SystemExit(main())
