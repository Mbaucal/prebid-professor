"""Focused saved React preview checks; actual archived adapter, synthetic SDKs, no network."""
import argparse
import base64
import hashlib
import json
import os
import re
import traceback
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parent.parent
URL='https://saved-preview.example.invalid/test'

def read_report(page):
    return page.evaluate('window.__REACT_PACKAGE_PREVIEW_REPORT()')

def apply_signals(page,ready=True):
    page.get_by_label('Business signals are ready',exact=True).set_checked(ready)
    page.get_by_role('button',name='Apply signals',exact=True).click()

def allow_synthetic_cmp(page):
    page.get_by_label('Synthetic CMP state',exact=True).select_option('not-applicable')

def wait_phase(page,phase):
    page.wait_for_function('phase=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.phase===phase',arg=phase)

def hidden_parent(page,fixture):
    parent=page.locator('[data-react-preview-containers]')
    parent.evaluate("node=>node.style.display='none'")
    apply_signals(page)
    allow_synthetic_cmp(page)
    wait_phase(page,'ready')
    page.wait_for_timeout(1500)
    assert read_report(page)['requests']==[],'A display:none publisher parent must block initial demand.'
    assert page.locator('[data-react-route] [data-ad-position]').first.evaluate('node=>node.getClientRects().length')==0
    parent.evaluate("node=>{node.style.display='';node.style.width='0px';}")
    page.wait_for_timeout(1000)
    assert read_report(page)['requests']==[],'A zero-width publisher parent must block initial demand.'
    page.locator('.slot-card').nth(1).evaluate("node=>node.style.display='none'")
    slot=page.locator('[data-react-route] [data-ad-position]').first
    slot.evaluate("node=>{node.style.minHeight='0px';node.style.height='0px';}")
    parent.evaluate("node=>node.style.width=''")
    rect=slot.evaluate('node=>({width:node.getBoundingClientRect().width,height:node.getBoundingClientRect().height,boxes:node.getClientRects().length})')
    assert rect['width']>0 and rect['height']==0 and rect['boxes']>0,rect
    parent.scroll_into_view_if_needed()
    page.wait_for_function('()=>window.__REACT_PACKAGE_PREVIEW_REPORT().requestStats.calls>0')
    first=read_report(page)['requests'][0]
    assert [item['id']for item in first['slots']]==['Billboard'],first
    assert not any(item['id']=='InText_1'for row in read_report(page)['requests']for item in row['slots'])
    return {'displayNoneSuppressed':True,'zeroWidthSuppressed':True,'zeroHeightPlaceholderRequests':True,'zeroHeightLayout':rect,'firstRequestedIds':[item['id']for item in first['slots']]}

def cmp_wait(page,fixture):
    deadline=fixture.get('cmpTimeoutMs')
    assert isinstance(deadline,(int,float))and 0<deadline<=30000,'Use the actual compiled CMP deadline.'
    apply_signals(page)
    wait_phase(page,'user-decision')
    started=page.evaluate('performance.now()')
    page.wait_for_timeout(deadline+600)
    held=page.evaluate('performance.now()')-started
    assert read_report(page)['requests']==[],'Exceeding the CMP deadline must not grant permission.'
    expect(page.locator('[data-react-phase]')).to_have_text('user-decision')
    allow_synthetic_cmp(page)
    page.wait_for_function('()=>window.__REACT_PACKAGE_PREVIEW_REPORT().requests.length>0')
    first=read_report(page)['requests'][0]
    assert all(item['targeting'].get('aq_consent_wait')==['timeout']for item in first['slots']),first
    return {'compiledDeadlineMs':deadline,'observedPendingMs':held,'requestsBeforeCmpDecision':0,'firstConsentLabels':[item['targeting']['aq_consent_wait']for item in first['slots']]}

