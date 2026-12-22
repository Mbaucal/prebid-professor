"""CI scope/mutation controls only; no native browser or SDK execution."""
import ast,copy,json,subprocess,sys,types,unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'tests/runtime341'))
from ci_parity import EXPECTED_KEYS,bind_pending_dual_html


def facts():
    pin='a'*64;registry=[{'id':'ad-runtime-3.41.0','version':'3.41.0','codeSha256':pin}]
    artifacts=[];handoffs=[];entries=[]
    for key in sorted(EXPECTED_KEYS):
        mode={'effectivePrebid':'-prebid-'in key};programs={'ads.js':'b'*64,'ads.min.js':'c'*64}
        execution={'runtimeSha256':pin,'mode':mode,'sourceKind':'unit-original',
                   'originalSnapshotSha256':'d'*64,'effectiveConfigSha256':'e'*64}
        files={**programs,'config.json':'f'*64}
        if mode['effectivePrebid']:files['prebid.js']='9'*64
        artifacts.append({'key':key,**execution,'files':{name:{'sha256':value,'byteSize':1}for name,value in files.items()},'programHashes':programs})
        handoffs.append({'dir':key,'runtimeVersion':'3.41.0','runtimeSha256':pin,'identicalToDirect':True,
                         'dualHtmlExecution':copy.deepcopy(execution),'programs':['ads.js','ads.min.js'],
                         'execution':'not-executed-in-legacy-mock','passed':None})
        entries.append({'dir':key,'version':'3.41.0','dualHtmlCase':True,'identical':True,
                        'dualHtmlExecution':copy.deepcopy(execution),'files':copy.deepcopy(files)})
    return handoffs,registry,artifacts,pin,entries


class RetainedScope(unittest.TestCase):
    def test_complete_attested_facts_only_record_pending(self):
        pending=bind_pending_dual_html(*facts())
        self.assertEqual(len(pending),1)
        self.assertIs(pending[0]['fullAcceptance'],False)
        self.assertIs(pending[0]['qualified'],False)
        self.assertEqual(pending[0]['variants'],12)

    def test_missing_duplicate_foreign_and_retagged_handoffs_rejected(self):
        for mutation in ['missing','duplicate','unknown','source','mode','snapshot','config','sdk-program','sdk','metadata-file','claimed-native','one-program']:
            with self.subTest(mutation=mutation),self.assertRaises((AssertionError,KeyError)):
                h,r,a,p,e=copy.deepcopy(facts())
                if mutation=='missing':h.pop()
                elif mutation=='duplicate':h[-1]=copy.deepcopy(h[0])
                elif mutation=='unknown':h[0]['dir']='foreign'
                elif mutation=='source':h[0]['runtimeSha256']='0'*64
                elif mutation=='mode':h[0]['dualHtmlExecution']['mode']['effectivePrebid']=not h[0]['dualHtmlExecution']['mode']['effectivePrebid']
                elif mutation=='snapshot':h[0]['dualHtmlExecution']['originalSnapshotSha256']='0'*64
                elif mutation=='config':h[0]['dualHtmlExecution']['effectiveConfigSha256']='0'*64
                elif mutation=='sdk-program':e[0]['files']['ads.min.js']='0'*64
                elif mutation=='sdk':next(row for row in e if 'prebid.js'in row['files'])['files']['prebid.js']='0'*64
                elif mutation=='metadata-file':e[0]['files']['config.json']='0'*64
                elif mutation=='claimed-native':h[0]['passed']=True
                else:h[0]['programs']=['ads.js']
                bind_pending_dual_html(h,r,a,p,e)

    def test_strict_default_still_requires_native_and_raw_whole18(self):
        tree=ast.parse((ROOT/'scripts/verify-generation-parity-browser.py').read_text())
        node=next(n for n in tree.body if isinstance(n,ast.FunctionDef)and n.name=='qualify_dual_html_handoffs')
        h,r,a,p,e=facts();minimum={'source':{'runtimeSha256':p,'sourceHead':'a'*40},'fullAcceptance':False,'artifacts':a}
        module=types.ModuleType('native_qualification');calls=[]
        def missing_min(*args):calls.append('minimum');raise FileNotFoundError('missing native summary')
        def minimum_ok(*args):calls.append('minimum');return minimum
        def missing_whole(*args):calls.append('whole18');raise FileNotFoundError('missing raw whole18 inputs')
        module.qualify_runtime341=missing_min;module.qualify_runtime341_release=missing_whole
        ns={'sys':sys,'root':ROOT,'output':ROOT/'.generated/unit-only','args':SimpleNamespace(native_341_summary='missing',native_341_release='missing')}
        exec(compile(ast.Module(body=[node],type_ignores=[]),'<strict dual>','exec'),ns)
        with patch.dict(sys.modules,{'native_qualification':module}):
            with self.assertRaisesRegex(FileNotFoundError,'native summary'):ns['qualify_dual_html_handoffs'](h,r)
            module.qualify_runtime341=minimum_ok
            with self.assertRaisesRegex(FileNotFoundError,'raw whole18'):ns['qualify_dual_html_handoffs'](h,r)
            module.qualify_runtime341_release=lambda *args:{'status':'PASS','fullAcceptance':True,'source':{'runtimeSha256':p,'sourceHead':'b'*40}}
            with self.assertRaises(AssertionError):ns['qualify_dual_html_handoffs'](h,r)
        self.assertEqual(calls,['minimum','minimum','whole18','minimum'])

    def test_cli_scopes_are_mutually_exclusive_before_any_browser(self):
        result=subprocess.run([sys.executable,'-B',str(ROOT/'scripts/verify-generation-parity-browser.py'),
                               '--qualify-full','--qualify-retained-ci'],capture_output=True,text=True)
        self.assertEqual(result.returncode,2)
        self.assertIn('not allowed with argument',result.stderr)


if __name__=='__main__':unittest.main()
