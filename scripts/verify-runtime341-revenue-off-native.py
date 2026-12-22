"""Bounded committed original-program native revenue observations, not release qualification."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--helpers-root',type=Path,required=True)
    parser.add_argument('--fixtures',type=Path,required=True,action='append')
    parser.add_argument('--expected-runtime-sha',required=True)
    parser.add_argument('--expected-helper-head',default='c3f6b9b2b1ea04607b9405add129e752a2370697')
    parser.add_argument('--engine',choices=['chromium','firefox','webkit'],required=True)
    parser.add_argument('--case',action='append')
    parser.add_argument('--program',choices=['ads.js','ads.min.js'],action='append')
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--inside',action='store_true',help=argparse.SUPPRESS)
    args=parser.parse_args();own=Path(__file__).resolve();repo=own.parent.parent
    module=repo/'tests/runtime341/revenue_off_scenarios.py';helper=args.helpers_root.resolve()
    sys.path.insert(0,str(helper/'tests/runtime341'))
    # Verify committed driver/helper bytes before importing executable helpers.
    git=lambda root,*parts:subprocess.check_output(['git',*parts],cwd=root)
    sha256=lambda data:hashlib.sha256(data).hexdigest()
    head=git(repo,'rev-parse','HEAD').decode().strip();helper_head=git(helper,'rev-parse','HEAD').decode().strip()
    assert helper_head==args.expected_helper_head
    paths=[own,module];hashes={str(p):sha256(p.read_bytes())for p in paths}
    for p in paths:assert sha256(git(repo,'show',head+':'+p.relative_to(repo).as_posix()))==hashes[str(p)]
    helper_paths=list((helper/'scripts').glob('verify-runtime341-*.py'))+[helper/'scripts/check-runtime341-native-qualification.py',helper/'scripts/seal-runtime341-native.py']+list((helper/'tests/runtime341').glob('*.py'))+list((helper/'tests/runtime341').glob('*.js'))+list((helper/'tests/runtime341').glob('*.mjs'))
    helper_hashes={p.relative_to(helper).as_posix():sha256(p.read_bytes())for p in sorted(helper_paths)}
    for relative,digest in helper_hashes.items():assert sha256(git(helper,'show',helper_head+':'+relative))==digest
    from native_http import network_snapshot,assert_private_network
    from artifact_attestation import attest_source,attest_artifact,read_file
    from native_qualification import harness_files,source_identity
    assert harness_files(helper)==helper_hashes
    sealed={'driver':hashes,'helper':helper_hashes,'head':head,'helperHead':helper_head}
    if not args.inside:
        args.output.mkdir(parents=True,exist_ok=False);before=network_snapshot()
        env=dict(os.environ,REVENUEOFF341_PARENT=json.dumps(before),REVENUEOFF341_SEAL=json.dumps(sealed))
        code=subprocess.call(['unshare','--user','--map-root-user','--net',sys.executable,str(own),*sys.argv[1:],'--inside'],env=env)
        receipt=args.output/'revenue-off-native.json';result=json.loads(receipt.read_text())if receipt.exists()else{'status':'FAIL','error':'Private child produced no receipt'}
        after=network_snapshot();assert before==after
        result.update(parentIsolation={'before':before,'after':after,'unchanged':True},processExitCode=code)
        receipt.write_text(json.dumps(result,indent=2)+'\n');return code
    parent=json.loads(os.environ['REVENUEOFF341_PARENT']);before=network_snapshot();assert_private_network(before,parent,loopback_up=False)
    assert sealed==json.loads(os.environ['REVENUEOFF341_SEAL'])
    spec=importlib.util.spec_from_file_location('owned_revenue_off341_scenarios',module);scenario=importlib.util.module_from_spec(spec);spec.loader.exec_module(scenario)
    cases=args.case or sorted(scenario.CASES);assert set(cases)<=set(scenario.CASES)
    required={scenario.CASES[c]for c in cases};inputs=[]
    for path in args.fixtures:
        metadata=json.loads(read_file(path));source=attest_source(metadata['source'],path.parent)
        selected=[attest_artifact(row,path.parent,source)for row in metadata['artifacts']if row['key']in required]
        inputs.append({'source':source,'artifacts':selected})
    assert all(i['source']['runtimeSha256']==args.expected_runtime_sha for i in inputs)
    artifacts={}
    for i in inputs:
        for a in i['artifacts']:
            if a['key']in artifacts:assert artifacts[a['key']]['programHashes']==a['programHashes']
            artifacts[a['key']]=a
    required={scenario.CASES[c]for c in cases};assert required<=set(artifacts)
    snapshot=args.output/'harness-snapshot';snapshot.mkdir()
    for index,p in enumerate(paths): (snapshot/(str(index)+'-'+p.name)).write_bytes(p.read_bytes())
    for index,(relative,digest)in enumerate(helper_hashes.items()):
        data=read_file(helper/relative,expected=digest);(snapshot/('helper-'+str(index)+'-'+Path(relative).name)).write_bytes(data)
    from playwright.sync_api import sync_playwright
    rows=[]
    with sync_playwright()as pw:
        launch={'headless':True}
        if args.engine=='chromium':launch.update(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
        browser=getattr(pw,args.engine).launch(**launch);version=browser.version
        for program in args.program or ['ads.js','ads.min.js']:
            for case in cases:
                row=scenario.run_revenue_off_case(browser,helper,artifacts[scenario.CASES[case]],program,case,args.engine);rows.append(row)
                print(json.dumps({key:row.get(key)for key in ['program','case','passed','error']}),flush=True)
                (args.output/'in-progress.json').write_text(json.dumps(rows,indent=2)+'\n')
        browser.close()
    assert all(sha256(p.read_bytes())==hashes[str(p)]for p in paths)and harness_files(helper)==helper_hashes
    for key in required:
        a=artifacts[key];assert all(sha256(read_file(Path(a['filesDir'])/name))==info['sha256']for name,info in a['files'].items())
    after=network_snapshot();assert_private_network(after,parent,loopback_up=False)
    result={'schemaVersion':1,'kind':'runtime341-native-revenue-off-observations','scope':'partial-native-revenue-off','runtime341Qualified':False,'fullAcceptance':False,
        'status':'PASS'if all(r['passed']for r in rows)else'FAIL','passed':sum(r['passed']for r in rows),'total':len(rows),'source':source_identity(inputs[0]),
        'fixtures':[{'path':str(p.resolve()),'sha256':sha256(read_file(p))}for p in args.fixtures],
        'engine':args.engine,'browserVersion':version,'entryWitness':{'head':head,'files':hashes},'helperWitness':{'root':str(helper),'head':helper_head,'files':helper_hashes},
        'networkIsolation':{'before':before,'after':after},'cases':rows,'limits':['Only genuine OFF advertiser/line-item/unknown-metadata observations. Whole original manifest bytes are retained; only requested OFF rows are attested/executed, never rewritten. Independent QA gate remains separate.','Native SDK/GPT methods, getters, callbacks and original package bytes stay unchanged. Local synthetic SSP/GAM transport and actual DOM geometry/clock inputs only.']}
    (args.output/'revenue-off-native.json').write_text(json.dumps(result,indent=2)+'\n')
    return 0 if result['status']=='PASS'else 1


if __name__=='__main__':raise SystemExit(main())
