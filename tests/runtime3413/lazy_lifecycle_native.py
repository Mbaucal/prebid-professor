"""Actual viewport/DOM lifecycle assertions for admitted, unmodified ZIPs.

The shared driver owns native asset admission, synthetic HTTP transport, closed
network routing and browser launch. This module changes only publisher HTML,
viewport, scroll, consent callbacks and clock. Its inherited observer delegates
GPT creation and refresh to the original methods to record calls and native
events; it never substitutes their outcomes, IO or packaged SDK methods. VM
tests separately cover deliberately stale observer/queued callbacks.
"""

CSS = """<style id="qa3413-lazy-layout">
html,body{margin:0;min-height:6500px;scroll-behavior:auto!important}
#publisher-primary{position:fixed;left:0;top:0;width:300px;height:320px;min-height:320px}
#publisher-peer{position:absolute;left:340px;top:3200px;width:300px;height:320px;min-height:320px}
#publisher-primary>.wrapperAd,#publisher-peer>.wrapperAd{min-height:320px}
.qa-copy-desktop{display:block}.qa-copy-mobile{display:none}
@media(max-width:700px){.qa-copy-desktop{display:none!important}.qa-copy-mobile{display:block!important}}
</style>"""


DOM_OBSERVER = r'''(() => {
  const ids=new WeakMap();let serial=0;
  function identity(value){if(!value)return null;if(!ids.has(value))ids.set(value,++serial);return ids.get(value);}
  function visible(el){
    if(!el||!el.isConnected)return false;
    for(let node=el;node&&node.nodeType===1;node=node.parentElement){
      const style=getComputedStyle(node);
      if(node.hidden||style.display==='none'||style.visibility==='hidden'||style.visibility==='collapse'||
         style.contentVisibility==='hidden'||Number(style.opacity)===0)return false;
    }
    const rect=el.getBoundingClientRect();return rect.width>0&&rect.height>0;
  }
  const api=window.__qa3413DOM={requests:[],identity,
    host(){const nodes=Array.from(document.querySelectorAll('[id="publisher-peer"]'));
      return nodes.find(visible)||nodes.find(el=>{const s=getComputedStyle(el);return s.display!=='none'&&s.visibility!=='hidden';})||null;},
    ownership(nativeId){
      const native=nativeId?document.getElementById(nativeId):null;
      const nodes=Array.from(document.querySelectorAll('[id="publisher-peer"]'));
      const owner=native&&nodes.find(el=>el===native||el.contains(native));
      return {nativeId:nativeId||null,nativeToken:identity(native),ownerHostToken:identity(owner),
        selectedHostToken:identity(api.host()),ownerVisible:visible(owner),isChild:!!owner&&native!==owner,
        nativeMatchCount:nativeId?Array.from(document.querySelectorAll('[id]')).filter(el=>el.id===nativeId).length:0,
        hosts:nodes.map(el=>({hostToken:identity(el),visible:visible(el),containsNative:!!native&&(el===native||el.contains(native))}))};
    }
  };
  // Public native event observation only. The existing passive observer is
  // queued first and supplies the same GPT object identity used by checkpoints.
  googletag.cmd.push(() => googletag.pubads().addEventListener('slotRequested', event => {
    const nativeId=event.slot.getSlotElementId(),path=event.slot.getAdUnitPath();
    if(!path.endsWith('/CustomPeer'))return;
    const observed=Array.from(__qa341.gptEvents).reverse().find(row=>row.type==='slotRequested'&&row.slot.nativeId===nativeId&&row.slot.path===path);
    api.requests.push({at:Date.now(),slotObject:observed?.slot.object??null,path,...api.ownership(nativeId)});
  }));
})();'''


def selected(artifact):
    return artifact['scenario'] in ('lazy-lifecycle', 'sticky-global-off')


def cases(artifact):
    if artifact['scenario'] == 'sticky-global-off':
        return ['sticky-global-off']
    result = ['offscreen', 'refresh', 'redraw', 'zero-at-entry', 'initial-zero', 'consent-recovery']
    return result + (['inflight'] if artifact['mode'] == 'on' else [])


