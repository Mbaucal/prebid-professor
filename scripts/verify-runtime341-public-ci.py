#!/usr/bin/env python3
"""Exact public compiled341 CI transport/collection; whole18 release stays separate."""
import argparse
import hashlib
import json
import os
from pathlib import Path,PurePosixPath
import re
import shutil
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
BASE=ROOT/'.generated/runtime341-ci'
COMMIT=re.compile(r'^[a-f0-9]{40}$')
HASH=re.compile(r'^[a-f0-9]{64}$')
ENGINES=('chromium','firefox','webkit')
COMPILED='.generated/runtime341-ci-compiled'
SEAL='.generated/runtime341-ci-seal.json'
PREPARED=('.generated/runtime-3401-manifest.mjs','.generated/runtime-341-manifest.mjs','.generated/reference391.mjs')
PRODUCERS=('scripts/verify-runtime341-public-ci.py','scripts/verify-generation-parity-browser.py',
           'scripts/verify-dist-generation-parity.mjs','.github/workflows/runtime341-native-tabs.yml')
sha=lambda data:hashlib.sha256(data).hexdigest()


def require(value,message):
    if not value:raise AssertionError(message)


def git(root,*args):
    return subprocess.check_output(['git',*args],cwd=root)


def ordinary(path):
    path=Path(path);require(path.is_file() and not path.is_symlink(),'Not an ordinary CI input: '+str(path))
    return path.read_bytes()


def write_new(path,data):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('xb')as stream:stream.write(data)


def serialized(value):return (json.dumps(value,indent=2)+'\n').encode()


def inner_source(head):
    require(isinstance(head,str)and COMMIT.fullmatch(head),'Exact public CI source HEAD required')
    require(git(ROOT,'rev-parse','HEAD').decode().strip()==head,'Public CI checkout differs from caller HEAD')
    inner=BASE/'source'/head
    require(inner.resolve()==inner,'Public source path has a symlink alias')
    if not inner.exists():
        inner.parent.mkdir(parents=True,exist_ok=True)
        subprocess.run(['git','worktree','add','--detach',str(inner),head],cwd=ROOT,check=True)
    assert_source_root(inner,head)
    return inner


def assert_source_root(inner,head):
    require(isinstance(head,str)and COMMIT.fullmatch(head)and inner.resolve()==inner and not inner.is_symlink()and
            Path(git(inner,'rev-parse','--show-toplevel').decode().strip()).resolve()==inner,
            'Public CI needs its genuine head-specific Git worktree')
    require(git(inner,'rev-parse','HEAD').decode().strip()==head and not git(inner,'status','--porcelain','--untracked-files=normal').strip(),
            'Public CI source changed')


def imports(inner):
    sys.path.insert(0,str(inner/'tests/runtime341'))
    import artifact_attestation as attestation
    import native_qualification as native
    from ci_parity import EXPECTED_KEYS,bind_pending_dual_html
    require(Path(attestation.__file__).resolve()==inner/'tests/runtime341/artifact_attestation.py' and
            Path(native.__file__).resolve()==inner/'tests/runtime341/native_qualification.py','Foreign public CI helper import')
    return attestation,native,EXPECTED_KEYS,bind_pending_dual_html


def attest_public(inner,head,runtime):
    attestation,native,expected,bind=imports(inner)
    require(HASH.fullmatch(runtime),'Exact registered runtime hash required')
    inputs=attestation.attest_fixtures(inner/COMPILED/'runtime341-native-fixtures.json')
    source=inputs['source']
    require(source['sourceRoot']==str(inner)and source['sourceHead']==head and source['runtimeSha256']==runtime and
            source['componentCount']==455,'Public CI original source differs')
    artifacts=inputs['artifacts']
    require(len(artifacts)==12 and {a['key']for a in artifacts}==expected,'Fixed12 compiled originals required')
    for artifact in artifacts:
        require(set(artifact['requiredCases'])==attestation.BASE_CASES,'Public CI parity case inventory differs')
        sdk=artifact['sdk']
        require((sdk is not None and sdk.label=='feature1134' and sdk.private_reference is False)if artifact['mode']['effectivePrebid']else sdk is None,
                'Public CI never adopts a private or managed SDK')
    report=json.loads(ordinary(inner/COMPILED/'browser-results.json'))
    manifest=json.loads(ordinary(inner/COMPILED/'manifest.json'))
    require(report['passed']is True and report['legacyMockPassed']is True and report['fullyQualified']is False and
            manifest['passed']is True and manifest['outbound']==0,'Focused compilation handoff is not successful/pending')
    bind(report['handedOff'],json.loads(ordinary(inner/'worker/runtime/runtime-releases.json')),
         [attestation.public_artifact(a)for a in artifacts],runtime,manifest['entries'])
    return inputs


