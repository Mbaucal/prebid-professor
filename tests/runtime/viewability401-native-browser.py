"""Actual compiled native Prebid with synthetic GPT boundary and intercepted demand.

This suite proves native object/render/policy behavior. Its GPT event dispatcher
is controlled and explicitly does not prove a naturally delivered GAM winner.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright


SETUP = r"""({enabled, pixels, scope}) => {
  const pb=window.pbjs, qa=pb?.viewability401Qa;
  if (qa?.protocol!=='TEST-ONLY-ad-viewability-401') throw Error('QA artifact required');
  window.fixture={epoch:0, ready:true, mismatch:false, slots:[], listeners:new Map(), events:[], bids:[]};
  const f=window.fixture;
  f.pubads={getSlots:()=>f.slots,
    addEventListener:(name,fn)=>{if(!f.listeners.has(name))f.listeners.set(name,new Set()); f.listeners.get(name).add(fn);},
    removeEventListener:(name,fn)=>f.listeners.get(name)?.delete(fn)};
  window.googletag={pubads:()=>f.pubads,cmd:{push:fn=>fn()}};
  f.emit=(name,extra={})=>{const ev={slot:f.slot,...extra}; f.events.push(name); for(const fn of f.listeners.get(name)||[])fn(ev);};
  f.slot={getSlotElementId:()=>f.code,getAdUnitPath:()=>'/123456789/qa401'}; f.code='P1'; f.slots.push(f.slot);
  f.consent=(p7=true, vendor=true)=>({gdprApplies:true,consentString:'synthetic-consent-401',
    vendorData:{purpose:{consents:{1:true,2:true,4:true,7:p7},legitimateInterests:{}},
      vendor:{consents:{69:vendor},legitimateInterests:{}},publisher:{restrictions:{}}}});
  pb.setConfig({debug:false,bidderTimeout:500,userSync:{syncEnabled:false},
    gvlLegalBasisMapping:{69:{purposes:[1,2,4,7],legIntPurposes:[],flexiblePurposes:[],specialFeatures:[]}}});
  qa.configurePolicy();
  qa.setConsent(scope==='false'?{gdprApplies:false}:scope==='unknown'?{consentString:'synthetic'}:f.consent());
  f.getConsent=native=>({ready:f.ready&&!f.mismatch,epoch:f.epoch});
  f.enable=()=>pb.adViewability.createOwner({siteId:'qa-401',firePixels:pixels,getConsent:f.getConsent});
  if(enabled)f.owner=f.enable();
  pb.onEvent('bidViewable',bid=>f.events.push('native-bidViewable:'+bid.adId));
  f.auction=(opts={})=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Actual auction did not complete within 3 seconds')),3000);
    const code=opts.code||f.code;
    pb.removeAdUnit(code);
    const bids=(opts.bidderCodes||['qaFeedback401']).map(bidder=>({bidder,params:{currency:'EUR'}}));
    pb.addAdUnits({code,mediaTypes:{banner:{sizes:[[300,250]]}},bids,deferBilling:opts.deferred===true});
    pb.requestBids({adUnitCodes:[code],timeout:500,bidsBackHandler:(responses)=>{
      clearTimeout(timer);
      const received=responses[code]?.bids||[];
      if(!received.length){reject(Error('No actual synthetic response: '+JSON.stringify(responses)));return;}
      f.bids.push(...received); resolve(received.map(b=>b.adId));
    }});
  });
  f.prepare=(ids,fresh=true)=>f.owner?.prepare({slot:f.slot,code:f.code,adIds:ids,fresh});
  f.render=adId=>{
    const wrapper=document.createElement('iframe');wrapper.dataset.qaWrapper='1';
    document.getElementById(f.code).append(wrapper);
    f.wrapper=wrapper; f.doc=wrapper.contentDocument;
    pb.renderAd(f.doc,adId);
  };
  f.snapshot=()=>({native:f.owner?.snapshot()||null,log:qa.log(),events:f.events,
    listenerCount:[...f.listeners.values()].reduce((n,values)=>n+values.size,0),
    creativeFrames:f.doc?.querySelectorAll('iframe').length||0});
  return {module:pb.adViewability?.protocol, owner:!!f.owner};
}"""


MUTATIONS = {
    'wrapper-document-open': "f.doc.open();f.doc.write('<html><body>replaced</body></html>');f.doc.close();",
    'wrapper-body-replacement': "f.doc.body.innerHTML='<div>replaced</div>';",
    'wrapper-document-root-replacement': "f.doc.documentElement.replaceWith(f.doc.createElement('html'));",
    'wrapper-remove': "f.wrapper.remove();",
    'wrapper-source-same-value': "f.wrapper.srcdoc=f.wrapper.srcdoc;",
    'wrapper-reparent': "document.getElementById('other').append(f.wrapper);",
    'creative-frame-remove': "f.doc.querySelector('iframe').remove();",
    'creative-frame-source-same-value': "const frame=f.doc.querySelector('iframe');frame.srcdoc=frame.srcdoc;",
    'host-id-mutation': "document.getElementById(f.code).id='P1-renamed';",
    'host-id-duplicate': "const node=document.createElement('div');node.id=f.code;document.body.append(node);",
    'host-remove-reappend': "const node=document.getElementById(f.code);node.remove();document.body.append(node);",
    'ancestor-state-preserving-move': "const node=document.getElementById('host-parent');document.getElementById('other').moveBefore(node,null);",
}


CASES = [
    'positive-pixels-off', 'positive-pixels-on', 'positive-deferred-pixels-off',
    'positive-gdpr-false', 'positive-exact-alias', 'positive-unrelated-dom',
    'positive-alias-explicit-mapping', 'positive-retained-unused-bid', 'positive-two-serial-bids',
    'positive-wrapper-style', 'default-off', 'unknown-consent', 'canonical-consent-mismatch',
    'p7-rejected', 'vendor-rejected', 'p7-priority-allow-rejected', 'native-p7-uninstalled',
    'consent-revoked-before-view', 'runtime-epoch-changed-before-view',
    'callback-revokes-consent', 'callback-mutates-identity', 'direct-backfill',
    'callback-uninstalls-p7', 'callback-promotes-deferred-billing',
    'policy-changes-consent', 'policy-changes-additional-consent', 'policy-uninstalls-p7',
    'render-callback-mutates-identity', 'render-callback-revokes-consent',
    'alias-missing-gvl', 'alias-analytics-name-collision',
    'direct-without-native-render', 'repeat-viewability', 'repeat-same-bid',
    'multiple-native-render-starts', 'old-unviewed-request-overlap',
    'slot-object-replaced', 'unknown-slot-history', 'stop-before-view',
    'duplicate-owner-identical', 'duplicate-owner-conflict',
    *MUTATIONS.keys(),
]


def run_case(browser, source, name):
    context=browser.new_context(viewport={'width':1280,'height':900},service_workers='block')
    traffic=[]
    errors=[]
    def route(request):
        url=request.request.url
        if url=='https://native401.example.invalid/':
            request.fulfill(content_type='text/html',body='<!doctype html><html><body><section id="host-parent"><div id="P1"></div></section><section id="other"></section></body></html>')
        elif url=='https://bid401.example.invalid/bid':
            traffic.append({'url':url,'kind':'bid'})
            request.fulfill(content_type='application/json',body='{}')
        elif url.startswith('https://track401.example.invalid/'):
            traffic.append({'url':url,'kind':'tracker'})
            request.fulfill(content_type='application/javascript' if url.endswith('.js') else 'image/gif',body='' if url.endswith('.js') else b'GIF89a\x01\x00\x01\x00\x00\x00\x00\x3b')
        else:
            traffic.append({'url':url,'kind':'unexpected'})
            request.abort()
    context.route('**/*',route)
    page=context.new_page()
    page.on('pageerror',lambda error:errors.append(str(error)))
    result={'name':name,'passed':False}
    try:
        page.goto('https://native401.example.invalid/')
        page.add_script_tag(content=source)
        setup=page.evaluate(SETUP,{'enabled':name!='default-off','pixels':name=='positive-pixels-on',
            'scope':'false' if name=='positive-gdpr-false' or name.startswith('alias-') else 'unknown' if name=='unknown-consent' else 'true'})
        assert setup['module']=='ad-viewability-1'
        assert setup['owner'] is (name!='default-off')
        if name=='positive-exact-alias':
            page.evaluate("pbjs.aliasBidder('qaFeedback401','qaAlias401',{gvlid:69})")
        if name in ['positive-alias-explicit-mapping','alias-missing-gvl','alias-analytics-name-collision']:
            page.evaluate("pbjs.aliasBidder('qaFeedback401','qaAlias401')")
        if name=='positive-alias-explicit-mapping':
            page.evaluate("pbjs.viewability401Qa.setMapping({qaAlias401:69})")
        if name=='alias-analytics-name-collision':
            page.evaluate("pbjs.viewability401Qa.registerGvl('analytics','qaAlias401',69)")
        if name=='p7-rejected' or name=='p7-priority-allow-rejected':
            # Requests stay enabled: the measurement-specific denial is applied after the auction.
            pass
        if name=='duplicate-owner-identical':
            assert page.evaluate("fixture.enable()===fixture.owner")
        if name=='duplicate-owner-conflict':
            assert page.evaluate("pbjs.adViewability.createOwner({siteId:'different',firePixels:false,getConsent:fixture.getConsent})===null")
        ids=page.evaluate("""name=>fixture.auction({deferred:name==='positive-deferred-pixels-off'||(name.startsWith('callback-')&&name!=='callback-promotes-deferred-billing'),
          bidderCodes:name==='positive-exact-alias'||name==='positive-alias-explicit-mapping'||name.startsWith('alias-')?['qaAlias401']:['qaFeedback401']})""",name)
        assert len(ids)==1
        if name.startswith('alias-'):
            page.evaluate('pbjs.viewability401Qa.setConsent(fixture.consent())')
        if name=='positive-retained-unused-bid':
            newer_ids=page.evaluate('fixture.auction()')
            assert newer_ids[0]!=ids[0]
            ids+=newer_ids
        prepared=page.evaluate("""({ids,name})=>{
          const f=fixture;
          if(name==='canonical-consent-mismatch')f.mismatch=true;
          if(name==='unknown-slot-history')f.emit('slotRequested');
          const result=f.prepare(ids,name!=='unknown-slot-history');
          f.emit('slotRequested');return result;
        }""",{'ids':ids,'name':name})
        if name not in ['default-off','unknown-consent','canonical-consent-mismatch','unknown-slot-history']:
            assert prepared is True, {'prepared':prepared,'snapshot':page.evaluate('fixture.snapshot()')}
        if name!='direct-without-native-render':
            if name=='render-callback-mutates-identity':
                page.evaluate("pbjs.viewability401Qa.mutateOnNextRender({identity:{adId:'changed-in-render-callback'}})")
            if name=='render-callback-revokes-consent':
                page.evaluate("pbjs.viewability401Qa.mutateOnNextRender({consent:null})")
            page.evaluate('(id)=>fixture.render(id)',ids[0])
            page.wait_for_function("fixture.snapshot().log.some(row=>row.type==='adRenderSucceeded')",timeout=5000)
            render_log=page.evaluate("fixture.snapshot().log.filter(row=>row.type==='adRenderSucceeded')")
            assert render_log[-1]['nativeObjectIsResponseObject'] is True
            assert render_log[-1]['identityUnchanged'] is (name!='render-callback-mutates-identity')
            assert render_log[-1]['docAvailable'] is True
            page.wait_for_function("fixture.doc.querySelector('iframe')!==null" if name not in ['default-off'] else "true",timeout=3000)
        before=page.evaluate('fixture.snapshot()')
        before_traffic=len(traffic)
        if name=='multiple-native-render-starts':
            # Re-enter native rendering against the same request before consuming viewability.
            page.evaluate('(id)=>pbjs.renderAd(fixture.doc,id)',ids[0])
            page.wait_for_timeout(80)
        if name=='old-unviewed-request-overlap':
            page.evaluate('(ids)=>{fixture.prepare(ids,false);fixture.emit("slotRequested");}',ids)
        action=MUTATIONS.get(name,'')
        if name=='positive-unrelated-dom': action="document.getElementById('other').append(document.createElement('span'));"
        if name=='positive-wrapper-style': action="f.wrapper.style.height='251px';document.getElementById(f.code).style.minHeight='251px';"
        if name=='p7-rejected': action="pbjs.viewability401Qa.setConsent(f.consent(false));"
        if name=='vendor-rejected': action="pbjs.viewability401Qa.setConsent(f.consent(true,false));"
        if name=='p7-priority-allow-rejected': action="pbjs.viewability401Qa.setConsent(f.consent(false));pbjs.viewability401Qa.addActivityRule(true,1);"
        if name=='native-p7-uninstalled': action="pbjs.viewability401Qa.uninstallTcf();"
        if name=='consent-revoked-before-view': action="pbjs.viewability401Qa.setConsent(null);"
        if name=='runtime-epoch-changed-before-view': action="f.epoch++;"
        if name=='callback-revokes-consent': action="pbjs.viewability401Qa.mutateOnNextViewable({consent:f.consent(false)});"
        if name=='callback-mutates-identity': action="pbjs.viewability401Qa.mutateOnNextViewable({identity:{adId:'changed-during-callback'}});"
        if name=='callback-uninstalls-p7': action="pbjs.viewability401Qa.mutateOnNextViewable({uninstall:true});"
        if name=='callback-promotes-deferred-billing': action="pbjs.viewability401Qa.mutateOnNextViewable({identity:{deferBilling:true}});"
        if name=='policy-changes-consent': action="const data=f.consent();data.consentString='new-consent-in-policy';pbjs.viewability401Qa.mutateOnNextPolicy({consent:data});"
        if name=='policy-changes-additional-consent': action="const data=f.consent();data.addtlConsent='1~69';pbjs.viewability401Qa.mutateOnNextPolicy({consent:data});"
        if name=='policy-uninstalls-p7': action="pbjs.viewability401Qa.mutateOnNextPolicy({uninstall:true});"
        if name=='slot-object-replaced': action="f.slots.splice(0,1,{getSlotElementId:()=>f.code});"
        if name=='stop-before-view': action="f.owner.stop();"
        page.evaluate("""({action,name})=>{
          const f=fixture;
          f.emit('slotRenderEnded',{isEmpty:false,isBackfill:name==='direct-backfill'});
          if(action)Function('f',action)(f);
          f.emit('impressionViewable');
          if(name==='repeat-viewability')f.emit('impressionViewable');
        }""",{'action':action,'name':name})
        page.wait_for_timeout(100)
        if name=='repeat-same-bid':
            page.evaluate("""ids=>{const f=fixture;f.prepare(ids,false);f.emit('slotRequested');f.render(ids[0]);}""",ids)
            page.wait_for_timeout(100)
            page.evaluate("fixture.emit('slotRenderEnded',{isEmpty:false,isBackfill:false});fixture.emit('impressionViewable')")
            page.wait_for_timeout(100)
        if name=='positive-two-serial-bids':
            next_ids=page.evaluate('fixture.auction()')
            assert next_ids[0]!=ids[0]
            page.evaluate("""ids=>{const f=fixture;f.prepare(ids,false);f.emit('slotRequested');f.render(ids[0]);}""",next_ids)
            page.wait_for_function("fixture.snapshot().log.filter(row=>row.type==='adRenderSucceeded').length===2",timeout=3000)
            page.evaluate("fixture.emit('slotRenderEnded',{isEmpty:false,isBackfill:false});fixture.emit('impressionViewable')")
            page.wait_for_timeout(100)
        after=page.evaluate('fixture.snapshot()')
        callbacks=[row for row in after['log'] if row['type']=='adapterViewable']
        events=[row for row in after['events'] if row.startswith('native-bidViewable:')]
        positive=name.startswith('positive-') or name in ['repeat-viewability','repeat-same-bid','duplicate-owner-identical','duplicate-owner-conflict']
        callback_only=name.startswith('callback-')
        successful_bids=2 if name=='positive-two-serial-bids' else 1
        assert len(callbacks)==(successful_bids if positive else 1 if callback_only else 0), {'callbacks':callbacks,'after':after}
        assert len(events)==(successful_bids if positive else 0), {'events':events,'after':after}
        if name=='positive-retained-unused-bid':assert callbacks[0]['adId']==ids[0], callbacks
        if name.startswith('policy-'):assert sum(row['type']=='policyMutation' for row in after['log'])==1,after
        view_traffic=[row for row in traffic if row['url'].endswith('/view.png') or row['url'].endswith('/view.js')]
        assert len(view_traffic)==(2 if name=='positive-pixels-on' else 0), {'traffic':traffic,'after':after}
        assert sum(row['kind']=='bid' for row in traffic)==(2 if name in ['positive-retained-unused-bid','positive-two-serial-bids'] else 1), traffic
        assert not any(row['kind']=='unexpected' for row in traffic), traffic
        bills=[row for row in after['log'] if row['type']=='adapterBillable']
        if (callback_only and name!='callback-promotes-deferred-billing') or name=='direct-without-native-render':
            assert not bills, after
        elif name=='positive-deferred-pixels-off':
            assert not any(row['type']=='adapterBillable' for row in before['log']), before
            assert len(bills)==successful_bids, after
        else:
            assert len(bills)==successful_bids, after
        assert sum(row['url'].endswith('/bill') for row in traffic)==len(bills), {'traffic':traffic,'billableCallbacks':bills}
        assert sum(row['kind']=='tracker' for row in traffic)==len(bills)+len(view_traffic), traffic
        if name=='default-off':
            assert after['listenerCount']==0 and after['native'] is None
        elif name=='stop-before-view':
            assert after['listenerCount']==0 and after['native']['stopped'] is True
        else:
            assert after['listenerCount']==3
        assert not errors, errors
        result.update(passed=True,prepared=prepared,before=before,after=after,traffic=traffic,
            feedbackTraffic=traffic[before_traffic:],browserErrors=errors)
    except Exception as error:
        import traceback
        result.update(error=repr(error),traceback=traceback.format_exc(),traffic=traffic,browserErrors=errors)
        try:result['failedSnapshot']=page.evaluate('fixture.snapshot()')
        except Exception:pass
    finally:
        context.close()
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prebid',type=Path,required=True)
    parser.add_argument('--manifest',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--case',action='append')
    args=parser.parse_args()
    source=args.prebid.read_text()
    manifest=json.loads(args.manifest.read_text())
    digest=hashlib.sha256(source.encode()).hexdigest()
    assert digest==manifest['buildSha256']
    assert manifest['sourceCommit']=='195e0c6069928ed906bde550cb4e4183d1dc8474'
    assert manifest['kind']=='ad-prebid-audit-fixture' and 'viewability401Qa' in manifest['modules']
    cases=args.case or CASES
    assert all(name in CASES for name in cases)
    args.out.mkdir(parents=True,exist_ok=True)
    report={'scope':'Actual compiled native Prebid + exact native renderer and consent/activity policy; synthetic GPT event boundary and synthetic fully intercepted demand. No real GAM winner or SSP acceptance claim.',
        'buildSha256':digest,'sourceCommit':manifest['sourceCommit'],'passed':False,'cases':[]}
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        report['browserVersion']=browser.version
        try:
            for name in cases:
                result=run_case(browser,source,name)
                report['cases'].append(result)
                print(json.dumps({'case':name,'passed':result['passed'],'error':result.get('error')}),flush=True)
        finally:browser.close()
    report['passed']=len(report['cases'])==len(cases) and all(row['passed'] for row in report['cases'])
    (args.out/'result.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':report['passed'],'passedCases':sum(row['passed'] for row in report['cases']),'cases':len(report['cases']),'report':str(args.out/'result.json')}))
    return 0 if report['passed'] else 1


if __name__=='__main__':
    raise SystemExit(main())
