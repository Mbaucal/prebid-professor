"""Independent native TCF/activity controls on a separately flagged QA build.

This checks actual bundled native functions, with synthetic consent data set at
the native handler boundary. It is not a CMP UI, publisher or revenue proof.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright


CASES = [
    ('bidder-p7-granted', True),
    ('bidder-p7-rejected', False),
    ('bidder-vendor-rejected', False),
    ('native-legitimate-interest', True),
    ('native-li-vendor-rejected', False),
    ('publisher-purpose-restriction', False),
    ('publisher-measurement-rule-disabled', True),
    ('native-consent-missing', 'direct-native-rule-throws'),
    ('native-scope-unknown-defaults-allow', True),
    ('native-scope-false', True),
    ('handler-disabled-defaults-allow', True),
    ('missing-bidder-gvl', False),
    ('analytics-name-collision-native-allows', True),
    ('explicit-publisher-gvl-mapping', True),
    ('exact-alias-gvl', True),
    ('alias-without-gvl', False),
    ('alias-with-analytics-gvl-native-allows', True),
    ('publisher-native-deny', False),
    ('publisher-native-priority-allow', True),
    ('native-p7-uninstalled-defaults-allow', True),
    ('current-native-revocation', False),
]


def run_case(browser, source, name, expected):
    context = browser.new_context(viewport={'width': 1440, 'height': 1000})
    attempted = []
    errors = []
    def route(request):
        if request.request.url == 'https://viewability401.example.invalid/':
            request.fulfill(content_type='text/html', body='<!doctype html><html><body><div id="P1"></div></body></html>')
        else:
            attempted.append(request.request.url)
            request.abort()
    context.route('**/*', route)
    page = context.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        page.goto('https://viewability401.example.invalid/')
        page.add_script_tag(content=source)
        result = page.evaluate("""({name}) => {
          const pb = window.pbjs, qa = pb?.viewability401Qa;
          if (qa?.protocol !== 'TEST-ONLY-ad-viewability-401') throw Error('Explicit QA module is unavailable');
          pb.setConfig({userSync:{syncEnabled:false},gvlLegalBasisMapping:{69:{purposes:[1,2,4,7],
            legIntPurposes:[],flexiblePurposes:[],specialFeatures:[]}}});
          qa.configurePolicy();
          const data = (p7=true, vendor=true) => ({gdprApplies:true, consentString:'synthetic-consent-401',
            vendorData:{purpose:{consents:{1:true,2:true,4:true,7:p7}, legitimateInterests:{}},
              vendor:{consents:{69:vendor}, legitimateInterests:{}}, publisher:{restrictions:{}}}});
          let code = 'qaFeedback401', before;
          switch (name) {
            case 'bidder-p7-granted': qa.setConsent(data()); break;
            case 'bidder-p7-rejected': qa.setConsent(data(false)); break;
            case 'bidder-vendor-rejected': qa.setConsent(data(true,false)); break;
            case 'native-legitimate-interest':
            case 'native-li-vendor-rejected': {
              pb.setConfig({gvlLegalBasisMapping:{69:{purposes:[1,2,4],legIntPurposes:[7],flexiblePurposes:[],specialFeatures:[]}}});
              const value=data(false,false); value.vendorData.purpose.legitimateInterests[7]=true;
              value.vendorData.vendor.legitimateInterests[69]=name==='native-legitimate-interest'; qa.setConsent(value); break;
            }
            case 'publisher-purpose-restriction': {
              const value=data(); value.vendorData.publisher.restrictions[7]={69:0}; qa.setConsent(value); break;
            }
            case 'publisher-measurement-rule-disabled':
              qa.configurePolicy({enforcePurpose:false,enforceVendor:false}); qa.setConsent(data(false,false)); break;
            case 'native-consent-missing': qa.setConsent(null); break;
            case 'native-scope-unknown-defaults-allow': {const value=data(); delete value.gdprApplies; qa.setConsent(value); break;}
            case 'native-scope-false': qa.setConsent({gdprApplies:false}); break;
            case 'handler-disabled-defaults-allow': qa.setConsent(null,false); break;
            case 'missing-bidder-gvl': code='qaMissing401'; qa.setConsent(data()); break;
            case 'analytics-name-collision-native-allows':
              code='qaMissing401'; qa.registerGvl('analytics',code,69); qa.setConsent(data()); break;
            case 'explicit-publisher-gvl-mapping':
              code='qaMissing401'; qa.setMapping({[code]:69}); qa.setConsent(data()); break;
            case 'exact-alias-gvl':
              code='qaAlias401'; pb.aliasBidder('qaFeedback401',code,{gvlid:69}); qa.setConsent(data()); break;
            case 'alias-without-gvl':
              code='qaAliasMissing401'; pb.aliasBidder('qaFeedback401',code); qa.setConsent(data()); break;
            case 'alias-with-analytics-gvl-native-allows':
              code='qaAliasMissing401'; pb.aliasBidder('qaFeedback401',code); qa.registerGvl('analytics',code,69); qa.setConsent(data()); break;
            case 'publisher-native-deny':
              qa.setConsent(data()); qa.addActivityRule(false,5); break;
            case 'publisher-native-priority-allow':
              qa.setConsent(data(false)); qa.addActivityRule(true,1); break;
            case 'native-p7-uninstalled-defaults-allow':
              qa.setConsent(data(false)); qa.uninstallTcf(); break;
            case 'current-native-revocation':
              qa.setConsent(data()); before=qa.policy(code); qa.setConsent(data(false)); break;
            default: throw Error('Unknown policy fixture');
          }
          let result;
          try {result=qa.policy(code);} catch(error) {
            if(name!=='native-consent-missing')throw error;
            return {directNativeRuleError:String(error)};
          }
          if (before) result.before=before;
          return result;
        }""", {'name': name})
        if expected=='direct-native-rule-throws':
            assert 'directNativeRuleError' in result, result
            assert not attempted and not errors, {'attempted':attempted,'errors':errors}
            return {'name':name,'expectedNativeAllowed':expected,'result':result,
                'networkAttempts':len(attempted),'browserErrors':errors,'passed':True}
        assert result['allowed'] is expected, {'name': name, 'result': result}
        assert result['params']['componentType'] == 'bidder'
        if name == 'exact-alias-gvl':
            assert result['params']['componentName'] == 'qaAlias401'
            assert result['params']['adapterCode'] == 'qaFeedback401'
            assert result['bidderGvl'] == 69
        if name in ['analytics-name-collision-native-allows', 'alias-with-analytics-gvl-native-allows']:
            assert result['bidderGvl'] is None and result['analyticsGvl'] == 69
        if name == 'explicit-publisher-gvl-mapping':
            assert result['resolvedGvl'] == 69
        if name == 'current-native-revocation':
            assert result['before']['allowed'] is True
        if name in ['publisher-native-priority-allow', 'native-p7-uninstalled-defaults-allow']:
            assert result['directTcfAllowed'] is False
        assert not attempted and not errors, {'attempted': attempted, 'errors': errors}
        return {'name': name, 'expectedNativeAllowed': expected, 'result': result,
                'networkAttempts': len(attempted), 'browserErrors': errors, 'passed': True}
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prebid', type=Path, required=True)
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    source = args.prebid.read_text()
    manifest = json.loads(args.manifest.read_text())
    digest = hashlib.sha256(source.encode()).hexdigest()
    assert digest == manifest['buildSha256']
    assert manifest['sourceCommit'] == '195e0c6069928ed906bde550cb4e4183d1dc8474'
    assert 'viewability401Qa' in manifest['modules']
    args.out.mkdir(parents=True, exist_ok=True)
    report = {'scope': 'Actual bundled native TCF/activity controls with synthetic native-handler data; not CMP UI or reporting implementation readiness.',
              'buildSha256': digest, 'sourceCommit': manifest['sourceCommit'], 'cases': [], 'passed': False}
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox'])
            try:
                report['browserVersion'] = browser.version
                for name, expected in CASES:
                    report['cases'].append(run_case(browser, source, name, expected))
            finally:
                browser.close()
        report['passed'] = len(report['cases']) == len(CASES) and all(row['passed'] for row in report['cases'])
    except Exception as error:
        import traceback
        report.update(error=repr(error), traceback=traceback.format_exc())
    (args.out / 'result.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'passed': report['passed'], 'cases': len(report['cases']), 'report': str(args.out / 'result.json')}))
    return 0 if report['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
