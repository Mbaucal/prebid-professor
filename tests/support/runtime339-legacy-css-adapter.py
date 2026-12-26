"""Versioned 339 captured-CSS precondition; native CSSOM is observed, never patched.

The historical open function is copied below with exactly one guard replaced.
Its Chromium-specific count becomes exact CSS identity plus a clean same-engine
parser baseline. Read-only observations at the existing timing checkpoints expose
native layout/readiness state without adding waits or clock advances. Every
following layout, consent and geometry assertion stays unchanged.
"""
import gzip
import hashlib
import inspect
import json

FROZEN_OPEN_SHA256 = '58c3cb13b60d93f169a96b55069a39c0f1dd639a7c28367752e62edb10e35dd7'
CSS_SHA256 = 'ccb98834da046ff021060fdf58c0774017ed645eb78f9780c685fd6f47dcb92f'
CSS_GZIP_SHA256 = 'aaf5edd24f974044c2af68c38206b518ed170a95075acec246e1d2b7058c779f'
CSS_BYTES = 571089
STYLE = '(node)=>({cssText:node.textContent,ruleCount:node.sheet.cssRules.length})'
CONTROLS = '''() => ({
 bodyMargin:getComputedStyle(document.body).margin,
 flexDisplay:getComputedStyle(document.getElementById('css-flex')).display,
 mobileDisplay:getComputedStyle(document.getElementById('css-mobile')).display,
 asideDisplay:getComputedStyle(document.getElementById('css-aside')).display,
 containerWidth:getComputedStyle(document.getElementById('css-container')).width
})'''
# This expression observes current native DOM/CSS and existing runtime inspectors.
# It registers no observers/listeners and never invokes a runtime prepare/wake path.
BRANDING_STAGE_STATE = r'''() => {
 const codes=['Branding_Left','Branding_Right'],fixture=window.__fixture;
 const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
 const style=e=>{const s=getComputedStyle(e);return {display:s.display,visibility:s.visibility,opacity:s.opacity,
   position:s.position,overflowX:s.overflowX,overflowY:s.overflowY,width:s.width,minWidth:s.minWidth,maxWidth:s.maxWidth,
   boxSizing:s.boxSizing,paddingLeft:s.paddingLeft,paddingRight:s.paddingRight,marginLeft:s.marginLeft,
   left:s.left,right:s.right,transform:s.transform,clip:s.clip,clipPath:s.clipPath,
   inlineWidth:e.style.getPropertyValue('width'),inlineMinWidth:e.style.getPropertyValue('min-width'),
   inlineMinWidthPriority:e.style.getPropertyPriority('min-width')};};
 const inspect=(api,code)=>{try{return api?.inspect?JSON.parse(JSON.stringify(api.inspect(code))):null;}
   catch(e){return {diagnosticError:String(e).slice(0,300)};}};
 const snapshot=api=>{try{return api?.snapshot?JSON.parse(JSON.stringify(api.snapshot())):null;}
   catch(e){return {diagnosticError:String(e).slice(0,300)};}};
 const slots=fixture?.slots||[],wire=fixture?.wire||[];
 return {at:Date.now(),documentReadyState:document.readyState,visibility:document.visibilityState,
   viewport:[innerWidth,innerHeight],scroll:[scrollX,scrollY],gptReady:window.googletag?.apiReady===true,
   fixture:{slotCount:slots.length,requestCount:wire.length,
     slots:slots.slice(0,48).map(s=>({id:s.id,path:s.path,hostConnected:!!document.getElementById(s.id)?.isConnected})),
     requests:wire.slice(0,48).map(r=>({path:r.path,nativeId:r.nativeId,at:r.at,creativeSize:r.creativeSize,
       hiddenAtSend:r.hiddenAtSend})),errors:(fixture?.errors||[]).slice(0,5),forbidden:(fixture?.forbidden||[]).slice(0,5)},
   branding:codes.map(code=>({code,
     physical:[...document.querySelectorAll('[id='+JSON.stringify(code)+']')].slice(0,4).map(e=>({id:e.id,
       connected:e.isConnected,rect:rect(e),clientWidth:e.clientWidth,clientHeight:e.clientHeight,style:style(e),
       iframeCount:e.querySelectorAll('iframe').length,
       ancestors:[...function*(n){for(let p=n.parentElement,c=0;p&&p!==document.body&&c++<8;p=p.parentElement)yield p;}(e)]
         .map(p=>({id:p.id,className:p.className,rect:rect(p),clientWidth:p.clientWidth,style:style(p)}))})),
     readiness:inspect(window.__AD_LAYOUT_READINESS||window.__AD_NOVOSTI_READINESS,code),
     recovery:inspect(window.__AD_CONTAINER_READINESS,code)})),
   publisher:snapshot(window.__AD_PUBLISHER_INTEGRATION),consent:snapshot(window.__AD_CMP)};
}'''

