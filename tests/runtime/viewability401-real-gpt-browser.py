"""Pinned unmodified GPT + compiled native Prebid; all HTTP fulfilled or blocked.

Real GAM requests receive local 204s. The natural empty-render events prove the
passive GPT boundary, never a winning creative or a paid viewable impression.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright


ROOT=Path(__file__).resolve().parents[2]
ORIGIN='https://real-gpt401.example.invalid'
CASES=['off-empty-first-and-refresh','on-empty-first-and-refresh','on-owner-deduplication','on-pagehide-stop']


def run_case(browser,name,source,gpt):
    context=browser.new_context(viewport={'width':1280,'height':900},service_workers='block')
    wire=[]
    traffic=[]
    errors=[]
    def route(request):
        url=request.request.url
        if url==ORIGIN+'/':
            request.fulfill(content_type='text/html',body='<!doctype html><html><head><link rel="icon" href="data:,"><script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script></head><body><div id="P1" style="width:300px;height:250px"></div></body></html>')
        elif url in gpt:
            request.fulfill(content_type='application/javascript',body=gpt[url])
        elif '/gampad/ads?' in url:
            wire.append({'url':url,'query':parse_qs(urlsplit(url).query)})
            request.fulfill(status=204,body='')
        elif url=='https://bid401.example.invalid/bid':
            traffic.append({'kind':'synthetic-bid','url':url})
            request.fulfill(content_type='application/json',body='{}')
        else:
            # GPT may request its optional compression dictionary/diagnostics.
            # Every auxiliary request is retained in the receipt and blocked.
            traffic.append({'kind':'blocked-auxiliary','url':url})
            request.abort()
    context.route('**/*',route)
    page=context.new_page()
    page.on('pageerror',lambda error:errors.append(str(error)))
    result={'name':name,'passed':False}
    try:
        page.goto(ORIGIN+'/')
        page.wait_for_function('window.googletag?.apiReady===true',timeout=5000)
        page.add_script_tag(content=source.decode())
        setup=page.evaluate(r"""name=>{
          const pb=pbjs,qa=pb.viewability401Qa;
          if(qa?.protocol!=='TEST-ONLY-ad-viewability-401')throw Error('QA artifact required');
          const f=window.fixture={events:[],apiCalls:[],epoch:0};
          const p=f.p=googletag.pubads(),add=p.addEventListener,remove=p.removeEventListener;
          // Call-through observation only: event objects and GPT dispatch are native.
          p.addEventListener=function(name,fn){f.apiCalls.push({method:'add',name});return add.apply(this,arguments);};
          p.removeEventListener=function(name,fn){f.apiCalls.push({method:'remove',name});return remove.apply(this,arguments);};
          f.getConsent=()=>({ready:true,epoch:f.epoch});
          pb.setConfig({bidderTimeout:500,userSync:{syncEnabled:false},
            gvlLegalBasisMapping:{69:{purposes:[1,2,4,7],legIntPurposes:[],flexiblePurposes:[],specialFeatures:[]}}});
          qa.configurePolicy();qa.setConsent({gdprApplies:false});
          f.enable=()=>pb.adViewability.createOwner({siteId:'qa-real-gpt401',firePixels:false,getConsent:f.getConsent});
          if(!name.startsWith('off-'))f.owner=f.enable();
          f.ownerCalls=f.apiCalls.slice();
          for(const event of ['slotRequested','slotRenderEnded','impressionViewable']){
            p.addEventListener(event,value=>f.events.push({event,isEmpty:value.isEmpty??null,
              isBackfill:value.isBackfill??null,slotId:value.slot.getSlotElementId(),
              sameSlot:value.slot===f.slot,at:performance.now()}));
          }
          googletag.setConfig({disableInitialLoad:true});
          f.slot=googletag.defineSlot('/123456789/qa401',[300,250],'P1').addService(p);
          f.slot.setTargeting('qa_owner','native401');
          googletag.enableServices();googletag.display('P1');
          f.auction=()=>new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>reject(Error('Actual auction did not complete within 3 seconds')),3000);
            pb.addAdUnits({code:'P1',mediaTypes:{banner:{sizes:[[300,250]]}},bids:[{bidder:'qaFeedback401',params:{currency:'EUR'}}]});
            pb.requestBids({adUnitCodes:['P1'],timeout:500,bidsBackHandler:responses=>{
              clearTimeout(timer);
              const ids=responses.P1?.bids?.map(value=>value.adId)||[];
              if(!ids.length)reject(Error('No synthetic native bid'));else resolve(ids);
            }});
          });
          f.request=(ids,fresh)=>{const prepared=f.owner?.prepare({slot:f.slot,code:'P1',adIds:ids,fresh});p.refresh([f.slot]);return prepared;};
          f.snapshot=()=>({native:f.owner?.snapshot()||null,events:f.events,apiCalls:f.apiCalls,ownerCalls:f.ownerCalls,log:qa.log()});
          return {gptVersion:googletag.getVersion(),nativeModule:pb.adViewability.protocol,owner:!!f.owner};
        }""",name)
        assert setup['nativeModule']=='ad-viewability-1'
        if name=='on-owner-deduplication':
            assert page.evaluate('fixture.enable()===fixture.owner')
            assert page.evaluate("pbjs.adViewability.createOwner({siteId:'conflict',firePixels:false,getConsent:fixture.getConsent})===null")
        ids=page.evaluate('fixture.auction()')
        first=page.evaluate('(ids)=>fixture.request(ids,true)',ids)
        page.wait_for_function("fixture.events.filter(event=>event.event==='slotRenderEnded').length===1",timeout=5000)
        first_snapshot=page.evaluate('fixture.snapshot()')
        if name=='on-pagehide-stop':
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))")
        second=page.evaluate('(ids)=>fixture.request(ids,false)',ids)
        page.wait_for_function("fixture.events.filter(event=>event.event==='slotRenderEnded').length===2",timeout=5000)
        page.wait_for_timeout(100)
        after=page.evaluate('fixture.snapshot()')
        requested=[event for event in after['events'] if event['event']=='slotRequested']
        rendered=[event for event in after['events'] if event['event']=='slotRenderEnded']
        assert len(wire)==2 and len(requested)==2 and len(rendered)==2, {'wire':wire,'after':after}
        assert all(event['isEmpty'] is True and event['sameSlot'] is True for event in rendered), after
        assert not any(event['event']=='impressionViewable' for event in after['events']), after
        assert not any(event['type'] in ['adapterViewable','adRenderSucceeded','adapterBillable'] for event in after['log']), after
        assert len([row for row in traffic if row['kind']=='synthetic-bid'])==1, traffic
        assert not any(row['url'].startswith('https://track401.example.invalid/') for row in traffic), traffic
        assert not errors, errors
        for request in wire:
            query=request['query']
            assert query.get('gblpids')==['/123456789/qa401'], query
            assert query.get('prev_iu_szs')==['300x250'], query
            assert query.get('dids')==['P1'], query
            assert parse_qs(query.get('prev_scp',[''])[0]).get('qa_owner')==['native401'], query
        if name.startswith('off-'):
            assert after['native'] is None and after['ownerCalls']==[]
        else:
            assert first is True
            assert len(after['ownerCalls'])==3 and all(row['method']=='add' for row in after['ownerCalls']), after
            assert after['native']['counts']['notifyAttempts']==0
            if name=='on-pagehide-stop':
                assert second is False and after['native']['stopped'] is True, after
                assert len([row for row in after['apiCalls'] if row['method']=='remove'])==3, after
                assert after['native']['counts']['requests']==1, after
            else:
                assert second is True and after['native']['counts']['requests']==2, after
        result.update(passed=True,setup=setup,firstPrepared=first,secondPrepared=second,first=first_snapshot,
            after=after,wire=wire,traffic=traffic,browserErrors=errors)
    except Exception as error:
        import traceback
        result.update(error=repr(error),traceback=traceback.format_exc(),wire=wire,traffic=traffic,browserErrors=errors)
        try:result['failedSnapshot']=page.evaluate('fixture.snapshot()')
        except Exception:pass
    finally:context.close()
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prebid',type=Path,required=True)
    parser.add_argument('--manifest',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args()
    source=args.prebid.read_bytes()
    manifest=json.loads(args.manifest.read_text())
    assert hashlib.sha256(source).hexdigest()==manifest['buildSha256']
    assert manifest['kind']=='ad-prebid-audit-fixture' and 'viewability401Qa' in manifest['modules']
    gpt_root=ROOT/'vendor/gpt/m202611120201'
    gpt_manifest=json.loads((gpt_root/'manifest.json').read_text())
    gpt={}
    for entry in gpt_manifest['files']:
        data=(gpt_root/entry['file']).read_bytes()
        assert hashlib.sha256(data).hexdigest()==entry['sha256'] and len(data)==entry['bytes']
        gpt[entry['url']]=data
    args.out.mkdir(parents=True,exist_ok=True)
    report={'scope':'Pinned unmodified real GPT dispatch/serialization with actual compiled Prebid. Natural empty renders from local204 GAM only. No fabricated GPT event, native winner, SSP acceptance, paid impression or revenue claim.',
        'buildSha256':manifest['buildSha256'],'gptPins':gpt_manifest['files'],'cases':[],'passed':False}
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        report['browserVersion']=browser.version
        try:
            for name in CASES:
                result=run_case(browser,name,source,gpt)
                report['cases'].append(result)
                print(json.dumps({'case':name,'passed':result['passed'],'error':result.get('error')}),flush=True)
        finally:browser.close()
    report['passed']=all(row['passed'] for row in report['cases']) and len(report['cases'])==len(CASES)
    (args.out/'result.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':report['passed'],'passedCases':sum(row['passed'] for row in report['cases']),'cases':len(report['cases']),'report':str(args.out/'result.json')}))
    return 0 if report['passed'] else 1


if __name__=='__main__':
    raise SystemExit(main())
