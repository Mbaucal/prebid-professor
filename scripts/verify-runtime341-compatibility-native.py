#!/usr/bin/env python3
"""Committed bounded publisher compatibility observations; no release acceptance."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--helpers-root',type=Path,required=True)
    p.add_argument('--expected-helper-head',required=True)
    p.add_argument('--fixtures',type=Path,required=True)
    p.add_argument('--expected-runtime-sha256',required=True)
    p.add_argument('--expected-source-head',required=True)
    p.add_argument('--engine',choices=('chromium','firefox','webkit'),required=True)
    p.add_argument('--artifact',action='append')
    p.add_argument('--case',action='append')
    p.add_argument('--program',choices=('ads.js','ads.min.js'),action='append')
    p.add_argument('--output',type=Path,required=True)
    p.add_argument('--inside',action='store_true',help=argparse.SUPPRESS)
    a = p.parse_args();own = Path(__file__).resolve();root = own.parent.parent;helper = a.helpers_root.resolve()
    a.output = a.output.resolve();a.fixtures = a.fixtures.resolve();module = root/'tests/runtime341/compatibility_scenarios.py'
    sha = lambda raw:hashlib.sha256(raw).hexdigest()
    git = lambda r,*parts:subprocess.check_output(['git',*parts],cwd=r)
    head = git(root,'rev-parse','HEAD').decode().strip();hh = git(helper,'rev-parse','HEAD').decode().strip();assert hh == a.expected_helper_head
    paths = [own,module];hashes = {str(path):sha(path.read_bytes()) for path in paths}
    for path in paths:assert sha(git(root,'show',head+':'+path.relative_to(root).as_posix())) == hashes[str(path)]
    hp = list((helper/'scripts').glob('verify-runtime341-*.py'))+[helper/'scripts/check-runtime341-native-qualification.py',helper/'scripts/seal-runtime341-native.py']
    hp += list((helper/'tests/runtime341').glob('*.py'))+list((helper/'tests/runtime341').glob('*.js'))+list((helper/'tests/runtime341').glob('*.mjs'))
    helpers = {path.relative_to(helper).as_posix():sha(path.read_bytes()) for path in sorted(hp)}
    for path,digest in helpers.items():assert sha(git(helper,'show',hh+':'+path)) == digest
    sys.path.insert(0,str(helper/'tests/runtime341'))
    from artifact_attestation import attest_fixtures, read_file, public_artifact
    from native_http import network_snapshot, assert_private_network
    from native_qualification import harness_files, source_identity
    assert helpers == harness_files(helper)
    seal = {'head':head,'driver':hashes,'helper':{'root':str(helper),'head':hh,'files':helpers}}
    if not a.inside:
        a.output.mkdir(parents=True,exist_ok=False);before = network_snapshot()
        env = dict(os.environ,QA341_COMPAT_PARENT=json.dumps(before),QA341_COMPAT_SEAL=json.dumps(seal),PYTHONDONTWRITEBYTECODE='1')
        code = subprocess.call(['unshare','--user','--map-root-user','--net',sys.executable,str(own),*sys.argv[1:],'--inside'],env=env)
        path = a.output/'compatibility-native.json';result = json.loads(path.read_text()) if path.exists() else {'status':'FAIL','completed':False,'error':'Private child produced no receipt'}
        after = network_snapshot();assert before == after
        result.update(parentIsolation={'before':before,'after':after,'unchanged':True},processExitCode=code)
        path.write_text(json.dumps(result,indent=2)+'\n');return code
    parent = json.loads(os.environ['QA341_COMPAT_PARENT']);before = network_snapshot();assert_private_network(before,parent,loopback_up=False)
    assert seal == json.loads(os.environ['QA341_COMPAT_SEAL'])
    attested = attest_fixtures(a.fixtures);source = source_identity(attested)
    assert source['runtimeSha256'] == a.expected_runtime_sha256 and source['sourceHead'] == a.expected_source_head
    spec = importlib.util.spec_from_file_location('owned_compatibility341',module);scenario = importlib.util.module_from_spec(spec);spec.loader.exec_module(scenario)
    keys = a.artifact or list(scenario.ARTIFACTS);cases = a.case or list(scenario.CASES);programs = a.program or ['ads.js','ads.min.js']
    assert keys and len(keys) == len(set(keys)) and set(keys) <= set(scenario.ARTIFACTS)
    assert cases and len(cases) == len(set(cases)) and set(cases) <= set(scenario.CASES) and len(programs) == len(set(programs))
    artifacts = {r['key']:r for r in attested['artifacts'] if r['key'] in keys};assert set(artifacts) == set(keys)
    for artifact in artifacts.values():scenario.admit(artifact)
    snapshot = a.output/'harness-snapshot';snapshot.mkdir()
    for i,path in enumerate(paths):(snapshot/(str(i)+'-'+path.name)).write_bytes(path.read_bytes())
    for rel,digest in helpers.items():
        dest = snapshot/'helpers'/rel;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(read_file(helper/rel,expected=digest))
    from playwright.sync_api import sync_playwright
    rows = []
    with sync_playwright() as pw:
        launch = {'headless':True}
        if a.engine == 'chromium':launch.update(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
        browser = getattr(pw,a.engine).launch(**launch);version = browser.version
        for key in keys:
            for program in programs:
                for case in cases:
                    row = scenario.run_compatibility_case(browser,helper,artifacts[key],program,case,a.engine);rows.append(row)
                    print(json.dumps({key:row.get(key) for key in ['program','case','passed','error']}),flush=True)
                    (a.output/'in-progress.json').write_text(json.dumps(rows,indent=2)+'\n')
        browser.close()
    after = network_snapshot();assert before == after;assert_private_network(after,parent,loopback_up=False)
    assert all(sha(path.read_bytes()) == hashes[str(path)] for path in paths) and helpers == harness_files(helper)
    final = attest_fixtures(a.fixtures);assert source_identity(final) == source and final['fixturesSha256'] == attested['fixturesSha256']
    result = {'schemaVersion':1,'kind':'runtime341-publisher-compatibility-observations','scope':'partial-publisher-compatibility',
              'completed':True,'status':'PASS' if all(r['passed'] for r in rows) else 'FAIL','runtime341Qualified':False,'fullAcceptance':False,
              'source':source,'fixturesSha256':attested['fixturesSha256'],'artifacts':[public_artifact(artifacts[k]) for k in keys],
              'engine':a.engine,'browserVersion':version,'harness':seal,'networkIsolation':{'before':before,'after':after},
              'total':len(rows),'passed':sum(r['passed'] for r in rows),'cases':rows,
              'limits':['Original programs/native libraries unchanged; surrounding synthetic publisher globals/DOM/CSS and local SSP/GAM responses only.',
                        'Publisher compatibility observations only; no hosted TEST, publisher traffic, UI, revenue uplift or whole-version acceptance.']}
    (a.output/'compatibility-native.json').write_text(json.dumps(result,indent=2)+'\n')
    return 0 if result['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
