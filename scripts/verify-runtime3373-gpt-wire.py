"""Exact generated Novosti scripts + pinned real GPT, with every HTTP intercepted.

The local GAM response is synthetic. Neither the SDK nor the generated programs
are edited. Call-through observers record real SDK events and refresh calls.
This checks native size serialization and lifecycle, not live GAM serving.
"""
import argparse,hashlib,json,os,re,traceback
from datetime import datetime,timedelta,timezone
from pathlib import Path
from urllib.parse import parse_qs,urlsplit
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
ORIGIN='https://novosti-gpt-wire.fixture.invalid'
NOW=datetime(2026,12,18,1,tzinfo=timezone.utc)
SETUP=r'''(()=>{
 window.__wireFixture={events:[],refreshes:[],forbidden:[]};
 window.adsKeywords={category:'wire-test',pageType:'article'};
 const decision={gdprApplies:false,eventStatus:'tcloaded',cmpStatus:'loaded',listenerId:1};
 window.__tcfapi=(cmd,version,cb)=>{if(cmd==='addEventListener'||cmd==='getTCData')cb(decision,true);else if(cmd==='ping')cb({cmpLoaded:true,gdprApplies:false,cmpStatus:'loaded'},true);else cb(true);};
 window.googletag={cmd:[()=>{
  const p=googletag.pubads(),refresh=p.refresh;
  p.refresh=function(slots,options){__wireFixture.refreshes.push({at:Date.now(),ids:(slots||p.getSlots()).map(s=>s.getSlotElementId())});return refresh.apply(this,arguments);};
  for(const type of ['slotRequested','slotRenderEnded','slotVisibilityChanged','impressionViewable'])p.addEventListener(type,e=>__wireFixture.events.push({type,id:e.slot.getSlotElementId(),empty:e.isEmpty??null,size:e.size??null,view:e.inViewPercentage??null,at:Date.now()}));
 }]};
 window.pbjs={que:{push(){__wireFixture.forbidden.push('queue');}},requestBids(){__wireFixture.forbidden.push('auction');}};
})();'''

def sha(data):return hashlib.sha256(data).hexdigest()
def advance(page,ms):
 while ms:
  step=min(ms,100);page.clock.run_for(step);page.wait_for_timeout(3);ms-=step
