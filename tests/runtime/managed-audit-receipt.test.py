"""Reject false-green or mixed-source audit receipts; no SDK execution here."""
import copy
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / 'scripts/verify-generation-parity-browser.py'
AUDIT_VERSIONS = {'3353': '3.35.3', '3354': '3.35.4', '336': '3.36.0', '3361': '3.36.1'}
namespace = {'__file__': str(SCRIPT), '__name__': 'audit_receipt_checks'}
argv = sys.argv
try:
    sys.argv = [str(SCRIPT)]
    exec(SCRIPT.read_text().split('if args.qualify_full:')[0], namespace)
finally:
    sys.argv = argv


class AuditReceiptTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.releases = {row['version']: row for row in json.loads((ROOT / 'worker/runtime/runtime-releases.json').read_text())}
        cls.fixtures = {}
        for suffix in AUDIT_VERSIONS:
            folder = Path(os.environ.get('MANAGED_AUDIT_' + suffix, ROOT / ('.generated/managed-audit-' + suffix)))
            for status, name in [(False, 'audit.json'), (True, 'status.json')]:
                path = folder / name
                if status and not path.exists():
                    path = folder / 'status-audit.json'
                assert path.is_file(), 'Run the registered native and actual React audit first: ' + str(path)
                cls.fixtures[(suffix, status)] = (path, json.loads(path.read_text()))

    def verify(self, suffix, status, receipt, alter_file=False):
        original, _ = self.fixtures[(suffix, status)]
        with tempfile.TemporaryDirectory(prefix='managed-audit-receipt-') as directory:
            folder = Path(directory)
            for item in original.parent.iterdir():
                if item.name != original.name:
                    (folder / item.name).symlink_to(item.resolve(), target_is_directory=item.is_dir())
            path = folder / original.name
            path.write_text(json.dumps(receipt))
            if alter_file:
                sdk = folder / 'prebid.js'
                sdk.unlink()
                sdk.write_bytes(b'altered synthetic SDK bytes')
            version = AUDIT_VERSIONS[suffix]
            return namespace['require_managed_audit'](path, version, self.releases[version], status=status)

    def test_complete_executed_baseline_and_correction_are_distinct(self):
        for (suffix, status), (_, receipt) in self.fixtures.items():
            with self.subTest(suffix=suffix, status=status):
                result = self.verify(suffix, status, receipt)
                self.assertEqual(result['baselineAccepted'], suffix == '3353')
                self.assertEqual(result['correctedAcceptance'], suffix in ('3354', '336', '3361'))

    def test_incomplete_failed_and_falsely_relabelled_matrices_are_rejected(self):
        for (suffix, status), (_, original) in self.fixtures.items():
            for mutation in ['missing', 'duplicate', 'unexpected-failure', 'classification', 'registered', 'source', 'runner']:
                with self.subTest(suffix=suffix, status=status, mutation=mutation):
                    receipt = copy.deepcopy(original)
                    if mutation == 'missing': receipt['cases'].pop()
                    elif mutation == 'duplicate': receipt['cases'][-1] = copy.deepcopy(receipt['cases'][0])
                    elif mutation == 'unexpected-failure': receipt['cases'][0]['checks'].append({'label': 'unexpected regression', 'passed': False}); receipt['assertions'] += 1
                    elif mutation == 'classification': receipt['correctedAcceptance'] = not receipt['correctedAcceptance']
                    elif mutation == 'registered': receipt['registered'] = False
                    elif mutation == 'source': receipt['source']['codeSha256'] = '0' * 64
                    elif mutation == 'runner': receipt['runnerSha256'] = '0' * 64
                    with self.assertRaises(AssertionError): self.verify(suffix, status, receipt)

    def test_altered_fixture_bytes_are_rejected(self):
        for (suffix, status), (_, receipt) in self.fixtures.items():
            with self.subTest(suffix=suffix, status=status):
                with self.assertRaises(AssertionError): self.verify(suffix, status, receipt, alter_file=True)

    def test_audit_and_status_receipts_cannot_be_substituted(self):
        for suffix in AUDIT_VERSIONS:
            with self.subTest(suffix=suffix):
                with self.assertRaises(AssertionError): self.verify(suffix, False, self.fixtures[(suffix, True)][1])


if __name__ == '__main__': unittest.main()
