"""MAIN-private admission failures use only synthetic metadata, never private ZIPs."""
import copy
import importlib.util
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).parent))
from main_admission import (BASE, EVENT, ORIGIN, PROFILES, REF, REPOSITORY, WORKFLOW, PROGRAMS, LATE_BRANDING_CASES, case_matrix, cases_for_profile,
                            canonical, profile_admission, read_inputs, read_original, result_identity, safe_receipt, sha)


def manifest():
    profile = PROFILES['control3414']
    now = datetime.now(timezone.utc)
    inputs = {}
    for role, pin in profile['inputs'].items():
        inputs[role] = {'zipSha256': pin['sha256'], 'zipByteSize': pin['byteSize'],
                        'runtime': {'runtimeVersion': profile['runtimeVersion'], 'runtimeSha256': profile['runtimeSha256']},
                        'prebidBuild': None if role == 'off' else {'version': profile['sdkVersion'], 'sha256': profile['sdkSha256']}}
    return {'schemaVersion': 1, 'kind': 'tessera-main3414-native-inputs', 'requestId': '00000000-0000-4000-8000-000000000001',
            'origin': ORIGIN, 'repository': REPOSITORY, 'ref': REF, 'workflowPath': WORKFLOW, 'event': EVENT,
            'commit': 'a'*40, 'createdAt': now.isoformat(), 'expiresAt': (now+timedelta(hours=1)).isoformat(),
            'runtimeSha256': profile['runtimeSha256'], 'requestedCohort': 'dual-mode',
            'modeCoverage': {'adx': True, 'prebid': True}, 'profile': 'control3414', 'inputs': inputs,
            'snapshotRevision': None, 'generationSetId': None}


def off_original():
    profile = PROFILES['control3414']
    runtime = {'schemaVersion': 1, 'runtimeId': 'ad-runtime-3.41.4', 'runtimeVersion': '3.41.4',
               'runtimeSha256': profile['runtimeSha256']}
    mode = {'schemaVersion': 1, 'requestedPrebid': False, 'effectivePrebid': False, 'projection': 'gam-only'}
    config = {'runtime': runtime, 'prebidBuild': None, 'core': {'bidders': [], 'sizeMapsRaw': {}},
              'options': {'enablePrebid': False},
              'publisherBindings': {'unit': {'domId': 'authored', 'gamPath': '/123/synthetic/unit'}}}
    members = {name: b'synthetic' for name in BASE-{'manifest.json'}}
    members['ads.js'] = members['ads.min.js'] = b'// ad-runtime-3.41.4'
    members['config.json'] = canonical(config)
    record = {'schemaVersion': 1, 'kind': 'builtin-runtime-candidate', 'completeRelease': False,
              'runtime': runtime, 'mode': mode, 'prebidBuild': None, 'nativeBootstrap': None,
              'files': {name: {'byteSize': len(body), 'sha256': sha(body)} for name, body in members.items()}}
    members['manifest.json'] = canonical(record)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        for name, body in members.items():
            archive.writestr(name, body)
    raw = buffer.getvalue()
    claim = {'zipSha256': sha(raw), 'zipByteSize': len(raw), 'manifestSha256': sha(members['manifest.json']),
             'configSha256': sha(members['config.json']), 'runtime': runtime, 'mode': mode, 'prebidBuild': None, 'nativeBootstrap': None,
             'files': [{'name': name, 'byteSize': len(body), 'sha256': sha(body)} for name, body in members.items()],
             'generation': {'receiptId': '00000000-0000-4000-8000-000000000002', 'artifactId': 'candidate-'+sha(raw),
                            'recordedAt': datetime.now(timezone.utc).isoformat(), 'configRevision': 'b'*64,
                            'runtimeSha256': profile['runtimeSha256'], 'operation': 'minify-builtin-candidate-download'}}
    return raw, claim