def resilience_cases(artifact):
    if artifact['scenario'] != 'lazy-lifecycle' or artifact['mode'] == 'off':
        return []
    return ['no-observer'] + (['fullfetch-inflight'] if artifact['mode'] == 'on' else [])


def decorate_html(html, artifact):
    """Only authored geometry changes; executable ZIP members stay byte exact."""
    extra = '<style>#publisher-peer{width:0px}</style>' if artifact['scenario'] == 'lazy-initial-zero' else ''
    return html.replace('</head>', CSS + extra + '</head>')


def init_script(artifact):
    # Delete the actual capability only for the separately labelled resilience run.
    extra = "delete window.IntersectionObserver;" if artifact['scenario'] in ('lazy-no-observer', 'lazy-fullfetch-inflight') else ''
    if artifact['scenario'] in ('lazy-no-observer', 'lazy-consent-recovery'):
        extra += '__qa341SetConsent(false);'
    return DOM_OBSERVER + extra


def peer_entries(row, after=0):
    return [entry for wire in row['wire'][after:] for entry in wire['entries']
            if entry['wirePath'].endswith('/CustomPeer')]


def primary_entries(row, after=0):
    return [entry for wire in row['wire'][after:] for entry in wire['entries']
            if entry['wirePath'].endswith('/CustomPrimary')]


def state(page):
    return page.evaluate('__qa341.read()')


def current_peer(page):
    return page.evaluate("""() => {
      const q=__qa341.read(),slot=q.positions.find(s=>s.path.endsWith('/CustomPeer'));
      if(!slot)return null;
      const row=q.runtime.publisher?.slots.find(s=>s.logicalId==='Peer'&&s.current);
      return {...row,...slot,logicalId:'Peer',current:true,hostToken:__qa3413DOM.identity(__qa3413DOM.host())};
    }""")


def peer_dom(page):
    return page.evaluate("""() => {
      const slot=__qa341.read().positions.find(s=>s.path.endsWith('/CustomPeer'));
      return __qa3413DOM.ownership(slot?.nativeId);
    }""")


def geometry(page):
    return page.evaluate("""() => {
      const el=__qa3413DOM.host();if(!el)return null;
      const slot=__qa341.read().positions.find(s=>s.path.endsWith('/CustomPeer'));
      const r=el.getBoundingClientRect(),h=innerHeight,w=innerWidth;
      const area=Math.max(0,Math.min(r.right,w)-Math.max(r.left,0))*
        Math.max(0,Math.min(r.bottom,h)-Math.max(r.top,0));
      return {nativeId:slot?.nativeId,slotObject:slot?.object,hostToken:__qa3413DOM.identity(el),
        top:r.top,bottom:r.bottom,height:r.height,width:r.width,
        ratio:r.width*r.height>0?area/(r.width*r.height):0,viewportHeight:h,scrollY};
    }""")


def scroll_peer(page, *, distance=None, ratio=None):
    page.evaluate("""input => {
      const el=__qa3413DOM.host();if(!el)throw Error('No authored BTF host');
      const r=el.getBoundingClientRect(),top=scrollY+r.top;
      scrollTo(0,Math.max(0,top-innerHeight+(input.ratio==null?-input.distance:r.height*input.ratio)));
    }""", {'distance': distance, 'ratio': ratio})


def checkpoint(page, row, name):
    row['checkpoints'][name] = {'state': state(page), 'geometry': geometry(page), 'dom': peer_dom(page),
        'domRequests': page.evaluate('__qa3413DOM.requests'),
        'consent': page.evaluate('__qa341Consent()'), 'wireCount': len(row['wire']),
        'peerWireCount': len(peer_entries(row)), 'primaryWireCount': len(primary_entries(row))}


def check_no_demand(page, row, artifact, check):
    if artifact['mode'] == 'on':
        return
    value = state(page)
    check(not row['bidderRequests'] and not value['calls'] and not value['auctions']
          and value['prebidVersion'] is None, 'OFF introduced an SDK or a native auction')


