"""Original Sticky-only refresh controls; independent QA owns final acceptance.

Only real CMP callbacks and the wrapper-created Close ad DOM control are inputs.
Native SDK methods, native callbacks and every original package byte stay intact.
"""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

CASES=frozenset(['sticky-only-refresh','sticky-close-during-auction','sticky-cmp-delayed','sticky-empty-retry-close'])


class StickyScenario:
    def __init__(self,name):
        if name not in CASES:raise ValueError('Unknown Sticky native case')
        self.name=name

    def run(self,page,row,artifact,assertion):
        from native_browser import advance
        from refresh_scenarios import checkpoint,handed
        roles=artifact['roles'];sticky=roles['stickyLogicalId'];bindings=artifact['logicalBindings']
        core=artifact['config']['core'];rules=core.get('adUnitRules',{})
        assertion(core['globalRefresh']['enabled'] is False,'Original global refresh is disabled')
        for logical_id in bindings:
            policy=rules.get(logical_id,rules.get('__DEFAULT__',{})).get('refresh',core['globalRefresh'])
            assertion(policy.get('enabled') is (logical_id==sticky),'Only original Sticky override permits refresh')
        assertion(rules[sticky]['refresh']['minSeconds']==30,'Original Sticky policy is30seconds')
        row['checkpoints']={'initial':checkpoint(page,row)}
        initial=row['checkpoints']['initial']['state'];counts=handed(initial,artifact)
        assertion(all(counts[logical_id]==1 for logical_id in bindings),'All real original positions completed one initial handoff')
        slots=[slot for slot in initial['nativeSlots'] if bindings[sticky]['domId'] in slot['ancestorIds']]
        assertion(len(slots)==1,'Sticky has one actual native N under its authored D')
        native_id=slots[0]['nativeId'];row['stickyNativeId']=native_id
        owned=[value for value in initial['runtime']['publisher']['slots'] if value['logicalId']==sticky]
        assertion(len(owned)==1 and owned[0]['nativeId']==native_id,'Initial Sticky has one captured owned native generation')
        row['stickyGeneration']=owned[0]['generation']
        row['initialStickyGeometry']=page.evaluate('''input=>{
          const describe=node=>{if(!node)return null;const r=node.getBoundingClientRect(),s=getComputedStyle(node);return {
            id:node.id,className:node.className,rect:{x:r.x,y:r.y,width:r.width,height:r.height},
            style:{display:s.display,visibility:s.visibility,opacity:s.opacity,position:s.position,overflowX:s.overflowX,overflowY:s.overflowY}};};
          const host=document.getElementById(input.nativeId),ancestors=[];for(let node=host;node;node=node.parentElement)ancestors.push(describe(node));
          return {dom:describe(document.getElementById(input.domId)),native:describe(host),
            iframes:host?[...host.querySelectorAll('iframe')].map(describe):[],ancestors};
        }''',{'nativeId':native_id,'domId':bindings[sticky]['domId']})
        if hasattr(self,'output'):page.screenshot(path=str(self.output/('initial-sticky-'+row['program']+'.png')),full_page=True)
        geometry=row['initialStickyGeometry']
        assertion(all(geometry[key]['rect']['width']>0 and geometry[key]['rect']['height']>0 for key in ['dom','native']) and
                  all(value['style']['display']!='none' and value['style']['visibility'] not in ['hidden','collapse'] and
                      float(value['style']['opacity'])>0 for value in geometry['ancestors']),
                  'Healthy actual authored Sticky D and native N have nonzero geometry and visible ancestors')
        page.evaluate('name=>{__qa341.phase=name;}',self.name)
        if self.name in ['sticky-close-during-auction','sticky-empty-retry-close']:
            page.evaluate(r'''input=>{
              const q=__qa341;q.stickyControl={armedAt:Date.now(),fired:false,actions:[]};
              const activate=event=>{
                if(q.phase!==input.name||q.stickyControl.fired)return;
                const host=document.getElementById(input.domId),nodes=[...document.querySelectorAll('#close_sticky_ad')];
                if(!host||nodes.length!==1)throw Error('Original Sticky close control is missing or ambiguous');
                const button=nodes[0],before={loaded:host.classList.contains('ad-loaded'),height:host.getBoundingClientRect().height};
                if(button.getAttribute('role')!=='button'||button.getAttribute('aria-label')!=='Close ad'||typeof button.onclick!=='function')throw Error('Original Sticky close control differs');
                q.stickyControl.fired=true;q.stickyControl.triggerState=JSON.parse(JSON.stringify(q.read()));
                button.click();
                q.stickyControl.actions.push({type:'owned-close-button-activation',at:Date.now(),
                  logicalId:input.logicalId,domId:input.domId,nativeId:input.nativeId,
                  buttonId:button.id,role:button.getAttribute('role'),label:button.getAttribute('aria-label'),
                  buttonUnderHost:host.contains(button),event,
                  before,after:{loaded:host.classList.contains('ad-loaded'),height:host.getBoundingClientRect().height}});
              };
              if(input.empty)googletag.pubads().addEventListener('slotRenderEnded',event=>{
                if(event.slot.getSlotElementId()===input.nativeId&&event.isEmpty===true)
                  activate({type:'actual-empty-slotRenderEnded',nativeId:event.slot.getSlotElementId(),isEmpty:event.isEmpty});
              });
              else pbjs.onEvent('auctionInit',event=>{
                if((event.adUnitCodes||[]).includes(input.nativeId))
                  activate({type:'actual-auctionInit',auctionId:event.auctionId,nativeIds:event.adUnitCodes});
              });
            }''',{'name':self.name,'nativeId':native_id,'logicalId':sticky,'domId':bindings[sticky]['domId'],
                   'empty':self.name=='sticky-empty-retry-close'})
            if self.name=='sticky-empty-retry-close':
                from synthetic_responses import decode_gam_request,bind_gam_wire
                row['emptyTransport']=[]
                def empty_sticky(route):
                    wire=decode_gam_request(route.request)
                    captured=page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>
                      [s.getSlotElementId(),{path:s.getAdUnitPath()}]))''')
                    actual=bind_gam_wire(wire,captured)
                    if len(actual)==1 and actual[0][0]==native_id:
                        row['wire'].append(wire);row['emptyTransport'].append({'wire':wire,'status':204,'nativeId':native_id})
                        route.fulfill(status=204,body='')
                    else:route.fallback()
                page.route('**/gampad/ads**',empty_sticky)
            advance(page,37000)
            row['closeControl']=page.evaluate('__qa341.stickyControl')
            assertion(row['closeControl']['fired'],'Actual configured Sticky refresh reached its selected native close boundary')
            assertion(len(row['closeControl']['actions'])==1,'One actual owned close button was activated')
            if self.name=='sticky-empty-retry-close':
                row['checkpoints']['afterEmptyClose']=checkpoint(page,row)
                advance(page,37000)
        elif self.name=='sticky-cmp-delayed':
            # Pause before the first30-second refresh becomes due, then cross it.
            advance(page,23000)
            row['checkpoints']['beforePause']=checkpoint(page,row)
            page.evaluate('__qa341SetConsent(false)')
            advance(page,17000)
            row['checkpoints']['pending']=checkpoint(page,row)
            pending=row['checkpoints']['pending']['state']
            before=row['checkpoints']['beforePause']['state']
            assertion(len(pending['calls'])==len(before['calls']) and len(pending['gamCalls'])==len(before['gamCalls']),
                      'Pending real CMP decision prevents native auctions and GAM across Sticky refresh deadline')
            page.evaluate('__qa341SetConsent(true)')
            remaining=next(value for value in before['runtime']['revenue']['positions'] if value['id']==sticky)['refresh']['remainingMs']
            row['earlyResumeBudgetMs']=int(max(2000,remaining+core.get('stickyTimeout',900)+2000))
            assertion(row['earlyResumeBudgetMs']<30000,'Early resume window is shorter than a new full Sticky dwell cycle')
            advance(page,row['earlyResumeBudgetMs'])
            row['checkpoints']['earlyResumed']=checkpoint(page,row)
            assertion(handed(row['checkpoints']['earlyResumed']['state'],artifact)[sticky]>handed(pending,artifact)[sticky],
                      'Already-due Sticky refresh resumes within retained dwell and native completion budget after CMP')
            advance(page,37000)
            row['checkpoints']['resumed']=checkpoint(page,row)
        else:
            advance(page,37000)
        row['checkpoints']['final']=checkpoint(page,row)
        row['finalStickyIdentity']=page.evaluate('''input=>({
          oldNativeConnected:[...document.querySelectorAll('[id]')].some(node=>node.id===input.nativeId&&node.isConnected),
          nativeSlots:googletag.pubads().getSlots().map(slot=>({nativeId:slot.getSlotElementId(),path:slot.getAdUnitPath()})),
          currentLogical:window.__AD_PUBLISHER_INTEGRATION.snapshot().slots.filter(value=>value.logicalId===input.logicalId)
        })''',{'nativeId':native_id,'logicalId':sticky})

    def validate(self,row,artifact,engine):
        from artifact_attestation import check
        from native_qualification import _case
        from refresh_scenarios import handed,revenue_cycles
        common=_case(row,artifact,engine,allowed_cases=CASES)
        geometry=row['initialStickyGeometry']
        check(all(geometry[key]['rect']['width']>0 and geometry[key]['rect']['height']>0 for key in ['dom','native']) and
              all(value['style']['display']!='none' and value['style']['visibility'] not in ['hidden','collapse'] and
                  float(value['style']['opacity'])>0 for value in geometry['ancestors']),
              'Initial Sticky native/publisher geometry was hidden or empty')
        sticky=artifact['roles']['stickyLogicalId'];initial=row['checkpoints']['initial']['state'];final=row['state']
        before=handed(initial,artifact);after=handed(final,artifact)
        for logical_id in artifact['logicalBindings']:
            if logical_id!=sticky:
                check(before[logical_id]==after[logical_id]==1,'Ordinary disabled-refresh peer changed its actual handoff count')
                check(revenue_cycles(final,logical_id,artifact)==revenue_cycles(initial,logical_id,artifact),
                      'Ordinary disabled-refresh peer cycle accounting changed')
        native_id=row['stickyNativeId']
        new_calls=final['calls'][len(initial['calls']):]
        check(new_calls and all(call['units'] and all(unit['nativeId']==native_id for unit in call['units']) for call in new_calls),
              'Automatic Sticky refresh auction includes a disabled peer or never ran')
        if self.name=='sticky-close-during-auction':
            check(after[sticky]==before[sticky] and len(final['gamCalls'])==len(initial['gamCalls']) and
                  revenue_cycles(final,sticky,artifact)<=revenue_cycles(initial,sticky,artifact),
                  'Closed Sticky sent GAM or increased committed cycle accounting')
            control=row['closeControl'];action=control['actions'][0]
            check(control['fired'] and action['type']=='owned-close-button-activation' and action['buttonId']=='close_sticky_ad' and
                  action['role']=='button' and action['label']=='Close ad' and action['before']['loaded'] is True and
                  action['after']['loaded'] is False,'Actual owned Sticky close UI did not change the real host')
            event=action['event']
            check(event['type']=='actual-auctionInit' and any(value['auctionId']==event['auctionId'] and native_id in value['nativeIds'] for value in final['auctions']),
                  'Sticky close race lacks the exact real native auction event')
            old=initial['runtime']['operations']['counters'];new=final['runtime']['operations']['counters']
            check(new['cancelled']>old['cancelled'] and new['handed']==old['handed'],
                  'Cancelled Sticky operation was not cancelled or incremented handoff accounting')
            original_owner=[value for value in initial['runtime']['publisher']['slots'] if value['logicalId']==sticky]
            check(len(original_owner)==1 and original_owner[0]['nativeId']==native_id and
                  row['stickyGeneration']==original_owner[0]['generation'] and
                  any(value['phase']=='cancelled' and value['nativeId']==native_id and value['generation']==row['stickyGeneration']
                      for value in final['runtime']['operations']['events']),
                  'Cancellation does not bind the exact captured original Sticky N/generation')
            identity=row['finalStickyIdentity'];publisher=final['runtime']['publisher']
            check(identity['oldNativeConnected'] is False and not identity['currentLogical'] and
                  all(value['nativeId']!=native_id for value in identity['nativeSlots']) and
                  not any(value['logicalId']==sticky or value['nativeId']==native_id for value in publisher['slots']) and
                  publisher['retired']>initial['runtime']['publisher']['retired'],
                  'Exact owned Sticky N was not physically retired or a replacement current instance exists')
            retired_rows=[value for value in final['runtime']['revenue']['positions'] if value['id']==sticky]
            check(len(retired_rows)==1 and retired_rows[0]['instance'] is None and
                  not any(value['current'] for value in retired_rows[0]['containers']),
                  'A current Sticky instance cannot decrease its cycle counter')
            requested=lambda state:Counter((value['slot']['nativeId'],value['slot']['path']) for value in state['gptEvents'] if value['type']=='slotRequested')
            serialized=lambda wires:Counter((value['wireId'],value['wirePath']) for wire in wires for value in wire['entries'])
            check(requested(final)==requested(initial) and serialized(row['wire'])==serialized(row['checkpoints']['initial']['wire']),
                  'A closed Sticky changed actual cumulative native requested or serialized wire counts')
            for key in ['freshWins','cachedWins','cacheApplied']:
                previous=((initial['runtime'].get('cache')or{}).get('counters')or{}).get(key)
                current=((final['runtime'].get('cache')or{}).get('counters')or{}).get(key)
                if previous is not None:check(current==previous,'Closed Sticky incremented cache consumption accounting')
        elif self.name=='sticky-empty-retry-close':
            closed=row['checkpoints']['afterEmptyClose']['state']
            check(handed(closed,artifact)[sticky]==before[sticky]+1 and after[sticky]==before[sticky]+1,
                  'Actual empty Sticky handoff or closed retry accounting differs')
            check(revenue_cycles(final,sticky,artifact)==revenue_cycles(closed,sticky,artifact),
                  'Closed empty-retry timer increased committed Sticky cycles')
            check(row['emptyTransport'] and all(value['status']==204 and value['nativeId']==native_id for value in row['emptyTransport']),
                  'Empty retry close did not use an actual isolated Sticky GAM204 response')
            action=row['closeControl']['actions'][0];event=action['event']
            check(event['type']=='actual-empty-slotRenderEnded' and event['isEmpty'] is True and
                  any(value['type']=='slotRenderEnded' and value['slot']['nativeId']==native_id and value['empty'] is True for value in final['gptEvents']),
                  'Empty-retry close lacks an actual native GPT empty event')
            check(action['after']['loaded'] is False and len(final['calls'])==len(closed['calls']) and len(final['gamCalls'])==len(closed['gamCalls']),
                  'Actual owned close activation failed to suppress a later empty retry auction or GAM')
        else:
            check(after[sticky]>before[sticky] and revenue_cycles(final,sticky,artifact)>revenue_cycles(initial,sticky,artifact),
                  'Sticky override did not send an actual automatic refresh while global refresh is disabled')
            if self.name=='sticky-cmp-delayed':
                pending=row['checkpoints']['pending']['state'];paused=row['checkpoints']['beforePause']['state']
                check(handed(pending,artifact)==handed(paused,artifact),'Pending CMP sent an actual GAM handoff')
                check(pending['runtime']['readiness']['consent']['ready'] is False and
                      final['runtime']['readiness']['consent']['ready'] is True,'Actual CMP pause/resume is not observed')
                early=row['checkpoints']['earlyResumed']['state']
                check(0<row['earlyResumeBudgetMs']<30000 and handed(early,artifact)[sticky]>handed(pending,artifact)[sticky],
                      'CMP resume did not release retained due refresh within the early completion budget')
        common.update(kind='runtime341-sticky-native-case',scope='partial-sticky-cohort',fullAcceptance=False,
                      stickyLogicalId=sticky,stickyNativeId=native_id,initialHandoffs=dict(before),finalHandoffs=dict(after))
        return common


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--helpers-root',type=Path,required=True)
    parser.add_argument('--fixtures',type=Path,required=True)
    parser.add_argument('--expected-runtime-sha',required=True)
    parser.add_argument('--expected-helper-head',default='c3f6b9b2b1ea04607b9405add129e752a2370697')
    parser.add_argument('--engine',choices=['chromium','firefox','webkit'],required=True)
    parser.add_argument('--case',choices=sorted(CASES),action='append')
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--inside',action='store_true',help=argparse.SUPPRESS)
    args=parser.parse_args();own=Path(__file__).read_bytes();sha=lambda raw:hashlib.sha256(raw).hexdigest()
    if not args.inside:
        env=dict(os.environ,STICKY341_PARENT_NETNS=os.readlink('/proc/self/ns/net'),STICKY341_PARENT_USERNS=os.readlink('/proc/self/ns/user'),STICKY341_MODULE=sha(own))
        os.execvpe('unshare',['unshare','--user','--map-root-user','--net',sys.executable,str(Path(__file__).resolve()),*sys.argv[1:],'--inside'],env)
    helper=args.helpers_root.resolve();sys.path.insert(0,str(helper/'tests/runtime341'))
    helper_head=subprocess.check_output(['git','rev-parse','HEAD'],cwd=helper,text=True).strip()
    assert helper_head==args.expected_helper_head
    from artifact_attestation import attest_source,attest_artifact,read_file
    from artifact_browser import run_artifact_case
    from playwright.sync_api import sync_playwright
    import importlib.util
    spec=importlib.util.spec_from_file_location('sticky_native_driver',helper/'scripts/verify-runtime341-native.py')
    driver=importlib.util.module_from_spec(spec);spec.loader.exec_module(driver)
    before=driver.network()
    assert before['networkNamespace']!=os.environ['STICKY341_PARENT_NETNS'] and before['userNamespace']!=os.environ['STICKY341_PARENT_USERNS']
    assert before['interfaces']==['lo'] and not before['loopbackUp'] and len(before['routes'].splitlines())<=1
    assert sha(own)==os.environ['STICKY341_MODULE']
    args.output.mkdir(parents=True,exist_ok=False)
    metadata_raw=read_file(args.fixtures);metadata=json.loads(metadata_raw)
    assert metadata['source']['runtimeSha256']==args.expected_runtime_sha
    source=attest_source(metadata['source'],args.fixtures.parent)
    original=next(row for row in metadata['artifacts'] if row['key']=='on-sticky-global-off')
    artifact=attest_artifact(original,args.fixtures.parent,source)
    paths=[Path(__file__).resolve(),helper/'scripts/verify-runtime341-native.py']+sorted((helper/'tests/runtime341').glob('*.py'))+[helper/'tests/runtime341/native_observer.js']
    hashes={str(path):sha(path.read_bytes()) for path in paths}
    for path in paths[1:]:
        committed=subprocess.check_output(['git','show',helper_head+':'+path.relative_to(helper).as_posix()],cwd=helper)
        assert sha(committed)==hashes[str(path)]
    for index,path in enumerate(paths):
        target=args.output/'harness-snapshot'/(str(index)+'-'+path.name);target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(path.read_bytes())
    cases=[]
    with sync_playwright() as pw:
        launch={'headless':True}
        if args.engine=='chromium':launch.update(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
        browser=getattr(pw,args.engine).launch(**launch);version=browser.version
        for program in ['ads.js','ads.min.js']:
            for name in args.case or sorted(CASES):
                scenario=StickyScenario(name);scenario.output=args.output
                row=run_artifact_case(browser,helper,artifact,program,name,args.engine,scenario=scenario);cases.append(row)
                print(json.dumps({key:row.get(key) for key in ['program','case','passed','error']}),flush=True)
                (args.output/'in-progress.json').write_text(json.dumps(cases,indent=2)+'\n')
        browser.close()
    after=driver.network();assert before==after
    assert all(sha(Path(path).read_bytes())==value for path,value in hashes.items())
    assert all(sha(read_file(Path(artifact['filesDir'])/name))==info['sha256'] for name,info in artifact['files'].items())
    result={'schemaVersion':1,'kind':'runtime341-sticky-native-observations','scope':'partial-sticky-cohort',
            'fullAcceptance':False,'runtime341Qualified':False,'source':metadata['source'],'fixturesSha256':sha(metadata_raw),
            'engine':args.engine,'browserVersion':version,'artifactKey':artifact['key'],'programHashes':artifact['programHashes'],
            'harnessSha256':hashes,'harnessSnapshotDir':'harness-snapshot',
            'networkIsolation':{'before':before,'after':after,'parent':{
                'networkNamespace':os.environ['STICKY341_PARENT_NETNS'],'userNamespace':os.environ['STICKY341_PARENT_USERNS']}},'cases':cases,
            'helperWitness':{'root':str(helper),'head':helper_head},
            'passed':sum(row['passed'] for row in cases),'total':len(cases),
            'limits':['Bounded actual original Sticky scenarios only. Independent QA validator/seal and other mandatory cohorts remain separate.',
                      'Headless real tab switching did not change native document.visibilityState; no fake hidden property is used or claimed.']}
    result.update(status='PASS' if result['passed']==result['total'] else 'FAIL',completed=True,
                  processExitCode=0 if result['passed']==result['total'] else 1)
    (args.output/'sticky-native.json').write_text(json.dumps(result,indent=2)+'\n')
    return 0 if result['passed']==result['total'] else 1


if __name__=='__main__':raise SystemExit(main())
