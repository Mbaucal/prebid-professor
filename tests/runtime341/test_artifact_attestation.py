"""Controlled artifact-reader boundaries; these fixtures never claim native QA."""
import base64
import copy
import hashlib
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from artifact_attestation import (AttestationError, BASE_CASES, BASE_FILES, SDK_FILES, DESCRIPTOR_KEYS,
                                attest_artifact, attest_fixtures, descriptor_pin,
                                public_artifact, sha256, snapshot_serialization,
                                attest_registry_history, git, BASELINE_COMMIT,
                                LATER_CATALOG_COMMIT, LATER_3412_CATALOG_COMMIT)
from native_assets import load_sdk

ROOT = Path(__file__).resolve().parents[2]


class HistoricalCatalogControls(unittest.TestCase):
    def setUp(self):
        self.previous = json.loads(git(ROOT, 'show', BASELINE_COMMIT + ':worker/runtime/runtime-releases.json'))
        self.approved = json.loads(git(ROOT, 'show', LATER_CATALOG_COMMIT + ':worker/runtime/runtime-releases.json'))
        self.current = json.loads(git(ROOT, 'show', LATER_3412_CATALOG_COMMIT + ':worker/runtime/runtime-releases.json'))

    def test_old_catalog_and_exact_separate_successor_are_admitted(self):
        old = [row for row in self.approved if row['id'] != 'ad-runtime-3.41.1']
        attest_registry_history(ROOT, old, self.previous)
        attest_registry_history(ROOT, self.approved, self.previous)

    def test_exact_3412_catalog_coexists_without_qualifying_another_runtime(self):
        self.assertEqual(len(self.approved), 59)
        self.assertEqual(len(self.current), 60)
        self.assertEqual([row for row in self.current if row['id'] != 'ad-runtime-3.41.2'], self.approved)
        entry = next(row for row in self.current if row['id'] == 'ad-runtime-3.41.2')
        self.assertEqual(entry['sourceCommit'], '30c0e8bce9f7663974da62c2c9ecf1d5ceb3d697')
        self.assertEqual(entry['codeSha256'], 'a37c7575f64472ab5ad9bc1cf8efd5b3610415ce42a0ade68b704024d78155ef')
        self.assertIsNone(attest_registry_history(ROOT, self.current, self.previous))

    def test_3412_coexistence_refuses_changed_missing_reordered_or_extra_records(self):
        def reject(edit):
            candidate = copy.deepcopy(self.current)
            edit(candidate)
            with self.assertRaises(AttestationError):
                attest_registry_history(ROOT, candidate, self.previous)
        index = next(i for i, row in enumerate(self.current) if row['id'] == 'ad-runtime-3.41.2')
        for old_index in range(len(self.current)):
            if old_index != index:
                with self.subTest(historicalIndex=old_index):
                    reject(lambda rows: rows[old_index].update(sourceCommit='0' * 40))
        reject(lambda rows: rows.pop(-1))
        reject(lambda rows: rows.reverse())
        reject(lambda rows: rows[index].update(sourceCommit='13f9e52442b647bcd8a5401cf3454b68e638889f'))
        reject(lambda rows: rows[index].update(codeSha256='0' * 64))
        reject(lambda rows: rows[index].update(version='3.41.3'))
        reject(lambda rows: rows[index].update(channel='stable'))
        reject(lambda rows: rows[index].update(extra='unreviewed'))
        reject(lambda rows: rows.append(copy.deepcopy(rows[index])))
        reject(lambda rows: rows.append({'id':'ad-runtime-3.41.3'}))

    def test_3412_catalog_allowance_does_not_expand_frozen_341_descriptor_identity(self):
        entry = next(row for row in self.current if row['id'] == 'ad-runtime-3.41.2')
        descriptor = {key: entry[key] for key in ['id', 'version', 'codeSha256', 'configSchemaVersion', 'channel', 'capabilities']}
        with self.assertRaisesRegex(AttestationError, 'exact registered HTML341 descriptor'):
            descriptor_pin(descriptor)

    def test_exact_preview4_catalog_row_requires_the_reviewed_preview4_history(self):
        registry = json.loads((ROOT / 'worker/runtime/runtime-releases.json').read_text())
        self.assertEqual(registry[0]['id'], 'ad-runtime-3.41.4-preview.4')
        self.assertEqual(registry[0]['sourceCommit'], '367ecdee8fca6e35c45247ee786e19646b37c362')
        self.assertEqual(registry[0]['codeSha256'], '2e797e772b4d5f0077119a91a0fa408a534dc956353baa81079ef11340a786ba')
        self.assertEqual(len(registry), 65)
        attest_registry_history(ROOT, registry, self.previous)
        descriptor = {key: registry[0][key] for key in DESCRIPTOR_KEYS}
        with self.assertRaisesRegex(AttestationError, 'exact registered HTML341 descriptor'):
            descriptor_pin(descriptor)
        def reject(edit):
            candidate = copy.deepcopy(registry)
            edit(candidate)
            with self.assertRaises(AttestationError):
                attest_registry_history(ROOT, candidate, self.previous)
        for edit in [lambda rows: rows[0].update(title='Universal HTML 3.41.4 Preview4'),
                     lambda rows: rows[0].update(sourceCommit='0' * 40),
                     lambda rows: rows[0].update(capabilities=rows[0]['capabilities'][:-1]),
                     lambda rows: rows.pop(1),
                     lambda rows: rows.insert(1, rows.pop(0)),
                     lambda rows: rows.append(copy.deepcopy(rows[0]))]:
            reject(edit)

    def test_exact_preview2_catalog_coexistence_retains_every_old_record(self):
        registry = json.loads((ROOT / 'worker/runtime/runtime-releases.json').read_text())[1:]
        self.assertEqual(len(registry), 64)
        self.assertEqual(registry[1]['id'], 'ad-runtime-3.41.4-preview.2')
        self.assertEqual(registry[1]['sourceCommit'], '7ad7144085731c3da3783cfaebf1884d9b697e30')
        self.assertEqual(registry[1]['codeSha256'], '523d0a0d01a49df0679157499da773780fb17d416393e77b6ba6958db149169a')
        self.assertEqual(registry[4:], self.current)
        attest_registry_history(ROOT, registry, self.previous)
        attest_registry_history(ROOT, registry[1:], self.previous)
        attest_registry_history(ROOT, registry[2:], self.previous)
        descriptor = {key: registry[1][key] for key in DESCRIPTOR_KEYS}
        with self.assertRaisesRegex(AttestationError, 'exact registered HTML341 descriptor'):
            descriptor_pin(descriptor)

    def test_exact_preview3_catalog_row_requires_the_reviewed_preview2_history(self):
        registry = json.loads((ROOT / 'worker/runtime/runtime-releases.json').read_text())[1:]
        self.assertEqual(registry[0]['id'], 'ad-runtime-3.41.4-preview.3')
        self.assertEqual(registry[0]['sourceCommit'], 'f2cf41469a16f248d5a96d66dfa05c61a7b78481')
        self.assertEqual(registry[0]['codeSha256'], 'baf7b1723f8b736c0f5dacd7357975b4204eb0c218e0cbfdb8397b1ed2420c8a')
        descriptor = {key: registry[0][key] for key in DESCRIPTOR_KEYS}
        with self.assertRaisesRegex(AttestationError, 'exact registered HTML341 descriptor'):
            descriptor_pin(descriptor)
        def reject(edit):
            candidate = copy.deepcopy(registry)
            edit(candidate)
            with self.assertRaises(AttestationError):
                attest_registry_history(ROOT, candidate, self.previous)
        for edit in [lambda rows: rows[0].update(title='Universal HTML 3.41.4 Preview3'),
                     lambda rows: rows[0].update(sourceCommit='0' * 40),
                     lambda rows: rows[0].update(capabilities=rows[0]['capabilities'][:-1]),
                     lambda rows: rows.pop(1),
                     lambda rows: rows.insert(1, rows.pop(0)),
                     lambda rows: rows.append(copy.deepcopy(rows[0]))]:
            reject(edit)

    def test_preview2_coexistence_cannot_rewrite_or_qualify_other_releases(self):
        registry = json.loads((ROOT / 'worker/runtime/runtime-releases.json').read_text())
        def reject(edit):
            candidate = copy.deepcopy(registry)
            edit(candidate)
            with self.assertRaises(AttestationError):
                attest_registry_history(ROOT, candidate, self.previous)
        for index in range(len(registry)):
            with self.subTest(record=index):
                reject(lambda rows: rows[index].update(sourceCommit='0' * 40))
        for edit in [lambda rows: rows[0].update(channel='stable'),
                     lambda rows: rows[0].update(codeSha256='0' * 64),
                     lambda rows: rows[0].update(version='3.41.4-preview.5'),
                     lambda rows: rows[1].update(version='3.41.4-preview.4'),
                     lambda rows: rows[1].update(channel='stable'),
                     lambda rows: rows[1].update(codeSha256='0' * 64),
                     lambda rows: rows[0].update(extra='unreviewed'),
                     lambda rows: rows.append(copy.deepcopy(rows[0])),
                     lambda rows: rows.insert(0, {'id':'ad-runtime-3.42.0'}),
                     lambda rows: rows.pop(1), lambda rows: rows.pop(2),
                     lambda rows: rows.reverse()]:
            reject(edit)

    def test_no_changed_missing_reordered_or_unknown_release_is_admitted(self):
        old_index = next(i for i, row in enumerate(self.approved) if row['id'] not in ('ad-runtime-3.41.0', 'ad-runtime-3.41.1'))
        new_index = next(i for i, row in enumerate(self.approved) if row['id'] == 'ad-runtime-3.41.1')
        def reject(edit):
            candidate = copy.deepcopy(self.approved)
            edit(candidate)
            with self.assertRaises(AttestationError):
                attest_registry_history(ROOT, candidate, self.previous)
        reject(lambda rows: rows[old_index].update(sourceCommit='0' * 40))
        reject(lambda rows: rows.pop(old_index))
        reject(lambda rows: rows.reverse())
        reject(lambda rows: rows.append({'id':'ad-runtime-3.41.2'}))
        reject(lambda rows: rows[new_index].update(sourceCommit='0' * 40))
        reject(lambda rows: rows[new_index].update(codeSha256='0' * 64))
        reject(lambda rows: rows.append(copy.deepcopy(rows[new_index])))


