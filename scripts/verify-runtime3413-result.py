#!/usr/bin/env python3
"""Re-admit current sources and independently read one completed raw3413 suite."""
import argparse
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
sys.path.insert(0, str(ROOT / 'tests/runtime3413'))
from native_admission import admit, KINDS
import lazy_lifecycle_native as lazy
import configured_lifecycle_native as configured
import missing_io_resilience as resilience


def verifier(name):
    spec = importlib.util.spec_from_file_location('runtime3413_' + name, ROOT / ('scripts/verify-runtime3413-' + name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--inputs', type=Path, required=True)
    parser.add_argument('--result', type=Path, required=True)
    args = parser.parse_args()
    inputs, result = json.loads(args.inputs.read_text()), json.loads(args.result.read_text())
    admission = admit(ROOT, inputs)
    artifacts = [a for a in inputs['artifacts'] if lazy.selected(a)]
    if result.get('kind') == KINDS['lazy']:
        verifier('lazy').validate(result, artifacts, admission)
    elif result.get('kind') == KINDS['configured']:
        verifier('lazy').validate(result, [a for a in inputs['artifacts'] if configured.selected(a)], admission, configured_control=True)
    elif result.get('kind') == KINDS['tabs']:
        verifier('tabs').validate(result, inputs['artifacts'], admission)
    elif result.get('kind') == KINDS['resilience']:
        resilience.validate_result(result, artifacts, admission, lazy.resilience_cases)
    else:
        raise AssertionError('Unrecognized3413 raw result scope')
    print(json.dumps({'status': result['status'], 'engine': result['engine'], 'rows': len(result['rows']),
                      'nativeAcceptance': result.get('nativeAcceptance', result['status'] == 'PASS')}))


if __name__ == '__main__':
    main()
