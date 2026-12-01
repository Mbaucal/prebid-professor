"""Independent local real-GPT proof. All network is intercepted; no GAM reporting claim."""
import argparse, hashlib, json, os
from pathlib import Path
from urllib.parse import parse_qs,urlsplit
from playwright.sync_api import sync_playwright
CASES=['normal-refresh-lazy-duplicate','immediate-different-slots','immediate-same-slot','empty-unowned','new-document','native-pre-throw','native-post-throw','direct-native-bypass','retained-first-reset-failure','pending-destroyed','missing-events','all-targeting-reset-failure','first-event-reset-fallback']
parser=argparse.ArgumentParser()
parser.add_argument('--root',type=Path,default=Path(__file__).resolve().parent.parent)
parser.add_argument('--out',type=Path)
parser.add_argument('--helper',type=Path)
parser.add_argument('--case',action='append',choices=CASES)
parser.add_argument('--width',type=int,default=1440)
args=parser.parse_args()
if args.out is None:args.out=args.root/'.generated/gam-page-request-probe'
ROOT=args.root.resolve();OUT=args.out.resolve();OUT.mkdir(parents=True,exist_ok=True);ORIGIN='https://page-marker.example.invalid'
manifest=json.loads((ROOT/'vendor/gpt/m202611120201/manifest.json').read_text());gpt={}
for item in manifest['files']:
 data=(ROOT/'vendor/gpt/m202611120201'/item['file']).read_bytes();assert hashlib.sha256(data).hexdigest()==item['sha256'];gpt[item['url']]=data
helper=(args.helper or ROOT/'worker/experiments/gam-page-request-probe.mjs').read_bytes()
SETUP=r'''window.googletag={cmd:[()=>{
const p=googletag.pubads();p.disableInitialLoad();p.enableSingleRequest();
p.setTargeting('publisher_section','travel');window.__slots={};
for(const id of ['Billboard','P1','P2','Foreign']){
const s=__slots[id]=googletag.defineSlot('/123456/'+id,[300,250],id).addService(p);
s.setTargeting('Variant','A');s.setTargeting('VersionId','qa_version');s.setTargeting('slot_section','news');}
googletag.enableServices();for(const id of Object.keys(__slots))googletag.display(id);
window.__native=p.refresh;window.__ready=true;
}]};'''
def decode(url):
 q=parse_qs(urlsplit(url).query);ids=q.get('dids',[''])[0].split('~');values=q.get('prev_scp',[''])[0].split('|')
 return {'page':parse_qs(q.get('cust_params',[''])[0]),'slots':{ids[i]:parse_qs(v) for i,v in enumerate(values) if i<len(ids)}}
def firsts(wire):
 return sum(keys.get('aq_page_request')==['first'] for request in wire for keys in request['slots'].values())
def values(wire):
 return [keys.get('aq_page_request') for request in wire for keys in request['slots'].values()]
