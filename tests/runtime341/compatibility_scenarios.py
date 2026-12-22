"""Bounded original publisher compatibility through actual native libraries.

Only surrounding HTML/globals/DOM/CSS and external responses are inputs.
Independent QA owns acceptance; native readiness/results/getters stay genuine.
"""
import copy
from collections import Counter, defaultdict, deque
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
import uuid
from urllib.parse import urlsplit
from artifact_attestation import read_file, sha256
from native_assets import load_gpt
from native_browser import CONSENT, OBSERVER, advance, until
from native_qualification import _case, case_binding
from synthetic_responses import bind_gam_wire, decode_gam_request, filled_gam_response, gam_wire_id, gam_wire_path, ortb_banner_response, ortb_request

CASES = ('publisher-keywords-tags', 'publisher-branding-layout', 'publisher-visible-duplicates', 'publisher-zero-width-recovery')
ARTIFACTS = ('on-publisher-compatibility', 'off-publisher-compatibility')
ORIGIN = 'https://qa341-compatibility.example.invalid'
PAGE = ORIGIN + '/original/implementation.html'
INITIAL_TAGS = ['First', 'Second', 'false', '0', 'null']
FALLBACK_TAGS = ['FallbackOne', 'FallbackTwo']


def admit(a):
    assert a['key'] in ARTIFACTS and a['mode']['effectivePrebid'] is a['key'].startswith('on-')
    roles = a['roles'];assert set(roles) == {'primaryLogicalId', 'peerLogicalId', 'brandingLogicalId'}
    p, q, b = (roles[k] for k in ('primaryLogicalId', 'peerLogicalId', 'brandingLogicalId'))
    assert len({p,q,b}) == 3 and set(a['logicalBindings']) == {p,q,b}
    c = a['config'];s = c['publisherCompatibility']
    assert s['enabled'] and s['keywordSource'] == 'global-binding' and s['duplicateDomIds'] == 'visible-only'
    assert s['sendPosition'] and s['articleTagsMode'] == 'multiple' and s['fallbackToTags']
    assert c['containerRecovery']['enabled'] and c['layoutPolicies'][p]['recoverEmptyFixedParent']
    assert c['layoutPolicies'][p]['centering'] == c['layoutPolicies'][q]['centering'] == 'center'
    assert c['layoutPolicies'][b]['centering'] == 'publisher-css' and c['layoutPolicies'][b]['recoverEmptyFixedParent']
    assert all(c['publisherBindings'][r['domId']] == r for r in a['logicalBindings'].values())
    return p,q,b


def selector(value):
    return '#' + ''.join('\\%06x' % ord(char) for char in value)


def publisher_page(raw, a, program, name):
    p,q,b = admit(a);bindings = a['logicalBindings'];text = raw.decode()
    expression = r'(<script\b[^>]*\bsrc=[\'"])(?:\./)?ads(?:\.min)?\.js([\'"])'
    text,n = re.subn(expression, lambda m:m[1]+'./'+program+m[2], text)
    assert n == 1 and text.count('</head>') == 1
    ordinary = [selector(bindings[k]['domId']) for k in (p,q) if not (name == 'publisher-zero-width-recovery' and k == p)]
    css = 'body{margin:0;width:1800px;min-height:1000px}'+','.join(ordinary)+'{width:600px;min-height:320px;display:inline-block;vertical-align:top;text-align:left;box-sizing:border-box}'
    css += selector(bindings[b]['domId'])+'{position:absolute;left:1250px;top:20px;width:400px;min-height:620px;display:block;text-align:right;transform:translateX(7px);margin:3px 13px 5px 11px}'
    dom = bindings[p]['domId'];matches = list(re.finditer(r'<div\b[^>]*\bid=[\'"]'+re.escape(dom)+r'[\'"][^>]*>\s*</div>', text))
    assert len(matches) == 1;match = matches[0];markup = match[0]
    if name == 'publisher-visible-duplicates':
        replacement = '<section data-qa-copy="first" style="display:none">'+markup+'</section><section data-qa-copy="second" style="display:inline-block">'+markup+'</section>'
        text = text[:match.start()]+replacement+text[match.end():]
    elif name == 'publisher-zero-width-recovery':
        css += selector(dom)+'{display:block;position:relative;width:auto;margin:0;transform:none;min-height:320px}'
        text = text[:match.start()]+'<aside data-qa-fixed style="position:fixed;left:20px;top:20px;overflow:hidden;width:auto">'+markup+'</aside>'+text[match.end():]
    text = text.replace('</head>', '<style data-qa-publisher-geometry>'+css+'</style></head>')
    script = """<script data-qa-publisher-input>
let adsKeywords={category:'lexical-one',articleId:[341,342],articleTags:['First',' Second ',false,0,null,''],publisherMarker:'keep-me',position:'foreign-position',refresh_count:999};
window.adsKeywords={category:'window-wrong',articleTags:['window-wrong']};
window.__qaCompatBefore=Array.from(document.querySelectorAll('[id]')).map(n=>({id:n.id,width:n.getBoundingClientRect().width,parentWidth:n.parentElement.getBoundingClientRect().width,style:n.getAttribute('style')}));
</script>"""
    needle = '<script src="./'+program+'"';assert text.count(needle) == 1
    return text.replace(needle, script+needle)