def producer_pins(inner,head):
    pins={name:sha(ordinary(inner/name))for name in PRODUCERS}
    for name,digest in pins.items():require(sha(git(inner,'show',head+':'+name))==digest,'Uncommitted CI producer: '+name)
    return pins


def allowed_file(name):
    if not isinstance(name,str)or '\0'in name:return False
    p=PurePosixPath(name)
    return isinstance(name,str)and bool(name)and not p.is_absolute()and '..'not in p.parts and '\\'not in name and (
        name.startswith(COMPILED+'/')or name==SEAL or name in PREPARED)


def transported(payload,name):
    require(allowed_file(name),'Unsafe public transport member')
    # Keep hidden source directories out of the artifact transport hierarchy.
    # The index still records the original exact .generated relative path.
    return payload/'files'/name[len('.generated/'):]


def output_values(**values):
    path=os.environ.get('GITHUB_OUTPUT')
    if path:
        with open(path,'a')as stream:
            for name,value in values.items():
                require('\n'not in str(value)and '\r'not in str(value),'Invalid GitHub output')
                stream.write(name+'='+str(value)+'\n')


def prepare_commands(python):
    return [['node','scripts/bootstrap-toolchain.mjs'],['node','scripts/isolated-toolchain.mjs','build'],
              ['node','scripts/prepare-test-workspace.mjs'],
              ['node','--experimental-strip-types','--experimental-loader','./tests/support/ts-extension-loader.mjs',
               'scripts/verify-dist-generation-parity.mjs',COMPILED,'--versions','3.41.0'],
              [python,'-B','scripts/verify-generation-parity-browser.py',COMPILED],
              [python,'-B','scripts/seal-runtime341-native.py','--out',SEAL]]


def prepare(head,runtime,payload):
    require(isinstance(runtime,str)and HASH.fullmatch(runtime),'Exact registered runtime hash required')
    inner=inner_source(head);require(not payload.exists(),'Do not overwrite original public CI inputs')
    commands=prepare_commands(sys.executable)
    for command in commands:subprocess.run(command,cwd=inner,check=True)
    inputs=attest_public(inner,head,runtime);attestation,native,expected,_=imports(inner)
    seal,seal_ref=native._seal({'path':str(inner/SEAL),'sha256':sha(ordinary(inner/SEAL))},inner)
    require(seal['sourceRoot']==str(inner)and seal['sourceHead']==head,'Pre-run source seal differs')
    paths=sorted(p for p in (inner/COMPILED).rglob('*')if p.is_file())+[inner/SEAL]+[inner/name for name in PREPARED]
    files={}
    for path in paths:
        name=path.relative_to(inner).as_posix();require(allowed_file(name),'Unexpected public producer input')
        data=ordinary(path);files[name]={'sha256':sha(data),'bytes':len(data)};write_new(transported(payload,name),data)
    index={'schemaVersion':1,'kind':'runtime341-public-compiled-originals','sourceHead':head,'sourceRoot':str(inner),
           'runtimeSha256':runtime,'requiredKeys':sorted(expected),'fixturesSha256':inputs['fixturesSha256'],
           'sealSha256':seal_ref['sha256'],'producerFiles':producer_pins(inner,head),'commands':commands,'files':files,
           'runtime341Qualified':False,'fullAcceptance':False}
    raw=serialized(index);write_new(payload/'index.json',raw)
    output_values(index_sha256=sha(raw),source_root=inner)
    print(json.dumps({'sourceRoot':str(inner),'indexSha256':sha(raw),'compiledOriginals':12,'fullAcceptance':False}))