class ControlledArtifact:
    def __init__(self, root, *, enabled=False, inactive=False):
        self.root = Path(root)
        self.directory = self.root / 'files'
        self.directory.mkdir()
        self.pin = {'schemaVersion':1, 'runtimeId':'ad-runtime-3.41.0', 'runtimeVersion':'3.41.0',
                    'runtimeSha256':'a'*64, 'configSchemaVersion':1,
                    'capabilities':['config-preview','dual-mode-html','gam-request-reporting','publisher-compatibility']}
        raw_config = {'enablePrebid':enabled, 'runtimeControls':{'publisherCompatibility':{
            'schemaVersion':1, 'enabled':True, 'sendPosition':True,
            'units':{'A':{'domId':'outer-A','gamPath':'/123,456/example/Unit-A','position':'article'}}}}}
        if inactive:
            raw_config['runtimeControls']['outstream'] = {'schemaVersion':1,'units':{'A':{'format':'outstream'}}}
        self.snapshot = {'site':{'id':'controlled-reader','gam_path':'/123,456/example/'},
                         'config':{'config_json':json.dumps(raw_config,separators=(',',':'))},
                         'units':[{'code':'A','enabled':1,'type':'ATF','media_type':'banner'}]}
        self.config = {'schemaVersion':1,'siteId':'controlled-reader','runtime':copy.deepcopy(self.pin),
                       'options':{'enablePrebid':enabled},
                       'core':{'generatorProfileId':'ad-runtime-3.41.0',
                               'explicitUnits':[] if inactive else [{'id':'outer-A','formats':['banner']}]},
                       'publisherBindings':{'outer-A':{'code':'A','domId':'outer-A',
                           'gamPath':'/123,456/example/Unit-A','position':'article'}},
                       'nativeBootstrap':None,'prebidBuild':None}
        self.mode = {'schemaVersion':1,'requestedPrebid':enabled,'effectivePrebid':enabled,
                     'projection':'native' if enabled else 'extended-gam' if inactive else 'gam-only',
                     'inactiveFormats':['A'] if inactive else []}
        self.files = {name:('controlled reader member '+name+'\n').encode() for name in BASE_FILES-{'manifest.json','config.json'}}
        self.reference = None
        if enabled:
            sdk = load_sdk(ROOT,'feature1134')
            self.files['prebid.js'] = sdk.data
            self.files['deals-plan.json'] = b'{"schemaVersion":1,"entries":[]}\n'
            self.reference = {'profile':'feature1134','sha256':sdk.sha256,'modules':list(sdk.modules)}
            self.config['nativeBootstrap'] = {'schemaVersion':1,'protocol':'ad-sdk-bootstrap-1',
                'namespace':'pbjs','asset':'prebid.js','version':sdk.version,'sha256':sdk.sha256,
                'byteSize':len(sdk.data),'integrity':'sha384-'+base64.b64encode(hashlib.sha384(sdk.data).digest()).decode(),
                'requiredModules':['consentManagementTcf','tcfControl']}
            self.config['prebidBuild'] = {'id':'controlled-native','version':sdk.version,'sha256':sdk.sha256,
                                         'byteSize':len(sdk.data),'modules':list(sdk.modules)}
        self.snapshot_path = self.root/'snapshot.json'
        self.digest_path = self.root/'digest-input.txt'
        self.snapshot_path.write_text(json.dumps(self.snapshot,indent=2)+'\n')
        canonical = snapshot_serialization(self.snapshot_path.read_bytes())
        self.digest_path.write_bytes(canonical)
        self.original_hash = sha256(canonical)
        self.manifest = {'schemaVersion':1,'kind':'builtin-runtime-candidate','completeRelease':False,
                         'siteId':'controlled-reader','runtime':copy.deepcopy(self.pin),
                         'configHash':self.original_hash,'mode':copy.deepcopy(self.mode),
                         'nativeBootstrap':copy.deepcopy(self.config['nativeBootstrap']),
                         'prebidBuild':copy.deepcopy(self.config['prebidBuild'])}
        self.row = {'key':'controlled-reader','filesDir':str(self.directory),
                    'sourceKind':'builtin-runtime-candidate','acquisition':{'kind':'local-parity'},
                    'originalSnapshot':{'path':str(self.snapshot_path),'sha256':sha256(self.snapshot_path.read_bytes()),
                        'expectedConfigHash':self.original_hash,'digestInputPath':str(self.digest_path),
                        'digestInputSha256':sha256(canonical)},
                    'sdkReference':self.reference,'roles':{} if inactive else {'primaryLogicalId':'A'},'requiredCases':[]}
        self.write()

    def write(self):
        self.files['config.json'] = (json.dumps(self.config,indent=2)+'\n').encode()
        self.manifest['files'] = {name:{'byteSize':len(raw),'sha256':sha256(raw)}
                                  for name,raw in self.files.items() if name != 'manifest.json'}
        if self.manifest['kind']=='builtin-runtime-release':
            for name,row in self.manifest['files'].items():
                row.update(key=f"publishers/{self.manifest['siteId']}/releases/{self.manifest.get('releaseId')}/{name}",size=row['byteSize'])
        self.files['manifest.json'] = (json.dumps(self.manifest,indent=2)+'\n').encode()
        for name,raw in self.files.items():
            (self.directory/name).write_bytes(raw)

    def attest(self):
        return attest_artifact(self.row,self.root,{'pin':self.pin,'sourceRoot':str(ROOT)})