class MainProfileTests(unittest.TestCase):
    def test_named_profile_accepts_only_exact_reviewed_three_roles(self):
        value = manifest()
        self.assertEqual(profile_admission(value), PROFILES['control3414'])
        self.assertEqual(value['inputs']['on']['zipSha256'], '6435c67a7e2314eedcd37f28bf38d5cbf8f0d9949bf36b6fc0bd2c6245c38b2b')

    def test_no_test_lane_or_caller_supplied_source_authority(self):
        changes = {'kind': 'tessera-hosted343-native-inputs', 'origin': 'https://other.invalid',
                   'repository': 'attacker/repo', 'ref': 'refs/heads/feature/isolated-runtime-workspace-v1',
                   'workflowPath': '.github/workflows/other.yml', 'event': 'pull_request', 'profile': 'candidate',
                   'runtimeSha256': '0'*64, 'commit': 'bad', 'requestId': '00000000-0000-1000-8000-000000000001'}
        for key, value in changes.items():
            with self.subTest(key=key), self.assertRaises((AssertionError, ValueError)):
                profile_admission({**manifest(), key: value})
        value = manifest()
        value['runtimePins'] = {'arbitrary': '0'*64}
        with self.assertRaisesRegex(AssertionError, 'INPUT_KEYS'):
            profile_admission(value)

    def test_missing_extra_swapped_or_rehashed_original_is_not_the_profile(self):
        for mutation in ('missing', 'extra', 'swap', 'hash', 'size', 'runtime', 'sdk'):
            value = manifest()
            if mutation == 'missing':
                del value['inputs']['onRoundtrip']
            elif mutation == 'extra':
                value['inputs']['other'] = copy.deepcopy(value['inputs']['on'])
            elif mutation == 'swap':
                value['inputs']['on'], value['inputs']['off'] = value['inputs']['off'], value['inputs']['on']
            elif mutation == 'hash':
                value['inputs']['on']['zipSha256'] = '0'*64
            elif mutation == 'size':
                value['inputs']['off']['zipByteSize'] += 1
            elif mutation == 'runtime':
                value['inputs']['on']['runtime']['runtimeSha256'] = '0'*64
            else:
                value['inputs']['on']['prebidBuild']['sha256'] = '0'*64
            with self.subTest(mutation=mutation), self.assertRaises(AssertionError):
                profile_admission(value)

    def test_original_reader_retains_member_and_compiler_receipt_checks(self):
        raw, base = off_original()
        self.assertEqual(read_original(raw, base, 'off')['members']['ads.js'], b'// ad-runtime-3.41.4')
        for mutation in ('program', 'member', 'receipt', 'expiry'):
            claim = copy.deepcopy(base)
            if mutation == 'program':
                claim['zipSha256'] = '0'*64
            elif mutation == 'member':
                claim['files'][0]['sha256'] = '0'*64
            elif mutation == 'receipt':
                claim['generation']['artifactId'] = 'candidate-'+'0'*64
            else:
                claim['generation']['recordedAt'] = (datetime.now(timezone.utc)-timedelta(days=8)).isoformat()
            with self.subTest(mutation=mutation), self.assertRaises(AssertionError):
                read_original(raw, claim, 'off')

    def test_control_cannot_claim_generated_candidate_provenance(self):
        for key, value in [('snapshotRevision', 'd'*64), ('generationSetId', '00000000-0000-4000-8000-000000000005')]:
            with self.subTest(key=key), self.assertRaisesRegex(AssertionError, 'INPUT_CONTROL_PROVENANCE'):
                profile_admission({**manifest(), key: value})

    def test_generated_policy_requires_one_snapshot_and_actual_generation_receipts(self):
        # The production allowlist has no candidate until its source is reviewed.
        # This isolated metadata profile exercises the generation-set contract.
        candidate = {**PROFILES['control3414'], 'inputPolicy': 'compiled-generation-set', 'snapshotRevision': 'd'*64}
        value = manifest()
        value.update(profile='synthetic-candidate', snapshotRevision='d'*64,
                     generationSetId='00000000-0000-4000-8000-000000000005')
        for number, claim in enumerate(value['inputs'].values(), 6):
            claim['generation'] = {'receiptId': '00000000-0000-4000-8000-'+str(number).rjust(12, '0'),
                                   'artifactId': 'candidate-'+claim['zipSha256'],
                                   'recordedAt': datetime.now(timezone.utc).isoformat(), 'configRevision': 'd'*64,
                                   'runtimeSha256': candidate['runtimeSha256'], 'operation': 'minify-builtin-candidate-download',
                                   'compilerSnapshotSha256': 'f'*64}
        with patch.dict(PROFILES, {'synthetic-candidate': candidate}):
            self.assertEqual(profile_admission(value), candidate)
            for mutation in ('snapshot', 'set', 'receipt', 'artifact', 'source', 'size', 'compiler-missing', 'compiler-invalid'):
                changed = copy.deepcopy(value)
                if mutation == 'snapshot':
                    changed['snapshotRevision'] = 'e'*64
                elif mutation == 'set':
                    changed['generationSetId'] = 'not-a-uuid'
                elif mutation == 'receipt':
                    del changed['inputs']['on']['generation']
                elif mutation == 'artifact':
                    changed['inputs']['on']['generation']['artifactId'] = 'candidate-'+'0'*64
                elif mutation == 'source':
                    changed['inputs']['off']['generation']['runtimeSha256'] = '0'*64
                elif mutation == 'compiler-missing':
                    del changed['inputs']['on']['generation']['compilerSnapshotSha256']
                elif mutation == 'compiler-invalid':
                    changed['inputs']['off']['generation']['compilerSnapshotSha256'] = 'invalid'
                else:
                    changed['inputs']['off']['zipByteSize'] = True
                with self.subTest(mutation=mutation), self.assertRaises((AssertionError, ValueError)):
                    profile_admission(changed)

    def test_preview2_exact_source_is_disabled_until_fixed_snapshot_review(self):
        candidate = PROFILES['candidate3414Preview2']
        self.assertEqual(candidate['runtimeSha256'], '456b3c37ec74d917254b534143aecfafc1fe4d893f682a1d0516110d843e2ac7')
        self.assertEqual(candidate['componentCount'], 541)
        self.assertIsNone(candidate['snapshotRevision'])
        value = manifest()
        value.update(profile='candidate3414Preview2', runtimeSha256=candidate['runtimeSha256'], snapshotRevision='d'*64,
                     generationSetId='00000000-0000-4000-8000-000000000005')
        with self.assertRaisesRegex(AssertionError, 'INPUT_SNAPSHOT_REVISION'):
            profile_admission(value)

    def test_candidate_effective_snapshot_binds_to_original_manifest_and_role(self):
        raw, claim = off_original()
        candidate = {**PROFILES['control3414'], 'inputPolicy': 'compiled-generation-set', 'snapshotRevision': 'b'*64}
        claim['generation']['compilerSnapshotSha256'] = 'c'*64
        with zipfile.ZipFile(io.BytesIO(raw)) as source:
            members = {n: source.read(n) for n in source.namelist()}
        record = json.loads(members['manifest.json'])
        record['configHash'] = 'c'*64
        members['manifest.json'] = canonical(record)
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
            for name, body in members.items():
                archive.writestr(name, body)
        raw = buffer.getvalue()
        claim.update(zipSha256=sha(raw), zipByteSize=len(raw), manifestSha256=sha(members['manifest.json']))
        claim['generation']['artifactId'] = 'candidate-'+sha(raw)
        for row in claim['files']:
            if row['name'] == 'manifest.json':
                row.update(sha256=sha(members['manifest.json']), byteSize=len(members['manifest.json']))
        # Replace only the synthetic profile for this local pure-reader test.
        with patch.dict(PROFILES, {'control3414': candidate}):
            read_original(raw, claim, 'off')
            swapped = copy.deepcopy(claim)
            swapped['generation']['compilerSnapshotSha256'] = 'd'*64
            with self.assertRaisesRegex(AssertionError, 'COMPILER_SNAPSHOT_MANIFEST'):
                read_original(raw, swapped, 'off')
            missing = copy.deepcopy(claim)
            del missing['generation']['compilerSnapshotSha256']
            with self.assertRaises((AssertionError, ValueError)):
                read_original(raw, missing, 'off')
            wrong_base = copy.deepcopy(claim)
            wrong_base['generation']['configRevision'] = 'e'*64
            with self.assertRaisesRegex(AssertionError, 'GENERATION_COMPILER_SNAPSHOT'):
                read_original(raw, wrong_base, 'off')

    def test_independent_result_reader_rejects_another_profile_run_or_attempt(self):
        data = manifest()
        raw = {'executionProfile': data['profile'], 'manifestKind': data['kind'], 'runId': '123', 'runAttempt': '2'}
        result_identity(raw, data, '123', '2')
        for key, value in {'executionProfile': 'other', 'manifestKind': 'tessera-hosted343-native-inputs',
                           'runId': '456', 'runAttempt': '1'}.items():
            with self.subTest(key=key), self.assertRaisesRegex(AssertionError, 'MAIN_RESULT_RUN_BINDING'):
                result_identity({**raw, key: value}, data, '123', '2')

    def test_stale_or_long_lived_manifest_fails_before_original_execution(self):
        for delta, lifetime in [(timedelta(days=-1), timedelta(hours=1)), (timedelta(), timedelta(hours=73)),
                                (timedelta(hours=1), timedelta(hours=1))]:
            value = manifest()
            created = datetime.now(timezone.utc)+delta
            value['createdAt'], value['expiresAt'] = created.isoformat(), (created+lifetime).isoformat()
            with self.subTest(delta=delta, lifetime=lifetime), tempfile.TemporaryDirectory(dir=ROOT) as folder:
                raw = canonical(value)
                (Path(folder)/'manifest.json').write_bytes(raw)
                with self.assertRaisesRegex(AssertionError, 'INPUT_EXPIRY'):
                    read_inputs(ROOT, folder, sha(raw))


