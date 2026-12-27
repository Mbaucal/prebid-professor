#!/usr/bin/env python3
"""Committed bounded native QA entry; never a whole-release qualification flag.

The entry, selected scenario module and all frozen helper files must match real
Git witnesses before execution. SDK ownership uses reviewed private loopback
HTTP; all other modes keep loopback down and fulfill synthetic transport only.
"""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args], stderr=subprocess.PIPE)


def witness(path, digest):
    path = Path(path).resolve()
    root = Path(git(path.parent, 'rev-parse', '--show-toplevel').decode().strip())
    relative = path.relative_to(root).as_posix()
    head = git(root, 'rev-parse', 'HEAD').decode().strip()
    raw = path.read_bytes()
    if digest(raw) != digest(git(root, 'show', head + ':' + relative)):
        raise AssertionError('Commit the exact bounded native entry/module before execution: ' + relative)
    committed = git(root, 'log', '-1', '--format=%H', '--', relative).decode().strip()
    if digest(raw) != digest(git(root, 'show', committed + ':' + relative)):
        raise AssertionError('File-specific committed witness differs: ' + relative)
    return {'root': str(root), 'path': relative, 'commit': committed, 'sha256': digest(raw)}


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mode', required=True, choices=('sdk-ownership', 'epoch', 'binding', 'cache', 'policy'))
    parser.add_argument('--qa-root', type=Path, required=True)
    parser.add_argument('--expected-helper-head', required=True)
    parser.add_argument('--module', type=Path, required=True)
    parser.add_argument('--expected-module-sha', required=True)
    parser.add_argument('--fixtures', type=Path, required=True)
    parser.add_argument('--expected-runtime-sha', required=True)
    parser.add_argument('--expected-source-head', required=True)
    parser.add_argument('--artifact', required=True)
    parser.add_argument('--cases', required=True, help='Exact comma-separated scenario names')
    parser.add_argument('--variant')
    parser.add_argument('--program', choices=('ads.js', 'ads.min.js', 'both'), default='both')
    parser.add_argument('--engine', choices=('chromium', 'firefox', 'webkit'), required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--private-reference-zip', type=Path)
    parser.add_argument('--inside', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    for key, size in (('expected_helper_head', 40), ('expected_source_head', 40),
                      ('expected_module_sha', 64), ('expected_runtime_sha', 64)):
        if not re.fullmatch('[a-f0-9]{' + str(size) + '}', getattr(args, key)):
            parser.error('Use an exact lowercase committed hash for --' + key.replace('_', '-'))
    args.cases_list = args.cases.split(',')
    if not args.cases_list or any(not value for value in args.cases_list) or len(set(args.cases_list)) != len(args.cases_list):
        parser.error('Use unique nonempty exact scenario names')
    for key in ('qa_root', 'module', 'fixtures', 'output'):
        setattr(args, key, getattr(args, key).resolve())
    return args


def main():
    args = parse_args()
    sys.path.insert(0, str(args.qa_root / 'tests/runtime341'))
    from artifact_attestation import attest_fixtures, public_artifact
    from native_http import network_snapshot, assert_private_network, enable_private_loopback, sha256
    from native_qualification import harness_files, source_identity

    def fingerprints():
        helper_head = git(args.qa_root, 'rev-parse', 'HEAD').decode().strip()
        if helper_head != args.expected_helper_head:
            raise AssertionError('Frozen helper source witness changed')
        helpers = harness_files(args.qa_root)
        for relative, digest in helpers.items():
            if sha256(git(args.qa_root, 'show', helper_head + ':' + relative)) != digest:
                raise AssertionError('Helper differs from its committed witness: ' + relative)
        entry, module = witness(Path(__file__), sha256), witness(args.module, sha256)
        if module['sha256'] != args.expected_module_sha:
            raise AssertionError('Scenario module differs from its explicitly selected hash')
        return {'entry': entry, 'module': module,
                'helperWitness': {'root': str(args.qa_root), 'head': helper_head, 'files': helpers}}

    captured = fingerprints()
    receipt = args.output / 'bounded-native.json'
    if not args.inside:
        args.output.mkdir(parents=True, exist_ok=False)
        before = network_snapshot()
        env = dict(os.environ, QA341_BOUNDED_PARENT=json.dumps(before),
                   QA341_BOUNDED_INPUTS=json.dumps(captured), PYTHONDONTWRITEBYTECODE='1')
        (args.output / 'harness-snapshot').mkdir()
        for name, path in (('entry.py', Path(__file__).resolve()), ('module.py', args.module)):
            (args.output / 'harness-snapshot' / name).write_bytes(path.read_bytes())
        for relative, digest in captured['helperWitness']['files'].items():
            raw = (args.qa_root / relative).read_bytes()
            if sha256(raw) != digest:
                raise AssertionError('Helper changed while capturing its bytes')
            destination = args.output / 'harness-snapshot/helpers' / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(raw)
        result = subprocess.call(['unshare', '--user', '--map-root-user', '--net', sys.executable,
                                  str(Path(__file__).resolve()), *sys.argv[1:], '--inside'], env=env)
        after = network_snapshot()
        if before != after or fingerprints() != captured:
            raise AssertionError('Parent namespace or captured committed input changed')
        output = json.loads(receipt.read_text()) if receipt.exists() else {
            'status': 'FAIL', 'runtime341Qualified': False, 'fullAcceptance': False,
            'error': 'Child produced no completed receipt'}
        output.update(parentIsolation={'before': before, 'after': after, 'unchanged': True},
                      executionInputs=captured, processExitCode=result)
        receipt.write_text(json.dumps(output, indent=2) + '\n')
        return result

    parent = json.loads(os.environ['QA341_BOUNDED_PARENT'])
    if captured != json.loads(os.environ['QA341_BOUNDED_INPUTS']):
        raise AssertionError('Child source inputs differ from the committed pre-execution witness')
    before = network_snapshot()
    assert_private_network(before, parent, loopback_up=False)
    enabled = None
    if args.mode == 'sdk-ownership':
        initial, enabled = enable_private_loopback(parent)
        if initial != before:
            raise AssertionError('Private loopback was enabled outside the proved namespace')
    attested = attest_fixtures(args.fixtures, private_reference_zip=args.private_reference_zip)
    source = source_identity(attested)
    if source['runtimeSha256'] != args.expected_runtime_sha or source['sourceHead'] != args.expected_source_head:
        raise AssertionError('Actual original artifact source differs from the explicit requested pin')
    selected = [value for value in attested['artifacts'] if value['key'] == args.artifact]
    if len(selected) != 1:
        raise AssertionError('Select one genuine independently attested original artifact')
    artifact = selected[0]
    spec = importlib.util.spec_from_file_location('bounded_native_scenarios', args.module)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    allowed = ({'identity-late-old-epoch'} if args.mode == 'epoch' else set(module.CASES))
    if not set(args.cases_list) <= allowed:
        raise AssertionError('Unknown scenario for the selected exact module API')
    programs = ('ads.js', 'ads.min.js') if args.program == 'both' else (args.program,)
    from playwright.sync_api import sync_playwright
    rows = []
    with sync_playwright() as pw:
        launch = {'headless': True}
        if args.engine == 'chromium':
            launch.update(executable_path=os.environ.get('CHROMIUM_PATH', '/tmp/chromium'),
                          args=['--no-sandbox', '--disable-dev-shm-usage'])
        browser = getattr(pw, args.engine).launch(**launch)
        version = browser.version
        for name in args.cases_list:
            for program in programs:
                if args.mode == 'sdk-ownership':
                    from artifact_http import run_artifact_http_case
                    row = run_artifact_http_case(browser, args.qa_root, artifact, program,
                        'cross-origin-cors', args.engine, scenario=module.SdkOwnershipHttpScenario(name))
                elif args.mode == 'epoch':
                    row = module.run_identity_case(browser, args.qa_root, artifact, program, args.engine)
                elif args.mode == 'binding':
                    row = module.run_identity_binding_case(browser, args.qa_root, artifact, program, name, args.engine)
                elif args.mode == 'cache':
                    row = module.run_cache_case(browser, args.qa_root, artifact, program, name, args.engine, variant=args.variant if name == 'cache-context' else None)
                else:
                    row = module.run_policy_case(browser, args.qa_root, artifact, program, name, args.engine, variant=args.variant)
                row['browserVersion'] = version
                rows.append(row)
                (args.output / 'in-progress.json').write_text(json.dumps(rows, indent=2) + '\n')
                print(json.dumps({key: row.get(key) for key in ('case', 'program', 'passed', 'coveragePending', 'error')}), flush=True)
        browser.close()
    after = network_snapshot()
    assert_private_network(after, parent, loopback_up=args.mode == 'sdk-ownership')
    if before['networkNamespace'] != after['networkNamespace'] or before['userNamespace'] != after['userNamespace']:
        raise AssertionError('Browser process left its private namespace')
    final = attest_fixtures(args.fixtures, private_reference_zip=args.private_reference_zip)
    if source_identity(final) != source or final['fixturesSha256'] != attested['fixturesSha256'] or fingerprints() != captured:
        raise AssertionError('Actual source/input/module/helper bytes changed during native execution')
    passed = len(rows) == len(programs) * len(args.cases_list) and all(row.get('passed') is True for row in rows)
    output = {'schemaVersion': 1, 'kind': 'runtime341-committed-bounded-native-observations',
        'scope': 'partial-' + args.mode, 'runtime341Qualified': False, 'fullAcceptance': False,
        'mode': args.mode, 'status': 'PASS' if passed else 'PENDING' if any(row.get('coveragePending') for row in rows) else 'FAIL',
        'completed': True, 'total': len(rows), 'passed': sum(row.get('passed') is True for row in rows),
        'engine': args.engine, 'browserVersion': version, 'source': source,
        'fixturesSha256': attested['fixturesSha256'], 'artifact': public_artifact(artifact), 'cases': rows,
        'networkIsolation': {'before': before, 'loopbackEnabled': enabled, 'after': after},
        'executionInputs': captured, 'limits': [
            'Only exact requested bounded scenarios; independent validators and whole-release qualification remain separate.',
            'Entry/module/helpers were committed and captured before execution, with source/input/harness bytes rechecked afterward.',
            'SDK ownership uses reviewed private loopback HTTP; other modes use synthetic route fulfillment with loopback down.',
            'No publisher configuration, active script, deployment, live paid demand or revenue qualification is performed.']}
    receipt.write_text(json.dumps(output, indent=2) + '\n')
    return 0 if passed else 1


if __name__ == '__main__':
    raise SystemExit(main())
