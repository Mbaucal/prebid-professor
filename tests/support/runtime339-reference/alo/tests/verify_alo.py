"""Offline Chromium checks of original Alo.rs GPT inventory against generated scripts.
All network blocked. Simulated CMP, GPT, creative, layouts and times. No real GAM requests.
"""
import argparse
import hashlib
import json
import os
from collections import Counter
from pathlib import Path

from playwright.sync_api import sync_playwright

SOURCE_SHA256="d94704a5fea714c8f2099eda4946a30641eb72214b44a1f202bac256f9c829ad"
ROOT="/21952471017/Alo.rs/"
UNITS={'Adhesion': {'gam': 'Sticky', 'map': 'i', 'type': 'ATF'}, 'Billboard': {'gam': 'Billboard', 'map': 'd', 'type': 'ATF'}, 'Billboard_2': {'gam': 'Billboard_2', 'map': 'd', 'type': 'BTF'}, 'Branding_Left': {'gam': 'Branding_Left', 'map': 'r', 'type': 'ATF'}, 'Branding_Right': {'gam': 'Branding_Right', 'map': 'r', 'type': 'ATF'}, 'P1': {'gam': 'P1', 'map': 'a', 'type': 'ATF'}, 'P2': {'gam': 'P2', 'map': 'a', 'type': 'BTF'}, 'P3': {'gam': 'P3', 'map': 'a', 'type': 'BTF'}, 'P4': {'gam': 'P4', 'map': 'n', 'type': 'BTF'}, 'P5': {'gam': 'P5', 'map': 'n', 'type': 'BTF'}, 'P6': {'gam': 'P6', 'map': 'n', 'type': 'BTF'}, 'P7': {'gam': 'P7', 'map': 'n', 'type': 'BTF'}, 'P8': {'gam': 'P8', 'map': 'n', 'type': 'BTF'}, 'P9': {'gam': 'P9', 'map': 'n', 'type': 'BTF'}, 'P10': {'gam': 'P10', 'map': 'n', 'type': 'BTF'}, 'P11': {'gam': 'P11', 'map': 'n', 'type': 'BTF'}, 'P12': {'gam': 'P12', 'map': 'n', 'type': 'BTF'}, 'InFeed_1': {'gam': 'InFeed_1', 'map': 'o', 'type': 'ATF'}, 'InFeed_2': {'gam': 'InFeed_2', 'map': 'o', 'type': 'BTF'}, 'InFeed_3': {'gam': 'InFeed_3', 'map': 'o', 'type': 'BTF'}, 'InFeed_4': {'gam': 'InFeed_4', 'map': 'o', 'type': 'BTF'}, 'InFeed_5': {'gam': 'InFeed_5', 'map': 'o', 'type': 'BTF'}, 'InText_1': {'gam': 'InText_1', 'map': 'p', 'type': 'ATF'}, 'InText_2': {'gam': 'InText_2', 'map': 'p', 'type': 'BTF'}, 'InText_3': {'gam': 'InText_3', 'map': 'p', 'type': 'BTF'}, 'InText_4': {'gam': 'InText_4', 'map': 'p', 'type': 'BTF'}, 'InText_5': {'gam': 'InText_5', 'map': 'p', 'type': 'BTF'}}
MAPS={'i': [[[1600, 0], [[728, 90], [970, 90], [980, 90], [1000, 100], [750, 100], [750, 200]]], [[1024, 0], [[728, 90], [750, 100]]], [[469, 0], [[468, 60], [300, 50], [320, 50]]], [[0, 0], [[300, 50], [320, 50], [300, 100], [320, 100]]]], 'd': [[[1300, 0], [[728, 90], [970, 66], [950, 90], [970, 90], [980, 90], [1000, 100], [750, 100], [750, 200], [980, 120], [930, 180], [970, 250], [980, 240], [980, 250], [990, 250], [1060, 250], [1200, 250]]], [[1024, 0], [[728, 90], [750, 100], [750, 200]]], [[469, 0], [[468, 60], [300, 50], [320, 50]]], [[0, 0], [[300, 50], [300, 75], [320, 80], [320, 50], [300, 100], [320, 100]]]], 'r': [[[1200, 0], [[2, 1], [120, 600], [160, 600]]], [[0, 0], []]], 'a': [[[1024, 0], [[200, 200], [250, 250], [300, 250], [120, 600], [160, 600], [300, 600]]], [[469, 0], [[200, 200], [250, 250], [300, 250]]], [[0, 0], [[200, 200], [250, 250], [300, 250], [336, 280], [300, 50], [320, 50], [300, 100], [320, 100]]]], 'n': [[[1024, 0], [[200, 200], [250, 250], [300, 250], [120, 600], [160, 600], [300, 600]]], [[469, 0], [[200, 200], [250, 250], [300, 250]]], [[0, 0], [[200, 200], [250, 250], [300, 250], [336, 280]]]], 'o': [[[1024, 0], [[750, 100], [750, 200], [580, 250], [750, 250], [200, 200], [250, 250], [300, 250], [320, 250], [320, 240], [930, 250], 'fluid']], [[469, 0], [[300, 50], [320, 50], [468, 60], [200, 200], [250, 250], [300, 250], [320, 250], [320, 240], [336, 280], 'fluid']], [[0, 0], [[300, 50], [300, 75], [320, 80], [320, 50], [300, 100], [320, 100], [200, 200], [250, 250], [300, 250], [320, 250], [320, 240], [336, 280], 'fluid']]], 'p': [[[1024, 0], [[580, 280], [200, 200], [250, 250], [300, 250], [320, 250], [320, 240], [336, 280], 'fluid']], [[469, 0], [[300, 50], [320, 50], [468, 60], [200, 200], [250, 250], [300, 250], [320, 250], [320, 240], [336, 280], 'fluid']], [[0, 0], [[300, 50], [300, 75], [320, 80], [320, 50], [300, 100], [320, 100], [200, 200], [250, 250], [300, 250], [320, 250], [320, 240], [336, 280], 'fluid']]]}
ATF=tuple(k for k in UNITS if UNITS[k]['type']=='ATF')
BTF=tuple(k for k in UNITS if UNITS[k]['type']=='BTF')
SLOTS=ATF+BTF
BRANDING=("Branding_Left","Branding_Right")
SPECIAL="Billboard_2"
WIDTHS=(390,468,469,768,999,1000,1001,1023,1024,1199,1200,1201,1299,1300,1366,1599,1600,1920)
KEYWORDS={"category":["Sport"],"subcategory":["Fudbal"],"pageType":["article"],
          "articleId":["123"],"adTest":["alo-check"]}
