"""3374 responsive retention contract, derived from the frozen reference check.

The original supplied transition file is untouched. All CMP, copy switching,
stale native event, late insertion and obituary no-fill assertions remain.
The old destroy-while-all-hidden assertion is replaced with stronger checks of
identity retention, no hidden requests/refresh, and teardown on the next copy.
"""
from verify_novosti import STUB, DECIDED, HEAD, markup, UNITS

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
        page.evaluate("""path=>{window.retainedRail=__fixture.slots.find(s=>s.path===path);window.retainedRailFrame=retainedRail&&document.getElementById(retainedRail.getSlotElementId())?.querySelector('iframe');}""",UNITS['P1']['gam_path'])
        page.evaluate("""()=>{if(first){
          __emitGpt('slotRenderEnded',{slot:first,isEmpty:true,size:null});
          __emitGpt('slotVisibilityChanged',{slot:first,inViewPercentage:0});
        }}""")
        advance(300)
        check(req("P1")==["mobile","rail"],"stale GPT event caused a request")
        resize(992)
        check(req("P1")==["mobile","rail"],"hidden copies requested at 992")
        # Universal readiness preserves the initialized native slot while all
        # copies are temporarily hidden. It must not send or refresh that slot.
        check(page.evaluate("""path=>{const slots=__fixture.slots.filter(s=>s.path===path);const host=retainedRail&&document.getElementById(retainedRail.getSlotElementId());return slots.length===1&&slots[0]===retainedRail&&retainedRailFrame?.isConnected&&getComputedStyle(host.closest('[data-copy]')).display==='none';}""",UNITS['P1']['gam_path']),"hidden initialized slot identity was not retained exactly once")
        page.evaluate("__emitGpt('slotVisibilityChanged',{slot:retainedRail,inViewPercentage:100})")
        advance(31000)
        check(req('P1')==['mobile','rail'],"retained hidden native slot requested or refreshed")
        check(page.evaluate("__fixture.slots.includes(retainedRail)&&!__fixture.destroyed.includes(retainedRail)"),"hidden retention was lost before an eligible replacement")
        resize(390)
        check(req("P1")==["mobile","rail","mobile"],"return to mobile")
        check(page.evaluate("__fixture.destroyed.includes(retainedRail)&&!retainedRailFrame.isConnected"),"retained hidden native slot was not retired when the active copy changed")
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
        return dict(retentionContract='same initialized hidden slot; no hidden send or refresh for31s; retire on active-copy change',errors=issues, external_attempts=len(attempts), obituary=req('Citulje_P1'),
                    copies_before_refresh=page.evaluate("path=>__fixture.wire.filter(x=>x.path===path && x.targeting.refresh_bucket?.[0]==='initial').map(x=>x.copy)",UNITS['P1']['gam_path']))
    finally:
        context.close()
