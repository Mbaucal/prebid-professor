"""Real Detailed UI; actual saved 3.40.1 plans and clearly synthetic totals.
No CSV leaves the browser and no ad library or off-site resource is loaded.
"""
import argparse
import csv
import copy
import io
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--runtime-version',choices=('3.40.1','3.41.2'),default='3.40.1')
parser.add_argument('--out',type=Path)
args=parser.parse_args()
OUT = (args.out or ROOT / ('.generated/revenue-review3412-ui' if args.runtime_version=='3.41.2' else '.generated/revenue-review340-ui')).resolve()
OUT.mkdir(parents=True, exist_ok=True)
subprocess.run(['node','--experimental-strip-types','--experimental-loader','./tests/support/ts-extension-loader.mjs',
                'scripts/prepare-revenue-review340-ui.mjs',str(OUT),args.runtime_version],check=True,cwd=ROOT)
saved=json.loads((OUT/'canonical-plans.json').read_text())
assert saved['publisherStateUnchanged'] and saved['runtimeVersion']==args.runtime_version
entry = """
import {createRoot} from 'react-dom/client';
import './src/dashboard-styles';
import './src/components/ab-tests.css';
import DetailedGamReportPanel from './src/components/DetailedGamReportPanel';
const props=JSON.parse(document.getElementById('plan-props').textContent);
createRoot(document.getElementById('fixture')).render(
  <main className="site-runtime-panel ab-tests-panel" style={{maxWidth:960,margin:'20px auto',padding:'0 16px'}}>
    <DetailedGamReportPanel endpoint="/measurement/v2/plans" pageCountingId={props.collectionId}
      identityKey={props.identityKey} experimentId={props.experimentId} versionId={props.versionId}/>
  </main>);
"""
subprocess.run(['tools/node_modules/esbuild/bin/esbuild', '--loader=tsx', '--jsx=automatic', '--bundle',
                '--define:process.env.NODE_ENV="production"', '--outfile=' + str(OUT / 'panel.js')],
               input=entry, text=True, check=True, cwd=ROOT)
date = '2026-11-10'
report = dict(startDate=date, endDate=date, currency='EUR', timeZone='UTC', networkCode='999',
              inventoryPath='/999/example/', purpose='overall', revenueMetric='total', revenueBasis='net',
              metricFamily='total', scope=dict(lineItemIds=[], orderIds=[]), compatibilityMode='off',
              dimensions=[], metrics=['impressions', 'revenue'], sourceColumns={})
plan = dict(id='plan', site='example', versionId='example_340', identityKey='VersionId', experimentId='example',
            prebidSha256=None, arms={arm: dict(runtimeVersion='3.40.0') for arm in 'AB'}, recordSha256='a'*64,
            zipSha256='b'*64, report=report)
totals = {k: dict(received=100000, requestedA=100000 if k == 'A' else 0, requestedB=100000 if k == 'B' else 0,
                  executedA=100000 if k == 'A' else 0, executedB=100000 if k == 'B' else 0, excluded=0,
                  terminalFailure=0, loadError=0, fallback=0) for k in 'AB'}
counts = dict(supported=True, status='ended', asOf='2026-11-15T00:00:00Z', coverage='unknown', revenueReady=False,
              source={**plan, 'reportingKey': 'VersionId'}, collection=dict(id='collection', origins=[], timeZone='UTC',
              population='all-assigned-v1', startsAt='2026-11-10T00:00:00Z', endsAt='2026-11-11T00:00:00Z'),
              totals=totals, days=[dict(date=date, **totals)], stoppedAt=None,
              outcomes={k: dict(executedA=row['executedA'], executedB=row['executedB'], notObserved=0) for k, row in totals.items()},
              limits=dict(receivedPerDay=1000000, pageHours=24, dailyDays=90, saturatedDays=[]), notes=[])