SEND_OBSERVER = r"""(() => {
  window.__qaCompatSends=[];window.googletag=window.googletag||{cmd:[]};
  googletag.cmd.push(()=>{const p=googletag.pubads(),refresh=p.refresh;
    p.refresh=function(list,options){
      __qaCompatSends.push({at:Date.now(),phase:window.__qa341.phase,
        page:Object.fromEntries(p.getTargetingKeys().map(k=>[k,p.getTargeting(k)])),
        slots:(list||p.getSlots()).map(s=>({nativeId:s.getSlotElementId(),path:s.getAdUnitPath(),targeting:Object.fromEntries(s.getTargetingKeys().map(k=>[k,s.getTargeting(k)]))})),
        lexical:{category:adsKeywords.category,articleTags:adsKeywords.articleTags??null,tags:adsKeywords.tags??null},windowFallback:window.adsKeywords.category});
      return refresh.apply(this,arguments);
    };
  });
})();"""
MEASURE = r"""bindings=>{
 const rect=n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};
 return Object.fromEntries(Object.entries(bindings).map(([logical,b])=>{
  const outers=Array.from(document.querySelectorAll('[id]')).filter(n=>n.id===b.domId);
  const slots=googletag.pubads().getSlots().filter(s=>s.getAdUnitPath()===b.gamPath),slot=slots.length===1?slots[0]:null;
  const host=slot&&document.getElementById(slot.getSlotElementId()),outer=host&&outers.find(o=>o===host||o.contains(host));
  const frame=host&&host.querySelector('iframe[id^="google_ads_iframe_"]'),native=frame&&frame.parentElement,style=outer&&getComputedStyle(outer);
  return [logical,{domId:b.domId,copies:outers.map(o=>({copy:o.closest('[data-qa-copy]')?.dataset.qaCopy||null,display:getComputedStyle(o).display,connected:o.isConnected,rect:rect(o)})),
   nativeId:slot?.getSlotElementId()||null,path:slot?.getAdUnitPath()||null,copy:outer?.closest('[data-qa-copy]')?.dataset.qaCopy||null,
   outer:outer?rect(outer):null,host:host?rect(host):null,parent:outer?rect(outer.parentElement):null,frame:frame?{id:frame.id,rect:rect(frame)}:null,
   nativeStyle:native?{marginLeft:native.style.marginLeft,marginRight:native.style.marginRight,textAlign:native.style.textAlign}:null,
   publisherStyle:outer?{inline:outer.getAttribute('style'),textAlign:style.textAlign,transform:style.transform,marginTop:style.marginTop,marginRight:style.marginRight,marginBottom:style.marginBottom,marginLeft:style.marginLeft}:null,
   recovery:window.__AD_CONTAINER_READINESS?.inspect(logical)||null,layout:window.__AD_LAYOUT_READINESS?.inspect(logical)||null}];
 }));
}"""


def checkpoint(page, row, a):
    return {'at':page.evaluate('Date.now()'), 'state':page.evaluate('__qa341.read()'), 'wire':copy.deepcopy(row['wire']),
            'sends':page.evaluate('__qaCompatSends'), 'geometry':page.evaluate(MEASURE, a['logicalBindings'])}


def handoffs(point, code, a):
    b = a['logicalBindings'][code]
    return [s for c in point['state']['gamCalls'] for s in c['slots'] if s['path'] == b['gamPath'] and b['domId'] in s['ancestorIds']]


