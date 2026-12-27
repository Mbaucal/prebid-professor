"""Offline cases for late and repeated CMP events. Run via biz_qa/run.sh."""
import os
import hashlib, json, sys
from pathlib import Path

import verify_biz as h

out=Path(sys.argv[2])
loaded={"cmpStatus":"loaded","eventStatus":"tcloaded","tcString":""}
outside=dict(loaded,gdprApplies=False)
valid=dict(loaded,gdprApplies=True,tcString="synthetic-existing")
cases=[
    ("cmpuishown",dict(loaded,gdprApplies=True,eventStatus="cmpuishown"),h.DECIDED),
    ("cmpuishown-stale",dict(valid,eventStatus="cmpuishown"),valid),
    ("no-design-unknown-scope",loaded,outside),
    ("no-design-unknown-scope-with-tc",dict(loaded,tcString="synthetic-existing"),outside),
    ("empty-tc",dict(loaded,gdprApplies=True),valid)
]
def scenario(browser,src,name,first,last):
    result={'scenario':name,'networkAttempts':0,'first':first,'final':last}
    ctx=browser.new_context(offline=True,service_workers='block',viewport={'width':1363,'height':936},timezone_id='Europe/Belgrade')
    page=ctx.new_page()
    url='https://offline.invalid/?adTest=biz-check'
    def route(r):
        if r.request.url==url and r.request.is_navigation_request() and r.request.frame==page.main_frame:
            r.fulfill(content_type='text/html',body=h.html(('P1',)))
        else:
            result['networkAttempts']+=1
            r.abort()
    ctx.route('**/*',route)
    if hasattr(ctx,'route_web_socket'):
        def reject(ws):
            result["networkAttempts"]+=1
            ws.close()
        ctx.route_web_socket("**/*",reject)
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    try:
        page.goto(url,wait_until='domcontentloaded',timeout=5000)
        page.clock.install()
        page.add_script_tag(content=h.STUB)
        if name.startswith('no-design'):
            page.evaluate("""()=>{
                window.cmpmngr={status:1};
                const get=performance.getEntriesByType.bind(performance);
                performance.getEntriesByType=type=>type==='resource'?[{name:'https://cdn.consentmanager.net/delivery/cmp.php',responseEnd:1}]:get(type);
            }""")
        page.add_script_tag(content=src)
        h.advance(page,400)
        result['listeners']=page.evaluate('__fixture.cmp.length')
        start=page.evaluate("tc=>{__emitCmp(tc);return Date.now()}",first)
        h.advance(page,11400)
        result['elapsedMs']=page.evaluate('Date.now()')-start
        result['before']=len(h.rows(page))
        page.evaluate("tc=>{__emitCmp(tc);__emitCmp(tc)}",last)
        h.advance(page,1700)
        result['afterTwo']=len(h.rows(page))
        page.evaluate("tc=>__emitCmp(tc)",last)
        h.advance(page,1700)
        result['afterThree']=[r['path'] for r in h.rows(page)]
        h.clean(page,result)
        h.require(not errors,str(errors))
        result['pass']=bool(result['listeners'] and result['elapsedMs']>10000 and (result['before'],result['afterTwo'],result['afterThree'])==(0,1,[h.path('P1')]))
    except Exception as exc:
        result.update({'pass':False,'error':str(exc)})
    finally:
        ctx.close()
    return result

report={'type':'Chromium with simulated GPT and CMP callbacks, clock accelerated. No real ads, consent decisions or CMP requests.','scripts':[]}
with h.sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=os.environ['CHROMIUM_PATH'],args=['--disable-dev-shm-usage','--disable-gpu'])
    report['chromium']=browser.version
    for f in [str(Path(sys.argv[1])/name)for name in ('ads.js','ads.min.js')]:
        raw=Path(f).read_bytes()
        data={'file':f, 'sha256':hashlib.sha256(raw).hexdigest(), 'checks':[]}
        report['scripts'].append(data)
        for case in cases:
            result=scenario(browser,raw.decode(),*case)
            print(f,case[0],result.get('pass'),result.get('before'),result.get('afterTwo'),result.get('afterThree'),result.get('error'),flush=True)
            data['checks'].append(result)
            out.write_text(json.dumps(report,indent=2))
    browser.close()
all_checks=[c for d in report['scripts'] for c in d['checks']]
report['passed']=sum(c['pass'] for c in all_checks)
report['total']=len(all_checks)
out.write_text(json.dumps(report,indent=2))
sys.exit(0 if report['passed']==report['total'] else 1)