class NativeMatrixTests(unittest.TestCase):
    def test_candidate_adds_two_late_geometry_cases_without_retagging_control(self):
        self.assertEqual(len(cases_for_profile('control3414')),15)
        self.assertEqual(len(cases_for_profile('candidate3414Preview2')),17)
        self.assertEqual(set(cases_for_profile('candidate3414Preview2'))-set(cases_for_profile('control3414')),set(LATE_BRANDING_CASES))
        for name,count in [('control3414',60),('candidate3414Preview2',68)]:
            rows=[{'role':role,'program':program,'case':case} for role in ('on','off') for program in PROGRAMS for case in cases_for_profile(name)]
            self.assertEqual(len(case_matrix({'rows':rows},name)),count)
            with self.assertRaisesRegex(AssertionError,'RESULT_MATRIX'):
                case_matrix({'rows':rows[:-1]},name)
            with self.assertRaisesRegex(AssertionError,'RESULT_MATRIX'):
                case_matrix({'rows':rows[:-1]+[rows[0]]},name)
        with self.assertRaisesRegex(AssertionError,'RESULT_MATRIX'):
            case_matrix({'rows':[{'role':r,'program':p,'case':c} for r in ('on','off') for p in PROGRAMS for c in cases_for_profile('control3414')]},'candidate3414Preview2')

