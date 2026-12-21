"""Real pinned GPT response-metadata calibration; no publisher or revenue claim."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

METADATA_FIELDS={'creativeId':14,'lineItemId':15,'advertiserId':16,'campaignId':17}
METADATA={'creativeId':717171,'lineItemId':515151,'advertiserId':424242,'campaignId':616161}


def metadata_response(response,values):
    """Set standard response fields, letting unchanged GPT parse them itself."""
    if set(values)!=set(METADATA_FIELDS)or any(type(value)is not int or not 0<value<2**31 for value in values.values()):
        raise AssertionError('Choose exact positive standard synthetic response metadata IDs')
    lines=response.splitlines();assert len(lines)==2,'Select exactly one native-slot response'
    first=json.loads(lines[0]);assert len(first)==1
    metadata=next(iter(first.values()));assert len(metadata)==34
    for key,index in METADATA_FIELDS.items():metadata[index]=[values[key]]
    return json.dumps(first,separators=(',',':'))+'\n'+lines[1]+'\n'


class MetadataScenario:
    def run(self,page,row,artifact,check):
        from native_browser import advance
        from refresh_scenarios import checkpoint
        from synthetic_responses import decode_gam_request,bind_gam_wire,filled_gam_response
        row['checkpoints']={'initial':checkpoint(page,row)};row['metadataResponses']=[]
        page.evaluate('''() => {
          __qa341.metadataEvents=[];__qa341.metadataGetters=googletag.pubads().getSlots().map(slot=>({slot,getter:slot.getResponseInformation}));
          googletag.pubads().addEventListener('slotRenderEnded',event=>__qa341.metadataEvents.push({
            nativeId:event.slot.getSlotElementId(),path:event.slot.getAdUnitPath(),empty:event.isEmpty,
            event:{advertiserId:event.advertiserId,lineItemId:event.lineItemId,campaignId:event.campaignId,creativeId:event.creativeId},
            response:event.slot.getResponseInformation()}));
        }''')
        def route(intercepted):
            wire=decode_gam_request(intercepted.request);row['wire'].append(wire)
            captured=page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>[s.getSlotElementId(),{
              path:s.getAdUnitPath(),sizes:s.getSizes().filter(z=>typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
            state=page.evaluate('__qa341.read()');bids={value['adId']:value for value in state['seenNativeBids']};responses=[]
            for native_id,entry in bind_gam_wire(wire,captured):
                ad_id=entry['targeting'].get('hb_adid',[None])[0];bid=bids.get(ad_id)
                size=[bid['width'],bid['height']]if bid else captured[native_id]['sizes'][0]
                response=metadata_response(filled_gam_response([native_id],paths={native_id:captured[native_id]['path']},
                    ad_ids={native_id:ad_id},sizes={native_id:size}),METADATA)
                responses.append(response);row['metadataResponses'].append({'nativeId':native_id,'path':captured[native_id]['path'],
                    'values':METADATA,'bodySha256':__import__('hashlib').sha256(response.encode()).hexdigest()})
            intercepted.fulfill(content_type='text/plain; charset=utf-8',headers={
                'access-control-allow-origin':'https://qa341-artifact.example.invalid',
                'access-control-allow-credentials':'true'},body=''.join(responses))
        page.route('**/gampad/ads**',route);advance(page,37000)
        row['metadataEvents']=page.evaluate('__qa341.metadataEvents')
        row['nativeMetadataGettersUnchanged']=page.evaluate('__qa341.metadataGetters.every(value=>value.slot.getResponseInformation===value.getter)')
        check(row['metadataResponses']and row['metadataEvents'],'Actual original refresh did not receive native metadata transport/event')
        check(row['nativeMetadataGettersUnchanged'],'Native response-information getter changed')
        check(all(all(event['response'].get(key)==value and event['event'].get(key)==value for key,value in METADATA.items())
                  for event in row['metadataEvents']),'Pinned GPT did not independently parse exact native response metadata IDs')

    def validate(self,row,artifact,engine):
        from native_qualification import _case
        proof=_case(row,artifact,engine,allowed_cases={'gpt-response-metadata'})
        return {**proof,'scope':'native-response-metadata-calibration','runtime341Qualified':False,'fullAcceptance':False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--helpers-root',type=Path,required=True);parser.add_argument('--fixtures',type=Path,required=True)
    parser.add_argument('--expected-runtime-sha256',required=True);parser.add_argument('--engine',choices=['chromium','firefox','webkit'],required=True)
    parser.add_argument('--output',type=Path,required=True);parser.add_argument('--inside',action='store_true')
    args=parser.parse_args();helper=args.helpers_root.resolve();sys.path.insert(0,str(helper/'tests/runtime341'))
    from native_http import network_snapshot,assert_private_network
    from artifact_attestation import attest_fixtures,sha256,git
    from native_qualification import harness_files,source_identity
    from artifact_browser import run_artifact_case
    own=Path(__file__).resolve();head=git(own.parent,'rev-parse','HEAD').decode().strip()
    repo=Path(git(own.parent,'rev-parse','--show-toplevel').decode().strip())
    check_hash=sha256(own.read_bytes());assert sha256(git(repo,'show',head+':'+own.relative_to(repo).as_posix()))==check_hash
    hashes={'entry':check_hash,'qa':harness_files(helper)}
    if not args.inside:
        args.output.mkdir(parents=True,exist_ok=False);before=network_snapshot()
        env=dict(os.environ,REVENUE341_PARENT=json.dumps(before),REVENUE341_HARNESS=json.dumps(hashes))
        code=subprocess.call(['unshare','--user','--map-root-user','--net',sys.executable,str(own),*sys.argv[1:],'--inside'],env=env)
        path=args.output/'metadata-native.json';result=json.loads(path.read_text())if path.exists()else{'status':'FAIL','error':'No private receipt'}
        after=network_snapshot();assert before==after
        result.update(parentIsolation={'before':before,'after':after,'unchanged':True},processExitCode=code)
        path.write_text(json.dumps(result,indent=2)+'\n');return code
    parent=json.loads(os.environ['REVENUE341_PARENT']);before=network_snapshot();assert_private_network(before,parent,loopback_up=False)
    assert hashes==json.loads(os.environ['REVENUE341_HARNESS'])
    inputs=attest_fixtures(args.fixtures);assert inputs['source']['runtimeSha256']==args.expected_runtime_sha256
    artifact=next(value for value in inputs['artifacts']if value['key']=='on-refresh')
    from playwright.sync_api import sync_playwright
    with sync_playwright()as pw:
        launch={'headless':True}
        if args.engine=='chromium':launch.update(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
        browser=getattr(pw,args.engine).launch(**launch)
        row=run_artifact_case(browser,helper,artifact,'ads.js','gpt-response-metadata',args.engine,scenario=MetadataScenario())
        version=browser.version;browser.close()
    assert harness_files(helper)==hashes['qa']and sha256(own.read_bytes())==check_hash
    after=network_snapshot();assert_private_network(after,parent,loopback_up=False)
    result={'schemaVersion':1,'kind':'runtime341-native-response-metadata-calibration','status':'PASS'if row['passed']else'FAIL',
        'runtime341Qualified':False,'fullAcceptance':False,'source':source_identity(inputs),'fixturesSha256':inputs['fixturesSha256'],
        'engine':args.engine,'browserVersion':version,'harnessSha256':hashes,'entryWitness':{'path':str(own),'sourceHead':head},
        'networkIsolation':{'before':before,'after':after},'cases':[row]}
    (args.output/'metadata-native.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({'passed':row['passed'],'error':row.get('error'),'metadataEvents':row.get('metadataEvents')}))
    return 0 if row['passed']else 1


if __name__=='__main__':raise SystemExit(main())
