#!/usr/bin/env python3
"""Isolated native341 QA entry. Calibration is explicitly not runtime acceptance."""
import argparse
import fcntl
import hashlib
import json
import os
import socket
import struct
import sys
from contextlib import nullcontext
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
from native_browser import calibrate
from artifact_attestation import attest_fixtures, read_file, sha256, parsed, check
from artifact_browser import run_artifact_case
from native_qualification import _seal, harness_files, source_identity
from refresh_scenarios import CASES as REFRESH_CASES, RefreshGeometryScenario
from playwright.sync_api import sync_playwright


def network():
    devices = Path('/proc/net/dev').read_text()
    routes = Path('/proc/net/route').read_text()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        flags = struct.unpack('16sH14s', fcntl.ioctl(probe.fileno(), 0x8913,
                              struct.pack('16sH14s', b'lo', 0, b'')))[1]
    return {'networkNamespace':os.readlink('/proc/self/ns/net'),
            'userNamespace':os.readlink('/proc/self/ns/user'),
            'interfaces':[line.split(':',1)[0].strip() for line in devices.splitlines()[2:]],
            'devices':devices,'routes':routes,'loopbackFlags':flags,'loopbackUp':bool(flags & 1)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--calibrate-sdk',action='store_true')
    mode.add_argument('--fixtures',type=Path,help='Exact original registered341 fixture metadata')
    parser.add_argument('--sdk-profile',choices=['reference1111','feature1134','managed1134'])
    parser.add_argument('--harness-seal',type=Path,help='Committed pre-execution harness seal (required for fixtures)')
    parser.add_argument('--cohort',choices=['refresh-core'],help='Bounded advanced native cohort; never full qualification')
    parser.add_argument('--private-reference-zip',type=Path)
    parser.add_argument('--engine',choices=['chromium','firefox','webkit'],required=True)
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--headful',action='store_true',help='Start a private UNIX-only Xvfb inside the admitted offline namespace')
    parser.add_argument('--inside',action='store_true',help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.calibrate_sdk and not args.sdk_profile:
        parser.error('--calibrate-sdk requires --sdk-profile')
    if args.fixtures and not args.harness_seal:
        parser.error('--fixtures requires --harness-seal')
    if args.cohort and not args.fixtures:
        parser.error('--cohort requires original registered --fixtures')
    own = Path(__file__).read_bytes()
    if not args.inside:
        env = dict(os.environ)
        env['QA341_PARENT_NETNS'] = os.readlink('/proc/self/ns/net')
        env['QA341_PARENT_USERNS'] = os.readlink('/proc/self/ns/user')
        env['QA341_ENTRY_SHA256'] = hashlib.sha256(own).hexdigest()
        os.execvpe('unshare',['unshare','--user','--map-root-user','--net',sys.executable,
                            str(Path(__file__).resolve()),*sys.argv[1:],'--inside'],env)
    before = network()
    assert before['networkNamespace'] != os.environ['QA341_PARENT_NETNS']
    assert before['userNamespace'] != os.environ['QA341_PARENT_USERNS']
    assert before['interfaces'] == ['lo'] and len(before['routes'].splitlines()) <= 1
    assert before['loopbackUp'] is False
    assert hashlib.sha256(own).hexdigest() == os.environ['QA341_ENTRY_SHA256']
    args.output.mkdir(parents=True,exist_ok=False)
    hashes = harness_files(ROOT)
    for relative,digest in hashes.items():
        source=ROOT/relative;raw=read_file(source,expected=digest)
        target=args.output/'harness-snapshot'/relative;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(raw)
    attestation=seal=seal_ref=None
    if args.fixtures:
        attestation=attest_fixtures(args.fixtures,private_reference_zip=args.private_reference_zip)
        seal,seal_ref=_seal({'path':str(args.harness_seal.resolve()),'sha256':sha256(read_file(args.harness_seal))},ROOT)
        assert seal['files']==hashes
    selected=attestation['artifacts'] if attestation else []
    if args.cohort:
        metadata=parsed(read_file(args.fixtures),'Native cohort fixtures')
        keys=metadata.get('cohorts',{}).get('refresh',{}).get('artifactKeys')
        check(isinstance(keys,list) and keys and len(set(keys))==len(keys),'Refresh cohort requires explicit unique artifact keys')
        by_key={artifact['key']:artifact for artifact in selected}
        check(all(key in by_key for key in keys),'Refresh cohort refers to unknown original artifacts')
        selected=[by_key[key]for key in keys]
    rows=[]
    display_context=nullcontext(None)
    if args.headful:
        from early_tab_native import PrivateXvfb
        display_context=PrivateXvfb(args.output)
    with display_context as display,sync_playwright() as pw:
        launch = {'headless':not args.headful}
        if args.engine == 'chromium':
            configured=os.environ.get('CHROMIUM_PATH')
            if configured:
                assert Path(configured).is_file(), 'Configured Chromium executable is missing'
                launch['executable_path']=configured
            elif Path('/tmp/chromium').is_file():launch['executable_path']='/tmp/chromium'
            # CI otherwise uses its installed, pinned Playwright browser.
            launch['args']=['--no-sandbox','--disable-dev-shm-usage']
        browser=getattr(pw,args.engine).launch(**launch);version=browser.version
        cases=([(None,None,response)for response in ['filled','empty']] if args.calibrate_sdk else
               [(artifact,program,name)for artifact in selected for program in ['ads.js','ads.min.js']
                for name in (sorted(REFRESH_CASES if artifact['mode']['effectivePrebid'] else
                    {'refresh-before-auction-hidden'})if args.cohort else artifact['requiredCases'])])
        for artifact,program,name in cases:
            row=(calibrate(browser,ROOT,args.sdk_profile,args.private_reference_zip,name) if args.calibrate_sdk else
                 run_artifact_case(browser,ROOT,artifact,program,name,args.engine,
                     scenario=RefreshGeometryScenario(name)if args.cohort else None))
            row.update(engine=args.engine,browserVersion=version);rows.append(row)
            print(json.dumps({k:row.get(k)for k in ['kind','engine','program','case','sdkProfile','response','passed','error']}),flush=True)
            (args.output/'in-progress.json').write_text(json.dumps(rows,indent=2)+'\n')
        browser.close()
    after=network()
    assert before['networkNamespace']==after['networkNamespace']and before['userNamespace']==after['userNamespace']
    assert after['interfaces']==['lo']and len(after['routes'].splitlines())<=1
    assert after['loopbackUp'] is False
    assert harness_files(ROOT)==hashes
    result={'kind':'native-environment-calibration','runtime341Qualified':False,'engine':args.engine,
            'headful':args.headful,'display':display.proof if display else None,
            'browserVersion':version,'total':len(rows),'passed':sum(row['passed']for row in rows),
            'networkIsolation':{'before':before,'after':after},'harnessSha256':hashes,'cases':rows,
            'transport':'Playwright route.fulfill/abort in a fresh user+net namespace with loopback DOWN; no TCP server',
            'limits':['Only native environment calibration. No generated341 program, opaque SDK proof, application readiness or publisher deployment is qualified.',
                      'Exact native SDK/GPT bytes execute with synthetic local demand/creative transport in a fresh physically offline user/network namespace.']}
    filename='calibration.json'
    if attestation:
        # Re-attest every source/input byte after the final browser has closed.
        final=attest_fixtures(args.fixtures,private_reference_zip=args.private_reference_zip)
        assert source_identity(final)==source_identity(attestation) and final['fixturesSha256']==attestation['fixturesSha256']
        passed=result['passed']==result['total']
        result.update(schemaVersion=1,kind='runtime341-native-engine-acceptance',
                      runtime341Qualified=passed,scope='parity-minimum',status='PASS'if passed else'FAIL',
                      source=source_identity(attestation),fixturesSha256=attestation['fixturesSha256'],
                      harnessSealSha256=seal_ref['sha256'],harnessSnapshotDir='harness-snapshot',
                      completed=True,processExitCode=0 if passed else 1)
        result['networkIsolation']['parent']={'networkNamespace':os.environ['QA341_PARENT_NETNS'],
                                              'userNamespace':os.environ['QA341_PARENT_USERNS']}
        result['limits']=['Original registered artifacts executed the parity minimum only. This receipt cannot qualify the whole version.']
        filename='native-engine.json'
        if args.cohort:
            result.update(kind='runtime341-native-cohort-engine',runtime341Qualified=False,
                          cohort=args.cohort,scope='partial-release-cohort',fullAcceptance=False)
            result['limits']=['Bounded native refresh-core scenarios only. Whole-version qualification requires all mandatory cohorts and final source.']
            filename='native-cohort-engine.json'
    (args.output/filename).write_text(json.dumps(result,indent=2)+'\n')
    return 0 if result['passed']==result['total'] else 1


if __name__=='__main__':raise SystemExit(main())