CONTROL_HTML = '''<!doctype html><html><head></head><body>
<div class="container" id="css-container"><div class="row"><div class="d-flex" id="css-flex"></div></div></div>
<div class="mobile-bnr"><div class="bnr bnr-vertical-content-mobile" id="css-mobile"></div></div>
<aside class="aside-bar"><div class="aside-inner" id="css-aside"></div></aside>
</body></html>'''


def digest(value):
    return hashlib.sha256(value).hexdigest()


def check(condition, message):
    if not condition:
        raise AssertionError(message)


class NativeCssBaseline:
    def __init__(self, directory, manifest, css, engine):
        self.css, self.engine, self.proof = css, engine, None
        compressed = (directory / manifest['cssGzip']).read_bytes()
        decoded = gzip.decompress(compressed)
        check(digest(compressed) == CSS_GZIP_SHA256, 'Captured CSS gzip checksum changed')
        check(len(decoded) == CSS_BYTES and digest(decoded) == CSS_SHA256, 'Captured CSS bytes changed')
        check(css.encode() == decoded, 'Loaded CSS differs from exact captured bytes')
        check(manifest['sanitizedCssSha256'] == CSS_SHA256, 'Captured CSS manifest checksum changed')

    def fingerprint(self, observed):
        actual = observed['cssText'].encode()
        check(actual == self.css.encode(), 'Injected captured CSS text changed')
        check(len(actual) == CSS_BYTES and digest(actual) == CSS_SHA256, 'Injected CSS checksum changed')
        count = observed['ruleCount']
        check(type(count) is int and count > 0, 'Native stylesheet did not expose its parsed rules')
        return {'cssSha256': digest(actual), 'cssByteSize': len(actual), 'ruleCount': count}

    def baseline(self, browser):
        if self.proof is not None:
            check(self.proof['browserVersion'] == browser.version, 'Captured CSS baseline browser changed')
            return self.proof
        context = browser.new_context(viewport={'width': 1920, 'height': 950}, offline=True, service_workers='block')
        attempts, errors = [], []
        context.route('**/*', lambda route: (attempts.append(route.request.url), route.abort()))
        try:
            page = context.new_page()
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.set_content(CONTROL_HTML)
            style = page.add_style_tag(content=self.css)
            parsed = self.fingerprint(style.evaluate(STYLE))
            controls = {}
            for width in [991, 992, 993, 1920]:
                page.set_viewport_size({'width': width, 'height': 950})
                observed = page.evaluate(CONTROLS)
                check(observed['bodyMargin'] == '0px', 'Captured body margin changed')
                check(observed['flexDisplay'] == 'flex', 'Captured Bootstrap flex rule changed')
                if width == 991:
                    check(observed['mobileDisplay'] == 'flex', 'Captured mobile ad flex rule changed')
                if width == 992:
                    check(observed['asideDisplay'] == 'none', 'Captured 992px aside gap changed')
                if width == 993:
                    check(observed['asideDisplay'] != 'none', 'Captured desktop aside remained hidden')
                if width == 1920:
                    check(observed['containerWidth'] == '1240px', 'Captured desktop content width changed')
                controls[str(width)] = observed
            check(not attempts and not errors, 'Captured CSS baseline made a network request or browser error')
            self.proof = dict(parsed, browser=self.engine, browserVersion=browser.version,
                              historicalChromiumRuleCount=4207, controls=controls)
            return self.proof
        finally:
            context.close()

    def validate(self, browser, style):
        baseline = self.baseline(browser)
        actual = self.fingerprint(style.evaluate(STYLE))
        check(actual['ruleCount'] == baseline['ruleCount'], 'Captured CSS native parse differs from clean same-engine baseline')


