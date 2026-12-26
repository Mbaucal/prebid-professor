#!/usr/bin/env python3
"""Seal each private hosted cohort, run all engines and publish scalar hashes only."""
import argparse
import json
import os
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests/hosted343'))
from admission import ENGINES, read_inputs, require, safe_receipt, sha, source_admission
from importlib.util import module_from_spec, spec_from_file_location
spec = spec_from_file_location('hosted343_transfer', ROOT/'scripts/fetch-hosted343-native-inputs.py')
remote = module_from_spec(spec)
spec.loader.exec_module(remote)

CLOSED_ENV_NAMES = frozenset({'PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', 'TMPDIR',
                              'PLAYWRIGHT_BROWSERS_PATH', 'PYTHONDONTWRITEBYTECODE', 'CHROMIUM_PATH'})


def closed_environment(environ):
    value = {k: v for k, v in environ.items() if k in CLOSED_ENV_NAMES}
    value['PYTHONDONTWRITEBYTECODE'] = '1'
    return value


def run_engine(inputs, manifest_sha, engine, *, post):
    data, artifacts = read_inputs(ROOT, inputs, manifest_sha)
    source_admission(ROOT, artifacts['off']['manifest']['runtime']['runtimeVersion'])
    head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    require(subprocess.check_output(['git', 'status', '--porcelain', '--untracked-files=normal'], cwd=ROOT, text=True) == '', 'COMMITTED_HARNESS_REQUIRED')
    files = {inputs/'manifest.json', *(inputs/(role+'.zip') for role in data['inputs'])}
    for folder in ('tests/runtime341', 'tests/hosted343', 'vendor/gpt'):
        files.update(p for p in (ROOT/folder).rglob('*') if p.is_file() and '__pycache__' not in p.parts)
    files.update(p for p in (ROOT/'scripts').glob('*hosted343*.py'))
    files.add(ROOT/'scripts/closed-native-launcher-v1.py')
    # Include the full immutable runtime witness, including the generated
    # virtual source, rather than trusting a package's runtime label alone.
    version = artifacts['off']['manifest']['runtime']['runtimeVersion']
    source = source_admission(ROOT, version)
    for name in source:
        files.add(ROOT/('.generated/reference391.mjs' if name == 'reference391.mjs' else name))
    files.add(ROOT/('.generated/runtime-'+version.replace('.', '')+'-manifest.mjs'))
    if 'on' not in artifacts:
        files.update(p for p in (ROOT/'vendor/prebid/ad-viewability-11.34.0-1').iterdir() if p.is_file())
    records = {}
    for p in sorted(files):
        require(p.resolve().is_relative_to(ROOT) and not p.is_symlink(), 'SEALED_ORDINARY_FILE')
        records[p.relative_to(ROOT).as_posix()] = sha(p.read_bytes())
    common = ['--inputs', str(inputs), '--manifest-sha', manifest_sha, '--engine', engine]
    commands = [[sys.executable, '-B', 'scripts/verify-hosted343-native.py', *common],
                [sys.executable, '-B', 'scripts/check-hosted343-native.py', *common]]
    plan = {'root': str(ROOT), 'head': head, 'loopbackEnabled': True,
            'scope': 'Private authenticated hosted original native cohort; no external interfaces or paid traffic.',
            'files': records, 'commands': commands}
    plan_path, output = inputs/('closed-plan-'+engine+'.json'), inputs/('closed-execution-'+engine)
    require(not plan_path.exists() and not output.exists(), 'PRESERVE_PRIOR_EXECUTION')
    raw_plan = (json.dumps(plan, indent=2)+'\n').encode()
    plan_path.write_bytes(raw_plan)
    # Strip credentials before the launcher process itself is started, in
    # addition to the launcher's own second allowlist before unshare/browser.
    child_env = closed_environment(os.environ)
    run = subprocess.run([sys.executable, '-B', str(ROOT/'scripts/closed-native-launcher-v1.py'),
                          '--plan', str(plan_path), '--expected-plan-sha', sha(raw_plan), '--output', str(output)],
                         cwd=ROOT, env=child_env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         close_fds=True, check=False)
    # Even launcher stdout can contain a private path on failure. Keep it in
    # the private proof instead of forwarding it into public Actions logs.
    (inputs/('launcher-'+engine+'.stdout')).write_bytes(run.stdout)
    (inputs/('launcher-'+engine+'.stderr')).write_bytes(run.stderr)
    proof_file = output/'execution-proof.json'
    proof = json.loads(proof_file.read_text()) if proof_file.exists() else {}
    commands_done = proof.get('child', {}).get('commands', [])
    raw_file = inputs/('native-'+engine)/'result.json'
    result = json.loads(raw_file.read_text()) if raw_file.exists() else {'rows': []}
    rows = result['rows']
    unavailable = sum(r['status'] == 'UNAVAILABLE_CONFIG' for r in rows)
    passed = sum(r['status'] == 'PASS' for r in rows)
    status = 'pass' if run.returncode == 0 and proof.get('status') == 'PASS' and result.get('status') == 'PASS' else 'fail'
    private_zip = inputs/('private-proof-'+engine+'.zip')
    require(not private_zip.exists(), 'PRESERVE_PRIOR_PROOF')
    with zipfile.ZipFile(private_zip, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        selected = [inputs/'manifest.json', plan_path, inputs/('launcher-'+engine+'.stdout'), inputs/('launcher-'+engine+'.stderr')]
        selected += [inputs/(role+'.zip') for role in data['inputs']]
        selected += [p for p in output.rglob('*') if p.is_file()] if output.exists() else []
        lane = inputs/('native-'+engine)
        selected += [p for p in lane.rglob('*') if p.is_file()] if lane.exists() else []
        for path in selected:
            require(not path.is_symlink() and path.resolve().is_relative_to(inputs), 'PRIVATE_PROOF_FILE')
            archive.write(path, path.relative_to(inputs).as_posix())
    require(private_zip.stat().st_size <= 32*1024*1024, 'PRIVATE_PROOF_LIMIT')
    receipt = safe_receipt({'schemaVersion': 1, 'kind': 'tessera-hosted343-native-receipt', 'engine': engine,
        'manifestSha256': manifest_sha, 'runtimeSha256': data['runtimeSha256'], 'commit': head, 'status': status,
        'requestedCohort': data['requestedCohort'],
        'commandsPlanned': len(commands), 'commandsAttempted': len(commands_done),
        'commandsPassed': sum(c.get('exitCode') == 0 for c in commands_done),
        'casesTotal': len(rows)-unavailable, 'casesPassed': passed, 'casesUnavailable': unavailable,
        'proofSha256': sha(private_zip.read_bytes())})
    if post:
        proof_body = private_zip.read_bytes()
        ack = json.loads(remote.transfer('/proof/'+engine, method='POST', body=proof_body, content_type='application/zip',
            headers={'x-tessera-proof-sha256': receipt['proofSha256']}, maximum=4096))
        require(ack == {'engine': engine, 'sha256': receipt['proofSha256'], 'byteSize': len(proof_body)}, 'PRIVATE_PROOF_ACK')
        _, run_id, commit, _, _ = remote.identity()
        remote.transfer('/results/'+engine, method='POST', body=json.dumps({'runId': run_id, 'commit': commit, 'status': status,
            'proof': {'sha256': receipt['proofSha256'], 'byteSize': len(proof_body)},
            'receipt': {k: receipt[k] for k in ('engine', 'manifestSha256', 'runtimeSha256', 'requestedCohort', 'commandsPlanned', 'commandsAttempted',
                                              'commandsPassed', 'casesTotal', 'casesPassed')}}).encode(), maximum=4096)
    return receipt


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser()
    p.add_argument('--inputs', type=Path, required=True)
    p.add_argument('--manifest-sha', required=True)
    p.add_argument('--post', action='store_true')
    a = p.parse_args()
    public = ROOT/'.generated/native-hosted343-public'
    require(not public.exists(), 'FRESH_PUBLIC_RECEIPT_DIRECTORY')
    public.mkdir(mode=0o700)
    receipts = []
    for engine in ENGINES:
        try:
            receipt = run_engine(a.inputs.resolve(), a.manifest_sha, engine, post=a.post)
            (public/(engine+'.json')).write_text(json.dumps(safe_receipt(receipt), indent=2)+'\n')
            receipts.append(receipt)
            print(json.dumps({'engine': engine, 'status': receipt['status'], 'cases': receipt['casesTotal']}))
        except Exception:
            print(json.dumps({'engine': engine, 'status': 'fail', 'category': 'PRIVATE_NATIVE_EXECUTION_FAILED'}))
    return 0 if len(receipts) == len(ENGINES) and all(r['status'] == 'pass' for r in receipts) else 1


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception:
        print('PRIVATE_HOSTED_RUN_FAILED', file=sys.stderr)
        sys.exit(1)
