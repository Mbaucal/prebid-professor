#!/usr/bin/env python3
"""Execute independently admitted original TEST downloads; no network acquisition.

The operator supplies real authenticated-UI acquisition evidence. No browser runs
until that evidence, deployment, original ZIP and source455 inputs all validate.
External SSP/GAM transport is synthetic inside a fresh offline user/net namespace.
"""
import argparse
import copy
import importlib.metadata
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tests/runtime341'))
from hosted_qualification import (ENTRY,MODULE,MINIMUM,need,sha,raw_file,git,read_hosted_inputs,read_hosted_off_inputs,
    public_artifact,required_cases,refresh_policies,parent_proof,source_identity,visible_percent,qualify_runtime341_hosted)


GEOMETRY = r"""() => {
  function rect(el) { const r=el.getBoundingClientRect(); return Object.fromEntries(['left','right','top','bottom','width','height'].map(k=>[k,r[k]])); }
  function geometry(host) {
    const frame=host.querySelector('iframe[id^="google_ads_iframe_"]') || host.querySelector('[id^="google_ads_"] iframe') || host.querySelector('iframe');
    const target=frame||host,ancestors=[];
    for(let el=target;el;el=el.parentElement){const css=getComputedStyle(el);ancestors.push({tagName:el.tagName,hidden:el.hidden,
      rect:rect(el),style:Object.fromEntries(['display','visibility','contentVisibility','opacity','overflowX','overflowY'].map(k=>[k,css[k]]))});}
    return {hidden:document.hidden,viewport:{width:innerWidth,height:innerHeight},rect:rect(target),ancestors};
  }
  function slot(s){const nativeId=s.getSlotElementId(),host=document.getElementById(nativeId),ancestorIds=[];
    for(let el=host;el;el=el.parentElement)if(el.id)ancestorIds.push(el.id);
    return {nativeId,path:s.getAdUnitPath(),ancestorIds,geometry:host?geometry(host):null};}
  window.__hosted341Geometry = () => googletag.pubads().getSlots().map(slot);
  window.__hosted341RefreshRequests=[];
  googletag.pubads().addEventListener('slotRequested',event=>window.__hosted341RefreshRequests.push({...slot(event.slot),at:Date.now()}));
}"""