def templates_class(previous, engine):
    if digest(inspect.getsource(previous.Templates.open).encode()) != FROZEN_OPEN_SHA256:
        raise AssertionError('Frozen captured-template open function changed; review the 339 adapter')
    qa, nested_stub, advance = previous.qa, previous.nested_stub, previous.advance
    check = previous.check

    class Templates339(previous.Templates):
        def __init__(self, directory):
            super().__init__(directory)
            self.css_parser = NativeCssBaseline(directory, self.manifest, self.css, engine)
            self.open_trace, self.open_trace_page = [], None
            self.branding_trace_enabled = False

        def capture_branding_stage(self, page, stage):
            # Diagnostics cannot satisfy or replace a historical assertion.
            if not self.branding_trace_enabled or self.open_trace_page is not page:
                return
            row = {'stage': stage, 'explicitClockAdvanceMs': 0}
            try:
                row['state'] = page.evaluate(BRANDING_STAGE_STATE)
            except Exception as error:
                row['diagnosticError'] = str(error)[:500]
            self.open_trace.append(row)

        def branding_trace(self, page):
            return list(self.open_trace) if self.open_trace_page is page else []

        def open(self,browser,source,name,width,preferred=None,largest=False,consent_delay=0,consent=True,transform=None,hide_sticky=False):
            previous=qa.native_context.__globals__['mapped_stub']
            qa.native_context.__globals__['mapped_stub']=lambda:nested_stub(preferred,largest)
            try:ctx,page,attempts,errors=qa.native_context(browser,width=width,html=self.gz(self.rows[name]['htmlGzip']),source=None)
            finally:qa.native_context.__globals__['mapped_stub']=previous
            self.open_trace, self.open_trace_page = [], page
            style=page.add_style_tag(content=self.css)
            self.css_parser.validate(browser,style)
            for script in [self.jquery,self.owl,self.layout]:page.add_script_tag(content=script)
            check(page.evaluate("getComputedStyle(document.body).margin==='0px'"),'Original body margin changed')
            page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.pruneInitialCopies();__NOVOSTI_ORIGINAL_LAYOUT.positionPage()')
            if transform:page.evaluate("t=>document.querySelector('.banner-left').style.transform=t",transform)
            if hide_sticky:page.evaluate("()=>{const e=document.getElementById('Adhesion'),p=document.createElement('div');p.id='hidden-sticky-ancestor';p.hidden=true;e.replaceWith(p);p.appendChild(e);}")
            self.capture_branding_stage(page,'before-wrapper')
            page.add_script_tag(content=source);advance(page,500)
            self.capture_branding_stage(page,'after-wrapper-advance')
            check(not qa.request_rows(page),'Request bypassed pending CMP')
            page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.resizeBranding()');advance(page,350)
            self.capture_branding_stage(page,'after-publisher-resize-advance')
            page.evaluate('window.__qaPageWidthBeforeFill=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)')
            if consent_delay:advance(page,consent_delay)
            self.capture_branding_stage(page,'before-cmp-response')
            if consent is not None:
                data=json.loads(json.dumps(qa.DECIDED))
                if consent:data.update(tcString='synthetic-grant',purpose={'consents':{'1':True,'3':True,'4':True}},vendor={'consents':{'755':True}})
                page.evaluate('d=>__emitCmp(d)',data);advance(page,1500)
            self.capture_branding_stage(page,'after-cmp-checkpoint')
            return ctx,page,attempts,errors

    return Templates339
