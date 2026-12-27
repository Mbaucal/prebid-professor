"""Offline real Chromium QA of unedited Tessera package files.

The supplied452-call flex reproduction and state transitions are replayed from
unchanged user fixtures. Additional checks cover first-scan CSS, scope, hidden
ancestors, geometry, lazy/refesh/no-fill/tab policy and original publisher DOM.
No CSS repair or JS edit is applied to the generated programs.
"""
import argparse
import collections
import gzip
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import time

ROOT = Path(__file__).resolve().parent.parent
REFERENCE = ROOT / 'tests/support/novosti-zero-width-reference3372'
sys.path.insert(0, str(REFERENCE))
import verify_novosti as reference
import verify_transitions as transitions
from playwright.sync_api import sync_playwright

WIDTHS = reference.WIDTHS
UNITS = reference.UNITS
DECIDED = reference.DECIDED
POLICY = r"""() => {
  const all=[];
  for(const sheet of document.styleSheets)try{for(const r of sheet.cssRules)all.push(r.cssText);}catch(_){}
  return {styles:document.querySelectorAll('style[data-ad-novosti-zero-width="3.37.2"]').length,
    rules:all.filter(s=>s.includes('min-width: 1px')), width:innerWidth};
}"""
EXTRA_STUB = r"""(() => {
  const original=document.querySelectorAll.bind(document);
  window.__firstPublisherScan=null;
  document.querySelectorAll=function(selector){
    if(selector==='[id]'&&!window.__firstPublisherScan){
      const e=original('.bnr [id="Billboard"]')[0]||original('.bnr [id="P1"]')[0];
      window.__firstPublisherScan={styleCount:original('style[data-ad-novosti-zero-width="3.37.2"]').length,
        minWidth:e?getComputedStyle(e).minWidth:null};
    }
    return original(selector);
  };
})();"""

def mapped_stub():
    source=reference.STUB
    before="const host=document.getElementById(slot.getSlotElementId());"
    after=before+r"""
        const rows=(slot.mapping||[]).slice().sort((a,b)=>b[0][0]-a[0][0]||b[0][1]-a[0][1]);
        const mapped=rows.find(r=>innerWidth>=r[0][0]&&innerHeight>=r[0][1]);
        const allowed=(mapped?.[1]||slot.sizes||[]).filter(Array.isArray);
        const wanted=slot.path.includes('/Branding_')?[480,1080]:null;
        const size=(wanted&&allowed.find(s=>s[0]===wanted[0]&&s[1]===wanted[1]))||
          allowed.find(s=>s[0]===300&&s[1]===250)||allowed.find(s=>s[0]===320&&s[1]===100)||
          allowed.find(s=>s[0]===728&&s[1]===90)||allowed[0]||[300,250];
    """
    check(source.count(before)==1,'Synthetic GPT host boundary changed')
    source=source.replace(before,after)
    source=source.replace("frame.width='300';frame.height='250';","frame.width=String(size[0]);frame.height=String(size[1]);")
    source=source.replace("size:[300,250]","size")
    source=source.replace("if(host){","if(host&&!window.__emptyPaths?.includes(slot.path)){")
    source=source.replace("emit('slotRenderEnded',{slot,isEmpty:false,size,","emit('slotRenderEnded',{slot,isEmpty:Boolean(window.__emptyPaths?.includes(slot.path)),size:window.__emptyPaths?.includes(slot.path)?null:size,")
    source=source.replace("log.wire.push({path:",r"""log.wire.push({creativeSize:size, hiddenAtSend:(()=>{
          for(let p=host;p&&p.nodeType===1;p=p.parentElement){const s=getComputedStyle(p);if(p.hidden||s.display==='none'||s.visibility==='hidden'||s.contentVisibility==='hidden'||Number(s.opacity)===0)return true;}return false;})(),path:""")
    return source


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def check(value, message):
    if not value:
        raise AssertionError(message)


