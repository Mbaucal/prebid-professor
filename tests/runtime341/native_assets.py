"""Exact native resources. Private reference bytes never leave memory."""
import hashlib
import json
import re
import zipfile
from dataclasses import dataclass, field
from pathlib import Path


def sha256(data):
    return hashlib.sha256(data).hexdigest()


@dataclass(frozen=True)
class NativeSdk:
    label: str
    version: str
    sha256: str
    modules: tuple
    data: bytes = field(repr=False)
    private_reference: bool


def load_sdk(root, profile, reference_zip=None):
    if profile == 'reference1111':
        if reference_zip is None:
            raise AssertionError('Explicit private reference ZIP path required; never copy it into the repository')
        with zipfile.ZipFile(reference_zip) as archive:
            if archive.testzip() is not None:
                raise AssertionError('Private SDK reference ZIP CRC failed')
            data = archive.read('prebid.js')
        version = '11.11.0'
        expected = 'e499f8037b0f8b1470679000bfb65181d1514221ab4953bfe8fb8faeb42439c2'
        private = True
    elif profile in ['feature1134', 'managed1134']:
        folder_name = 'ad-viewability-managed-11.34.0-2' if profile == 'managed1134' else 'ad-viewability-11.34.0-1'
        folder = Path(root) / 'vendor/prebid' / folder_name
        data = (folder / 'prebid.js').read_bytes()
        manifest = json.loads((folder / 'manifest.json').read_text())
        expected = ('46503f6e911d8a3c27cbee86f886033ab78cef99521b43f7e4cfb1a09952af88'
                    if profile == 'managed1134' else 'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc')
        version = '11.34.0'
        if manifest['buildSha256'] != expected or manifest['prebidVersion'] != version:
            raise AssertionError('Approved feature SDK manifest differs')
        private = False
    else:
        raise AssertionError('Choose one explicitly approved native SDK baseline')
    if sha256(data) != expected:
        raise AssertionError('Native SDK reference bytes differ')
    header_end = data.find(b'*/')
    if header_end < 0 or header_end > 8192:
        raise AssertionError('Native SDK header comment boundary differs')
    header = data[:header_end].decode('utf-8', errors='strict')
    match = re.search(r'Modules:\s*([^\r\n]+)', header)
    if not match or ('prebid.js v' + version) not in header:
        raise AssertionError('Native SDK header/declared module identity differs')
    modules = tuple(sorted(part.strip() for part in match.group(1).split(',')))
    if profile in ['feature1134', 'managed1134'] and list(modules) != sorted(manifest['modules']):
        raise AssertionError('Approved SDK module list differs from exact build receipt')
    return NativeSdk(profile, version, expected, modules, data, private)


def load_gpt(root):
    folder = Path(root) / 'vendor/gpt/m202611120201'
    manifest = json.loads((folder / 'manifest.json').read_text())
    pins = {'gpt.js': '191a966badfa74f0064003bc3949bc949396ebc8c774474286cc1038cb2ac8fb',
            'pubads_impl.js': '9668d31c0c7eea2594ca5c81dba40fe7834299412308a56ccbd6ec499f687c10'}
    resources = {}
    for row in manifest['files']:
        data = (folder / row['file']).read_bytes()
        if sha256(data) != pins[row['file']] or row['sha256'] != pins[row['file']] or len(data) != row['bytes']:
            raise AssertionError('Pinned native GPT bytes differ')
        resources[row['url']] = data
    if len(resources) != 2:
        raise AssertionError('Unexpected pinned GPT inventory')
    return resources, manifest