ORIGINAL_SECONDS={d:(None if d in BRANDING else 20 if d in ('Adhesion','Billboard') else 30) for d in UNITS}
EFFECTIVE_SECONDS={d:30 if i else None for d,i in ORIGINAL_SECONDS.items()}

def map_for(dom):
    return MAPS[UNITS[dom]["map"]]
def active(dom,w):
    if dom in BRANDING and w<=1200:return []
    if dom.startswith('InFeed_') and w<=1000:return []
    if dom in ('P8','P9','P10','P11','P12') and w>=1000:return []
    return next(sz for (vw,vh),sz in map_for(dom) if w>=vw)
def path(dom):
    return ROOT+UNITS[dom]['gam']
def equivalent(dom,mapping):
    # GPT viewport caps and defineSlot conditions are jointly represented by effective size maps.
    if not mapping or any(v[1]!=0 for v,_ in mapping):return False
    if len(set(v[0]for v,_ in mapping))!=len(mapping):return False
    rows=sorted(mapping,reverse=True)
    probes={0,468,469,999,1000,1001,1023,1024,1200,1201,1299,1300,1599,1600,10000}
    for v,_ in rows+map_for(dom):probes.update((v[0],max(0,v[0]-1)))
    def canon(sizes):return sorted('fluid'if s=='fluid' or s==['fluid']else str(s)for s in sizes)
    return all(canon(next((ss for vp,ss in rows if vp[0]<=x),[]))==canon(active(dom,x))for x in probes)
COMPAT=False
def expected_bucket(i):
    return ('initial','1','2','3')[i] if i<4 else '4_5' if i<6 else '6_10' if i<11 else '11_20' if i<21 else '21_plus'