def advance(page, ms=300):
    page.wait_for_timeout(24)
    page.clock.run_for(ms)
    page.wait_for_timeout(24)
    page.clock.run_for(100)


def request_rows(page, name=None):
    return page.evaluate("path=>__fixture.wire.filter(r=>!path||r.path===path).map(({slot,...row})=>row)", None if name is None else UNITS[name]['gam_path'])


def native_context(browser, width=390, html=None, source=None, decided=True, empty_paths=None):
    ctx=browser.new_context(viewport={'width':width,'height':950}, offline=True, service_workers='block')
    attempted=[];errors=[]
    ctx.route('**/*',lambda route:(attempted.append(route.request.url),route.abort()))
    page=ctx.new_page();page.on('pageerror',lambda err:errors.append(str(err)))
    page.set_content(html or reference.HEAD+reference.markup('Billboard')+'</body></html>')
    page.clock.install();page.add_script_tag(content=mapped_stub());page.add_script_tag(content=EXTRA_STUB)
    if empty_paths:page.evaluate('paths=>window.__emptyPaths=paths',empty_paths)
    page.add_script_tag(content="let adsKeywords={category:'Sport',pageType:'article',articleId:123};")
    if source:
        page.add_script_tag(content=source);advance(page,800)
        check(not request_rows(page),'CMP pending must have no requests')
        if decided:
            page.evaluate('data=>__emitCmp(data)',DECIDED);advance(page,1800)
    return ctx,page,attempted,errors


def clean(page, attempts, errors, allow_legacy_hidden=False):
    check(not attempts,'Network attempts: '+str(attempts[:3]))
    check(not errors,'Browser errors: '+str(errors[:3]))
    check(page.evaluate('!__fixture.errors.length&&!__fixture.forbidden.length&&pbjs===__publisherPb'),'Runtime error or Prebid call')
    if not allow_legacy_hidden:check(page.evaluate('__fixture.wire.every(r=>!r.hiddenAtSend)'),'Native request for a hidden ancestor/copy')
    check(page.evaluate('paths=>new Set(paths).size===paths.length',page.evaluate('__fixture.slots.map(s=>s.path)')),'Duplicate live native slot for a GAM path')


def scroll_all(page):
    # Each scroll yields real IO delivery; timers themselves use virtual time.
    page.evaluate('scrollTo(0,0)');advance(page,300)
    for _ in range(240):
        done=page.evaluate("() => {const done=scrollY+innerHeight>=document.documentElement.scrollHeight-1;if(!done)scrollBy(0,750);return done;}")
        advance(page,110)
        if done:
            return
    raise AssertionError('Original/template scroll did not reach its end')


