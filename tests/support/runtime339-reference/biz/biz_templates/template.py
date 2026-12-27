"""Offline Bizportal layout checks using simulated TCF, GPT and creatives in headless Chromium.
Run with python3 -B biz_templates/template.py DIRECTORY biz_templates/native.json
or BIZ_TAG_MODE=compatible python3 -B biz_templates/template.py DIRECTORY biz_templates/compat.json.
The measured desktop IDs, slot order, CSS and dimensions drive these reduced models.
Vertical distances and page heights are synthetic. The two home/category models have
the same inventory. The extra article div is a visible duplicate of InText_4.
By default 0x0 is measured intrinsic size. Set BIZ_LOCKED=1 for a negative control.
"""
from collections import Counter
from pathlib import Path
import hashlib,json,os,sys

here=Path(__file__).resolve().parent
if not (here/'verify_biz.py').exists():sys.path.insert(0,str(here.parent/'biz_qa'))
import verify_biz as v

W=(1363,1599,1600,1899,1900,1920)
H=936
LOCKED=os.getenv('BIZ_LOCKED')=='1'
RIGHT=int(os.getenv('BIZ_RIGHT_GAP','10'))
if RIGHT not in (0,10):raise ValueError('Expected 0 or 10 for right gap')
PAGES=('home','biz-info','article')
BASE=('Adhesion','Branding_Left','Branding_Right','Billboard')
RAIL=('P1','P2','P3')
TEXT=tuple('InText_'+str(x) for x in [1,2,3,4,5,4])
CSS="""
html{overflow-y:scroll;scrollbar-gutter:stable}
body{margin:0;display:flex;flex-direction:column;align-items:center;min-height:6800px}
iframe{border:0;display:inline-block;vertical-align:top}
.big-banner{position:fixed;top:0;overflow:hidden;text-align:right}
.scrolled .big-banner{margin-top:100px}
.banner-left{right:calc(50% + 637.5px);margin-right:10px}
.banner-right{left:calc(50% + 637.5px);margin-left:10px}
.track{position:absolute;height:1010px}
.banner-iframe{display:flex;align-items:center;justify-content:center;position:sticky;top:105px}
.billboard{width:970px;left:calc(50% - 485px);height:320px}
.billboard .banner-iframe{height:250px}
.rail{width:300px;left:calc(50% + 300px)}
.rail .banner-iframe{height:600px}
.inText-banner{position:absolute;text-align:center;width:768px;left:calc(50% - 510px);height:280px}
.inText-banner .wrapperAd{display:block;min-height:280px}
"""
CSS=CSS.replace('margin-left:10px','margin-left:'+str(RIGHT)+'px')
if LOCKED:CSS+=".big-banner{width:0;height:0}"
def inventory(name):
    return BASE+(TEXT if name=='article' else ())+RAIL

def html(name):
    out=['<!doctype html><html><head><style>'+CSS+'</style></head><body>']
    seen=set()
    for idx,dom in enumerate(inventory(name)):
        copy='duplicate' if dom in seen else 'active'
        seen.add(dom)
        classes='wrapperAd'+(' lazyAd' if dom.startswith('InText_') or dom in v.BTF else '')
        ad=f'<div id="{dom}" class="{classes}" data-dom="{dom}" data-copy="{copy}"></div>'
        if dom=='Adhesion':out.append(ad)
        elif dom in v.BRANDS:
            side=dom.split('_')[1].lower()
            out.append(f'<div class="big-banner banner-{side}">{ad}</div>')
        elif dom.startswith('InText_'):
            y=[1470,2070,2670,3270,3600,3930][idx-4]
            out.append(f'<div class="inText-banner" style="top:{y}px">{ad}</div>')
        else:
            shift=0 if name=='home' else 85
            y={'Billboard':130,'P1':520,'P2':1670,'P3':3170}[dom]+shift
            cls='billboard' if dom=='Billboard' else 'rail'
            out.append(f'<div class="track {cls}" style="top:{y}px"><div class="banner-iframe">{ad}</div></div>')
    out.append('<script>addEventListener("scroll",()=>document.body.classList.toggle("scrolled",scrollY>0))</script></body></html>')
    return ''.join(out)

