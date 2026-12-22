"""Constructed committed-entry/namespace guard controls, no browser qualification."""
import copy
import subprocess
import tempfile
import unittest
from pathlib import Path

from artifact_attestation import AttestationError
from bounded_qualification import _file_pin,_offline_isolation
from test_startup_qualification import sample


class BoundedEnvelopeBoundaries(unittest.TestCase):
    def test_offline_child_requires_fresh_stable_namespace_and_unchanged_parent(self):
        parent={'networkNamespace':'net:[1]','userNamespace':'user:[2]'}
        receipt={'parentIsolation':{'before':parent,'after':copy.deepcopy(parent),'unchanged':True},
                 'networkIsolation':{'before':sample(),'after':sample(),'loopbackEnabled':None}}
        self.assertFalse(_offline_isolation(receipt,loopback_up=False)['loopbackUp'])
        for mutation in [lambda r:r['parentIsolation']['before'].pop('networkNamespace'),
                         lambda r:r['networkIsolation']['after'].update(userNamespace='user:[99]'),
                         lambda r:r['networkIsolation'].update(loopbackEnabled=sample(True)),
                         lambda r:r['networkIsolation']['before'].update(networkNamespace='net:[1]')]:
            controlled=copy.deepcopy(receipt);mutation(controlled)
            with self.assertRaises(AttestationError):_offline_isolation(controlled,loopback_up=False)

    def test_an_uncommitted_or_later_changed_driver_cannot_adopt_a_recorded_pin(self):
        with tempfile.TemporaryDirectory()as directory:
            root=Path(directory);file=root/'entry.py';file.write_text('print("retained original")\n')
            def git(*args):return subprocess.check_output(['git','-C',directory,*args],stderr=subprocess.PIPE)
            git('init','-q');git('add','entry.py')
            git('-c','user.name=Bounded QA','-c','user.email=bounded@example.invalid','commit','-qm','controlled witness')
            commit=git('rev-parse','HEAD').decode().strip()
            pin=_file_pin(root,'entry.py',commit);self.assertEqual(pin['commit'],commit)
            file.write_text('print("changed after capture")\n')
            with self.assertRaisesRegex(AttestationError,'differs'):_file_pin(root,'entry.py',commit)


if __name__=='__main__':unittest.main()