class PublicReceiptTests(unittest.TestCase):
    def fixture(self):
        return {'schemaVersion': 1, 'kind': 'tessera-main3414-native-receipt', 'profile': 'control3414',
                'runId': '1234', 'runAttempt': '1', 'engine': 'chromium', 'manifestSha256': 'a'*64,
                'runtimeSha256': PROFILES['control3414']['runtimeSha256'], 'commit': 'b'*40, 'status': 'pass',
                'requestedCohort': 'dual-mode', 'commandsPlanned': 2, 'commandsAttempted': 2, 'commandsPassed': 2,
                'casesTotal': 60, 'casesPassed': 60, 'casesUnavailable': 0, 'proofSha256': 'c'*64}

    def test_allowlisted_scalar_receipt_keeps_run_attempt_and_profile(self):
        self.assertEqual(safe_receipt(self.fixture()), self.fixture())

    def test_private_fields_relabels_partial_results_and_invalid_run_rejected(self):
        for key, value in {'config': {'private': True}, 'error': '/private/original.zip', 'token': 'private',
                           'kind': 'tessera-hosted343-native-receipt', 'profile': 'other', 'runId': '0',
                           'runAttempt': '01', 'casesPassed': 59, 'commandsPassed': True, 'requestedCohort': 'adx-only'}.items():
            with self.subTest(key=key), self.assertRaises(AssertionError):
                safe_receipt({**self.fixture(), key: value})


