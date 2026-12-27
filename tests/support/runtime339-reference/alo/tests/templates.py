"""Alo.rs reduced template models. Offline Chromium and mock CMP/GPT.
The measured model uses the supplied browser measurements (post-render Branding
dimensions). The second model is a sensitivity check assuming auto-sized rails.
It does not establish the publisher's pre-request layout.
"""
from pathlib import Path
import hashlib,json,os,sys
from collections import Counter
import verify_alo as v

CSS="""
html{scrollbar-gutter:stable;overflow-y:scroll}
body{display:flex;flex-direction:column;margin:0}
iframe{border:0;display:inline-block}
.big-banner{position:fixed;top:0;overflow:hidden;width:120px;height:600px;text-align:right}
.banner-left{right:calc(50% + 637.5px);margin-right:10px}
.banner-right{left:calc(50% + 637.5px);margin-left:10px}
.banner-wrapper{margin:0 auto}
.banner-iframe{position:sticky;top:0;display:flex;justify-content:center;align-items:center}
.billboard{width:970px;height:250px}
.rail{width:300px;height:600px}
.feed{width:940px;height:280px}
.inText-banner{width:768px;min-height:280px;margin:auto}
.inText-banner>.wrapperAd{min-height:280px}
"""
BASE=['Adhesion',*v.BRANDING,'Billboard']
P=lambda n:['P'+str(i+1)for i in range(n)]
templates={'home':BASE+['P1','Billboard_2']+P(7)[1:],
           'category':BASE+['InFeed_'+str(i+1)for i in range(5)]+P(5),
           'article':BASE+['InText_'+str(i+1)for i in range(4)]+P(5)}
def html(slots):
 css=CSS+('.big-banner{width:auto;height:auto}' if rule=='auto' else '')
 out=['<!doctype html><html><head><style>',css,'</style></head><body>']
 for d in slots:
  cls='wrapperAd'+(' lazyAd'if d in v.BTF or d.startswith('InText_')else '')
  ad=f'<div id="{d}" class="{cls}"></div>'
  root=f'data-dom="{d}" data-copy="active"'
  if d in v.BRANDING:
   side=d.split('_')[-1].lower()
   out.append(f'<div {root} class="big-banner banner-{side}">{ad}</div>')
  elif d=='Adhesion':out.append(f'<div {root}>{ad}</div>')
  elif d.startswith('InText_'):out.append(f'<div {root} class="inText-banner">{ad}</div>')
  else:
   kind='rail' if d.startswith('P') else 'feed' if d.startswith('InFeed_')else 'billboard'
   out.append(f'<div {root} class="banner-wrapper"><div class="banner-iframe {kind}">{ad}</div></div>')
 return ''.join(out)+'<div style="height:1300px"></div></body></html>'
v.html=html
v.STUB=v.STUB.replace('setCentering(){}','setCentering(value){log.center=value}').replace('host.appendChild(frame);','frame.id="google_ads_iframe_"+slot.path+"_0";host.appendChild(frame);if(log.center)host.style.textAlign="center";')
base=Path(sys.argv[1]if len(sys.argv)>1 else 'alo/release')
output=Path(sys.argv[2]if len(sys.argv)>2 else 'alo_qa/templates.json')
v.COMPAT=base.name=='compat'
out=[]
with v.sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH')or None,args=['--disable-dev-shm-usage','--disable-gpu'])
 for rule in ['measured','auto']:
  for name in ['ads.js','ads.min.js']:
   raw=(base/name).read_bytes()
   for pageType,slots in templates.items():
    w=1363
    ctx=b.new_context(offline=True,service_workers='block',viewport={'width':w,'height':936})
    item=dict(page=pageType,width=w,scenario=rule,mode='banner',networkAttempts=0,file=name,sha256=hashlib.sha256(raw).hexdigest())
    item['expected']=slots.copy()
    item['pass']=False
    try:
     page=v.initial(ctx,raw.decode(),'banner',slots,item)
     item['contentWidth']=page.evaluate('document.body.offsetWidth')
     for _ in range(18):
      if page.evaluate('scrollY+innerHeight>=document.documentElement.scrollHeight-1'):break
      page.evaluate('scrollBy(0,880)');v.advance(page,180)
     v.advance(page,220)
     calls=v.rows(page)
     item['calls']=[r['nativeId']for r in calls]
     item['rail']=page.evaluate("""()=>Array.from(document.querySelectorAll('.big-banner'),el=>{const div=el.firstElementChild,f=div.querySelector('iframe'),r=el.getBoundingClientRect(),p=f?.getBoundingClientRect();return {id:div.id,hostWidth:r.width,frame:f?.offsetWidth,center:window.__fixture.center,visible:f?Math.max(0,Math.min(p.right,r.right,document.body.offsetWidth)-Math.max(p.left,r.left,0)):0}})""")
     item['missing']=sorted(set(slots)-set(item['calls']))
     for r in calls:v.check_initial(r,w)
     v.clean(page,item)
     item['pass']=Counter(item['calls'])==Counter(slots)
    except Exception as e:item['error']=str(e)
    finally:ctx.close()
    out.append(item)
    print(name,pageType,rule,item['pass'],len(item.get('calls',[])),item.get('missing'),item.get('contentWidth'),item.get('rail'),item.get('error',''),flush=True)
 b.close()
output.parent.mkdir(exist_ok=True)
output.write_text(json.dumps(out,indent=2))
