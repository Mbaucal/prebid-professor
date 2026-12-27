"""Unchanged hosted wrapper/SDK bytes with native GPT and isolated synthetic demand.

All result data is private. Public output is produced by a separate scalar/hash
allowlist. Publisher layout, CMP callbacks, viewport and native tab controls are
inputs; native IO/SDK/GPT outcomes are never substituted.
"""
import gzip
import html
import json
import re
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

from admission import CASES, require, sha
from native_assets import load_gpt
from native_browser import OBSERVER, advance, until
from tcf import provider_source, ACCEPT_SHA, REJECT_SHA
from early_tab_native import NativeVisibility, VISIBILITY_OBSERVER
from synthetic_responses import bind_gam_wire, decode_gam_request, filled_gam_response, ortb_banner_response, ortb_request, gam_wire_id, gam_wire_path

ORIGIN = 'https://hosted343.example.invalid'
PAGE = ORIGIN + '/original/implementation.html'
DOM_OBSERVER = r'''(() => {
 const nodes=new WeakMap();let serial=0;
 const token=node=>{if(!node)return null;if(!nodes.has(node))nodes.set(node,++serial);return nodes.get(node)};
 window.__hosted343DOM={requests:[],token};
 googletag.cmd.push(()=>googletag.pubads().addEventListener('slotRequested',event=>{
  const nativeId=event.slot.getSlotElementId(),native=document.getElementById(nativeId);
  const owner=native?.closest('[data-hosted-role]')||native;
  let visible=!!owner&&owner.isConnected;
  for(let n=owner;n&&n.nodeType===1;n=n.parentElement){const s=getComputedStyle(n);
   if(n.hidden||s.display==='none'||['hidden','collapse'].includes(s.visibility)||s.contentVisibility==='hidden'||Number(s.opacity)===0)visible=false;}
  const r=native?.getBoundingClientRect();
  const observed=__qa341.gptEvents.filter(e=>e.type==='slotRequested'&&e.slot.nativeId===nativeId).at(-1);
  __hosted343DOM.requests.push({path:event.slot.getAdUnitPath(),nativeId,slotObject:observed?.slot.object,
   nativeToken:token(native),ownerToken:token(owner),role:owner?.dataset.hostedRole||null,
   visible,width:r?.width||0,height:r?.height||0,at:Date.now()});
 }));
})();'''


def roles(config):
    bindings = list(config['publisherBindings'].values())
    units = {u['id']: u for u in config['core']['explicitUnits']}
    def unit(binding):
        return units.get(binding['code'], units.get(binding['domId'], {}))
    ordinary = [b for b in bindings if b['code'] != 'Sticky' and not b['code'].startswith('Branding_')]
    primary = next((b for b in ordinary if unit(b).get('type') == 'ATF'), None)
    peer = next((b for b in ordinary if unit(b).get('type') == 'BTF'), None)
    sticky = next((b for b in bindings if b['code'] == 'Sticky'), None)
    require(primary and peer and primary['domId'] != peer['domId'], 'SAVED_ATF_BTF_ROLES_REQUIRED')
    return {'primary': primary, 'peer': peer, 'sticky': sticky}


def branding_targets(config):
    result = []
    for binding in config['publisherBindings'].values():
        # These physical IDs belong to the immutable captured page input, not
        # a condition in publisher delivery code or the new runtime.
        if binding['domId'] not in ('Branding_Left', 'Branding_Right'):
            continue
        unit = next((u for u in config['core']['explicitUnits'] if u['id'] in (binding['code'], binding['domId'])), None)
        if unit is None:
            continue
        rows = config['core']['sizeMapsRaw'].get(unit.get('sizeMapName'), [])
        active = next((r['sizes'] for r in sorted(rows, key=lambda r: r['viewport'], reverse=True)
                       if 1899 >= r['viewport'][0] and 1000 >= r['viewport'][1]), unit.get('sizes', []))
        if [160, 600] in active:
            result.append(binding)
    return result


