#!/usr/bin/env python3
"""Seal the original ZIP inputs and reviewed harness, then run native QA offline."""
import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def sha(body):
    return hashlib.sha256(body).hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--engine', choices=('chromium', 'firefox', 'webkit'), required=True)
    parser.add_argument('--inputs', type=Path, default=ROOT / '.generated/runtime3413-qa/inputs.json')
    args = parser.parse_args()
    inputs = args.inputs.resolve()
    assert inputs.is_relative_to(ROOT), 'Use originals within the reviewed worktree'
    assert not inputs.is_symlink() and inputs.is_file()
    source_head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    data = json.loads(inputs.read_text())
    assert data['sourceHead'] == source_head, 'Use originals from this exact committed source'
    assert subprocess.check_output(['git', 'status', '--porcelain', '--untracked-files=normal'], cwd=ROOT, text=True) == '', 'Commit the reviewed harness before execution'
    paths = {inputs, ROOT / 'scripts/closed-native-launcher-v1.py', Path(__file__).resolve()}
    for directory in ('tests/runtime341', 'tests/runtime3412', 'tests/runtime3413'):
        folder = ROOT / directory
        # The independent TEST line retains the 3.41.2 controller tests under
        # tests/runtime. No 3.41.3 driver imports a runtime3412 Python helper.
        if directory == 'tests/runtime3412' and not folder.exists():
            continue
        assert folder.is_dir(), 'Required native helper closure is missing'
        for path in folder.iterdir():
            if path.is_file() and path.suffix in ('.py', '.js', '.mjs'):
                paths.add(path)
    for path in (ROOT / 'scripts').glob('*runtime3413*'):
        if path.is_file() and path.suffix in ('.py', '.mjs'):
            paths.add(path)
    for directory in ('vendor/gpt',):
        paths.update(path for path in (ROOT / directory).rglob('*') if path.is_file())
    paths.update(path for path in inputs.parent.rglob('*') if path.is_file())
    records = {}
    for path in sorted(paths):
        assert path.resolve().is_relative_to(ROOT) and not path.is_symlink(), 'Ordinary reviewed inputs only'
        records[path.relative_to(ROOT).as_posix()] = sha(path.read_bytes())
    common = ['--engine', args.engine, '--inputs', str(inputs)]
    commands = [[sys.executable, '-B', 'scripts/verify-runtime3413-lazy.py', *common],
                [sys.executable, '-B', 'scripts/verify-runtime3413-lazy.py', *common, '--configured'],
                [sys.executable, '-B', 'scripts/verify-runtime3413-lazy.py', *common, '--resilience'],
                [sys.executable, '-B', 'scripts/verify-runtime3413-tabs.py', *common]]
    for result in ('lazy-native-' + args.engine + '.json', 'configured-native-' + args.engine + '.json', 'missing-io-resilience-' + args.engine + '.json', 'tabs-' + args.engine + '/result.json'):
        commands.append([sys.executable, '-B', 'scripts/verify-runtime3413-result.py', '--inputs', str(inputs), '--result', str(inputs.parent / result)])
    plan = {'root': str(ROOT), 'head': source_head, 'loopbackEnabled': True,
            'scope': 'HTML 3.41.3 original ZIP Automatic/configured lifecycle, Sticky, tab and separate missing-IO controls; synthetic ad transport only',
            'files': records, 'commands': commands}
    plan_path = inputs.parent / ('closed-plan-' + args.engine + '.json')
    output = inputs.parent / ('closed-execution-' + args.engine)
    assert not plan_path.exists() and not output.exists(), 'Keep each execution and its failures'
    raw = (json.dumps(plan, indent=2) + '\n').encode()
    plan_path.write_bytes(raw)
    result = subprocess.run([sys.executable, '-B', str(ROOT / 'scripts/closed-native-launcher-v1.py'),
                             '--plan', str(plan_path), '--expected-plan-sha', sha(raw), '--output', str(output)],
                            cwd=ROOT, stdin=subprocess.DEVNULL, close_fds=True, check=False)
    return result.returncode


if __name__ == '__main__':
    sys.exit(main())
