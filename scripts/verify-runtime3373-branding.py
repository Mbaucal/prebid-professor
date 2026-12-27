"""Offline native Chromium qualification of unchanged Tessera3373 package bytes.

Branding uses every mapped numeric size, including narrow creatives inside
realistic nested GPT wrappers. Ordinary formats are checked against their
actual clipping ancestors rather than viewport width alone. Frozen3372 tests
remain unchanged and are imported for the prior zero-width regression set.
"""
import argparse
import gzip
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import time
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('qa3372', ROOT/'scripts/verify-runtime3372-zero-width.py')
qa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)
life_spec=importlib.util.spec_from_file_location('life3373',ROOT/'tests/support/novosti-branding-lifecycle3373.py')
life=importlib.util.module_from_spec(life_spec)
life_spec.loader.exec_module(life)
from playwright.sync_api import sync_playwright
initial_spec=importlib.util.spec_from_file_location('branding_initial3373',ROOT/'tests/support/branding-initial3373.py')
initial_branding=importlib.util.module_from_spec(initial_spec);initial_spec.loader.exec_module(initial_branding)

WIDTHS = (320,336,360,390,991,992,993,1024,1059,1060,1061,1599,1600,1899,1900,1920)
BRANDING = ((1600,(120,600)),(1600,(160,600)),(1600,(480,1080)),
            (1899,(120,600)),(1899,(160,600)),(1899,(480,1080)),
            (1900,(300,600)),(1900,(480,1080)),
            (1920,(300,600)),(1920,(480,1080)))
check,advance = qa.check,qa.advance
ORIGINAL_STUB = qa.mapped_stub

def configured_sizes(path,width):
    snapshot=json.loads((ROOT/'tests/support/novosti-branding3373/tessera-snapshot.json').read_text())
    code=next(name for name,row in qa.UNITS.items()if row['gam_path']==path)
    unit=next(row for row in snapshot['units']if row['code']==code)
    rows=json.loads(next(row['map_json']for row in snapshot['maps']if row['name']==unit['size_map_key']))
    return next((row['sizes']for row in sorted(rows,key=lambda row:row['viewport'],reverse=True)if width>=row['viewport'][0] and 950>=row['viewport'][1]),[])

def replace_once(source,before,after):
    check(source.count(before)==1,'Frozen synthetic GPT boundary changed: '+before[:90])
    return source.replace(before,after)

SUPPORT = r"""(() => {
  window.__qaHidden=(host,slot)=>{
    const rows=[];
    for(let e=host;e&&e.nodeType===1;e=e.parentElement){
      const s=getComputedStyle(e),reasons=[];
      if(e.hidden)reasons.push('hidden-attribute');
      if(s.display==='none')reasons.push('display:none');
      if(['hidden','collapse'].includes(s.visibility))reasons.push('visibility:'+s.visibility);
      if(s.contentVisibility==='hidden')reasons.push('content-visibility:hidden');
      if(Number(s.opacity)===0)reasons.push('opacity:0');
      if(reasons.length)rows.push({tag:e.tagName,id:e.id,className:e.className,reasons,
        ownSticky:slot.path.endsWith('/Sticky')&&(e===host||e.id==='Adhesion')});
    }
    return {rows,disallowed:rows.some(r=>!r.ownSticky),ownSticky:rows.some(r=>r.ownSticky)};
  };
  window.__qaAppendCreative=(host,frame,size)=>{
    host.querySelectorAll('[data-synthetic-gpt-wrapper]').forEach(e=>e.remove());
    host.style.textAlign='center';
    frame.id='google_ads_iframe_'+host.id;
    const outer=document.createElement('div');
    outer.id='google_ads_iframe_'+host.id+'__container__';
    outer.setAttribute('data-synthetic-gpt-wrapper','');
    Object.assign(outer.style,{width:size[0]+'px',height:size[1]+'px',margin:'auto',padding:'0',border:'0'});
    const inner=document.createElement('div');
    Object.assign(inner.style,{position:'relative',width:size[0]+'px',height:size[1]+'px'});
    inner.appendChild(frame);outer.appendChild(inner);host.appendChild(outer);
  };
  window.__qaRender=(path,size,empty=false)=>{
    const slot=__fixture.slots.find(s=>s.path===path);if(!slot)throw Error('Missing native slot '+path);
    const host=document.getElementById(slot.id);
    host.querySelectorAll('[data-synthetic-gpt-wrapper],iframe[data-synthetic-creative]').forEach(e=>e.remove());
    if(!empty){const frame=document.createElement('iframe');frame.width=size[0];frame.height=size[1];frame.style.border='0';frame.setAttribute('data-synthetic-creative','');frame.srcdoc='<!doctype html><title>Local synthetic creative</title>';__qaAppendCreative(host,frame,size);}
    __emitGpt('slotRenderEnded',{slot,isEmpty:empty,size:empty?null:size,advertiserId:3,lineItemId:2,creativeId:1});
    return slot.id;
  };
})();"""

