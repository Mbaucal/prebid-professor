"""Replay full offline display matrices and native SDK checks against unmodified 3.40.0 programs.

Run after prepare-runtime340-acceptance.mjs. The legacy version checks are
retargeted in temporary test-only copies. Nportal's P1 threshold scroll
uses the actual creative like the new Bizportal and ALO threshold checks.
Historical files stay intact.
"""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parent
SUPPORT = ROOT / 'tests/support'
SUITES = ('biz', 'alo', 'generic', 'wire', 'ownership', 'legacy', 'legacy-wire')
PACKAGES = ('biz', 'alo', 'generic', 'novosti', 'novosti-compat', 'nportal')
reference = importlib.util.spec_from_file_location('display_reference', SCRIPTS / 'verify-runtime339-acceptance.py')
qa = importlib.util.module_from_spec(reference)
reference.loader.exec_module(qa)


def packages(fixtures):
    results = {}
    for name in PACKAGES:
        base = fixtures / name
        data = json.loads((base / 'manifest.json').read_bytes())
        pin = data['runtime']
        assert pin['runtimeId'] == 'ad-runtime-3.40.0' and pin['runtimeVersion'] == '3.40.0'
        files = {'manifest.json': qa.digest(base / 'manifest.json')}
        for key, meta in data['files'].items():
            path = base / key
            files[key] = qa.digest(path)
            assert files[key] == meta['sha256'] and path.stat().st_size == meta['byteSize'], key
        assert 'ads.js' in files and 'ads.min.js' in files
        results[name] = {'runtimeSha256': pin['runtimeSha256'], 'files': files}
    assert len({r['runtimeSha256'] for r in results.values()}) == 1
    return results


def legacy_runners(temp):
    # Only adapt the hardcoded metadata versions in three Python test harnesses.
    # Keep imports and all browser assertions pinned to the same historical files.
    files = [SCRIPTS / 'verify-runtime339-legacy.py', SCRIPTS / 'verify-runtime339-legacy-wire.py',
             SUPPORT / 'runtime339-novosti-compat.py']
    for file in files:
        copy = temp / file.relative_to(ROOT)
        copy.parent.mkdir(parents=True, exist_ok=True)
        text = file.read_text()
        assert text.count('3.39.0') == (2 if file.name.endswith('legacy-wire.py') else 1)
        copy.write_text(text.replace('3.39.0', '3.40.0'))
    for path in (SCRIPTS / 'verify-runtime3374-novosti.py', SCRIPTS / 'verify-runtime3373-gpt-wire.py',
                 SUPPORT / 'runtime339-legacy-css-adapter.py',
                 SUPPORT / 'novosti-original-templates3372', ROOT / 'vendor'):
        (temp / path.relative_to(ROOT)).symlink_to(path, target_is_directory=path.is_dir())

    # The historical Nportal test scrolls a 280px reservation for a 250px
    # creative. Keep both checked percentages, all assertions and the script.
    nportal = SUPPORT / 'runtime3374-reference/tests'
    target = temp / nportal.relative_to(ROOT)
    target.mkdir(parents=True)
    for path in nportal.glob('*.py'):
        if path.name != 'verify_nportal.py':
            (target / path.name).symlink_to(path)
            continue
        text = path.read_text()
        original = "const el=document.getElementById('P1');"
        assert text.count(original) == 1
        (target / path.name).write_text(text.replace(
            original, "const el=document.querySelector('#P1 iframe[data-synthetic-creative]');"))


def jobs(suite, fixtures, out, engine, temp):
    browser = ['--browser', engine]
    if suite in ('biz', 'alo'):
        for group, tail in qa.jobs(suite, fixtures / suite):
            result = out / suite / (group + '.json')
            if group == 'additional':
                # Preserve all 30 other cases. Replace one host-only threshold test
                # per program with the real creative threshold and reservation probes.
                args = [SCRIPTS / 'refresh-340.py', fixtures / suite, '--out', result,
                        *browser, '--publisher', suite, '--also-additional']
            else:
                args = [SUPPORT / 'runtime339-reference-adapter.py', *browser, '--publisher', suite,
                        *[s.replace('{out}', str(result)) for s in tail]]
            yield group, args, result
        return
    if suite == 'legacy':
        yield suite, [temp / 'scripts/verify-runtime339-legacy.py', fixtures,
                      '--out', out / suite, *browser], out / suite / 'summary.json'
        return
    legacy = suite == 'legacy-wire'
    result = out / suite / 'result.json'
    script = (temp / 'scripts' if legacy else SCRIPTS) / ('verify-runtime339-' + suite + '.py')
    args = [script, fixtures / ('novosti' if legacy else 'generic'), '--json', result, *browser]
    if suite == 'generic':
        args.append('--include-lifecycle')
    if legacy:
        args.append('--include-no-fill-refit')
    yield suite, args, result