v.html=html
v.STUB=(v.STUB.replace('setCentering(){}','setCentering(value){log.center=value}')
     .replace('log.wire.push({beforeWidth:', 'log.wire.push({scrollY,beforeWidth:')
     .replace("window.__mode==='brand-large' ? [innerWidth>=1900?300:innerWidth===1600?120:160,600] : [2,1]",
              "Number(window.__mode)>2 ? [Number(window.__mode),600] : [2,1]")
     .replace('host.appendChild(frame);','frame.id="google_ads_iframe_"+slot.path+"_0";'
              'host.appendChild(frame);if(log.center)host.style.textAlign="center";'))
v.STUB += """;window.__preCarriers=Array.from(document.querySelectorAll('.big-banner'),e=>{
let r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]});"""

def carriers(page):
    return page.evaluate("""()=>Array.from(document.querySelectorAll('.big-banner'),e=>{
      const c=e.getBoundingClientRect(),frame=e.querySelector('iframe'),r=frame?.getBoundingClientRect();
      const width=document.body.offsetWidth,style=getComputedStyle(e);
      const d={host:e.firstElementChild.dataset.dom,carrier:[c.x,c.y,c.width,c.height],marginLeft:style.marginLeft,marginRight:style.marginRight,frame:null};
      if(r){
        d.frame=[r.x,r.y,r.width,r.height];
        d.offscreenPx=Math.max(0,-r.left,r.right-width);
        d.clippedByCarrierPx=Math.max(0,c.left-r.left,r.right-c.right,c.top-r.top,r.bottom-c.bottom);
        d.innerEdgeGap=Math.abs((d.host==='Branding_Left'?r.right:r.left)-width/2)-637.5;
      }
      return d;
    })""")

def inspect(ctx,src,item):
    typ=item['page'];w=item['width'];bw=item['brandWidth']
    p=v.initial(ctx,src,str(bw),typ,item)
    item['initial']=[r['logical'] for r in v.rows(p)]
    item['contentWidth']=p.evaluate('document.body.offsetWidth')
    item['preCarriers']=p.evaluate('window.__preCarriers')
    item['filledCarriers']=carriers(p)
    item['gptCentering']=p.evaluate('__fixture.center')
    item['brandReadiness']=p.evaluate("""()=>window.__AD_CONTAINER_READINESS?.inspect()?.candidates?.filter(x=>x.domId.startsWith("Branding_"))""")
    item['scrollSteps']=[]
    for y in [475,1050,1640,2120,2670,3270,3930,4650,0,3270]:
        p.evaluate('y=>scrollTo(0,y)',y)
        v.advance(p,220)
        item['scrollSteps'].append(p.evaluate('()=>({y:scrollY,requests:__fixture.wire.length})'))
    item['scrolledCarriers']=carriers(p)
    rows=v.rows(p)
    item['calls']=[r['logical'] for r in rows]
    item['requestDetails']=[{k:r[k] for k in ['logical','copy','nativeId','path','beforeWidth','size','scrollY']} for r in rows]
    item['missing']=list((Counter(item['expected'])-Counter(item['calls'])).elements())
    item['extra']=list((Counter(item['calls'])-Counter(item['expected'])).elements())
    item['frames']=p.evaluate("""()=>Array.from(document.querySelectorAll('[data-dom]'),el=>{
        let r=el.getBoundingClientRect();
        return {dom:el.dataset.dom,copy:el.dataset.copy,frames:el.querySelectorAll('iframe[data-synthetic-creative]').length,
        visibleBox:r.width>0&&r.height>0&&r.top<innerHeight&&r.bottom>0}})""")
    item['defined']=p.evaluate("()=>[...__fixture.slots,...__fixture.destroyed].map(x=>x.path.split('/').pop())")
    item['duplicateInText4']=[d for d in item['frames'] if d['dom']=='InText_4']
    v.clean(p,item)
    require=v.require
    doc=item['contentWidth']
    require(doc==w-15,'Fixture did not reproduce the 15px scrollbar gutter')
    require(item['preCarriers']==[[doc/2-647.5,0,0,0],[doc/2+637.5+RIGHT,0,0,0]],'Incorrect zero-width carrier geometry')
    require(all(n==(768 if k.startswith('InText_') else 0) for k,n in item['preWidths'].items()),'Incorrect empty slot dimensions')
    require(Counter(item['initial'])==Counter(item['expectedInitial']),'Wrong ATF set '+str(item['initial']))
    require(not item['missing'] and not item['extra'],'Unexpected slot call counts')
    require(all(r['scrollY']>0 for r in rows if r['logical'] in v.BTF),'Lazy call before scroll')
    require(all(d['frames']==int(d['dom'] in item['expected'] and d['copy']=='active') for d in item['frames']),'Unexpected creative count or duplicate host')
    if typ=='article':
        require(len(item['duplicateInText4'])==2 and all(d['visibleBox'] for d in item['duplicateInText4']),'Both InText_4 hosts should be visible')
        require(item['defined'].count('InText_4')==1,'Duplicate InText_4 definition')
    for r in rows:
        v.check_initial(r,w,allow_copy=(r['logical']=='InText_4'))
        require(r['page'].get('articleTags')==v.expected_article_tags(),'articleTags mismatch')
    for k in v.BRANDS:
        require(item['defined'].count(k)==int(w>=1600),'Incorrect Branding definition')
    for key,y in [('filledCarriers',0),('scrolledCarriers',100)]:
        for carrier in item[key]:
            if w<1600:
                require(carrier['frame'] is None,'Unexpected Branding render')
                continue
            require(carrier['frame'] is not None,'Missing Branding frame')
            x,top,cw,ch=carrier['frame']
            require(cw==bw and ch==(600 if bw>2 else 1),'Incorrect Branding dimensions')
            require(abs(top-y)<=0.25,'Branding top offset changed')
            require(carrier['clippedByCarrierPx']<=0.25,'Branding clipped by carrier')
            require(abs(carrier['innerEdgeGap']-(10 if carrier['host']=='Branding_Left' else RIGHT))<=0.25,'Unexpected inner gap')
            if carrier['offscreenPx']>0.25:
                item['edgeRisks'][carrier['host']]=carrier['offscreenPx']
    item['pass']=True