def validate_index(index,head,runtime,inner):
    require(set(index)=={'schemaVersion','kind','sourceHead','sourceRoot','runtimeSha256','requiredKeys','fixturesSha256',
            'sealSha256','producerFiles','commands','files','runtime341Qualified','fullAcceptance'},'Unknown public input index fields')
    require(type(index['schemaVersion'])is int and index['schemaVersion']==1 and index['kind']=='runtime341-public-compiled-originals'and
            index['sourceHead']==head and index['sourceRoot']==str(inner)and index['runtimeSha256']==runtime and
            index['runtime341Qualified']is False and index['fullAcceptance']is False,'Foreign public input source/scope')
    _,_,expected,_=imports(inner)
    require(index['requiredKeys']==sorted(expected)and HASH.fullmatch(index['fixturesSha256'])and HASH.fullmatch(index['sealSha256']),
            'Public input fixed inventory or proof pins differ')
    require(index['producerFiles']==producer_pins(inner,head),'Public producer source witness differs')
    commands=index['commands']
    require(isinstance(commands,list)and len(commands)==6 and isinstance(commands[4],list)and commands[4]and
            isinstance(commands[4][0],str)and Path(commands[4][0]).is_absolute()and
            commands==prepare_commands(commands[4][0]),'Public producer sequence differs')
    files=index['files'];require(isinstance(files,dict)and files,'Public input file inventory missing')
    require(SEAL in files and all(name in files for name in PREPARED)and
            all(allowed_file(name)and set(pin)=={'sha256','bytes'}and HASH.fullmatch(pin['sha256'])and
                type(pin['bytes'])is int and pin['bytes']>=0 for name,pin in files.items()),'Unsafe or incomplete public input files')


def hydrate_index(inner,head,runtime,payload,index_sha):
    """Hydrate only pinned data into the already genuine recorded source root.

    Post-CI callers use this function from that new-HEAD worktree, preserving an
    immutable older outer checkout. No source path, HEAD or receipt is rewritten.
    """
    assert_source_root(inner,head);require(HASH.fullmatch(index_sha),'Caller-pinned producer index required')
    require(payload.is_dir()and not payload.is_symlink(),'Public payload directory is not ordinary')
    raw=ordinary(payload/'index.json');require(sha(raw)==index_sha,'Public index checksum differs')
    index=json.loads(raw);validate_index(index,head,runtime,inner)
    actual={'.generated/'+p.relative_to(payload/'files').as_posix()for p in (payload/'files').rglob('*')if p.is_file()}
    require(actual==set(index['files']),'Public input payload has missing/extra files')
    for name,pin in index['files'].items():
        data=ordinary(transported(payload,name));require(sha(data)==pin['sha256']and len(data)==pin['bytes'],'Public input bytes differ: '+name)
        target=inner/name
        require(target.resolve().is_relative_to(inner),'Public input target escaped its genuine worktree')
        if target.exists():require(ordinary(target)==data,'Existing public input differs: '+name)
        else:write_new(target,data)
    inputs=attest_public(inner,head,runtime);_,native,_,_=imports(inner)
    require(inputs['fixturesSha256']==index['fixturesSha256'],'Restored original manifest differs')
    seal,_=native._seal({'path':str(inner/SEAL),'sha256':index['sealSha256']},inner)
    require(seal['sourceRoot']==str(inner)and seal['sourceHead']==head,'Restored pre-run seal differs')
    return inner,index,inputs


def restore(head,runtime,payload,index_sha):
    return hydrate_index(inner_source(head),head,runtime,payload,index_sha)


