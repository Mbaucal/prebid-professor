"""Unchanged 339 programs + pinned real GPT. Every request is locally fulfilled/aborted; no live demand.

Native call-through arguments and getters prove individual value boundaries. GPT joins all values
before encoding cust_params; wire checks key/value serialization separately and cannot disambiguate
literal commas from separators. That protocol limit is recorded, not hidden by a mock serializer.
"""
import argparse,hashlib,json,os,traceback
from pathlib import Path
from urllib.parse import parse_qs,urlsplit,unquote
from html import escape
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
TARGET_DOM='story-box';TARGET_CLASS='promo-carrier';TARGET_PATH=None;CMP_WAIT_MS=11000
CASES=[
 ('string',{'articleTags':' Banke, Krediti, '},['Banke','Krediti']),
 ('array-boundaries',{'articleTags':['A,B',' C ','','C']},['A,B','C','C']),
 ('primary',{'articleTags':['Biz'],'tags':['Drugo']},['Biz']),
 ('missing-fallback',{'tags':'A,B'},['A','B']),
 ('null-fallback',{'articleTags':None,'tags':['Biz']},['Biz']),
 ('empty-array',{'articleTags':[],'tags':['Drugo']},None),
 ('empty-string',{'articleTags':'','tags':['Drugo']},None),
 ('empty-space',{'articleTags':'   ','tags':['Drugo']},None),
 ('absent',{},None),
 ('duplicates',{'articleTags':[' X ','X','X']},['X','X','X']),
 ('unicode',{'articleTags':'Štednja, račun'},['Štednja','račun']),
 ('punctuation',{'articleTags':['A&B','x=y','a+b','A%2CB']},['A&B','x=y','a+b','A%2CB']),
 ('numbers',{'articleTags':[1,2,2,0,False]},['1','2','2','0','false']),
 ('zero',{'articleTags':0},['0']),
 ('false',{'articleTags':False},['false']),
 ('null-element',{'articleTags':[' x ',None,False,0,'']},['x','null','false','0']),
 ('fallback-array-boundary',{'tags':[' A,B ',' C ']},['A,B','C']),
 ('no-source-mutation',{'articleTags':[' A ',' B '],'publisher_extra':['one','two']},['A','B']),
 ('late-cmp',{'articleTags':'Late,Decision'},['Late','Decision']),
 ('duplicate-start',{'articleTags':['Exactly','Once']},['Exactly','Once']),
]
sha=lambda b:hashlib.sha256(b).hexdigest()
def values_from_wire(request):
 q=parse_qs(urlsplit(request.url).query,keep_blank_values=True)
 if request.method=='POST'and request.post_data:q.update(parse_qs(request.post_data,keep_blank_values=True))
 raw=q.get('cust_params',q.get('scp',['']))[0]
 # Outer query decode above leaves GPT's per-value escapes intact. Do not parse_qs the inner value.
 encoded=next((part.split('=',1)[1]for part in raw.split('&')if part.split('=',1)[0]=='articleTags'),None)
 values=None if encoded is None else unquote(encoded)
 parts=q.get('iu_parts',[''])[0].split(',')
 paths=['/'+'/'.join(parts[int(n)]for n in item.split('/')if n)for item in q.get('enc_prev_ius',[''])[0].split(',')]if'enc_prev_ius'in q else q.get('iu',[])
 return dict(method=request.method,rawTargeting=raw,encodedArticleTags=encoded,articleTags=values,paths=paths,query=q)
