"""Native regressions for ownership of an already rendered ordinary creative.

The caller supplies the unchanged generated program and the 3373 QA module.
All demand is the local GPT double. Tests change publisher layout constraints,
not generated code or creative dimensions.
"""

import time

PATH = '/34670701/novosti.rs/P1'

RESIZE_LOG = r"""(() => {
  const Native=window.ResizeObserver;
  window.__lifeRO={instances:[],log:[]};
  window.__lifeRenders=[];
  googletag.pubads().addEventListener('slotRenderEnded',event=>{
    __lifeRenders.push({slot:event.slot,size:event.size,isEmpty:event.isEmpty,
      current:window.adSlots?.P1===event.slot&&__fixture.slots.includes(event.slot),at:Date.now()});
  });
  window.ResizeObserver=class extends Native {
    constructor(callback){super(callback);this.__lifeId=__lifeRO.instances.length;this.__lifeActive=new Set();this.__lifeDisconnected=false;__lifeRO.instances.push(this);}
    observe(node,options){this.__lifeActive.add(node);__lifeRO.log.push({op:'observe',observer:this.__lifeId,node});return super.observe(node,options);}
    unobserve(node){this.__lifeActive.delete(node);__lifeRO.log.push({op:'unobserve',observer:this.__lifeId,node});return super.unobserve(node);}
    disconnect(){this.__lifeDisconnected=true;this.__lifeActive.clear();__lifeRO.log.push({op:'disconnect',observer:this.__lifeId});return super.disconnect();}
  };
})();"""

CAPTURE = r"""path => {
  const slot=__fixture.slots.find(s=>s.path===path);
  if(!slot)throw Error('Missing initial P1 native slot');
  const host=document.getElementById(slot.id),frame=host.querySelector('iframe[data-synthetic-creative]');
  const root=host.querySelector('[data-synthetic-gpt-wrapper]');
  const outer=host.closest('[id="P1"]');
  if(!root||!frame||!outer)throw Error('Missing native nested GPT root/frame/publisher div');
  Object.assign(window,{__lifeSlot:slot,__lifeHost:host,__lifeFrame:frame,__lifeRoot:root,__lifeOuter:outer,__lifeParent:outer.parentElement,
    __lifeInitialKeys:JSON.stringify([...slot.keys])});
  return {nativeId:slot.id,frameWidth:frame.getBoundingClientRect().width,rootId:root.id};
}"""

LIFECYCLE_STATE = r"""() => {
  const constraint=document.getElementById('life-constraint'),rect=constraint.getBoundingClientRect();
  const render=__lifeRenders.filter(event=>event.slot===__lifeSlot&&event.current&&!event.isEmpty).at(-1);
  return {nativeId:__lifeSlot.id,current:window.adSlots?.P1===__lifeSlot&&__fixture.slots.includes(__lifeSlot),
    sameOuter:__lifeOuter.isConnected&&__lifeOuter.parentElement===__lifeParent,
    sameHost:document.getElementById(__lifeSlot.id)===__lifeHost&&__lifeOuter.contains(__lifeHost),
    sameRoot:__lifeHost.querySelector('[data-synthetic-gpt-wrapper]')===__lifeRoot,
    sameFrame:__lifeFrame.isConnected&&__lifeRoot.contains(__lifeFrame),
    frameWidth:Number(__lifeFrame.width),rootWidth:parseFloat(__lifeRoot.style.width),
    rootDisplay:__lifeRoot.style.getPropertyValue('display'),
    keys:JSON.stringify([...__lifeSlot.keys]),initialKeys:__lifeInitialKeys,
    wires:__fixture.wire.filter(row=>row.path==='/34670701/novosti.rs/P1').length,
    constraint:{left:rect.left,top:rect.top,width:rect.width,height:rect.height},scroll:[scrollX,scrollY],
    readiness:__AD_NOVOSTI_READINESS.inspect('P1'),
    render:render?{size:render.size,at:render.at,current:render.current}:null,
    renderEvents:__lifeRenders.map(event=>({id:event.slot.id,current:event.current,size:event.size,isEmpty:event.isEmpty,at:event.at})),
    observerEvents:__lifeRO.log.slice(-12).map(event=>({op:event.op,id:event.node?.id,observer:event.observer}))};
}"""


