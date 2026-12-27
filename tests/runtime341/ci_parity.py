"""Fixed compiled341 obligations; never a substitute for native acceptance."""
EXPECTED_KEYS = frozenset(f'html341-{mode}-{takeover}/{route}/3.41.0'
    for mode in ['gam','prebid'] for takeover in ['none','interval-0','interval-5']
    for route in ['saved-package','candidate-bundle'])


def bind_pending_dual_html(handoffs, registry, artifacts, source_sha256, entries):
    rows = [row for row in handoffs if row['runtimeVersion'] == '3.41.0']
    compiled = [row for row in entries if row['version'] == '3.41.0']
    assert len(rows) == len(artifacts) == len(compiled) == 12
    assert {row['dir'] for row in rows} == {row['key'] for row in artifacts} == EXPECTED_KEYS
    assert {row['dir'] for row in compiled} == EXPECTED_KEYS
    release = next(row for row in registry if row['id'] == 'ad-runtime-3.41.0' and row['version'] == '3.41.0')
    assert source_sha256 == release['codeSha256']
    by_key = {row['key']:row for row in artifacts}
    by_directory = {row['dir']:row for row in compiled}
    for row in rows:
        artifact, execution = by_key[row['dir']], row['dualHtmlExecution']
        assert row['runtimeSha256'] == source_sha256 == artifact['runtimeSha256'] and row['identicalToDirect'] is True
        assert row['execution'] == 'not-executed-in-legacy-mock' and row['passed'] is None
        assert artifact['mode'] == execution['mode'] and artifact['sourceKind'] == execution['sourceKind']
        assert artifact['originalSnapshotSha256'] == execution['originalSnapshotSha256']
        assert artifact['effectiveConfigSha256'] == execution['effectiveConfigSha256']
        original = by_directory[row['dir']]
        assert original['dualHtmlCase'] is True and original['identical'] is True
        assert original['dualHtmlExecution'] == execution and row['programs'] == ['ads.js','ads.min.js']
        assert original['files'] == {name:pin['sha256'] for name,pin in artifact['files'].items()}, 'Compiled341 package bytes differ from attested originals'
        assert {name:original['files'][name] for name in row['programs']} == artifact['programHashes']
    return [{'runtimeVersion':'3.41.0','runtimeSha256':source_sha256,'variants':12,
        'compiledDirectParity':True,'execution':'not-executed-in-legacy-mock',
        'qualified':False,'fullAcceptance':False,
        'reason':'Exact public native216 and private whole18 release qualification are separate mandatory gates.'}]