def collect(head,runtime,payload,index_sha,engine,out):
    require(engine in ENGINES and not out.exists(),'Choose a fresh known public engine output')
    inner,index,_=restore(head,runtime,payload,index_sha);native_out=inner/'.generated/runtime341-ci-native'/engine
    require(not native_out.exists(),'Do not overwrite native observations')
    command=[sys.executable,'-B',str(inner/'scripts/verify-runtime341-native.py'),'--fixtures',str(inner/COMPILED/'runtime341-native-fixtures.json'),
             '--harness-seal',str(inner/SEAL),'--engine',engine,'--output',str(native_out)]
    process=subprocess.run(command,cwd=inner)
    out.mkdir(parents=True)
    if native_out.exists():
        for path in native_out.rglob('*'):
            if path.is_file():write_new(out/path.relative_to(native_out),ordinary(path))
    write_new(out/'public-ci-process.json',serialized({'kind':'runtime341-public-ci-process','sourceHead':head,'sourceRoot':str(inner),
        'runtimeSha256':runtime,'producerIndexSha256':index_sha,'sealSha256':index['sealSha256'],'engine':engine,
        'command':command,'processExitCode':process.returncode,'runtime341Qualified':False,'fullAcceptance':False}))
    require(process.returncode==0,'Public native engine failed; original failure retained')


def engine_refs(values,head,runtime,index_sha,index):
    require(len(values)==3,'All three public native engines are required')
    refs=[];engines=set();paths=set()
    for value in values:
        engine,separator,directory=value.partition('=');require(separator and engine in ENGINES and engine not in engines,'Duplicate/unknown public engine')
        path=Path(directory).resolve();require(path not in paths,'Public engine directory reused');engines.add(engine);paths.add(path)
        require(not (path/'preparation-failure.json').exists(),'Public engine retained a preparation failure')
        process=json.loads(ordinary(path/'public-ci-process.json'))
        require(process['kind']=='runtime341-public-ci-process'and process['sourceHead']==head and process['sourceRoot']==index['sourceRoot']and
                process['runtimeSha256']==runtime and process['producerIndexSha256']==index_sha and
                process['sealSha256']==index['sealSha256']and process['engine']==engine and
                type(process['processExitCode'])is int and process['processExitCode']==0 and
                process['runtime341Qualified']is False and process['fullAcceptance']is False,'Public native process witness differs')
        source=Path(index['sourceRoot'])
        require(isinstance(process.get('command'),list)and len(process['command'])==11 and
                isinstance(process['command'][0],str)and process['command'][0]and
                process['command'][1:]==['-B',str(source/'scripts/verify-runtime341-native.py'),'--fixtures',str(source/COMPILED/'runtime341-native-fixtures.json'),
                 '--harness-seal',str(source/SEAL),'--engine',engine,'--output',str(source/'.generated/runtime341-ci-native'/engine)],
                'Public native entry/arguments differ')
        raw=ordinary(path/'native-engine.json');receipt=json.loads(raw)
        require(receipt.get('engine')==engine and receipt.get('completed')is True and
                type(receipt.get('processExitCode'))is int and receipt['processExitCode']==0 and
                receipt.get('status')=='PASS'and receipt.get('total')==receipt.get('passed')==72 and
                len(receipt.get('cases',[]))==72,'Public native process is incomplete')
        refs.append({'engine':engine,'path':str(path/'native-engine.json'),'sha256':sha(raw)})
    require(engines==set(ENGINES),'Missing public engine')
    return refs


def hydrate_engines(values,inner):
    """Restore raw engine artifacts to their original head-specific output paths."""
    require(len(values)==3,'All three public native artifacts are required')
    seen=set();paths=set();restored=[]
    for value in values:
        engine,separator,directory=value.partition('=')
        require(separator and engine in ENGINES and engine not in seen,'Duplicate/unknown public engine artifact')
        source=Path(directory).resolve();require(source not in paths and source.is_dir(),'Engine artifact missing/reused')
        seen.add(engine);paths.add(source);target=inner/'.generated/runtime341-ci-native'/engine
        require(target.resolve().is_relative_to(inner),'Engine artifact escaped current genuine source')
        for path in source.rglob('*'):
            if not path.is_file():continue
            relative=path.relative_to(source);destination=target/relative
            require(destination.resolve().is_relative_to(target),'Unsafe engine artifact member')
            data=ordinary(path)
            if destination.exists():require(ordinary(destination)==data,'Existing raw engine evidence differs')
            else:write_new(destination,data)
        restored.append(engine+'='+str(target))
    require(seen==set(ENGINES),'Public engine artifact coverage differs')
    return restored


