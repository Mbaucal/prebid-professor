"""Pure provider/codec controls, separate from native browser qualification."""
import json
import subprocess
import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from tcf import ACCEPT_SHA, REJECT_SHA, provider_source


def exercise(source, body):
    code = "import vm from 'node:vm';const box={};box.window=box;vm.createContext(box);vm.runInContext("+json.dumps(source)+",box);"+body
    result = subprocess.run(['node', '--input-type=module'], input=code, text=True, capture_output=True, check=False)
    if result.returncode:
        raise AssertionError('TCF provider control failed: '+result.stderr)
    return json.loads(result.stdout)


class ProviderTests(unittest.TestCase):
    def test_exact_previously_independently_decoded_native_tcf_vectors(self):
        self.assertEqual(ACCEPT_SHA, 'd9230f2daaeec4a237faa0cdd0755d51d10e509121e18d83334c965eb713d6d8')
        self.assertEqual(REJECT_SHA, '04e62d264919026bd73de8a9ba36a159b27f18a403eafcabde83ace7cb3af2de')

    def test_faithful_stub_queues_and_replays_through_real_distinct_listeners(self):
        value = exercise(provider_source(), """
          let old=[],fresh=[],ping;
          box.__tcfapi=box.__hostedStubTcf;
          box.__tcfapi('ping',2,(value,ok)=>{ping={value,ok}});
          box.__tcfapi('addEventListener',2,(value,ok)=>old.push({value,ok}));
          if(old.length)throw Error('Stub manufactured a callback');
          box.__hostedInstallReal(true);
          box.__tcfapi('addEventListener',2,(value,ok)=>fresh.push({value,ok}));
          const ids=[old[0].value.listenerId,fresh[0].value.listenerId];
          box.__qa341SetConsent(false);box.__qa341SetConsent(true);
          console.log(JSON.stringify({ping,ids,oldCount:old.length,freshCount:fresh.length,
            oldTc:old[0].value.tcString,freshTc:fresh[0].value.tcString,oldOk:old[0].ok,freshOk:fresh[0].ok}));
        """)
        self.assertEqual(value['ping'], {'value': {'cmpLoaded': False, 'cmpStatus': 'stub', 'apiVersion': '2.2'}, 'ok': True})
        self.assertNotEqual(*value['ids'])
        self.assertEqual(value['oldCount'], 3)
        self.assertEqual(value['freshCount'], 3)
        self.assertEqual(value['oldTc'], value['freshTc'])
        self.assertTrue(value['oldOk'] and value['freshOk'])

    def test_no_replay_leaves_old_queue_unobserved(self):
        value = exercise(provider_source(), """
          let old=0,current=0;box.__tcfapi=box.__hostedStubTcf;
          box.__tcfapi('addEventListener',2,()=>old++);box.__hostedInstallReal(false);
          box.__tcfapi('addEventListener',2,()=>current++);
          console.log(JSON.stringify({old,current}));
        """)
        self.assertEqual(value, {'old': 0, 'current': 1})

    def test_completed_denial_and_outside_scope_are_separate(self):
        value = exercise(provider_source(), """
          let final;box.__tcfapi('addEventListener',2,value=>{final=value});box.__hostedSetDenied();
          console.log(JSON.stringify({gdpr:final.gdprApplies,tc:!!final.tcString,event:final.eventStatus,
            purpose:final.purpose.consents['1'],vendor:final.vendor.consents['755']}));
        """)
        self.assertEqual(value, {'gdpr': True, 'tc': True, 'event': 'useractioncomplete', 'purpose': False, 'vendor': False})
        value = exercise(provider_source(True), """
          let states=[];box.__tcfapi('addEventListener',2,value=>states.push({gdpr:value.gdprApplies,tc:value.tcString}));
          box.__qa341SetConsent(true);console.log(JSON.stringify(states));
        """)
        self.assertEqual(value, [{'gdpr': True, 'tc': ''}, {'gdpr': False, 'tc': ''}])


if __name__ == '__main__':
    unittest.main()