def run_offscreen(page, row, artifact, advance, until, check):
    until(page, lambda: bool(primary_entries(row)) and bool(current_peer(page)),
          'ATF initial/real BTF host did not become ready')
    advance(page, 500)
    g = geometry(page)
    check(g and g['width'] > 0 and g['height'] > 0 and
          g['top'] > g['viewportHeight'] + 350, 'BTF is not truly outside the Automatic prefetch margin')
    check(not peer_entries(row), 'Far offscreen BTF was requested')
    first = current_peer(page)
    checkpoint(page, row, 'far-offscreen')
    scroll_peer(page, distance=200)
    advance(page, 1800)
    g = geometry(page)
    check(g['viewportHeight'] < g['top'] < g['viewportHeight'] + 350 and g['ratio'] == 0,
          'Prefetch-only geometry did not remain outside the viewport')
    check(not peer_entries(row), 'Prefetch-only BTF issued a GAM request')
    if artifact['mode'] == 'on':
        check(any(first['nativeId'] in auction['nativeIds'] for auction in state(page)['auctions']),
              'Automatic BTF did not prefetch through the actual native SDK')
    checkpoint(page, row, 'prefetch-only')
    scroll_peer(page, ratio=.25)
    advance(page, 500)
    check(.20 < geometry(page)['ratio'] < .30, 'Below-threshold geometry is not 25% visible')
    check(not peer_entries(row), 'Automatic BTF displayed below its 50% threshold')
    checkpoint(page, row, 'below-display-threshold')
    scroll_peer(page, ratio=.75)
    until(page, lambda: len(peer_entries(row)) == 1, 'Visible Automatic BTF did not make exactly one initial GAM request')
    advance(page, 500)
    check(len(peer_entries(row)) == 1, 'Automatic BTF duplicated its initial GAM request')
    check(.70 < geometry(page)['ratio'] < .80, 'Display geometry is not 75% visible')
    if artifact['mode'] == 'on':
        check(sum(first['nativeId'] in auction['nativeIds'] for auction in state(page)['auctions']) == 1,
              'Prefetched BTF started a second initial auction on display')
    checkpoint(page, row, 'first-display')
    page.evaluate("__qa341.phase='lazy-same-host';dispatchEvent(new Event('resize'));dispatchEvent(new Event('orientationchange'))")
    advance(page, 1000)
    check(current_peer(page)['object'] == first['object'] and len(peer_entries(row)) == 1,
          'Same-host resize/orientation duplicated its initial request')
    checkpoint(page, row, 'same-host-resize')
    check_no_demand(page, row, artifact, check)


def replace_outer(page):
    page.evaluate("""() => {
      const old=document.getElementById('publisher-peer'),next=document.createElement('div');
      next.id=old.id;next.className=old.className;next.style.cssText=old.style.cssText;
      next.dataset.qaRedraw='true';old.replaceWith(next);
    }""")


