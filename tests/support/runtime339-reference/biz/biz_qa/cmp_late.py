"""Offline delayed and absent CMP with a delayed real callback simulated via the fixture."""
from pathlib import Path
import os,sys,hashlib,json
import verify_biz as h
base=Path(sys.argv[1]);out=[]
with h.sync_playwright()as pw:
 b=pw.chromium.launch(headless=True,executable_path=os.environ['CHROMIUM_PATH'],args=['--disable-dev-shm-usage','--disable-gpu'])
 for file in ['ads.js','ads.min.js']:
  source=(base/file).read_bytes()
  for mode in ['delayed-api','delayed-decision','outside-scope']:
   item=dict(file=file,case=mode,sha256=hashlib.sha256(source).hexdigest(),networkAttempts=0)
   ctx=b.new_context(offline=True,service_workers='block',viewport={'width':1366,'height':900})
   try:
    page=ctx.new_page()
    url='https://offline.invalid/?adTest=biz-check'
    def route(r):
     if r.request.url==url and r.request.is_navigation_request() and r.request.frame==page.main_frame:
      r.fulfill(content_type='text/html',body=h.html(['P1']))
     else:
      item['networkAttempts']+=1
      r.abort()
    ctx.route('**/*',route)
    page.goto(url,wait_until='domcontentloaded')
    page.clock.install()
    page.add_script_tag(content=h.STUB)
    page.add_script_tag(content='let adsKeywords={category:"Bizportal",subcategory:"Finansije",articleId:123,pageType:"article"};')
    if mode=='delayed-api':page.evaluate('delete window.__tcfapi')
    page.add_script_tag(content=source.decode())
    h.advance(page,600)
    if mode=='delayed-decision':page.evaluate('__emitCmp({cmpStatus:"loaded",gdprApplies:true,eventStatus:"cmpuishown"})')
    h.advance(page,12000)
    item['before']=len(h.rows(page))
    if mode=='delayed-api':
     assert page.evaluate('typeof window.__tcfapi==="undefined"')
     page.evaluate('window.__tcfapi=window.__originalCmp')
     h.advance(page,1100)
    page.evaluate('tc=>__emitCmp(tc)',{'gdprApplies':False} if mode=='outside-scope' else h.DECIDED)
    h.advance(page,2200)
    r=h.rows(page)
    item['after']=len(r)
    for row in r:h.check_initial(row,1366)
    h.clean(page,item)
    item['passed']=item['before']==0 and item['after']==1
   finally:ctx.close()
   out.append(item)
 b.close()
Path(sys.argv[2]).write_text(json.dumps(out,indent=2))
assert all(z['passed'] for z in out)
print(len(out),'passed CMP',base)