def fixture_html(artifact, program, case, template_root):
    selected = roles(artifact['config'])
    tags = ('<link rel="stylesheet" href="./min-height.css"><link rel="stylesheet" href="./sticky.css">'
            '<script async src="./' + program + '"></script>'
            '<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>')
    if case in ('novosti-template', 'novosti-branding-1899'):
        root = Path(template_root)
        manifest = json.loads((root / 'manifest.json').read_text())
        for name, pin in manifest['assets'].items():
            raw = (root / name).read_bytes()
            require(sha(raw) == pin['sha256'] and len(raw) == pin['byteSize'], 'TEMPLATE_ASSET_PIN')
            if name.endswith('.gz'):
                require(sha(gzip.decompress(raw)) == pin['decodedSha256'], 'TEMPLATE_DECODE_PIN')
        # A captured original homepage is a layout stress input for these exact
        # hosted bindings. This does not claim that its site is this publisher.
        source = gzip.decompress((root / 'homepage.html.gz').read_bytes()).decode()
        css = gzip.decompress((root / manifest['cssGzip']).read_bytes()).decode()
        source = source.replace('</head>', '<style>' + css + '</style></head>')
        layout = '<script src="/layout/jquery.js"></script><script src="/layout/owl.js"></script><script src="/layout/publisher-layout.js"></script>'
        layout += '<script>__NOVOSTI_ORIGINAL_LAYOUT.pruneInitialCopies();__NOVOSTI_ORIGINAL_LAYOUT.positionPage();__NOVOSTI_ORIGINAL_LAYOUT.resizeBranding();</script>'
        source = source.replace('</body>', layout + tags + '</body>')
        return source, {'kind': 'archived-novosti-home-layout-stress', 'manifestSha256': sha((root/'manifest.json').read_bytes()),
                        'capturedAt': manifest['capturedAtUtc'], 'currentPublisherTemplateAcceptance': False}
    def host(role, binding, hidden=False):
        if binding is None:
            return ''
        return ('<div data-hosted-role="' + role + '" class="qa-' + role + (' qa-mobile' if hidden else '') + '">'
                '<div class="wrapperAd" id="' + html.escape(binding['domId'], quote=True) + '"></div></div>')
    zero = case in ('zero-recovery', 'cmp-recovery')
    style = '''html,body{margin:0;min-height:5000px;scroll-behavior:auto!important}
      .qa-primary{position:fixed;left:0;top:0;width:min(100%,1200px);min-height:280px}
      .qa-peer{position:absolute;left:0;top:420px;width:300px;min-height:320px}
      .qa-primary>.wrapperAd,.qa-peer>.wrapperAd{width:100%;min-height:320px}
      .qa-mobile{display:none!important}.qa-sticky{width:100%;min-height:100px}
      @media(max-width:700px){.qa-desktop{display:none!important}.qa-mobile{display:block!important}}
      .qa-zero>.wrapperAd{width:0!important;min-width:0!important;max-width:0!important}
    '''
    primary = host('primary', selected['primary'])
    peer = host('peer', selected['peer'])
    if zero:
        peer = peer.replace('class="qa-peer"', 'class="qa-peer qa-zero"')
    if case == 'duplicates':
        peer = peer.replace('class="qa-peer"', 'class="qa-peer qa-desktop"') + host('peer', selected['peer'], True)
    return ('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
            '<link rel="icon" href="data:,"><style>' + style + '</style></head><body>' + primary + peer +
            (host('sticky', selected['sticky']) if case == 'sticky-close' else '') + tags + '</body></html>'), {
                'kind': 'bounded-authored-layout-input', 'changes': ['authored-container-geometry', 'original-program-selection'],
                'currentPublisherTemplateAcceptance': False}