def run_redraw(page, row, artifact, advance, until, check):
    run_offscreen(page, row, artifact, advance, until, check)
    old = current_peer(page)
    before = len(peer_entries(row))
    call_boundary = len(state(page)['gamCalls'])
    page.evaluate("__qa341.phase='lazy-redraw'")
    replace_outer(page)
    until(page, lambda: bool(current_peer(page)) and current_peer(page)['object'] != old['object'],
          'Same-ID authored replacement did not retire the old physical GPT slot')
    until(page, lambda: len(peer_entries(row)) == before + 1,
          'Same-ID replacement did not get one new initial GAM request')
    advance(page, 500)
    current = current_peer(page)
    check(current['hostToken'] != old['hostToken'], 'Same-ID redraw retained the detached authored DOM node')
    check(len(peer_entries(row)) == before + 1, 'Redraw duplicated the replacement initial request')
    assert_retired(page, call_boundary, {old['object']}, check)
    checkpoint(page, row, 'redrawn-display')
    page.evaluate("""() => {
      __qa341.phase='lazy-responsive-copy';
      const desktop=__qa3413DOM.host();desktop.classList.add('qa-copy-desktop');
      const mobile=document.createElement('div');mobile.id=desktop.id;mobile.className='wrapperAd qa-copy-mobile';
      mobile.dataset.qaMobile='true';desktop.after(mobile);
    }""")
    # The inherited ordinary GAM owner deliberately migrates a direct authored
    # ID into a unique child when the first duplicate arrives, even if hidden.
    duplicate_count = before + 1 + (1 if artifact['mode'] == 'off' else 0)
    if artifact['mode'] == 'off':
        until(page, lambda: bool(current_peer(page)) and current_peer(page)['object'] != current['object'],
              'Duplicate arrival did not migrate the legacy direct GPT host')
        until(page, lambda: len(peer_entries(row)) == duplicate_count,
              'Legacy duplicate migration did not receive exactly one current initial')
    advance(page, 500)
    duplicate = current_peer(page)
    dom = peer_dom(page)
    check(duplicate['hostToken'] == current['hostToken'] and dom['ownerHostToken'] == current['hostToken']
          and dom['selectedHostToken'] == current['hostToken'] and dom['ownerVisible'],
          'Duplicate arrival selected the hidden copy or changed the authored visible outer')
    check(len(dom['hosts']) == 2 and sum(host['visible'] for host in dom['hosts']) == 1
          and dom['nativeMatchCount'] == 1 and dom['isChild'],
          'Duplicate native host is not a unique child of the one visible authored copy')
    if artifact['mode'] == 'off':
        check(duplicate['nativeId'].startswith('ad-publisher-slot-') and duplicate['object'] != current['object'],
              'Legacy duplicate migration did not own a fresh unique child GPT generation')
        assert_retired(page, call_boundary, {old['object'], current['object']}, check, after=1)
    else:
        check(duplicate['object'] == current['object'], 'Hidden duplicate changed the existing native child owner')
    check(len(peer_entries(row)) == duplicate_count, 'Duplicate arrival repeated a physical generation initial')
    checkpoint(page, row, 'hidden-duplicate')
    page.set_viewport_size({'width': 680, 'height': 1200})
    page.evaluate("dispatchEvent(new Event('orientationchange'))")
    until(page, lambda: bool(current_peer(page)) and current_peer(page)['object'] != duplicate['object'],
          'Responsive switch did not select the visible duplicate authored ID')
    scroll_peer(page, ratio=.75)
    until(page, lambda: len(peer_entries(row)) == duplicate_count + 1,
          'Visible responsive copy did not receive one initial request')
    mobile = current_peer(page)
    check(mobile['hostToken'] != current['hostToken'], 'Responsive switch reused the hidden DOM reference')
    assert_retired(page, call_boundary, {old['object'], current['object'], duplicate['object']}, check,
                   after=duplicate_count - before)
    checkpoint(page, row, 'mobile-copy-display')
    page.evaluate("dispatchEvent(new Event('resize'));dispatchEvent(new Event('orientationchange'))")
    advance(page, 1000)
    check(current_peer(page)['object'] == mobile['object'] and len(peer_entries(row)) == duplicate_count + 1,
          'Same responsive physical host received a duplicate initial request')
    checkpoint(page, row, 'mobile-same-host-resize')
    page.set_viewport_size({'width': 1280, 'height': 1200})
    until(page, lambda: bool(current_peer(page)) and current_peer(page)['object'] != mobile['object'],
          'Desktop return failed to create a new current physical GPT slot')
    scroll_peer(page, ratio=.75)
    until(page, lambda: len(peer_entries(row)) == duplicate_count + 2,
          'Restored desktop copy did not receive its one new initial request')
    advance(page, 500)
    check(len(peer_entries(row)) == duplicate_count + 2, 'Desktop return duplicated its current initial request')
    assert_retired(page, call_boundary, {old['object'], current['object'], duplicate['object'], mobile['object']},
                   check, after=duplicate_count - before + 1)
    check(len(primary_entries(row)) == 1, 'BTF replacement repeated the healthy ATF initial')
    checkpoint(page, row, 'desktop-return-display')
    check_no_demand(page, row, artifact, check)


