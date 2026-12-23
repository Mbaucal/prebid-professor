"""Actual viewport/DOM lifecycle assertions for admitted, unmodified ZIPs.

The shared driver owns native asset admission, synthetic HTTP transport, closed
network routing and browser launch. This module changes only publisher HTML,
viewport, scroll, consent callbacks and clock. It never replaces IO, GPT or SDK
methods. VM tests separately cover deliberately stale observer/queued callbacks.
"""

CSS = """<style id="qa-lazy-layout">
html,body{margin:0;min-height:6500px;scroll-behavior:auto!important}
#publisher-primary{position:fixed;left:0;top:0;width:300px;height:320px;min-height:320px}
#publisher-peer{position:absolute;left:340px;top:3200px;width:300px;height:320px;min-height:320px}
#publisher-primary>.wrapperAd,#publisher-peer>.wrapperAd{min-height:320px}
.qa-copy-desktop{display:block}.qa-copy-mobile{display:none}
@media(max-width:700px){.qa-copy-desktop{display:none!important}.qa-copy-mobile{display:block!important}}
</style>"""


def selected(artifact):
    return artifact['scenario'] == 'lazy-lifecycle' or artifact['scenario'].startswith('lazy-')


def cases(artifact):
    result = ['offscreen', 'refresh']
    if artifact['mode'] != 'off':
        result += ['redraw', 'layout-refusal']
    if artifact['mode'] == 'on':
        result += ['inflight']
    return result


def resilience_cases(artifact):
    if artifact['mode'] == 'on':
        return ['no-observer', 'fullfetch-inflight']
    return ['no-observer'] if artifact['mode'] == 'off-extended' else []


def decorate_html(html, artifact):
    """Only synthetic authored page geometry; ZIP executable bytes stay exact."""
    return html.replace('</head>', CSS + '</head>')


