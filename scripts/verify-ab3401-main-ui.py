"""Real MAIN panel/router; synthetic saved 3.40.1 releases, intercepted traffic."""
import base64, hashlib, io, json, os, subprocess, zipfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / '.generated/ab3401-main-ui'
OUT.mkdir(parents=True, exist_ok=True)
process = subprocess.Popen(['node', '--experimental-strip-types', '--experimental-loader',
 './tests/support/ts-extension-loader.mjs', 'scripts/ab-tests-main-browser-fixture.mjs', '--runtime-3401'],
 cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
checks, errors, external = [], [], []
mode = {'fail': False}
fixture = json.loads(process.stdout.readline())
origin = fixture['origin']
endpoint = '/api/publishers/alpha-site/ab-tests'

def send(path, method='GET', body=None):
 process.stdin.write(json.dumps({'path': path, 'method': method, 'body': body}) + '\n')
 process.stdin.flush()
 result = json.loads(process.stdout.readline())
 assert 'error' not in result, result
 return result

def route(route):
 request = route.request
 url = urlsplit(request.url)
 if url.netloc != urlsplit(origin).netloc:
  external.append(request.url)
  route.abort()
  return
 if mode['fail'] and url.path == endpoint + '/check':
  mode['fail'] = False
  route.fulfill(status=503, content_type='application/json', body='{"error":"Synthetic check unavailable. Retry."}')
  return
 result = send(url.path + ('?' + url.query if url.query else ''), request.method, request.post_data)
 route.fulfill(status=result['status'], headers=result['headers'], body=base64.b64decode(result['body']))

try:
 with sync_playwright() as p:
  launch = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
  if os.environ.get('CHROMIUM_PATH'):
   launch['executable_path'] = os.environ['CHROMIUM_PATH']
  browser = p.chromium.launch(**launch)
  try:
   for width in [1440, 390]:
    page = browser.new_page(viewport={'width': width, 'height': 900}, accept_downloads=True)
    page.route('**/*', route)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(origin + '/')
    panel = page.locator('#ab-tests')
    field = lambda label: panel.get_by_label(label, exact=True)
    button = lambda label: panel.get_by_role('button', name=label, exact=True)
    expect(field('Version A')).to_have_value(fixture['versions']['alpha-site'][0])
    field('Version B').select_option(fixture['versions']['alpha-site'][1])
    expect(panel).to_contain_text('Use the 3.40.1 package example')
    expect(panel).to_contain_text('Reserve VersionId and Variant for this test at page and slot level.')
    name, test_id = f'3.40.1 UI {width}', f'ui3401_{width}'
    field('Test name').fill(name)
    field('Version ID').fill(test_id)
    mode['fail'] = True
    button('Check compatibility').click()
    expect(panel.get_by_role('alert')).to_contain_text('Synthetic check unavailable')
    expect(field('Test name')).to_have_value(name)
    expect(field('Version B')).to_have_value(fixture['versions']['alpha-site'][1])
    button('Check compatibility').click()
    expect(panel.get_by_role('status').filter(has_text='Compatible. These versions can be compared.')).to_be_visible()
    button('Save A/B test').click()
    article = panel.get_by_role('article', name='A/B test: ' + name, exact=True)
    expect(article).to_be_visible()
    listing = json.loads(base64.b64decode(send(endpoint)['body']))
    summary = next(row for row in listing['tests'] if row['testId'] == test_id)
    record = json.loads(base64.b64decode(send(endpoint + '/' + summary['id'])['body']))['record']
    assert record['loader']['version'] == '1.6.2'
    result = send(endpoint + '/' + record['id'] + '/download')
    data = base64.b64decode(result['body'])
    assert hashlib.sha256(data).hexdigest() == record['bundle']['zipSha256']
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
     readme = archive.read('README.txt').decode()
     assert 'Reserve the GAM keys VersionId and Variant' in readme
     assert 'correct the integration and reload' in readme
     assert all(hashlib.sha256(archive.read(record['arms'][side]['path'])).hexdigest() == record['arms'][side]['sha256'] for side in ['A', 'B'])
    field('Version A').scroll_into_view_if_needed()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
    page.screenshot(path=str(OUT / f'saved-{width}.png'))
    panel.get_by_text('Reserve VersionId and Variant for this test at page and slot level. Competing targeting or native API overrides can hold startup. Correct the integration and reload.', exact=True).scroll_into_view_if_needed()
    page.screenshot(path=str(OUT / f'guidance-{width}.png'))
    page.reload()
    expect(page.locator('#ab-tests').get_by_role('article', name='A/B test: ' + name, exact=True)).to_be_visible()
    checks.append({'width': width, 'guidance': True, 'errorRecovery': True, 'savedLoader': '1.6.2', 'exactZip': True, 'reopened': True, 'noHorizontalOverflow': True})
    page.close()
   assert not errors, errors
   assert not external, external
   state = json.loads(base64.b64decode(send('/__qa/inspect')['body']))
   assert state['unchanged']
   (OUT / 'result.json').write_text(json.dumps({'passed': True, 'checks': checks, 'pageErrors': errors, 'external': external, 'publisherStateUnchanged': True}, indent=2) + '\n')
   print('MAIN 3.40.1 A/B UI: desktop and narrow save/error/reopen/ZIP checks PASS')
  finally:
   browser.close()
finally:
 process.stdin.close()
 process.wait(timeout=20)