def targeting(point, tags, category, check):
    assert point['sends'] and point['wire'];send = point['sends'][-1];wire = point['wire'][-1]
    categories = category if isinstance(category,list) else [category]
    check(send['page'].get('articleTags') == tags and send['page'].get('category') == categories, 'Actual GAM send preserves exact source-specific normalized lexical values')
    check(send['windowFallback'] == 'window-wrong' and 'window-wrong' not in send['page'].get('category',[]) and 'window-wrong' not in send['page'].get('articleTags',[]), 'Lexical binding wins over conflicting window property')
    check('tags' not in send['page'] and send['page'].get('articleId') == ['341,342'], 'Tags fallback does not leak tags or change legacy articleId')
    check(wire['page'].get('articleTags') == [','.join(tags)] and wire['page'].get('category') == [','.join(categories)], 'Serialized actual GAM page values match exact additive publisher targeting')
    check(send['page'].get('publisherMarker') == ['keep-me'] and wire['page'].get('publisherMarker') == ['keep-me'], 'Unrelated publisher page targeting stays preserved')
    # Page metadata may coexist with slot metadata. The acceptance boundary is
    # the actual owned slot values, then the decoded per-slot request values.
    # This is not a claim about server campaign acceptance.
    check('position' not in send['page'] or send['page']['position'] == ['foreign-position'], 'Unrelated publisher page position metadata is not rewritten')
    check('refresh_count' not in send['page'] or send['page']['refresh_count'] == ['999'], 'Unrelated publisher page count metadata is not rewritten')


def owned_reporting(row, a, check):
    sent = Counter();queues = defaultdict(deque)
    for send in row['sends']:
        for slot in send['slots']:
            binding = next(r for r in a['logicalBindings'].values() if r['gamPath'] == slot['path'])
            values = (slot['targeting'].get('position'), slot['targeting'].get('refresh_count'))
            check(values == ([binding['position']], [str(sent[slot['nativeId']])]), 'Actual owned slot position/count takes precedence over foreign page metadata')
            sent[slot['nativeId']] += 1
            queues[(gam_wire_id(slot['nativeId']), slot['path'])].append(values)
    for wire in row['wire']:
        for entry in wire['entries']:
            matches = [key for key in queues if key[0] == entry['wireId'] and gam_wire_path(key[1], wire['pathEncoding']) == entry['wirePath']]
            check(len(matches) == 1 and bool(queues[matches[0]]), 'Decoded owned slot wire has an actual send boundary')
            expected = queues[matches[0]].popleft()
            check((entry['targeting'].get('position'), entry['targeting'].get('refresh_count')) == expected, 'Decoded slot wire preserves actual owned position/count values')
    check(not any(queues.values()), 'Every observed native send is serialized exactly once')