def nested_stub(preferred=None,largest=False,nested=True):
    source=ORIGINAL_STUB()
    source=replace_once(source,"const wanted=slot.path.includes('/Branding_')?[480,1080]:null;",
        "const wanted=slot.path.includes('/Branding_')?"+json.dumps(preferred or [480,1080])+":null;")
    if largest:
        source=replace_once(source,"allowed.find(s=>s[0]===300&&s[1]===250)||",
            "allowed.slice().sort((a,b)=>b[0]-a[0]||b[1]-a[1])[0]||")
    if nested:source=replace_once(source,'host.appendChild(frame);','__qaAppendCreative(host,frame,size);')
    source=replace_once(source,"if(host&&!window.__emptyPaths?.includes(slot.path)){","if(host&&allowed.length&&!window.__emptyPaths?.includes(slot.path)){")
    source=replace_once(source,"isEmpty:Boolean(window.__emptyPaths?.includes(slot.path)),size:window.__emptyPaths?.includes(slot.path)?null:size,",
        "isEmpty:!allowed.length||Boolean(window.__emptyPaths?.includes(slot.path)),size:!allowed.length||window.__emptyPaths?.includes(slot.path)?null:size,")
    old="hiddenAtSend:(()=>{\n          for(let p=host;p&&p.nodeType===1;p=p.parentElement){const s=getComputedStyle(p);if(p.hidden||s.display==='none'||s.visibility==='hidden'||s.contentVisibility==='hidden'||Number(s.opacity)===0)return true;}return false;})()"
    source=replace_once(source,old,'hiddenAtSend:__qaHidden(host,slot).disallowed,hiddenReasons:__qaHidden(host,slot),admitted:allowed')
    source=replace_once(source,"emit('slotOnload',{slot});",r"""if(slot.path.endsWith('/Sticky')&&!window.__emptyPaths?.includes(slot.path)){
      log.renderChecks=log.renderChecks||[];
      setTimeout(()=>log.renderChecks.push({path:slot.path,nativeId:slot.id,hidden:__qaHidden(document.getElementById(slot.id),slot)}),100);
    }emit('slotOnload',{slot});""")
    return SUPPORT+'\n'+source+r"""
    window.__qaStickyRenders=[];
    googletag.pubads().addEventListener('slotRenderEnded',function(event){
      if(event.slot.path.endsWith('/Sticky'))__qaStickyRenders.push({slot:event.slot,isEmpty:event.isEmpty,at:Date.now()});
    });
    """

MEASURE = r"""() => [...document.querySelectorAll('iframe[data-synthetic-creative]')].map(f=>{
  const slot=__fixture.slots.find(s=>document.getElementById(s.id)?.contains(f));
  if(!slot)throw Error('Synthetic creative has no current native GPT slot');
  const r=f.getBoundingClientRect();let left=Math.max(0,r.left),right=Math.min(innerWidth,r.right);
  const clips=[];
  for(let e=f.parentElement;e&&e!==document.body;e=e.parentElement){
    const s=getComputedStyle(e),q=e.getBoundingClientRect();
    if(['hidden','clip','scroll','auto'].includes(s.overflowX)){left=Math.max(left,q.left);right=Math.min(right,q.right);clips.push({id:e.id,className:e.className,left:q.left,right:q.right});}
  }
  const side=f.closest('.big-banner'),q=side?.getBoundingClientRect();
  const content=document.querySelector('.navbar-dark')||document.querySelector('.tip-header .tip-header-top .container');
  const c=content?.getBoundingClientRect();
  return {path:slot.path,nativeId:slot.id,x:r.x,right:r.right,width:r.width,height:r.height,
    visibleWidth:Math.max(0,right-left),clips,sideWidth:q?.width,
    contentLeft:c?.left,contentRight:c?.right,transform:side?getComputedStyle(side).transform:null};
})"""

def measure(page,path=None):
    rows=page.evaluate(MEASURE)
    if path:return next((row for row in rows if row['path']==path),None)
    return rows

STICKY_STATE=r"""() => __fixture.slots.filter(s=>s.path.endsWith('/Sticky')).map(slot=>{
  const host=document.getElementById(slot.id),style=host&&getComputedStyle(host);
  if(!host||!host.querySelector('iframe[data-synthetic-creative]'))return null;
  const transform=style.transform,matrix=new DOMMatrixReadOnly(transform==='none'?undefined:transform);
  return {path:slot.path,nativeId:slot.id,current:__fixture.slots.includes(slot),
    rendered:(window.__qaStickyRenders||[]).some(event=>event.slot===slot&&!event.isEmpty),
    display:style.display,visibility:style.visibility,opacity:Number(style.opacity),transform,translateY:matrix.m42,
    hidden:__qaHidden(host,slot),documentVisibility:document.visibilityState};
}).filter(Boolean)"""

def wait_sticky_render(page,complete=False):
    # page.clock drives GPT timers; CSS transitions still need native paint.
    # Require the current slot's successful render event, then its visible
    # state. Dedicated Sticky scenarios also wait for the350ms transition end.
    started=time.monotonic()
    while True:
        rows=page.evaluate(STICKY_STATE)
        ready=all(row['current']and row['rendered']and not row['hidden']['rows']and
                  row['display']!='none'and row['visibility']=='visible'and
                  row['opacity']>0 and(not complete or(row['opacity']>=.99 and abs(row['translateY'])<.25))for row in rows)
        if ready:return {'states':rows,'waitRealMs':round((time.monotonic()-started)*1000)}
        if time.monotonic()-started>=1.25:
            raise AssertionError('Current filled Sticky failed bounded render/paint settlement: '+str(rows))
        page.wait_for_timeout(25)
        page.clock.run_for(50)

def clean(page,attempts,errors):
    qa.clean(page,attempts,errors)
    wait_sticky_render(page)

