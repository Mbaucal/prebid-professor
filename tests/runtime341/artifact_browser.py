"""Execute original attested programs against real pinned SDK/GPT implementations.

Only the surrounding synthetic page geometry and remote transport are controlled.
The generated program, packaged SDK, native methods and callbacks are unchanged.
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
import copy
import json
import re
import uuid

from artifact_attestation import read_file, sha256
from native_assets import load_gpt
from native_browser import CONSENT, OBSERVER, advance, until
from native_qualification import _case, case_binding
from synthetic_responses import bind_gam_wire, decode_gam_request, filled_gam_response, ortb_banner_response, ortb_request

ORIGIN = 'https://qa341-artifact.example.invalid'
PAGE = ORIGIN + '/original/implementation.html'


def fixture_page(raw, program, bindings):
    """Keep original authored divs; select one original program and size the page."""
    if program not in ['ads.js','ads.min.js']:
        raise AssertionError('Select an original readable or minified program')
    text = raw.decode('utf-8')
    expression = r'(<script\b[^>]*\bsrc=[\'"])(?:\./)?ads(?:\.min)?\.js([\'"])'
    text, count = re.subn(expression, lambda match:match[1] + './' + program + match[2], text)
    if count != 1:
        raise AssertionError('Original implementation must load exactly one generated wrapper')
    # Escaping every code point avoids selector interpretation of publisher IDs.
    selectors = ['#' + ''.join('\\%06x' % ord(char) for char in row['domId']) for row in bindings.values()]
    style = ('<style data-native-qa341-geometry>body{margin:0;width:1280px}' +
             ','.join(selectors) + '{width:600px;min-height:320px;display:inline-block;vertical-align:top;' +
             'box-sizing:border-box}</style>') if selectors else ''
    if text.count('</head>') != 1:
        raise AssertionError('Original implementation lacks an unambiguous head')
    return text.replace('</head>', style + '</head>')


def run_artifact_case(browser, root, artifact, program, name, engine, scenario=None):
    files = Path(artifact['filesDir'])
    original = {member:read_file(files/member, expected=value['sha256'])
                for member,value in artifact['files'].items()}
    html = fixture_page(original['implementation.html'], program, artifact['logicalBindings'])
    gpt, gpt_pin = load_gpt(root)
    row = {'schemaVersion':1, 'kind':'runtime341-native-case', 'scope':'artifact-native-case',
           'runId':str(uuid.uuid4()), 'engine':engine, 'program':program, 'case':name,
           'binding':case_binding(artifact, program), 'passed':False, 'checks':[], 'errors':[],
           'resources':[], 'bidderRequests':[], 'wire':[], 'blocked':[], 'gptPin':gpt_pin,
           'fixturePage':{'originalHtmlSha256':sha256(original['implementation.html']),
                          'servedHtmlSha256':sha256(html.encode()),
                          'changes':['select-original-readable-or-minified-program', 'synthetic-container-geometry']}}
    context = browser.new_context(viewport={'width':1280, 'height':900}, service_workers='block')
    page = context.new_page()
    page.on('pageerror', lambda error:row['errors'].append(str(error)))

    def check(value, message):
        row['checks'].append({'passed':bool(value), 'message':message})
        if not value:
            raise AssertionError(message)

    def resource(kind, url, body):
        row['resources'].append({'kind':kind, 'url':url, 'sha256':sha256(body), 'byteSize':len(body)})

    def route(intercepted):
        request, url = intercepted.request, intercepted.request.url
        parsed = urlsplit(url)
        if url == PAGE:
            intercepted.fulfill(content_type='text/html', body=html)
        elif url == ORIGIN + '/original/' + program:
            resource('wrapper', url, original[program])
            intercepted.fulfill(content_type='application/javascript', body=original[program])
        elif url == ORIGIN + '/original/prebid.js' and artifact['mode']['effectivePrebid']:
            resource('sdk', url, original['prebid.js'])
            intercepted.fulfill(content_type='application/javascript', body=original['prebid.js'])
        elif url in gpt:
            resource('gpt', url, gpt[url])
            intercepted.fulfill(content_type='application/javascript', body=gpt[url])
        elif url.startswith(ORIGIN + '/original/') and parsed.path.rsplit('/', 1)[-1] in original:
            member = parsed.path.rsplit('/', 1)[-1]
            resource('package-asset', url, original[member])
            intercepted.fulfill(content_type='text/css' if member.endswith('.css') else 'application/json', body=original[member])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            headers = {'access-control-allow-origin':ORIGIN, 'access-control-allow-credentials':'true',
                       'access-control-allow-headers':'*', 'access-control-allow-methods':'POST'}
            if request.method == 'OPTIONS':
                intercepted.fulfill(status=204, headers=headers)
                return
            body = ortb_request(request)
            bidder = 'openx' if 'openx.net' in url else 'pubmatic'
            row['bidderRequests'].append({'bidder':bidder, 'requestId':body.get('id'),
                'impressionIds':[value['id'] for value in body['imp']],
                'impressions':[{'id':value['id'], 'banner':value.get('banner'),
                                'bidfloor':value.get('bidfloor'), 'bidfloorcur':value.get('bidfloorcur')}
                               for value in body['imp']]})
            intercepted.fulfill(content_type='application/json', headers=headers,
                body=json.dumps(ortb_banner_response(body, bidder=bidder,
                    price=1.5 if bidder=='openx' else 1.25, empty=name=='initial-no-fill')))
        elif '/gampad/ads' in parsed.path:
            wire = decode_gam_request(request)
            row['wire'].append(wire)
            if name == 'initial-no-fill':
                intercepted.fulfill(status=204, body='')
                return
            # Native getters and actual target IDs are captured independently;
            # logical identity/path validation happens outside this transport.
            captured = page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>
              [s.getSlotElementId(), {path:s.getAdUnitPath(), sizes:s.getSizes().filter(z=>
                typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
            state = page.evaluate('__qa341.read()')
            bids = {value.get('adId'):value for value in state['seenNativeBids']}
            responses=[]
            for native_id,entry in bind_gam_wire(wire,captured):
                ad_id=entry['targeting'].get('hb_adid',[None])[0]
                bid=bids.get(ad_id)
                size=([bid['width'],bid['height']] if bid else next(iter(captured[native_id]['sizes']),[300,250]))
                responses.append(filled_gam_response([native_id],paths={native_id:captured[native_id]['path']},
                    ad_ids={native_id:ad_id},sizes={native_id:size}))
            intercepted.fulfill(status=200, content_type='text/plain; charset=utf-8',
                headers={'access-control-allow-origin':ORIGIN, 'access-control-allow-credentials':'true'},
                body=''.join(responses))
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file') or url == artifact['config'].get('options',{}).get('currencyConversion',{}).get('url'):
            intercepted.fulfill(content_type='application/json', headers={'access-control-allow-origin':'*'},
                body=json.dumps({'dataAsOf':'2026-12-21', 'conversions':{
                    'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}}))
        else:
            row['blocked'].append({'host':parsed.hostname, 'path':parsed.path})
            intercepted.abort()

    context.route('**/*', route)
    if hasattr(context, 'route_web_socket'):
        context.route_web_socket('**/*', lambda socket:socket.close())
    context.add_init_script(CONSENT + ('\n__qa341SetConsent(false);' if name=='pending-cmp' else ''))
    context.add_init_script(OBSERVER)
    now = datetime(2026,12,21,12,tzinfo=timezone.utc)
    page.clock.install(time=now)
    page.clock.pause_at(now+timedelta(seconds=1))
    try:
        page.goto(PAGE, wait_until='domcontentloaded')
        if name == 'pending-cmp':
            advance(page, 500)
            row['pending'] = {'state':page.evaluate('__qa341.read()'), 'wire':copy.deepcopy(row['wire']),
                              'resources':copy.deepcopy(row['resources'])}
            before = row['pending']['state']
            check(not before['gamCalls'] and not before['calls'] and not before['auctions'] and not row['wire'] and
                  not any(value['kind']=='sdk' for value in row['resources']),
                  'Pending actual CMP callback gates SDK, demand and GAM')
            page.evaluate('__qa341SetConsent(true)')
        if name == 'inactive-only-no-requests':
            advance(page, 12000)
        else:
            until(page, lambda:page.evaluate('__qa341.gptEvents.some(e=>e.type==="slotRenderEnded")'),
                  'Original program did not produce an actual native GAM render outcome', limit=15000)
            # Complete lazy candidates under actual geometry, never signal app
            # readiness or call auction/GAM methods from this driver.
            for binding in artifact['logicalBindings'].values():
                if binding['code'] in artifact['mode']['inactiveFormats']:
                    continue
                page.evaluate('id=>{const host=document.getElementById(id);if(host)host.scrollIntoView({block:"center"})}', binding['domId'])
                advance(page, 500)
            advance(page, 2000)
        if scenario is not None:
            scenario.run(page,row,artifact,check)
        row['state'] = page.evaluate('__qa341.read()')
        check(not row['errors'] and not row['state']['errors'], 'No uncaught browser error')
        check(all(sha256(read_file(files/member)) == value['sha256'] for member,value in artifact['files'].items()),
              'Every original packaged member is unchanged after execution')
        row['passed'] = True
        row['proof'] = (scenario.validate(row,artifact,engine) if scenario is not None else _case(row, artifact, engine))
    except Exception as error:
        row['passed'] = False
        row['error'] = str(error)
        try:
            row['failureState'] = page.evaluate('__qa341.read()')
        except Exception as capture:
            row['captureError'] = str(capture)
    finally:
        context.close()
    return row