def run(browser, source, file_name, qa):
    """Return four independent result rows; never modify the supplied program."""
    base = qa.qa
    check, advance = qa.check, qa.advance
    rows = []

    def case(name, fn):
        try:
            rows.append({'file': file_name, 'case': name, 'passed': True, **(fn() or {})})
        except Exception as exc:
            rows.append({'file': file_name, 'case': name, 'passed': False, 'error': str(exc)[:2600]})

    def open_page(largest=False, instrument=False):
        html = (base.reference.HEAD + '<div id="life-constraint" style="width:350px;overflow:hidden">'
                + base.reference.markup('P1') + '</div></body></html>')
        previous = base.native_context.__globals__['mapped_stub']
        def fixture_stub():
            stub = qa.nested_stub(largest=largest)
            # Keep the standard300px first choice. If layout admission removes
            # it, make synthetic demand select the largest remaining format,
            # so the refresh regression actually exercises250px, not200px.
            return qa.replace_once(stub, 'allowed[0]||[300,250];',
                'allowed.slice().sort((a,b)=>b[0]-a[0]||b[1]-a[1])[0]||[300,250];')
        base.native_context.__globals__['mapped_stub'] = fixture_stub
        try:
            ctx, page, attempts, errors = base.native_context(browser, width=390, html=html, source=None)
        finally:
            base.native_context.__globals__['mapped_stub'] = previous
        try:
            if instrument:
                page.add_script_tag(content=RESIZE_LOG)
            page.add_script_tag(content=source)
            advance(page, 800)
            check(not base.request_rows(page), 'Initial lifecycle fixture bypassed pending CMP')
            page.evaluate('d=>__emitCmp(d)', base.DECIDED)
            advance(page, 1800)
            check(len(base.request_rows(page, 'P1')) == 1, 'Lifecycle fixture must start with exactly one native P1 request')
            initial = page.evaluate(CAPTURE, PATH)
            return ctx, page, attempts, errors, initial
        except Exception:
            ctx.close()
            raise

    def constrain(page, width, ms=650):
        page.evaluate('w=>document.getElementById("life-constraint").style.width=w+"px"', width)
        advance(page, ms)

    def assert_hidden_root_only(page):
        state = page.evaluate("""() => ({
          root:__lifeRoot.style.getPropertyValue('display'),
          rootPriority:__lifeRoot.style.getPropertyPriority('display'),
          host:__lifeHost.style.getPropertyValue('display'),outer:__lifeOuter.style.getPropertyValue('display'),
          frame:__lifeFrame.style.getPropertyValue('display'),sameFrame:__lifeFrame.isConnected&&__lifeRoot.contains(__lifeFrame),
          sameSlot:__fixture.slots.includes(__lifeSlot),sameOuter:__lifeOuter.isConnected,
          keysUnchanged:JSON.stringify([...__lifeSlot.keys])===__lifeInitialKeys
        })""")
        check(state['root'] == 'none', 'Non-fitting creative root was not hidden: ' + str(state))
        check(state['host'] != 'none' and state['outer'] != 'none' and state['frame'] != 'none', 'Visibility ownership escaped the actual GPT root: ' + str(state))
        check(state['sameFrame'] and state['sameSlot'] and state['sameOuter'], 'Hiding retired a publisher div, native slot or creative')
        check(state['keysUnchanged'], 'Layout hiding changed request/refresh counters')
        return state

    def assert_same_revealed(page):
        check(page.evaluate("""() => __lifeOuter.isConnected&&__lifeFrame.isConnected&&
          __lifeRoot.contains(__lifeFrame)&&__fixture.slots.includes(__lifeSlot)&&
          getComputedStyle(__lifeRoot).display!=='none'&&
          JSON.stringify([...__lifeSlot.keys])===__lifeInitialKeys"""), 'Refit failed to reveal the same original creative/slot/counters')

    def settle_lifecycle(page, checkpoint, *, hidden):
        # A wire/frame can precede the GPT double's asynchronous render event.
        # Native observers can also enqueue a40ms fake-clock timer after a
        # previous advance. Wait for the exact state, without changing layout.
        started = time.monotonic()
        deadline = started + 1.5
        first = page.evaluate(LIFECYCLE_STATE)
        polls = 0
        while True:
            state = page.evaluate(LIFECYCLE_STATE)
            detail = checkpoint + ': ' + str(state)
            check(time.monotonic() <= deadline, 'Lifecycle settlement deadline exceeded at ' + detail)
            check(all(state[key] for key in ('current', 'sameOuter', 'sameHost', 'sameRoot', 'sameFrame')),
                  'Lifecycle settlement changed publisher/native/creative identity at ' + detail)
            check(state['nativeId'] == first['nativeId'] and state['keys'] == first['keys'] == state['initialKeys']
                  and state['wires'] == first['wires'] == 2,
                  'Lifecycle settlement changed requests or counters at ' + detail)
            check(state['constraint'] == first['constraint'] and state['scroll'] == first['scroll'],
                  'Lifecycle settlement changed publisher geometry or scroll at ' + detail)
            check(state['frameWidth'] == state['rootWidth'] == 300,
                  'Lifecycle replacement must be the actual300px creative at ' + detail)
            expected_budget = 250 if hidden else 350
            check(abs(state['readiness']['budget'] - expected_budget) < .5,
                  'Lifecycle settlement has the wrong available space at ' + detail)
            rendered = state['render'] and state['render']['size'] == [300, 250]
            visible_state = state['rootDisplay'] == 'none' if hidden else state['rootDisplay'] != 'none'
            if rendered and visible_state:
                return {'checkpoint': checkpoint, 'waitRealMs': round((time.monotonic()-started)*1000),
                        'polls': polls, **state}
            page.wait_for_timeout(35)
            page.clock.run_for(80)
            polls += 1

    def hide_refit():
        ctx, page, attempts, errors, initial = open_page(largest=True)
        try:
            check(initial['frameWidth'] == 336, 'Fixture must genuinely start with the admitted336px creative')
            constrain(page, 320)
            hidden = assert_hidden_root_only(page)
            readiness = page.evaluate("__AD_NOVOSTI_READINESS.inspect('P1')")
            check([300, 250] in readiness['admitted'] and [336, 280] not in readiness['admitted'], 'Shrink must retain fitting300px demand while hiding the older336px creative')
            check(len(base.request_rows(page, 'P1')) == 1, 'Layout shrink sent an early native request')
            constrain(page, 350)
            assert_same_revealed(page)
            check(len(base.request_rows(page, 'P1')) == 1, 'Refit sent another initial request')
            qa.clean(page, attempts, errors)
            return {'initial': initial, 'hidden': hidden, 'shrunkReadiness': readiness, 'requests': 1}
        finally:
            ctx.close()
    case('rendered336-fit350-hide320-refit350-preserves-identity', hide_refit)

    def standard_refresh():
        ctx, page, attempts, errors, initial = open_page()
        try:
            check(initial['frameWidth'] == 300, 'Fixture must start with a300px creative')
            first = base.request_rows(page, 'P1')[0]
            constrain(page, 250)
            assert_hidden_root_only(page)
            readiness = page.evaluate("__AD_NOVOSTI_READINESS.inspect('P1')")
            check([250, 250] in readiness['admitted'] and [300, 250] not in readiness['admitted'], '250px constraint did not update native admission')
            page.evaluate("__emitGpt('slotVisibilityChanged',{slot:__lifeSlot,inViewPercentage:100})")
            elapsed = page.evaluate('Date.now()') - first['at']
            if elapsed < 28000:
                advance(page, 28000 - elapsed)
            check(len(base.request_rows(page, 'P1')) == 1, 'Hidden oversized creative refreshed before30seconds')
            for _ in range(10):
                advance(page, 2000)
                if len(base.request_rows(page, 'P1')) >= 2:
                    break
            requests = base.request_rows(page, 'P1')
            check(len(requests) == 2, 'Standard refresh did not replace the hidden oversized creative exactly once')
            check(requests[1]['at'] - requests[0]['at'] >= 30000, 'Replacement refresh violated the30second minimum gap')
            check(requests[1]['targeting'].get('refresh_count') == ['1'], 'Replacement did not use the standard first refresh counter')
            replacement = page.evaluate("""() => {
              const root=__lifeHost.querySelector('[data-synthetic-gpt-wrapper]'),frame=root?.querySelector('iframe');
              return {sameSlot:__fixture.slots.includes(__lifeSlot),sameOuter:__lifeOuter.isConnected,
                replacedRoot:root!==__lifeRoot,oldFrameConnected:__lifeFrame.isConnected,
                frameWidth:frame?.getBoundingClientRect().width,display:root?getComputedStyle(root).display:null};
            }""")
            check(replacement['sameSlot'] and replacement['sameOuter'] and replacement['replacedRoot'] and
                not replacement['oldFrameConnected'] and replacement['frameWidth'] == 250 and replacement['display'] != 'none',
                'Standard refresh did not reveal a fresh fitting250px creative in the same native slot: ' + str(replacement))
            qa.clean(page, attempts, errors)
            return {'initial': initial, 'shrunkReadiness': readiness, 'requests': len(requests), 'gapMs': requests[1]['at'] - requests[0]['at'], 'replacementSize': requests[1]['creativeSize'], 'replacement': replacement}
        finally:
            ctx.close()
    case('hidden300-at250-standard-refresh-reveals250-after30seconds', standard_refresh)

    def publisher_display():
        ctx, page, attempts, errors, initial = open_page()
        try:
            page.evaluate("__lifeRoot.style.setProperty('display','inline-block','important')")
            advance(page, 200)
            constrain(page, 250)
            state = assert_hidden_root_only(page)
            check(state['rootPriority'] == 'important', 'Helper did not retain the original display priority while hiding')
            page.evaluate("__lifeRoot.style.setProperty('display','flex','important')")
            advance(page, 650)
            state = assert_hidden_root_only(page)
            check(state['rootPriority'] == 'important', 'Re-hiding an external display edit lost its priority')
            constrain(page, 350)
            assert_same_revealed(page)
            check(page.evaluate("__lifeRoot.style.getPropertyValue('display')==='flex'&&__lifeRoot.style.getPropertyPriority('display')==='important'"), 'Refit clobbered the publisher display edit')
            constrain(page, 250)
            assert_hidden_root_only(page)
            page.evaluate('p=>__qaRender(p,[300,250],true)', PATH)
            advance(page, 650)
            check(page.evaluate("!__lifeRoot.isConnected&&__lifeRoot.style.getPropertyValue('display')==='flex'&&__lifeRoot.style.getPropertyPriority('display')==='important'"), 'No-fill did not release the detached GPT root to its latest publisher style')
            constrain(page, 350)
            page.evaluate('p=>__qaRender(p,[300,250])', PATH)
            advance(page, 650)
            page.evaluate(CAPTURE, PATH)
            constrain(page, 250)
            assert_hidden_root_only(page)
            page.evaluate("__lifeRoot.style.setProperty('display','grid','important');__lifeOuter.remove()")
            advance(page, 900)
            check(page.evaluate("__lifeRoot.style.getPropertyValue('display')==='grid'&&__lifeRoot.style.getPropertyPriority('display')==='important'&&__fixture.destroyed.includes(__lifeSlot)"), 'Removal clobbered an external display edit or retained the native slot')
            check(len(base.request_rows(page, 'P1')) == 1, 'Synthetic render/no-fill/removal caused another request')
            qa.clean(page, attempts, errors)
            return {'initial': initial, 'externalDisplayPreserved': ['flex!important', 'grid!important'], 'requests': 1}
        finally:
            ctx.close()
    case('owned-display-restores-latest-publisher-edit-on-fit-no-fill-removal', publisher_display)

    def observers_pagehide():
        ctx, page, attempts, errors, initial = open_page(instrument=True)
        try:
            check(page.evaluate("__lifeRO.log.some(r=>r.op==='observe'&&r.node===__lifeOuter)&&__lifeRO.log.some(r=>r.op==='observe'&&r.node===__lifeRoot)"), 'Readiness observer did not watch the physical publisher div and actual GPT root')
            page.evaluate("window.__lifeOldOuter=__lifeOuter;window.__lifeOldRoot=__lifeRoot")
            page.evaluate('p=>__qaRender(p,[250,250])', PATH)
            advance(page, 700)
            check(page.evaluate("__lifeRO.log.some(r=>r.op==='unobserve'&&r.node===__lifeOldRoot)&&__lifeRO.instances.every(o=>!o.__lifeActive.has(__lifeOldRoot))"), 'Replaced GPT root remained observed')
            page.evaluate(CAPTURE, PATH)
            page.evaluate("window.__lifeRemovedRoot=__lifeRoot;__lifeOuter.remove()")
            advance(page, 900)
            check(page.evaluate("[__lifeOldOuter,__lifeRemovedRoot].every(n=>__lifeRO.log.some(r=>r.op==='unobserve'&&r.node===n)&&__lifeRO.instances.every(o=>!o.__lifeActive.has(n)))"), 'Detached publisher div/GPT root remained observed')
            page.evaluate("()=>{const e=document.createElement('div');e.id='P1';e.className='wrapperAd';__lifeParent.appendChild(e);}")
            advance(page, 1400)
            check(len(base.request_rows(page, 'P1')) == 2, 'Replacement physical publisher div did not initialize once')
            page.evaluate(CAPTURE, PATH)
            settlements = [settle_lifecycle(page, 'replacement-current300-render-before-shrink', hidden=False)]
            constrain(page, 250)
            settlements.append(settle_lifecycle(page, 'replacement-shrink250', hidden=True))
            assert_hidden_root_only(page)
            page.evaluate("window.__lifeHelperObservers=__lifeRO.instances.filter(o=>o.__lifeActive.has(__lifeRoot));window.__lifeDisconnects=__lifeRO.log.filter(r=>r.op==='disconnect').length;dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))")
            advance(page, 350)
            check(page.evaluate("__lifeHelperObservers.length>0&&__lifeHelperObservers.every(o=>!o.__lifeDisconnected)&&__lifeRO.log.filter(r=>r.op==='disconnect').length===__lifeDisconnects"), 'Persisted pagehide stopped readiness observation')
            constrain(page, 350)
            assert_same_revealed(page)
            constrain(page, 250)
            settlements.append(settle_lifecycle(page, 'persisted-pagehide-refit-shrink250', hidden=True))
            assert_hidden_root_only(page)
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            advance(page, 350)
            check(page.evaluate("__lifeHelperObservers.every(o=>o.__lifeDisconnected&&o.__lifeActive.size===0)&&getComputedStyle(__lifeRoot).display!=='none'"), 'Final pagehide did not disconnect observers and release its owned creative hide')
            constrain(page, 200)
            check(page.evaluate("getComputedStyle(__lifeRoot).display!=='none'"), 'Stopped readiness helper reacted after final pagehide')
            diagnostics = page.evaluate("()=>({observes:__lifeRO.log.filter(r=>r.op==='observe').length,unobserves:__lifeRO.log.filter(r=>r.op==='unobserve').length,disconnects:__lifeRO.log.filter(r=>r.op==='disconnect').length,helperObservers:__lifeHelperObservers.length})")
            qa.clean(page, attempts, errors)
            return {'initial': initial, 'observerLifecycle': diagnostics, 'settlements': settlements,
                    'requests': len(base.request_rows(page, 'P1'))}
        finally:
            ctx.close()
    case('observer-replacement-removal-and-persisted-final-pagehide', observers_pagehide)
    return rows
