"""Explicit339/338 startup contract: late first CMP before native startup may resume;
unknown preloaded native history must hold. The immutable3374 oracle remains separate.
Invoked by runtime339-reference-adapter with its preserved publisher harness as `h`.
"""
from pathlib import Path
import json,os,sys,hashlib
base=Path(sys.argv[1]);output=Path(sys.argv[2]);preloaded='--preloaded-native' in sys.argv;results=[]
assert 'h'in globals(),'Run through runtime339-reference-adapter'
with h.sync_playwright()as pw:
 browser=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH')or None,args=['--disable-dev-shm-usage','--disable-gpu'])
 for program in ['ads.js','ads.min.js']:
  raw=(base/program).read_bytes()
  for mode in (['preloaded-native-api-hold']if preloaded else['delayed-api','delayed-decision','outside-scope']):
   row=dict(file=program,case=mode,sha256=hashlib.sha256(raw).hexdigest(),networkAttempts=0,passed=False,contract='Inherited338 authority; wrapper before native SDK for API recovery')
   ctx=browser.new_context(offline=True,service_workers='block',viewport={'width':1366,'height':900});page=ctx.new_page();url='https://offline.invalid/?adTest='+h.KEYWORDS['adTest'][0]
   def route(r):
    if r.request.url==url and r.request.is_navigation_request()and r.request.frame==page.main_frame:r.fulfill(content_type='text/html',body=h.html(['P1']))
    else:row['networkAttempts']+=1;r.abort()
   ctx.route('**/*',route)
   try:
    page.goto(url,wait_until='domcontentloaded');page.clock.install();page.add_script_tag(content=h.STUB)
    words={k:v[0]if len(v)==1 else v for k,v in h.KEYWORDS.items()if k!='adTest'}
    page.add_script_tag(content='let adsKeywords='+json.dumps(words)+';')
    if mode in ('delayed-api','preloaded-native-api-hold'):page.evaluate('delete window.__tcfapi')
    if mode=='delayed-api':
     # Preserve the queue object and actually defer EVERY native command until SDK activation.
     page.evaluate("window.__qaNativeGPT=googletag;window.googletag={cmd:[]};window.__qaNativePB={requestBids:pbjs.requestBids,setConfig:pbjs.setConfig,onEvent:pbjs.onEvent};delete pbjs.requestBids;delete pbjs.setConfig;delete pbjs.onEvent;")
    page.add_script_tag(content=raw.decode());h.advance(page,600)
    if mode=='delayed-decision':page.evaluate('__emitCmp({cmpStatus:"loaded",gdprApplies:true,eventStatus:"cmpuishown"})')
    h.advance(page,12000);row['before']=len(h.rows(page));h.require(row['before']==0,'Request while CMP unavailable/pending')
    if mode in ('delayed-api','preloaded-native-api-hold'):
     page.evaluate('window.__tcfapi=window.__originalCmp');h.advance(page,1100)
    page.evaluate('tc=>__emitCmp(tc)',{'gdprApplies':False}if mode=='outside-scope'else h.DECIDED);h.advance(page,400)
    if mode=='delayed-api':
     row['queuedNativeCommands']=page.evaluate('googletag.cmd.length');h.require(row['queuedNativeCommands']>0,'Fixture did not queue native commands')
     row['beforeNative']=len(h.rows(page));h.require(row['beforeNative']==0,'Queued GPT was executed before SDK startup')
     page.evaluate('()=>{const queued=googletag.cmd.slice();Object.assign(pbjs,__qaNativePB);Object.assign(googletag,__qaNativeGPT);for(const fn of queued)fn()}')
    h.advance(page,2200);data=h.rows(page);row['after']=len(data);row['readiness']=page.evaluate('__AD_READINESS.snapshot()')
    if preloaded:
     health=row['readiness']['consentLifecycle'];h.require(row['after']==0 and not health['ready'],'Unknown native history resumed serving')
     h.require(health['reloadRequired'],'Post-native first API did not require reload')
    else:
     h.require(row['after']==1,'Late genuine decision did not initialize once')
     for request in data:h.check_initial(request,1366)
    h.clean(page,row);row['passed']=True
   except Exception as e:row['error']=str(e)
   finally:ctx.close()
   results.append(row);print(program,mode,'PASS'if row['passed']else'FAIL '+row.get('error',''),flush=True)
 browser.close()
output.parent.mkdir(parents=True,exist_ok=True);output.write_text(json.dumps(results,indent=2)+'\n');raise SystemExit(not all(r['passed']for r in results))