legacy_bucket=expected_bucket
# Based on the synthetic GPT/CMP harness from verify-runtime337-novosti.py.
STUB = r"""(() => {
  const log=window.__fixture={slots:[],wire:[],displays:[],forbidden:[],errors:[],cmp:[],destroyed:[]};
  window.addEventListener('error',e=>log.errors.push(String(e.error||e.message)));
  window.addEventListener('unhandledrejection',e=>log.errors.push(String(e.reason)));
  const events=new Map(),pageKeys=new Map();
  const emit=(name,event)=>{for(const fn of events.get(name)||[])fn(event);};
  const service={
    addEventListener(name,fn){if(!events.has(name))events.set(name,[]);events.get(name).push(fn);return this;},
    removeEventListener(){return true;},enableSingleRequest(){},setCentering(){},collapseEmptyDivs(){},disableInitialLoad(){},
    setPrivacySettings(){},getSlots:()=>log.slots.slice(),getTargeting:key=>pageKeys.get(key)||[],getTargetingKeys:()=>[...pageKeys.keys()],
    setTargeting(key,value){pageKeys.set(key,[].concat(value).map(String));return this;},
    clearTargeting(key){pageKeys.delete(key);return this;},
    refresh(slots){
      for(const slot of slots||[]){
        const host=document.getElementById(slot.getSlotElementId());
        const rows=slot.mapping.slice().sort((a,b)=>b[0][0]-a[0][0]);
        const sizes=rows.find(row=>innerWidth>=row[0][0]&&innerHeight>=row[0][1])?.[1]||[];
        const special=slot.path.includes('/Branding_');
        const wanted=special?(window.__mode==='wide'?[160,600]:window.__mode==='pixel'?[2,1]:[120,600]):[300,250];
        const size=sizes.find(s=>s[0]===wanted[0]&&s[1]===wanted[1])||sizes[0]||[0,0];
        const empty=special&&window.__mode==='empty';
        log.wire.push({beforeWidth:host?.getBoundingClientRect().width,logical:host?.closest("[data-dom]")?.dataset.dom, size:empty?null:size, path:slot.getAdUnitPath(),nativeId:slot.getSlotElementId(),slot,copy:host?.closest('[data-copy]')?.dataset.copy||null,
          targeting:Object.fromEntries(slot.keys),page:Object.fromEntries(pageKeys),at:Date.now()});
        emit('slotRequested',{slot});
        if(host&&!empty){
          for(const old of host.querySelectorAll('iframe[data-synthetic-creative]'))old.remove();
          const frame=document.createElement('iframe');frame.width=String(size[0]);frame.height=String(size[1]);frame.style.border='0';
          frame.setAttribute('data-synthetic-creative','');frame.srcdoc='<!doctype html><title>Synthetic creative</title>';
          host.appendChild(frame);
        }
        setTimeout(()=>{emit('slotResponseReceived',{slot});emit('slotRenderEnded',{slot,isEmpty:empty,size:empty?null:size,advertiserId:3,lineItemId:2,creativeId:1});
          if(!empty){emit('slotOnload',{slot});emit('impressionViewable',{slot});}},20);
      }
    }
  };
  function makeSlot(path,sizes,id){
    const keys=new Map();
    const slot={path,sizes,id,keys,mapping:[],addService(){return this;},defineSizeMapping(rows){this.mapping=rows;return this;},
      setConfig(c){for(const[k,v]of Object.entries(c?.targeting||{})){if(v===null)keys.delete(k);else keys.set(k,[].concat(v).map(String));}return this;},
      setTargeting(k,v){keys.set(k,[].concat(v).map(String));return this;},getTargeting:k=>keys.get(k)||[],getTargetingKeys:()=>[...keys.keys()],
      clearTargeting(k){if(k===undefined)keys.clear();else keys.delete(k);return this;},
      getSlotElementId:()=>id,getAdUnitPath:()=>path,getSizes:()=>sizes,getResponseInformation:()=>null,getHtml:()=>''};
    log.slots.push(slot);return slot;
  }
  window.googletag={apiReady:true,pubadsReady:true,cmd:{push:fn=>fn()},pubads:()=>service,companionAds:()=>service,
    enableServices(){},setConfig(c){for(const [k,v]of Object.entries(c?.targeting||{}))v===null?service.clearTargeting(k):service.setTargeting(k,v)},display:id=>log.displays.push(typeof id==='string'?id:id.getSlotElementId()),
    sizeMapping(){const rows=[];return{addSize(v,s){rows.push([v,s]);return this;},build:()=>rows};},
    defineSlot:makeSlot,defineOutOfPageSlot:(path,id)=>makeSlot(path,[[1,1]],String(id)),
    destroySlots(slots){for(const slot of slots||[]){log.destroyed.push(slot);const i=log.slots.indexOf(slot);if(i>=0)log.slots.splice(i,1);}return true;},
    enums:{OutOfPageFormat:{INTERSTITIAL:5,BOTTOM_ANCHOR:3,TOP_ANCHOR:2}}};
  window.__tcfapi=(command,version,callback)=>{if(command==='addEventListener')log.cmp.push(callback);else if(command==='getTCData')callback({cmpStatus:'loading'},false);};
  window.__emitCmp=(data,success=true)=>{for(const fn of log.cmp.slice())fn(data,success);};
  window.__emitGpt=emit;
  window.pbjs={que:{push(){log.forbidden.push('que');}},requestBids(){log.forbidden.push('requestBids');},
    setConfig(){log.forbidden.push('setConfig');},onEvent(){log.forbidden.push('onEvent');},getUserIdsAsync(){log.forbidden.push('userIds');}};
  window.__publisherPb=window.pbjs;window.__originalCmp=window.__tcfapi;
})();"""