class Templates:
    def __init__(self,directory):
        self.directory=directory;self.manifest=json.loads((directory/'manifest.json').read_text())
        self.rows={row['name']:row for row in self.manifest['templates']}
        self.css=self.gz(self.manifest['cssGzip']);self.jquery=self.gz(self.manifest['jqueryGzip']);self.owl=self.gz(self.manifest['owlGzip'])
        self.layout=(directory/self.manifest['layoutScript']).read_text()
    def gz(self,name):return gzip.decompress((self.directory/name).read_bytes()).decode()
    def open(self,browser,source,name,width,preferred=None,largest=False,consent_delay=0,consent=True,transform=None,hide_sticky=False):
        previous=qa.native_context.__globals__['mapped_stub']
        qa.native_context.__globals__['mapped_stub']=lambda:nested_stub(preferred,largest)
        try:ctx,page,attempts,errors=qa.native_context(browser,width=width,html=self.gz(self.rows[name]['htmlGzip']),source=None)
        finally:qa.native_context.__globals__['mapped_stub']=previous
        style=page.add_style_tag(content=self.css)
        check(style.evaluate('e=>e.sheet.cssRules.length')==4207,'Original CSS is incomplete')
        for script in [self.jquery,self.owl,self.layout]:page.add_script_tag(content=script)
        check(page.evaluate("getComputedStyle(document.body).margin==='0px'"),'Original body margin changed')
        page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.pruneInitialCopies();__NOVOSTI_ORIGINAL_LAYOUT.positionPage()')
        if transform:page.evaluate("t=>document.querySelector('.banner-left').style.transform=t",transform)
        if hide_sticky:page.evaluate("()=>{const e=document.getElementById('Adhesion'),p=document.createElement('div');p.id='hidden-sticky-ancestor';p.hidden=true;e.replaceWith(p);p.appendChild(e);}")
        page.add_script_tag(content=source);advance(page,500)
        check(not qa.request_rows(page),'Request bypassed pending CMP')
        page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.resizeBranding()');advance(page,350)
        page.evaluate('window.__qaPageWidthBeforeFill=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)')
        if consent_delay:advance(page,consent_delay)
        if consent is not None:
            data=json.loads(json.dumps(qa.DECIDED))
            if consent:data.update(tcString='synthetic-grant',purpose={'consents':{'1':True,'3':True,'4':True}},vendor={'consents':{'755':True}})
            page.evaluate('d=>__emitCmp(d)',data);advance(page,1500)
        return ctx,page,attempts,errors

def branding_matrix(browser,source,file_name,templates,control=False,baseline=None):
    results=[]
    for width,size in BRANDING:
        for template in templates.rows:
            ctx=None;started=time.monotonic()
            trace_enabled=getattr(templates,'branding_trace_enabled',False)
            if hasattr(templates,'capture_branding_stage'):templates.branding_trace_enabled=True
            try:
                ctx,page,attempts,errors=templates.open(browser,source,template,width,size)
                left=measure(page,'/34670701/novosti.rs/Branding_Left');right=measure(page,'/34670701/novosti.rs/Branding_Right')
                check(left and right,'Mapped Branding did not request')
                check([left['width'],left['height']]==list(size)and[right['width'],right['height']]==list(size),'GPT nested creative size changed')
                gutter=(width-page.evaluate("jQuery('.navbar-dark').length?jQuery('.navbar-dark').width():jQuery('.tip-header .tip-header-top .container').width()"))/2
                if size[0]==480:
                    check(abs(left['x']-(gutter-486))<1,'Original480px left geometry changed')
                    check(abs(left['visibleWidth']-(gutter-6))<1,'Original480px left gutter clipping changed')
                    check(abs(right['visibleWidth']-(gutter-10))<1,'Original480px right geometry changed')
                elif control:check(left['visibleWidth']<size[0]-1,'Frozen3372 must reproduce narrow Branding clipping')
                else:
                    check(abs(left['visibleWidth']-size[0])<1,'Narrow left Branding is clipped: '+str(left))
                    check(abs(left['right']-(left['contentLeft']-6))<1,'Left Branding lost its6px content gap: '+str(left))
                if size[0]<480:check(abs(right['visibleWidth']-size[0])<1,'Right Branding changed')
                if baseline:
                    old=next(row for row in baseline if row['template']==template and row['viewport']==width and row['size']==list(size))
                    for key in ['x','right','width','height','visibleWidth']:
                        check(abs(right[key]-old['right'][key])<1,'Right Branding geometry changed: '+key)
                        if size[0]==480:check(abs(left[key]-old['left'][key])<1,'Original480left geometry changed: '+key)
                clean(page,attempts,errors)
                results.append({'file':file_name,'template':template,'viewport':width,'size':list(size),'passed':True,'left':left,'right':right,'control':control})
                if hasattr(templates,'branding_trace'):results[-1]['stageTrace']=templates.branding_trace(page)
            except Exception as exc:
                failed={'file':file_name,'template':template,'viewport':width,'size':list(size),'passed':False,'error':str(exc)[:2000],'control':control}
                # Preserve the failed assertion; capture its physical/request state
                # so the next native CI failure can be diagnosed without guessing.
                if ctx:
                    try:
                        if hasattr(templates,'capture_branding_stage'):
                            templates.capture_branding_stage(page,'branding-assertion-failed')
                            failed['stageTrace']=templates.branding_trace(page)
                        failed['requestRows']=qa.request_rows(page)
                        failed['physicalState']=page.evaluate("""() => ({
                          visibility:document.visibilityState,viewport:[innerWidth,innerHeight],
                          hosts:[...document.querySelectorAll('[id=Branding_Left],[id=Branding_Right]')].map(e=>{
                            const r=e.getBoundingClientRect(),s=getComputedStyle(e);
                            return {id:e.id,rect:{x:r.x,y:r.y,width:r.width,height:r.height},
                              display:s.display,visibility:s.visibility,iframeCount:e.querySelectorAll('iframe').length,
                              ancestors:[...function*(n){for(let p=n.parentElement;p&&p!==document.body;p=p.parentElement)yield p;}(e)].map(p=>{
                                const q=p.getBoundingClientRect(),t=getComputedStyle(p);return {id:p.id,className:p.className,
                                  width:q.width,height:q.height,display:t.display,visibility:t.visibility,overflowX:t.overflowX};})};
                          }),slots:window.__fixture?.slots?.map(s=>({id:s.id,path:s.path}))||[]
                        })""")
                    except Exception as diagnostic_error:failed['diagnosticError']=str(diagnostic_error)[:500]
                results.append(failed)
            finally:
                if hasattr(templates,'capture_branding_stage'):templates.branding_trace_enabled=trace_enabled
                if ctx:ctx.close()
                results[-1]['durationSeconds']=round(time.monotonic()-started,3)
                print('branding',json.dumps(results[-1]),flush=True)
    return results

