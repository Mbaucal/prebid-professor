"""Executable whole-version341 gate over validator-owned raw-evidence readers.

Input descriptions never supply acceptance booleans, coverage requirements or
executable module names. Missing acquisition/CI evidence remains a closed gate.
"""
import json
import subprocess
import sys
from pathlib import Path

from artifact_attestation import (AttestationError,attest_fixtures,check,exact,git,parsed,read_file,record,schema_one,sha256,valid_hash)
from native_qualification import source_identity,harness_files

# module, function, positional input names (None injects the expected code pin),
# optional/required keyword names, minimum independently recomputed native cases.
READERS={
 'parity':('native_qualification','qualify_runtime341',('fixtures_path','report_path','expected_artifact_keys'),('private_reference_zip',),(),216),
 'refresh':('native_qualification','qualify_runtime341_refresh_core',('fixtures_path','report_path','expected_artifact_keys'),('private_reference_zip',),(),42),
 'sticky':('sticky_qualification','qualify_runtime341_sticky',('fixtures_path','summary_path',None),('driver_commit','private_reference_zip'),('driver_commit',),24),
 'cache-baseline':('cache_qualification','qualify_runtime341_cache_baseline',('fixtures_path','engine_refs',None),('helper_root','helper_head','driver_root','entry_commit','module_commit'),('helper_root','helper_head','driver_root','entry_commit','module_commit'),24),
 'cache-context':('cache_qualification','qualify_runtime341_cache_contexts',('fixtures_path','engine_refs',None),('helper_root','helper_head','driver_root','entry_root','entry_commit','module_commit'),('helper_root','helper_head','driver_root','entry_root','entry_commit','module_commit'),12),
 'identity':('identity_qualification','qualify_runtime341_identity',('epoch_summary_path','binding_summary_path',None),('helpers_root','fixtures_path','crossed_fixtures_path','modern_execution'),('helpers_root','fixtures_path','crossed_fixtures_path'),24),
 'consent':('consent_qualification','qualify_runtime341_consent',('fixtures_path','engine_refs',None),('driver_root','driver_commit','helper_root','helper_head'),('driver_root','driver_commit','helper_root','helper_head'),54),
 'sdk-startup':('startup_qualification','qualify_runtime341_startup',('fixtures_path','engine_refs','artifact_key',None),('harness_root','harness_head','private_reference_zip'),('harness_root','harness_head'),24),
 'sdk-ownership':('sdk_ownership_qualification','qualify_runtime341_sdk_ownership',('fixtures_path','engine_refs',None),('helper_root','helper_head','driver_root','entry_commit','module_commit'),('helper_root','helper_head','driver_root','entry_commit','module_commit'),12),
 'ab':('ab_qualification','qualify_runtime341_ab',('bundle_fixture_paths','engine_refs',None),('harness_root','harness_head','private_reference_zip'),('harness_root','harness_head'),120),
 'policy':('policy_qualification','qualify_runtime341_policy',('fixtures_path','engine_refs',None),('helper_root','helper_head','driver_root','entry_commit','module_commit'),('helper_root','helper_head','driver_root','entry_commit','module_commit'),48),
 'formats':('formats_qualification','qualify_runtime341_formats',('fixtures_path','engine_refs',None),('harness_root','harness_head'),('harness_root','harness_head'),54),
 'revenue-on':('revenue_qualification','qualify_runtime341_revenue',('fixture_paths','engine_refs',None),('harness_root','harness_head','helper_root','helper_head','original_manifest_layout'),('harness_root','harness_head','helper_root','helper_head'),30),
 'revenue-off':('revenue_qualification','qualify_runtime341_revenue_off',('fixture_paths','engine_refs',None),('harness_root','harness_head','helper_root','helper_head'),('harness_root','harness_head','helper_root','helper_head'),18),
 'publisher-compatibility':('compatibility_qualification','qualify_runtime341_compatibility',('fixtures_path','engine_refs',None),('harness_root','harness_head','helper_root','helper_head'),('harness_root','harness_head','helper_root','helper_head'),48),
 'native-visibility':('visibility_qualification','qualify_runtime341_visibility',('fixture_groups',None),('baseline_proof_path',),('baseline_proof_path',),48),
 'persistence':('platform_persistence_qualification','qualify_runtime341_persistence',('receipt_path',None),(),(),0),
 # This distinct reader must attest hosted acquisition and exact original ZIPs;
 # originalSnapshot-backed local candidate/persistence evidence is no substitute.
 'hosted-test':('hosted_qualification','qualify_runtime341_hosted',('acquisition_index_path',None),('expected_test_origin','expected_test_deployment_commit','native_reports','helper_root','helper_head','runner_root','runner_commit'),('expected_test_origin','expected_test_deployment_commit','native_reports','helper_root','helper_head','runner_root','runner_commit'),36),
}


