"""Independent reader for pre-committed bounded native execution envelopes."""
from pathlib import Path

from artifact_attestation import COMMIT,check,exact,git,parsed,public_artifact,read_file,record,same,schema_one,sha256
from native_assets import load_gpt
from native_qualification import ENGINES,MAX_EVIDENCE_BYTES,NAMESPACE,harness_files,source_identity
from startup_qualification import _network_sample


def _file_pin(root,relative,commit):
    root=Path(root).resolve();check(isinstance(commit,str)and COMMIT.fullmatch(commit),'Choose a reviewed full driver/entry commit')
    digest=sha256(git(root,'show',commit+':'+relative))
    check(sha256(read_file(root/relative))==digest,'Current bounded native code differs from reviewed committed bytes: '+relative)
    return {'root':str(root),'path':relative,'commit':commit,'sha256':digest}


def _offline_isolation(receipt,*,loopback_up):
    parent=record(receipt.get('parentIsolation'),'Bounded native parent namespace')
    check(parent.get('unchanged')is True and same(parent.get('before'),parent.get('after')),
          'Bounded native execution changed its parent namespace/network')
    parent_before=record(parent.get('before'),'Original parent namespace')
    network=record(receipt.get('networkIsolation'),'Bounded native private namespace')
    samples=[_network_sample(network.get('before'),False)]
    if loopback_up:samples.append(_network_sample(network.get('loopbackEnabled'),True))
    else:check(network.get('loopbackEnabled')is None,'Non-HTTP bounded native case enabled loopback')
    samples.append(_network_sample(network.get('after'),loopback_up))
    for name,prefix in [('networkNamespace','net:['),('userNamespace','user:[')]:
        original=parent_before.get(name)
        check(isinstance(original,str)and NAMESPACE.fullmatch(original)and original.startswith(prefix),
              'Actual parent kernel namespace identity is missing')
        child=samples[0].get(name)
        check(isinstance(child,str)and NAMESPACE.fullmatch(child)and child.startswith(prefix)and child!=original and
              all(sample.get(name)==child for sample in samples),'Bounded native browser did not retain a distinct fresh namespace')
    return {'parentUnchanged':True,'loopbackUp':loopback_up,'networkNamespace':samples[0]['networkNamespace'],
            'userNamespace':samples[0]['userNamespace']}


def read_bounded_receipt(reference,inputs,mode,*,helper_root,helper_head,driver_root,entry_commit,module_path,module_commit,entry_root=None):
    """Caller chooses reviewed code witnesses; receipt cannot adopt its own pin."""
    exact(reference,['engine','path','sha256'],'Bounded native receipt reference');engine=reference['engine']
    check(engine in ENGINES,'Unknown bounded native browser engine')
    path=Path(reference['path']).resolve();raw=read_file(path,expected=reference['sha256'],maximum=MAX_EVIDENCE_BYTES)
    receipt=record(parsed(raw,'Committed bounded native receipt'),'Bounded native receipt')
    check(schema_one(receipt.get('schemaVersion'))and receipt.get('kind')=='runtime341-committed-bounded-native-observations'and
          receipt.get('mode')==mode and receipt.get('status')=='PASS'and receipt.get('completed')is True and
          type(receipt.get('processExitCode'))is int and receipt['processExitCode']==0 and
          receipt.get('runtime341Qualified')is False and receipt.get('fullAcceptance')is False and receipt.get('engine')==engine,
          'Bounded native process did not complete the selected cohort')
    check(same(receipt.get('source'),source_identity(inputs))and receipt.get('fixturesSha256')==inputs['fixturesSha256'],
          'Bounded native source/original input differs')
    artifact_key=receipt.get('artifact',{}).get('key');artifact=next((row for row in inputs['artifacts']if row['key']==artifact_key),None)
    check(artifact is not None and same(receipt['artifact'],public_artifact(artifact)),'Bounded native artifact proof differs')
    entry=_file_pin(entry_root or driver_root,'scripts/verify-runtime341-bounded-native.py',entry_commit)
    module=_file_pin(driver_root,module_path,module_commit)
    root=Path(helper_root).resolve();check(COMMIT.fullmatch(helper_head)and git(root,'rev-parse','HEAD').decode().strip()==helper_head,
                                         'Bounded native helper HEAD differs')
    helpers=harness_files(root)
    # This frozen helper's declared closure predates the CLI glob. Its unused
    # standalone HTTP CLI was not imported by the bounded entry; the actual
    # artifact_http module and every Python/JS dependency remain mandatory.
    if helper_head=='712da89b8799a275b74e1f058133c70769445f39':
        helpers.pop('scripts/verify-runtime341-artifact-http.py',None)
    for name,digest in helpers.items():
        check(sha256(git(root,'show',helper_head+':'+name))==digest,'Bounded native helper is not its committed witness: '+name)
        check(sha256(read_file(path.parent/'harness-snapshot/helpers'/name))==digest,'Execution-time bounded native helper snapshot differs')
    expected={'entry':entry,'module':module,'helperWitness':{'root':str(root),'head':helper_head,'files':helpers}}
    check(same(receipt.get('executionInputs'),expected),'Bounded native entry/module/helper pre-execution witness differs')
    for name,pin in [('entry.py',entry),('module.py',module)]:
        check(sha256(read_file(path.parent/'harness-snapshot'/name))==pin['sha256'],'Bounded native executed entry/module snapshot differs')
    isolation=_offline_isolation(receipt,loopback_up=mode=='sdk-ownership')
    rows=receipt.get('cases');check(isinstance(rows,list)and rows and type(receipt.get('total'))is int and
          type(receipt.get('passed'))is int and receipt['total']==receipt['passed']==len(rows),
          'Bounded native process is incomplete')
    assets,pin=load_gpt(root)
    for row in rows:
        check(isinstance(row.get('browserVersion'),str)and row['browserVersion']==receipt.get('browserVersion'),
              'Bounded native browser version differs')
        check(same(row.get('gptPin'),pin),'Actual bounded native GPT pin differs')
        gpt=[value for value in row.get('resources',[])if value.get('kind')=='gpt']
        check(gpt and all(value.get('url')in assets and value.get('sha256')==sha256(assets[value['url']])and
              value.get('byteSize')==len(assets[value['url']])for value in gpt),'Actual bounded GPT resource bytes differ')
    return receipt,artifact,{'engine':engine,'path':str(path),'sha256':sha256(raw),'executionInputs':expected,'isolation':isolation}
