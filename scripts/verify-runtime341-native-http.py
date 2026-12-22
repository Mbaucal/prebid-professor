#!/usr/bin/env python3
"""Actual HTTP CORS/SRI calibration in a private loopback-only namespace."""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
from native_assets import load_sdk
from native_http import (CASES, assert_private_network, enable_private_loopback,
                         network_snapshot, run_http_sdk_case, sha256)
from playwright.sync_api import sync_playwright

HARNESS = ('scripts/verify-runtime341-native-http.py', 'tests/runtime341/native_http.py',
           'tests/runtime341/native_assets.py')


def harness_hashes():
    return {name: sha256((ROOT / name).read_bytes()) for name in HARNESS}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', choices=('chromium', 'firefox', 'webkit'), required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--inside', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    args.output = args.output.resolve()
    if not args.inside:
        args.output.mkdir(parents=True, exist_ok=False)
        before, hashes = network_snapshot(), harness_hashes()
        env = dict(os.environ)
        env.update(QA341_HTTP_PARENT=json.dumps(before), QA341_HTTP_HARNESS=json.dumps(hashes))
        command = ['unshare', '--user', '--map-root-user', '--net', sys.executable,
                   str(Path(__file__).resolve()), '--engine', args.engine,
                   '--output', str(args.output), '--inside']
        code = subprocess.call(command, env=env)
        after = network_snapshot()
        assert before == after, 'Parent namespace, interfaces, flags or route hashes changed'
        assert harness_hashes() == hashes, 'HTTP harness changed during execution'
        receipt_path = args.output / 'http-transport.json'
        receipt = (json.loads(receipt_path.read_text()) if receipt_path.exists() else
                   {'kind': 'native-http-transport-calibration', 'runtime341Qualified': False,
                    'status': 'FAIL', 'error': 'Private HTTP child did not produce a receipt'})
        receipt['parentIsolation'] = {'before': before, 'after': after, 'unchanged': True}
        receipt['harnessSha256'] = hashes
        receipt['processExitCode'] = code
        receipt_path.write_text(json.dumps(receipt, indent=2) + '\n')
        return code
    parent = json.loads(os.environ['QA341_HTTP_PARENT'])
    hashes = json.loads(os.environ['QA341_HTTP_HARNESS'])
    assert harness_hashes() == hashes, 'HTTP harness differs from its parent capture'
    before, enabled = enable_private_loopback(parent)
    sdk = load_sdk(ROOT, 'feature1134')
    rows = []
    with sync_playwright() as playwright:
        launch = {'headless': True}
        if args.engine == 'chromium':
            launch.update(executable_path=os.environ.get('CHROMIUM_PATH', '/tmp/chromium'),
                          args=['--no-sandbox', '--disable-dev-shm-usage'])
        browser = getattr(playwright, args.engine).launch(**launch)
        version = browser.version
        for name in CASES:
            row = run_http_sdk_case(browser, sdk, name)
            row.update(engine=args.engine, browserVersion=version)
            rows.append(row)
            print(json.dumps({'engine': args.engine, 'case': name, 'passed': row['passed'],
                              'error': row.get('error')}), flush=True)
        browser.close()
    after = network_snapshot()
    assert_private_network(after, parent, loopback_up=True)
    assert before['networkNamespace'] == after['networkNamespace']
    assert before['userNamespace'] == after['userNamespace']
    assert load_sdk(ROOT, 'feature1134').data == sdk.data, 'Original SDK file changed during transport controls'
    assert harness_hashes() == hashes, 'HTTP harness changed during execution'
    passed = all(row['passed'] for row in rows) and len(rows) == len(CASES)
    receipt = {
        'schemaVersion': 1, 'kind': 'native-http-transport-calibration',
        'runtime341Qualified': False, 'status': 'PASS' if passed else 'FAIL',
        'scope': 'Browser transport only; no generated wrapper, native auction, render or release acceptance',
        'engine': args.engine, 'browserVersion': version, 'total': len(rows),
        'passed': sum(row['passed'] for row in rows), 'cases': rows,
        'networkIsolation': {'before': before, 'loopbackEnabled': enabled, 'after': after},
        'transport': 'Two literal 127.0.0.1 ports; browser route.continue_ to actual HTTP servers only',
        'allOriginalSdkBytesUnchanged': True, 'privateSdkBytesPersisted': False,
        'limits': [
            'This separate private-loopback-UP lane cannot replace the stricter loopback-DOWN route-fulfilled cohort.',
            'Only original public SDK startup and actual browser CORS/SRI policy were exercised.',
            'No demand, GPT, wrapper SDK ownership, actual ad render, publisher deployment or revenue is qualified.',
            'The SRI-negative HTTP response intentionally appends one newline; the original SDK file and descriptor are unchanged.',
        ],
    }
    (args.output / 'http-transport.json').write_text(json.dumps(receipt, indent=2) + '\n')
    return 0 if passed else 1


if __name__ == '__main__':
    raise SystemExit(main())