def provider_status(page,fixture):
    page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().providerStatus.last?.phase==='signals-pending'")
    page.wait_for_timeout(750)
    before=read_report(page)['providerStatus']['callbackCount']
    page.wait_for_timeout(2000)
    after=read_report(page)['providerStatus']['callbackCount']
    assert after==before,{'phase':'signals-pending','before':before,'after':after}
    page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().providerStatus.last?.stalled===true",timeout=15000)
    stalled=read_report(page)['providerStatus']
    assert stalled['last']['phase']=='signals-pending' and stalled['last']['waitingMs']>=10000,stalled
    assert stalled['callbackCount']==after+1,stalled
    expect(page.get_by_text('A required signal is still missing. Waiting does not grant permission or start ads.',exact=True)).to_be_visible()
    assert read_report(page)['requests']==[]
    allow_synthetic_cmp(page)
    apply_signals(page)
    page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().providerStatus.last?.phase==='ready'")
    page.wait_for_function('()=>window.__REACT_PACKAGE_PREVIEW_REPORT().requestStats.requestEvents>0')
    page.wait_for_timeout(1500)
    before_ready=read_report(page)['providerStatus']['callbackCount']
    page.wait_for_timeout(2000)
    after_ready=read_report(page)['providerStatus']['callbackCount']
    assert after_ready==before_ready,{'phase':'ready','before':before_ready,'after':after_ready}
    expect(page.locator('[data-react-resources]')).to_contain_text('providerStatus')
    expect(page.locator('[data-react-phase]')).to_have_text('ready')
    assert read_report(page)['providerStatus']['last']['stalled']is False
    return {'unchangedPendingCallbacks':after-before,'stalledCallbackObserved':True,'stalledWaitingMs':stalled['last']['waitingMs'],'unchangedReadyCallbacks':after_ready-before_ready,'readyRecoveryObserved':True}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixtures',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--development-source',action='store_true')
    args=parser.parse_args();folder=args.fixtures.resolve()
    fixture=json.loads((folder/'fixture.json').read_text());model=json.loads((folder/'model.json').read_text());headers=json.loads((folder/'headers.json').read_text());html=(folder/'page.html').read_text()
    version=fixture['runtimeVersion']
    assert version==model['runtimeVersion'] and version in ['3.35.4','3.36.0','3.36.1']
    assert fixture['demandMode']=='gam'and not model['assets']['prebid']and len(model['units'])==2
    assert fixture['profile']==model['reactPreview']['profile']==('kit-v3' if version in ['3.36.0','3.36.1'] else 'kit-v2')
    assert fixture['registeredSource']or args.development_source,'Unregistered diagnostic source requires explicit --development-source.'
    assert "connect-src 'none'"in headers['content-security-policy']
    embedded=json.loads(re.search(r'<script type="application/json"data-react-test-model>(.*?)</script>',html,re.S)[1])
    assert embedded['deliveryMode']=='simulation'and embedded['assets']==model['assets']and embedded['runtimeVersion']==model['runtimeVersion']
    result={'fixture':fixture,'scope':__doc__,'registered':fixture['registeredSource'],'productionReady':False,'fullAcceptance':False,'nativeTransportVerified':False,'adsSha256':hashlib.sha256(base64.b64decode(model['assets']['ads'])).hexdigest(),'cases':[]}
    scenarios={'hidden-parent':hidden_parent,'cmp-lifecycle-wait':cmp_wait,'provider-status':provider_status}
    with sync_playwright()as playwright:
        browser=playwright.chromium.launch(headless=True,**({'executable_path':os.environ['MANAGED_PREVIEW_CHROMIUM']}if os.environ.get('MANAGED_PREVIEW_CHROMIUM')else{}));result['browserVersion']=browser.version
        for width,hydrate in [(1440,False),(390,True)]:
            for name,scenario in scenarios.items():
                context=browser.new_context(viewport={'width':width,'height':900});page=context.new_page();network=[];errors=[]
                row={'case':name,'width':width,'hydrationSimulation':hydrate,'passed':False,'externalAdRequests':0}
                page.on('pageerror',lambda error:errors.append(str(error)))
                def route(request):
                    network.append(request.request.url)
                    if request.request.url.split('?')[0]==URL:request.fulfill(status=200,headers=headers,body=html)
                    else:request.abort()
                page.route('**/*',route)
                try:
                    page.goto(URL+('?view=react&hydrate=1'if hydrate else'?view=react'))
                    page.get_by_role('button',name='Start React test',exact=True).click();wait_phase(page,'signals-pending')
                    if hydrate:page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().events.some(event=>event.type==='hydration')")
                    runtime=read_report(page)['runtime'];assert runtime['runtimeVersion']==version and runtime['siteId']==model['siteId']and runtime['protocol']=='managed-display-v1'
                    row['proof']=scenario(page,fixture)
                    assert not errors,errors
                    assert not read_report(page)['errors'],read_report(page)['errors']
                    assert len(network)==1,network
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
                    row['runtime']=read_report(page)['runtime'];row['providerStatus']=read_report(page)['providerStatus'];row['passed']=True
                    page.locator('[data-react-resources]').screenshot(path=str(folder/f'audit-{name}-{width}-{hydrate}.png'))
                except Exception as error:
                    row['failure']=str(error);row['traceback']=traceback.format_exc()
                    try:row['failureState']=read_report(page)
                    except Exception:pass
                finally:context.close()
                result['cases'].append(row);print(json.dumps({'case':name,'width':width,'passed':row['passed'],'failure':row.get('failure')}),flush=True)
        browser.close()
    result['passed']=all(row['passed']for row in result['cases']);args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(result,indent=2)+'\n')
    return 0 if result['passed']else 1

if __name__=='__main__':raise SystemExit(main())