def driver():
    spec = importlib.util.spec_from_file_location('main3414_transfer_test', ROOT/'scripts/fetch-main3414-native-inputs.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class TransferTests(unittest.TestCase):
    def environment(self):
        return {'NATIVE_QA_REQUEST_ID': '00000000-0000-4000-8000-000000000001', 'GITHUB_RUN_ID': '123', 'GITHUB_RUN_ATTEMPT': '2',
                'EXPECTED_SHA': 'a'*40, 'NATIVE_QA_MANIFEST_SHA256': 'b'*64, 'GITHUB_SHA': 'a'*40,
                'GITHUB_REF': REF, 'GITHUB_REPOSITORY': REPOSITORY, 'GITHUB_EVENT_NAME': EVENT,
                'GITHUB_WORKFLOW_REF': REPOSITORY+'/'+WORKFLOW+'@'+REF, 'TEST_TRANSFER_SECRET': 'synthetic-transfer-'+'x'*32,
                'GITHUB_TOKEN': 'never-relay-this-github-token'}

    def test_exact_identity_uses_only_existing_transfer_secret(self):
        module = driver()
        with patch.dict(os.environ, self.environment(), clear=True):
            value = module.identity()
        self.assertEqual(value[1:3], ('123', '2'))
        self.assertNotIn('never-relay-this-github-token', value)

    def test_wrong_event_branch_workflow_source_attempt_or_secret_refused(self):
        module = driver()
        for key, value in {'GITHUB_RUN_ATTEMPT': '0', 'GITHUB_RUN_ID': '0001', 'GITHUB_REF': 'refs/heads/main',
                           'GITHUB_EVENT_NAME': 'pull_request', 'GITHUB_WORKFLOW_REF': REPOSITORY+'/other@'+REF,
                           'GITHUB_SHA': 'c'*40, 'TEST_TRANSFER_SECRET': 'small'}.items():
            with self.subTest(key=key), patch.dict(os.environ, {**self.environment(), key: value}, clear=True), self.assertRaises(AssertionError):
                module.identity()

    def test_transfer_cannot_redirect_override_auth_or_choose_another_route(self):
        module = driver()
        with self.assertRaisesRegex(AssertionError, 'PRIVATE_REDIRECT_FORBIDDEN'):
            module.NoRedirect().redirect_request(None, None, None, None, None, None)
        with patch.dict(os.environ, self.environment(), clear=True):
            for path in ('//other.invalid/', '/inputs/on?token=x', '/../../escape', '/other'):
                with self.subTest(path=path), self.assertRaisesRegex(AssertionError, 'PRIVATE_REQUEST_PATH'):
                    module.transfer(path)
            with self.assertRaisesRegex(AssertionError, 'PRIVATE_TRANSFER_HEADERS'):
                module.transfer('/manifest', headers={'Authorization': 'other'})

    def test_transfer_binds_attempt_headers_without_relaying_github_token(self):
        module = driver()
        response = MagicMock()
        response.__enter__.return_value = response
        response.status = 200
        response.geturl.return_value = ORIGIN+'/test-api/main-native-qa/runner/'+self.environment()['NATIVE_QA_REQUEST_ID']+'/manifest'
        response.read.return_value = b'{}'
        opener = MagicMock()
        opener.open.return_value = response
        with patch.dict(os.environ, self.environment(), clear=True), patch.object(module.urllib.request, 'build_opener', return_value=opener):
            self.assertEqual(module.transfer('/manifest'), b'{}')
        request = opener.open.call_args.args[0]
        headers = {key.lower(): value for key, value in request.header_items()}
        self.assertEqual(headers['x-tessera-run-id'], '123')
        self.assertEqual(headers['x-tessera-run-attempt'], '2')
        self.assertEqual(headers['authorization'], 'Bearer '+self.environment()['TEST_TRANSFER_SECRET'])
        self.assertNotIn('never-relay-this-github-token', str(headers))
        self.assertEqual(opener.open.call_args.kwargs, {'timeout': 45})

    def test_failure_process_prints_no_private_exception_or_environment(self):
        env = {**os.environ, **self.environment(), 'GITHUB_REF': 'refs/heads/private-token-sentinel'}
        result = subprocess.run([sys.executable, '-B', str(ROOT/'scripts/fetch-main3414-native-inputs.py'), '--out', '/private/config-sentinel'],
                                env=env, capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, '')
        self.assertEqual(result.stderr, 'PRIVATE_MAIN_TRANSFER_FAILED\n')


class WorkflowAndClosedEnvironmentTests(unittest.TestCase):
    def test_closed_runner_environment_removes_credentials_and_foreign_sessions(self):
        spec = importlib.util.spec_from_file_location('main3414_runner_test', ROOT/'scripts/run-main3414-native.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        value = {'PATH': '/usr/bin', 'HOME': '/owned', 'GITHUB_TOKEN': 'private', 'TEST_TRANSFER_SECRET': 'private',
                 'CLOUDFLARE_API_TOKEN': 'private', 'HTTPS_PROXY': 'foreign', 'DISPLAY': 'foreign',
                 'DBUS_SESSION_BUS_ADDRESS': 'foreign', 'OTHER_SECRET': 'private'}
        self.assertEqual(module.closed_environment(value), {'PATH': '/usr/bin', 'HOME': '/owned', 'PYTHONDONTWRITEBYTECODE': '1'})

    def test_job_uses_existing_transfer_only_and_public_artifact_allowlist(self):
        text = (ROOT/'.github/workflows/test-workspace.yml').read_text()
        job = text.split('  native-main3414:', 1)[1]
        self.assertIn("github.event_name == 'workflow_dispatch'", job)
        self.assertIn("github.ref == '"+REF+"'", job)
        self.assertNotIn('permissions:', job)
        self.assertNotIn('github.token', job)
        self.assertNotIn('GITHUB_TOKEN', job)
        self.assertEqual(job.count('${{ secrets.TESSERA_TEST_DEPLOY_SECRET }}'), 2)
        artifacts = job.split('uses: actions/upload-artifact@', 1)[1]
        self.assertNotIn('private/', artifacts)
        self.assertNotIn('*.json', artifacts)
        for engine in ('chromium', 'firefox', 'webkit'):
            self.assertIn('.generated/native-main3414-public/'+engine+'.json', artifacts)


if __name__ == '__main__':
    unittest.main()