def record(suite, group, args, result):
    result.parent.mkdir(parents=True, exist_ok=True)
    result.unlink(missing_ok=True)
    log = result.with_suffix('.log')
    chromium = os.getenv('CHROMIUM_PATH') or ('/tmp/chromium' if Path('/tmp/chromium').is_file() else '')
    with log.open('w') as stream:
        process = subprocess.run([sys.executable, '-B', *args], stdout=stream, stderr=subprocess.STDOUT,
                                 env={**os.environ, 'BIZ_TAG_MODE': 'compatible',
                                      'CHROMIUM_PATH': chromium, 'PYTHONDONTWRITEBYTECODE': '1'})
    item = dict(suite=suite, group=group, log=str(log), passed=False, exitCode=process.returncode)
    if not result.exists():
        return item
    data = json.loads(result.read_bytes())
    item.update(receipt=str(result), receiptSha256=qa.digest(result))
    if suite == 'legacy':
        item.update(scriptRuns=len(data['scriptRuns']), geometryCases=len(data['geometry']),
                    passed=not process.returncode and data['passed'] and len(data['scriptRuns']) == 6
                    and bool(data['geometry']))
        return item
    cases = qa.rows(data)
    passed = sum(bool(c.get('passed', c.get('pass'))) for c in cases)
    network = sum(c.get('networkAttempts', 0) for c in cases)
    item.update(passedCases=passed, totalCases=len(cases), networkAttempts=network,
                passed=not process.returncode and passed == len(cases) > 0 and not network)
    if group == 'models':
        calls = sum(len(c.get('calls', [])) for c in cases)
        expected = sum(len(c['expected']) for c in cases)
        item.update(inventoryCalls=calls, inventoryExpected=expected,
                    geometryRiskCases=sum(bool(c.get('edgeRisks')) for c in cases))
        item['passed'] &= calls == expected > 0 and (suite != 'biz' or calls == 372)
    return item


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('fixtures', type=Path)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--browser', choices=['chromium', 'firefox', 'webkit'], default='chromium')
    parser.add_argument('--suite', choices=SUITES, action='append', help='Diagnostic subset only. Default runs all suites.')
    parser.add_argument('--group', help='Diagnostic subset by group within one publisher suite')
    args = parser.parse_args()
    fixtures = args.fixtures.resolve()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    report = {'scope': __doc__, 'browser': args.browser, 'packages': packages(fixtures), 'runs': [],
              'fullMatrix': not args.suite and not args.group, 'passed': False}
    summary = out / 'summary.json'
    with tempfile.TemporaryDirectory(prefix='qa340-') as work:
        temp = Path(work)
        legacy_runners(temp)
        for suite in args.suite or SUITES:
            for group, command, result in jobs(suite, fixtures, out, args.browser, temp):
                if args.group and args.group != group:
                    continue
                item = record(suite, group, command, result)
                report['runs'].append(item)
                summary.write_text(json.dumps(report, indent=2) + '\n')
                print(args.browser, suite, group, 'PASS' if item['passed'] else 'FAIL',
                      item.get('totalCases', ''), flush=True)
    report['packageBytesUnchanged'] = packages(fixtures) == report['packages']
    report['total'] = len(report['runs'])
    report['passedGroups'] = sum(item['passed'] for item in report['runs'])
    report['passed'] = report['packageBytesUnchanged'] and report['passedGroups'] == report['total'] > 0
    summary.write_text(json.dumps(report, indent=2) + '\n')
    return int(not report['passed'])


if __name__ == '__main__':
    raise SystemExit(main())