def _execute_reader(module_name,function_name,description,positional,optional,runtime_sha):
    # Historical independent readers deliberately require their own frozen
    # neutral imports. Each runs in a fresh read-only Python process, so another
    # reader cannot contaminate its sys.modules or weaken that witness check.
    path=Path(__file__).resolve().parent/(module_name+'.py')
    raw=read_file(path);before=sha256(raw)
    helper=(description.get('helpers_root')or description.get('helper_root'))if module_name in ['identity_qualification','consent_qualification','policy_qualification']else None
    payload={'module':module_name,'function':function_name,'path':str(path),'sha256':before,'helper':helper,
             'args':[runtime_sha if key is None else description[key]for key in positional],
             'kwargs':{key:description[key]for key in optional if key in description}}
    code=r"""import json,sys,types,hashlib
from pathlib import Path
p=json.load(sys.stdin);path=Path(p['path']);raw=path.read_bytes()
assert hashlib.sha256(raw).hexdigest()==p['sha256'],'Independent reader changed before loading'
sys.path.insert(0,str(path.parent))
if p['helper']:sys.path.insert(0,str(Path(p['helper'])/'tests/runtime341'))
m=types.ModuleType(p['module']);m.__file__=str(path);sys.modules[p['module']]=m
try:
 exec(compile(raw,str(path),'exec'),m.__dict__)
 value=getattr(m,p['function'])(*p['args'],**p['kwargs'])
 assert hashlib.sha256(path.read_bytes()).hexdigest()==p['sha256'],'Independent reader changed during execution'
 print(json.dumps({'result':value},allow_nan=False))
except Exception as error:
 print(json.dumps({'error':type(error).__name__+': '+str(error)}));sys.exit(1)
"""
    process=subprocess.run([sys.executable,'-c',code],input=json.dumps(payload),text=True,capture_output=True)
    check(sha256(read_file(path))==before,'Independent checker source changed while reading '+module_name)
    try:output=json.loads(process.stdout)
    except (ValueError,TypeError)as error:raise AttestationError('Independent reader did not return one raw-evidence result: '+process.stderr[-2000:])from error
    check(process.returncode==0 and 'error'not in output,'Independent raw reader refused '+module_name+': '+str(output.get('error')))
    return output.get('result'),before


def _read_cohort(name,description,runtime_sha):
    module_name,function_name,positional,optional,required,minimum=READERS[name]
    description=record(description,'Raw inputs for '+name)
    names={key for key in positional if key is not None};allowed=names|set(optional)
    check(names|set(required)<=set(description)and set(description)<=allowed,
          'Unknown or incomplete raw checker arguments for '+name)
    result,before=_execute_reader(module_name,function_name,description,positional,optional,runtime_sha)
    result=record(result,'Independently recomputed '+name)
    check(result.get('status')=='PASS','Independent raw cohort did not qualify: '+name)
    source=result.get('source',{})
    actual=source.get('runtimeSha256',result.get('runtimeSha256'))
    check(actual==runtime_sha,'Independent cohort is bound to a different runtime: '+name)
    if source:
        check(source.get('runtimeId')=='ad-runtime-3.41.0'and source.get('version')=='3.41.0','Independent cohort names another runtime family/version: '+name)
    coverage=result.get('coverage')
    if isinstance(coverage,dict):total,rows=coverage.get('total',0),coverage.get('rows',[])
    elif isinstance(coverage,list):total,rows=result.get('total'),coverage
    elif name=='ab':total,rows=result.get('total'),None
    else:total,rows=result.get('total',result.get('qualified',0)),result.get('cases',[])
    if name=='identity' and isinstance(description.get('modern_execution'),dict) and description['modern_execution'].get('kind')=='first-refresh-native-identity-28':
        check(result.get('kind')=='runtime341-first-refresh-material-identity-qualification','Wrong distinct fixed28 identity reader result')
        minimum=28
    check(type(total)is int and (total>=minimum if name=='hosted-test'else total==minimum),'Independent native coverage is incomplete for '+name)
    if minimum and name!='ab':
        check(isinstance(rows,list)and len(rows)==total,'Independent native case proof rows are incomplete: '+name)
        for row in rows:
            binding=row.get('binding')
            if binding is not None:check(binding.get('runtimeSha256')==runtime_sha,'Native row changed code pins across cohorts')
    if name=='ab':
        processes=result.get('engines');check(isinstance(processes,list)and len(processes)==9 and
            {(row.get('engine'),row.get('weight'))for row in processes}=={(engine,weight)for engine in ['chromium','firefox','webkit']for weight in [0,50,100]}and
            all(type(row.get('cases'))is int and row['cases']=={0:10,50:16,100:14}[row['weight']]for row in processes)and
            sum(row['cases']for row in processes)==total,'Independent A/B process coverage is incomplete')
    if name=='parity':
        expected={f'html341-{mode}-{takeover}/{route}/3.41.0'for mode in ['gam','prebid']
                  for takeover in ['none','interval-0','interval-5']for route in ['saved-package','candidate-bundle']}
        check({row.get('key')for row in result.get('artifacts',[])}==expected,
              'Whole release requires original compiled saved/candidate × ON/OFF × all three TakeOver projections')
    return result,{'module':module_name,'function':function_name,'sha256':before,'nativeCases':total}