def cases():
    for typ in PAGES:
        for w in W:
            yield typ,w,(0 if w<1600 else 120 if w==1600 else 160 if w==1899 else 300)
    for w in (1600,1899,1900,1920):
        yield 'home',w,2
    yield 'home',1600,160
    yield 'home',1899,120

def main():
    base=Path(sys.argv[1]) if len(sys.argv)>1 else here.parent/'biz/release'
    out=Path(sys.argv[2]) if len(sys.argv)>2 else here/(v.TAG_MODE+'.json')
    binary=Path(v.__file__).parent/'chromium'
    executable=os.getenv('CHROMIUM_PATH') or (str(binary) if binary.exists() else None)
    results=[]
    with v.sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=executable,args=['--disable-dev-shm-usage','--disable-gpu'],ignore_default_args=['--hide-scrollbars'])
        for name in ['ads.js','ads.min.js']:
            raw=(base/name).read_bytes()
            for typ,w,bw in cases():
                item=dict(page=typ,width=w,height=H,networkAttempts=0,file=name,sha256=hashlib.sha256(raw).hexdigest(),
                    chromium=browser.version,brandWidth=bw,rightGap=RIGHT,lockedSize=LOCKED,tags=v.TAG_MODE,edgeRisks={},
                    scope='Reduced desktop template, synthetic Y positions, simulated GPT, TCF and creative render. Edge risks reported separately.')
                item['pass']=False
                item['expected']=[d for d in dict.fromkeys(inventory(typ)) if v.active(d,w)]
                item['expectedInitial']=[d for d in item['expected'] if d in v.ATF]
                ctx=browser.new_context(offline=True,service_workers='block',viewport={'width':w,'height':H})
                try:inspect(ctx,raw.decode(),item)
                except Exception as exc:item['error']=str(exc)
                finally:ctx.close()
                results.append(item)
                print(name,typ,w,bw,item['pass'],len(item.get('calls',[])),item.get('missing'),item['edgeRisks'],item.get('error',''),flush=True)
        browser.close()
    out.write_text(json.dumps(results,indent=2)+'\n')
    print(dict(passed=sum(bool(r['pass']) for r in results),total=len(results),calls=sum(len(r.get('calls',[])) for r in results),
               expected=sum(len(r['expected']) for r in results),riskCases=sum(bool(r['edgeRisks']) for r in results)))
    return 0 if all(r['pass'] for r in results) else 1

if __name__=='__main__':raise SystemExit(main())
