#!/usr/bin/env python3
"""Private hosted original cohort. No private records are printed or published."""
import argparse
import json
import re
import sys
import traceback
from contextlib import nullcontext
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests/hosted343'))
sys.path.insert(0, str(ROOT / 'tests/main3414'))
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
from main_admission import cases_for_profile, LATE_BRANDING_CASES, PROGRAMS, read_inputs, require, sha, source_admission
from main_browser import run_case
from early_tab_native import NativeBrowserBridge, PrivateXvfb, case_context


def main():
    from playwright.sync_api import sync_playwright
    parser = argparse.ArgumentParser()
    parser.add_argument('--inputs', type=Path, required=True)
    parser.add_argument('--manifest-sha', required=True)
    parser.add_argument('--engine', choices=('chromium', 'firefox', 'webkit'), required=True)
    parser.add_argument('--run-id', required=True)
    parser.add_argument('--run-attempt', required=True)
    args = parser.parse_args()
    data, artifacts = read_inputs(ROOT, args.inputs, args.manifest_sha)
    require(re.fullmatch(r'[1-9][0-9]{0,19}', args.run_id)
            and re.fullmatch(r'[1-9][0-9]{0,5}', args.run_attempt), 'MAIN_RUN_IDENTITY')
    cases=cases_for_profile(data['profile'])
    version = artifacts['off']['manifest']['runtime']['runtimeVersion']
    source = source_admission(ROOT, version)
    out = args.inputs / ('native-' + args.engine)
    require(not out.exists(), 'FRESH_PRIVATE_OUTPUT_REQUIRED')
    out.mkdir(mode=0o700)
    result = {'schemaVersion': 1, 'kind': 'tessera-hosted343-private-native', 'engine': args.engine,
              'executionProfile': data['profile'], 'manifestKind': data['kind'], 'runId': args.run_id, 'runAttempt': args.run_attempt,
              'manifestSha256': args.manifest_sha, 'runtimeSha256': data['runtimeSha256'], 'commit': data['commit'],
              'requestedCohort': data['requestedCohort'], 'modeCoverage': data['modeCoverage'], 'fullAcceptance': False,
              'sourceComponents': source, 'completed': False, 'rows': [], 'status': 'FAIL',
              'scope': 'Exact authenticated MAIN CI profile originals; native GPT/SDK; synthetic closed-network transport.',
              'limits': ['Publisher-layout stress inputs do not identify the hosted package as a current ALO/Novosti configuration.',
                         'Initial own Sticky visibility follows the inherited initial-delivery contract; automatic hidden refresh remains forbidden.',
                         'Captured editorial text/assets are neutralized; no live fill, revenue or SSP-production claim.',
                         'Headed Chromium/Firefox use owned Xvfb/XTest; WebKit uses native page-proxy visibility.',
                         'The passive inherited observer delegates GPT creation/refresh unchanged; native requestBids pointer is preserved.']}
    def persist():
        (out / 'result.json').write_text(json.dumps(result, separators=(',', ':')))
    persist()
    foreign_sdk = artifacts['on']['members']['prebid.js'] if 'on' in artifacts else (ROOT/'vendor/prebid/ad-viewability-11.34.0-1/prebid.js').read_bytes()
    if 'on' not in artifacts:
        require(sha(foreign_sdk) == 'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc', 'PINNED_FOREIGN_REFERENCE')
    try:
        with (PrivateXvfb(out) if args.engine != 'webkit' else nullcontext(None)) as display:
            if display:
                result['display'] = display.proof
            with sync_playwright() as pw:
                for role in (r for r in ('on', 'off') if r in artifacts):
                    artifact = artifacts[role]
                    for program in PROGRAMS:
                        for case in cases:
                            owned = out / ('browser-' + str(len(result['rows'])))
                            owned.mkdir()
                            with NativeBrowserBridge(args.engine, ROOT, owned, headful=args.engine != 'webkit') as bridge:
                                browser = getattr(pw, args.engine).connect(bridge.ready['endpoint'])
                                context, page = case_context(browser, bridge, viewport={'width': 480 if case==LATE_BRANDING_CASES[1] else 1899 if case in ('novosti-branding-1899',LATE_BRANDING_CASES[0]) else 1366,
                                                                                 'height': 1080 if case in LATE_BRANDING_CASES else 1000})
                                row = run_case(ROOT, artifact, program, case, args.engine, browser, context, page, bridge,
                                               ROOT / 'tests/hosted343/novosti-original-layout', foreign_sdk)
                                row['nativeBrowser'] = bridge.ready
                                result['rows'].append(row)
                                browser.close()
                            row['nativeBrowserRetirement'] = getattr(bridge, 'closed', None)
                            persist()
        result['completed'] = len(result['rows']) == len(set(artifacts) & {'on', 'off'}) * len(PROGRAMS) * len(cases)
        result['sourceComponentsAfter'] = source_admission(ROOT, version)
        read_inputs(ROOT, args.inputs, args.manifest_sha)
        require(result['sourceComponentsAfter'] == source and result['completed'], 'SOURCE_OR_COHORT_CHANGED')
        result['status'] = 'PASS' if all(r['status'] in ('PASS', 'UNAVAILABLE_CONFIG') for r in result['rows']) else 'FAIL'
    except Exception as error:
        # This file and all raw tracebacks are retained only in private R2.
        result['privateDriverFailure'] = str(error)
        result['privateTraceback'] = traceback.format_exc()
    persist()
    print(json.dumps({'engine': args.engine, 'status': result['status'], 'cases': len(result['rows'])}))
    return 0 if result['status'] == 'PASS' else 1


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception:
        print('MAIN_NATIVE_COHORT_FAILED', file=sys.stderr)
        sys.exit(1)