def sticky_cases(browser,source,file_name,templates):
    results=[]
    for delay in (450,900,10000):
        for consent in (False,True):
            ctx=None
            try:
                ctx,page,attempts,errors=templates.open(browser,source,'category',991,consent_delay=delay,consent=None)
                check(not qa.request_rows(page),'Delayed CMP or timeout granted consent')
                data=json.loads(json.dumps(qa.DECIDED))
                if consent:data.update(tcString='synthetic-grant',purpose={'consents':{'1':True,'3':True,'4':True}},vendor={'consents':{'755':True}})
                page.evaluate('d=>__emitCmp(d)',data);advance(page,1800)
                rows=qa.request_rows(page,'Sticky');check(len(rows)==1,'Sticky initial request missing or duplicated after CMP decision')
                check(not rows[0]['hiddenReasons']['disallowed'],'Sticky requested through a hidden ancestor')
                settled=wait_sticky_render(page,complete=True)
                check(page.evaluate("()=>{const e=document.getElementById('Adhesion'),s=getComputedStyle(e);return s.display!=='none'&&s.visibility==='visible'&&e.getBoundingClientRect().height>0;}"),'Filled Sticky did not become visible')
                clean(page,attempts,errors)
                results.append({'file':file_name,'case':'CMP-delay-and-filled-Sticky','delayMs':delay,'granted':consent,'passed':True,'wireDiagnostics':rows[0]['hiddenReasons'],'renderSettlement':settled})
            except Exception as exc:results.append({'file':file_name,'case':'CMP-delay-and-filled-Sticky','delayMs':delay,'granted':consent,'passed':False,'error':str(exc)[:1800]})
            finally:
                if ctx:ctx.close()
    ctx=None
    try:
        ctx,page,attempts,errors=templates.open(browser,source,'category',991,hide_sticky=True)
        check(not qa.request_rows(page,'Sticky'),'Sticky requested through an actually hidden ancestor')
        page.evaluate("document.getElementById('hidden-sticky-ancestor').hidden=false");advance(page,1800)
        check(len(qa.request_rows(page,'Sticky'))==1,'Revealed Sticky missing or duplicated')
        clean(page,attempts,errors)
        results.append({'file':file_name,'case':'hidden-Sticky-ancestor-rejected-until-reveal','passed':True})
    except Exception as exc:results.append({'file':file_name,'case':'hidden-Sticky-ancestor-rejected-until-reveal','passed':False,'error':str(exc)[:1800]})
    finally:
        if ctx:ctx.close()
    return results

