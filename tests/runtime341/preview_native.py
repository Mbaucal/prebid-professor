#!/usr/bin/env python3
"""Bounded original-package test-page smoke; never full runtime acceptance."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import socket
import struct
import sys
import zipfile
import time
from urllib.parse import urlsplit

PAGE='https://qa341-preview.example.invalid/test'


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def advance(page,milliseconds):
    # Playwright's virtual-clock injection reads navigator.serviceWorker and
    # throws in an opaque CSP sandbox. Native wall-clock timers stay untouched.
    page.wait_for_timeout(milliseconds)


def until(page,condition,message,limit=15000):
    end=time.monotonic()+limit/1000
    while time.monotonic()<end:
        if condition():return
        advance(page,50)
    raise AssertionError(message)


def network():
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as probe:
        flags=struct.unpack('16sH14s',fcntl.ioctl(probe.fileno(),0x8913,struct.pack('16sH14s',b'lo',0,b'')))[1]
    return {'networkNamespace':os.readlink('/proc/self/ns/net'),'userNamespace':os.readlink('/proc/self/ns/user'),
            'interfaces':[line.split(':',1)[0].strip() for line in Path('/proc/net/dev').read_text().splitlines()[2:]],
            'routes':Path('/proc/net/route').read_text(),'loopbackUp':bool(flags&1)}


def run(browser,root,artifact,preview,engine,output,*,empty=False,device_access_off=False):
    from artifact_attestation import read_file
    from native_assets import load_gpt
    from native_browser import CONSENT, OBSERVER
    from synthetic_responses import bind_gam_wire,decode_gam_request,filled_gam_response,ortb_banner_response,ortb_request
    html=read_file(preview['htmlPath'],expected=preview['htmlSha256'])
    gpt,gpt_pin=load_gpt(root)
    row={'kind':'runtime341-preview-native-case','scope':'preview-native-smoke','fullAcceptance':False,
         'artifact':artifact['key'],'engine':engine,'passed':False,'checks':[],'errors':[],
         'wire':[],'bidderRequests':[],'blocked':[],'resources':[],'gptPin':gpt_pin,
         'htmlSha256':digest(html),'mode':artifact['mode'],'programSha256':artifact['programHashes']['ads.min.js']}
    row.update(gamResponse='empty' if empty else 'filled',diagnosticDeviceAccessOff=device_access_off)
    # The page CSP already forbids worker access. Playwright's 'block' option
    # itself dereferences the throwing opaque-origin serviceWorker getter.
    context=browser.new_context(viewport={'width':1440,'height':1000})
    page=context.new_page()
    page.on('pageerror',lambda error:row['errors'].append({'message':str(error),'stack':error.stack}))

    def check(value,message):
        row['checks'].append({'passed':bool(value),'message':message})
        if not value:raise AssertionError(message)

    def route(intercepted):
        request,url=intercepted.request,intercepted.request.url
        parsed=urlsplit(url)
        origin=request.headers.get('origin','null')
        headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true',
                 'access-control-allow-headers':'*','access-control-allow-methods':'POST'}
        if url==PAGE:
            intercepted.fulfill(headers=preview['headers'],body=html)
        elif url.startswith('blob:') and request.resource_type=='script':
            # WebKit exposes local Blob loads to route(), whereas C/FF do not.
            # Permit only the canonical root's current private script; continue
            # the browser's local byte load instead of serving replacement code.
            owned=page.evaluate('''url=>{const c=window.__AD_AB_SDK_341,s=c?.rootLease.snapshot();
              return !!c&&s?.status==='loading'&&s.transport==='verified-embedded-bytes'&&s.url===url&&
                [...document.scripts].some(tag=>tag.src===url&&tag.integrity===c.descriptor.integrity&&tag.crossOrigin==='anonymous');}''',url)
            if owned:
                row['resources'].append({'kind':'native-private-blob-continuation','url':url,
                                         'descriptorSha256':artifact['sdkSha256']})
                intercepted.continue_()
            else:row['blocked'].append({'host':parsed.hostname,'path':parsed.path,'reason':'unowned-blob'});intercepted.abort()
        elif url in gpt:
            row['resources'].append({'kind':'gpt','url':url,'sha256':digest(gpt[url])})
            intercepted.fulfill(content_type='application/javascript',headers=headers,body=gpt[url])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            if request.method=='OPTIONS':intercepted.fulfill(status=204,headers=headers);return
            body=ortb_request(request);bidder='openx' if 'openx.net' in url else 'pubmatic'
            row['bidderRequests'].append({'bidder':bidder,'requestId':body.get('id'),
                                         'impressionIds':[value['id'] for value in body['imp']]})
            intercepted.fulfill(content_type='application/json',headers=headers,
                body=json.dumps(ortb_banner_response(body,bidder=bidder,price=1.5,empty=False)))
        elif '/gampad/ads' in parsed.path:
            wire=decode_gam_request(request);row['wire'].append(wire)
            if empty:intercepted.fulfill(status=204,body='');return
            captured=page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>
              [s.getSlotElementId(),{path:s.getAdUnitPath(),sizes:s.getSizes().filter(z=>
                typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
            state=page.evaluate('__qa341.read()');bids={value.get('adId'):value for value in state['seenNativeBids']}
            responses=[]
            for native_id,entry in bind_gam_wire(wire,captured):
                ad_id=entry['targeting'].get('hb_adid',[None])[0];bid=bids.get(ad_id)
                size=([bid['width'],bid['height']] if bid else next(iter(captured[native_id]['sizes']),[300,250]))
                responses.append(filled_gam_response([native_id],paths={native_id:captured[native_id]['path']},
                    ad_ids={native_id:ad_id},sizes={native_id:size}))
            intercepted.fulfill(content_type='text/plain; charset=utf-8',headers=headers,body=''.join(responses))
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file'):
            intercepted.fulfill(content_type='application/json',headers=headers,body=json.dumps(
                {'dataAsOf':'2026-12-21','conversions':{'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}}))
        else:
            row['blocked'].append({'host':parsed.hostname,'path':parsed.path});intercepted.abort()

    context.route('**/*',route)
    if hasattr(context,'route_web_socket'):context.route_web_socket('**/*',lambda socket:socket.close())
    context.add_init_script(CONSENT+'\n__qa341SetConsent(false);')
    context.add_init_script(OBSERVER)
    if device_access_off:
        # Explicit causal diagnostic, never part of an unmodified preview claim.
        context.add_init_script('window.pbjs=window.pbjs||{que:[]};pbjs.que.push(()=>pbjs.setConfig({deviceAccess:false}));')
    try:
        page.goto(PAGE,wait_until='domcontentloaded')
        row['sandboxBaseline']=page.evaluate('''() => {
          const cookie=Object.getOwnPropertyDescriptor(Document.prototype,'cookie');
          const local=Object.getOwnPropertyDescriptor(window,'localStorage'),session=Object.getOwnPropertyDescriptor(window,'sessionStorage');
          window.__qaPreviewSurface341={cookie,local,session,storage:navigator.storage,parent:window.parent};
          let nativeCookieRead='working';try{void document.cookie;}catch(error){nativeCookieRead=error.name;}
          return {origin:window.origin,ownCookie:!!Object.getOwnPropertyDescriptor(document,'cookie'),nativeCookieRead,
            parentIsSelf:window.parent===window,prototypeCookiePresent:!!cookie};
        }''')
        check(not page.locator('[data-manual-consent]').is_checked(),'Manual CMP bypass starts unchecked')
        check(not row['wire'] and not row['resources'],'Before Start no GPT/SDK/demand is loaded')
        page.locator('[data-action="start"]').click()
        advance(page,800)
        row['pending']=page.evaluate('''() => ({native:__qa341.read(),
          lease:window.__AD_AB_SDK_341?.rootLease.snapshot()||null,
          scripts:[...document.scripts].filter(s=>s.src.startsWith('blob:')).map(s=>s.src),
          summary:document.querySelector('[data-summary]').textContent,
          errors:document.querySelector('[data-errors]').textContent})''')
        pending=row['pending'];native=pending['native']
        check(not native['prebidVersion'] and not native['calls'] and not native['auctions'] and
              not native['gamCalls'] and not row['wire'] and not pending['scripts'],
              'Real UI Start with pending CMP loads no native SDK, auction or GAM request')
        if artifact['mode']['effectivePrebid']:
            check(pending['lease'] and pending['lease']['status']=='idle','Canonical byte-backed SDK root stays idle until wrapper CMP grant')
        page.evaluate('__qa341SetConsent(true)');row['grantAt']=page.evaluate('Date.now()')
        if artifact['inactiveOnly']:
            advance(page,2500)
        else:
            for binding in artifact['logicalBindings'].values():
                if binding['code'] in artifact['mode']['inactiveFormats']:continue
                page.evaluate('id=>document.getElementById(id)?.scrollIntoView({block:"center"})',binding['domId'])
                advance(page,800)
            until(page,lambda:page.evaluate('__qa341.gptEvents.some(e=>e.type==="slotRenderEnded")'),
                  'Actual saved minified wrapper did not produce native GPT render',limit=15000)
            advance(page,1000)
        row['state']=page.evaluate('__qa341.read()')
        row['preview']=page.evaluate('''() => ({lease:window.__AD_AB_SDK_341?.rootLease.snapshot()||null,
          blobScripts:[...document.scripts].filter(s=>s.src.startsWith('blob:')).map(s=>({src:s.src,integrity:s.integrity})),
          contextPresent:!!window.__AD_AB_SDK_341,summary:document.querySelector('[data-summary]').textContent,
          errors:document.querySelector('[data-errors]').textContent,
          deviceAccess:typeof window.pbjs?.getConfig==='function'?pbjs.getConfig('deviceAccess'):null,
          capabilityNotice:document.querySelector('[data-preview-capabilities]')?.textContent||null,
          overflow:document.documentElement.scrollWidth>innerWidth})''')
        row['sandboxFinal']=page.evaluate('''() => {
          const before=window.__qaPreviewSurface341,prototype=Object.getOwnPropertyDescriptor(Document.prototype,'cookie');
          const cookie=Object.getOwnPropertyDescriptor(document,'cookie'),local=Object.getOwnPropertyDescriptor(window,'localStorage'),session=Object.getOwnPropertyDescriptor(window,'sessionStorage');
          const same=(a,b)=>a?.get===b?.get&&a?.set===b?.set&&a?.value===b?.value&&a?.configurable===b?.configurable&&a?.enumerable===b?.enumerable;
          return {origin:window.origin,prototypeUnchanged:same(before.cookie,prototype),parentUnchanged:before.parent===window.parent,
            localStorageDescriptorUnchanged:same(before.local,local),sessionStorageDescriptorUnchanged:same(before.session,session),
            navigatorStorageUnchanged:before.storage===navigator.storage,ownCookie:!!cookie,
            cookieDiscardOnlySurface:!!cookie&&cookie.configurable===false&&cookie.enumerable===false&&typeof cookie.get==='function'&&typeof cookie.set==='function',
            cookieEmpty:cookie?document.cookie==='':null};
        }''')
        simulated=bool(row['sandboxFinal']['ownCookie'])
        row['storageScope']='simulated-unavailable-cookie-in-opaque-preview' if simulated else 'unmodified-cookie-surface-in-isolated-preview'
        check(row['sandboxFinal']['prototypeUnchanged'] and row['sandboxFinal']['parentUnchanged'] and
              row['sandboxFinal']['localStorageDescriptorUnchanged'] and row['sandboxFinal']['sessionStorageDescriptorUnchanged'] and
              row['sandboxFinal']['navigatorStorageUnchanged'],'Preview preserves Document prototype, parent and storage permission/API surfaces')
        if simulated:
            check(artifact['mode']['effectivePrebid'] and not artifact['inactiveOnly'] and
                  row['sandboxBaseline']['origin']=='null' and not row['sandboxBaseline']['ownCookie'] and
                  row['sandboxBaseline']['nativeCookieRead']=='SecurityError' and
                  row['sandboxFinal']['cookieDiscardOnlySurface'] and row['sandboxFinal']['cookieEmpty'],
                  'Only actual opaque native cookie denial receives the owned empty discard-only Preview simulation')
            check('simulated as unavailable' in row['preview']['capabilityNotice'],'Actual Preview UI explicitly discloses unavailable-cookie simulation')
        state=row['state'];rendered=[event for event in state['gptEvents'] if event['type']=='slotRenderEnded']
        check(not row['errors'] and not state['errors'],'No uncaught native browser error')
        if artifact['inactiveOnly']:
            check(not row['resources'] and not state['gptReady'] and not state['calls'] and not row['wire'] and
                  not row['preview']['contextPresent'],'Original inactive package starts without GPT, SDK or requests')
        else:
            check(bool(state['gamCalls']) and bool(row['wire']) and any(event['empty'] is empty for event in rendered),
                  'Pinned actual GPT sends controlled wire and reports the chosen local fill outcome')
            for call in state['gamCalls']:
                for slot in call['slots']:
                    matches=[binding for binding in artifact['logicalBindings'].values() if binding['domId'] in slot['ancestorIds']]
                    check(len(matches)==1 and slot['path']==matches[0]['gamPath'],'Actual GPT N/path/DOM ancestry resolves to saved D and L')
            if artifact['mode']['effectivePrebid']:
                check(row['preview']['lease']['status']=='ready' and bool(row['preview']['blobScripts']) and
                      state['prebidVersion'].lstrip('v')==artifact['sdk'].version,'Wrapper loads exact packaged SDK through the private Blob lease')
                check(bool(state['calls']) and bool(row['bidderRequests']) and bool(state['responses']) and (empty or bool(state['renders'])),
                      'Unmodified native Prebid runs an actual SSP auction with real native responses'+('' if empty else ' and renderAd'))
                check(state['instrumentation']['nativeRequestPointerUnchanged'] is True,'Observer preserves actual native requestBids method identity')
                check(row['preview']['deviceAccess'] is False,'Native SDK confirms device storage is disabled in the isolated preview')
                if not device_access_off:
                    check(bool(row['preview']['capabilityNotice']) and 'user ID synchronization' in row['preview']['capabilityNotice'],
                          'Client-owned policy is disclosed by the actual diagnostics UI')
                known={slot['nativeId'] for call in state['gamCalls'] for slot in call['slots']}
                check(all(bid['nativeId'] in known for bid in state['responses']),'Actual native bid codes remain actual GPT native N')
            else:
                check(not state['prebidVersion'] and not state['calls'] and not state['auctions'] and
                      not row['preview']['contextPresent'] and not row['preview']['blobScripts'],
                      'OFF has no SDK context/load, auction or auction wait')
            first=min(event['at'] for event in state['gptEvents'] if event['type']=='slotRequested')
            row['firstGamAfterGrantMs']=first-row['grantAt']
        check(row['preview']['errors']=='No errors recorded.','Actual test-page UI reports no asset/startup error')
        check(not row['preview']['overflow'],'Desktop diagnostic UI has no horizontal overflow')
        page.screenshot(path=str(output/(digest(artifact['key'].encode())[:16]+'-'+engine+'.png')),full_page=True)
        narrow=browser.new_context(viewport={'width':390,'height':844})
        try:
            mobile=narrow.new_page()
            narrow.route('**/*',lambda request:request.fulfill(headers=preview['headers'],body=html)
                         if request.request.url==PAGE else request.abort())
            mobile.goto(PAGE,wait_until='domcontentloaded')
            row['narrowUi']=mobile.evaluate('''() => ({overflow:document.documentElement.scrollWidth>innerWidth,
              capabilityNotice:document.querySelector('[data-preview-capabilities]')?.textContent||null,
              sdkContextPresent:!!window.__AD_AB_SDK_341,gptReady:!!window.googletag?.apiReady})''')
            check(not row['narrowUi']['overflow'] and not row['narrowUi']['sdkContextPresent'] and not row['narrowUi']['gptReady'],
                  'Narrow diagnostics layout fits and does not start native assets before the real UI action')
            if artifact['mode']['effectivePrebid'] and not device_access_off:
                check(bool(row['narrowUi']['capabilityNotice']),'Narrow UI retains the preview capability notice')
            mobile.screenshot(path=str(output/(digest(artifact['key'].encode())[:16]+'-'+engine+'-390.png')),full_page=True)
        finally:narrow.close()
        row['passed']=True
    except Exception as error:
        row['error']=str(error)
        try:
            row['failureState']=page.evaluate('__qa341.read()')
            row['failurePreview']=page.evaluate('''() => ({lease:window.__AD_AB_SDK_341?.rootLease.snapshot()||null,
              sdkConfig:typeof window.pbjs?.getConfig==='function'?{deviceAccess:pbjs.getConfig('deviceAccess')}:null})''')
            row['uiFailure']=page.locator('[data-errors]').inner_text()
            page.screenshot(path=str(output/(digest(artifact['key'].encode())[:16]+'-'+engine+'-failure.png')),full_page=True)
        except Exception as capture:row['captureError']=str(capture)
    finally:context.close()
    return row


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--inputs',type=Path,action='append',required=True)
    parser.add_argument('--engine',choices=['chromium','firefox','webkit'],required=True)
    parser.add_argument('--original-zip',action='append',default=[],help='Original artifact key=actual download ZIP path')
    parser.add_argument('--empty-gam',action='store_true',help='Observe real GPT no-fill without a synthetic SafeFrame creative')
    parser.add_argument('--diagnostic-device-access-off',action='store_true',help='Causal diagnostic only: enqueue native deviceAccess=false before load')
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--inside',action='store_true',help=argparse.SUPPRESS)
    args=parser.parse_args();own=Path(__file__).read_bytes()
    if not args.inside:
        env=dict(os.environ,PREVIEW341_NETNS=os.readlink('/proc/self/ns/net'),PREVIEW341_USERNS=os.readlink('/proc/self/ns/user'),PREVIEW341_ENTRY=digest(own))
        os.execvpe('unshare',['unshare','--user','--map-root-user','--net',sys.executable,str(Path(__file__).resolve()),*sys.argv[1:],'--inside'],env)
    before=network()
    assert before['networkNamespace']!=os.environ['PREVIEW341_NETNS'] and before['userNamespace']!=os.environ['PREVIEW341_USERNS']
    assert before['interfaces']==['lo'] and not before['loopbackUp'] and len(before['routes'].splitlines())<=1
    assert digest(own)==os.environ['PREVIEW341_ENTRY']
    args.output.mkdir(parents=True,exist_ok=False)
    inputs=[json.loads(path.read_bytes()) for path in args.inputs];root=Path(inputs[0]['source']['sourceRoot'])
    sys.path.insert(0,str(root/'tests/runtime341'))
    from artifact_attestation import attest_source,attest_artifact,read_file
    from playwright.sync_api import sync_playwright
    selected=[];harness={str(Path(__file__).resolve()):digest(own)}
    original_zips=dict(value.split('=',1) for value in args.original_zip)
    for entry in inputs:
        assert digest(read_file(entry['preparer']['path']))==entry['preparer']['sha256']
        harness[entry['preparer']['path']]=entry['preparer']['sha256']
        for relative,value in entry['previewApplication']['files'].items():
            path=Path(entry['previewApplication']['root'])/relative
            assert digest(read_file(path))==value
            harness[str(path)]=value
        metadata_path=Path(entry['metadataPath']);metadata=json.loads(read_file(metadata_path,expected=entry['metadataSha256']))
        source=attest_source(entry['source'],metadata_path.parent)
        assert Path(entry['source']['sourceRoot'])==root
        for preview in entry['artifacts']:
            original=next(row for row in metadata['artifacts'] if row['key']==preview['key'])
            artifact=attest_artifact(original,metadata_path.parent,source)
            assert artifact['files']==preview['files']
            zip_info=original['acquisition'].get('zip');zip_hash=None
            if zip_info is None and artifact['key'] in original_zips:
                supplied=Path(original_zips[artifact['key']]).resolve()
                zip_info={'path':str(supplied),'sha256':digest(read_file(supplied))}
            assert zip_info is not None or original['acquisition'].get('kind')=='local-parity'
            if zip_info is not None:
                zip_path=(metadata_path.parent/zip_info['path']).resolve()
                zip_raw=read_file(zip_path,expected=zip_info['sha256'])
                with zipfile.ZipFile(zip_path) as archive:
                    assert archive.testzip() is None and set(archive.namelist())==set(artifact['files'])
                    assert all(archive.read(name)==read_file(Path(artifact['filesDir'])/name,expected=info['sha256']) for name,info in artifact['files'].items())
                zip_hash=digest(zip_raw)
            artifact['exactZipSha256']=zip_hash;selected.append((artifact,preview))
    for name in ['artifact_attestation.py','native_assets.py','native_browser.py','native_observer.js','synthetic_responses.py']:
        path=root/'tests/runtime341'/name;harness[str(path)]=digest(path.read_bytes())
    rows=[]
    with sync_playwright() as pw:
        launch={'headless':True}
        if args.engine=='chromium':launch.update(executable_path=os.environ.get('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
        browser=getattr(pw,args.engine).launch(**launch);version=browser.version
        for artifact,preview in selected:
            row=run(browser,root,artifact,preview,args.engine,args.output,empty=args.empty_gam,
                    device_access_off=args.diagnostic_device_access_off);row['exactZipSha256']=artifact['exactZipSha256'];rows.append(row)
            print(json.dumps({key:row.get(key) for key in ['artifact','engine','passed','error']}),flush=True)
            (args.output/'in-progress.json').write_text(json.dumps(rows,indent=2)+'\n')
        browser.close()
    assert all(digest(Path(path).read_bytes())==value for path,value in harness.items())
    for artifact,_ in selected:
        assert all(digest(read_file(Path(artifact['filesDir'])/name))==info['sha256'] for name,info in artifact['files'].items())
    after=network();assert before==after
    result={'schemaVersion':1,'kind':'runtime341-preview-native-smoke','scope':'preview-native-smoke',
            'fullAcceptance':False,'runtime341Qualified':False,'source':inputs[0]['source'],
            'engine':args.engine,'browserVersion':version,'passed':sum(row['passed'] for row in rows),'total':len(rows),
            'cases':rows,'harnessSha256':harness,'networkIsolation':{'before':before,'after':after},
            'previewApplications':[entry['previewApplication'] for entry in inputs],
            'transport':'Playwright fulfill/abort in fresh user/network namespace, loopback DOWN; no TCP/live demand',
            'limits':['Actual diagnostics Start/CMP/private byte-Blob startup only; no hosted authentication, full acceptance or publisher deployment claim.',
                      'An own unavailable-cookie adapter, when present, is Preview-only simulation after native sandbox denial; these results do not qualify native browser-cookie behavior, publisher storage, IDs or publisher runtime.']}
    (args.output/'preview-native.json').write_text(json.dumps(result,indent=2)+'\n')
    return 0 if result['passed']==result['total'] else 1


if __name__=='__main__':raise SystemExit(main())
