"""Characterize pinned native GPT centering with a synthetic GAM response; no runtime edits or live HTTP."""
import argparse,hashlib,json,os
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
def response(path,w,h):
 meta=[None]*34;meta[5]=h;meta[6]=w;meta[7]=False;meta[33]='offline339'
 return json.dumps({path:meta},separators=(',',':'))+'\n'+f'<html><body style="margin:0;width:{w}px;height:{h}px;background:#afa">Synthetic creative</body></html>\n'
def run(browser,gpt,center,display,extended=False):
 origin='https://gpt-centering.fixture.invalid';path='/1234567/probe/P';result=dict(center=center,display=display,extended=extended,requests=[],blocked=[],errors=[])
 ctx=browser.new_context(offline=True,service_workers='block',viewport=dict(width=1280,height=950));page=ctx.new_page();page.on('pageerror',lambda e:result['errors'].append(str(e)))
 child_css='#unit>div{width:300px}'if extended else''
 html=f'''<!doctype html><link rel="icon"href="data:,"><style>body{{margin:0}}#unit{{display:{display};width:{500 if extended else 300}px;min-height:600px;text-align:right;transform:translateX(7px);margin-left:10px}}{child_css}</style><div id="unit"></div><script>window.__tcfapi=(c,v,f)=>c==='ping'?f({{cmpLoaded:true,gdprApplies:false,cmpStatus:'loaded'}}):f({{gdprApplies:false,cmpStatus:'loaded',eventStatus:'tcloaded',listenerId:1}},true);window.googletag={{cmd:[()=>{{let p=googletag.pubads();p.disableInitialLoad();p.setTargeting('articleTags',['A,B','C','C']);p.setCentering({str(center).lower()});window.slot=googletag.defineSlot('{path}',[120,600],'unit').addService(p);googletag.enableServices();googletag.display('unit');p.refresh([slot]);}}]}};</script><script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'''
 def route(r):
  u=r.request.url
  if u==origin+'/':r.fulfill(content_type='text/html',body=html)
  elif u in gpt:r.fulfill(content_type='application/javascript',body=gpt[u])
  elif '/gampad/ads'in u:result['requests'].append(u);r.fulfill(content_type='text/plain; charset=utf-8',headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true'},body=response(path,120,600))
  else:result['blocked'].append(u);r.abort()
 ctx.route('**/*',route);page.goto(origin+'/',wait_until='domcontentloaded');page.wait_for_selector('#unit iframe',timeout=15000);page.wait_for_timeout(250)
 measure="""()=>{const host=document.getElementById('unit');let rect=e=>{let r=e.getBoundingClientRect(),s=getComputedStyle(e);return{tag:e.tagName,id:e.id,style:e.getAttribute('style'),display:s.display,textAlign:s.textAlign,margin:s.margin,transform:s.transform,minHeight:s.minHeight,rect:[r.x,r.y,r.width,r.height]}};return {host:rect(host),children:[...host.querySelectorAll('*')].map(rect)}}"""
 result['render']=page.evaluate(measure);page.evaluate("document.getElementById('unit').style.textAlign='center'");result['outerTextAlignOnly']=page.evaluate(measure)
 page.evaluate("document.querySelector('#unit>div').style.margin='auto'");result['ownedInnerMarginAuto']=page.evaluate(measure)
 page.set_viewport_size(dict(width=1366,height=950));page.evaluate('googletag.pubads().refresh([slot])');page.wait_for_timeout(300);result['refresh']=page.evaluate(measure)
 ctx.close();return result
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--json',type=Path,required=True);p.add_argument('--extended',action='store_true');args=p.parse_args();pin=ROOT/'vendor/gpt/m202611120201';gpt={}
 for f in json.loads((pin/'manifest.json').read_text())['files']:
  b=(pin/f['file']).read_bytes();assert hashlib.sha256(b).hexdigest()==f['sha256'];gpt[f['url']]=b
 with sync_playwright()as pw:
  b=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH')or('/tmp/chromium'if Path('/tmp/chromium').exists()else None),args=['--disable-dev-shm-usage','--disable-gpu']);results=[run(b,gpt,c,d,args.extended)for c in [True,False]for d in (['block','flex','grid']if args.extended else['block','inline-block'])];b.close()
 args.json.parent.mkdir(parents=True,exist_ok=True);args.json.write_text(json.dumps(results,indent=2)+'\n')
 print(json.dumps(results,indent=2))