class NaturalRefresh:
    def run(self,page,row,artifact,check):
        from native_browser import advance,until
        from native_qualification import _logical_slot
        from collections import Counter
        policies=refresh_policies(artifact)
        primary=artifact['roles']['primaryLogicalId']
        # Ordinary scrolling controls exposure; generated wrapper/SDK methods and
        # saved policies, divs, sizes and refresh counters stay unchanged.
        page.evaluate('id=>document.getElementById(id).scrollIntoView({block:"center"})',artifact['logicalBindings'][primary]['domId'])
        advance(page,500);page.evaluate(GEOMETRY)
        state=page.evaluate('__qa341.read()')
        row['hostedRefreshInitial']={'state':state,'wire':copy.deepcopy(row['wire'])}
        facts={_logical_slot(slot,artifact,state['runtime']):slot['geometry'] for slot in page.evaluate('__hosted341Geometry()')}
        initial=Counter(_logical_slot(slot,artifact,call.get('context',{})) for call in state['gamCalls'] for slot in call['slots'])
        eligible=sorted(code for code in initial if policies[code]['enabled'] and visible_percent(facts[code])>=policies[code]['minViewPct'])
        row['hostedRefreshStartGeometry']=facts;row['hostedRefreshEligible']=eligible
        check(primary in eligible and artifact['roles']['stickyLogicalId'] in eligible,'Actual visible primary and Sticky satisfy their saved refresh policies')
        native_ids={slot['nativeId']:_logical_slot(slot,artifact,state['runtime']) for slot in state['nativeSlots']}
        def refreshed():
            # Read the same passive handoff ledger, once per clock sample. Do
            # not serialize all auction/ownership histories for every position.
            native_counts=page.evaluate('''() => {const counts=Object.create(null);
              for(const call of __qa341.gamCalls)for(const slot of call.slots)
                counts[slot.nativeId]=(counts[slot.nativeId]||0)+1;return counts;}''')
            need(set(native_counts)<=set(native_ids),'Natural refresh encountered an unobserved native slot identity')
            value=Counter()
            for native_id,count in native_counts.items():value[native_ids[native_id]]+=count
            return all(value[code]>=initial[code]+1 for code in eligible)
        page.evaluate('__qa341.phase="hosted-natural-refresh"')
        limit=int(max(max(30,policies[c]['minSeconds'],policies[c].get('minGapSeconds',0)) for c in eligible)*1000)+20000
        until(page,refreshed,'Saved natural refresh did not complete for actual visible eligible positions',limit=limit)
        advance(page,500)
        row['hostedRefreshRequests']=page.evaluate('__hosted341RefreshRequests')

    def validate(self,row,artifact,engine):
        return {'scope':'native-observations-only','independentHostedQualificationRequired':True}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--acquisition-index',type=Path,required=True)
    parser.add_argument('--expected-runtime-sha256',required=True)
    parser.add_argument('--expected-test-origin',required=True)
    parser.add_argument('--expected-test-deployment-commit',required=True)
    parser.add_argument('--helper-root',type=Path,required=True);parser.add_argument('--helper-head',required=True)
    parser.add_argument('--engine',choices=('chromium','firefox','webkit'))
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--validate-inputs-only',action='store_true')
    parser.add_argument('--partial-off',action='store_true',help='Explicitly bounded OFF minimum only; never full release qualification')
    parser.add_argument('--artifact',help='Bounded diagnostic subset; never full qualification')
    parser.add_argument('--case',choices=sorted(MINIMUM|{'hosted-natural-refresh'}),help='Bounded diagnostic subset; never full qualification')
    parser.add_argument('--program',choices=('ads.js','ads.min.js'),help='Bounded diagnostic subset; never full qualification')
    parser.add_argument('--inside',action='store_true',help=argparse.SUPPRESS)
    args=parser.parse_args();args.output=args.output.resolve()
    need(args.engine or args.validate_inputs_only,'Select one real native engine or input-only validation')
    reader=read_hosted_off_inputs if args.partial_off else read_hosted_inputs
    need(not args.partial_off or args.case!='hosted-natural-refresh','Partial OFF lane covers only the three minimum cases')
    report_kind='runtime341-hosted-off-partial-native-observations' if args.partial_off else 'runtime341-hosted-native-observations'
    inputs=reader(args.acquisition_index,args.expected_runtime_sha256,
        expected_test_origin=args.expected_test_origin,expected_test_deployment_commit=args.expected_test_deployment_commit,
        helper_root=args.helper_root,helper_head=args.helper_head)
    if args.validate_inputs_only:
        need(not args.output.exists(),'Use fresh immutable input-admission output')
        args.output.parent.mkdir(parents=True,exist_ok=True)
        args.output.write_text(json.dumps({'kind':'runtime341-hosted-off-partial-input-admission' if args.partial_off else 'runtime341-hosted-input-admission','inputStatus':'VALIDATED','partialOffOnly':args.partial_off,
            'runtime341Qualified':False,'fullAcceptance':False,'nativeExecuted':False,'originalSnapshotAvailable':False,
            'acquisitionIndexSha256':inputs['acquisitionIndexSha256'],'deployment':inputs['deployment'],
            'artifacts':[public_artifact(a) for a in inputs['artifacts']]},indent=2)+'\n')
        return 0
    need(importlib.metadata.version('playwright')=='1.62.0','Use the pinned native Playwright1.62.0')
    own={name:sha(raw_file(ROOT/name)) for name in (ENTRY,MODULE)}
    commit=git(ROOT,'rev-parse','HEAD').decode().strip()
    for name,digest in own.items():need(sha(git(ROOT,'show',commit+':'+name))==digest,'Commit exact hosted runner/checker before execution')
    witness={'root':str(ROOT),'commit':commit,'files':own}
    from native_http import network_snapshot,assert_private_network
    if not args.inside:
        args.output.mkdir(parents=True,exist_ok=False);before=network_snapshot()
        env=dict(os.environ,QA341_HOSTED_PARENT=json.dumps(before),QA341_HOSTED_RUNNER=json.dumps(witness),
                 QA341_HOSTED_HELPERS=json.dumps(inputs['helperWitness']),PYTHONDONTWRITEBYTECODE='1')
        code=subprocess.call(['unshare','--user','--map-root-user','--net',sys.executable,str(Path(__file__).resolve()),*sys.argv[1:],'--inside'],env=env)
        after=network_snapshot();path=args.output/'hosted-native.json'
        result=json.loads(path.read_text()) if path.exists() else {'kind':report_kind,'partialOffOnly':args.partial_off,'status':'FAIL',
            'runtime341Qualified':False,'fullAcceptance':False,'error':'Native child produced no completed evidence'}
        proof=parent_proof(before,after);result.update(parentIsolation=proof,processExitCode=code)
        need(own=={name:sha(raw_file(ROOT/name)) for name in own},'Exact hosted runner source changed')
        if not proof['topologyUnchanged']:result.update(status='FAIL',error='Parent network topology changed');code=code or 1
        path.write_text(json.dumps(result,indent=2)+'\n');return code
    parent=json.loads(os.environ['QA341_HOSTED_PARENT']);before=network_snapshot();assert_private_network(before,parent,loopback_up=False)
    need(witness==json.loads(os.environ['QA341_HOSTED_RUNNER']) and inputs['helperWitness']==json.loads(os.environ['QA341_HOSTED_HELPERS']),'Native child execution closure differs')
    for name,digest in own.items():
        target=args.output/'harness-snapshot/runner'/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(raw_file(ROOT/name,digest))
    for name,digest in inputs['helperWitness']['files'].items():
        target=args.output/'harness-snapshot/helpers'/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(raw_file(Path(args.helper_root)/name,digest))
    for artifact in inputs['artifacts']:
        directory=args.output/'original-members'/artifact['key'];directory.mkdir(parents=True,exist_ok=False)
        for name,data in artifact['_rawFiles'].items():(directory/name).write_bytes(data)
        artifact['filesDir']=str(directory)
    from artifact_browser import run_artifact_case
    from playwright.sync_api import sync_playwright
    rows=[]
    with sync_playwright() as playwright:
        launch={'headless':True}
        if args.engine=='chromium':
            launch.update(args=['--no-sandbox','--disable-dev-shm-usage'])
            if os.environ.get('CHROMIUM_PATH'):launch['executable_path']=os.environ['CHROMIUM_PATH']
            elif Path('/tmp/chromium').is_file():launch['executable_path']='/tmp/chromium'
        browser=getattr(playwright,args.engine).launch(**launch);version=browser.version
        for artifact in inputs['artifacts']:
            if args.artifact and artifact['key']!=args.artifact:continue
            for program in ('ads.js','ads.min.js'):
                if args.program and program!=args.program:continue
                for name in sorted(MINIMUM if args.partial_off else required_cases(artifact)):
                    if args.case and name!=args.case:continue
                    row=run_artifact_case(browser,args.helper_root,artifact,program,name,args.engine,
                        scenario=NaturalRefresh() if name=='hosted-natural-refresh' else None)
                    row.update(browserVersion=version,runtime341Qualified=False,fullAcceptance=False,hostedBinding={'acquisitionIndexSha256':inputs['acquisitionIndexSha256'],
                        'zipSha256':artifact['zipSha256'],'originalSnapshotAvailable':False})
                    rows.append(row);(args.output/'in-progress.json').write_text(json.dumps(rows,indent=2)+'\n')
                    print(json.dumps({'artifact':artifact['key'],'program':program,'case':name,'passed':row['passed'],'error':row.get('error')}),flush=True)
        browser.close()
    after=network_snapshot();assert_private_network(after,parent,loopback_up=False);need(before==after,'Private physical namespace changed')
    final=reader(args.acquisition_index,args.expected_runtime_sha256,expected_test_origin=args.expected_test_origin,
        expected_test_deployment_commit=args.expected_test_deployment_commit,helper_root=args.helper_root,helper_head=args.helper_head)
    need(final['acquisitionIndexSha256']==inputs['acquisitionIndexSha256'],'Actual hosted input changed during native execution')
    passed=bool(rows) and all(row.get('passed') is True for row in rows)
    result={'schemaVersion':1,'kind':report_kind,'partialOffOnly':args.partial_off,'status':'PASS' if passed else 'FAIL',
        'runtime341Qualified':False,'fullAcceptance':False,'scope':'hosted-TEST-original-OFF-only-native-partial' if args.partial_off else 'hosted-TEST-original-ZIP-native-no-requested-snapshot',
        'timingModel':{'kind':'controlled-browser-clock','wallTimeIntervalClaimed':False,'savedPoliciesModified':False},
        'engine':args.engine,'browserVersion':version,'source':source_identity(inputs),
        'acquisitionIndexSha256':inputs['acquisitionIndexSha256'],'artifacts':[public_artifact(a) for a in inputs['artifacts']],
        'runnerWitness':witness,'helperWitness':inputs['helperWitness'],'networkIsolation':{'before':before,'after':after},
        'cases':rows,'total':len(rows),'passed':sum(row.get('passed') is True for row in rows),'originalSnapshotAvailable':False}
    (args.output/'hosted-native.json').write_text(json.dumps(result,indent=2)+'\n');return 0 if passed else 1


if __name__=='__main__':raise SystemExit(main())