def assert_retired(page, boundary, retired, check, after=0):
    calls = [slot for call in state(page)['gamCalls'][boundary:] for slot in call['slots']
             if slot['path'].endswith('/CustomPeer')][after:]
    check(calls and all(slot['object'] not in retired for slot in calls),
          'A retired physical GPT slot reached a later current-generation handoff')


def run_zero_at_entry(page, row, artifact, advance, until, check):
    until(page, lambda: bool(primary_entries(row)) and bool(current_peer(page)),
          'ATF/current offscreen BTF did not become ready')
    original = current_peer(page)
    page.evaluate("""() => {
      __qa341.phase='lazy-zero-at-entry';const el=__qa3413DOM.host(),r=el.getBoundingClientRect();
      const target=scrollY+r.top-innerHeight+r.height*.75;el.style.width='0px';scrollTo(0,target);
    }""")
    advance(page, 1000)
    check(geometry(page)['width'] == 0 and not peer_entries(row), 'Zero-width viewport entry reached GAM')
    checkpoint(page, row, 'zero-at-entry')
    page.evaluate("__qa341.phase='lazy-width-restored';__qa3413DOM.host().style.width='300px';dispatchEvent(new Event('resize'))")
    until(page, lambda: len(peer_entries(row)) == 1, 'Current zero-width host did not recover without another scroll')
    advance(page, 1000)
    check(current_peer(page)['object'] == original['object'] and current_peer(page)['hostToken'] == original['hostToken']
          and len(peer_entries(row)) == 1, 'Width recovery changed ownership or duplicated the initial')
    check(len(primary_entries(row)) == 1, 'Width recovery repeated the healthy primary initial')
    checkpoint(page, row, 'zero-entry-recovered')
    check_no_demand(page, row, artifact, check)


def run_initial_zero(page, row, artifact, advance, until, check):
    until(page, lambda: bool(primary_entries(row)), 'Healthy primary did not load beside an initially zero-width BTF')
    advance(page, 1000)
    initial = geometry(page)
    check(initial['width'] == 0 and not peer_entries(row), 'Initially zero-width authored host reached GAM')
    checkpoint(page, row, 'initial-zero')
    page.evaluate("__qa341.phase='lazy-initial-width-restored';__qa3413DOM.host().style.width='300px';dispatchEvent(new Event('resize'))")
    scroll_peer(page, ratio=.75)
    until(page, lambda: len(peer_entries(row)) == 1, 'Initially zero-width BTF did not recover when usable')
    advance(page, 1000)
    check(geometry(page)['hostToken'] == initial['hostToken'] and len(peer_entries(row)) == 1,
          'Initial width recovery replaced the authored element or duplicated its initial')
    check(len(primary_entries(row)) == 1, 'Initial width recovery affected the healthy primary')
    checkpoint(page, row, 'initial-zero-recovered')
    check_no_demand(page, row, artifact, check)


def run_consent_recovery(page, row, artifact, advance, until, check):
    advance(page, 5000)
    check(not row['wire'] and not row['bidderRequests'] and not state(page)['calls'],
          'Pending CMP allowed SDK demand or GAM')
    scroll_peer(page, ratio=.75)
    checkpoint(page, row, 'pending-cmp-visible')
    page.evaluate("__qa341.phase='lazy-cmp-granted';__qa341SetConsent(true)")
    until(page, lambda: len(peer_entries(row)) == 1 and len(primary_entries(row)) == 1,
          'Current CMP grant did not release the current initial requests')
    checkpoint(page, row, 'consent-granted-initial')
    old = current_peer(page)
    boundary = len(state(page)['gamCalls'])
    page.evaluate("__qa341.phase='lazy-cmp-revoked';__qa341SetConsent(false)")
    replace_outer(page)
    advance(page, 1000)
    check(len(peer_entries(row)) == 1 and len(primary_entries(row)) == 1,
          'Revoked CMP authorized a replacement initial or replayed a healthy peer')
    checkpoint(page, row, 'revoked-cmp-replacement')
    page.evaluate("__qa341.phase='lazy-cmp-restored';__qa341SetConsent(true)")
    until(page, lambda: len(peer_entries(row)) == 2, 'Current replacement did not recover after CMP restoration')
    advance(page, 1000)
    check(current_peer(page)['object'] != old['object'] and len(peer_entries(row)) == 2,
          'Restored CMP reused the retired slot or duplicated its replacement')
    assert_retired(page, boundary, {old['object']}, check)
    check(len(primary_entries(row)) == 1, 'CMP recovery repeated the accepted healthy primary initial')
    checkpoint(page, row, 'consent-recovered')
    check_no_demand(page, row, artifact, check)


