"""Offline regression tests for Nportal.rs generated ads.js and ads.min.js.

Derived from the supplied Nportal GPT mapping. The source wrapper is neither
evaluated nor required. Uses Chromium offline with synthetic GPT and CMP.
Run: python -B verify_nportal.py /path/to/unzipped/release --json result.json
Set CHROMIUM_PATH if Chromium is not installed by Playwright.
"""
import argparse
import hashlib
import json
import os
from collections import Counter
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = "/34670701/nportal.rs/"
SPECIAL = "In_Text_2"
WIDTHS = (390, 468, 469, 1023, 1024, 1366, 1599, 1600, 1920)
ATF = ("Adhesion", "Billboard", "P1", "In_Text_1")
BTF = (SPECIAL, "In_Text_3", "P2", "P3", "P4", "P5", "P6", "P7")
SLOTS = ATF + BTF
PATHS = {dom: ROOT+("Sticky" if dom=="Adhesion" else dom) for dom in SLOTS}
POSITIONS = {dom: dom.replace("In_Text", "InText") for dom in SLOTS}
KEYWORDS = {"category":["Sport"], "subcategory":["Fudbal"], "pageType":["article"],
            "articleId":["123"], "articleTags":["A,B"], "adTest":["nportal-check"]}

# Extracted from googletag.sizeMapping in the supplied script. Bidder maps are ignored.
MAPS = {
    "Sticky": [
        [[1600,0],[[728,90],[970,90],[980,90],[1000,100],[750,100],[750,200]]],
        [[1024,0],[[728,90],[750,100]]],
        [[469,0],[[468,60]]],
        [[0,0],[[300,50],[320,50],[300,100],[320,100],[300,75],[320,80]]],
    ],
    "Billboard": [
        [[1024,0],[[728,90],[970,66],[950,90],[970,90],[980,90],[1000,100],[750,100],[750,200],[750,250],[980,120],[930,180],[970,250],[980,240],[980,250],[990,250],[1060,250]]],
        [[469,0],[[468,60]]],
        [[0,0],[[300,50],[300,75],[320,80],[320,50],[300,100],[320,100]]],
    ],
    "P": [
        [[1024,0],[[728,90],[970,66],[950,90],[970,90],[980,90],[1000,100],[750,100],[750,200],[750,250],[980,120],[930,180],[970,250],[980,240],[980,250],[990,250],[1060,250],[580,280],[250,250],[300,250],[320,250],[320,240],[336,280]]],
        [[469,0],[[468,60],[250,250],[300,250],[336,280],[320,250],[320,240]]],
        [[0,0],[[250,250],[300,250],[336,280],[320,250],[320,240]]],
    ],
    "In_Text": [
        [[1024,0],[[728,90],[970,250],[750,100],[750,200],[750,250],[580,280],[250,250],[300,250],[320,250],[320,240],[336,280]]],
        [[469,0],[[468,60],[250,250],[300,250],[320,250],[320,240],[336,280]]],
        [[0,0],[[300,50],[300,75],[320,80],[320,50],[300,100],[320,100],[250,250],[300,250],[320,250],[320,240],[336,280]]],
    ],
    "In_Text_2": [
        [[1024,0],[[1,1],[728,90],[970,250],[750,100],[750,200],[750,250],[580,280],[250,250],[300,250],[320,250],[320,240],[336,280]]],
        [[469,0],[[1,1],[468,60],[250,250],[300,250],[320,250],[320,240],[336,280]]],
        [[0,0],[[1,1],[300,50],[300,75],[320,80],[320,50],[300,100],[320,100],[250,250],[300,250],[320,250],[320,240],[336,280]]],
    ],
}