def run_case(root, artifact, program, case, engine, browser, context, page, bridge, template_root, foreign_sdk):
    members, config = artifact['members'], artifact['config']
    selected = roles(config)
    row = {'engine': engine, 'program': program, 'case': case, 'role': artifact['role'], 'status': 'FAIL',
           'zipSha256': artifact['claim']['zipSha256'], 'checks': [], 'wire': [], 'bidderRequests': [],
           'resources': [], 'blocked': [], 'errors': [], 'checkpoints': {}, 'nativeAcceptance': False}
    if case == 'sticky-close' and selected['sticky'] is None:
        row.update(status='UNAVAILABLE_CONFIG', reason='SAVED_STICKY_BINDING_ABSENT')
        return row
    if case == 'novosti-branding-1899' and len(branding_targets(config)) != 2:
        row.update(status='UNAVAILABLE_CONFIG', reason='SAVED_CAPTURED_BRANDING160_PAIR_ABSENT')
        return row
    source, fixture = fixture_html(artifact, program, case, template_root)
    row['fixture'] = {**fixture, 'servedHtmlSha256': sha(source.encode()),
                      'originalImplementationSha256': sha(members['implementation.html'])}
    gpt, gpt_pin = load_gpt(root)
    row['gptPin'] = gpt_pin
    controller = None
    held_wrapper = []
    preload = case in ('gpt-ready-late-cmp', 'gpt-ready-stub-handoff', 'gpt-ready-stub-blocked', 'foreign-sdk-late-cmp')
    def check(value, code):
        row['checks'].append({'code': code, 'passed': bool(value)})
        require(value, code)
    def state():
        return page.evaluate('__qa341.read()')
    def count(role):
        path = selected[role]['gamPath']
        return sum(entry['wirePath'] == gam_wire_path(path, wire['pathEncoding']) for wire in row['wire'] for entry in wire['entries'])
    def point(name):
        row['checkpoints'][name] = {'state': state(), 'wireCount': len(row['wire']),
                                    'resourceCount': len(row['resources']), 'bidderRequestCount': len(row['bidderRequests']),
                                    'cmpLifecycle': page.evaluate('window.__AD_CMP?.snapshot?.()||null'),
                                    'dom': page.evaluate('__hosted343DOM.requests')}
    def route(intercepted):
        request, url = intercepted.request, intercepted.request.url
        parsed = urlsplit(url)
        if url == PAGE:
            intercepted.fulfill(content_type='text/html', body=source)
        elif case in ('novosti-template', 'novosti-branding-1899') and parsed.path in ('/layout/jquery.js', '/layout/owl.js', '/layout/publisher-layout.js') and parsed.netloc == urlsplit(ORIGIN).netloc:
            name = parsed.path.rsplit('/', 1)[-1]
            body = (Path(template_root) / (name + '.gz' if name != 'publisher-layout.js' else name)).read_bytes()
            if name != 'publisher-layout.js':
                body = gzip.decompress(body)
            row['resources'].append({'kind': 'captured-layout-helper', 'sha256': sha(body), 'byteSize': len(body)})
            intercepted.fulfill(content_type='application/javascript', body=body)
        elif url in gpt:
            row['resources'].append({'kind': 'gpt', 'sha256': sha(gpt[url]), 'byteSize': len(gpt[url])})
            intercepted.fulfill(content_type='application/javascript', body=gpt[url])
        elif url == ORIGIN + '/original/foreign-prebid.js' and case == 'foreign-sdk-late-cmp':
            row['resources'].append({'kind': 'foreign-sdk', 'sha256': sha(foreign_sdk), 'byteSize': len(foreign_sdk)})
            intercepted.fulfill(content_type='application/javascript', body=foreign_sdk)
        elif parsed.netloc == urlsplit(ORIGIN).netloc and parsed.path.startswith('/original/') and parsed.path[10:] in members:
            name = parsed.path[10:]
            row['resources'].append({'kind': 'sdk' if name == 'prebid.js' else 'wrapper' if name == program else 'asset',
                                     'member': name, 'sha256': sha(members[name]), 'byteSize': len(members[name])})
            if name == program and preload:
                held_wrapper.append(intercepted)
            else:
                intercepted.fulfill(content_type='application/javascript' if name.endswith('.js') else 'text/css', body=members[name])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            headers = {'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true',
                       'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'}
            if request.method == 'OPTIONS':
                intercepted.fulfill(status=204, headers=headers)
                return
            body = ortb_request(request)
            bidder = 'openx' if parsed.hostname == 'rtb.openx.net' else 'pubmatic'
            response = ortb_banner_response(body, bidder=bidder, price=1.5 if bidder == 'openx' else 1.25)
            row['bidderRequests'].append({'bidder': bidder, 'request': body, 'response': response})
            intercepted.fulfill(content_type='application/json', headers=headers, body=json.dumps(response))
        elif parsed.hostname in ('securepubads.g.doubleclick.net', 'pubads.g.doubleclick.net') and parsed.path == '/gampad/ads':
            wire = decode_gam_request(request)
            wire['at'] = page.evaluate('Date.now()')
            captured = page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>[s.getSlotElementId(),{
                path:s.getAdUnitPath(),sizes:s.getSizes().filter(z=>typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
            responses = []
            query = parse_qs(parsed.query, keep_blank_values=True)
            if request.method == 'POST' and request.post_data:
                query.update(parse_qs(request.post_data, keep_blank_values=True))
            wire['consent'] = {'gdpr': query.get('gdpr', []),
                               'tcStringSha256': [sha(v.encode()) for v in query.get('gdpr_consent', [])]}
            encoded_sizes = query['prev_iu_szs'][0].split(',') if 'prev_iu_szs' in query else query.get('sz', query.get('iu_szs', []))
            require(len(encoded_sizes) == len(wire['entries']), 'SERIALIZED_SIZE_COUNT')
            for index, (native_id, entry) in enumerate(bind_gam_wire(wire, captured)):
                match = re.search(r'(\d+)x(\d+)', encoded_sizes[index])
                require(match is not None, 'SERIALIZED_NUMERIC_SIZE')
                size = [int(match[1]), int(match[2])]
                ad_id = entry['targeting'].get('hb_adid', [None])[0]
                bid = next((b for b in state()['seenNativeBids'] if b.get('adId') == ad_id), None)
                if bid:
                    size = [bid['width'], bid['height']]
                if case == 'novosti-branding-1899' and captured[native_id]['path'] in {b['gamPath'] for b in branding_targets(config)}:
                    # A direct synthetic GAM creative may win against Prebid;
                    # targeting remains untouched and independently qualified.
                    size, ad_id = [160, 600], None
                responses.append(filled_gam_response([native_id], paths={native_id: captured[native_id]['path']},
                    sizes={native_id: size}, ad_ids={native_id: ad_id}))
            row['wire'].append(wire)
            intercepted.fulfill(content_type='text/plain; charset=utf-8', headers={'access-control-allow-origin': ORIGIN,
                'access-control-allow-credentials': 'true'}, body=''.join(responses))
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file'):
            intercepted.fulfill(content_type='application/json', headers={'access-control-allow-origin': '*'},
                body=json.dumps({'dataAsOf': '2026-12-24', 'conversions': {'EUR': {'EUR': 1, 'USD': 1.2}, 'USD': {'USD': 1, 'EUR': 1/1.2}}}))
        else:
            row['blocked'].append({'host': parsed.hostname, 'path': parsed.path})
            intercepted.abort()
    context.route('**/*', route)
    if hasattr(context, 'route_web_socket'):
        context.route_web_socket('**/*', lambda socket: socket.close())
    setup = provider_source(case == 'outside-scope') + '\n' + OBSERVER + '\n' + DOM_OBSERVER + '\n' + VISIBILITY_OBSERVER
    setup += '''\nwindow.__hostedNativeTcf=[];pbjs.que.push(()=>pbjs.onEvent('tcf2Enforcement',value=>{
      const event={at:Date.now()};for(const key of ['storageBlocked','biddersBlocked','analyticsBlocked','ufpdBlocked','eidsBlocked','geoBlocked'])
        event[key]=Array.isArray(value[key])?value[key].filter(v=>typeof v==='string'):[];
      __hostedNativeTcf.push(event);
    }));'''
    if preload:
        setup += '\ndelete window.__tcfapi;'
    if case in ('gpt-ready-stub-handoff', 'gpt-ready-stub-blocked'):
        setup += '\nwindow.__tcfapi=window.__hostedStubTcf;'
    context.add_init_script(setup)
    page.on('pageerror', lambda error: row['errors'].append(str(error)))
    now = datetime(2026, 12, 24, 10, tzinfo=timezone.utc)
    page.clock.install(time=now)
    page.clock.pause_at(now + timedelta(seconds=1))
    try:
        page.goto(PAGE, wait_until='domcontentloaded')
        if preload:
            until(page, lambda: page.evaluate('!!window.googletag?.apiReady') and len(held_wrapper) == 1, 'REAL_GPT_PRELOAD', limit=20000)
            if case == 'foreign-sdk-late-cmp':
                page.add_script_tag(url=ORIGIN + '/original/foreign-prebid.js')
                until(page, lambda: page.evaluate("typeof window.pbjs?.requestBids==='function'"), 'FOREIGN_SDK_PRELOAD', limit=20000)
                page.evaluate('window.__hostedForeignPb=window.pbjs;window.__hostedForeignRequest=pbjs.requestBids')
            row['preloadedGptReady'] = page.evaluate('googletag.apiReady===true')
            held_wrapper.pop().fulfill(content_type='application/javascript', body=members[program])
        advance(page, 500)
        pending = state()
        check(not pending['gamCalls'] and not pending['calls'] and not pending['auctions'] and not row['wire']
              and not any(r['kind'] == 'sdk' for r in row['resources']), 'PENDING_CMP_NO_SDK_AUCTION_GAM')
        point('pending-consent')
        if preload:
            page.evaluate('replay=>__hostedInstallReal(replay)', case == 'gpt-ready-stub-handoff')
        elif case == 'tcf-reject':
            page.evaluate('__hostedSetDenied()')
        else:
            page.evaluate('__qa341SetConsent(true)')
        if case == 'gpt-ready-stub-blocked':
            advance(page, 6000)
            final = state()
            check(not final['gamCalls'] and not final['calls'] and not final['auctions'] and not row['wire'], 'UNVERIFIED_STUB_HANDOFF_STAYS_BLOCKED')
            lifecycle = page.evaluate('window.__AD_CMP?.snapshot?.()||null')
            check(lifecycle and lifecycle.get('initialStubWitness') is True and lifecycle.get('startupHandoff') == 'verifying'
                  and lifecycle.get('ownedConsentConsumed') is False and lifecycle.get('reloadRequired') is False,
                  'BLOCKED_AFTER_GENUINE_WITNESSED_STUB_HANDOFF')
            check(not row['errors'] and not final['errors'], 'NO_BLOCKED_CASE_NATIVE_ERROR')
            row.update(status='PASS', final=final, domRequests=page.evaluate('__hosted343DOM.requests'),
                       expectedBlocked=True, nativeAcceptance=False)
            point('blocked-final')
            return row
        until(page, lambda: count('primary') == 1, 'ATF_INITIAL', limit=20000)
        if case in ('novosti-template', 'novosti-branding-1899'):
            page.evaluate("id=>{const es=[...document.querySelectorAll('[id]')].filter(e=>e.id===id);const el=es.find(e=>e.getBoundingClientRect().width>0&&e.getClientRects().length);if(el)el.scrollIntoView({block:'center'});}", selected['peer']['domId'])
        if case in ('zero-recovery', 'cmp-recovery'):
            advance(page, 1500)
            check(count('peer') == 0, 'ZERO_WIDTH_REFUSED')
            point('zero-refused')
            page.evaluate("document.querySelector('.qa-peer').classList.remove('qa-zero');dispatchEvent(new Event('resize'))")
        until(page, lambda: count('peer') >= 1, 'BTF_INITIAL', limit=20000)
        advance(page, 500)
        point('initial')
        check(count('primary') == 1 and count('peer') == 1, 'ONE_INITIAL_PER_ROLE')
        if case in ('replacement', 'cmp-recovery'):
            if case == 'cmp-recovery':
                page.evaluate('__qa341SetConsent(false)')
            old = page.evaluate("() => {const e=document.querySelector('[data-hosted-role=peer]');return __hosted343DOM.token(e)}")
            page.evaluate("""() => {const p=document.querySelector('[data-hosted-role=peer]');
                const n=p.cloneNode(false);n.classList.add('qa-zero');
                const a=document.createElement('div');a.id=p.firstElementChild.id;a.className='wrapperAd';n.appendChild(a);p.replaceWith(n);dispatchEvent(new Event('resize'));}""")
            advance(page, 1500)
            check(count('peer') == 1, 'REPLACED_ZERO_NO_REQUEST')
            point('replacement-zero')
            page.evaluate("document.querySelector('.qa-peer').classList.remove('qa-zero');dispatchEvent(new Event('resize'))")
            if case == 'cmp-recovery':
                advance(page, 5000)
                check(count('peer') == 1, 'REVOKED_CONSENT_BLOCKS_RECOVERY')
                point('revoked-restored')
                page.evaluate('__qa341SetConsent(true)')
            until(page, lambda: count('peer') == 2, 'REPLACEMENT_RECOVERY', limit=20000)
            check(page.evaluate("__hosted343DOM.token(document.querySelector('[data-hosted-role=peer]'))") != old, 'NEW_PHYSICAL_OWNER')
        elif case == 'duplicates':
            page.set_viewport_size({'width': 390, 'height': 1000})
            until(page, lambda: count('peer') == 2, 'VISIBLE_DUPLICATE_SWITCH', limit=20000)
            check(count('primary') == 1, 'DUPLICATE_PEER_INDEPENDENCE')
        elif case == 'native-tab':
            until(page, lambda: bool(state()['gptEvents']) and all(any(e['type'] == 'slotRenderEnded' and e['slot']['nativeId'] == s['nativeId']
                for e in state()['gptEvents']) for s in state()['nativeSlots']), 'NATIVE_RENDER_BEFORE_HIDE', limit=20000)
            controller = NativeVisibility(bridge, page)
            controller.hide()
            before = state()
            boundary = len(row['wire'])
            advance(page, 35000)
            after = state()
            check(len(row['wire']) == boundary and len(after['gamCalls']) == len(before['gamCalls'])
                  and len(after['calls']) == len(before['calls']) and len(after['auctions']) == len(before['auctions']), 'NO_HIDDEN_REFRESH')
            point('hidden')
            controller.show()
            advance(page, 500)
            row['visibilityControls'] = controller.controls
        elif case == 'sticky-close':
            until(page, lambda: count('sticky') >= 1, 'SAVED_STICKY_INITIAL', limit=20000)
            page.evaluate("dispatchEvent(new Event('pxAdClosed'))")
            advance(page, 500)
            before = count('sticky')
            point('sticky-closed')
            advance(page, 35000)
            check(count('sticky') == before, 'CLOSED_STICKY_NEVER_REFRESHES')
        elif case in ('novosti-template', 'novosti-branding-1899'):
            # The captured input keeps actual duplicate parents and CSS. Scroll
            # only this page; no all-units/every-template assumption is made.
            for _ in range(5):
                page.evaluate('scrollBy(0,800)')
                advance(page, 350)
            if case == 'novosti-branding-1899':
                paths = {b['gamPath'] for b in branding_targets(config)}
                until(page, lambda: all(any(e['wirePath'] == gam_wire_path(path, w['pathEncoding']) for w in row['wire'] for e in w['entries']) for path in paths),
                      'MAPPED_BRANDING160_NATIVE_REQUEST', limit=20000)
                until(page, lambda: all(any(e['type'] == 'slotRenderEnded' and e['slot']['path'] == path and e['empty'] is False
                                           for e in state()['gptEvents']) for path in paths),
                      'MAPPED_BRANDING160_NATIVE_RENDER', limit=20000)
                row['brandingGeometry'] = page.evaluate("""() => ['Branding_Left','Branding_Right'].map(id=>{
                  const el=document.getElementById(id);const r=el?.getBoundingClientRect();return {id,width:r?.width,height:r?.height,
                   ancestors:(()=>{const a=[];for(let n=el;n&&a.length<8;n=n.parentElement){const s=getComputedStyle(n),b=n.getBoundingClientRect();a.push({tag:n.tagName,id:n.id,className:n.className,width:b.width,height:b.height,display:s.display,visibility:s.visibility,opacity:s.opacity,overflow:s.overflow})}return a})()};})""")
        advance(page, 500)
        final = state()
        row['final'], row['domRequests'] = final, page.evaluate('__hosted343DOM.requests')
        row['nativeTcfEnforcement'] = page.evaluate('__hostedNativeTcf')
        row['providerTrace'] = page.evaluate('__hostedTcfTrace')
        point('final')
        check(not row['errors'] and not final['errors'], 'NO_NATIVE_PAGE_ERROR')
        sticky_path = selected['sticky']['gamPath'] if selected['sticky'] else None
        sticky_seen = set()
        ordinary_requests = []
        for request in row['domRequests']:
            own_initial = request['path'] == sticky_path and request['nativeId'] not in sticky_seen
            if request['path'] == sticky_path:
                sticky_seen.add(request['nativeId'])
            if not own_initial:
                ordinary_requests.append(request)
        check(all(r['visible'] and r['width'] > 0 for r in ordinary_requests), 'NO_HIDDEN_OR_ZERO_ORDINARY_NATIVE_REQUEST')
        row['initialStickyOwnVisibilityException'] = bool(sticky_seen)
        check(all(e['wirePath'] in {gam_wire_path(b['gamPath'], w['pathEncoding']) for b in config['publisherBindings'].values()}
                  for w in row['wire'] for e in w['entries']), 'ORIGINAL_GAM_PATHS_ONLY')
        handed = Counter((gam_wire_id(s['nativeId']), s['path']) for c in final['gamCalls'] for s in c['slots'])
        wired = Counter()
        for wire in row['wire']:
            for entry in wire['entries']:
                matches = [b['gamPath'] for b in config['publisherBindings'].values()
                           if gam_wire_path(b['gamPath'], wire['pathEncoding']) == entry['wirePath']]
                require(len(set(matches)) == 1, 'SERIALIZED_GAM_PATH_OWNER')
                wired[(entry['wireId'], matches[0])] += 1
        check(handed == wired and all(c['returned'] and not c['error'] for c in final['gamCalls']), 'NATIVE_HANDOFF_WIRE_LEDGER')
        if case == 'outside-scope':
            check(row['wire'] and all(w['consent']['gdpr'] == ['0'] for w in row['wire']), 'ACTUAL_OUTSIDE_SCOPE_GAM_FLAG')
        else:
            expected_tc = REJECT_SHA if case == 'tcf-reject' else ACCEPT_SHA
            check(row['wire'] and all(w['consent']['gdpr'] == ['1'] and w['consent']['tcStringSha256'] == [expected_tc]
                                      for w in row['wire']), 'ACTUAL_TRUE_SCOPE_TCF_GAM_CORRELATION')
        wrappers = [r for r in row['resources'] if r['kind'] == 'wrapper']
        check(len(wrappers) == 1 and wrappers[0]['sha256'] == sha(members[program]), 'EXACT_ORIGINAL_PROGRAM')
        if case == 'foreign-sdk-late-cmp':
            check(page.evaluate('pbjs===__hostedForeignPb&&pbjs.requestBids===__hostedForeignRequest'), 'FOREIGN_SDK_IDENTITY_UNCHANGED')
            check(not final['calls'] and not final['auctions'] and not row['bidderRequests']
                  and not any(r['kind'] == 'sdk' for r in row['resources']), 'FOREIGN_SDK_NOT_ADOPTED')
            if artifact['role'] != 'off':
                sdk = final['runtime'].get('readiness', {}).get('sdk', {})
                check(sdk.get('status') == 'unavailable' and sdk.get('reason') == 'foreign-sdk', 'EXPLICIT_FOREIGN_SDK_FALLBACK_DIAGNOSTIC')
            row['demandDisposition'] = 'consent-gated-adx-with-unowned-foreign-sdk'
            row['nativePrebidQualified'] = False
        elif artifact['role'] != 'off' and case == 'tcf-reject':
            sdks = [r for r in row['resources'] if r['kind'] == 'sdk']
            check(len(sdks) == 1 and sdks[0]['sha256'] == sha(members['prebid.js'])
                  and final['instrumentation']['nativeRequestPointerUnchanged'] is True, 'EXACT_DENIED_NATIVE_SDK')
            requested = {b for call in final['calls'] for unit in call['units'] for b in unit['bidders']}
            if not requested:
                requested = {b if isinstance(b, str) else b['bidder'] for b in config['core']['bidders']}
            blocked = {b for event in row['nativeTcfEnforcement'] for b in event['biddersBlocked']}
            check(requested and requested <= blocked and not row['bidderRequests'] and not final['responses'] and not final['seenNativeBids'],
                  'NATIVE_TCF_BLOCKS_DENIED_VENDORS_BEFORE_TRANSPORT')
            row['nativePrebidQualified'] = False
            row['demandDisposition'] = 'native-tcf-denial-with-consent-gated-gam'
        elif artifact['role'] != 'off':
            sdks = [r for r in row['resources'] if r['kind'] == 'sdk']
            check(len(sdks) == 1 and sdks[0]['sha256'] == sha(members['prebid.js'])
                  and final['instrumentation']['nativeRequestPointerUnchanged'] is True and bool(final['calls'])
                  and bool(final['auctions']) and bool(row['bidderRequests']), 'EXACT_NATIVE_SDK_AND_AUCTION')
            from receipts import validate_owned_bids, validate_ssp_consent
            row['nativeCurrentTargetedBidCount'] = validate_owned_bids(row)
            row['nativeConsentCorrelatedSspCount'] = validate_ssp_consent(row)
        else:
            check(not final['calls'] and not final['auctions'] and not row['bidderRequests'] and final['prebidVersion'] is None
                  and not any(r['kind'] == 'sdk' for r in row['resources']), 'OFF_NO_SDK_OR_AUCTION')
        row.update(status='PASS', nativeAcceptance=True)
    except Exception as error:
        row.update(status='FAIL', privateError=str(error))
        try:
            row['final'], row['domRequests'] = state(), page.evaluate('__hosted343DOM.requests')
            if case in ('novosti-template', 'novosti-branding-1899'):
                row['failureLayoutGeometry'] = page.evaluate("""() => ['Branding_Left','Branding_Right'].map(id=>{
                  const el=document.getElementById(id);return {id,ancestors:(()=>{const a=[];for(let n=el;n&&a.length<8;n=n.parentElement){const s=getComputedStyle(n),b=n.getBoundingClientRect();a.push({tag:n.tagName,id:n.id,className:n.className,width:b.width,height:b.height,display:s.display,visibility:s.visibility,opacity:s.opacity,overflow:s.overflow})}return a})()};})""")
        except Exception:
            row['captureFailed'] = True
    finally:
        if controller:
            row['visibilityControls'] = controller.controls
            controller.close()
    return row
