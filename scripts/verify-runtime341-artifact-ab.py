#!/usr/bin/env python3
"""Original A/B ZIP loader native evidence; never whole-release qualification."""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
from artifact_ab import CASES, attest_ab_fixtures, bind_webkit_guard_pairs, run_artifact_ab_case
from native_http import assert_private_network, enable_private_loopback, network_snapshot
from native_qualification import harness_files, source_identity
from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixtures', type=Path, required=True)
    parser.add_argument('--expected-runtime-sha256', required=True)
    parser.add_argument('--expected-source-head', required=True)
    parser.add_argument('--private-reference-zip', type=Path)
    parser.add_argument('--bundle-key', action='append', default=[])
    parser.add_argument('--case', choices=CASES, action='append', default=[])
    parser.add_argument('--engine', choices=('chromium', 'firefox', 'webkit'), required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--inside', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    args.output, args.fixtures = args.output.resolve(), args.fixtures.resolve()
    if not args.inside:
        args.output.mkdir(parents=True, exist_ok=False)
        before, hashes = network_snapshot(), harness_files(ROOT)
        env = dict(os.environ)
        env.update(QA341_AB_PARENT=json.dumps(before), QA341_AB_HARNESS=json.dumps(hashes))
        command = ['unshare', '--user', '--map-root-user', '--net', sys.executable,
                   str(Path(__file__).resolve()), *sys.argv[1:], '--inside']
        code = subprocess.call(command, env=env)
        after, after_hashes = network_snapshot(), harness_files(ROOT)
        path = args.output / 'artifact-ab.json'
        result = json.loads(path.read_text()) if path.exists() else {
            'schemaVersion': 1, 'kind': 'runtime341-original-ab-native-evidence',
            'runtime341Qualified': False, 'fullAcceptance': False, 'status': 'FAIL',
            'error': 'Child did not produce original A/B evidence'}
        result.update(parentIsolation={'before': before, 'after': after, 'unchanged': before == after},
                      harnessSha256=hashes, harnessAfterSha256=after_hashes, harnessUnchanged=hashes == after_hashes)
        if before != after or hashes != after_hashes:
            result['status'] = 'FAIL'
            result['error'] = 'Parent namespace/interfaces/routes or QA source changed during execution'
            code = code or 1
        result['processExitCode'] = code
        path.write_text(json.dumps(result, indent=2) + '\n')
        return code
    parent, hashes = json.loads(os.environ['QA341_AB_PARENT']), json.loads(os.environ['QA341_AB_HARNESS'])
    assert harness_files(ROOT) == hashes, 'A/B harness differs from parent capture'
    attested = attest_ab_fixtures(args.fixtures, private_reference_zip=args.private_reference_zip)
    source = source_identity(attested['arms'])
    assert source['runtimeSha256'] == args.expected_runtime_sha256
    assert source['sourceHead'] == args.expected_source_head
    assert len(args.bundle_key) == len(set(args.bundle_key)) and len(args.case) == len(set(args.case))
    requested = args.bundle_key or [row['metadata']['key'] for row in attested['bundles']]
    by_key = {row['metadata']['key']: row for row in attested['bundles']}
    assert requested and set(requested) <= set(by_key), 'Choose exact attested original bundle keys'
    plan = [(by_key[key], name) for key in requested for name in (args.case or CASES)
            if not (name == 'foreign-sdk' and by_key[key]['metadata']['mode'] != 'ON')
            and not (name == 'counted-audience' and by_key[key]['record']['loader']['version'] != '1.7.1')
            and not (not args.case and name in ('unforced-positive', 'reserved-identity-hold', 'counted-audience') and by_key[key]['record']['trafficBPercent'] not in (0, 100))
            and not (not args.case and name == 'arm-failure-fallback' and by_key[key]['record']['trafficBPercent'] != 100)]
    assert plan, 'A/B native plan is empty'
    before, enabled = enable_private_loopback(parent)
    rows = []
    with sync_playwright() as playwright:
        launch = {'headless': True}
        if args.engine == 'chromium':
            launch.update(executable_path=os.environ.get('CHROMIUM_PATH', '/tmp/chromium'),
                          args=['--no-sandbox', '--disable-dev-shm-usage'])
        browser = getattr(playwright, args.engine).launch(**launch)
        version = browser.version
        for bundle, name in plan:
            row = run_artifact_ab_case(browser, ROOT, bundle, name, args.engine)
            row['browserVersion'] = version
            rows.append(row)
            print(json.dumps({'engine': args.engine, 'bundle': bundle['metadata']['key'],
                              'case': name, 'passed': row['passed'], 'error': row.get('error')}), flush=True)
            (args.output / 'in-progress.json').write_text(json.dumps(rows, indent=2) + '\n')
        browser.close()
    bind_webkit_guard_pairs(rows)
    after = network_snapshot()
    assert_private_network(after, parent, loopback_up=True)
    assert before['networkNamespace'] == after['networkNamespace'] and before['userNamespace'] == after['userNamespace']
    final = attest_ab_fixtures(args.fixtures, private_reference_zip=args.private_reference_zip)
    assert source_identity(final['arms']) == source and final['fixturesSha256'] == attested['fixturesSha256']
    assert harness_files(ROOT) == hashes, 'Original A/B observer/harness changed during execution'
    passed = len(rows) == len(plan) and all(row['passed'] for row in rows)
    result = {
        'schemaVersion': 1, 'kind': 'runtime341-original-ab-native-evidence',
        'runtime341Qualified': False, 'fullAcceptance': False, 'scope': 'partial-original-ab-native',
        'status': 'PASS' if passed else 'FAIL', 'engine': args.engine, 'browserVersion': version,
        'source': source, 'fixturesSha256': attested['fixturesSha256'],
        'armFixturesSha256': attested['arms']['fixturesSha256'],
        'total': len(rows), 'passed': sum(row['passed'] for row in rows), 'cases': rows,
        'networkIsolation': {'before': before, 'loopbackEnabled': enabled, 'after': after},
        'collectorRegistered': False, 'collectorAcceptanceQualified': False,
        'limits': ['Actual original ZIP/root/minified-arm native execution only; independent cohort validation remains required.',
                   'HTTP cases use real two-port loopback transport for original root/arms/SDK; pinned GPT/demand responses are fulfilled offline.',
                   'The declared counted-audience case uses original bytes at the original synthetic HTTPS audience with strict offline fulfillment; it is not a TCP/CORS proof.',
                   'Counting capabilities remain unregistered isolated provider preparations; synthetic204 observes browser emission without collector acceptance.',
                   'No hosted TEST acquisition, live publisher, production intake, revenue or whole-release acceptance is asserted.'],
    }
    (args.output / 'artifact-ab.json').write_text(json.dumps(result, indent=2) + '\n')
    return 0 if passed else 1


if __name__ == '__main__':
    raise SystemExit(main())