DECIDED = {"gdprApplies": True, "cmpStatus": "loaded", "eventStatus": "useractioncomplete",
           "tcString": "synthetic-reject", "purpose": {"consents": {"1": False, "3": False, "4": False}},
           "vendor": {"consents": {"755": False}}}


def require(ok, msg):
    if not ok:
        raise AssertionError(msg)


def advance(page, ms):
    page.wait_for_timeout(33)
    page.clock.run_for(ms)
    page.wait_for_timeout(30)
    page.clock.run_for(150)


def initial(ctx, source, mode, slots, result):
    page = ctx.new_page()
    errors=[]
    url='https://offline.invalid/?adTest=alo-check'+('&adsDebug=1' if mode=='debug' else '')
    def route(r):
        if r.request.url==url and r.request.is_navigation_request() and r.request.frame==page.main_frame:
            r.fulfill(content_type="text/html",body=html(slots))
        else:
            result["networkAttempts"] += 1
            r.abort()
    ctx.route("**/*",route)
    if hasattr(ctx,"route_web_socket"):
        def reject(ws):
            result["networkAttempts"]+=1
            ws.close()
        ctx.route_web_socket("**/*",reject)
    page.on('pageerror',lambda exc:errors.append(str(exc)[:150]))
    page.goto(url,wait_until="domcontentloaded",timeout=5000)
    result['preWidths']=page.evaluate("()=>Object.fromEntries([...document.querySelectorAll('.wrapperAd')].map(n=>[n.id,n.getBoundingClientRect().width]))")
    page.clock.install()
    page.add_script_tag(content=STUB)
    page.evaluate('v=>window.__mode=v',mode)
    tag_values={'array':{'articleTags':[' A ','','B'],'ads_lazy':'ignored','ads_viewability':'ignored','ads_debug':True},'string':{'articleTags':' A , B , '},
                'tags':{'tags':[' A ','B']},'debug':{'articleTags':['A','B']}}
    keywords=dict(category='Sport',subcategory='Fudbal',pageType='article',articleId=123,**tag_values.get(mode,{'articleTags':['A','B']}))
    page.add_script_tag(content="let adsKeywords="+json.dumps(keywords)+";window.adsKeywords={category:'WRONG'};")
    page.add_script_tag(content=source)
    advance(page,750)
    require(page.evaluate('__fixture.wire.length===0'),"Request before CMP decision")
    page.evaluate('tc=>__emitCmp(tc)',DECIDED)
    advance(page,1700)
    require(not errors,"JavaScript error "+str(errors[:3]))
    return page


def rows(page):
    return page.evaluate("""() => __fixture.wire.map(({slot,...row})=>
                            ({...row, mapping:slot.mapping, sizes:slot.sizes}))""")


def clean(page, result):
    require(result['networkAttempts']==0,'Attempted network access')
    require(page.evaluate('window.__originalCmp===window.__tcfapi'), 'CMP API changed by script')
    require(page.evaluate('pbjs===__publisherPb&&!__fixture.forbidden.length'),'Prebid used or overwritten')
    require(page.evaluate('!__fixture.errors.length'),'Runtime error '+str(page.evaluate('__fixture.errors.slice(0,2)')))