host='https://fixture.invalid'
cases=[dict(name='3400-counted',version='3.40.0',plan=plan,counts=counts,collectionId='collection',canonical=False)]
for row in saved['cases']:
    assert row['record']['loader']['version'] in saved['loaderVersions']
    assert row['downloadedZipSha256']==row['record']['bundle']['zipSha256']==row['plan']['zipSha256']
    assert all(arm['runtimeVersion']==args.runtime_version for arm in row['plan']['arms'].values())
    synthetic=copy.deepcopy(row['pageCounts'])
    collection_id=row['record'].get('pageCounting',{}).get('id')
    if collection_id:
        # Genuine saved source/collection identity and window; only QA totals
        # are replaced. This does not authenticate a GAM source or page census.
        synthetic.update(totals=totals,days=[dict(date=row['plan']['report']['startDate'],**totals)],
                         outcomes={k:dict(executedA=v['executedA'],executedB=v['executedB'],notObserved=0)for k,v in totals.items()})
        synthetic['notes'].append('Synthetic QA totals; no received production assignments or authenticated revenue source.')
    cases.append(dict(name=row['name'],version=args.runtime_version,plan=row['plan'],counts=synthetic,collectionId=collection_id,canonical=True))
errors=[]
checks=[]
requests=[]
fail_once = False
collection_id='collection'


def handle(route):
    global fail_once
    request = route.request
    path = urlsplit(request.url).path
    if request.method != 'GET' or not request.url.startswith(host+'/'):
        errors.append(request.url)
        return route.abort()
    requests.append(path)
    if path == '/':
        props={**{key:plan[key]for key in ['identityKey','experimentId','versionId']},'collectionId':collection_id}
        return route.fulfill(content_type='text/html', body='<link rel="stylesheet" href="/panel.css"><div id="fixture"></div>'+
          '<script type="application/json" id="plan-props">'+json.dumps(props)+'</script><script src="/panel.js"></script>')
    if path in ('/panel.css','/panel.js'):
        return route.fulfill(path=OUT/path[1:])
    if path == '/measurement/v2/plans':
        return route.fulfill(json=dict(plans=[plan],defaults=report,sourceError=None))
    if path == '/measurement/v2/plans/'+plan['id']:
        return route.fulfill(json=dict(plan=plan,planSha256='c'*64))
    if path == '/measurement/page-counts':
        if fail_once:
            fail_once = False
            return route.fulfill(status=503, json={})
        return route.fulfill(json=counts)
    errors.append(request.url)
    return route.abort()