def advanced_cases(browser, source, file_name, variants):
    results=[]
    def case(name,fn):
        try:
            data=fn() or {};results.append({'file':file_name,'case':name,'passed':True,**data})
        except Exception as exc:
            results.append({'file':file_name,'case':name,'passed':False,'error':str(exc)[:1600]})
    def first_scan():
        ctx,page,attempts,errors=native_context(browser,source=source)
        try:
            first=page.evaluate('__firstPublisherScan');check(first and first['styleCount']==1 and first['minWidth']=='1px','CSS was not present before first publisher candidate scan: '+str(first))
            check(len(request_rows(page,'Billboard'))==1,'Zero-width Billboard did not initialize once')
            page.add_script_tag(content=source);advance(page,1000)
            check(page.evaluate(POLICY)['styles']==1,'Repeated initialization duplicated width CSS')
            check(len(request_rows(page,'Billboard'))==1,'Repeated script created duplicate initial request')
            page.evaluate("document.querySelector('style[data-ad-novosti-zero-width]').remove()")
            page.evaluate("document.body.setAttribute('style','margin:0')");advance(page,700)
            check(page.evaluate(POLICY)['styles']==1,'Later scans did not restore removed compiler-owned CSS')
            clean(page,attempts,errors);return {'firstScan':first,'styleInstances':page.evaluate(POLICY)['styles']}
        finally:ctx.close()
    case('first-scan-style-idempotence-and-recovery',first_scan)
    def hidden_late():
        html=reference.HEAD+'<div id="container" style="content-visibility:hidden">'+reference.markup('Billboard')+'</div></body></html>'
        ctx,page,attempts,errors=native_context(browser,source=source,html=html)
        try:
            check(not request_rows(page),'content-visibility hidden ancestor requested')
            page.evaluate("document.querySelector('#container').style.contentVisibility='visible'");advance(page,1000)
            check(len(request_rows(page,'Billboard'))==1,'Revealed zero-width container missing')
            page.evaluate("document.querySelector('#container').remove()")
            advance(page,700)
            check(page.evaluate('!__fixture.slots.length'),'Removed container retained native slot')
            clean(page,attempts,errors)
        finally:ctx.close()
    case('hidden-ancestor-late-reveal-and-removal',hidden_late)
    def absent():
        ctx,page,attempts,errors=native_context(browser,source=source,html=reference.HEAD+'<main>No configured publisher containers</main></body></html>')
        try:
            check(not request_rows(page),'Wrapper invented an ad without its publisher div')
            check(page.evaluate("!document.getElementById('Adhesion')&&!__fixture.slots.length"),'Wrapper created a missing Sticky/container')
            clean(page,attempts,errors)
        finally:ctx.close()
    case('absent-publisher-containers-do-not-create-ads',absent)
    def orientation():
        ctx,page,attempts,errors=native_context(browser,source=source,html=reference.HEAD+reference.markup('P1')+'</body></html>')
        try:
            check([r['copy']for r in request_rows(page,'P1')]==['mobile'],'Initial portrait copy')
            page.evaluate("window.__prior=__fixture.slots.find(s=>s.path.endsWith('/P1'))")
            page.set_viewport_size({'width':1366,'height':390});page.evaluate("dispatchEvent(new Event('orientationchange'))");advance(page,1200)
            check([r['copy']for r in request_rows(page,'P1')]==['mobile','rail'],'Landscape copy did not replace mobile')
            check(page.evaluate('__fixture.destroyed.includes(__prior)'),'Orientation did not destroy prior native slot')
            page.evaluate("__emitGpt('slotRenderEnded',{slot:__prior,isEmpty:true,size:null})");advance(page,400)
            check(len(request_rows(page,'P1'))==2,'Stale orientation callback sent another request')
            clean(page,attempts,errors)
        finally:ctx.close()
    case('orientation-retires-prior-copy-and-ignores-late-events',orientation)
    def geometry():
        measurements=[]
        for width in (390,991,992,993,1024,1366,1599,1600,1920):
            html=reference.HEAD+reference.markup('Billboard')+reference.markup('P1')+'</body></html>'
            ctx,page,attempts,errors=native_context(browser,width=width,source=source,html=html)
            try:
                measured=page.evaluate("""() => [...document.querySelectorAll('iframe[data-synthetic-creative]')].map(f=>{
                  const r=f.getBoundingClientRect(),host=f.parentElement,outer=host.closest('[data-copy]');
                  const hr=host.getBoundingClientRect(),or=outer.getBoundingClientRect();
                  const clips=[];for(let p=f.parentElement;p&&p!==document.body;p=p.parentElement){const s=getComputedStyle(p),pr=p.getBoundingClientRect();if(['hidden','clip','scroll','auto'].includes(s.overflowX)&&r.left<pr.left-1||['hidden','clip','scroll','auto'].includes(s.overflowX)&&r.right>pr.right+1)clips.push(p.className||p.id);}
                  const row=__fixture.wire.find(x=>x.nativeId===host.id);return {path:row?.path,expected:row?.creativeSize,width:r.width,height:r.height,center:(r.left+r.right)/2,outerCenter:(or.left+or.right)/2,clips,hostWidth:hr.width};
                })""")
                for row in measured:
                    check([row['width'],row['height']]==row['expected'],'Creative dimensions changed')
                    check(not row['clips'],'Creative clipped: '+str(row))
                    if row['path'].endswith('/Billboard'):check(abs(row['center']-width/2)<=1,'Billboard no longer centered: '+str(row))
                    if row['path'].endswith('/P1') and width>=993:check(abs(row['hostWidth']-300)<=1,'Desktop P rail width changed')
                check(page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'Horizontal overflow')
                clean(page,attempts,errors);measurements.append({'width':width,'frames':len(measured)})
            finally:ctx.close()
        return {'measurements':measurements}
    case('creative-centering-no-clipping-desktop-P-widths',geometry)
    def lazy():
        # Test the exact500px render/fetch boundary with a zero-width BTF slot.
        html=reference.HEAD+'<div style="height:1700px"></div>'+reference.markup('Billboard_3')+'<div style="height:1200px"></div></body></html>'
        ctx,page,attempts,errors=native_context(browser,source=source,html=html)
        try:
            check(not request_rows(page,'Billboard_3'),'BTF requested outside500px margin')
            page.evaluate("scrollTo(0,330)");advance(page,700)
            check(not request_rows(page,'Billboard_3'),'BTF requested more than500px below viewport')
            page.evaluate("scrollTo(0,370)");advance(page,700)
            check(len(request_rows(page,'Billboard_3'))==1,'BTF missing inside500px margin')
            clean(page,attempts,errors)
        finally:ctx.close()
    case('lazy-500px-zero-width-boundary',lazy)
    def refresh():
        ctx,page,attempts,errors=native_context(browser,source=source,html=reference.HEAD+reference.markup('Billboard')+'<div style="height:2000px"></div></body></html>')
        try:
            check(len(request_rows(page,'Billboard'))==1,'Missing initial Billboard')
            before=request_rows(page,'Billboard')[0]['at']
            page.evaluate("()=>{const e=document.querySelector('.bnr [id=\"Billboard\"]');scrollTo(0,e.getBoundingClientRect().top+scrollY+Math.ceil(e.getBoundingClientRect().height*.41));const s=__fixture.slots[0];__emitGpt('slotVisibilityChanged',{slot:s,inViewPercentage:59});}")
            advance(page,40000);check(len(request_rows(page,'Billboard'))==1,'Refreshed below60% visibility')
            page.evaluate("()=>{const e=document.querySelector('.bnr [id=\"Billboard\"]');scrollTo(0,e.getBoundingClientRect().top+scrollY+Math.floor(e.getBoundingClientRect().height*.40));const s=__fixture.slots[0];__emitGpt('slotVisibilityChanged',{slot:s,inViewPercentage:60});}")
            advance(page,34000);rows=request_rows(page,'Billboard');check(len(rows)>=2,'Eligible Billboard did not refresh')
            check(all(b['at']-a['at']>=30000 for a,b in zip(rows,rows[1:])),'Refresh gap below30s')
            page.evaluate("() => {let state='hidden';Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>state});Object.defineProperty(document,'hidden',{configurable:true,get:()=>state==='hidden'});window.__visible=()=>{state='visible';document.dispatchEvent(new Event('visibilitychange'));};document.dispatchEvent(new Event('visibilitychange'));}")
            held=len(request_rows(page,'Billboard'));advance(page,65000);check(len(request_rows(page,'Billboard'))==held,'Background tab refreshed')
            page.evaluate('__visible()');advance(page,34000)
            for _ in range(24):advance(page,31000)
            rows=request_rows(page,'Billboard');check(len(rows)==21,'Expected initial+20refresh cap, got'+str(len(rows)))
            check(all(b['at']-a['at']>=30000 for a,b in zip(rows,rows[1:])),'Refresh gap below30s after background/resume')
            clean(page,attempts,errors);return {'requests':len(rows),'firstAt':before,'lastAt':rows[-1]['at']}
        finally:ctx.close()
    case('refresh-30seconds-60percent-background-and20cap',refresh)
    def sticky_close():
        ctx,page,attempts,errors=native_context(browser,source=source,html=reference.HEAD+reference.markup('Sticky')+'</body></html>')
        try:
            check(len(request_rows(page,'Sticky'))==1,'Sticky missing')
            page.evaluate("window.dispatchEvent(new Event('pxAdClosed'))");advance(page,65000)
            check(len(request_rows(page,'Sticky'))==1,'Closed Sticky requested again')
            check(page.evaluate("!__fixture.slots.some(s=>s.path.endsWith('/Sticky'))"),'Closed Sticky retained native slot')
            clean(page,attempts,errors)
        finally:ctx.close()
    case('Sticky-close-is-permanent',sticky_close)
    def empty_citulje():
        html=reference.HEAD+reference.markup('Citulje_P1')+'</body></html>'
        ctx,page,attempts,errors=native_context(browser,source=source,html=html)
        try:
            check(len(request_rows(page,'Citulje_P1'))==1,'Citulje missing')
            page.evaluate("()=>{const s=__fixture.slots[0];document.getElementById(s.id).querySelector('iframe')?.remove();__emitGpt('slotRenderEnded',{slot:s,isEmpty:true,size:null});}")
            advance(page,180000)
            check(len(request_rows(page,'Citulje_P1'))==1,'Citulje refreshed/retried after no-fill')
            check(request_rows(page,'Citulje_P1')[0]['targeting']['position']==['citulje'],'Citulje position lost')
            clean(page,attempts,errors)
        finally:ctx.close()
    case('Citulje-no-fill-does-not-refresh',empty_citulje)
    def initial_empty():
        ctx,page,attempts,errors=native_context(browser,source=source,html=reference.HEAD+reference.markup('Citulje_P1')+'</body></html>',empty_paths=[UNITS['Citulje_P1']['gam_path']])
        try:
            check(len(request_rows(page,'Citulje_P1'))==1,'Initial no-fill Citulje request missing')
            check(page.evaluate("!document.querySelector('iframe[data-synthetic-creative]')"),'No-fill fixture inserted a creative')
            advance(page,65000)
            check(len(request_rows(page,'Citulje_P1'))==1,'Initial no-fill Citulje retried despite disabled refresh')
            clean(page,attempts,errors)
        finally:ctx.close()
    case('initial-Citulje-no-fill-has-no-creative-or-retry',initial_empty)
    def scopes():
        rows=[]
        for name,path in variants.items():
            variant=(Path(path)/file_name).read_text()
            ctx,page,attempts,errors=native_context(browser,source=variant)
            try:
                check(page.evaluate(POLICY)['styles']==0,name+' installed Novosti CSS')
                if name!='disabled':check(not request_rows(page,'Billboard'),name+' accepted zero-width container')
                clean(page,attempts,errors,allow_legacy_hidden=name=='disabled');rows.append(name)
            finally:ctx.close()
        return {'negativeScopes':rows}
    if variants:case('otherpublishers-disabled-and-GAM-root-negative-scope',scopes)
    return results