def threshold(ctx,source,result):
    page=initial(ctx,source,'banner',('P1',),result)
    require(len(rows(page))==1,'P1 missing')
    def set_pct(pct):
        page.evaluate("""p=>{const el=document.getElementById('P1');
            scrollTo(0,el.getBoundingClientRect().top+scrollY+Math.round(el.getBoundingClientRect().height*(100-p)/100));
            __emitGpt('slotVisibilityChanged',{slot:__fixture.slots[0],inViewPercentage:p});}""",pct)
    set_pct(59);advance(page,40000)
    result['callsAt59']=len(rows(page))
    require(result['callsAt59']==1,'Refreshed below 60%')
    set_pct(60);advance(page,36000)
    result['callsAt60']=len(rows(page))
    require(result['callsAt60']==2,'Expected refresh at 60%')
    clean(page,result)


LAYOUT='flex'
def markup(dom,copy='active',inline=''):
    cls='wrapperAd lazyAd' if dom in BTF else 'wrapperAd'
    role='box' if dom!='Adhesion' else 'sticky'
    return f'<div data-dom="{dom}" data-copy="{copy}" class="{role}" style="{inline}"><div id="{dom}" class="{cls}"></div></div>'

def html(slots):
    css='body{margin:0} iframe{border:none;display:block} .track{height:1800px}'
    if LAYOUT=='flex':css+='.box{display:flex;align-items:center;justify-content:center}'
    elif LAYOUT=='refresh':css+='.box{display:flex;align-items:center;justify-content:center;width:33%}body{display:flex;justify-content:space-around;align-items:flex-start}'
    body=['<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style></head><body>']
    for dom in slots:
        if dom==SPECIAL and LAYOUT in ('block','flex'):body.append('<div class="track"></div>')
        body.append(markup(dom))
    if LAYOUT!='refresh':body.append('<div class="track"></div>')
    return ''.join(body)+'</body></html>'

def canonical(mapping):
    def key(x):return 'fluid' if x=='fluid' or x==['fluid'] else str(x[0])+'x'+str(x[1])
    return sorted((vp,sorted(key(s) for s in sizes)) for vp,sizes in mapping)

def check_initial(row,w,allow_copy=False):
    dom=row.get("logical") or row["nativeId"]
    require(dom in UNITS,f'Unexpected div {dom}')
    require(allow_copy or row["nativeId"]==dom,dom+" incorrect native ID")
    require(row["copy"]=="active",dom+" used wrong host")
    require(row["path"]==path(dom),dom+" wrong path "+row["path"])
    require(equivalent(dom,row["mapping"]),dom+" mapping differs from GPT "+str(row['mapping']))
    require(row["targeting"].get('position')==[dom],dom+" incorrect position")
    require(row["targeting"].get("refresh_count")==["0"],dom+" incorrect initial refresh_count")
    require(row["targeting"].get('refresh_bucket')==['initial'],dom+' initial refresh bucket')
    require(not any(k.startswith(('hb_','aq_bidder','aq_bid_count','aq_timed_out')) for k in row['targeting']),dom+' auction metadata in AdX')
    require(row['beforeWidth']>0,dom+" zero-width request")
    require([1,1] not in row['sizes'],dom+" unexpected 1x1")
    require(bool(active(dom,w)),dom+" no active sizes")
    require(row['size'] is None or row['size'] in active(dom,w),dom+" wrong size")
    for k,v in KEYWORDS.items():
        require(row["page"].get(k)==v,dom+" missing/incorrect "+k+": "+str(row["page"].get(k)))

def below_fold(page,distance):
    page.evaluate("""distance=>{const el=document.getElementById('Billboard_2');
       window.scrollTo(0,el.getBoundingClientRect().top+scrollY-innerHeight-distance)}""",distance)
    advance(page,420)

