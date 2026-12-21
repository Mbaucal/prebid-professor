"""Constructed negative ledger controls, never native execution evidence."""
import copy
import unittest

from artifact_attestation import AttestationError
from native_qualification import case_binding
from refresh_scenarios import RefreshGeometryScenario,revenue_cycles


def controlled_row(primary_extra=0,peer_extra=0,primary_cycles=1):
    artifact={'key':'negative-ledger-control','runtimeSha256':'a'*64,'sourceKind':'builtin-runtime-candidate',
      'mode':{'schemaVersion':1,'requestedPrebid':False,'effectivePrebid':False,'projection':'gam-only','inactiveFormats':[]},
      'effectiveConfigSha256':'b'*64,'originalSnapshotSha256':'c'*64,'sdkSha256':None,
      'programHashes':{'ads.js':'d'*64,'ads.min.js':'e'*64},'inactiveOnly':False,'coreInventoryNamespace':'publisher-dom',
      'logicalBindings':{key:{'code':key,'domId':'outer-'+key,'gamPath':'/123/site/'+key}for key in ['Primary','Peer']},
      'roles':{'primaryLogicalId':'Primary','peerLogicalId':'Peer'}}
    slots={key:{'nativeId':'N-'+key,'path':'/123/site/'+key,'ancestorIds':['N-'+key,'outer-'+key]}
           for key in ['Primary','Peer']}
    def state(sequence,cycles):
        return {'gamCalls':[{'returned':True,'error':None,'slots':[slots[key]],'context':{}}for key in sequence],
                'gptEvents':[{'type':'slotRequested','slot':slots[key]}for key in sequence]+
                            [{'type':'slotRenderEnded','empty':False,'slot':slots[key]}for key in sequence],
                'calls':[],'auctions':[],'responses':[],'errors':[],
                'runtime':{'revenue':{'positions':[{'id':'outer-Primary','cycles':cycles},
                                                   {'id':'outer-Peer','cycles':sequence.count('Peer')}]}}}
    initial=state(['Primary','Peer'],1)
    sequence=['Primary','Peer']+['Primary']*primary_extra+['Peer']*peer_extra
    final=state(sequence,primary_cycles)
    row={'schemaVersion':1,'kind':'runtime341-native-case','engine':'chromium','passed':True,'runId':'constructed-negative-only',
         'program':'ads.js','case':'refresh-before-auction-hidden','binding':case_binding(artifact,'ads.js'),
         'errors':[],'checks':[{'passed':True}],
         'resources':[{'kind':'wrapper','sha256':'d'*64}],
         'wire':[{'idEncoding':'gpt-dom-id-utf16-prefix-30','pathEncoding':'literal',
                  'entries':[{'wireId':'N-'+key,'wirePath':'/123/site/'+key}]}for key in sequence],
         'state':final,'checkpoints':{'initial':{'state':copy.deepcopy(initial)}},
         'actions':[{'logicalId':'Primary','nativeId':'N-Primary','before':{'width':600},'after':{'width':0}}]}
    return row,artifact


class RefreshLedgerBoundaries(unittest.TestCase):
    def test_cancelled_primary_actual_handoff_fails_even_when_peer_continues(self):
        row,artifact=controlled_row(primary_extra=1,peer_extra=1)
        with self.assertRaisesRegex(AttestationError,'Cancelled primary sent GAM'):
            RefreshGeometryScenario(row['case']).validate(row,artifact,'chromium')

    def test_negative_primary_without_a_healthy_peer_positive_fails(self):
        row,artifact=controlled_row()
        with self.assertRaisesRegex(AttestationError,'healthy eligible peer'):
            RefreshGeometryScenario(row['case']).validate(row,artifact,'chromium')

    def test_no_primary_handoff_does_not_excuse_incremented_committed_accounting(self):
        row,artifact=controlled_row(peer_extra=1,primary_cycles=2)
        with self.assertRaisesRegex(AttestationError,'committed cycle accounting'):
            RefreshGeometryScenario(row['case']).validate(row,artifact,'chromium')

    def test_cycle_oracle_uses_the_actual_core_namespace_when_names_cross(self):
        row,artifact=controlled_row()
        artifact['logicalBindings']['Primary']['domId']='Peer'
        artifact['coreInventoryNamespace']='logical'
        state={'runtime':{'revenue':{'positions':[{'id':'Primary','cycles':1},{'id':'Peer','cycles':2}]}}}
        self.assertEqual(revenue_cycles(state,'Primary',artifact),1)


if __name__=='__main__':unittest.main()
