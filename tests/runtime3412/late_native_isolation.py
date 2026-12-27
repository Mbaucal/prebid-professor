"""Run the late native cohort in its own closed namespace with private TLS.

No host-network fallback exists. The ephemeral TLS key stays in /tmp and is
deleted before the parent returns; only public certificate hashes enter receipts.
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
from native_http import network_snapshot, assert_private_network, enable_private_loopback
from network_topology import compare_parent_topology

KEEP_ENV = frozenset(('PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ',
                      'PLAYWRIGHT_BROWSERS_PATH', 'PYTHONDONTWRITEBYTECODE'))


def clean_environment(environ):
    result = {key: value for key, value in environ.items() if key in KEEP_ENV}
    result['PYTHONDONTWRITEBYTECODE'] = '1'
    return result


def driver_command(args, output, certificate, private_key):
    command = [sys.executable, '-B', str(ROOT / 'scripts/verify-runtime3412-late-bids.py'),
               '--engine', args.engine, '--inputs', str(args.inputs.resolve()),
               '--parent-snapshot', str(output / 'parent-before.json'),
               '--tls-cert', str(certificate), '--tls-key', str(private_key)]
    if args.only:
        command += ['--only', args.only]
    if args.case:
        command += ['--case', args.case]
    return command


def child(args, output):
    parent = json.loads((output / 'parent-before.json').read_text())
    proof = {'status': 'FAIL', 'closeFds': True, 'fallbackUsed': False}
    try:
        assert dict(os.environ) == clean_environment(os.environ), 'Unexpected ambient child capabilities'
        fresh = network_snapshot()
        assert_private_network(fresh, parent, loopback_up=False)
        proof['privateFreshBefore'] = fresh
        before, enabled = enable_private_loopback(parent)
        proof['privateLoopbackTransition'] = {'before': before, 'after': enabled}
        command = driver_command(args, output, args.tls_cert, args.tls_key)
        process = subprocess.run(command, cwd=ROOT, env=clean_environment(os.environ),
                                 stdin=subprocess.DEVNULL, close_fds=True, check=False)
        after = network_snapshot()
        assert_private_network(after, parent, loopback_up=True)
        proof.update(command=command, exitCode=process.returncode, privateAfter=after,
                     privateTopology=compare_parent_topology(enabled, after))
        assert proof['privateTopology']['topologyUnchanged'], 'Private transport topology changed'
        assert process.returncode == 0, 'Native late driver failed; preserve its raw evidence'
        raw_path = args.inputs.resolve().parent / ('late-native-' + args.engine + ('-diagnostic' if args.only or args.case else '') + '.json')
        raw_bytes = raw_path.read_bytes()
        raw = json.loads(raw_bytes)
        certificate_sha = hashlib.sha256(args.tls_cert.read_bytes()).hexdigest()
        assert raw['networkIsolation']['parent'] == parent, 'Driver host snapshot differs from launcher'
        assert compare_parent_topology(enabled, raw['networkIsolation']['before'])['topologyUnchanged']
        assert compare_parent_topology(raw['networkIsolation']['after'], after)['topologyUnchanged']
        assert all(row['transport']['certificateSha256'] == certificate_sha for row in raw['rows']), 'Driver TLS witness differs'
        proof['driverRaw'] = {'path': str(raw_path), 'sha256': hashlib.sha256(raw_bytes).hexdigest(),
                              'status': raw['status'], 'runtimeSha256': raw['runtimeSha256'],
                              'artifactSourceHead': raw['sourceHead'],
                              'executedHarnessHead': raw['admission']['executedHarness']['sourceHead'],
                              'certificateSha256': certificate_sha}
        if not args.only and not args.case:
            verified = subprocess.run([sys.executable, '-B', str(ROOT / 'scripts/verify-runtime3412-late-bids.py'),
                                       '--engine', args.engine, '--inputs', str(args.inputs.resolve()), '--verify-result', str(raw_path)],
                                      cwd=ROOT, env=clean_environment(os.environ), stdin=subprocess.DEVNULL,
                                      close_fds=True, check=False)
            proof['driverReadOnlyVerificationExitCode'] = verified.returncode
            assert verified.returncode == 0, 'Independent read-only driver receipt verification failed'
        proof['status'] = 'PASS'
    except BaseException as error:
        proof['error'] = str(error)
    (output / 'child-proof.json').write_text(json.dumps(proof, indent=2) + '\n')
    return 0 if proof['status'] == 'PASS' else 1


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--engine', choices=('chromium', 'firefox', 'webkit'), required=True)
    parser.add_argument('--inputs', type=Path, required=True)
    parser.add_argument('--only')
    parser.add_argument('--case', choices=('before-end', 'after-end-before-gam', 'after-gam'))
    parser.add_argument('--inside', action='store_true', help=argparse.SUPPRESS)
    parser.add_argument('--execution-dir', type=Path, help=argparse.SUPPRESS)
    parser.add_argument('--tls-cert', type=Path, help=argparse.SUPPRESS)
    parser.add_argument('--tls-key', type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args()
    output = args.execution_dir or args.inputs.resolve().parent / ('private-transport-' + args.engine)
    if args.inside:
        assert args.execution_dir and args.tls_cert and args.tls_key, 'Incomplete private child invocation'
        return child(args, output)

    assert not output.exists(), 'Preserve previous isolation receipt; use fresh inputs'
    output.mkdir(parents=True)
    before = network_snapshot()
    (output / 'parent-before.json').write_text(json.dumps(before, indent=2) + '\n')
    proof = {'status': 'FAIL', 'fallbackUsed': False, 'closeFds': True,
             'removedEnvironmentNames': sorted(set(os.environ) - KEEP_ENV)}
    try:
        # Force /tmp: a caller's TMPDIR must not place the key in an uploaded
        # original-package evidence directory.
        with tempfile.TemporaryDirectory(prefix='tessera3412-late-tls-', dir='/tmp') as folder:
            certificate, private_key = Path(folder) / 'certificate.pem', Path(folder) / 'private.key'
            subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
                            '-keyout', str(private_key), '-out', str(certificate), '-days', '1',
                            '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'],
                           env=clean_environment(os.environ), stdin=subprocess.DEVNULL,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, check=True)
            private_key.chmod(0o600)
            proof['certificateSha256'] = hashlib.sha256(certificate.read_bytes()).hexdigest()
            command = ['unshare', '--user', '--map-root-user', '--net', sys.executable, '-B', str(Path(__file__).resolve()),
                       '--engine', args.engine, '--inputs', str(args.inputs.resolve()), '--inside',
                       '--execution-dir', str(output), '--tls-cert', str(certificate), '--tls-key', str(private_key)]
            if args.only:
                command += ['--only', args.only]
            if args.case:
                command += ['--case', args.case]
            process = subprocess.run(command, cwd=ROOT, env=clean_environment(os.environ),
                                     stdin=subprocess.DEVNULL, close_fds=True, check=False)
            proof['childExitCode'] = process.returncode
            proof['child'] = json.loads((output / 'child-proof.json').read_text()) if (output / 'child-proof.json').exists() else {}
        proof['ephemeralTlsDirectoryRemoved'] = not Path(folder).exists()
        proof['parentTopology'] = compare_parent_topology(before, network_snapshot())
        assert proof['ephemeralTlsDirectoryRemoved'] and proof['parentTopology']['topologyUnchanged'], 'Parent topology or ephemeral TLS cleanup differs'
        assert proof['childExitCode'] == 0 and proof['child'].get('status') == 'PASS', 'Private native execution failed; no host fallback'
        proof['status'] = 'PASS'
    except BaseException as error:
        proof['error'] = str(error)
    (output / 'execution-proof.json').write_text(json.dumps(proof, indent=2) + '\n')
    print(json.dumps({'status': proof['status'], 'receipt': str(output / 'execution-proof.json')}))
    return 0 if proof['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
