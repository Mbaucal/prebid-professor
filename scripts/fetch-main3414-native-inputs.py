#!/usr/bin/env python3
"""MAIN private-original transfer; no GitHub credential is relayed or retained."""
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
sys.path.insert(0, str(ROOT / 'tests/main3414'))
from main_admission import EVENT, ORIGIN, REF, REPOSITORY, WORKFLOW, profile_admission, read_inputs, require, sha


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        raise AssertionError('PRIVATE_REDIRECT_FORBIDDEN')


def identity():
    request_id = os.environ.get('NATIVE_QA_REQUEST_ID', '')
    request_uuid = uuid.UUID(request_id)
    require(str(request_uuid) == request_id and request_uuid.version == 4, 'REQUEST_ID')
    run = os.environ.get('GITHUB_RUN_ID', '')
    attempt = os.environ.get('GITHUB_RUN_ATTEMPT', '')
    commit = os.environ.get('EXPECTED_SHA', '')
    digest = os.environ.get('NATIVE_QA_MANIFEST_SHA256', '')
    require(re.fullmatch(r'[1-9][0-9]{0,19}', run) and re.fullmatch(r'[1-9][0-9]{0,5}', attempt)
            and re.fullmatch(r'[a-f0-9]{40}', commit)
            and re.fullmatch(r'[a-f0-9]{64}', digest), 'RUN_IDENTITY')
    require(os.environ.get('GITHUB_SHA') == commit and os.environ.get('GITHUB_REF') == REF
            and os.environ.get('GITHUB_REPOSITORY') == REPOSITORY
            and os.environ.get('GITHUB_EVENT_NAME') == EVENT
            and os.environ.get('GITHUB_WORKFLOW_REF') == REPOSITORY + '/' + WORKFLOW + '@' + REF, 'TRUSTED_MAIN_HEAD')
    require(os.environ.get('TESSERA_NATIVE_QA_ORIGIN', ORIGIN) == ORIGIN, 'PRIVATE_ORIGIN')
    token = os.environ.get('TEST_TRANSFER_SECRET', '')
    require(32 <= len(token) <= 500 and '\r' not in token and '\n' not in token, 'TRANSFER_SECRET_REQUIRED')
    return request_id, run, attempt, commit, digest, token


def transfer(path, *, method='GET', body=None, content_type='application/json', headers=None, maximum=1024*1024):
    request_id, run, attempt, _, _, token = identity()
    require(re.fullmatch(r'/(claim|manifest|inputs/(on|off|onRoundtrip)|proof/(chromium|firefox|webkit)|results/(chromium|firefox|webkit))', path), 'PRIVATE_REQUEST_PATH')
    require(headers is None or set(headers) <= {'x-tessera-proof-sha256'}, 'PRIVATE_TRANSFER_HEADERS')
    request = urllib.request.Request(ORIGIN + '/test-api/main-native-qa/runner/' + request_id + path,
        data=body, method=method, headers={'Authorization': 'Bearer ' + token, 'x-tessera-run-id': run,
                                         'x-tessera-run-attempt': attempt,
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
    request_id, run, attempt, commit, digest, _ = identity()
    require(args.out.resolve().is_relative_to(ROOT) and not args.out.exists(), 'FRESH_PRIVATE_DIRECTORY')
    args.out.mkdir(parents=True, mode=0o700)
    claim = json.loads(transfer('/claim', method='POST', body=json.dumps({'runId': run, 'runAttempt': attempt, 'commit': commit, 'manifestSha256': digest}).encode()))
    require(claim == {'requestId': request_id, 'manifestSha256': digest, 'runId': run, 'runAttempt': attempt,
                      'commit': commit, 'status': 'running'}, 'CLAIM_BINDING')
    raw = transfer('/manifest', maximum=1024*1024)
    require(sha(raw) == digest, 'MANIFEST_DIGEST')
    manifest = json.loads(raw)
    profile_admission(manifest)
    require(manifest['requestId'] == request_id and manifest['commit'] == commit, 'MANIFEST_IDENTITY')
    (args.out / 'manifest.json').write_bytes(raw)
    for role, pin in manifest['inputs'].items():
        body = transfer('/inputs/' + role, maximum=13*1024*1024)
        require(len(body) == pin['zipByteSize'] and sha(body) == pin['zipSha256'], 'ORIGINAL_DOWNLOAD_PIN')
        with (args.out / (role + '.zip')).open('xb') as handle:
            handle.write(body)
    read_inputs(ROOT, args.out, digest, expected_commit=commit)
    print('PRIVATE_MAIN_ORIGINALS_VERIFIED')


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('PRIVATE_MAIN_TRANSFER_FAILED', file=sys.stderr)
        sys.exit(1)