def lifecycle_cases(browser,source,file_name,templates):
    results=[]
    def case(name,fn):
        try:results.append({'file':file_name,'case':name,'passed':True,**(fn()or{})})
        except Exception as exc:
            failed={'file':file_name,'case':name,'passed':False,'error':str(exc)[:2400]}
            if isinstance(exc,initial_branding.BrandingInitialFailure):failed['diagnostics']=exc.branding_diagnostics
            results.append(failed)
    path='/34670701/novosti.rs/Branding_Left'
    def narrow(page,size,offset=0):
        row=measure(page,path);check(row and[row['width'],row['height']]==list(size),'Late mapped creative missing')
        check(row['visibleWidth']>=size[0]-1,'Late/changed narrow Branding clipped')
        check(abs(row['right']-(row['contentLeft']-6+offset))<1,'Late/changed Branding lost its content gap')
        return row
    def nofill_remove():
        ctx,page,attempts,errors=templates.open(browser,source,'homepage',1600,[120,600])
        try:
            first=qa.request_rows(page,'Branding_Left');check(len(first)==1,'Missing initial Branding')
            page.evaluate("()=>{window.__priorBranding=__fixture.slots.find(s=>s.path==='/34670701/novosti.rs/Branding_Left');window.__originalBrandingDiv=document.getElementById('Branding_Left');}")
            page.evaluate('p=>__qaRender(p,[160,600])',path);advance(page,500);narrow(page,(160,600))
            page.evaluate('p=>__qaRender(p,[160,600],true)',path);advance(page,1000)
            check(measure(page,path)is None,'No-fill retained a synthetic creative')
            check(page.evaluate("document.querySelector('.banner-left').style.getPropertyValue('margin-left')")== '','No-fill retained the wrapper-owned left offset')
            check(len(qa.request_rows(page,'Branding_Left'))==1,'No-fill retried a no-refresh Branding')
            page.evaluate('p=>__qaRender(p,[120,600])',path);advance(page,500);narrow(page,(120,600))
            page.evaluate("document.getElementById('Branding_Left').remove()");advance(page,900)
            check(page.evaluate('__fixture.destroyed.includes(__priorBranding)'),'Removed Branding retained its GPT slot')
            page.evaluate("()=>{const e=document.createElement('div');e.id='Branding_Left';e.className='wrapperAd';document.querySelector('.banner-left').appendChild(e);}");advance(page,1200)
            narrow(page,(120,600));check(len(qa.request_rows(page,'Branding_Left'))==2,'Late replacement did not initialize exactly once')
            page.evaluate("__emitGpt('slotRenderEnded',{slot:__priorBranding,isEmpty:true,size:null})");advance(page,600)
            narrow(page,(120,600));check(len(qa.request_rows(page,'Branding_Left'))==2,'Stale removed Branding callback caused another request')
            clean(page,attempts,errors)
        finally:ctx.close()
    case('nested-late-render-no-fill-removal-replacement-and-stale-event',nofill_remove)
    def resize():
        ctx,page,attempts,errors=templates.open(browser,source,'homepage',1600,[120,600])
        try:
            narrow(page,(120,600))
            for width in [1899,1900,1920]:
                page.set_viewport_size({'width':width,'height':950});page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.resizeBranding()');advance(page,900)
                narrow(page,(120,600));check(len(qa.request_rows(page,'Branding_Left'))==1,'Resize refreshed a no-refresh Branding')
            page.evaluate('p=>__qaRender(p,[300,600])',path);advance(page,500);narrow(page,(300,600))
            page.evaluate("window.__beforeThreshold=__fixture.slots.find(s=>s.path==='/34670701/novosti.rs/Branding_Left')")
            page.set_viewport_size({'width':1599,'height':950});page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.resizeBranding()');advance(page,1000)
            check(page.evaluate('__fixture.destroyed.includes(__beforeThreshold)'),'Branding remained active below1600')
            check(len(qa.request_rows(page,'Branding_Left'))==1,'Hidden threshold sent a request')
            page.set_viewport_size({'width':1600,'height':950});page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.resizeBranding()');advance(page,1400)
            narrow(page,(120,600));check(len(qa.request_rows(page,'Branding_Left'))==2,'Returning eligible physical slot initialized more than once')
            clean(page,attempts,errors)
        finally:ctx.close()
    case('resize-preserves-fill-and1600-threshold-lifecycle',resize)
    for transform,offset in [('translateY(7px)',0),('translateX(11px)',11)]:
        def transformed(transform=transform,offset=offset):
            ctx,page,attempts,errors=templates.open(browser,source,'homepage',1600,[120,600],transform=transform)
            try:
                check(page.evaluate("document.querySelector('.banner-left').style.transform")==transform,'Wrapper overwrote publisher transform')
                row=narrow(page,(120,600),offset)
                check(page.evaluate("document.querySelector('.banner-left').style.transform")==transform,'Alignment changed existing transform after render')
                clean(page,attempts,errors);return {'publisherTransform':transform,'measured':row}
            finally:ctx.close()
        case('existing-publisher-transform-'+transform,transformed)
    def existing_margin():
        ctx,page,attempts,errors=templates.open(browser,source,'homepage',1600,[120,600],consent=None)
        try:
            page.evaluate("document.querySelector('.banner-left').style.setProperty('margin-left','13px','important')")
            page.evaluate('d=>__emitCmp(d)',qa.DECIDED);advance(page,1500);narrow(page,(120,600),13)
            page.evaluate('p=>__qaRender(p,[120,600],true)',path);advance(page,700)
            check(page.evaluate("()=>{const s=document.querySelector('.banner-left').style;return s.getPropertyValue('margin-left')==='13px'&&s.getPropertyPriority('margin-left')==='important';}"),'No-fill failed to restore publisher margin/priority')
            clean(page,attempts,errors)
        finally:ctx.close()
    case('publisher-margin-priority-restored-after-no-fill',existing_margin)
    def foreign_iframe():
        ctx,page,attempts,errors=templates.open(browser,source,'homepage',1600,[120,600])
        setup=None;stage='initial-owned-branding'
        capture=lambda:page.evaluate(initial_branding.STATE,{'path':path,'code':'Branding_Left'})
        try:
            # Native layout/paint callbacks can arrive after the fixed advance.
            # Yield only real IO/paint within the existing virtual-clock budget.
            # Require the existing owned request and creative before mutation.
            setup=initial_branding.settle_initial(capture,page.wait_for_timeout)
            check(len(qa.request_rows(page,'Branding_Left'))==1,'Missing or repeated initial Branding')
            narrow(page,(120,600))
            stage='foreign-iframe-insertion'
            page.evaluate("()=>{const slot=__fixture.slots.find(s=>s.path==='/34670701/novosti.rs/Branding_Left');if(!slot)throw Error('Validated initial Branding slot disappeared');const host=document.getElementById(slot.id),wrapper=host?.querySelector('[data-synthetic-gpt-wrapper]');if(!wrapper)throw Error('Validated initial Branding wrapper disappeared');wrapper.remove();const f=document.createElement('iframe');f.id='publisher-owned-frame';f.width='90';f.height='60';f.srcdoc='<!doctype html><title>Publisher frame</title>';host.appendChild(f);window.__foreignStyle=f.style.cssText;}");advance(page,700)
            check(page.evaluate("document.querySelector('.banner-left').style.getPropertyValue('margin-left')")== '','Foreign publisher iframe kept GPT-owned alignment alive')
            stage='late-GPT-render'
            page.evaluate('p=>__qaRender(p,[120,600])',path);advance(page,700);narrow(page,(120,600))
            check(page.evaluate("()=>{const f=document.getElementById('publisher-owned-frame');return f&&f.width==='90'&&f.height==='60'&&f.style.cssText===__foreignStyle;}"),'Wrapper altered the foreign publisher iframe')
            check(len(qa.request_rows(page,'Branding_Left'))==1,'Foreign/late iframe caused another native request')
            clean(page,attempts,errors)
            return {'initialSetup':setup}
        except Exception as exc:
            diagnostic={'stage':stage,'setup':setup or getattr(exc,'branding_diagnostics',None)}
            try:diagnostic['failureState']=capture()
            except Exception as capture_error:diagnostic['captureError']=str(capture_error)[:500]
            raise initial_branding.BrandingInitialFailure(str(exc),diagnostic) from exc
        finally:ctx.close()
    case('foreign-iframe-does-not-own-alignment-late-GPT-does',foreign_iframe)
    def carousel():
        ctx,page,attempts,errors=templates.open(browser,source,'homepage',320)
        try:
            page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.initializeCarousel()');advance(page,500)
            nav="()=>{const e=document.getElementById('Citulje_P1'),item=e.closest('.owl-item');document.querySelector('.obituary-slider').scrollIntoView({block:'center'});jQuery('.obituary-slider').trigger('to.owl.carousel',[[...item.parentElement.children].indexOf(item),0,true]);}"
            page.evaluate(nav);advance(page,1000)
            check(not qa.request_rows(page,'Citulje_P1'),'300px Citulje requested while only298px can be shown')
            before=page.evaluate("__AD_NOVOSTI_READINESS.inspect('Citulje_P1')")
            page.set_viewport_size({'width':390,'height':950});page.evaluate("dispatchEvent(new Event('orientationchange'));jQuery('.obituary-slider').trigger('refresh.owl.carousel')");advance(page,900)
            page.evaluate(nav);advance(page,1200)
            after=page.evaluate("()=>{const e=document.getElementById('Citulje_P1'),p=e.closest('.owl-stage-outer');return {readiness:__AD_NOVOSTI_READINESS.inspect('Citulje_P1'),outer:e.getBoundingClientRect().toJSON(),clip:p.getBoundingClientRect().toJSON(),scrollLeft:p.scrollLeft};}")
            check(len(qa.request_rows(page,'Citulje_P1'))==1,'Eligible carousel did not initialize exactly once after orientation: '+str({'requests':len(qa.request_rows(page,'Citulje_P1')),'state':after}))
            row=measure(page,'/34670701/citulje.novosti.rs/P1');check(row and row['visibleWidth']>=300-1,'Admitted Citulje remains horizontally clipped')
            page.evaluate("window.__carouselSlot=__fixture.slots.find(s=>s.path==='/34670701/citulje.novosti.rs/P1');jQuery('.obituary-slider').trigger('to.owl.carousel',[0,0,true])");advance(page,500)
            page.evaluate(nav);advance(page,65000)
            check(len(qa.request_rows(page,'Citulje_P1'))==1,'Carousel move or no-refresh clock caused another request')
            check(page.evaluate('__fixture.slots.includes(__carouselSlot)'),'Carousel visibility move retired the existing slot')
            clean(page,attempts,errors);return {'heldAt320':before,'filledAt390':row}
        finally:ctx.close()
    case('carousel298px-hold-rotate390-fill-once-and-no-refresh',carousel)
    for code in ['Billboard','P2']:
        def queued(code=code):
            previous=qa.native_context.__globals__['mapped_stub'];qa.native_context.__globals__['mapped_stub']=nested_stub
            try:
                html=qa.reference.HEAD+'<div id="fit-boundary" style="width:350px;overflow:hidden">'+qa.reference.markup(code)+'</div></body></html>'
                ctx,page,attempts,errors=qa.native_context(browser,width=390,source=source,html=html,decided=False)
            finally:qa.native_context.__globals__['mapped_stub']=previous
            try:
                check(page.evaluate('code=>__AD_NOVOSTI_READINESS.inspect(code).admitted.length>0',code),'Race fixture did not start eligible')
                page.evaluate("window.__heldGPT=[];window.__pushGPT=googletag.cmd.push;googletag.cmd.push=fn=>__heldGPT.push(fn)")
                page.evaluate('d=>__emitCmp(d)',qa.DECIDED);advance(page,1500)
                held=page.evaluate("__heldGPT.filter(fn=>typeof fn==='function').length");check(held>0,'Race fixture did not hold queued GPT work')
                page.evaluate("document.getElementById('fit-boundary').style.width='150px'");advance(page,700)
                check(page.evaluate('code=>__AD_NOVOSTI_READINESS.inspect(code).admitted.length===0',code),'Race fixture failed to become no-fit')
                page.evaluate("()=>{googletag.cmd.push=__pushGPT;const q=__heldGPT.splice(0);q.filter(fn=>typeof fn==='function').forEach(fn=>fn());}");advance(page,700)
                check(not qa.request_rows(page,code),'Queued native send escaped the no-fit boundary')
                page.evaluate("document.getElementById('fit-boundary').style.width='350px'");advance(page,1800)
                diagnostics=page.evaluate("code=>({readiness:__AD_NOVOSTI_READINESS.inspect(code),slotCount:__fixture.slots.length,lazy:window.__AD_LAZY_WIRED,initial:window.__AD_INITIAL_ATF})",code)
                check(len(qa.request_rows(page,code))==1,'Held queued request failed to recover once: '+str(diagnostics))
                clean(page,attempts,errors);return {'heldCallbacks':held,'recovered':diagnostics}
            finally:ctx.close()
        case('queued-GPT-fit-no-fit-fit-recovery-'+code,queued)
    return results