def get_csv(page, kind):
    with page.expect_download() as output:
        page.get_by_role('button', name='Download '+kind+' template').click()
    reader = csv.DictReader(io.StringIO(output.value.path().read_text()))
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer,fieldnames=reader.fieldnames)
    writer.writeheader()
    for i,row in enumerate(reader):
        amount,imp,req=('190.08',576000,640000) if i else ('216',720000,800000)
        if kind=='delivery':
            row.update(refresh_bucket='initial', adxRevenue=amount, adxImpressions=imp, requests=req,
                       responses=imp, unfilled=req-imp, measurable=100000, viewable=75000 if i else 58000)
        else:
            row.update(source='fixture source', method='daily controls', pages=100000, withRequest=90000,
                       withoutRequest=10000, unresolvedLabels=0, unresolvedMidnight=0, loadErrors=0,
                       excluded=0, terminalFailures=0, fallbacks=0, checkRequests=req, checkAdxRevenue=amount,
                       checkAdxImpressions=imp)
        writer.writerow(row)
    return dict(name=kind+'.csv',mimeType='text/csv',buffer=buffer.getvalue().encode())


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'), args=['--disable-dev-shm-usage'])
    for width in (1440,390):
        for case in cases:
            plan=case['plan'];counts=case['counts'];collection_id=case['collectionId'];requests.clear()
            page=browser.new_page(viewport={'width':width,'height':860},service_workers='block')
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.route('**/*',handle)
            page.route_web_socket('**/*',lambda socket:socket.close())
            page.goto(host)
            section=page.locator('details').filter(has=page.locator('summary',has_text='AdX revenue comparison'))
            expect(section.locator('summary').first).to_have_text('AdX revenue comparison · '+case['version'])
            section.locator('summary').first.click()
            section.get_by_text('1. Define comparison criteria').click()
            section.get_by_label('Minimum full days').fill('1')
            with page.expect_download() as criteria:
                section.get_by_role('button',name='Save criteria as JSON').click()
            section.get_by_label('Minimum full days').fill('3')
            section.get_by_label('Restore criteria').set_input_files(criteria.value.path())
            expect(section.get_by_label('Minimum full days')).to_have_value('1')
            section.get_by_text('1. Define comparison criteria').click()
            files={kind:get_csv(page,kind) for kind in ('delivery','census')}
            section.get_by_label('GAM delivery CSV').set_input_files(files['delivery'])
            run=section.get_by_role('button',name='Review revenue and coverage')
            run.click()
            expect(section.get_by_role('status')).to_contain_text('Delivery totals only')
            section.get_by_label('Independent page census CSV').set_input_files(files['census'])
            if not collection_id:
                expect(section).to_contain_text('This saved test has no page counting.')
                run.click();expect(section.get_by_role('status')).to_contain_text('Delivery totals only')
                assert '/measurement/page-counts' not in requests
                with page.expect_download()as raw:
                    section.get_by_role('button',name='Download revenue review').click()
                data=json.loads(raw.value.path().read_text())
                assert data['matching'] is False and data['overall']['A']['pageRpm'] is None and data['winner'] is None and data['sourceAuthenticated'] is False
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                section.evaluate("el=>el.scrollIntoView()")
                page.screenshot(path=OUT/(case['name']+'-'+str(width)+'.png'))
                checks.append(dict(width=width,name=case['name'],canonicalSavedPlan=case['canonical'],passed=True))
                page.close();continue
            fail_once=True
            run.click()
            expect(section.get_by_role('alert')).to_contain_text('Could not load assignment receipts')
            expect(section.get_by_role('status')).to_contain_text('Delivery totals only')
            run.click()
            expect(section.locator('.ab-tests-status')).to_contain_text('Independent daily controls reconcile')
            expect(section.locator('tbody tr').first).to_contain_text('-12%')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            section.evaluate("el=>el.scrollIntoView()")
            page.screenshot(path=OUT/(case['name']+'-'+str(width)+'.png'))
            section.get_by_label('Compare by').select_option('refresh_bucket')
            expect(section.get_by_role('combobox',name='Refresh bucket',exact=True)).to_have_value('initial')
            with page.expect_download() as review:
                section.get_by_role('button',name='Download revenue review').click()
            data=json.loads(review.value.path().read_text())
            assert data['sourceAuthenticated'] is False
            assert data['matching'] and data['winner'] is None and abs(data['overall']['delta']['pageRpm']+12)<1e-9
            section.get_by_label('GAM delivery CSV').set_input_files({**files['delivery'],'buffer':b'wrong\n'})
            expect(section.get_by_role('table')).to_have_count(0)
            run.click()
            expect(section.get_by_role('alert')).to_contain_text('template')
            checks.append(dict(width=width,name=case['name'],canonicalSavedPlan=case['canonical'],passed=True))
            page.close()
        # Invalid-response probes leave the genuine saved sources/plans intact.
        for reason in ['mixed','older','prebid','identity','unknown-basis']:
            plan=copy.deepcopy(cases[-1]['plan'])
            if reason=='mixed':plan['arms']['B']['runtimeVersion']='3.40.0'
            elif reason=='older':
                for arm in plan['arms'].values():arm['runtimeVersion']='3.39.0'
            elif reason=='prebid':plan['prebidSha256']='f'*64
            elif reason=='identity':plan['identityKey']='TestId'
            else:plan['report']['revenueBasis']='unknown'
            page=browser.new_page(viewport={'width':width,'height':860},service_workers='block')
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.route('**/*',handle)
            page.route_web_socket('**/*',lambda socket:socket.close());page.goto(host)
            expect(page.get_by_role('heading',name='Selected detailed report')).to_be_visible()
            expect(page.get_by_role('button',name='Review revenue and coverage')).to_have_count(0)
            checks.append(dict(width=width,refusal=reason,passed=True));page.close()
    browser.close()
assert not errors, errors
(OUT/'result.json').write_text(json.dumps({'passed':True,
  'scope':'Actual Detailed UI; genuine saved '+args.runtime_version+' plans/records; synthetic CSV and receipt totals. No ad traffic or authenticated revenue source.',
  'runtimeVersion':args.runtime_version,
  'checks':checks,'pageErrors':errors,'publisherStateUnchanged':saved['publisherStateUnchanged']},indent=2)+'\n')
print('PASS · 1440 / 390 · 3.40.0, saved '+args.runtime_version+' plain/count, refusals, criteria, retry, CSV/JSON and stale review clearing')