def assess_runtime341_release(release_inputs_path,expected_runtime_sha256,expected_source_head=None):
    """Return reviewable unmet inputs; only complete raw recomputation can pass."""
    check(valid_hash(expected_runtime_sha256),'Expected whole-version runtime pin is invalid')
    path=Path(release_inputs_path).resolve();raw=read_file(path)
    inputs=record(parsed(raw,'Whole-version raw inputs'),'Whole-version raw inputs')
    exact(inputs,['schemaVersion','kind','primaryFixturesPath','cohorts'],'Whole-version input envelope')
    check(schema_one(inputs.get('schemaVersion'))and inputs.get('kind')=='runtime341-release-inputs','Whole-version raw input schema differs')
    primary=attest_fixtures(inputs['primaryFixturesPath']);identity=source_identity(primary)
    check(identity['runtimeId']=='ad-runtime-3.41.0'and identity['version']=='3.41.0'and identity['runtimeSha256']==expected_runtime_sha256 and
          (expected_source_head is None or identity['sourceHead']==expected_source_head),'Primary registered source differs from intended release')
    cohorts=record(inputs['cohorts'],'Whole-version mandatory raw cohorts');check(set(cohorts)<=set(READERS),'Unknown cohort cannot add its own acceptance rule')
    proofs={};checkers={};unmet=[]
    for name in READERS:
        if cohorts.get(name)is None:
            unmet.append({'cohort':name,'reason':'Raw acquisition/execution input has not been supplied'});continue
        try:proofs[name],checkers[name]=_read_cohort(name,cohorts[name],expected_runtime_sha256)
        except (AssertionError,ImportError,AttributeError,KeyError,TypeError,ValueError,OSError)as error:
            unmet.append({'cohort':name,'reason':str(error)})
    complete=not unmet and set(proofs)==set(READERS)
    return {'schemaVersion':1,'kind':'runtime341-release-qualification','status':'PASS'if complete else'BLOCKED',
            'scope':'whole-version-original-native-and-hosted-test','runtime341Qualified':False,'fullAcceptance':False,'nativeEvidenceComplete':complete,
            'source':identity,'inputs':{'path':str(path),'sha256':sha256(raw),'primaryFixturesSha256':primary['fixturesSha256']},
            'mandatoryCohorts':list(READERS),'unmet':unmet,'checkers':checkers,'cohorts':proofs,
            'coverage':{'total':sum(value['nativeCases']for value in checkers.values()),'cohorts':len(proofs)},
            'limits':['Qualification covers exact pinned originals and controlled demand; no live bidder revenue, production activation or automatic publisher migration is claimed.']}


def _qualification_witness():
    root=Path(__file__).resolve().parents[2];head=git(root,'rev-parse','HEAD').decode().strip();files=harness_files(root)
    for name,digest in files.items():
        check(sha256(git(root,'show',head+':'+name))==digest,'Commit exact independent release gate source before qualification: '+name)
    return {'sourceRoot':str(root),'sourceHead':head,'files':files}


def qualify_runtime341_release(release_inputs_path,expected_runtime_sha256,expected_source_head=None):
    before=_qualification_witness()
    result=assess_runtime341_release(release_inputs_path,expected_runtime_sha256,expected_source_head)
    check(result['nativeEvidenceComplete']is True,'Whole-version evidence is incomplete: '+'; '.join(value['cohort']+': '+value['reason']for value in result['unmet']))
    after=_qualification_witness()
    check(before==after,'Independent whole-gate HEAD or committed closure changed during assessment')
    for name,witness in result['checkers'].items():
        relative='tests/runtime341/'+witness['module']+'.py'
        check(before['files'].get(relative)==witness['sha256'],
              'Executed independent checker differs from complete committed qualification witness: '+name)
    check(sha256(read_file(result['inputs']['path']))==result['inputs']['sha256'],'Whole-version raw inputs changed during assessment')
    result.update(qualificationWitness=before,runtime341Qualified=True,fullAcceptance=True)
    return result
