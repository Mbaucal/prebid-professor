"""Bounded exact-program current/paused clock diagnostic; never native SDK qualification."""
import argparse
import hashlib
import importlib.util
import importlib.metadata
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('refresh340_clock_source', ROOT/'scripts/refresh-340.py')
suite = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(suite)
sha = lambda raw: hashlib.sha256(raw).hexdigest()
sys.path.insert(0,str(ROOT/'tests/runtime341'))
from native_http import network_snapshot,assert_private_network


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--fixtures', type=Path, required=True)
    p.add_argument('--official-manifest', type=Path, required=True)
    p.add_argument('--output', type=Path, required=True)
    p.add_argument('--inside', action='store_true')
    a = p.parse_args()
    if not a.inside:
        a.output.mkdir(parents=True, exist_ok=False)
        parent = network_snapshot()
        code = subprocess.call(['unshare','--user','--map-root-user','--net',sys.executable,
                                str(Path(__file__).resolve()),*sys.argv[1:],'--inside'],
                               env=dict(os.environ,BILLBOARD340_PARENT=json.dumps(parent)))
        assert network_snapshot()==parent
        return code
    # Reuse the existing kernel proc/ioctl guard: this executor has no sysfs
    # network mount and disallows the optional netlink interface query.
    parent = json.loads(os.environ['BILLBOARD340_PARENT'])
    before = network_snapshot()
    assert_private_network(before,parent,loopback_up=False)
    official = json.loads(a.official_manifest.read_text())
    profile = next(row for row in official['profiles'] if row['name']=='biz')
    files = {}
    for name, meta in profile['files'].items():
        raw = (a.fixtures/name).read_bytes()
        assert sha(raw)==meta['sha256'] and len(raw)==meta['byteSize'], name
        files[name] = sha(raw)
    assert files['ads.min.js']=='706b90c164304e5413ce4d2dabdeaff5f3e57bf9eeef9ac1e6ef9f48a963d916'
    from playwright.sync_api import sync_playwright
    rows = []
    with sync_playwright() as pw:
        browser = pw.firefox.launch(headless=True)
        version = browser.version
        assert version == '141.0', 'Use the exact CI Firefox baseline, not a version substitute'
        for mode in ['current','controlled']:
            for width in [390,1366]:
                qa = suite.reference('biz')
                qa.LAYOUT = 'billboard'
                ctx = browser.new_context(service_workers='block',viewport={'width':width,'height':1200})
                row = {'clock':mode,'width':width,'file':'ads.min.js','sha256':files['ads.min.js'],
                       'case':'billboard','scenario':'billboard','errors':[],'networkAttempts':0,'passed':False}
                page = None
                initialize = qa.initial
                def capture(*args):
                    nonlocal page
                    page = initialize(*args)
                    return page
                qa.initial = capture
                timer_type = type(ctx.clock)
                run_for = timer_type.run_for
                commands = []
                def measure(timer, milliseconds):
                    started = time.monotonic()
                    try:
                        return run_for(timer, milliseconds)
                    finally:
                        commands.append({'milliseconds':milliseconds,'wallSeconds':time.monotonic()-started})
                started = time.monotonic()
                try:
                    with patch.object(timer_type,'run_for',measure):
                        action = qa.billboard if mode=='current' else lambda c,s,r:suite.controlled_billboard(qa,c,s,r)
                        action(ctx,(a.fixtures/'ads.min.js').read_text(),row)
                    row['passed'] = True
                except Exception as error:
                    row['errors'].append(repr(error))
                finally:
                    row['wallSeconds'] = time.monotonic()-started
                    row['clockCommands'] = commands
                    row['requestedClockMs'] = sum(x['milliseconds'] for x in commands)
                    if page:
                        row['postAssertion'] = page.evaluate('''() => ({at:Date.now(),wire:__fixture.wire.map(({slot,...r})=>r)})''')
                        try:
                            qa.clean(page,row)
                            row['unchangedEnvironmentGuardsPassed'] = True
                        except Exception as error:
                            row['unchangedEnvironmentGuardsPassed'] = False
                            row['passed'] = False
                            row['errors'].append(repr(error))
                    ctx.close()
                assert row['requestedClockMs']==195550, 'The diagnostic changed the original clock command budget'
                rows.append(row)
                print(json.dumps({k:row[k] for k in ['clock','width','passed','errors','requestedClockMs']}),flush=True)
                (a.output/'in-progress.json').write_text(json.dumps(rows,indent=2)+'\n')
        browser.close()
    after = network_snapshot()
    assert_private_network(after,parent,loopback_up=False)
    assert after==before
    for name, digest in files.items():
        assert sha((a.fixtures/name).read_bytes())==digest
    report = {'kind':'exact-340-CI-billboard-clock-diagnostic','browser':'firefox','version':version,
              'playwrightVersion':importlib.metadata.version('playwright'),
              'sourceHead':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
              'sourceFiles':{str(path.relative_to(ROOT)):sha(path.read_bytes()) for path in [
                  Path(__file__).resolve(), ROOT/'scripts/refresh-340.py',
                  ROOT/'tests/support/runtime339-reference/biz/biz_qa/verify_biz.py']},
              'officialManifestSha256':sha(a.official_manifest.read_bytes()),'originalFiles':files,'cases':rows,
              'networkIsolation':{'before':before,'after':after},'parentBefore':parent,
              'runtime341Qualified':False,'fullAcceptance':False,'originalProgramBytesUnchanged':True,
              'limits':['Original synthetic GPT/CMP fixture only; no native SDK/GPT or live traffic acceptance.',
                        'Each comparison sends identical195550ms total clock commands (192800ms visible exposure).',
                        'No deadline/count/bucket/interval/network/visibility assertion was relaxed.',
                        'The current-clock failure is retained if observed; current-clock passes do not erase the CI failure.']}
    (a.output/'clock-diagnostic.json').write_text(json.dumps(report,indent=2)+'\n')
    return 0


if __name__=='__main__':
    raise SystemExit(main())