def run(browser,source,name,case,payload,expected,gpt):
 origin='https://renamed-publisher.fixture.invalid';row=dict(program=name,case=case,scriptSha256=sha(source),expected=expected,wire=[],blocked=[],errors=[],passed=False)
 ctx=browser.new_context(offline=False,service_workers='block',viewport=dict(width=1366,height=950));page=ctx.new_page();page.on('pageerror',lambda e:row['errors'].append(str(e)))
 data=dict(category='wire-test',subcategory='regression',pageType='article',articleId=123,**payload)
 mode='window'if case in ('unicode','false')else'const'if case in ('duplicates','primary')else'let'
 assign=('window.adsKeywords='if mode=='window'else mode+' adsKeywords=')+json.dumps(data)+';'
 if mode!='window':assign+="window.adsKeywords={articleTags:['WRONG-WINDOW-SOURCE']};Object.freeze(window.adsKeywords.articleTags);Object.freeze(window.adsKeywords);"
 setup=r'''window.__cmpListeners=[];window.__cmpReady=READY;window.__forbidden=[];
window.__tcfapi=(c,v,f)=>{if(c==='ping')f({cmpLoaded:true,gdprApplies:false,cmpStatus:'loaded'},true);else if(c==='addEventListener'||c==='getTCData'){__cmpListeners.push(f);f(__cmpReady?{gdprApplies:false,cmpStatus:'loaded',eventStatus:'tcloaded',listenerId:__cmpListeners.length}:{gdprApplies:true,cmpStatus:'loading'},true)}else f(true)};
window.__decide=()=>{__cmpReady=true;for(const f of __cmpListeners)f({gdprApplies:false,cmpStatus:'loaded',eventStatus:'tcloaded',listenerId:1},true)};
window.pbjs={que:{push(){__forbidden.push('queue')}},requestBids(){__forbidden.push('auction')}};
window.__targetingCalls=[];window.googletag={cmd:[()=>{const p=googletag.pubads(),set=p.setTargeting;p.setTargeting=function(k,v){__targetingCalls.push({key:k,value:JSON.parse(JSON.stringify(v))});return set.apply(this,arguments)}}]};'''.replace('READY','false'if case=='late-cmp'else'true')
 html='<!doctype html><link rel="icon"href="data:,"><style>body{margin:0}.'+TARGET_CLASS+'{display:block;width:300px}</style><div class="'+escape(TARGET_CLASS,quote=True)+'"id="'+escape(TARGET_DOM,quote=True)+'"></div><script>'+assign+'window.__before=JSON.stringify(adsKeywords);Object.values(adsKeywords).forEach(v=>Array.isArray(v)&&Object.freeze(v));Object.freeze(adsKeywords);'+setup+'</script><script src="/ads.js"></script><script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'
 def route(r):
  u=r.request.url
  if u==origin+'/':r.fulfill(content_type='text/html',body=html)
  elif u==origin+'/ads.js':r.fulfill(content_type='application/javascript',body=source)
  elif u in gpt:r.fulfill(content_type='application/javascript',body=gpt[u])
  elif '/gampad/ads'in u:row['wire'].append(values_from_wire(r.request));r.fulfill(status=204,body='')
  else:row['blocked'].append(u);r.abort()
 # Firefox/WebKit reject intercepted HTTPS navigation with protocol offline=True.
 # All HTTP is still intercepted before navigation; no request is continued.
 ctx.route('**/*',route)
 if hasattr(ctx,'route_web_socket'):ctx.route_web_socket('**/*',lambda ws:ws.close())
 try:
  page.goto(origin+'/',wait_until='domcontentloaded')
  if case=='late-cmp':
   row['cmpWaitMs']=CMP_WAIT_MS;page.wait_for_timeout(CMP_WAIT_MS);assert not row['wire'],'Request bypassed loading CMP';page.evaluate('__decide()')
  if case=='duplicate-start':page.add_script_tag(content=source.decode())
  for _ in range(150):
   if row['wire']:break
   page.wait_for_timeout(100)
  assert len(row['wire'])==1,'Expected exactly one native GPT serialized request'
  if TARGET_PATH is not None:assert row['wire'][0]['paths']==[TARGET_PATH],'Actual native GAM binding differs'
  row['nativeGetter']=page.evaluate("googletag.pubads().getTargeting('articleTags')")
  assert row['nativeGetter']==(expected or []),'Native GPT values mismatch'
  row['nativeCalls']=page.evaluate("__targetingCalls.filter(x=>x.key==='articleTags')")
  assert (bool(row['nativeCalls'])and all(c['value']==expected for c in row['nativeCalls'])if expected else not row['nativeCalls']),'Native setTargeting value boundaries mismatch'
  assert row['wire'][0]['articleTags']==(None if expected is None else ','.join(expected)),'Serialized key/value mismatch'
  row['wireValueBoundaryLimit']='GPT joins values before encoding; wire cannot distinguish literal commas from separators.'
  row['sourceUnchanged']=page.evaluate('JSON.stringify(adsKeywords)===__before');assert row['sourceUnchanged'],'Source object mutated'
  row['nativeOtherKeys']=page.evaluate("()=>Object.fromEntries(['category','subcategory','pageType','articleId','tags','publisher_extra','ads_lazy','ads_viewability','ads_debug'].map(k=>[k,googletag.pubads().getTargeting(k)]))")
  for key,value in {'category':['wire-test'],'subcategory':['regression'],'pageType':['article'],'articleId':['123']}.items():assert row['nativeOtherKeys'][key]==value,'Other publisher key changed: '+key
  fallback=('articleTags'not in payload or payload['articleTags']is None)and'tags'in payload
  if fallback:assert not row['nativeOtherKeys']['tags'],'Used fallback tags leaked as extra key'
  elif'tags'in payload:assert row['nativeOtherKeys']['tags']==payload['tags'],'Unused tags key was removed'
  if 'publisher_extra'in payload:assert row['nativeOtherKeys']['publisher_extra']==payload['publisher_extra'],'Extra publisher key removed'
  assert not any(row['nativeOtherKeys'][k]for k in ('ads_lazy','ads_viewability','ads_debug')),'Mandatory diagnostic keys added'
  assert page.evaluate('__forbidden.length===0'),'Prebid used'
  assert not row['errors'],'Browser error'
  row['passed']=True
 except Exception as e:row.update(error=str(e),traceback=traceback.format_exc())
 finally:ctx.close()
 print(name,case,'PASS'if row['passed']else'FAIL '+row.get('error',''),flush=True);return row
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('package',type=Path);p.add_argument('--json',type=Path,required=True);p.add_argument('--browser',choices=['chromium','firefox','webkit'],default='chromium');p.add_argument('--case');p.add_argument('--dom',default='story-box');p.add_argument('--container-class',default='promo-carrier');p.add_argument('--gam-path');p.add_argument('--cmp-wait-ms',type=int,default=11000);args=p.parse_args()
 TARGET_DOM=args.dom;TARGET_CLASS=args.container_class;TARGET_PATH=args.gam_path;CMP_WAIT_MS=args.cmp_wait_ms
 assert TARGET_DOM and TARGET_CLASS.replace('-','').replace('_','').isalnum()and CMP_WAIT_MS>=1000,'Invalid local fixture parameters'
 pin=ROOT/'vendor/gpt/m202611120201';gpt={}
 for f in json.loads((pin/'manifest.json').read_text())['files']:
  b=(pin/f['file']).read_bytes();assert sha(b)==f['sha256'];gpt[f['url']]=b
 before={n:sha((args.package/n).read_bytes())for n in ('ads.js','ads.min.js')};report=dict(scope=__doc__,browser=args.browser,files=before,runnerSha256=sha(Path(__file__).read_bytes()),sdkPinSha256=sha((pin/'manifest.json').read_bytes()),packageManifestSha256=sha((args.package/'manifest.json').read_bytes())if(args.package/'manifest.json').exists()else None,cases=[])
 with sync_playwright()as pw:
  launch=dict(headless=True)
  if args.browser=='chromium':launch.update(executable_path=os.getenv('CHROMIUM_PATH')or('/tmp/chromium'if Path('/tmp/chromium').exists()else None),args=['--disable-dev-shm-usage','--disable-gpu'])
  browser=getattr(pw,args.browser).launch(**launch);report['browserVersion']=browser.version
  for n in before:
   for case,payload,expected in CASES:
    if args.case and args.case!=case:continue
    report['cases'].append(run(browser,(args.package/n).read_bytes(),n,case,payload,expected,gpt))
  browser.close()
 assert before=={n:sha((args.package/n).read_bytes())for n in before},'Tested artifact bytes changed'
 report.update(passed=sum(r['passed']for r in report['cases']),total=len(report['cases']));args.json.parent.mkdir(parents=True,exist_ok=True);args.json.write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n');raise SystemExit(report['passed']!=report['total'])
