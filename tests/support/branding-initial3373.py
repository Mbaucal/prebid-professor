"""Read-only initial Branding observations for the historical geometry scenario."""

STATE = r'''({path,code}) => {
  const f=window.__fixture,slots=(f?.slots||[]).filter(s=>s.path===path);
  const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
  const style=e=>{const s=getComputedStyle(e);return {display:s.display,visibility:s.visibility,opacity:s.opacity,
    overflowX:s.overflowX,position:s.position,marginLeft:s.marginLeft,transform:s.transform};};
  const inspect=api=>{try{return api?.inspect?JSON.parse(JSON.stringify(api.inspect(code))):null;}catch(e){return {error:String(e).slice(0,500)};}};
  const nodes=[...document.querySelectorAll('[id='+JSON.stringify(code)+']')].slice(0,8);
  return {at:Date.now(),visibility:document.visibilityState,viewport:[innerWidth,innerHeight],scroll:[scrollX,scrollY],
    gptReady:window.googletag?.apiReady===true,
    slotCount:slots.length,requestCount:(f?.wire||[]).filter(r=>r.path===path).length,
    slots:slots.slice(0,4).map(s=>{const h=document.getElementById(s.id),wrappers=h?[...h.querySelectorAll('[data-synthetic-gpt-wrapper]')]:[],
      frames=h?[...h.querySelectorAll('iframe[data-synthetic-creative]')]:[];
      return {id:s.id,path:s.path,hostConnected:!!h?.isConnected,wrapperCount:wrappers.length,
        frames:frames.slice(0,4).map(e=>({...rect(e),style:style(e)}))};}),
    requests:(f?.wire||[]).filter(r=>r.path===path).slice(0,4).map(r=>({nativeId:r.nativeId,at:r.at,creativeSize:r.creativeSize,hiddenAtSend:r.hiddenAtSend})),
    physical:nodes.map(e=>({id:e.id,connected:e.isConnected,rect:rect(e),style:style(e),
      ancestors:[...function*(n){for(let p=n.parentElement,count=0;p&&p!==document.body&&count++<8;p=p.parentElement)yield p;}(e)]
        .map(p=>({id:p.id,className:p.className,rect:rect(p),style:style(p)}))})),
    readiness:inspect(window.__AD_LAYOUT_READINESS||window.__AD_NOVOSTI_READINESS),
    recovery:inspect(window.__AD_CONTAINER_READINESS),
    consent:window.__AD_CMP?.snapshot?window.__AD_CMP.snapshot():null,
    errors:(f?.errors||[]).slice(0,5),forbidden:(f?.forbidden||[]).slice(0,5)};
}'''


class BrandingInitialFailure(AssertionError):
    def __init__(self, message, diagnostics):
        super().__init__(message)
        self.branding_diagnostics = diagnostics


def settle_initial(read, settle_io, *, expected_size=(120, 600), polls=60):
    """Yield at most 1500 ms of real IO; never explicitly advance the clock or mutate a page.

    This is only the fixture precondition. A missing request/creative still
    fails, and any initial missing state remains in both success/failure data.
    """
    if type(polls) is not int or not 1 <= polls <= 60:
        raise ValueError('Use the bounded Branding setup budget')
    first, owned = read(), None
    value = first
    for attempt in range(polls + 1):
        detail = {'initial': first, 'last': value, 'polls': attempt, 'realYieldMs': attempt * 25,
                  'explicitClockAdvanceMs': 0}
        def fail(message):
            raise BrandingInitialFailure(message, detail)
        if value.get('viewport') != first.get('viewport') or value.get('scroll') != first.get('scroll'):
            fail('Initial Branding settlement changed publisher viewport or scroll')
        if value.get('errors') or value.get('forbidden'):
            fail('Initial Branding fixture reported a runtime or forbidden-call error')
        if value.get('slotCount', 0) > 1 or value.get('requestCount', 0) > 1:
            fail('Initial Branding fixture repeated its owned slot or request')
        slots = value.get('slots', [])
        if len(slots) == 1:
            if owned is not None and slots[0].get('id') != owned:
                fail('Initial Branding settlement replaced its native slot')
            owned = slots[0].get('id')
            frames = slots[0].get('frames', [])
            if (value.get('visibility') == 'visible' and value.get('gptReady') is True
                    and value.get('slotCount') == value.get('requestCount') == 1
                    and slots[0].get('hostConnected') is True and slots[0].get('wrapperCount') == 1
                    and len(frames) == 1 and all(abs(frames[0].get(key, -1) - expected) < .5
                        for key, expected in zip(('width', 'height'), expected_size))):
                return detail
        if attempt == polls:
            fail('Initial Branding owned slot, request and mapped creative did not settle')
        settle_io(25)
        value = read()
