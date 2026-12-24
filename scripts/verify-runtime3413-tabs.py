#!/usr/bin/env python3
"""Fresh 3.41.3 actual visibility races; no DOM getter/event substitutions."""
import argparse,copy,hashlib,json,os,sys,traceback,zipfile
from collections import Counter
from datetime import datetime,timedelta,timezone
from pathlib import Path
from urllib.parse import urlsplit
from contextlib import nullcontext
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tests/runtime341'))
sys.path.insert(0,str(ROOT/'tests/runtime3413'))
from native_admission import admit,validate_result_scope,validate_binding
from receipt_checks import stable_calls
from early_tab_native import (NativeBrowserBridge,PrivateXvfb,NativeVisibility,case_context,
    checkpoint,saved_refresh_policy,native_refresh_targets,VISIBILITY_OBSERVER)
from artifact_attestation import read_file,sha256
from artifact_browser import fixture_page
from native_assets import load_gpt
from native_browser import CONSENT,OBSERVER,advance,until
from native_qualification import case_binding,_native_ledger
from synthetic_responses import bind_gam_wire,decode_gam_request,filled_gam_response,ortb_banner_response,ortb_request
ORIGIN='https://qa3413-native-tabs.example.invalid'
PAGE=ORIGIN+'/original/implementation.html'
INITIAL_POLICY={'kind':'fresh-3413-observed-initial-vs-automatic-refresh',
'rule':'One CMP-authorized initial request may load hidden; automatic hidden refresh remains forbidden.'}