def inventory(ctx,source,result):
    w=result['width']
    expected=[d for d in SLOTS if active(d,w)]
    initial_set=[d for d in ATF if active(d,w)]
    result.update(expected=expected,expectedATF=initial_set)
    page=initial(ctx,source,'wide',SLOTS,result)
    if LAYOUT=='flex':
        require(all(result['preWidths'][d]==0 for d in SLOTS if d!='Adhesion'),'Expected zero-width flex simulation')
    result['initialATF']=[r['nativeId']for r in rows(page)]
    require(Counter(result['initialATF'])==Counter(initial_set),'Wrong ATF set '+str(result['initialATF']))
    below_fold(page,520)
    require(len(rows(page))==len(initial_set),'Premature lazy request beyond 500px')
    below_fold(page,480)
    require(sum(r['nativeId']==SPECIAL for r in rows(page))==1,'Billboard_2 not loaded within 500px')
    for _ in range(30):
        finished=page.evaluate("""() => {if(scrollY+innerHeight>=document.documentElement.scrollHeight-2)return true;
            scrollBy(0,700);return false;}""")
        advance(page,210)
        if finished:break
    wire=rows(page)
    result['calls']=[r['nativeId']for r in wire]
    require(Counter(result['calls'])==Counter(expected),'Missing/duplicate slots '+str(result['calls']))
    result['sizes']={r['nativeId']:r['size']for r in wire}
    for row in wire:check_initial(row,w)
    if w>=1201:
        wanted=[160,600]
        require(all(result['sizes'][d]==wanted for d in BRANDING),'Wrong desktop Branding sizes')
    else:
        require(all(d not in result['sizes'] for d in BRANDING),'Unexpected narrow Branding request')
    result['overflow']=page.evaluate("document.documentElement.scrollWidth-innerWidth")
    require(result['overflow']==0,'Horizontal overflow in simulated layout')
    clean(page,result)

def refresh(ctx,source,mode,result):
    w=result['width']
    selected=('Adhesion',*BRANDING,'InText_2')
    page=initial(ctx,source,mode,selected,result)
    first=rows(page)
    result['requests']=[r['nativeId'] for r in first]
    require(Counter(result['requests'])==Counter(selected),'Bad initial set '+str(result['requests']))
    for r in first:check_initial(r,w)
    result['sizes']={r['nativeId']:r['size']for r in first}
    expect={'wide':[160,600],'pixel':[2,1],'banner':[120,600],'empty':None}[mode]
    require(all(result['sizes'][d]==expect for d in BRANDING),'Unexpected simulated Branding creative')
    page.evaluate("dispatchEvent(new Event('pxAdClosed'))")
    advance(page,450)
    require(page.evaluate("!__fixture.slots.some(s=>s.path.endsWith('/Sticky'))"),"Sticky retained after close")
    result['rects']=page.evaluate("""()=> __fixture.slots.map(s=>{const rect=document.getElementById(s.id).getBoundingClientRect();
          return [s.id,rect.left,rect.right,rect.top,rect.bottom]})""")
    require(all(left>=0 and right<=w and top>=0 and bottom<=1200 for _,left,right,top,bottom in result['rects']),"Test ad outside viewport")
    page.evaluate("""() => {for(const slot of __fixture.slots)__emitGpt('slotVisibilityChanged',{slot,inViewPercentage:100})}""")
    advance(page,98000)
    wire=rows(page)
    result['counts']=dict(Counter(r['nativeId']for r in wire))
    result['observationMs']=98000
    require(result['counts']['Adhesion']==1,'Sticky refreshed after close')
    for dom in (*BRANDING,'InText_2'):
        control=[r for r in wire if r['nativeId']==dom]
        expected_count=1 if dom in BRANDING else 4
        require(len(control)==expected_count,dom+' unexpected refresh count '+str(len(control)))
        require(all(r['targeting'].get('refresh_bucket')==[legacy_bucket(i)] for i,r in enumerate(control)),dom+' incorrect refresh bucket')
        require(all(b["at"]-a["at"]>=30000 for a,b in zip(control,control[1:])),dom+' refreshed below 30s')
        require(all(r['targeting'].get('refresh_count')==[str(i)] for i,r in enumerate(control)),dom+' incorrect refresh_count')
        require(all(r['targeting'].get('position')==[dom] for r in control),dom+' incorrect refresh position')
        require(all(r['path']==path(dom) for r in control),dom+' incorrect refresh path')
    clean(page,result)