def aggregate(head,runtime,payload,index_sha,values):
    inner,index,inputs=restore(head,runtime,payload,index_sha);_,native,expected,_=imports(inner)
    refs=engine_refs(hydrate_engines(values,inner),head,runtime,index_sha,index)
    directory=inner/'.generated/runtime341-ci-native'
    report={'schemaVersion':1,'kind':'runtime341-native-acceptance','status':'PASS','runtime341Qualified':True,
            'source':native.source_identity(inputs),'fixturesSha256':inputs['fixturesSha256'],
            'harnessSeal':{'path':str(inner/SEAL),'sha256':index['sealSha256']},'engines':refs}
    candidate=directory/'aggregation-inputs.json';write_new(candidate,serialized(report))
    # Header success is not acceptance: this recomputes every source, package,
    # process, seal, isolation and native216 row predicate from original bytes.
    proof=native.qualify_runtime341(inner/COMPILED/'runtime341-native-fixtures.json',candidate,expected)
    require(proof['coverage']['total']==216 and proof['scope']=='parity-minimum'and proof['fullAcceptance']is False,
            'Public CI must remain the exact216 minimum, never whole release')
    accepted=directory/'qualification.json';write_new(accepted,ordinary(candidate))
    write_new(directory/'qualification-proof.json',serialized(proof))
    write_new(directory/'producer-index.json',ordinary(payload/'index.json'))
    for path in directory.glob('*.json'):write_new(BASE/'qualification-output'/path.name,ordinary(path))
    output_values(source_root=inner,summary=accepted)
    print(json.dumps({'status':'PASS','scope':'parity-minimum','nativeCases':216,'fullAcceptance':False,'sourceRoot':str(inner)}))


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('mode',choices=['prepare','collect','aggregate'])
    p.add_argument('--head',required=True);p.add_argument('--runtime-sha256',required=True);p.add_argument('--payload',type=Path,required=True)
    p.add_argument('--index-sha256');p.add_argument('--engine',choices=ENGINES);p.add_argument('--out',type=Path)
    p.add_argument('--engine-dir',action='append',default=[]);a=p.parse_args()
    if a.mode=='prepare':prepare(a.head,a.runtime_sha256,a.payload.resolve())
    elif a.mode=='collect':
        require(a.index_sha256 and a.engine and a.out,'Collection requires exact producer pin, engine and new output')
        fresh_output=not a.out.resolve().exists()
        try:collect(a.head,a.runtime_sha256,a.payload.resolve(),a.index_sha256,a.engine,a.out.resolve())
        except Exception as error:
            if fresh_output:
                write_new(a.out.resolve()/'preparation-failure.json',serialized({'kind':'public341-collection-refused',
                    'sourceHead':a.head,'engine':a.engine,'error':str(error),'runtime341Qualified':False,'fullAcceptance':False}))
            raise
    else:
        require(a.index_sha256,'Aggregation requires the caller-pinned producer index')
        try:aggregate(a.head,a.runtime_sha256,a.payload.resolve(),a.index_sha256,a.engine_dir)
        except Exception as error:
            directory=BASE/'source'/a.head/'.generated/runtime341-ci-native'
            for path in directory.glob('*.json'):
                target=BASE/'qualification-output'/path.name
                if not target.exists():write_new(target,ordinary(path))
            write_new(BASE/'qualification-output/failure.json',serialized({'kind':'public341-aggregation-refused',
                'sourceHead':a.head,'error':str(error),'runtime341Qualified':False,'fullAcceptance':False}))
            raise


if __name__=='__main__':main()