def run_sticky(page, row, artifact, advance, until, check):
    sticky = lambda after=0: [entry for wire in row['wire'][after:] for entry in wire['entries']
                              if entry['wirePath'].endswith('/CustomSticky')]
    until(page, lambda: bool(primary_entries(row)) and bool(peer_entries(row)) and bool(sticky()),
          'Sticky/global-refresh-OFF initial roles did not all become ready')
    initial = state(page)
    boundary = len(row['wire'])
    checkpoint(page, row, 'sticky-initial')
    page.evaluate("__qa341.phase='sticky-global-refresh-off'")
    advance(page, 37000)
    check(len(sticky(boundary)) == 1 and not primary_entries(row, boundary) and not peer_entries(row, boundary),
          'Sticky override did not refresh exactly once with global display refresh OFF')
    final = state(page)
    calls = [slot for call in final['gamCalls'][len(initial['gamCalls']):] for slot in call['slots']]
    check(calls and all(slot['path'].endswith('/CustomSticky') for slot in calls),
          'Sticky override refreshed a disabled display peer')
    compare_counters(initial, final, len(calls), check)
    checkpoint(page, row, 'sticky-refreshed')
    check_no_demand(page, row, artifact, check)


def compare_counters(initial, final, accepted, check):
    before = (initial['runtime'].get('operations') or {}).get('counters', {}).get('handed')
    after = (final['runtime'].get('operations') or {}).get('counters', {}).get('handed')
    if before is not None or after is not None:
        check(type(before) is int and type(after) is int and after - before == accepted,
              'Actual accepted slots and operation handed counters differ')


def run_refresh(page, row, artifact, advance, until, check):
    run_offscreen(page, row, artifact, advance, until, check)
    # Fully visible BTF remains independent of the ATF position. Keeping the
    # primary fixed also provides a healthy peer while the page scrolls.
    scroll_peer(page, ratio=1)
    advance(page, 500)
    before = len(row['wire'])
    initial = state(page)
    checkpoint(page, row, 'before-refresh')
    page.evaluate("__qa341.phase='lazy-automatic-refresh'")
    advance(page, 37000)
    check(len(peer_entries(row, before)) == 1, 'Displayed Automatic BTF did not refresh exactly once naturally')
    check(len(primary_entries(row, before)) == 1, 'Automatic BTF refresh affected its healthy ATF peer')
    final = state(page)
    count = sum(len(call['slots']) for call in final['gamCalls'][len(initial['gamCalls']):])
    compare_counters(initial, final, count, check)
    checkpoint(page, row, 'automatic-refresh')
    check_no_demand(page, row, artifact, check)


def run_no_observer(page, row, artifact, advance, until, check):
    check(artifact['mode'] in ('on', 'off-extended'), 'Ordinary OFF retains its historical absence of an Automatic missing-IO fallback')
    advance(page, 5000)
    check(page.evaluate('typeof IntersectionObserver') == 'undefined', 'Observer was not actually absent')
    check(not row['wire'] and not row['bidderRequests'], 'Missing-Observer fallback bypassed CMP waiting')
    checkpoint(page, row, 'no-observer-cmp-wait')
    page.evaluate("__qa341.phase='lazy-no-observer-consent';__qa341SetConsent(true)")
    until(page, lambda: bool(primary_entries(row)) and len(peer_entries(row)) == 1,
          'Missing-Observer fallback did not recover through the existing consent-gated flow')
    advance(page, 1000)
    check(len(peer_entries(row)) == 1, 'Missing-Observer fallback duplicated a current initial request')
    checkpoint(page, row, 'no-observer-recovered')
    check_no_demand(page, row, artifact, check)