def init_script(artifact):
    # An actually absent browser capability is the input, rather than a fake IO.
    if artifact['scenario'] == 'lazy-no-observer':
        return "delete window.IntersectionObserver;__qa341SetConsent(false);"
    if artifact['scenario'] == 'lazy-fullfetch-inflight':
        return 'delete window.IntersectionObserver;'
    return ''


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
      const q=__qa341.read(), publisher=q.runtime.publisher;
      if(publisher){const row=publisher.slots.find(s=>s.logicalId==='Peer'&&s.current);if(row)return row;}
      const slot=q.positions.find(s=>s.path.endsWith('/CustomPeer'));
      return slot?{logicalId:'Peer',nativeId:slot.nativeId,generation:null,current:true}:null;
    }""")


def geometry(page):
    return page.evaluate("""() => {
      const q=__qa341.read(), publisher=q.runtime.publisher;
      const slot=publisher?.slots.find(s=>s.logicalId==='Peer'&&s.current)
        ||q.positions.find(s=>s.path.endsWith('/CustomPeer'));
      const el=slot&&document.getElementById(slot.nativeId);if(!el)return null;
      const r=el.getBoundingClientRect(),h=innerHeight,w=innerWidth;
      const area=Math.max(0,Math.min(r.right,w)-Math.max(r.left,0))*
        Math.max(0,Math.min(r.bottom,h)-Math.max(r.top,0));
      return {nativeId:slot.nativeId,top:r.top,bottom:r.bottom,height:r.height,width:r.width,
        ratio:r.width*r.height>0?area/(r.width*r.height):0,viewportHeight:h,scrollY};
    }""")


def scroll_peer(page, *, distance=None, ratio=None):
    page.evaluate("""input => {
      const q=__qa341.read(), publisher=q.runtime.publisher;
      const slot=publisher?.slots.find(s=>s.logicalId==='Peer'&&s.current)
        ||q.positions.find(s=>s.path.endsWith('/CustomPeer'));
      const el=slot&&document.getElementById(slot.nativeId);if(!el)throw Error('No current BTF host');
      const r=el.getBoundingClientRect(),top=scrollY+r.top;
      scrollTo(0,Math.max(0,top-innerHeight+(input.ratio==null?-input.distance:r.height*input.ratio)));
    }""", {'distance': distance, 'ratio': ratio})


def checkpoint(page, row, name):
    row['checkpoints'][name] = {'state': state(page), 'geometry': geometry(page),
                                'wireCount': len(row['wire']), 'peerWireCount': len(peer_entries(row))}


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
    check(current_peer(page)['nativeId'] == first['nativeId'] and len(peer_entries(row)) == 1,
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
    page.evaluate("__qa341.phase='lazy-redraw'")
    replace_outer(page)
    until(page, lambda: bool(current_peer(page)) and current_peer(page)['nativeId'] != old['nativeId'],
          'Redrawn authored HTML did not retire its old physical native host')
    until(page, lambda: len(peer_entries(row)) == before + 1,
          'Redrawn Automatic BTF did not get one new initial GAM request')
    advance(page, 500)
    check(len(peer_entries(row)) == before + 1, 'Redraw duplicated the replacement initial request')
    current = current_peer(page)
    check(all(entry['wireId'] != old['nativeId'] for entry in peer_entries(row)[before:]),
          'Retired BTF host made a GAM request after redraw')
    checkpoint(page, row, 'redrawn-display')
    page.evaluate("""() => {
      __qa341.phase='lazy-responsive-copy';
      const desktop=document.getElementById('publisher-peer');desktop.classList.add('qa-copy-desktop');
      const mobile=document.createElement('div');mobile.id=desktop.id;mobile.className='wrapperAd qa-copy-mobile';
      mobile.dataset.qaMobile='true';desktop.after(mobile);
    }""")
    advance(page, 200)
    check(current_peer(page)['nativeId'] == current['nativeId'] and len(peer_entries(row)) == before + 1,
          'Adding a hidden responsive copy replaced the active physical host')
    page.set_viewport_size({'width': 680, 'height': 1200})
    page.evaluate("dispatchEvent(new Event('orientationchange'))")
    until(page, lambda: bool(current_peer(page)) and current_peer(page)['nativeId'] != current['nativeId'],
          'Resize/orientation did not switch the visible authored copy')
    scroll_peer(page, ratio=.75)
    until(page, lambda: len(peer_entries(row)) == before + 2,
          'Visible responsive copy did not get its own initial GAM request')
    mobile = current_peer(page)
    check(all(entry['wireId'] not in (old['nativeId'], current['nativeId'])
              for entry in peer_entries(row)[before + 1:]), 'Responsive switch requested a retired physical host')
    checkpoint(page, row, 'mobile-copy-display')
    page.evaluate("dispatchEvent(new Event('resize'));dispatchEvent(new Event('orientationchange'))")
    advance(page, 1000)
    check(current_peer(page)['nativeId'] == mobile['nativeId'] and len(peer_entries(row)) == before + 2,
          'Unchanged responsive copy received a duplicate initial request')
    page.set_viewport_size({'width': 1280, 'height': 1200})
    until(page, lambda: bool(current_peer(page)) and current_peer(page)['nativeId'] != mobile['nativeId'],
          'Returning to desktop failed to make a new current physical generation')
    scroll_peer(page, ratio=.75)
    until(page, lambda: len(peer_entries(row)) == before + 3,
          'Restored desktop copy did not receive its new initial request')
    advance(page, 500)
    check(len(peer_entries(row)) == before + 3, 'Desktop return duplicated an initial request')
    checkpoint(page, row, 'desktop-return-display')
    check_no_demand(page, row, artifact, check)


def run_refresh(page, row, artifact, advance, until, check):
    run_offscreen(page, row, artifact, advance, until, check)
    # Fully visible BTF remains independent of the ATF position. Keeping the
    # primary fixed also provides a healthy peer while the page scrolls.
    scroll_peer(page, ratio=1)
    advance(page, 500)
    before = len(row['wire'])
    initial = state(page)
    row['checkpoints']['before-refresh'] = initial
    page.evaluate("__qa341.phase='lazy-automatic-refresh'")
    advance(page, 37000)
    check(peer_entries(row, before), 'Displayed Automatic BTF did not refresh naturally')
    check(primary_entries(row, before), 'Automatic BTF refresh affected its healthy ATF peer')
    final = state(page)
    if artifact['mode'] != 'off':
        count = sum(len(call['slots']) for call in final['gamCalls'][len(initial['gamCalls']):])
        check(final['runtime']['operations']['counters']['handed'] -
              initial['runtime']['operations']['counters']['handed'] == count,
              'Actual accepted refresh slots and handed counters differ')
    checkpoint(page, row, 'automatic-refresh')
    check_no_demand(page, row, artifact, check)


def run_no_observer(page, row, artifact, advance, until, check):
    check(artifact['mode'] in ('on', 'off-extended'), 'Pure GAM-only baseline must not silently gain a new fallback')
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


def run_layout_refusal(page, row, artifact, advance, until, check):
    check(artifact['mode'] != 'off', 'Pure GAM-only baseline does not own the new native-host settlement hook')
    until(page, lambda: bool(primary_entries(row)) and bool(current_peer(page)),
          'ATF initial/current BTF host did not become ready')
    advance(page, 500)
    original = current_peer(page)
    scroll_peer(page, distance=200)
    advance(page, 1800)
    check(not peer_entries(row), 'Prefetch-only BTF already displayed before the refusal boundary')
    page.evaluate("__qa341.phase='lazy-layout-cmp-wait';__qa341SetConsent(false)")
    scroll_peer(page, ratio=.75)
    advance(page, 500)
    check(not peer_entries(row), 'Current initial bypassed CMP waiting')
    checkpoint(page, row, 'current-initial-cmp-wait')
    page.evaluate("document.getElementById('publisher-peer').style.width='0px';__qa341SetConsent(true)")
    advance(page, 1000)
    check(current_peer(page)['nativeId'] == original['nativeId'], 'A width refusal retired the current physical host instead of holding it')
    check(not peer_entries(row), 'Zero-width current initial reached GAM')
    checkpoint(page, row, 'current-layout-refused')
    page.evaluate("__qa341.phase='lazy-layout-recovered';document.getElementById('publisher-peer').style.width='300px';dispatchEvent(new Event('resize'));dispatchEvent(new Event('orientationchange'))")
    until(page, lambda: len(peer_entries(row)) == 1, 'Settled current-host layout refusal did not recover')
    advance(page, 1000)
    check(current_peer(page)['nativeId'] == original['nativeId'] and len(peer_entries(row)) == 1,
          'Current-host recovery replaced its physical generation or duplicated an accepted initial')
    checkpoint(page, row, 'current-layout-recovered')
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
    if scenario == 'lazy-offscreen':
        run_offscreen(page, row, artifact, advance, until, check)
    elif scenario == 'lazy-redraw':
        check(artifact['mode'] != 'off', 'Pure GAM-only 3.40.1 control is outside native-host redraw behavior')
        run_redraw(page, row, artifact, advance, until, check)
    elif scenario == 'lazy-refresh':
        run_refresh(page, row, artifact, advance, until, check)
    elif scenario == 'lazy-no-observer':
        run_no_observer(page, row, artifact, advance, until, check)
    elif scenario == 'lazy-layout-refusal':
        run_layout_refusal(page, row, artifact, advance, until, check)
    elif scenario == 'lazy-inflight':
        run_inflight(page, row, artifact, advance, until, check, transport)
    elif scenario == 'lazy-fullfetch-inflight':
        run_inflight(page, row, artifact, advance, until, check, transport, fullfetch=True)
    else:
        raise AssertionError('Unknown Automatic BTF native scenario: ' + scenario)

