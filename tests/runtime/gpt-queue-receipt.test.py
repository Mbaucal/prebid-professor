"""Mutation checks for the CI receipt gate only; these do not execute ad SDKs."""
import ast
import copy
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
tree = ast.parse((ROOT / 'scripts/verify-generation-parity-browser.py').read_text())
namespace = {'ast': ast, 'json': json, 'hashlib': hashlib, 'root': ROOT}
functions = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in ['required_cases', 'require_native_queue']]
exec(compile(ast.Module(body=functions, type_ignores=[]), '<receipt gate>', 'exec'), namespace)


class ReceiptMutations(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / 'gpt-queue.json'
        sdk = b'unit-only receipt file; no executable SDK qualification'
        sdk_hash = hashlib.sha256(sdk).hexdigest()
        namespace['NATIVE_SHA256'] = sdk_hash
        (self.path.parent / 'prebid.js').write_bytes(sdk)
        self.version, self.digest = '3.35.2', 'registered-unit-source'
        source = {'codeSha256': self.digest, 'components': []}
        registration = {key: {'version': self.version, 'codeSha256': self.digest} for key in ['descriptor', 'release']}
        gpt = json.loads((ROOT / 'vendor/gpt/m202611120201/manifest.json').read_text())
        self.manifest = {'registered': True, 'candidateDirty': False, 'runtimeVersion': self.version, 'source': source, 'registration': registration, 'gpt': gpt, 'files': {'prebid.js': sdk_hash}}
        self.write_manifest()
        runner = ROOT / 'scripts/verify-managed-gpt-queue-qa.py'
        names = namespace['required_cases'](runner)
        rows = [{'case': name, 'demand': demand, 'program': program, 'passed': True, 'networkPassThrough': 0, 'errors': [], 'checks': [{'passed': True}]} for name in names for demand in ['gam', 'prebid'] for program in ['ads.js', 'ads.min.js']]
        self.receipt = {'kind': 'independent-managed-gpt-queue-qa', 'passed': True, 'mode': 'fixed', 'registered': True, 'networkPassThrough': 0, 'productionReady': False, 'runtimeVersion': self.version, 'fixtureManifestSha256': self.manifest_hash, 'source': source, 'registration': registration, 'prebidSha256': sdk_hash, 'gpt': gpt, 'fixtureFiles': self.manifest['files'], 'runnerSha256': hashlib.sha256(runner.read_bytes()).hexdigest(), 'tcfFixtureSourceSha256': hashlib.sha256((ROOT / 'scripts/verify-managed-adversarial.py').read_bytes()).hexdigest(), 'distinctScenarios': 8, 'demands': ['gam', 'prebid'], 'programs': 2, 'executions': 32, 'expectedExecutions': 32, 'cases': rows, 'assertions': 32}

    def write_manifest(self):
        data = json.dumps(self.manifest).encode()
        (self.path.parent / 'manifest.json').write_bytes(data)
        self.manifest_hash = hashlib.sha256(data).hexdigest()

    def verify(self, receipt):
        self.path.write_text(json.dumps(receipt))
        return namespace['require_native_queue'](self.path, self.version, self.digest)

    def test_complete_metadata_is_accepted(self):
        self.assertEqual(self.verify(self.receipt)['executions'], 32)

    def test_partial_duplicate_and_failed_matrices_are_rejected(self):
        for mutation in ['partial', 'duplicate', 'failed', 'missing-demand']:
            with self.subTest(mutation=mutation):
                receipt = copy.deepcopy(self.receipt)
                if mutation == 'partial': receipt['cases'].pop()
                elif mutation == 'duplicate': receipt['cases'][-1] = copy.deepcopy(receipt['cases'][0])
                elif mutation == 'failed': receipt['cases'][0]['checks'][0]['passed'] = False
                else: receipt['demands'] = ['prebid']
                with self.assertRaises(AssertionError): self.verify(receipt)

    def test_historical_baseline_and_wrong_source_are_rejected(self):
        for mutation in ['baseline', 'unregistered', 'old-runtime', 'old-source', 'runner', 'tcf']:
            with self.subTest(mutation=mutation):
                receipt = copy.deepcopy(self.receipt)
                if mutation == 'baseline': receipt['mode'] = 'baseline'
                elif mutation == 'unregistered': receipt['registered'] = False
                elif mutation == 'old-runtime': receipt['runtimeVersion'] = '3.35.1'
                elif mutation == 'old-source': receipt['source']['codeSha256'] = 'old-source'
                elif mutation == 'runner': receipt['runnerSha256'] = 'wrong-runner'
                else: receipt['tcfFixtureSourceSha256'] = 'wrong-tcf'
                with self.assertRaises(AssertionError): self.verify(receipt)

    def test_altered_fixture_bytes_are_rejected(self):
        (self.path.parent / 'prebid.js').write_bytes(b'altered')
        with self.assertRaises(AssertionError): self.verify(self.receipt)


if __name__ == '__main__': unittest.main()
