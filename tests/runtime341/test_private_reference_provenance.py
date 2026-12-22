import io
import unittest
import warnings
import zipfile

from artifact_attestation import (
    AttestationError, RETAINED_PRIVATE_INNER_SHA, RETAINED_PRIVATE_MEMBER,
    RETAINED_PRIVATE_OUTER_SHA, RETAINED_PRIVATE_SDK_SHA,
    _checked_private_member, attest_private_reference_provenance,
)


class PrivateReferenceProvenanceTests(unittest.TestCase):
    def test_original_reference_without_new_source_field_keeps_legacy_admission(self):
        self.assertIsNone(attest_private_reference_provenance({'profile': 'reference1111'}, None, '.'))

    def test_exact_alternate_chain_cannot_be_relabelled_or_adopt_another_profile(self):
        source = {'kind': 'retained-library-outer-original-zip',
                  'outerZip': {'path': '/not-opened/original.zip', 'sha256': RETAINED_PRIVATE_OUTER_SHA},
                  'innerMember': RETAINED_PRIVATE_MEMBER, 'innerZipSha256': RETAINED_PRIVATE_INNER_SHA,
                  'sdkMember': 'prebid.js', 'sdkSha256': RETAINED_PRIVATE_SDK_SHA}
        changes = [('kind', 'lost-original-edad'), ('innerMember', 'other.zip'),
                   ('innerZipSha256', '1' * 64), ('sdkMember', 'other.js'), ('sdkSha256', '2' * 64)]
        for field, value in changes:
            with self.subTest(field=field), self.assertRaisesRegex(AttestationError, 'pins differ'):
                attest_private_reference_provenance({'profile': 'reference1111',
                    'sourceProvenance': {**source, field: value}}, '/not-opened/inner.zip', '.')
        for profile, private in [('feature1134', '/not-opened/inner.zip'), ('reference1111', None)]:
            with self.subTest(profile=profile, private=private), self.assertRaisesRegex(AttestationError, 'exact explicit'):
                attest_private_reference_provenance({'profile': profile, 'sourceProvenance': source}, private, '.')

    def test_checked_nested_member_rejects_duplicates_traversal_and_crc_corruption(self):
        def package(names):
            stream = io.BytesIO()
            with warnings.catch_warnings():
                warnings.simplefilter('ignore', UserWarning)
                with zipfile.ZipFile(stream, 'w') as archive:
                    for name in names:
                        archive.writestr(name, b'controlled-original-member')
            return stream.getvalue()
        good = package(['prebid.js'])
        self.assertEqual(_checked_private_member(good, 'prebid.js'), b'controlled-original-member')
        for names in [['prebid.js', 'prebid.js'], ['../foreign', 'prebid.js'], ['/foreign', 'prebid.js'],
                      ['foreign\\path', 'prebid.js']]:
            with self.subTest(names=names), self.assertRaises(AttestationError):
                _checked_private_member(package(names), 'prebid.js')
        bad = bytearray(good)
        bad[good.index(b'controlled-original-member')] ^= 1
        with self.assertRaises((AttestationError, zipfile.BadZipFile)):
            _checked_private_member(bytes(bad), 'prebid.js')


if __name__ == '__main__':
    unittest.main()
