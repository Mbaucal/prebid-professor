import os,sys,json,hashlib
from pathlib import Path
from collections import Counter

import verify_alo as v
out=[]
def box(dom,pStyle='',cStyle='',copy='active',extra=''):
 side='right:50%;margin-right:570px;' if dom=='Branding_Left' else 'left:50%;margin-left:570px;'
 return f'<aside data-dom="{dom}" data-copy="{copy}" {extra} style="position:fixed;{side}top:0;overflow:hidden;height:1080px;max-width:400px;{pStyle}"><div class="wrapperAd" id="{dom}" style="{cStyle}"></div></aside>'
def render(slots):
 pStyle,cStyle,extra=style
 dup=box('Branding_Left','display:none',copy='hidden')if case=='duplicate' else ''
 return '<!doctype html><html><head><style>body{margin:0}</style></head><body>'+dup+''.join(box(dom,pStyle,cStyle,extra=extra)for dom in slots)+'<main style="height:1900px"></main></body></html>'
v.html=render
os.environ.setdefault('CHROMIUM_PATH',str(Path('check/chromium').resolve()))
with v.sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],headless=True,args=['--disable-dev-shm-usage','--disable-gpu'])
 for build in (sys.argv[1],):
  for file in ('ads.js','ads.min.js'):
   src=Path(build,file).read_bytes()
   for case,style in [('both-auto',('height:auto','','')),('parent-zero-both',('width:0;height:0','','')),('parent-max-height',('height:auto;max-height:0','','')),('empty-auto',('','','')),('width0',('width:0','','')),('maxWidth0',('max-width:0','','')),('childZero',('','width:0','')),('hidden',('','','hidden')),('opacity',('opacity:0','','')),('invisible',('visibility:hidden','','')),('height0',('height:0','','')),('display',('display:none','','')),('duplicate',('','','')),('inactive',('','','')),('defined-parent',('width:300px','','')),('no-fill',('','',''))]:
    w=1200 if case=='inactive' else 1920
    ctx=b.new_context(offline=True,service_workers='block',viewport={'width':w,'height':1200})
    item=dict(build=build,case=case,file=file,width=w,networkAttempts=0,sha256=hashlib.sha256(src).hexdigest())
    try:
     page=v.initial(ctx,src.decode(),'empty' if case=='no-fill' else 'banner',v.BRANDING,item)
     item['diagnostics']=page.evaluate("()=>__AD_CONTAINER_READINESS.inspect().candidates")
     page.evaluate("""()=>{for(const slot of __fixture.slots)__emitGpt('slotVisibilityChanged',{slot,inViewPercentage:100});for(let i=0;i<3;i++)dispatchEvent(new Event('resize'))}""")
     v.advance(page,98000)
     rows=v.rows(page)
     v.clean(page,item)
     item['expected']=sorted(v.BRANDING) if case in ['both-auto','empty-auto','duplicate','defined-parent','no-fill'] else []
     item['calls']=sorted(r['logical']for r in rows)
     for r in rows:v.check_initial(r,w,case=='duplicate')
     item['passed']=item['expected']==item['calls']
     out.append(item)
     print(build,file,case,item['passed'],item['calls'],[e['reason']for e in item['diagnostics']],flush=True)
    finally:ctx.close()
 b.close()
Path(sys.argv[2]).write_text(json.dumps(out,indent=2))