def exercise(page, row, a, name, check):
    p,q,b = admit(a);initial = checkpoint(page,row,a);row['checkpoints'] = {'initial':initial}
    check(all(len(handoffs(initial,k,a)) == 1 for k in (p,q,b)), 'All3 original positions initially reach native GPT exactly once')
    check(all(v['frame'] and v['path'] == a['logicalBindings'][k]['gamPath'] for k,v in initial['geometry'].items()), 'Actual native frames preserve all independent saved GAM paths')
    targeting(initial,INITIAL_TAGS,'lexical-one',check)
    if name == 'publisher-keywords-tags':
        advance(page,5000)
        settled = checkpoint(page,row,a);row['checkpoints']['startup-poll-finished'] = settled
        check(settled['at']-initial['at'] >= 5000 and settled['state']['gamCalls'] == initial['state']['gamCalls'], 'Publisher change occurs after bounded startup poll without an early request')
        row['actions'].append({'kind':'publisher-lexical-reassignment','at':page.evaluate('Date.now()'),'articleTags':None,'tags':'FallbackOne, FallbackTwo'})
        page.evaluate("()=>{__qa341.phase='publisher-tags-fallback';adsKeywords={category:'lexical-two',articleId:[341,342],articleTags:null,tags:'FallbackOne, FallbackTwo',publisherMarker:'keep-me'};}")
        advance(page,500)
        unchanged = checkpoint(page,row,a);row['checkpoints']['updated-input-before-refresh'] = unchanged
        check(unchanged['state']['gamCalls'] == settled['state']['gamCalls'] and unchanged['state']['calls'] == settled['state']['calls'] and unchanged['wire'] == settled['wire'], 'Lexical signal change alone emits no native auction, GAM request or wire')
        advance(page,37000);final = checkpoint(page,row,a);row['checkpoints']['final'] = final
        check(all(len(handoffs(final,k,a)) == 2 for k in (p,q)), 'Exactly one natural eligible refresh reaches each ordinary peer; foreign page counts cause no extra request')
        if a['mode']['effectivePrebid']:
            targeting(final,FALLBACK_TAGS+INITIAL_TAGS,['lexical-two','lexical-one'],check)
        else:
            targeting(final,FALLBACK_TAGS,'lexical-two',check)
    elif name == 'publisher-branding-layout':
        g = initial['geometry'];brand = g[b]
        check(brand['publisherStyle']['textAlign'] == 'right' and brand['publisherStyle']['transform'] == 'matrix(1, 0, 0, 1, 7, 0)', 'Branding preserves authored alignment/transform')
        check(brand['publisherStyle']['marginLeft'] == '11px' and brand['publisherStyle']['marginRight'] == '13px', 'Branding preserves publisher margins')
        check(brand['frame']['rect']['width'] == 160 and brand['frame']['rect']['height'] == 600, 'Actual Branding frame uses saved160x600')
        check(brand['frame']['rect']['x'] >= 0 and brand['frame']['rect']['right'] <= 1800 and brand['frame']['rect']['y'] >= 0 and brand['frame']['rect']['bottom'] <= 900, 'Actual Branding creative stays physically visible inside the wide viewport')
        check(abs(brand['frame']['rect']['right']-brand['host']['right']) <= 2, 'Branding creative follows publisher right alignment')
        check(brand['nativeStyle']['marginLeft'] != 'auto' and brand['nativeStyle']['marginRight'] != 'auto' and brand['nativeStyle']['textAlign'] != 'center', 'Publisher CSS mode releases native automatic centering')
        for key in (p,q):
            frame,host = g[key]['frame']['rect'],g[key]['host']
            check(abs(frame['x']+frame['width']/2-host['x']-host['width']/2) <= 2, 'Ordinary native creative retains local centering: '+key)
    elif name == 'publisher-visible-duplicates':
        old = initial['geometry'][p];check(len(old['copies']) == 2 and old['copy'] == 'second', 'Selection skips first hidden authored duplicate')
        row['heldIdentity'] = page.evaluate("""id=>{const slot=googletag.pubads().getSlots().find(s=>s.getSlotElementId()===id),host=document.getElementById(id),frame=host.querySelector('iframe');window.__qaCompatHeld={slot,host,frame,getter:slot.getSlotElementId};return {nativeId:id,frameId:frame.id,connected:host.isConnected};}""",old['nativeId'])
        row['actions'].append({'kind':'publisher-duplicate-visibility-switch','at':page.evaluate('Date.now()')})
        page.evaluate("()=>{__qa341.phase='publisher-duplicate-switch';document.querySelector('[data-qa-copy=second]').style.display='none';document.querySelector('[data-qa-copy=first]').style.display='inline-block';}")
        until(page,lambda:page.evaluate("""old=>googletag.pubads().getSlots().some(s=>s.getAdUnitPath()===old.path&&s.getSlotElementId()!==old.nativeId)&&!googletag.pubads().getSlots().includes(__qaCompatHeld.slot)""",old),'Duplicate switch did not retire/replace actual native slot')
        until(page,lambda:page.evaluate("""old=>__qa341.gptEvents.some(e=>e.type==='slotRenderEnded'&&!e.empty&&e.slot.path===old.path&&e.slot.nativeId!==old.nativeId)""",old),'New visible copy did not render actual native demand')
        advance(page,300);final = checkpoint(page,row,a);row['checkpoints']['final'] = final;new = final['geometry'][p]
        row['retirement'] = page.evaluate("""id=>{const old=__qaCompatHeld,host=document.getElementById(id),frame=host?.querySelector('iframe');return {oldGetter:old.slot.getSlotElementId(),getterUnchanged:old.slot.getSlotElementId===old.getter,oldSlotStillRegistered:googletag.pubads().getSlots().includes(old.slot),oldHostConnected:old.host.isConnected,oldFrameConnected:old.frame.isConnected,newHostDistinct:host!==old.host,newFrameDistinct:frame!==old.frame,oldFrameInNewHost:!!host?.contains(old.frame)};}""",new['nativeId'])
        proof = row['retirement']
        check(new['copy'] == 'first' and new['nativeId'] != old['nativeId'], 'New visible authored copy owns a distinct actual native identity')
        check(proof['oldGetter'] == old['nativeId'] and proof['getterUnchanged'] and not proof['oldSlotStillRegistered'] and not proof['oldHostConnected'] and not proof['oldFrameConnected'], 'Old slot/host/creative physically retires with native getter intact')
        check(proof['newHostDistinct'] and proof['newFrameDistinct'] and not proof['oldFrameInNewHost'], 'Creative objects are never moved between duplicate copies')
        if a['mode']['effectivePrebid']:
            prior = next(r for r in initial['state']['runtime']['publisher']['slots'] if r['logicalId'] == p and r['current'])
            current = next(r for r in final['state']['runtime']['publisher']['slots'] if r['logicalId'] == p and r['current'])
            check(prior['nativeId'] == old['nativeId'] and current['nativeId'] == new['nativeId'] and current['generation'] > prior['generation'], 'Actual ON identity retires old generation before a new current generation')
        check(len(handoffs(final,q,a)) == 1, 'Healthy ordinary peer remains unaffected')
    else:
        dom = a['logicalBindings'][p]['domId'];before = [r for r in row['before'] if r['id'] == dom]
        check(len(before) == 1 and before[0]['width'] == before[0]['parentWidth'] == 0, 'Empty fixed auto-parent is genuinely0px before wrapper execution')
        item = initial['geometry'][p];probes = [r['fixedParentMeasurement'] for r in item['recovery']['candidates'] if r.get('fixedParentMeasurement')]
        check(probes and any(r['beforeWidth'] == r['parentBeforeWidth'] == 0 and r['phase'] == 'remeasured' and r['afterWidth'] > 0 for r in probes), 'Owned recovery positively remeasures empty fixed parent')
        check(item['outer']['width'] > 0 and item['parent']['width'] > 0 and item['frame']['rect']['width'] == 300, 'Recovered container reaches actual300px creative render')
        frame,parent = item['frame']['rect'],item['parent']
        check(frame['x'] >= parent['x']-2 and frame['right'] <= parent['right']+2 and frame['y'] >= parent['y']-2 and frame['bottom'] <= parent['bottom']+2, 'Recovered creative fits physically inside the formerly empty clipping parent')
    row['state'] = page.evaluate('__qa341.read()');row['sends'] = page.evaluate('__qaCompatSends')
    owned_reporting(row,a,check)


