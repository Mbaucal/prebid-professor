"""Offline Novosti regression check. Inputs are original generated ads.js + ads.min.js.
The GPT/CMP double is based on Mbaucal/prebid-professor scripts/verify-runtime337-novosti.py
at 6a885023a0172ebd18d4f810730e50316ce3f23b. No publisher fix is injected here.
"""
import argparse
import collections
import csv
import hashlib
import json
import os
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
with (ROOT / 'publisher-integration.csv').open(encoding='utf-8', newline='') as f:
    UNITS = {row["ad_unit"]: row for row in csv.DictReader(f)}
ATF = {"Billboard", "Sticky", "Branding_Left", "Branding_Right", "P1", "InText_1"}
P_GROUP = {f"P{i}" for i in range(1,13)}
BRANDING = {"Branding_Left", "Branding_Right"}
WIDTHS = (390, 991, 992, 993, 1024, 1366, 1599, 1600, 1920)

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


# Empty flex items can have zero width before a creative exists. Only the
# desktop rail has an independent width. This is a reduced, synthetic DOM.
HEAD = """<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{margin:0}.bnr,.obituary-slider{display:flex;justify-content:center;align-items:center}
.text-center{text-align:center}.desktop-rail{width:300px}.mobile{display:none}
.big-banner{position:fixed;top:15px;left:0}.right{right:0;left:auto}
@media(max-width:992px){.desktop-rail{display:none}}
@media(max-width:991.98px){.mobile{display:flex}}
</style></head><body>"""

def markup(name):
    dom = UNITS[name]["div_id"]
    slot = f'<div id="{dom}" class="wrapperAd"></div>'
    flex = f'<div class="text-center">{slot}</div>'
    if name in P_GROUP:
        return (f'<div class="desktop-rail" data-copy="rail">{slot}</div>'
                f'<div class="bnr mobile" data-copy="mobile">{flex}</div>')
    if name in BRANDING:
        side = "right" if name.endswith("Right") else "left"
        return f'<div data-copy="shown" class="big-banner {side}">{slot}</div>'
    if name == "Sticky":
        return f'<div data-copy="shown">{slot}</div>'
    if name == "Citulje_P1":
        return f'<div class="obituary-slider" data-copy="shown">{flex}</div>'
    trap = ""
    if name in ("Billboard", "InText_1", "Billboard_3"):
        hide = {"Billboard":"display:none", "InText_1":"visibility:hidden", "Billboard_3":"opacity:0"}[name]
        trap = f'<div style="{hide}" data-copy="trap">{slot}</div>'
    return trap + f'<div class="bnr" data-copy="shown">{flex}</div>'

HTML = (HEAD + ''.join(markup(n) for n in UNITS if n in ATF)
        + '<div style="height:2600px"></div>'
        + ''.join(markup(n) for n in UNITS if n not in ATF)
        + '<div style="height:1300px"></div></body></html>')

