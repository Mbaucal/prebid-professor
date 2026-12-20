"""Replay the original14 Novosti compatibility scenarios on the explicitly selected339artifact.
Only the old metadata gate changes; the historical file remains immutable.

Real-DOM Novosti compatibility checks with synthetic GPT and CMP only.

The package directory is built by verify-runtime337-novosti.mjs. Every network
route is blocked before source execution, including fetch, scripts and frames.
The checks preserve existing publisher IDs, CSS classes and responsive rules.
"""
import json
import os
import pathlib
import sys
from playwright.sync_api import sync_playwright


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
        log.wire.push({path:slot.getAdUnitPath(),nativeId:slot.getSlotElementId(),slot,copy:host?.closest('[data-copy]')?.dataset.copy||null,
          targeting:Object.fromEntries(slot.keys),page:Object.fromEntries(pageKeys),at:Date.now()});
        emit('slotRequested',{slot});
        if(host){
          for(const old of host.querySelectorAll('iframe[data-synthetic-creative]'))old.remove();
          const frame=document.createElement('iframe');frame.width='300';frame.height='250';frame.style.border='0';
          frame.setAttribute('data-synthetic-creative','');frame.srcdoc='<!doctype html><title>Synthetic creative</title>';
          host.appendChild(frame);
        }
        setTimeout(()=>{emit('slotResponseReceived',{slot});emit('slotRenderEnded',{slot,isEmpty:false,size:[300,250],advertiserId:3,lineItemId:2,creativeId:1});
          emit('slotOnload',{slot});emit('impressionViewable',{slot});},20);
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

HTML = """<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{margin:0}.wrapperAd{width:300px;min-height:250px}.mobile-copy{display:none}
@media(max-width:767px){.desktop-copy{display:none}.mobile-copy{display:block}}
#P1{border-top:1px solid transparent}.copies{position:absolute;top:260px;left:0}</style></head><body>
<div id="Billboard" class="wrapperAd" data-copy="billboard"></div>
<div class="copies desktop-copy" data-copy="desktop"><div id="P1" class="wrapperAd publisher-preserved"></div></div>
<div class="copies mobile-copy" data-copy="mobile"><div id="P1" class="wrapperAd publisher-preserved"></div></div>
</body></html>"""