def sticky_lifecycle(ctx,source,result):
    page=initial(ctx,source,'banner',('Adhesion','P1'),result)
    slot_rows=lambda: [r for r in rows(page) if r['nativeId']=='Adhesion']
    first=slot_rows()
    require(len(first)==1,'Sticky initial missing or duplicate')
    check_initial(first[0],result['width'])
    require(page.evaluate("document.querySelectorAll('#Adhesion.ad-loaded').length===1"),'Sticky initially hidden')
    close_rect=page.evaluate("""()=>{
        const b=document.getElementById('close_sticky_ad');
        if(!b) return null;
        const r=b.getBoundingClientRect();
        return [r.x,r.y,r.right,r.bottom,r.width,r.height];
    }""")
    result['closeRect']=close_rect
    require(close_rect and close_rect[0]>=0 and close_rect[1]>=0 and close_rect[2]<=result['width']
            and close_rect[3]<=1200 and min(close_rect[4:])>=20, 'Sticky close button missing or off-screen')
    page.evaluate("""() => {for(const slot of __fixture.slots)__emitGpt('slotVisibilityChanged',{slot,inViewPercentage:100})}""")
    advance(page,34000)
    after=slot_rows()
    result['activeCount']=len(after)
    require(len(after)==2,'Sticky did not refresh in 34s')
    result['intervalMs']=after[1]['at']-after[0]['at']
    require(result['intervalMs']>=30000 and after[1]['targeting'].get('refresh_count')==['1'],'Sticky refreshed prematurely or incorrect counter')
    require(after[1]['path']==path('Adhesion') and after[1]['targeting'].get('position')==['Adhesion'],'Sticky lost GAM binding')
    page.evaluate("document.getElementById('close_sticky_ad').click()")
    advance(page,38000)
    result['closedCount']=len(slot_rows())
    require(result['closedCount']==2,'Sticky refreshed after button click')
    require(page.evaluate("!document.querySelector('#Adhesion.ad-loaded')"),'Sticky reappeared after button click')
    clean(page,result)

def hidden_late(ctx,source,result):
    w=result['width']
    page=initial(ctx,source,'banner',('P1',),result)
    page.evaluate("""s=>document.body.insertAdjacentHTML('afterbegin',s)""",markup('InText_2','hidden','display:none;'))
    advance(page,750)
    require(len(rows(page))==1,'Hidden copy requested')
    page.evaluate("""s=>document.body.insertAdjacentHTML('afterbegin',s)""",markup('InText_2'))
    advance(page,850)
    page.evaluate("dispatchEvent(new Event('resize'))")
    advance(page,600)
    wire=rows(page)
    result['calls']=[r['path']for r in wire]
    require(Counter(result['calls'])==Counter([path('P1'),path('InText_2')]),'Bad late/duplicate handling')
    for row in wire:check_initial(row,w,True)
    clean(page,result)

def billboard(ctx,source,result):
    slots=('Billboard','Billboard_2')
    page=initial(ctx,source,'banner',slots,result)
    wire=rows(page)
    require(Counter(r['nativeId']for r in wire)==Counter(slots),'Billboards initial set incorrect')
    for r in wire:check_initial(r,result['width'])
    page.evaluate("""() => {for(const slot of __fixture.slots)__emitGpt('slotVisibilityChanged',{slot,inViewPercentage:100})}""")
    advance(page,21500)
    require(len(rows(page))==2,'Unexpected 20 second refresh')
    advance(page,171000)
    wire=rows(page)
    result['intervals']={}
    result['buckets']={}
    for dom in slots:
        control=[r for r in wire if r['nativeId']==dom]
        intervals=[b["at"]-a["at"] for a,b in zip(control,control[1:])]
        buckets=[r['targeting'].get('refresh_bucket')for r in control]
        result['intervals'][dom]=intervals
        result['buckets'][dom]=buckets
        result['requestedBuckets']=[[expected_bucket(i)]for i in range(len(control))]
        result['matchesRequestedBuckets']=buckets==result['requestedBuckets']
        require(len(control)==7,dom+' expected 7 total calls in ~195 seconds')
        require(all(30000<=gap<35000 for gap in intervals),dom+' unexpected refresh interval '+str(intervals))
        require(buckets==[[legacy_bucket(i)] for i in range(len(control))],dom+' incorrect legacy bucket')
        require(all(r['targeting'].get('refresh_count')==[str(i)] and r['targeting'].get('position')==[dom]for i,r in enumerate(control)),dom+' incorrect targeting')
    clean(page,result)

def targeting(ctx,source,result):
    mode=result["case"]
    page=initial(ctx,source,mode,('P1',),result)
    wire=rows(page)
    require(len(wire)==1,'Page targeting control missing P1')
    check_initial(wire[0],result['width'])
    expected=dict(KEYWORDS,articleTags=['A','B'])
    actual=wire[0]['page']
    result['expectedPage']=expected
    result['actualPage']=actual
    absent=['tags','ads_lazy','ads_viewability','ads_debug']
    result['differentKeys']=[k for k,v in expected.items() if actual.get(k)!=v]+[k for k in absent if k in actual]
    clean(page,result)
    result['matchesRequestedPage']=not result['differentKeys']
    require(result['matchesRequestedPage'],'ALO page targeting differences: '+str(result['differentKeys']))