def run_inflight(page, row, artifact, advance, until, check, transport, fullfetch=False):
    check(artifact['mode'] == 'on', 'In-flight prefetch requires actual native Prebid demand')
    until(page, lambda: bool(primary_entries(row)) and bool(current_peer(page)),
          'ATF initial/real BTF host did not become ready')
    if not fullfetch:
        advance(page, 500)
    else:
        check(page.evaluate('typeof IntersectionObserver') == 'undefined',
              'Full-fetch boundary requires the actual missing-Observer fallback')
    old = current_peer(page)
    check(not peer_entries(row), 'BTF initial already requested before the in-flight boundary')
    page.evaluate("__qa341.phase='lazy-inflight-old'")
    transport['hold']('old')
    if not fullfetch:
        scroll_peer(page, distance=200)
    until(page, lambda: transport['pending']('old') == 2,
          'Both actual native bidder adapters did not reach the held old-generation transport', limit=2000)
    old_auctions = [auction for auction in state(page)['auctions'] if old['nativeId'] in auction['nativeIds']]
    check(len(old_auctions) == 1, 'Old physical BTF did not own exactly one real native auction')
    old_auction = old_auctions[0]['auctionId']
    scroll_peer(page, ratio=.75)
    advance(page, 50)
    checkpoint(page, row, 'old-generation-inflight')
    check(not peer_entries(row), 'Pending old-generation auction displayed before its response')
    page.evaluate("__qa341.phase='lazy-inflight-new'")
    transport['hold']('new')
    replace_outer(page)
    until(page, lambda: bool(current_peer(page)) and current_peer(page)['nativeId'] != old['nativeId'],
          'In-flight redraw did not retire its old native host', limit=500)
    until(page, lambda: transport['pending']('new') == 2,
          'Replacement generation could not start its own current native auction', limit=1000)
    current = current_peer(page)
    check(not peer_entries(row), 'A held current-generation auction already reached GAM')
    check(not any(auction['auctionId'] == old_auction for auction in state(page)['ends']),
          'Old transport boundary timed out before its response was released')
    transport['release']('old')
    until(page, lambda: any(auction['auctionId'] == old_auction for auction in state(page)['ends']),
          'Retired auction response did not actually finish its native auction', limit=500)
    check(not peer_entries(row), 'Retired completion consumed the replacement pending display')
    checkpoint(page, row, 'retired-completion')
    transport['hold'](None)
    transport['release']('new')
    until(page, lambda: len(peer_entries(row)) == 1,
          'Current generation did not complete after the retired callback', limit=2000)
    check(peer_entries(row)[0]['wireId'] == current['nativeId'] and
          peer_entries(row)[0]['wireId'] != old['nativeId'], 'Retired native host leaked into a GAM handoff')
    check(len(primary_entries(row)) == 1, 'BTF retirement repeated its healthy primary initial request')
    checkpoint(page, row, 'current-generation-completion')


def run(page, row, artifact, advance, until, check, transport=None):
    scenario = artifact['scenario']
    row.setdefault('checkpoints', {})
    runners = {'lazy-offscreen': run_offscreen, 'lazy-redraw': run_redraw, 'lazy-refresh': run_refresh,
               'lazy-zero-at-entry': run_zero_at_entry, 'lazy-initial-zero': run_initial_zero,
               'lazy-consent-recovery': run_consent_recovery, 'lazy-no-observer': run_no_observer,
               'lazy-sticky-global-off': run_sticky}
    if scenario in runners:
        runners[scenario](page, row, artifact, advance, until, check)
    elif scenario == 'lazy-inflight':
        run_inflight(page, row, artifact, advance, until, check, transport)
    elif scenario == 'lazy-fullfetch-inflight':
        run_inflight(page, row, artifact, advance, until, check, transport, fullfetch=True)
    else:
        raise AssertionError('Unknown 3413 Automatic BTF native scenario: ' + scenario)