def pump(page,predicate,message,limit=12000):
 for _ in range(limit//100):
  if predicate():return
  advance(page,100)
 raise AssertionError(message)
def decode(request,budget):
 query=parse_qs(urlsplit(request.url).query)
 if request.method=='POST' and request.post_data:query.update(parse_qs(request.post_data))
 sizes={key:query.get(key,[])for key in ['sz','prev_iu_szs']if query.get(key)}
 widths=[int(w)for values in sizes.values()for value in values for w,_ in re.findall(r'(\d+)x(\d+)',value)]
 return {'method':request.method,'query':query,'advertisedSizes':sizes,'fixedWidths':widths,'budget':budget}
def filled_response():
 meta=[None]*34;meta[5]=90;meta[6]=728;meta[7]=False;meta[33]='offline-3373-wire'
 creative='<html><body style="margin:0;width:728px;height:90px;background:#afa">Local synthetic creative</body></html>'
 return json.dumps({'/34670701/novosti.rs/Billboard':meta},separators=(',',':'))+'\n'+creative+'\n'

def run(browser,source,program,case,gpt):
 start=250 if case=='held-no-fit-to-fit' else 1100
 viewport=390 if case=='held-no-fit-to-fit' else 1280
 row={'program':program,'case':case,'scriptSha256':sha(source),'wire':[],'blocked':[],'errors':[],'checks':[],'passed':False}
 context=browser.new_context(viewport={'width':viewport,'height':950},service_workers='block',timezone_id='UTC');page=context.new_page()
 page.on('pageerror',lambda e:row['errors'].append(str(e)))
 html='''<!doctype html><html><head><meta name="viewport"content="width=device-width,initial-scale=1"><link rel="icon"href="data:,"><style>body{margin:0}.fit-box{margin:auto;overflow:hidden}.bnr{display:flex;justify-content:center}.text-center{text-align:center}</style><script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script><script defer src="/ads.js"></script></head><body><div class="fit-box"style="width:'''+str(start)+'''px"><div class="bnr"><div class="text-center"><div id="Billboard"class="wrapperAd"></div></div></div></div></body></html>'''
 def route(r):
  url=r.request.url
  if url==ORIGIN+'/':r.fulfill(content_type='text/html',body=html)
  elif url==ORIGIN+'/ads.js':r.fulfill(content_type='application/javascript',body=source)
  elif url in gpt:r.fulfill(content_type='application/javascript',body=gpt[url])
  elif '/gampad/ads' in url:
   measured=page.evaluate("({budget:window.__AD_NOVOSTI_READINESS?.inspect('Billboard')?.budget,carrierWidth:document.querySelector('.fit-box').clientWidth})")
   wire=decode(r.request,measured['budget']);wire['carrierWidth']=measured['carrierWidth'];row['wire'].append(wire)
   if case=='held-no-fit-to-fit':r.fulfill(status=204,body='')
   else:r.fulfill(status=200,content_type='text/plain; charset=utf-8',headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true'},body=filled_response())
  else:row['blocked'].append(url);r.abort()
 def check(condition,label):
  row['checks'].append({'passed':bool(condition),'label':label});assert condition,label
 context.route('**/*',route);page.add_init_script(SETUP);page.clock.install(time=NOW-timedelta(days=1));page.clock.pause_at(NOW)
 try:
  page.goto(ORIGIN+'/',wait_until='domcontentloaded')
  pump(page,lambda:page.evaluate('!!googletag.apiReady&&!!window.__AD_NOVOSTI_READINESS'),'Real GPT/readiness did not initialize')
  advance(page,2500)
  if case=='held-no-fit-to-fit':
   row['heldInspect']=page.evaluate("__AD_NOVOSTI_READINESS.inspect('Billboard')")
   check(not row['wire'] and page.evaluate('googletag.pubads().getSlots().length')==0,'No-size-fits produces no native slot, request or fallback')
   page.evaluate("document.querySelector('.fit-box').style.width='340px'")
   pump(page,lambda:len(row['wire'])==1,'Fitting container did not send its initial native request')
   advance(page,1000)
   check(len(row['wire'])==1,'No-fit-to-fit sends exactly one initial request')
  else:
   pump(page,lambda:len(row['wire'])==1,'Initial native request missing')
   pump(page,lambda:page.evaluate("__wireFixture.events.some(e=>e.type==='slotRenderEnded'&&e.empty===false)"),'Synthetic native fill did not render')
   check(any(w==1060 for w in row['wire'][0]['fixedWidths']),'Initial real GPT wire retains eligible1060 format')
   page.evaluate("document.querySelector('.fit-box').style.width='900px'")
   advance(page,1000)
   check(len(row['wire'])==1,'Container resize creates no immediate additional request')
   advance(page,34000)
   pump(page,lambda:len(row['wire'])>=2,'Standard30-second native refresh did not serialize')
   check(len(row['wire'])==2,'Only one standard refresh was sent')
   check(all(w<=900 for w in row['wire'][1]['fixedWidths']),'Real GPT refresh discards sizes wider than the new900px budget')
  row['events']=page.evaluate('__wireFixture.events');row['refreshes']=page.evaluate('__wireFixture.refreshes')
  if case=='resize-before-standard-refresh':
   check(len(row['refreshes'])==2 and row['refreshes'][1]['at']-row['refreshes'][0]['at']>=30000,'Native refresh calls retain the minimum30-second gap')
  row['finalInspect']=page.evaluate("__AD_NOVOSTI_READINESS.inspect('Billboard')")
  check(not row['errors'],'No uncaught browser error')
  check(page.evaluate('__wireFixture.forbidden.length')==0,'No Prebid queue or auction called')
  for wire in row['wire']:
   check(bool(wire['fixedWidths']),'Actual native gampad size fields captured')
   check(wire['budget']==wire['carrierWidth'],'Dispatch budget equals the independently measured clipping carrier width')
   check(all(w<=wire['budget'] for w in wire['fixedWidths']),'Every advertised fixed size fits the measured dispatch budget')
  row['passed']=True
 except Exception as e:
  row['error']=str(e);row['traceback']=traceback.format_exc()
  try:row['state']=page.evaluate("({fixture:__wireFixture,readiness:window.__AD_NOVOSTI_READINESS?.inspect('Billboard'),gptReady:googletag.apiReady,slots:googletag.apiReady?googletag.pubads().getSlots().map(s=>({id:s.getSlotElementId(),sizes:s.getSizes().map(x=>x.toString())})):[]})")
  except Exception as e:row['captureError']=str(e)
 finally:context.close()
 print(json.dumps({'program':program,'case':case,'passed':row['passed'],'error':row.get('error'),'wireCount':len(row['wire'])}),flush=True)
 return row

def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('package',type=Path);ap.add_argument('--json',type=Path,required=True);args=ap.parse_args()
 gptroot=ROOT/'vendor/gpt/m202611120201';manifest=json.loads((gptroot/'manifest.json').read_text());gpt={}
 for entry in manifest['files']:
  data=(gptroot/entry['file']).read_bytes();assert sha(data)==entry['sha256']and len(data)==entry['bytes'];gpt[entry['url']]=data
 package_manifest=args.package/'manifest.json'
 files={program:(args.package/program).read_bytes()for program in ['ads.js','ads.min.js']}
 package_identity=None
 if package_manifest.exists():
  package_identity=json.loads(package_manifest.read_text());assert package_identity['runtime']['runtimeId']=='ad-runtime-3.37.3'and package_identity['runtime']['runtimeVersion']=='3.37.3'
  for program,data in files.items():assert package_identity['files'][program]['sha256']==sha(data)and package_identity['files'][program]['byteSize']==len(data)
 report={'scope':'Offline actual pinned GPT with intercepted synthetic GAM responses. No network request is continued; no paid traffic/live serving claim.','sdk':manifest,'runtime':package_identity.get('runtime')if package_identity else None,'inputManifestSha256':sha(package_manifest.read_bytes())if package_identity else None,'cases':[],'passed':False}
 try:
  with sync_playwright()as pw:
   browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage']);report['chromium']=browser.version
   for program in ['ads.js','ads.min.js']:
    source=files[program]
    for case in ['resize-before-standard-refresh','held-no-fit-to-fit']:report['cases'].append(run(browser,source,program,case,gpt))
   browser.close()
  report['passed']=len(report['cases'])==4 and all(x['passed']for x in report['cases'])
 finally:
  args.json.parent.mkdir(parents=True,exist_ok=True);args.json.write_text(json.dumps(report,indent=2)+'\n')
 return 0 if report['passed'] else 1
if __name__=='__main__':raise SystemExit(main())
