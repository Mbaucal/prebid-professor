#!/usr/bin/env python3
"""Independently read private hosted-native outcomes, printing no private data."""
import argparse
import json
import sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests/hosted343'))
sys.path.insert(0, str(ROOT / 'tests/main3414'))
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
from main_admission import read_inputs, result_identity, source_admission
from main_receipts import validate


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--inputs', type=Path, required=True)
    p.add_argument('--manifest-sha', required=True)
    p.add_argument('--engine', choices=('chromium', 'firefox', 'webkit'), required=True)
    p.add_argument('--run-id', required=True)
    p.add_argument('--run-attempt', required=True)
    a = p.parse_args()
    data, artifacts = read_inputs(ROOT, a.inputs, a.manifest_sha)
    source = source_admission(ROOT, artifacts['off']['manifest']['runtime']['runtimeVersion'])
    raw = json.loads((a.inputs / ('native-' + a.engine) / 'result.json').read_text())
    result_identity(raw, data, a.run_id, a.run_attempt)
    counts = validate(raw, artifacts, a.manifest_sha, a.engine, source, data['commit'])
    (a.inputs / ('native-' + a.engine) / 'independent-counts.json').write_text(json.dumps(counts))
    print(json.dumps({'engine': a.engine, 'status': 'PASS', **counts}))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('MAIN_NATIVE_READER_FAILED', file=sys.stderr)
        sys.exit(1)