def map_for(dom):
    if dom=="Adhesion":
        return MAPS["Sticky"]
    if dom.startswith("P"):
        return MAPS["P"]
    if dom.startswith("In_Text") and dom!=SPECIAL:
        return MAPS["In_Text"]
    return MAPS[dom]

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
        const special=slot.path.endsWith('/In_Text_2');
        const wanted=special&&window.__mode==='pixel'?[1,1]:[300,250];
        const size=sizes.find(s=>s[0]===wanted[0]&&s[1]===wanted[1])||sizes[0]||[0,0];
        const empty=special&&window.__mode==='empty';
        log.wire.push({size:empty?null:size, path:slot.getAdUnitPath(),nativeId:slot.getSlotElementId(),slot,copy:host?.closest('[data-copy]')?.dataset.copy||null,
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
    enableServices(){},setConfig(){},display:id=>log.displays.push(typeof id==='string'?id:id.getSlotElementId()),
    sizeMapping(){const rows=[];return{addSize(v,s){rows.push([v,s]);return this;},build:()=>rows};},
    defineSlot:makeSlot,defineOutOfPageSlot:(path,id)=>makeSlot(path,[[1,1]],String(id)),
    destroySlots(slots){for(const slot of slots||[]){log.destroyed.push(slot);const i=log.slots.indexOf(slot);if(i>=0)log.slots.splice(i,1);}return true;},
    enums:{OutOfPageFormat:{INTERSTITIAL:5,BOTTOM_ANCHOR:3,TOP_ANCHOR:2}}};
  window.__tcfapi=(command,version,callback)=>{if(command==='addEventListener')log.cmp.push(callback);else if(command==='getTCData')callback({cmpStatus:'loading'},false);};
  window.__emitCmp=(data,success=true)=>{for(const fn of log.cmp.slice())fn(data,success);};
  window.__emitGpt=emit;
  window.pbjs={que:{push(){log.forbidden.push('que');}},requestBids(){log.forbidden.push('requestBids');},
    setConfig(){log.forbidden.push('setConfig');},onEvent(){log.forbidden.push('onEvent');},getUserIdsAsync(){log.forbidden.push('userIds');}};
  window.__publisherPb=window.pbjs;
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


def html(slots):
    body = ['<!DOCTYPE html><html><head><style>body{margin:0}</style></head><body>']
    for dom in slots:
        if dom == SPECIAL:
            body.append('<div style="height:2100px"></div>')
        cls = 'wrapperAd lazyAd' if dom in BTF else 'wrapperAd'
        body.append(f'<div data-copy="active"><div id="{dom}" class="{cls}"></div></div>')
    return ''.join(body)+'<div style="height:1800px"></div></body></html>'


def initial(ctx, source, mode, slots, result):
    page = ctx.new_page()
    errors=[]
    url='https://offline.invalid/?adTest=nportal-check'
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
    page.clock.install()
    page.add_script_tag(content=STUB)
    page.evaluate('v=>window.__mode=v',mode)
    page.add_script_tag(content="""let adsKeywords={category:'Sport',subcategory:'Fudbal',pageType:'article',
        articleId:123,articleTags:['A','B']};window.adsKeywords={category:'WRONG'};""")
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
    require(page.evaluate('pbjs===__publisherPb&&!__fixture.forbidden.length'),'Prebid used or overwritten')
    require(page.evaluate('!__fixture.errors.length'),'Runtime error '+str(page.evaluate('__fixture.errors.slice(0,2)')))


def canonical(mapping):
    return sorted((vp,sorted(sizes)) for vp,sizes in mapping)


def check_initial(row):
    dom=row["nativeId"]
    require(dom in SLOTS,f"Unexpected div {dom}")
    require(row["copy"]=="active",dom+" used wrong host")
    require(row["path"]==PATHS[dom],dom+" wrong path "+row["path"])
    require(canonical(row["mapping"])==canonical(map_for(dom)),dom+" mapping differs from publisher GPT")
    require(row["targeting"].get('position')==[POSITIONS[dom]],dom+" incorrect position")
    require(row["targeting"].get("refresh_count")==["0"],dom+" incorrect initial refresh_count")
    for k,v in KEYWORDS.items():
        require(row["page"].get(k)==v,dom+" missing/incorrect "+k+": "+str(row["page"].get(k)))
    if dom==SPECIAL:
        require([1,1] in row['sizes'], "No 1x1 in defineSlot for In_Text_2")
        require(all([1,1] in sizes for vp,sizes in row['mapping']),"Missing 1x1 at a breakpoint")


def below_fold(page, distance):
    page.evaluate("""distance=>{const el=document.getElementById('In_Text_2');
       window.scrollTo(0,el.getBoundingClientRect().top+scrollY-innerHeight-distance)}""",distance)
    advance(page,580)


def inventory(ctx, source, result):
    page=initial(ctx,source,'pixel',SLOTS,result)
    first=rows(page)
    result['initialATF']=[r['nativeId'] for r in first]
    require(Counter(result['initialATF'])==Counter(ATF),'Wrong ATF set '+str(result['initialATF']))
    below_fold(page,370)
    require(len(rows(page))==4,'Premature lazy request beyond 350 px')
    below_fold(page,330)
    require(sum(r["nativeId"]==SPECIAL for r in rows(page))==1,'In_Text_2 not loaded within 350 px')
    for _ in range(20):
        finished=page.evaluate("""() => {if(scrollY+innerHeight>=document.documentElement.scrollHeight-2)return true;
            scrollBy(0,560);return false;}""")
        advance(page,230)
        if finished:
            break
    wire=rows(page)
    result["slotCalls"]=len(wire)
    require(Counter(r["nativeId"]for r in wire)==Counter(SLOTS),
            'Missing/duplicate slots '+str([r["nativeId"]for r in wire]))
    for row in wire:
        check_initial(row)
    special=next(row for row in wire if row["nativeId"]==SPECIAL)
    result['specialSize']=special['size']
    require(special['size']==[1,1],"1x1 not served in the simulated GPT")
    require(page.evaluate("""() => {const f=document.querySelector('#In_Text_2 iframe[data-synthetic-creative]');
       const rect=f?.getBoundingClientRect();return rect?.width===1 && rect.height===1}"""),
        "Simulated 1x1 resized or absent")
    clean(page,result)


def sustained(ctx,source,mode,result):
    page=initial(ctx,source,mode,("Adhesion",SPECIAL,"In_Text_3"),result)
    require([r['nativeId'] for r in rows(page)]==["Adhesion"],"Sticky missing or BTF premature")
    page.evaluate("dispatchEvent(new Event('pxAdClosed'))")
    advance(page,450)
    require(page.evaluate("!__fixture.slots.some(s=>s.path.endsWith('/Sticky'))"),"Sticky retained after close")
    page.evaluate("""() => {const el=document.getElementById('In_Text_2');
       window.scrollTo(0,scrollY+el.getBoundingClientRect().top-50)}""")
    advance(page,1250)
    wire=rows(page)
    require(Counter(r['nativeId']for r in wire)==Counter(["Adhesion",SPECIAL,"In_Text_3"]),"Bad initial set")
    for r in wire:check_initial(r)
    special=next(r for r in wire if r['nativeId']==SPECIAL)
    result['specialSize']=special['size']
    require(special['size']=={'pixel':[1,1],'banner':[300,250],'empty':None}[mode],'Unexpected special creative')
    require(page.evaluate("""() => __fixture.slots.every(s=>{const rect=document.getElementById(s.id).getBoundingClientRect();
         return rect.top>=0&&rect.bottom<=innerHeight})"""),"Fixture outside viewport")
    page.evaluate("""() => {for(const slot of __fixture.slots)__emitGpt('slotVisibilityChanged',{slot,inViewPercentage:100})}""")
    advance(page,98000)
    wire=rows(page)
    result["specialCalls"]=sum(r["nativeId"]==SPECIAL for r in wire)
    control=[r for r in wire if r["nativeId"]=="In_Text_3"]
    result["controlCalls"]=len(control)
    result['observationMs']=98000
    require(result["specialCalls"]==1,"In_Text_2 refreshed in mode "+mode)
    require(sum(r["nativeId"]=="Adhesion"for r in wire)==1,"Sticky requested after close")
    require(len(control)>=3,"Positive control did not refresh")
    require(all(b["at"]-a["at"]>=30000 for a,b in zip(control,control[1:])), "Control refresh under 30 s")
    page.evaluate("scrollTo(0,0)");advance(page,600)
    page.evaluate("document.getElementById('In_Text_2').scrollIntoView({block:'center'})");advance(page,1300)
    require(sum(r["nativeId"]==SPECIAL for r in rows(page))==1,"In_Text_2 repeated on re-entry")
    clean(page,result)


def threshold(ctx,source,result):
    page=initial(ctx,source,'banner',('P1',),result)
    require(len(rows(page))==1,'P1 missing')
    def set_pct(pct):
        page.evaluate("""p=>{const el=document.getElementById('P1');
            scrollTo(0,el.getBoundingClientRect().top+scrollY+Math.round(el.getBoundingClientRect().height*(100-p)/100));
            __emitGpt('slotVisibilityChanged',{slot:__fixture.slots[0],inViewPercentage:p});}""",pct)
    set_pct(69);advance(page,40000)
    result['callsAt69']=len(rows(page))
    require(result['callsAt69']==1,'Refreshed below 70%')
    set_pct(70);advance(page,36000)
    result['callsAt70']=len(rows(page))
    require(result['callsAt70']==2,'Expected refresh at 70%')
    clean(page,result)


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('directory',type=Path)
    ap.add_argument('--json',type=Path)
    ap.add_argument('--file',choices=['ads.js','ads.min.js'],help='Optional single-file check')
    args=ap.parse_args()
    files=[args.file] if args.file else ["ads.js","ads.min.js"]
    report={'scope':'Nportal synthetic HTML, offline GPT/CMP, no live GAM','files':{},'cases':[]}
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get("CHROMIUM_PATH") or None,
                                  args=["--disable-dev-shm-usage","--disable-gpu"])
        report["chromium"]=browser.version
        cases=[('inventory',w) for w in WIDTHS]+[(m,w)for m in ('pixel','banner','empty')for w in (390,768,1366)]+[('threshold',1366)]
        for name in files:
            raw=(args.directory/name).read_bytes()
            report["files"][name]=hashlib.sha256(raw).hexdigest()
            source=raw.decode('utf8')
            for mode,width in cases:
                r=dict(file=name,case=mode,width=width,networkAttempts=0,passed=False)
                ctx=browser.new_context(offline=True,service_workers='block',viewport={'width':width,'height':950})
                try:
                    if mode=='inventory':inventory(ctx,source,r)
                    elif mode=='threshold':threshold(ctx,source,r)
                    else:sustained(ctx,source,mode,r)
                    r['passed']=True
                except Exception as exc:
                    r['error']=str(exc)[:900]
                finally:
                    ctx.close()
                report['cases'].append(r)
                print(name,mode,width,'PASS' if r['passed'] else 'FAIL '+r['error'][:180],flush=True)
        browser.close()
    passed=sum(r['passed']for r in report['cases'])
    total=len(report['cases'])
    report.update(passed=passed,total=total)
    print(f"{passed}/{total} scenarios passed")
    if args.json:
        args.json.write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding="utf8")
    return int(passed!=total)

if __name__=='__main__':
    raise SystemExit(main())
