#!/usr/bin/env python3
"""Bound original registered wrapper/SDK HTTP startup evidence, not full acceptance."""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
from artifact_attestation import attest_fixtures, read_file, sha256
from artifact_http import run_artifact_http_case
from native_http import CASES, assert_private_network, enable_private_loopback, network_snapshot
from native_qualification import harness_files, source_identity
from playwright.sync_api import sync_playwright


def execution_hashes():
    files = harness_files(ROOT)
    for name in ('scripts/verify-runtime341-artifact-http.py', 'scripts/verify-runtime341-native-http.py'):
        files[name] = sha256(read_file(ROOT / name))
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixtures', type=Path, required=True)
    parser.add_argument('--expected-runtime-sha256', required=True)
    parser.add_argument('--expected-source-head')
    parser.add_argument('--artifact-key', default='on-refresh')
    parser.add_argument('--private-reference-zip', type=Path)
    parser.add_argument('--engine', choices=('chromium', 'firefox', 'webkit'), required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--inside', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    args.output, args.fixtures = args.output.resolve(), args.fixtures.resolve()
    if not args.inside:
        args.output.mkdir(parents=True, exist_ok=False)
        before, hashes = network_snapshot(), execution_hashes()
        env = dict(os.environ)
        env.update(QA341_HTTP_PARENT=json.dumps(before), QA341_HTTP_HARNESS=json.dumps(hashes))
        command = ['unshare', '--user', '--map-root-user', '--net', sys.executable,
                   str(Path(__file__).resolve()), *sys.argv[1:], '--inside']
        code = subprocess.call(command, env=env)
        after = network_snapshot()
        after_hashes = execution_hashes()
        network_unchanged, harness_unchanged = before == after, after_hashes == hashes
        path = args.output / 'artifact-http.json'
        result = (json.loads(path.read_text()) if path.exists() else {
            'kind': 'runtime341-original-http-startup-evidence', 'runtime341Qualified': False,
            'fullAcceptance': False, 'status': 'FAIL', 'error': 'Child did not produce original HTTP evidence'})
        result['parentIsolation'] = {'before': before, 'after': after, 'unchanged': network_unchanged}
        result['harnessSha256'] = hashes
        result['harnessAfterSha256'] = after_hashes
        result['harnessUnchanged'] = harness_unchanged
        if not network_unchanged or not harness_unchanged:
            result['status'] = 'FAIL'
            result['error'] = ('Parent namespace, interfaces, flags or routes changed' if not network_unchanged
                               else 'HTTP/native observer harness changed during execution')
            code = code or 1
        result['processExitCode'] = code
        path.write_text(json.dumps(result, indent=2) + '\n')
        return code
    parent, hashes = json.loads(os.environ['QA341_HTTP_PARENT']), json.loads(os.environ['QA341_HTTP_HARNESS'])
    assert execution_hashes() == hashes, 'HTTP startup harness differs from parent capture'
    attested = attest_fixtures(args.fixtures, private_reference_zip=args.private_reference_zip)
    source = source_identity(attested)
    assert source['runtimeSha256'] == args.expected_runtime_sha256, 'Fixture source differs from caller-selected source'
    assert args.expected_source_head is None or source['sourceHead'] == args.expected_source_head, 'Fixture source HEAD differs from caller'
    artifacts = [value for value in attested['artifacts'] if value['key'] == args.artifact_key]
    assert len(artifacts) == 1, 'Choose one exact original ON startup artifact'
    artifact = artifacts[0]
    assert artifact['mode']['effectivePrebid'] is True and not artifact['inactiveOnly']
    before, enabled = enable_private_loopback(parent)
    rows = []
    with sync_playwright() as playwright:
        launch = {'headless': True}
        if args.engine == 'chromium':
            launch.update(executable_path=os.environ.get('CHROMIUM_PATH', '/tmp/chromium'),
                          args=['--no-sandbox', '--disable-dev-shm-usage'])
        browser = getattr(playwright, args.engine).launch(**launch)
        version = browser.version
        for program in ('ads.js', 'ads.min.js'):
            for name in CASES:
                row = run_artifact_http_case(browser, ROOT, artifact, program, name, args.engine)
                row['browserVersion'] = version
                rows.append(row)
                print(json.dumps({'engine': args.engine, 'program': program, 'case': name,
                                  'passed': row['passed'], 'error': row.get('error')}), flush=True)
                (args.output / 'in-progress.json').write_text(json.dumps(rows, indent=2) + '\n')
        browser.close()
    after = network_snapshot()
    assert_private_network(after, parent, loopback_up=True)
    assert before['networkNamespace'] == after['networkNamespace'] and before['userNamespace'] == after['userNamespace']
    final = attest_fixtures(args.fixtures, private_reference_zip=args.private_reference_zip)
    assert source_identity(final) == source and final['fixturesSha256'] == attested['fixturesSha256'], 'Original source/fixture proof changed'
    assert execution_hashes() == hashes, 'HTTP startup harness changed during execution'
    passed = len(rows) == 8 and all(row['passed'] for row in rows)
    result = {
        'schemaVersion': 1, 'kind': 'runtime341-original-http-startup-evidence',
        'runtime341Qualified': False, 'fullAcceptance': False,
        'status': 'PASS' if passed else 'FAIL', 'engine': args.engine, 'browserVersion': version,
        'scope': 'Bounded original wrapper adjacent-SDK HTTP startup and CMP/native fallback only',
        'source': source, 'fixturesSha256': attested['fixturesSha256'],
        'artifactKey': artifact['key'], 'total': len(rows), 'passed': sum(row['passed'] for row in rows),
        'cases': rows, 'networkIsolation': {'before': before, 'loopbackEnabled': enabled, 'after': after},
        'transport': 'Two actual literal127.0.0.1 HTTP ports; original wrapper/SDK continue to TCP; pinned GPT/demand responses fulfilled offline',
        'limits': ['Not a whole-version, hosted TEST acquisition, publisher or revenue qualification.',
                   'A separate independent validator and committed harness seal are required before these observations can qualify a release cohort.',
                   'Only the negative SRI HTTP response differs by one appended newline; all original package files/descriptors remain unchanged.'],
    }
    (args.output / 'artifact-http.json').write_text(json.dumps(result, indent=2) + '\n')
    return 0 if passed else 1


if __name__ == '__main__':
    raise SystemExit(main())
