"""Offline follow-up to verify_novosti.py for zero-width slots that change state."""
import argparse
import hashlib
import json
import os
from pathlib import Path
from verify_novosti import sync_playwright, STUB, DECIDED, HEAD, markup, UNITS

def run(browser, content):
    context=browser.new_context(offline=True, service_workers="block",viewport={"width":390,"height":950})
    attempts,issues=[],[]
    context.route("**/*",lambda route:(attempts.append(route.request.url),route.abort()))
    page=context.new_page()
    page.on("pageerror",lambda exc:issues.append(str(exc)[:200]))
    def advance(ms):
        page.wait_for_timeout(65)
        page.clock.run_for(ms)
        page.wait_for_timeout(35)
        page.clock.run_for(100)
    def req(name):
        return page.evaluate("path=>__fixture.wire.filter(x=>x.path===path).map(x=>x.copy)",UNITS[name]['gam_path'])
    def check(ok,message):
        if not ok:
            issues.append(message)
    def resize(width):
        page.set_viewport_size({"width":width,"height":950})
        page.evaluate("window.dispatchEvent(new Event('resize'))")
        advance(1050)
    try:
        page.set_content(HEAD+markup("P1")+'<div hidden id="later"></div></body></html>')
        page.clock.install()
        page.add_script_tag(content=STUB)
        page.add_script_tag(content="let adsKeywords={category:'Sport',pageType:'article',articleId:123};")
        page.add_script_tag(content=content)
        page.evaluate("__emitCmp({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'})")
        advance(10000)
        check(page.evaluate("__fixture.wire.length===0"), "request during open CMP or after timeout")
        page.evaluate('data=>__emitCmp(data)',DECIDED)
        advance(1200)
        check(req("P1")==["mobile"],"initial mobile P1")
        page.evaluate("""path=>{
            window.first=__fixture.wire.find(r=>r.path===path)?.slot;
            window.original=first && document.getElementById(first.getSlotElementId())?.querySelector("iframe");
        }""",UNITS["P1"]["gam_path"])
        resize(1366)
        check(req("P1")==["mobile","rail"],"desktop transition")
        check(page.evaluate("!!original && !original.isConnected && __fixture.destroyed.includes(first)"),"old frame or slot not retired")
        page.evaluate("""()=>{if(first){
          __emitGpt('slotRenderEnded',{slot:first,isEmpty:true,size:null});
          __emitGpt('slotVisibilityChanged',{slot:first,inViewPercentage:0});
        }}""")
        advance(300)
        check(req("P1")==["mobile","rail"],"stale GPT event caused a request")
        resize(992)
        check(req("P1")==["mobile","rail"],"hidden copies requested at 992")
        check(page.evaluate("path=>!__fixture.slots.some(s=>s.path===path)",UNITS["P1"]["gam_path"]),"stale hidden slot at 992")
        resize(390)
        check(req("P1")==["mobile","rail","mobile"],"return to mobile")
        page.evaluate("html=>document.querySelector('#later').insertAdjacentHTML('beforeend',html)",markup("Citulje_P1"))
        advance(620)
        check(not req("Citulje_P1"),"late hidden obituary requested")
        page.evaluate("document.querySelector('#later').hidden=false")
        advance(1200)
        page.evaluate("document.querySelector('#Citulje_P1').scrollIntoView({block:'center'})")
        advance(1100)
        check(req("Citulje_P1")==["shown"],"late visible obituary missing or duplicated")
        page.evaluate("""path=>{
          const slot=__fixture.slots.find(s=>s.path===path);
          if(slot){
            document.getElementById(slot.getSlotElementId())?.querySelector('iframe')?.remove();
            __emitGpt('slotRenderEnded',{slot,isEmpty:true,size:null});
          }
        }""",UNITS["Citulje_P1"]["gam_path"])
        advance(36000)
        check(req("Citulje_P1")==["shown"],"obituary re-requested after empty result or missing")
        check(page.evaluate("!__fixture.forbidden.length && pbjs===__publisherPb && !__fixture.errors.length"),"Prebid call or browser error")
        check(not attempts,"network attempt")
        check(page.evaluate("paths=>__fixture.wire.every(r=>paths.includes(r.path))",[UNITS[n]['gam_path']for n in ('P1','Citulje_P1')]),"unexpected path")
        return dict(errors=issues, external_attempts=len(attempts), obituary=req('Citulje_P1'),
                    copies_before_refresh=page.evaluate("path=>__fixture.wire.filter(x=>x.path===path && x.targeting.refresh_bucket?.[0]==='initial').map(x=>x.copy)",UNITS['P1']['gam_path']))
    finally:
        context.close()

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory",type=Path)
    parser.add_argument("--json",type=Path)
    args=parser.parse_args()
    results=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH') or None,args=['--disable-dev-shm-usage','--disable-gpu'])
        for name in ('ads.js','ads.min.js'):
            raw=(args.directory/name).read_bytes()
            result=run(browser,raw.decode('utf-8'))
            print(name,result,flush=True)
            results.append(dict(file=name,sha256=hashlib.sha256(raw).hexdigest(),chromium=browser.version,**result))
        browser.close()
    if args.json:
        args.json.write_text(json.dumps(results,ensure_ascii=False,indent=2)+"\n",encoding='utf-8')
    return int(any(r['errors']for r in results))

if __name__=='__main__':
    raise SystemExit(main())