def run_original_case(browser,bridge,root,artifact,program,name,engine):
    assert name in ('early-load-hidden','refresh-hidden')
    files=Path(artifact['filesDir'])
    raw=(files/'original.zip').read_bytes()
    assert sha256(raw)==artifact['zipSha256'],'Original ZIP differs'
    with zipfile.ZipFile(files/'original.zip') as archive:
        assert archive.testzip() is None and set(archive.namelist())==set(artifact['files'])
        original={key:archive.read(key) for key in archive.namelist()}
    assert all(sha256(data)==artifact['files'][key]['sha256'] for key,data in original.items())
    html=fixture_page(original['implementation.html'],program,artifact['logicalBindings'])
    gpt,gpt_pin=load_gpt(root)
    row={'schemaVersion':1,'kind':'runtime3413-native-early-tab-case','runtime3413Qualified':False,'fullAcceptance':False,
         'engine':engine,'program':program,'case':name,'binding':case_binding(artifact,program),'zipSha256':artifact['zipSha256'],'passed':False,
         'scope':'Original wrapper native page-visibility request races only','transport':'Original exact bytes with isolated synthetic route transport; no physical namespace claim',
         'checks':[],'resources':[],'bidderRequests':[],'wire':[],'blocked':[],'errors':[],'gptPin':gpt_pin,
         'fixturePage':{'originalHtmlSha256':sha256(original['implementation.html']),'servedHtmlSha256':sha256(html.encode()),
                        'changes':['select-original-program','synthetic-container-geometry']}}
    is_on=artifact['mode']['effectivePrebid']
    policies,eligible=saved_refresh_policy(artifact)
    row['savedRefreshPolicies']=policies;row['refreshEligibleLogicalIds']=sorted(eligible)
    held=[];phase={'value':'initial'}
    context,page=case_context(browser,bridge,viewport={'width':1280,'height':900})
    row['nativeBrowser']=bridge.ready
    controller=None
    def check(value,message):
        row['checks'].append({'passed':bool(value),'message':message})
        if not value:raise AssertionError(message)
    def resource(kind,url,data):row['resources'].append({'kind':kind,'url':url,'sha256':sha256(data),'byteSize':len(data)})
    def fulfill_bid(route,body,bidder):
        route.fulfill(content_type='application/json',headers={'access-control-allow-origin':ORIGIN,
            'access-control-allow-credentials':'true','access-control-allow-headers':'*','access-control-allow-methods':'POST'},
            body=json.dumps(ortb_banner_response(body,bidder=bidder,price=1.5 if bidder=='openx' else 1.25)))
    def route(intercepted):
        request,url=intercepted.request,intercepted.request.url;parsed=urlsplit(url)
        if url==PAGE:intercepted.fulfill(content_type='text/html',body=html)
        elif url==ORIGIN+'/original/'+program:
            resource('wrapper',url,original[program]);intercepted.fulfill(content_type='application/javascript',body=original[program])
        elif url==ORIGIN+'/original/prebid.js' and is_on:
            resource('sdk',url,original['prebid.js']);intercepted.fulfill(content_type='application/javascript',body=original['prebid.js'])
        elif url in gpt:
            resource('gpt',url,gpt[url]);intercepted.fulfill(content_type='application/javascript',body=gpt[url])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            if request.method=='OPTIONS':
                intercepted.fulfill(status=204,headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true',
                    'access-control-allow-headers':'*','access-control-allow-methods':'POST'});return
            body=ortb_request(request);bidder='openx' if 'openx.net' in url else 'pubmatic'
            row['bidderRequests'].append({'phase':phase['value'],'bidder':bidder,'requestId':body.get('id'),
                'impressionIds':[value['id'] for value in body['imp']]})
            if phase['value']=='awaiting-refresh':held.append((intercepted,body,bidder))
            else:fulfill_bid(intercepted,body,bidder)
        elif parsed.hostname in ('securepubads.g.doubleclick.net','pubads.g.doubleclick.net') and parsed.path=='/gampad/ads':
            wire=decode_gam_request(request);row['wire'].append(wire)
            captured=page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>
              [s.getSlotElementId(),{path:s.getAdUnitPath(),sizes:s.getSizes().filter(z=>typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
            state=page.evaluate('__qa341.read()');bids={bid.get('adId'):bid for bid in state['seenNativeBids']};responses=[]
            for native_id,entry in bind_gam_wire(wire,captured):
                ad_id=entry['targeting'].get('hb_adid',[None])[0];bid=bids.get(ad_id)
                size=[bid['width'],bid['height']] if bid else next(iter(captured[native_id]['sizes']),[300,250])
                responses.append(filled_gam_response([native_id],paths={native_id:captured[native_id]['path']},ad_ids={native_id:ad_id},sizes={native_id:size}))
            intercepted.fulfill(content_type='text/plain; charset=utf-8',headers={'access-control-allow-origin':ORIGIN,
                'access-control-allow-credentials':'true'},body=''.join(responses))
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file'):
            intercepted.fulfill(content_type='application/json',headers={'access-control-allow-origin':'*'},
                body=json.dumps({'dataAsOf':'2026-12-21','conversions':{'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}}))
        else:row['blocked'].append({'host':parsed.hostname,'path':parsed.path});intercepted.abort()
    context.route('**/*',route)
    if hasattr(context,'route_web_socket'):context.route_web_socket('**/*',lambda connection:connection.close())
    context.add_init_script(CONSENT+'\n__qa341SetConsent(false);');context.add_init_script(OBSERVER);context.add_init_script(VISIBILITY_OBSERVER)
    page.on('pageerror',lambda error:row['errors'].append(str(error)))
    now=datetime(2026,12,21,12,tzinfo=timezone.utc);page.clock.install(time=now);page.clock.pause_at(now+timedelta(seconds=1))
    def rendered():
        return page.evaluate('''() => {const q=__qa341.read();return q.nativeSlots.length>0&&q.nativeSlots.every(s=>
          q.gptEvents.some(e=>e.type==='slotRenderEnded'&&e.slot.nativeId===s.nativeId));}''')
    def handed_counts(state):
        return Counter(slot['nativeId'] for call in state['gamCalls'] for slot in call['slots'])
    try:
        page.goto(PAGE,wait_until='domcontentloaded');advance(page,250)
        row['pending']=checkpoint(page,row);pending=row['pending']['state']
        check(not pending['calls'] and not pending['auctions'] and not pending['gamCalls'] and not row['wire']
              and not any(value['kind']=='sdk' for value in row['resources']),
              'Actual pending CMP gates native SDK auctions and GAM before native tab control')
        controller=NativeVisibility(bridge,page)
        if name=='early-load-hidden':controller.hide()
        page.evaluate('__qa341SetConsent(true)')
        if name=='early-load-hidden':
            def initial_sent():
                state=page.evaluate('__qa341.read()');counts=handed_counts(state)
                return bool(state['nativeSlots']) and all(counts[slot['nativeId']]>=1 for slot in state['nativeSlots'])
            until(page,initial_sent,'CMP-authorized legacy initial delivery did not complete while actually hidden',limit=15000)
            advance(page,500);row['initial']=checkpoint(page,row);first=row['initial']['state']
            expected=Counter({slot['nativeId']:1 for slot in first['nativeSlots']})
            owners,refresh_native=native_refresh_targets(first,artifact,eligible)
            row['initialPolicy']=INITIAL_POLICY
            check(row['initial']['visibility']['state']=='hidden' and handed_counts(first)==expected
                  and all(call.get('returned') and not call.get('error') for call in first['gamCalls'])
                  and all(slot['targeting'].get('refresh_count')==['0'] for slot in first['nativeSlots']),
                  'Source-backed legacy policy permits exactly one authorized INITIAL per current native position while truly hidden')
            advance(page,35000);row['hidden']=checkpoint(page,row);hidden=row['hidden']['state']
            check(row['hidden']['visibility']['state']=='hidden' and handed_counts(hidden)==expected
                  and len(row['wire'])==len(row['initial']['wire']) and len(hidden['calls'])==len(first['calls'])
                  and len(hidden['auctions'])==len(first['auctions'])
                  and all(slot['targeting'].get('refresh_count')==['0'] for slot in hidden['nativeSlots']),
                  'No duplicate INITIAL, automatic auction, GAM handoff or refresh_count advance occurs during35seconds of actual hidden time')
            if is_on:
                first_counter=(first['runtime'].get('operations') or {}).get('counters',{}).get('handed')
                hidden_counter=(hidden['runtime'].get('operations') or {}).get('counters',{}).get('handed')
                check(type(first_counter) is int and type(hidden_counter) is int and first_counter==hidden_counter,
                      'Actual hidden automatic refresh never advances the native SDK-operation handed counter')
            controller.show()
            until(page,lambda:all(handed_counts(page.evaluate('__qa341.read()'))[native_id]>=2 for native_id in refresh_native),
                  'First healthy refresh did not resume after the actual native visible return',limit=40000)
            advance(page,1000);resumed=page.evaluate('__qa341.read()')
            check(handed_counts(resumed)==Counter({native_id:2 if native_id in refresh_native else 1 for native_id in expected})
                  and all(slot['targeting'].get('refresh_count')==['1' if slot['nativeId'] in refresh_native else '0'] for slot in resumed['nativeSlots']),
                  'Visible return refreshes exactly the saved eligible positions once; disabled peers retain their one INITIAL and count0')
        until(page,rendered,'Original native delivery did not complete after visible admission',limit=15000);advance(page,500)
        if 'initial' not in row:row['initial']=checkpoint(page,row)
        initial=row['initial']['state']
        owners,refresh_native=native_refresh_targets(initial,artifact,eligible)
        row['nativeRefreshOwners']=owners;row['refreshEligibleNativeIds']=sorted(refresh_native)
        row['initialLedger']=_native_ledger(initial,row['initial']['wire'],artifact)
        check(row['initialLedger']['handedSlots']>0,'Actual authorized native GPT handoff and wire bind authored positions/GAM paths')
        if name=='refresh-hidden':
            if is_on:
                phase['value']='awaiting-refresh'
                until(page,lambda:bool(held),'Original natural refresh never reached a real SSP transport request',limit=40000)
                row['auctionStarted']=checkpoint(page,row)
                check(len(row['auctionStarted']['state']['auctions'])>len(initial['auctions']),
                      'Genuine original refresh auction begins while the native page is still visible')
                fresh_calls=row['auctionStarted']['state']['calls'][len(initial['calls']):]
                check(bool(fresh_calls) and all({unit['nativeId'] for unit in call['units']}==refresh_native for call in fresh_calls),
                      'Every actual in-flight native refresh auction contains only saved refresh-eligible positions; disabled peers never enter demand')
                controller.hide();phase['value']='hidden-response'
                row['heldNativeRequests']=[{'requestId':body.get('id'),'bidder':bidder,'impressionIds':[value['id'] for value in body['imp']]} for _,body,bidder in held]
                for intercepted,body,bidder in held:
                    try:fulfill_bid(intercepted,body,bidder)
                    except Exception as error:row.setdefault('nativeTransportCancellations',[]).append(str(error))
                held.clear();advance(page,35000)
            else:
                controller.hide();advance(page,35000)
            row['hidden']=checkpoint(page,row);hidden=row['hidden']['state']
            started=row.get('auctionStarted',row['initial'])['state']
            check(row['hidden']['visibility']['state']=='hidden' and len(hidden['calls'])==len(started['calls'])
                  and len(hidden['auctions'])==len(started['auctions']),
                  'No additional native SDK auction starts during35seconds of actual hidden time after the in-flight response is released')
            check(len(hidden['gamCalls'])==len(initial['gamCalls']) and len(row['wire'])==len(row['initial']['wire']),
                  'Actual native hidden condition suppresses refresh GAM handoff and wire after eligibility changes')
            counters=lambda state:(state['runtime'].get('operations') or {}).get('counters',{})
            if is_on:
                check(type(counters(initial).get('handed')) is int and type(counters(hidden).get('handed')) is int
                      and counters(hidden)['handed']==counters(initial)['handed'],
                      'Cancelled hidden refresh does not increase the original SDK-operation handed counter')
            else:row['counterEvidence']='OFF: actual GAM wire and per-position refresh_count; no SDK-operation counter is claimed'
            first={slot['nativeId']:slot['targeting'].get('refresh_count') for slot in initial['nativeSlots']}
            check(all(slot['targeting'].get('refresh_count')==first[slot['nativeId']] for slot in hidden['nativeSlots']),
                  'Cancelled hidden refresh does not increase per-position refresh_count targeting')
            controller.show();phase['value']='visible-resume'
            until(page,lambda:len(row['wire'])>len(row['initial']['wire']),'Eligible original refresh did not resume after a real native visible event',limit=40000)
            advance(page,1000)
            resumed=page.evaluate('__qa341.read()');initial_counts=handed_counts(initial)
            check(handed_counts(resumed)==Counter({native_id:initial_counts[native_id]+(1 if native_id in refresh_native else 0) for native_id in owners})
                  and all(slot['targeting'].get('refresh_count')==['1' if slot['nativeId'] in refresh_native else '0'] for slot in resumed['nativeSlots']),
                  'Cancelled hidden auction resumes exactly once for saved eligible positions and never refreshes disabled peers')
        row['state']=page.evaluate('__qa341.read()');row['visibilityControls']=controller.controls
        row['finalLedger']=_native_ledger(row['state'],row['wire'],artifact)
        check(not row['errors'] and not row['state']['errors'],'Native original tab race produces no uncaught page error')
        check(sha256((files/'original.zip').read_bytes())==artifact['zipSha256'],'Original ZIP remains unchanged')
        sdk=[value for value in row['resources'] if value['kind']=='sdk']
        if is_on:
            lease=(row['state']['runtime'].get('readiness') or {}).get('sdk')
            check(len(sdk)==1 and sdk[0]['sha256']==artifact['sdkSha256'] and lease and lease['status']=='ready'
                  and lease['requests']==1,'Actual original selected SDK initializes exactly once across native tab transitions')
            check(row['state']['instrumentation']['nativeRequestPointerUnchanged'] is True and row['state']['calls']
                  and row['state']['auctions'] and row['bidderRequests'],'Real native SDK pointer, auctions and SSP serialization remain intact')
        else:check(not sdk and not row['state']['calls'] and not row['state']['auctions'] and not row['bidderRequests'],
                   'OFF original never initializes an SDK or adds an auction around native tab transitions')
        row['passed']=True
    except Exception as error:
        row['error']=str(error);row['errorTraceback']=traceback.format_exc()
        if controller:row['visibilityControls']=controller.controls
        try:row['failure']=checkpoint(page,row)
        except Exception as capture:row['captureError']=str(capture)
    finally:
        for intercepted,_,_ in held:
            try:intercepted.abort()
            except Exception:pass
        if controller:controller.close()
        if bridge.ready.get('persistentDefaultContext'):
            # This context owns the whole ephemeral browser. Its caller closes
            # that browser once; closing both would mask the original case outcome.
            row['contextDisposal']='fresh-owned-browser-closed-once-by-caller'
        else:context.close()
    return row


def tab_artifact(original, runtime_sha):
    folder=Path(original['folder'])
    config=json.loads((folder/'config.json').read_text())
    manifest=json.loads((folder/'manifest.json').read_text())
    snapshot=json.loads((folder/'snapshot.json').read_text());requested=json.loads(snapshot['config']['config_json'])
    mappings=requested['runtimeControls']['publisherCompatibility']['units']
    bindings={u['code']:{'code':u['code'],'domId':mappings[u['code']]['domId'],
        'gamPath':snapshot['site']['gam_path'].rstrip('/')+'/'+mappings[u['code']]['gamCode']}
        for u in snapshot['units'] if u['enabled']==1 and u['type']!='DRAFT'}
    return {'key':original['key'],'filesDir':str(folder),'files':original['files'],'zipSha256':original['zipSha256'],
        'mode':manifest['mode'],'logicalBindings':bindings,'config':config,
        'roles':{'primaryLogicalId':'Primary','peerLogicalId':'Peer'},
        'runtimeSha256':runtime_sha,'sourceKind':'fresh-local-original',
        'effectiveConfigSha256':original['files']['config.json']['sha256'],
        'originalSnapshotSha256':hashlib.sha256((folder/'snapshot.json').read_bytes()).hexdigest(),
        'sdkSha256':original['files'].get('prebid.js',{}).get('sha256'),
        'programHashes':{name:original['files'][name]['sha256']for name in ['ads.js','ads.min.js']},
        'coreInventoryNamespace':'publisher-dom'if manifest['mode']['projection']=='gam-only'else'logical'}


def validate_tab_row_binding(row, artifact):
    assert row['zipSha256']==artifact['zipSha256'],'Tab original ZIP binding differs'
    assert row['binding']==case_binding(artifact,row['program']),'Tab original runtime/config/program/SDK binding differs'
    wrappers=[r for r in row['resources'] if r['kind']=='wrapper']
    assert len(wrappers)==1 and wrappers[0]['sha256']==artifact['programHashes'][row['program']] and wrappers[0]['url']==ORIGIN+'/original/'+row['program'],'Tab executed original program differs'
    sdk=[r for r in row['resources'] if r['kind']=='sdk']
    state=row['state']
    if artifact['mode']['effectivePrebid']:
        lease=(state['runtime'].get('readiness') or {}).get('sdk')
        assert len(sdk)==1 and sdk[0]['sha256']==artifact['sdkSha256'] and lease and lease['sha256']==artifact['sdkSha256'] and lease['requests']==1 and lease['status']=='ready','Tab native SDK lease differs'
        assert state['calls'] and state['auctions'] and row['bidderRequests'] and state['instrumentation']['nativeRequestPointerUnchanged'] is True,'Tab native SDK request authority differs'
    else:
        assert not sdk and not state['calls'] and not state['auctions'] and not row['bidderRequests'] and state['prebidVersion'] is None,'Tab OFF initialized native demand'


def validate(result, artifacts, admission):
    validate_result_scope(result, 'tabs')
    validate_binding(result, admission)
    originals={a['key']:a for a in artifacts if a['scenario']=='tabs'}
    expected = {(key, program, case) for key in originals
                for program in ('ads.js','ads.min.js') for case in ('early-load-hidden','refresh-hidden')}
    rows=result['rows']
    actual=[(r['binding']['artifactKey'],r['program'],r['case']) for r in rows]
    assert result.get('completed') is True and result.get('status')=='PASS','Incomplete native tab result'
    assert len(actual)==len(set(actual)) and set(actual)==expected,'Missing/duplicate native tab cases'
    admitted={key:tab_artifact(original,admission['runtimeSha256']) for key,original in originals.items()}
    for row in rows:
        artifact=admitted[row['binding']['artifactKey']]
        validate_tab_row_binding(row,artifact)
        assert row.get('passed') is True and row.get('checks') and all(c.get('passed') is True for c in row['checks']),'Failed/missing native tab assertions'
        assert [c['action'] for c in row['visibilityControls']]==['hide','show'],'Missing native visibility controls'
        for control in row['visibilityControls']:
            expected_state='hidden' if control['action']=='hide' else 'visible'
            assert control['after']['state']==expected_state and control['before']['state']!=expected_state,'Unobserved native visibility transition'
        initial,hidden,final=row['initial']['state'],row['hidden']['state'],row['state']
        assert row['hidden']['visibility']['state']=='hidden','Missing actual hidden checkpoint'
        assert len(row['hidden']['wire'])==len(row['initial']['wire']) and stable_calls(hidden)==stable_calls(initial),'Hidden refresh reached GAM'
        assert not row.get('errors') and not final['errors'],'Native tab errors'
        assert row['initialLedger']==_native_ledger(initial,row['initial']['wire'],artifact),'Tab initial native handoff/wire ledger differs'
        assert row['finalLedger']==_native_ledger(final,row['wire'],artifact),'Tab final native handoff/wire ledger differs'
        policies,eligible=saved_refresh_policy(artifact)
        owners,refresh_native=native_refresh_targets(initial,artifact,eligible)
        assert row['savedRefreshPolicies']==policies and row['nativeRefreshOwners']==owners and row['nativeRefreshEligibleNativeIds']==sorted(refresh_native),'Tab original refresh ownership differs'
        handed=lambda state:Counter(s['nativeId'] for call in state['gamCalls'] for s in call['slots'])
        first=Counter({native:1 for native in owners})
        assert handed(initial)==first and handed(hidden)==first,'Tab initial/hidden accepted handoff counts differ'
        assert handed(final)==Counter({native:2 if native in refresh_native else 1 for native in owners}),'Tab visible return did not refresh exactly the saved eligible positions'
        assert all(slot['targeting'].get('refresh_count')==['1' if slot['nativeId'] in refresh_native else '0'] for slot in final['nativeSlots']),'Tab visible refresh_count targeting differs'


def main():
    from playwright.sync_api import sync_playwright
    parser=argparse.ArgumentParser()
    parser.add_argument('--engine',choices=['chromium','firefox','webkit'],required=True)
    parser.add_argument('--inputs',type=Path,default=ROOT/'.generated/runtime3413-qa/inputs.json')
    parser.add_argument('--out',type=Path)
    args=parser.parse_args();inputs=json.loads(args.inputs.read_text())
    assert inputs['runtime']['version']=='3.41.3'
    admission=admit(ROOT,inputs)
    out=args.out or args.inputs.parent/('tabs-'+args.engine)
    assert not out.exists(),'Preserve prior raw tab evidence; use fresh originals/output'
    out.mkdir(parents=True)
    rows=[];result={'schemaVersion':1,'kind':'runtime3413-fresh-actual-tab-evidence','status':'FAIL','engine':args.engine,
        'sourceHead':inputs['sourceHead'],'runtimeSha256':inputs['runtime']['codeSha256'],'admission':admission,
        'limits':['Fresh local original programs with synthetic route transport; no hosted TEST ZIP acquisition or physical network namespace claim.',
        'Headed Chromium/Firefox use owned Xvfb/XTest. Firefox uses disclosed automation activity preferences; WebKit uses native page-proxy visibility.',
        'No visibility getter/event, native Prebid requestBids/callback, packaged SDK bytes or generated program is replaced.',
        'The inherited observer delegates GPT creation and pubads.refresh to their originals and records calls and native public events.']}
    def persist():
        result['rows']=rows;result['completed']=len(rows)==12
        result['admissionAfter']=admit(ROOT,inputs)if len(rows)==12 else None
        result['status']='PASS'if len(rows)==12 and all(row['passed']for row in rows)else'FAIL'
        (out/'result.json').write_text(json.dumps(result,indent=2)+'\n')
    try:
      with (PrivateXvfb(out)if args.engine!='webkit'else nullcontext(None))as display:
        if display:result['display']=display.proof
        with sync_playwright()as pw:
          for original in [row for row in inputs['artifacts']if row['scenario']=='tabs']:
            artifact=tab_artifact(original,inputs['runtime']['codeSha256'])
            for program in ['ads.js','ads.min.js']:
              for name in ['early-load-hidden','refresh-hidden']:
                owned=out/('browser-'+str(len(rows)));owned.mkdir(exist_ok=True)
                with NativeBrowserBridge(args.engine,ROOT,owned,headful=args.engine!='webkit')as bridge:
                  browser=getattr(pw,args.engine).connect(bridge.ready['endpoint'])
                  row=run_original_case(browser,bridge,ROOT,artifact,program,name,args.engine)
                  rows.append(row);browser.close()
                row['nativeBrowserRetirement']=getattr(bridge,'closed',None)
                persist();print(json.dumps({'engine':args.engine,'key':artifact['key'],'program':program,'case':name,'passed':row['passed'],'error':row.get('error')}),flush=True)
    except Exception as error:
      result['error']=str(error);result['traceback']=traceback.format_exc()
    persist()
    assert result['status']=='PASS',result.get('error','Actual native tab race failed; raw retained')
    validate(result,inputs['artifacts'],admission)
if __name__=='__main__':main()
