#!/usr/bin/env python3
"""Independent admission of complete fresh native request/tab result sets."""
import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests/runtime3412'))
from native_admission import admit, validate_result

parser = argparse.ArgumentParser()
parser.add_argument('--inputs', required=True, type=Path)
parser.add_argument('--result', required=True, type=Path)
args = parser.parse_args()
inputs, result = json.loads(args.inputs.read_text()), json.loads(args.result.read_text())
witness = admit(ROOT, inputs)
expected = 8 if result['kind'] == 'runtime3412-fresh-actual-tab-evidence' else sum(row['scenario'] not in ('tabs','lazy-lifecycle') for row in inputs['artifacts']) * 2
validate_result(result, expected_rows=expected, current_witness=witness)
print(json.dumps({'status': 'PASS', 'nativeRows': expected, 'artifactOriginHead': inputs['sourceHead'],
                  'executedHarnessHead': witness['executedHarness']['sourceHead'],
                  'runtimeSha256': witness['runtimeSha256']}))