def main():
    global LAYOUT,COMPAT
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('directory',type=Path)
    ap.add_argument('--json',type=Path)
    ap.add_argument('--file',choices=['ads.js','ads.min.js'])
    ap.add_argument('--group',choices=['block','flex','additional','targeting'])
    ap.add_argument('--compat',action='store_true',help='Verify ALO QA v2 targeting without an r prefix')
    args=ap.parse_args()
    COMPAT=args.compat
    files=[args.file] if args.file else ["ads.js","ads.min.js"]
    report={'profile':'ALO QA v2, Tessera refresh labels and separate article tags', 'scope':'Alo.rs synthetic HTML, offline GPT/CMP, no live GAM','sourceSha256':SOURCE_SHA256,'originalSeconds':ORIGINAL_SECONDS,'expectedSeconds':EFFECTIVE_SECONDS,'files':{},'cases':[]}
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get("CHROMIUM_PATH") or None,
                                  args=["--disable-dev-shm-usage","--disable-gpu"])
        report["chromium"]=browser.version
        cases=[(kind,w) for kind in ('flex','block') for w in WIDTHS]+[(m,w)for m in ('wide','pixel','banner','empty')for w in (1201,1920)]+[('threshold',1366)]+[('hidden',w) for w in (390,768,1366)]+[('sticky',w) for w in (390,1920)]+[('billboard',w)for w in (390,1366)]
        if args.group in (None,'targeting'):cases.extend((mode,1366)for mode in ('array','string','tags','debug'))
        if args.group:
            cases=[(k,w)for k,w in cases if (k if k in ('flex','block')else 'targeting' if k in ('array','string','tags','debug')else 'additional')==args.group]
        for name in files:
            raw=(args.directory/name).read_bytes()
            report["files"][name]=hashlib.sha256(raw).hexdigest()
            source=raw.decode('utf8')
            for mode,width in cases:
                r=dict(file=name,case=mode,width=width,networkAttempts=0,passed=False)
                LAYOUT='block' if mode=='block' else 'billboard' if mode=='billboard' else 'refresh' if mode in ('wide','banner','pixel','empty') else 'flex'
                ctx=browser.new_context(offline=True,service_workers='block',viewport={'width':width,'height':1200})
                try:
                    if mode in ('flex','block'):inventory(ctx,source,r)
                    elif mode=='threshold':threshold(ctx,source,r)
                    elif mode=='hidden':hidden_late(ctx,source,r)
                    elif mode=='sticky':sticky_lifecycle(ctx,source,r)
                    elif mode=='billboard':billboard(ctx,source,r)
                    elif mode in ('array','string','tags','debug'):targeting(ctx,source,r)
                    else:refresh(ctx,source,mode,r)
                    r['passed']=True
                except Exception as exc:
                    r['error']=str(exc)[:1400]
                finally:ctx.close()
                report['cases'].append(r)
                print(name,mode,width,'PASS' if r['passed'] else 'FAIL '+r['error'][:260],flush=True)
        browser.close()
    passed=sum(r['passed']for r in report['cases'])
    total=len(report['cases'])
    inventory_cases=[r for r in report['cases'] if r['case'] in ('block','flex')]
    report.update(passed=passed,total=total,expected=sum(len(r['expected'])for r in inventory_cases),received=sum(len(r.get('calls',[]))for r in inventory_cases))
    print(f"{passed}/{total} scenarios passed, inventory calls {report['received']}/{report['expected']}")
    comparisons=[r for r in report['cases'] if 'matchesRequestedPage' in r or 'matchesRequestedBuckets' in r]
    report['targetingComparisons']=len(comparisons)
    report['matchingRequestedTargeting']=sum(int(r.get('matchesRequestedPage',r.get('matchesRequestedBuckets',False))) for r in comparisons)
    if comparisons:print(str(report['matchingRequestedTargeting'])+'/'+str(len(comparisons))+' requested targeting comparisons match ('+report['profile']+')')
    if args.json:args.json.write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding="utf8")
    return int(passed!=total)

if __name__=='__main__':
    raise SystemExit(main())
