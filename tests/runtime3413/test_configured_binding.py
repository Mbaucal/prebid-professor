"""Configured receipts must prove raw recovery, not inherit Automatic criteria."""
import copy
import json
import tempfile
import unittest
from pathlib import Path
from native_admission import CONFIGURED_CONTROLS
from test_result_binding import native_row, verifier


def configured_row(publisher, program):
    row = native_row('redraw', program)
    old = row['checkpoints']
    def cp(source, *, zero=False, absent=False, far=False):
        value = copy.deepcopy(old[source])
        g = value['geometry']
        g.update(width=0 if zero else 300, ratio=0, top=3200 if far else 1400,
                 bottom=3520 if far else 1720, scrollY=0 if far else 1800)
        if absent:
            value['state']['positions'] = [s for s in value['state']['positions'] if not s['path'].endswith('/CustomPeer')]
            g.update(slotObject=None, nativeId=None)
        return value
    row['checkpoints'] = {
        'configured-initial-zero': cp('far-offscreen', zero=True, absent=True, far=True),
        'configured-restored-far': cp('far-offscreen', far=True),
        'configured-zero-at-margin': cp('prefetch-only', zero=True),
        'configured-first-request': cp('first-display'),
        'configured-replacement-zero': cp('first-display', zero=True, absent=True),
        'configured-replacement-request': cp('redrawn-display'),
        'configured-hidden-duplicate': cp('hidden-duplicate')}
    row['checkpoints']['configured-replacement-zero']['geometry']['hostToken'] = 12
    row['final'] = copy.deepcopy(old['hidden-duplicate']['state'])
    row['wire'] = row['wire'][:4]
    for wire in row['wire']:
        for entry in wire['entries']: entry['targeting'] = {'refresh_count': ['0']}
    row['domRequests'] = row['domRequests'][:3]
    row.update(key='configured-'+publisher+'-off', case='configured-recovery', scenario='configured-500',
               ruleControl={'publisher': publisher, 'scope': 'synthetic-inventory-archived-effective-rule-control',
                            **copy.deepcopy(CONFIGURED_CONTROLS[publisher])})
    return row


class ConfiguredBindingTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory(); self.addCleanup(directory.cleanup)
        snapshot = {'site': {'gam_path': '/synthetic/'},
            'units': [{'code': role, 'type': 'BTF' if role == 'Peer' else 'ATF', 'enabled': 1} for role in ('Primary', 'Peer')],
            'config': {'config_json': json.dumps({'runtimeControls': {'publisherCompatibility': {'units': {
                role: {'gamCode': 'Custom'+role} for role in ('Primary', 'Peer')}}}})}}
        (Path(directory.name) / 'snapshot.json').write_text(json.dumps(snapshot))
        self.admission = {'artifactSourceHead': 'a'*40, 'runtimeSha256': 'b'*64}
        self.artifacts = [{'key': 'configured-'+publisher+'-off', 'mode': 'off', 'projection': 'gam-only',
            'scenario': 'configured-500', 'zipSha256': 'c'*64, 'folder': directory.name,
            'ruleControl': {'publisher': publisher, 'scope': 'synthetic-inventory-archived-effective-rule-control',
                            **copy.deepcopy(source)},
            'files': {program: {'sha256': 'd'*64} for program in ('ads.js', 'ads.min.js')}}
            for publisher, source in CONFIGURED_CONTROLS.items()]
        self.result = {'kind': 'runtime3413-original-zip-configured-500', 'engine': 'chromium',
            'sourceHead': 'a'*40, 'runtimeSha256': 'b'*64, 'completed': True, 'status': 'PASS',
            'admission': copy.deepcopy(self.admission), 'admissionAfter': copy.deepcopy(self.admission),
            'rows': [configured_row(publisher, program) for publisher in CONFIGURED_CONTROLS
                     for program in ('ads.js', 'ads.min.js')]}

    def validate(self, result=None):
        verifier.validate(result or self.result, self.artifacts, self.admission, configured_control=True)

    def test_complete_configured_500_receipt(self):
        self.validate()

    def test_missing_checkpoint_or_publisher_program_is_rejected(self):
        for mutation in ('checkpoint', 'row'):
            result = copy.deepcopy(self.result)
            if mutation == 'checkpoint': result['rows'][0]['checkpoints'].pop('configured-zero-at-margin')
            else: result['rows'].pop()
            with self.assertRaises(AssertionError): self.validate(result)

    def test_automatic_or_foreign_source_cannot_cover_configured(self):
        for mutation in ('kind', 'source', 'rule', 'zip', 'program'):
            result = copy.deepcopy(self.result)
            if mutation == 'kind': result['kind'] = 'runtime3413-original-zip-lazy-lifecycle'
            elif mutation == 'source': result['sourceHead'] = 'e'*40
            elif mutation == 'rule': result['rows'][0]['ruleControl']['lazyRules']['__BTF__']['renderMarginPx'] = 350
            elif mutation == 'zip': result['rows'][0]['zipSha256'] = 'e'*64
            else: result['rows'][0]['resources'][0]['sha256'] = 'e'*64
            with self.assertRaises(AssertionError): self.validate(result)

    def test_width_margin_scroll_and_generation_mutations_are_rejected(self):
        for mutation in ('width', 'margin', 'scroll', 'generation'):
            result = copy.deepcopy(self.result)
            checkpoints = result['rows'][0]['checkpoints']
            if mutation == 'width': checkpoints['configured-zero-at-margin']['geometry']['width'] = 300
            elif mutation == 'margin': checkpoints['configured-first-request']['geometry']['top'] = 1800
            elif mutation == 'scroll': checkpoints['configured-first-request']['geometry']['scrollY'] += 1
            else: checkpoints['configured-replacement-request']['geometry']['slotObject'] = 2
            with self.assertRaises(AssertionError): self.validate(result)

    def test_coherent_unchanged_slot_generation_is_rejected(self):
        result = copy.deepcopy(self.result)
        def collapse(value):
            if isinstance(value, dict):
                for key, item in value.items():
                    if key in ('object', 'slotObject') and item == 3: value[key] = 2
                    else: collapse(item)
            elif isinstance(value, list):
                for item in value: collapse(item)
        collapse(result['rows'][0])
        with self.assertRaisesRegex(AssertionError, 'retired GPT'):
            self.validate(result)

    def test_hidden_owner_raw_wire_retired_event_and_refresh_mutations_are_rejected(self):
        for mutation in ('hidden', 'wire', 'event', 'counter', 'wire-counter'):
            result = copy.deepcopy(self.result); row = result['rows'][0]
            if mutation == 'hidden': row['domRequests'][-1]['ownerHostToken'] = 13
            elif mutation == 'wire': row['wire'][-1]['entries'][0]['wireId'] = 'hidden-peer'
            elif mutation == 'event': row['final']['gptEvents'][-1]['slot']['object'] = 2
            elif mutation == 'counter': row['final']['gamCalls'][-1]['slots'][0]['targeting']['refresh_count'] = ['1']
            else: row['wire'][-1]['entries'][0]['targeting']['refresh_count'] = ['1']
            with self.assertRaises(AssertionError): self.validate(result)


if __name__ == '__main__':
    unittest.main()