def run_compatibility_case(browser, helper, a, program, name, engine):
    assert name in CASES and program in ('ads.js','ads.min.js');admit(a)
    original = {n:read_file(Path(a['filesDir'])/n,expected=p['sha256']) for n,p in a['files'].items()}
    html = publisher_page(original['implementation.html'],a,program,name);gpt,pin = load_gpt(helper)
    row = {'schemaVersion':1,'kind':'runtime341-native-case','scope':'partial-publisher-compatibility','runtime341Qualified':False,'fullAcceptance':False,
           'engine':engine,'program':program,'case':name,'runId':str(uuid.uuid4()),'binding':case_binding(a,program),'passed':False,'checks':[],
           'errors':[],'resources':[],'bidderRequests':[],'wire':[],'blocked':[],'actions':[],'gptPin':pin,
           'expectedKeywordMerge':'documented333-additive-new-first' if a['mode']['effectivePrebid'] else 'qualified3401-publisher-replacement',
           'fixturePage':{'originalHtmlSha256':sha256(original['implementation.html']),'servedHtmlSha256':sha256(html.encode()),'changes':['select-original-program','publisher-lexical-globals','publisher-layout-css','case-specific-surrounding-dom']}}
    context = browser.new_context(viewport={'width':1800,'height':900},service_workers='block');page = context.new_page()
    page.on('pageerror',lambda error:row['errors'].append(str(error)))
    def check(value,message):
        row['checks'].append({'passed':bool(value),'message':message})
        if not value:raise AssertionError(message)
    def resource(kind,url,data):row['resources'].append({'kind':kind,'url':url,'sha256':sha256(data),'byteSize':len(data)})
    def route(intercepted):
        request = intercepted.request;url = request.url;parsed = urlsplit(url)
        if url == PAGE:intercepted.fulfill(content_type='text/html',body=html)
        elif url == ORIGIN+'/original/'+program:
            resource('wrapper',url,original[program]);intercepted.fulfill(content_type='application/javascript',body=original[program])
        elif url == ORIGIN+'/original/prebid.js' and a['mode']['effectivePrebid']:
            resource('sdk',url,original['prebid.js']);intercepted.fulfill(content_type='application/javascript',body=original['prebid.js'])
        elif url in gpt:
            resource('gpt',url,gpt[url]);intercepted.fulfill(content_type='application/javascript',body=gpt[url])
        elif url.startswith(ORIGIN+'/original/') and parsed.path.rsplit('/',1)[-1] in original:
            member = parsed.path.rsplit('/',1)[-1];resource('package-asset',url,original[member]);intercepted.fulfill(content_type='text/css' if member.endswith('.css') else 'application/json',body=original[member])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            headers = {'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true','access-control-allow-headers':'*','access-control-allow-methods':'POST'}
            if request.method == 'OPTIONS':intercepted.fulfill(status=204,headers=headers);return
            body = ortb_request(request);bidder = 'openx' if 'openx.net' in url else 'pubmatic'
            row['bidderRequests'].append({'at':page.evaluate('Date.now()'),'bidder':bidder,'requestId':body.get('id'),'impressionIds':[r['id'] for r in body['imp']]})
            intercepted.fulfill(content_type='application/json',headers=headers,body=json.dumps(ortb_banner_response(body,bidder=bidder,price=1.5 if bidder=='openx' else 1.25)))
        elif '/gampad/ads' in parsed.path:
            wire = decode_gam_request(request);row['wire'].append(wire)
            captured = page.evaluate("()=>Object.fromEntries(googletag.pubads().getSlots().map(s=>[s.getSlotElementId(),{path:s.getAdUnitPath(),sizes:s.getSizes().filter(z=>typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))")
            bids = {r['adId']:r for r in page.evaluate('__qa341.read()')['seenNativeBids']};responses = []
            for native_id,entry in bind_gam_wire(wire,captured):
                ad_id = entry['targeting'].get('hb_adid',[None])[0];bid = bids.get(ad_id);size = [bid['width'],bid['height']] if bid else captured[native_id]['sizes'][0]
                responses.append(filled_gam_response([native_id],paths={native_id:captured[native_id]['path']},ad_ids={native_id:ad_id},sizes={native_id:size}))
            intercepted.fulfill(status=200,content_type='text/plain; charset=utf-8',headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true'},body=''.join(responses))
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file'):
            intercepted.fulfill(content_type='application/json',headers={'access-control-allow-origin':'*'},body=json.dumps({'dataAsOf':'2026-12-21','conversions':{'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}}))
        else:row['blocked'].append({'host':parsed.hostname,'path':parsed.path});intercepted.abort()
    context.route('**/*',route)
    if hasattr(context,'route_web_socket'):context.route_web_socket('**/*',lambda socket:socket.close())
    context.add_init_script(CONSENT);context.add_init_script(OBSERVER);context.add_init_script(SEND_OBSERVER)
    now = datetime(2026,12,21,12,tzinfo=timezone.utc);page.clock.install(time=now);page.clock.pause_at(now+timedelta(seconds=1))
    try:
        page.goto(PAGE,wait_until='domcontentloaded');row['before'] = page.evaluate('__qaCompatBefore')
        until(page,lambda:page.evaluate("()=>__qa341.gptEvents.filter(e=>e.type==='slotRenderEnded'&&!e.empty).length>=3"),'Original package did not fill all3 real positions')
        advance(page,500);exercise(page,row,a,name,check)
        check(not row['errors'] and not row['state']['errors'],'No uncaught native/browser error')
        check(all(sha256(read_file(Path(a['filesDir'])/n)) == p['sha256'] for n,p in a['files'].items()),'All original package members remain byte-identical')
        if not a['mode']['effectivePrebid']:check(not row['bidderRequests'] and not any(r['kind'] == 'sdk' for r in row['resources']) and not row['state']['calls'],'OFF uses no SDK/SSP/native Prebid demand')
        row['passed'] = True;row['proof'] = _case(row,a,engine,allowed_cases=set(CASES))
    except Exception as error:
        row['passed'] = False;row['error'] = str(error)
        try:row['failureState'] = page.evaluate('__qa341.read()');row['failureGeometry'] = page.evaluate(MEASURE,a['logicalBindings'])
        except Exception as capture:row['captureError'] = str(capture)
    finally:context.close()
    return row