def main():
    directory = pathlib.Path(sys.argv[1])
    version = sys.argv[2] if len(sys.argv) > 2 else "3.37.0"
    assert version == "3.39.0", "Exact339runtime required"
    manifest=json.loads((directory/"manifest.json").read_text());pin=manifest["runtime"]
    assert pin.get("runtimeVersion",pin.get("version"))==version,"Artifact metadata must select339"
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM_PATH"),
                                    args=["--no-sandbox", "--disable-dev-shm-usage"])
        for name in ("ads.js", "ads.min.js"):
            source = (directory / name).read_text()
            for case in ("lexical", "late_partial", "late_binding", "both_visible", "resize_pending", "resize_rendered", "pending_reject"):
                context = browser.new_context(viewport={"width": 390, "height": 1000})
                page = context.new_page()
                attempted = []
                page.route("**/*", lambda route: (attempted.append(route.request.url), route.abort()))
                page.set_content(HTML)
                page.clock.install()
                page.add_script_tag(content=STUB)
                if case != "late_binding":
                    page.add_script_tag(content="let adsKeywords={category:'Sport'};window.adsKeywords={category:'WRONG'};")
                if case == "lexical":
                    page.evaluate("adsKeywords={category:'Sport',subcategory:'Fudbal',pageType:'article',articleId:123,articleTags:['A','B']}")
                if case == "both_visible":
                    page.add_style_tag(content=".desktop-copy,.mobile-copy{display:block!important}")
                before = page.eval_on_selector_all("#P1", "els=>els.map(e=>({id:e.id,class:e.className,style:e.getAttribute('style')}))")
                page.add_script_tag(content=source)
                page.clock.run_for(1000)
                assert page.evaluate("__fixture.wire.length") == 0, (name, case, "CMP bypass")
                if case in ("late_partial", "late_binding"):
                    assignment = "{category:'Sport',pageType:'article',articleId:456,articleTags:['late','tag']}"
                    if case == "late_binding":
                        page.add_script_tag(content="let adsKeywords=" + assignment + ";")
                    else:
                        page.evaluate("adsKeywords=" + assignment)
                if case == "resize_pending":
                    page.set_viewport_size({"width": 1440, "height": 1000})
                    page.evaluate("window.dispatchEvent(new Event('resize'))")
                    page.clock.run_for(1500)
                    assert page.evaluate("__fixture.wire.length") == 0
                if case == "pending_reject":
                    page.evaluate("__emitCmp({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'})")
                    page.clock.run_for(45000)
                    assert page.evaluate("__fixture.wire.length") == 0, "timeout must not grant consent"
                page.evaluate("data=>__emitCmp(data)", DECIDED)
                page.clock.run_for(3000)
                rows = page.evaluate("__fixture.wire.map(({slot,...row})=>row)")
                assert not [row for row in rows if row["path"].endswith("/Sticky")], (name, case, "missing CMS Adhesion requested")
                assert page.query_selector("#Adhesion") is None, (name, case, "missing CMS Adhesion created")
                billboard = [row for row in rows if row["path"].endswith("/Billboard")]
                assert len(billboard) == 1, (name, case, rows)
                p1 = [row for row in rows if row["path"].endswith("/P1")]
                assert len(p1) == 1, (name, case, rows)
                assert p1[0]["copy"] == ("desktop" if case in ("resize_pending", "both_visible") else "mobile"), (name, case, p1)
                assert p1[0]["targeting"]["position"] == ["P1"]
                if case == "lexical":
                    assert billboard[0]["page"]["category"] == ["Sport"]
                    assert billboard[0]["page"]["articleId"] == ["123"]
                    assert billboard[0]["page"]["articleTags"] == ["A,B"]
                if case in ("late_partial", "late_binding"):
                    assert billboard[0]["page"]["articleId"] == ["456"]
                    assert billboard[0]["page"]["articleTags"] == ["late,tag"]
                after = page.eval_on_selector_all("#P1", "els=>els.map(e=>({id:e.id,class:e.className,style:e.getAttribute('style')}))")
                assert before == after, (name, case, "publisher DOM identity changed", before, after)
                if case == "resize_rendered":
                    page.evaluate("window.__oldP1=__fixture.wire.find(r=>r.path.endsWith('/P1')).slot;window.__oldCreative=document.getElementById(__oldP1.getSlotElementId()).querySelector('iframe[data-synthetic-creative]')")
                    page.set_viewport_size({"width": 1440, "height": 1000})
                    page.evaluate("window.dispatchEvent(new Event('resize'))")
                    page.clock.run_for(3000)
                    p1 = page.evaluate("__fixture.wire.filter(r=>r.path.endsWith('/P1')).map(({slot,...row})=>row)")
                    assert len(p1) == 2 and p1[-1]["copy"] == "desktop", (name, case, p1)
                    page.evaluate("__emitGpt('slotRenderEnded',{slot:__oldP1,isEmpty:true,size:null});__emitGpt('slotVisibilityChanged',{slot:__oldP1,inViewPercentage:0})")
                    page.clock.run_for(1000)
                    assert page.evaluate("__fixture.wire.filter(r=>r.path.endsWith('/P1')).length") == 2
                    assert page.evaluate("__fixture.slots.some(s=>s.getAdUnitPath().endsWith('/P1')&&s!==__oldP1)")
                    assert page.evaluate("!__oldCreative.isConnected"), (name, case, "old creative was moved or retained")
                    assert page.evaluate("document.querySelector('.desktop-copy iframe[data-synthetic-creative]')!==__oldCreative")
                assert page.evaluate("__fixture.forbidden") == [], (name, case, "Prebid called")
                assert page.evaluate("pbjs===__publisherPb"), (name, case, "publisher Prebid replaced")
                assert page.evaluate("__fixture.errors") == [], (name, case, page.evaluate("__fixture.errors"))
                assert attempted == [], (name, case, "network attempted", attempted)
                results.append({"program": name, "case": case, "result": "PASS"})
                context.close()
        browser.close()
    report = {"version": version, "checks": len(results), "results": results, "network": "blocked", "demand": "synthetic"}
    assert len(results) == 14 and all(row["result"] == "PASS" for row in results)
    if len(sys.argv) > 3:
        pathlib.Path(sys.argv[3]).write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