def original_cases(browser,source,file_name,directory,widths=WIDTHS):
    manifest=json.loads((directory/'manifest.json').read_text());results=[]
    css=gzip.decompress((directory/manifest['cssGzip']).read_bytes()).decode()
    jquery=gzip.decompress((directory/manifest['jqueryGzip']).read_bytes()).decode()
    owl=gzip.decompress((directory/manifest['owlGzip']).read_bytes()).decode()
    layout=(directory/manifest['layoutScript']).read_text()
    for template in manifest['templates']:
        html=gzip.decompress((directory/template['htmlGzip']).read_bytes()).decode()
        for width in widths:
            started=time.monotonic()
            errors=[];attempts=[];ctx=None
            try:
                ctx,page,attempts,page_errors=native_context(browser,width=width,html=html,source=None)
                shared_style=page.add_style_tag(content=css);page.add_script_tag(content=jquery);page.add_script_tag(content=owl);page.add_script_tag(content=layout)
                sanity=page.evaluate("()=>{const e=document.createElement('div');e.className='d-flex';document.body.appendChild(e);const display=getComputedStyle(e).display;e.remove();return {display,bodyMargin:getComputedStyle(document.body).margin};}")
                sanity['sharedRuleCount']=shared_style.evaluate('e=>e.sheet.cssRules.length')
                check(sanity['display']=='flex','Captured original CSS failed its Bootstrap utility sanity control: '+str(sanity))
                check(sanity['sharedRuleCount']==4207 and sanity['bodyMargin']=='0px','Original CSS is partial or changed: '+str(sanity))
                page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.pruneInitialCopies()')
                page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.positionPage()')
                zero_before=page.evaluate("()=>[...document.querySelectorAll('[id]')].filter(e=>e.classList.contains('wrapperAd')&&e.getClientRects().length&&e.getBoundingClientRect().width===0).map(e=>e.id)")
                check('Billboard' in zero_before,'Original template lost its empty zero-width Billboard control')
                page.add_script_tag(content=source);advance(page,500)
                check(not request_rows(page),'Original template bypassed pending CMP')
                page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.resizeBranding()');advance(page,350)
                page.evaluate('data=>__emitCmp(data)',DECIDED);advance(page,1500)
                # Owl is initialized after the wrapper and CMP, as a late visible
                # publisher container. Its ad item starts outside the viewport.
                had_slider=page.evaluate("Boolean(document.querySelector('.obituary-slider'))")
                before_citulje=len(request_rows(page,'Citulje_P1'))
                if had_slider:
                    page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.initializeCarousel()');advance(page,700)
                    page.evaluate("document.querySelector('.obituary-slider').scrollIntoView({block:'center'})");advance(page,700)
                    first_citulje=len(request_rows(page,'Citulje_P1'))
                    offstage=page.evaluate("()=>{const e=document.getElementById('Citulje_P1'),clip=e?.closest('.owl-stage-outer');if(!e||!clip)return false;const r=e.getBoundingClientRect(),c=clip.getBoundingClientRect();return r.right<=c.left||r.left>=c.right;}")
                    if offstage:check(first_citulje==0,'Offstage carousel ad requested before navigation')
                    page.evaluate("() => {const e=document.getElementById('Citulje_P1');if(e){const item=e.closest('.owl-item');const all=[...item.parentElement.children];jQuery('.obituary-slider').trigger('to.owl.carousel',[all.indexOf(item),0,true]);}}")
                    advance(page,1200)
                    check(len(request_rows(page,'Citulje_P1'))==1,'Actual carousel Citulje missing or duplicated')
                    check(before_citulje==0,'Hidden uninitialized carousel requested')
                    page.evaluate("()=>{const r=__fixture.wire.find(r=>r.path==='/34670701/citulje.novosti.rs/P1');window.__obituarySlot=r.slot;window.__obituaryFrame=document.getElementById(r.nativeId).querySelector('iframe');jQuery('.obituary-slider').trigger('to.owl.carousel',[0,0,true]);}")
                    advance(page,1000)
                    page.evaluate("() => {const e=document.getElementById('Citulje_P1'),item=e.closest('.owl-item');jQuery('.obituary-slider').trigger('to.owl.carousel',[[...item.parentElement.children].indexOf(item),0,true]);}")
                    advance(page,1000)
                    check(len(request_rows(page,'Citulje_P1'))==1,'Moving same carousel ad out/back produced a fresh request')
                    check(page.evaluate("__fixture.slots.includes(__obituarySlot)&&__obituaryFrame.isConnected"),'Carousel visibility move destroyed the same ad/creative')
                    check(page.evaluate("()=>{const r=__obituaryFrame.getBoundingClientRect(),c=__obituaryFrame.closest('.owl-stage-outer').getBoundingClientRect();return r.width===300&&r.height===250&&r.left>=c.left-1&&r.right<=c.right+1;}"),'Visible Citulje creative is clipped in the actual carousel')
                    page.evaluate("()=>{__obituaryFrame.remove();__emitGpt('slotRenderEnded',{slot:__obituarySlot,isEmpty:true,size:null});}")
                    advance(page,65000)
                    check(len(request_rows(page,'Citulje_P1'))==1,'Original carousel Citulje retried/refreshed after no-fill')
                else:first_citulje=0
                scroll_all(page);advance(page,350)
                expected=page.evaluate("""ids=>ids.filter(id=>[...document.querySelectorAll('[id]')].some(e=>{
                  if(e.id!==id)return false;
                  for(let p=e;p&&p.nodeType===1;p=p.parentElement){const s=getComputedStyle(p);if(p.hidden||s.display==='none'||s.visibility==='hidden'||s.visibility==='collapse'||s.contentVisibility==='hidden'||Number(s.opacity)===0)return false;}
                  return true;
                }))""",[row['div_id'] for row in UNITS.values()])
                expected_names={name for name,row in UNITS.items()if row['div_id'] in expected}
                if width<1600:expected_names-=reference.BRANDING
                rows=request_rows(page);paths={row['gam_path']:name for name,row in UNITS.items()};counts=collections.Counter(paths.get(row['path'],row['path'])for row in rows if row['targeting'].get('refresh_bucket')==['initial'])
                check(set(counts)==expected_names,'Original IDs expected'+str(sorted(expected_names))+' got'+str(sorted(counts)))
                check(all(count==1 for count in counts.values()),'Original template duplicate requests'+str(counts))
                branding=page.evaluate("""() => {
                  const navbar=document.querySelector('.navbar-dark')||document.querySelector('.tip-header .tip-header-top .container');
                  const gutter=(jQuery('body').width()-(navbar?jQuery(navbar).width():0))/2;
                  return [...document.querySelectorAll('.big-banner')].map(p=>{const f=p.querySelector('iframe[data-synthetic-creative]'),r=f?.getBoundingClientRect(),q=p.getBoundingClientRect();return {side:p.classList.contains('banner-left')?'left':'right',gutter,offset:parseFloat(p.style.left)||0,parentWidth:q.width,parentContentWidth:jQuery(p).width(),frameWidth:r?.width||0,frameHeight:r?.height||0,visibleWidth:r?Math.max(0,Math.min(r.right,q.right,innerWidth)-Math.max(r.left,q.left,0)):0};});
                }""")
                for row in branding:
                    if width>=1600:
                        check(row['frameWidth']==480 and row['frameHeight']==1080,'Branding used a size outside its original map')
                        if row['side']=='left':check(abs(row['offset']-(row['gutter']-486))<1,'Original left Branding offset changed')
                        else:check(abs(row['parentContentWidth']-row['gutter'])<1,'Original right Branding gutter content width changed')
                        check(row['visibleWidth']>0,'Enabled Branding has no visible gutter area')
                    else:check(row['frameWidth']==0,'Branding requested below1600')
                # Only non-Branding creatives must be wholly unclipped. Branding
                # intentionally occupies original outside-column gutter windows.
                clipped=page.evaluate("""() => [...document.querySelectorAll('iframe[data-synthetic-creative]')].filter(f=>{
                  const row=__fixture.wire.find(x=>x.nativeId===f.parentElement.id);if(row?.path.includes('/Branding_'))return false;
                  const r=f.getBoundingClientRect();for(let p=f.parentElement;p&&p!==document.body;p=p.parentElement){if(p.closest('.obituary-slider'))continue;const s=getComputedStyle(p),q=p.getBoundingClientRect();if(['hidden','clip'].includes(s.overflowX)&&(r.left<q.left-1||r.right>q.right+1)||['hidden','clip'].includes(s.overflowY)&&(r.top<q.top-1||r.bottom>q.bottom+1))return true;}return false;
                }).map(f=>f.parentElement.id)""")
                check(not clipped,'Non-Branding creative clipped'+str(clipped));clean(page,attempts,page_errors)
                results.append({'file':file_name,'template':template['name'],'width':width,'passed':True,'expected':len(expected_names),'requests':sum(counts.values()),'zeroBefore':zero_before,'cssSanity':sanity,'carouselBeforeNav':first_citulje,'branding':branding,'sourceSha256':template['sourceSha256'],'sanitizedSha256':template['sanitizedSha256']})
            except Exception as exc:
                results.append({'file':file_name,'template':template['name'],'width':width,'passed':False,'error':str(exc)[:2200]})
            finally:
                if ctx:ctx.close()
                if results:
                    results[-1]['durationSeconds']=round(time.monotonic()-started,3)
                    print('original',json.dumps(results[-1]),flush=True)
    return results


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('directory',type=Path);p.add_argument('--control-dir',type=Path);p.add_argument('--original-templates',type=Path,default=ROOT/'tests/support/novosti-original-templates3372');p.add_argument('--inputs',type=Path);p.add_argument('--json',type=Path,required=True);p.add_argument('--skip-original',action='store_true');args=p.parse_args()
    output=args.json.parent;output.mkdir(parents=True,exist_ok=True)
    inputs=json.loads(args.inputs.read_text())if args.inputs else {};variants=inputs.get('variants',{})
    report={'scope':'Local native Chromium, offline intercepted network, unedited generated/downloaded bytes, simulated GPT/CMP; no live GAM claim','origin':inputs.get('packageOrigin','provided unedited package'),'directory':str(args.directory),'files':{},'reference':[],'transitions':[],'controls':[],'advanced':[],'original':[]}
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']);report['chromium']=browser.version
        for name in ('ads.js','ads.min.js'):
            raw=(args.directory/name).read_bytes();source=raw.decode();report['files'][name]={'sha256':sha(raw),'byteSize':len(raw)}
            for width in WIDTHS:
                row=reference.test_case(browser,source,width);report['reference'].append({'file':name,**row});print(name,'supplied',width,row['received'],'/',row['expected'],'PASS'if not row['errors']else str(row['errors']),flush=True)
            row=transitions.run(browser,source);report['transitions'].append({'file':name,**row});print(name,'transitions',row['errors'],flush=True)
            report['advanced']+=advanced_cases(browser,source,name,variants)
            if not args.skip_original:
                check((args.original_templates/'manifest.json').exists(),'Original template fixtures required')
                report['original']+=original_cases(browser,source,name,args.original_templates)
            if args.control_dir:
                old=(args.control_dir/name).read_text()
                for width in WIDTHS:
                    row=reference.test_case(browser,old,width);check(bool(row['errors']),'Frozen3371 must reproduce missing zero-width positions');report['controls'].append({'file':name,'width':width,'received':row['received'],'expected':row['expected'],'reproduced':True})
        browser.close()
    failures=[row for row in report['reference']+report['transitions']if row.get('errors')]+[row for row in report['advanced']+report['original']if not row['passed']]
    report['expectedCalls']=sum(row['expected']for row in report['reference']);report['receivedCalls']=sum(row['received']for row in report['reference']);report['failures']=failures;report['passed']=not failures
    args.json.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({'passed':report['passed'],'referenceCases':len(report['reference']),'expectedCalls':report['expectedCalls'],'receivedCalls':report['receivedCalls'],'advanced':len(report['advanced']),'original':len(report['original']),'controls':len(report['controls']),'failures':failures}),flush=True)
    return int(bool(failures))

if __name__=='__main__':raise SystemExit(main())