report={'schemaVersion':1,'helperSha256':hashlib.sha256(helper).hexdigest(),'viewportWidth':args.width,'scope':'Controlled explicit final slot lists, pinned real GPT, every GAM response local204; not full runtime consent/visibility integration, hosted GAM acceptance, report attribution or revenue','cases':[]}
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for name in CASES:
  if args.case and name not in args.case:continue
  result={'name':name,'wire':[],'blocked':[],'errors':[],'checks':[]};report['cases'].append(result)
  context=browser.new_context(viewport={'width':args.width,'height':900},service_workers='block');page=context.new_page();page.on('pageerror',lambda e:result['errors'].append(str(e)))
  def check(label,condition):
   result['checks'].append({'label':label,'passed':bool(condition)})
   assert condition,(label,result)
  def route(r):
   url=r.request.url
   if url==ORIGIN+'/fixture':r.fulfill(content_type='text/html',body='<!doctype html><html><head><link rel="icon" href="data:,"><script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script></head><body>'+''.join('<div id="'+id+'" style="height:250px"></div>' for id in ['Billboard','P1','P2','Foreign'])+'</body></html>')
   elif url==ORIGIN+'/probe.mjs':r.fulfill(content_type='application/javascript',body=helper)
   elif url in gpt:r.fulfill(content_type='application/javascript',body=gpt[url])
   elif '/gampad/ads?' in url:result['wire'].append(decode(url));r.fulfill(status=204,body='')
   else:result['blocked'].append(url);r.abort()
  def load():
   page.goto(ORIGIN+'/fixture');page.wait_for_function('window.__ready===true')
   page.evaluate('''async()=>{window.__probeModule=await import('/probe.mjs');window.__owns=s=>['Billboard','P1','P2'].includes(s.getSlotElementId());window.__marker=__probeModule.createGamPageRequestMarker(window,{owns:__owns});}''')
  def send(ids,marker='__marker'):
   page.evaluate('''({ids,marker})=>window[marker].dispatch(__native,googletag.pubads(),ids.map(id=>__slots[id]))''',{'ids':ids,'marker':marker})
  def wait_wire(count):
   for _ in range(120):
    if len(result['wire'])>=count:break
    page.wait_for_timeout(25)
   check('wire reached '+str(count),len(result['wire'])>=count);page.wait_for_timeout(100)
  try:
   context.route('**/*',route);page.add_init_script(SETUP);load()
   page.evaluate('''()=>{const service=googletag.pubads(),add=service.addEventListener;window.__markerListeners=0;service.addEventListener=function(name,listener){if(name==='slotRequested')__markerListeners++;return add.call(this,name,listener);};}''')
   if name=='normal-refresh-lazy-duplicate':
    send(['Billboard','P1']);wait_wire(1);send(['Billboard']);wait_wire(2);send(['P2']);wait_wire(3)
    page.evaluate('window.__second=__probeModule.createGamPageRequestMarker(window,{owns:__owns});window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}))')
    send(['Billboard'],'__second');wait_wire(4)
    check('one first across SRA, refresh, lazy and duplicate factory/pageshow event',firsts(result['wire'])==1)
    check('duplicate factory installs one shared service listener',page.evaluate('__markerListeners')==1)
    check('all later owned requests explicitly other',all(v==['other'] for v in values(result['wire'])[2:]))
   elif name.startswith('immediate-'):
    page.evaluate('''same=>{__marker.dispatch(__native,googletag.pubads(),[__slots.Billboard,__slots.P1]);__marker.dispatch(__native,googletag.pubads(),same?[__slots.Billboard]:[__slots.P2]);}''',name=='immediate-same-slot')
    wait_wire(2);check('exactly one first with synchronous back-to-back native calls',firsts(result['wire'])==1)
   elif name=='empty-unowned':
    state=page.evaluate('''()=>{const result=__marker.before(googletag.pubads(),[]);return {result,state:__marker.snapshot()};}''')
    check('empty final allow-list does not claim',state['state']['claimed'] is False)
    send([]);page.wait_for_timeout(300)
    check('explicit empty native dispatch emits no request and keeps the reservation free',not result['wire'] and page.evaluate('__marker.snapshot().claimed') is False)
    send(['Foreign']);wait_wire(1);check('unowned request does not claim',page.evaluate('__marker.snapshot().claimed') is False)
    send(['Billboard','P1']);wait_wire(2);check('first retained for first owned actual request',firsts(result['wire'])==1)
    check('unowned slot remains unmarked','aq_page_request' not in result['wire'][0]['slots']['Foreign'])
   elif name=='new-document':
    send(['Billboard']);wait_wire(1);page.reload();page.wait_for_function('window.__ready===true')
    page.evaluate('''async()=>{window.__probeModule=await import('/probe.mjs');window.__marker=__probeModule.createGamPageRequestMarker(window,{owns:s=>s.getSlotElementId()!=='Foreign'});}''')
    send(['Billboard']);wait_wire(2);check('new Document receives its own first',firsts(result['wire'])==2)
   elif name.startswith('native-'):
    post=name=='native-post-throw'
    thrown=page.evaluate('''post=>{try{__marker.dispatch(function(...args){if(post)__native.apply(this,args);throw Error('synthetic native failure');},googletag.pubads(),[__slots.Billboard]);return false;}catch(error){return error.message==='synthetic native failure';}}''',post)
    check('native error is preserved',thrown);check('ambiguous native error keeps latch claimed',page.evaluate('__marker.snapshot().claimed'))
    if post:wait_wire(1)
    send(['Billboard']);wait_wire(2 if post else 1)
    check('no rearm after native throw',firsts(result['wire'])==(1 if post else 0))
   elif name=='direct-native-bypass':
    send(['Billboard']);wait_wire(1);page.evaluate('googletag.pubads().refresh([__slots.Billboard])');wait_wire(2)
    check('request-event cleanup protects later direct native refresh',firsts(result['wire'])==1)
   elif name=='retained-first-reset-failure':
    send(['Billboard']);wait_wire(1)
    page.evaluate('''()=>{const slot=__slots.Billboard;slot.setConfig=()=>{throw Error('synthetic reset failure');};slot.setTargeting=()=>{throw Error('synthetic reset failure');};}''')
    send(['Billboard']);wait_wire(2)
    result['resetFailureRepeatedFirst']=firsts(result['wire'])>1
    check('clearTargeting fallback prevents repeated first when other setters fail',not result['resetFailureRepeatedFirst'])
   elif name=='pending-destroyed':
    page.evaluate('''()=>{__marker.dispatch(__native,googletag.pubads(),[__slots.Billboard,__slots.P1]);googletag.destroySlots([__slots.Billboard]);}''');wait_wire(1)
    check('destroyed pending slot did not escape in first request','Billboard' not in result['wire'][0]['slots'])
    send(['P2']);wait_wire(2);check('confirmed absence permits one replacement first',firsts(result['wire'])==1)
    check('replacement reservation is confirmed by native event',page.evaluate('__marker.snapshot().phase')=='confirmed')
   elif name=='missing-events':
    page.evaluate("()=>{googletag.pubads().addEventListener=()=>{throw Error('synthetic event API failure')}}")
    send(['Billboard','P1']);wait_wire(1);check('missing event API disables marker without blocking ads',firsts(result['wire'])==0 and page.evaluate('__marker.snapshot().phase')=='unavailable')
   elif name=='first-event-reset-fallback':
    page.evaluate('''()=>{__marker.dispatch(__native,googletag.pubads(),[__slots.Billboard]);const slot=__slots.Billboard,clear=slot.clearTargeting;window.__clearFallbackCalls=0;slot.setConfig=()=>{throw Error('synthetic setConfig failure');};slot.setTargeting=()=>{throw Error('synthetic setTargeting failure');};slot.clearTargeting=function(...args){__clearFallbackCalls++;return clear.apply(this,args);};}''');wait_wire(1)
    page.evaluate('googletag.pubads().refresh([__slots.Billboard])');wait_wire(2)
    check('event cleanup reaches narrow clear fallback',page.evaluate('__clearFallbackCalls')>0)
    check('fallback removes retained first before direct native refresh',firsts(result['wire'])==1)
   elif name=='all-targeting-reset-failure':
    page.evaluate('''()=>{__marker.dispatch(__native,googletag.pubads(),[__slots.Billboard]);const slot=__slots.Billboard;for(const method of ['setConfig','setTargeting','clearTargeting'])slot[method]=()=>{throw Error('synthetic failure of every targeting API')};}''');wait_wire(1)
    send(['Billboard']);wait_wire(2)
    state=page.evaluate('__marker.snapshot()');check('all-reset failure flagged as unmeasurable',state['resetFailed'] and state['taggingFailed'])
    result['knownLimitation']=True;result['repeatedFirstUnderBrokenAllTargetingApis']=firsts(result['wire'])>1
   check('no page-level first supplied by probe',all('aq_page_request' not in wire['page'] for wire in result['wire']))
   check('A/B and publisher slot labels preserved',all(k.get('Variant')==['A'] and k.get('VersionId')==['qa_version'] and k.get('slot_section')==['news'] for request in result['wire'] for k in request['slots'].values()))
   check('publisher page label preserved',all(request['page'].get('publisher_section')==['travel'] for request in result['wire']))
   check('no browser errors',not result['errors']);result['passed']=True
  except Exception as error:result['passed']=False;result['failure']=repr(error)
  finally:
   result['markerState']=page.evaluate('window.__marker?.snapshot?.()') if not page.is_closed() else None
   context.close()
 browser.close()
report['passed']=all(case['passed'] for case in report['cases']);report['productionReady']=False;report['knownLimitations']=[{'case':case['name'],'reason':'When every targeting mutation API is deliberately broken, first may remain on a slot and repeat; snapshot resetFailed/taggingFailed diagnose unmeasurable data. Delivery remains unchanged.'} for case in report['cases'] if case.get('knownLimitation')]
(OUT/('result-'+str(args.width)+'.json')).write_text(json.dumps(report,indent=2)+'\n')
for case in report['cases']:print(json.dumps({'case':case['name'],'passed':case['passed'],'failure':case.get('failure'),'wire':case['wire']},ensure_ascii=False))
print('OVERALL '+str(report['passed']))
raise SystemExit(0 if report['passed'] else 1)