def test_case(browser, source, width):
    ctx = browser.new_context(viewport={"width":width,"height":950}, offline=True, service_workers="block")
    attempted = []
    errors = []
    try:
        ctx.route("**/*", lambda route: (attempted.append(route.request.url), route.abort()))
        page = ctx.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)[:220]))
        page.set_content(HTML)
        zeros = page.evaluate("""() => Array.from(document.querySelectorAll('.wrapperAd'))
          .filter(e => e.getClientRects().length && e.getBoundingClientRect().width===0)
          .map(e => e.id)""")
        must_zero = {"Billboard", "InText_1", "Citulje_P1", "Billboard_3"}
        if width < 992:
            must_zero |= P_GROUP
        if width >= 1600:
            must_zero |= BRANDING
        if must_zero - set(zeros):
            raise ValueError("Fixture lost its zero-width controls: "+str(must_zero-set(zeros)))
        page.clock.install()
        page.add_script_tag(content=STUB)
        page.add_script_tag(content="let adsKeywords={category:'Sport',pageType:'article',articleId:123};window.adsKeywords={category:'WRONG'};")
        page.add_script_tag(content=source)
        page.clock.run_for(800)
        if page.evaluate("__fixture.wire.length"):
            errors.append("request before CMP decision")
        page.evaluate("data=>__emitCmp(data)", DECIDED)
        page.clock.run_for(1800)
        page.wait_for_timeout(70)
        page.clock.run_for(160)
        expected = set(UNITS)
        if width < 1600:
            expected -= BRANDING
        if width == 992:
            expected -= P_GROUP  # both copies hidden in this CSS
        paths = {u["gam_path"]:k for k,u in UNITS.items()}
        early = page.evaluate("__fixture.wire.map(r=>r.path)")
        initial = collections.Counter(paths.get(path,path) for path in early)
        if initial != collections.Counter(expected & ATF):
            errors.append("before scroll: "+",".join(initial.elements()))
        # Walk through the entire page, including space reserved after fills.
        for step in range(45):
            finished = page.evaluate("""() => {
              const done = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
              if (!done) window.scrollBy(0,650);
              return done;
            }""")
            page.wait_for_timeout(28)
            page.clock.run_for(170)
            if finished:
                break
        else:
            errors.append("failed to reach the end of the fixture")
        page.wait_for_timeout(80)
        page.clock.run_for(420)
        data = page.evaluate("""() => ({
          rows:__fixture.wire.map(({slot,...row})=>row),
          bad:__fixture.errors.concat(__fixture.forbidden),
          pb:window.pbjs===window.__publisherPb,
          alive:__fixture.slots.map(s=>s.path),
          traps:document.querySelectorAll('[data-copy="trap"] iframe').length
        })""")
        counts = collections.Counter(paths.get(r["path"],r["path"]) for r in data["rows"])
        missing = sorted(expected-set(counts))
        if missing:
            errors.append("missing: "+",".join(missing))
        extra = counts-collections.Counter(expected)
        if extra:
            errors.append("duplicate/unexpected: "+",".join(extra.elements()))
        if data["traps"] or data["bad"] or not data["pb"] or attempted:
            errors.append(f'hidden frames={data["traps"]}, errors/Prebid={data["bad"]}, pb preserved={data["pb"]}, external attempts={len(attempted)}')
        if any(n>1 for n in collections.Counter(data['alive']).values()):
            errors.append("simultaneous slots for one GAM path")
        for row in data["rows"]:
            name = paths.get(row["path"])
            if not name:
                continue
            target = row["targeting"]
            correct_copy = ("mobile" if width<992 else "rail") if name in P_GROUP else "shown"
            if row["copy"] != correct_copy:
                errors.append(f'{name} selected {row["copy"]}, expected {correct_copy}')
            if target.get("position") != [UNITS[name]["position"]]:
                errors.append(name+" position")
            if target.get("refresh_bucket") != ["initial"]:
                errors.append(name+" refresh_bucket")
            if row["page"].get("category") != ["Sport"] or row["page"].get("articleId") != ["123"]:
                errors.append(name+" adsKeywords")
        return dict(width=width, expected=len(expected), before_scroll=list(initial.elements()),
                    received=len(data["rows"]), zero_before=sorted(set(zeros)),
                    missing=missing, external_attempts=len(attempted), errors=errors)
    finally:
        ctx.close()

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory",type=Path, help="Local directory with both generated files")
    parser.add_argument("--json",type=Path,help="Optional results file")
    args=parser.parse_args()
    if len(UNITS)!=28 or len({u['gam_path'] for u in UNITS.values()})!=28:
        raise ValueError("Expected exactly 28 distinct GAM paths")
    results = []
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True, executable_path=os.getenv("CHROMIUM_PATH") or None,
                                  args=["--disable-dev-shm-usage","--disable-gpu"])
        print("Chromium", browser.version,flush=True)
        for name in ("ads.js","ads.min.js"):
            raw=(args.directory/name).read_bytes()
            digest=hashlib.sha256(raw).hexdigest()
            print(name,digest,flush=True)
            for width in WIDTHS:
                r=test_case(browser,raw.decode('utf-8'),width)
                results.append(dict(file=name,sha256=digest,chromium=browser.version,**r))
                print(width, f'{r["received"]}/{r["expected"]}', "FAIL" if r["errors"] else "PASS",
                      " | ".join(r["errors"])[:420],flush=True)
        browser.close()
    if args.json:
        args.json.write_text(json.dumps(results,ensure_ascii=False,indent=2)+"\n", encoding="utf-8")
    ok=sum(not r['errors'] for r in results)
    print(f"{ok}/{len(results)} cases passed. Offline test with simulated GPT and CMP.")
    return 0 if ok==len(results) else 1

if __name__=="__main__":
    sys.exit(main())