def alias_case(browser,source,file_name):
    previous=qa.native_context.__globals__['mapped_stub'];qa.native_context.__globals__['mapped_stub']=nested_stub
    try:
        html=qa.reference.HEAD+'<div id="alias-fit" style="width:350px;overflow:hidden"><div class="bnr"><div class="text-center"><div id="P1" class="wrapperAd"></div></div></div><div class="bnr"><div class="text-center"><div id="slot:box" class="wrapperAd"></div></div></div></div></body></html>'
        ctx,page,attempts,errors=qa.native_context(browser,width=390,source=source,html=html)
    finally:qa.native_context.__globals__['mapped_stub']=previous
    try:
        paths=page.evaluate('__fixture.wire.map(r=>r.path)')
        check(set(paths)=={qa.UNITS['Billboard']['gam_path'],qa.UNITS['P1']['gam_path']}and len(paths)==2,'Physical/logical collision changed GAM identity or request count')
        views=page.evaluate("()=>({billboard:__AD_NOVOSTI_READINESS.inspect('Billboard'),p1:__AD_NOVOSTI_READINESS.inspect('P1'),physical:__AD_NOVOSTI_READINESS.inspect('slot:box')})")
        check(views['billboard']['code']=='Billboard'and views['p1']['code']=='P1'and views['physical']['code']=='P1','Inspector confused physical and logical bindings')
        check(page.evaluate("()=>{const copy=__AD_NOVOSTI_READINESS.inspect('Billboard');copy.admitted[0][0]=99999;return __AD_NOVOSTI_READINESS.inspect('Billboard').admitted[0][0]!==99999;}"),'Readonly inspector mutated live admitted sizes')
        page.evaluate("document.getElementById('alias-fit').style.width='150px'");advance(page,600)
        page.evaluate("document.getElementById('alias-fit').style.width='350px'");advance(page,800)
        check(len(qa.request_rows(page))==2,'Alias size eligibility changes caused another initial request')
        clean(page,attempts,errors)
        return {'file':file_name,'case':'escaped-physicalID-cross-code-collision-and-readonly-inspector','passed':True,'inspections':views}
    except Exception as exc:return {'file':file_name,'case':'escaped-physicalID-cross-code-collision-and-readonly-inspector','passed':False,'error':str(exc)[:2000]}
    finally:ctx.close()

