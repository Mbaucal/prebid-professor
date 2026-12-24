#!/usr/bin/env python3
"""Fixed-origin authenticated private QA transfer. Never prints private bodies."""
import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests/hosted343'))
from admission import ORIGIN, REF, RUNTIME_PINS, read_inputs, require, sha


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        raise AssertionError('PRIVATE_REDIRECT_FORBIDDEN')


def identity():
    request_id = os.environ.get('NATIVE_QA_REQUEST_ID', '')
    require(str(uuid.UUID(request_id)) == request_id, 'REQUEST_ID')
    run = os.environ.get('GITHUB_RUN_ID', '')
    commit = os.environ.get('EXPECTED_SHA', '')
    digest = os.environ.get('NATIVE_QA_MANIFEST_SHA256', '')
    require(re.fullmatch(r'[0-9]{1,20}', run) and re.fullmatch(r'[a-f0-9]{40}', commit)
            and re.fullmatch(r'[a-f0-9]{64}', digest), 'RUN_IDENTITY')
    require(os.environ.get('GITHUB_SHA') == commit and os.environ.get('GITHUB_REF') == REF
            and os.environ.get('GITHUB_REPOSITORY') == 'Mbaucal/prebid-professor', 'TRUSTED_TEST_HEAD')
    require(os.environ.get('TESSERA_NATIVE_QA_ORIGIN', ORIGIN) == ORIGIN, 'PRIVATE_ORIGIN')
    token = os.environ.get('TEST_TRANSFER_SECRET', '')
    require(token and '\r' not in token and '\n' not in token, 'TRANSFER_SECRET_REQUIRED')
    return request_id, run, commit, digest, token


def transfer(path, *, method='GET', body=None, content_type='application/json', headers=None, maximum=1024*1024):
    request_id, run, _, _, token = identity()
    require(path.startswith('/') and not path.startswith('//') and '..' not in path, 'PRIVATE_REQUEST_PATH')
    request = urllib.request.Request(ORIGIN + '/test-api/native-qa/runner/' + request_id + path,
        data=body, method=method, headers={'Authorization': 'Bearer ' + token, 'x-tessera-run-id': run,
                                         'Content-Type': content_type, **(headers or {})})
    opener = urllib.request.build_opener(NoRedirect())
    with opener.open(request, timeout=45) as response:
        require(response.status == 200 and response.geturl() == request.full_url, 'PRIVATE_HTTP_STATUS')
        data = response.read(maximum + 1)
        require(len(data) <= maximum, 'PRIVATE_HTTP_LIMIT')
        return data


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    request_id, run, commit, digest, _ = identity()
    require(args.out.resolve().is_relative_to(ROOT) and not args.out.exists(), 'FRESH_PRIVATE_DIRECTORY')
    args.out.mkdir(parents=True, mode=0o700)
    claim = json.loads(transfer('/claim', method='POST', body=json.dumps({'runId': run, 'commit': commit, 'manifestSha256': digest}).encode()))
    require(claim == {'requestId': request_id, 'manifestSha256': digest, 'runId': run, 'commit': commit, 'status': 'running'}, 'CLAIM_BINDING')
    raw = transfer('/manifest', maximum=1024*1024)
    require(sha(raw) == digest, 'MANIFEST_DIGEST')
    manifest = json.loads(raw)
    require(manifest.get('requestId') == request_id and manifest.get('commit') == commit
            and manifest.get('origin') == ORIGIN and manifest.get('ref') == REF
            and manifest.get('runtimeSha256') in RUNTIME_PINS.values(), 'MANIFEST_IDENTITY')
    require(set(manifest['inputs']) in ({'off'}, {'on', 'off'}, {'on', 'off', 'onRoundtrip'}), 'MANIFEST_ROLES')
    (args.out / 'manifest.json').write_bytes(raw)
    for role, pin in manifest['inputs'].items():
        body = transfer('/inputs/' + role, maximum=13*1024*1024)
        require(len(body) == pin['zipByteSize'] and sha(body) == pin['zipSha256'], 'ORIGINAL_DOWNLOAD_PIN')
        with (args.out / (role + '.zip')).open('xb') as handle:
            handle.write(body)
    read_inputs(ROOT, args.out, digest, expected_commit=commit)
    print('PRIVATE_HOSTED_INPUTS_VERIFIED')


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('PRIVATE_HOSTED_TRANSFER_FAILED', file=sys.stderr)
        sys.exit(1)