class ArtifactAttestationControls(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def fixture(self, **options):
        return ControlledArtifact(self.folder.name,**options)

    def test_actual_off_shape_keeps_logical_and_publisher_dom_namespaces_distinct(self):
        fixture = self.fixture()
        result = fixture.attest()
        self.assertEqual(len(result['files']),11)
        self.assertEqual(result['coreInventoryNamespace'],'publisher-dom')
        self.assertEqual(result['logicalBindings']['A']['domId'],'outer-A')
        self.assertEqual(result['logicalBindings']['A']['gamPath'],'/123,456/example/Unit-A')
        self.assertEqual(set(result['requiredCases']),BASE_CASES)

    def test_branding_role_must_bind_one_saved_distinct_logical_position(self):
        fixture=self.fixture();fixture.row['roles']={'brandingLogicalId':'A'}
        self.assertEqual(fixture.attest()['roles'],{'brandingLogicalId':'A'})
        for roles in [{'brandingLogicalId':'not-saved'},{'unrecognizedLogicalId':'A'},
                      {'primaryLogicalId':'A','brandingLogicalId':'A'}]:
            fixture.row['roles']=roles
            with self.subTest(roles=roles),self.assertRaises(AttestationError):fixture.attest()

    def test_requested_cases_cannot_delete_the_validator_owned_active_minimum(self):
        fixture = self.fixture()
        fixture.row['requiredCases'] = []
        self.assertEqual(set(fixture.attest()['requiredCases']),BASE_CASES)

    def test_native_public_bindings_can_use_logical_keys_without_changing_saved_values(self):
        fixture=self.fixture(enabled=True)
        original=fixture.config['publisherBindings']['outer-A']
        fixture.config['publisherBindings']={'A':original}
        fixture.config['core']['explicitUnits'][0]['id']='A'
        fixture.write()
        result=fixture.attest()
        self.assertEqual(result['coreInventoryNamespace'],'logical')
        self.assertEqual(result['bindingInventoryNamespace'],'logical')
        self.assertEqual(result['logicalBindings']['A']['domId'],'outer-A')
        fixture.config['publisherBindings']={'invented':original};fixture.write()
        with self.assertRaisesRegex(AttestationError,'bindings/GAM paths'):
            fixture.attest()

    def test_inactive_only_is_zero_request_scope_and_never_a_dummy_banner(self):
        fixture = self.fixture(inactive=True)
        result = fixture.attest()
        self.assertTrue(result['inactiveOnly'])
        self.assertEqual(result['requiredCases'],['inactive-only-no-requests'])
        fixture.config['core']['explicitUnits'] = [{'id':'outer-A','formats':['banner']}]
        fixture.write()
        with self.assertRaisesRegex(AttestationError,'dummy banner'):
            fixture.attest()

    def test_a_banner_cannot_be_reclassified_as_inactive_to_remove_positive_controls(self):
        fixture = self.fixture()
        fixture.manifest['mode']['inactiveFormats'] = ['A']
        fixture.manifest['mode']['projection'] = 'extended-gam'
        fixture.config['core']['explicitUnits'] = []
        fixture.write()
        with self.assertRaisesRegex(AttestationError,'pure-video versus hybrid'):
            fixture.attest()

    def test_extra_member_and_symbolic_link_refuse_even_when_expected_bytes_match(self):
        fixture = self.fixture()
        (fixture.directory/'unexpected.json').write_text('{}')
        with self.assertRaisesRegex(AttestationError,'inventory differs'):
            fixture.attest()
        (fixture.directory/'unexpected.json').unlink()
        original = fixture.directory/'README.txt'
        target = fixture.root/'outside.txt';target.write_bytes(original.read_bytes())
        original.unlink();original.symlink_to(target)
        with self.assertRaisesRegex(AttestationError,'ordinary file'):
            fixture.attest()

    def test_member_tamper_is_not_hidden_by_unchanged_manifest(self):
        fixture = self.fixture()
        with (fixture.directory/'ads.js').open('ab') as output:
            output.write(b'changed')
        with self.assertRaisesRegex(AttestationError,'checksum/size differs'):
            fixture.attest()

    def test_off_sdk_lease_code_is_rejected_even_with_a_rehashed_manifest(self):
        fixture = self.fixture()
        fixture.files['ads.js'] += b'__AD_SDK_LEASE_341'
        fixture.write()
        with self.assertRaisesRegex(AttestationError,'OFF program includes'):
            fixture.attest()

    def test_boolean_schema_and_false_runtime_pin_are_not_equal_to_numeric_one(self):
        fixture = self.fixture()
        fixture.manifest['runtime']['schemaVersion'] = True
        fixture.config['runtime']['schemaVersion'] = True
        fixture.write()
        with self.assertRaisesRegex(AttestationError,'registered runtime pin'):
            fixture.attest()

    def test_candidate_snapshot_hash_cannot_be_replaced_with_effective_config_hash(self):
        fixture = self.fixture()
        fixture.manifest['configHash'] = sha256((fixture.directory/'config.json').read_bytes())
        fixture.write()
        with self.assertRaisesRegex(AttestationError,'Candidate snapshot identity'):
            fixture.attest()

    def test_main_requires_both_original_snapshot_and_exact_effective_byte_hash(self):
        fixture = self.fixture()
        fixture.row['sourceKind'] = fixture.manifest['kind'] = 'builtin-runtime-release'
        fixture.manifest['completeRelease'] = True
        fixture.manifest['releaseId']=fixture.manifest['version']='builtin-release-'+'b'*64
        fixture.config.update(version=fixture.manifest['releaseId'],site={'id':'controlled-reader'},
                              enablePrebid=False,demandMode='gam-adx-only')
        fixture.manifest.update(prebidEnabled=False,demandMode='gam-adx-only')
        fixture.manifest['snapshotHash'] = fixture.original_hash
        fixture.manifest['configHash'] = sha256((json.dumps(fixture.config,indent=2)+'\n').encode())
        fixture.write()
        self.assertEqual(fixture.attest()['sourceKind'],'builtin-runtime-release')
        fixture.manifest['snapshotHash'] = 'b'*64;fixture.write()
        with self.assertRaisesRegex(AttestationError,'MAIN release'):
            fixture.attest()

    def test_main_storage_key_and_size_are_bound_to_the_actual_site_release_member(self):
        fixture=self.fixture()
        fixture.row['sourceKind']=fixture.manifest['kind']='builtin-runtime-release'
        fixture.manifest.update(completeRelease=True,releaseId='builtin-release-'+'b'*64,
                                version='builtin-release-'+'b'*64,snapshotHash=fixture.original_hash,
                                prebidEnabled=False,demandMode='gam-adx-only')
        fixture.config.update(version=fixture.manifest['releaseId'],site={'id':'controlled-reader'},
                              enablePrebid=False,demandMode='gam-adx-only')
        fixture.manifest['configHash']=sha256((json.dumps(fixture.config,indent=2)+'\n').encode())
        fixture.write();fixture.attest()
        original=copy.deepcopy(fixture.manifest)
        for change in [{'key':'publishers/other-site/releases/'+fixture.manifest['releaseId']+'/ads.js'},
                       {'size':1},{'unexpected':'member'}]:
            fixture.manifest=copy.deepcopy(original)
            fixture.manifest['files']['ads.js'].update(change)
            (fixture.directory/'manifest.json').write_text(json.dumps(fixture.manifest)+'\n')
            with self.assertRaises(AttestationError):fixture.attest()

    def test_source_kind_cannot_relabel_an_incomplete_candidate(self):
        fixture = self.fixture()
        fixture.row['sourceKind'] = 'builtin-runtime-release'
        with self.assertRaisesRegex(AttestationError,'source kind'):
            fixture.attest()

    def test_saved_gam_binding_cannot_be_changed_to_native_or_dom_identity(self):
        fixture = self.fixture()
        fixture.config['publisherBindings']['outer-A']['gamPath'] = '/123,456/example/native-N'
        fixture.write()
        with self.assertRaisesRegex(AttestationError,'GAM paths differ'):
            fixture.attest()

    def test_object_order_is_canonical_but_encoded_saved_config_and_array_order_are_not(self):
        left = b'{"z":1,"a":{"b":2,"a":3},"array":[2,1],"config":"{\\"z\\":1,\\"a\\":2}"}'
        right = b'{"array":[2,1],"a":{"a":3,"b":2},"config":"{\\"z\\":1,\\"a\\":2}","z":1}'
        self.assertEqual(snapshot_serialization(left),snapshot_serialization(right))
        self.assertNotEqual(snapshot_serialization(left),snapshot_serialization(right.replace(b'[2,1]',b'[1,2]')))
        self.assertNotEqual(snapshot_serialization(left),snapshot_serialization(right.replace(b'\\"z\\":1,\\"a\\":2',b'\\"a\\":2,\\"z\\":1')))

    def test_actual_approved_sdk_matches_payload_modules_size_and_sri(self):
        fixture = self.fixture(enabled=True)
        result = fixture.attest()
        self.assertEqual(set(result['files']),BASE_FILES|SDK_FILES)
        self.assertEqual(result['sdkProfile'],'feature1134')
        self.assertNotIn('sdk',public_artifact(result))
        self.assertNotIn('snapshot',public_artifact(result))

    def test_sdk_body_cannot_be_replaced_by_rehashing_the_public_descriptor(self):
        fixture = self.fixture(enabled=True)
        fixture.files['prebid.js'] += b'\n/* changed selected SDK */'
        fixture.write()
        with self.assertRaisesRegex(AttestationError,'exact approved reference'):
            fixture.attest()

    def test_sri_mismatch_and_missing_required_native_module_refuse(self):
        fixture = self.fixture(enabled=True)
        fixture.manifest['nativeBootstrap']['integrity'] = 'sha384-'+'A'*64
        fixture.config['nativeBootstrap'] = copy.deepcopy(fixture.manifest['nativeBootstrap']);fixture.write()
        with self.assertRaisesRegex(AttestationError,'SRI differs'):
            fixture.attest()
        sdk = load_sdk(ROOT,'feature1134')
        fixture.manifest['nativeBootstrap']['integrity'] = 'sha384-'+base64.b64encode(hashlib.sha384(sdk.data).digest()).decode()
        fixture.manifest['nativeBootstrap']['requiredModules'].append('unavailableBidAdapter')
        fixture.config['nativeBootstrap'] = copy.deepcopy(fixture.manifest['nativeBootstrap']);fixture.write()
        with self.assertRaisesRegex(AttestationError,'module requirements'):
            fixture.attest()

    def test_a_development_or_calibration_metadata_kind_never_qualifies_inputs(self):
        path = Path(self.folder.name)/'metadata.json'
        for kind in ['runtime341-development-artifact-shape','native-environment-calibration']:
            path.write_text(json.dumps({'schemaVersion':1,'kind':kind,'runtime341Qualified':True}))
            with self.assertRaisesRegex(AttestationError,'cannot qualify'):
                attest_fixtures(path)

    def test_hosted_originals_require_exact_zip_inventory_and_member_bytes(self):
        fixture = self.fixture()
        path = fixture.root/'original.zip'
        with zipfile.ZipFile(path,'w') as archive:
            for name,raw in fixture.files.items():archive.writestr(name,raw)
        provenance = fixture.root/'acquisition.json';provenance.write_text('{"scope":"controlled inbound ZIP unit control"}')
        fixture.row['acquisition'] = {'kind':'hosted-test-original',
            'zip':{'path':str(path),'sha256':sha256(path.read_bytes())},
            'provenance':{'path':str(provenance),'sha256':sha256(provenance.read_bytes())}}
        self.assertEqual(fixture.attest()['zipSha256'],sha256(path.read_bytes()))
        with zipfile.ZipFile(path,'a') as archive:archive.writestr('extra.txt',b'extra')
        fixture.row['acquisition']['zip']['sha256'] = sha256(path.read_bytes())
        with self.assertRaisesRegex(AttestationError,'ZIP CRC/inventory'):
            fixture.attest()


if __name__ == '__main__':
    unittest.main()