def ordinary_matrix(browser,source,file_name,templates):
    results=[]
    for width in WIDTHS:
        for template in templates.rows:
            ctx=None;started=time.monotonic()
            try:
                ctx,page,attempts,errors=templates.open(browser,source,template,width,largest=True)
                if page.evaluate("Boolean(document.querySelector('.obituary-slider'))"):
                    page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.initializeCarousel()');advance(page,400)
                    page.evaluate("()=>{const e=document.getElementById('Citulje_P1');if(e){document.querySelector('.obituary-slider').scrollIntoView({block:'center'});const item=e.closest('.owl-item');jQuery('.obituary-slider').trigger('to.owl.carousel',[[...item.parentElement.children].indexOf(item),0,true]);}}")
                    advance(page,700)
                qa.scroll_all(page)
                # Initial requests and every admitted numeric size must fit. A
                # size is rendered only into its existing mocked native slot;
                # manual render events do not make additional demand requests.
                initial=measure(page)
                admitted=page.evaluate("()=>__fixture.slots.filter(s=>!s.path.includes('/Branding_')).map(s=>{const rows=s.mapping.slice().sort((a,b)=>b[0][0]-a[0][0]||b[0][1]-a[0][1]);const selected=rows.find(r=>innerWidth>=r[0][0]&&innerHeight>=r[0][1]);return {path:s.path,nativeId:s.id,sizes:selected?.[1]||s.sizes};})")
                for required in ['Billboard']+(['P1']if width!=992 else[]):
                    required_slot=next((row for row in admitted if row['path']==qa.UNITS[required]['gam_path']),None)
                    check(required_slot and any(isinstance(size,list)for size in required_slot['sizes']),'Fitting ordinary '+required+' inventory was suppressed at '+str(width))
                    initial_rows=[row for row in qa.request_rows(page,required)if row['targeting'].get('refresh_bucket')==['initial']]
                    check(len(initial_rows)==1,'Fitting '+required+' must initialize exactly once at '+str(width))
                measurements=[]
                for slot in admitted:
                    configured=configured_sizes(slot['path'],width)
                    for size in slot['sizes']:
                        check(size in configured,'Runtime invented a GAM size/fluid format: '+str(slot))
                        if not isinstance(size,list):continue
                        page.evaluate('x=>__qaRender(x.path,x.size)',{'path':slot['path'],'size':size})
                        row=measure(page,slot['path']);check(row,'Admitted format did not render')
                        check([row['width'],row['height']]==size,'Creative scaled instead of being admitted correctly')
                        check(row['visibleWidth']>=size[0]-1,'Admitted creative exceeds available clipping width: '+str(row))
                        measurements.append({'path':slot['path'],'size':size,'visibleWidth':row['visibleWidth']})
                if width==992:
                    p_paths={qa.UNITS[code]['gam_path']for code in qa.reference.P_GROUP}
                    check(not any(row['path']in p_paths for row in admitted),'Hidden992P gap requested')
                if width==1599:check(not any('/Branding_'in row['path']for row in initial),'Branding requested below1600')
                advance(page,250);clean(page,attempts,errors)
                check(page.evaluate('Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)<=__qaPageWidthBeforeFill+1'),'Admitted ordinary formats expanded the publisher page width')
                results.append({'file':file_name,'template':template,'viewport':width,'passed':True,'admittedSlots':len(admitted),'sizesTested':measurements})
            except Exception as exc:results.append({'file':file_name,'template':template,'viewport':width,'passed':False,'error':str(exc)[:2200]})
            finally:
                if ctx:ctx.close()
                results[-1]['durationSeconds']=round(time.monotonic()-started,3)
                print('ordinary',json.dumps(results[-1]),flush=True)
    return results

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('directory',type=Path);p.add_argument('--control-dir',type=Path)
    p.add_argument('--original-templates',type=Path,default=ROOT/'tests/support/novosti-original-templates3372')
    p.add_argument('--inputs',type=Path);p.add_argument('--json',type=Path,required=True)
    p.add_argument('--skip-regressions',action='store_true');p.add_argument('--skip-ordinary',action='store_true')
    args=p.parse_args();args.json.parent.mkdir(parents=True,exist_ok=True)
    templates=Templates(args.original_templates)
    inputs=json.loads(args.inputs.read_text())if args.inputs else{}
    report={'schemaVersion':1,'scope':'Local native Chromium, synthetic GPT/CMP, all network blocked, unchanged downloaded files; no live GAM claim','origin':inputs.get('packageOrigin','provided unchanged package'),'runtime':inputs.get('runtime'),'files':{},'branding':[],'ordinary':[],'controls':[],'reference':[],'transitions':[],'advanced':[],'original':[],'lifecycle':[],'sticky':[],'aliases':[]}
    with sync_playwright()as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']);report['chromium']=browser.version
        for name in ['ads.js','ads.min.js']:
            raw=(args.directory/name).read_bytes();source=raw.decode();report['files'][name]={'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw)}
            baseline=branding_matrix(browser,(args.control_dir/name).read_text(),name,templates,True)if args.control_dir else[]
            report['controls']+=baseline
            report['branding']+=branding_matrix(browser,source,name,templates,baseline=baseline)
            report['sticky']+=sticky_cases(browser,source,name,templates)
            report['lifecycle']+=lifecycle_cases(browser,source,name,templates)
            report['lifecycle']+=life.run(browser,source,name,SimpleNamespace(qa=qa,check=check,advance=advance,nested_stub=nested_stub,replace_once=replace_once,clean=clean))
            if inputs.get('aliasCollision'):report['aliases'].append(alias_case(browser,(Path(inputs['aliasCollision'])/name).read_text(),name))
            if not args.skip_ordinary:report['ordinary']+=ordinary_matrix(browser,source,name,templates)
            if not args.skip_regressions:
                for width in qa.WIDTHS:
                    row=qa.reference.test_case(browser,source,width)
                    report['reference'].append({'file':name,**row})
                    print('reference',name,width,row['received'],'/',row['expected'],row['errors'],flush=True)
                row=qa.transitions.run(browser,source);report['transitions'].append({'file':name,**row})
                previous=qa.native_context.__globals__['mapped_stub']
                qa.native_context.__globals__['mapped_stub']=lambda:nested_stub(nested=False)
                try:
                    report['advanced']+=qa.advanced_cases(browser,source,name,inputs.get('variants',{}))
                    report['original']+=qa.original_cases(browser,source,name,args.original_templates)
                finally:qa.native_context.__globals__['mapped_stub']=previous
        browser.close()
    rows=[row for key in ['branding','ordinary','controls','reference','transitions','advanced','original','lifecycle','sticky','aliases']for row in report[key]]
    report['failures']=[row for row in rows if row.get('passed')is False or row.get('errors')]
    report['passed']=not report['failures'];args.json.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':report['passed'],'groups':{key:len(report[key])for key in ['branding','ordinary','controls','reference','transitions','advanced','original','lifecycle','sticky','aliases']},'failures':report['failures']}),flush=True)
    return int(not report['passed'])

if __name__=='__main__':raise SystemExit(main())
