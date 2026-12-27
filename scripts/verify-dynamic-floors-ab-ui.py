"""3.32 dynamic model A/B labels, save/retry and saved-byte actions, using existing React panels and strict offline API fixture."""
import base64,hashlib,io,json,os,re,subprocess,zipfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'.generated/dynamic-floors-ab-ui';OUT.mkdir(parents=True,exist_ok=True)
for name in ['result.json','failure.json']:(OUT/name).unlink(missing_ok=True)
process=subprocess.Popen(['node','--experimental-strip-types','--experimental-loader','./tests/support/ts-extension-loader.mjs','scripts/dynamic-floors-ab-ui-fixture.mjs'],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
fixture=json.loads(process.stdout.readline());assert fixture['ready'];origin=fixture['origin'];base=fixture['base']
checks=[];errors=[];external=[];held=[];mode={'hold':False,'failSave':False}
def send(path,method='GET',body=None):
 process.stdin.write(json.dumps({'path':path,'method':method,'body':body})+'\n');process.stdin.flush()
 result=json.loads(process.stdout.readline());assert 'error' not in result,result;return result
def fulfill(route,value):route.fulfill(status=value['status'],headers=value['headers'],body=base64.b64decode(value['body']))
def route_handler(route):
 req=route.request;url=urlsplit(req.url)
 if url.netloc!=urlsplit(origin).netloc:external.append(req.url);route.abort();return
 path=url.path+('?'+url.query if url.query else '')
 if mode['hold'] and req.method=='GET' and path==base:
  mode['hold']=False;held.append(route);return
 if mode['failSave'] and req.method=='POST' and path==base:
  mode['failSave']=False;route.fulfill(status=503,content_type='application/json',body=json.dumps({'error':'Synthetic save unavailable. Retry.'}));return
 fulfill(route,send(path,req.method,req.post_data))
def check(name,value=True):assert value,name;checks.append(name)
def shot(page,name,width):
 check(f'{width} {name} has no horizontal overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
 page.screenshot(path=str(OUT/f'{name}-{width}.png'))
try:
 with sync_playwright() as p:
  launch={'headless':True,'args':['--no-sandbox','--disable-dev-shm-usage']}
  if os.environ.get('CHROMIUM_PATH'):launch['executable_path']=os.environ['CHROMIUM_PATH']
  browser=p.chromium.launch(**launch)
  for width in [1440,390]:
   page=browser.new_page(viewport={'width':width,'height':1000},accept_downloads=True)
   page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>{window.copiedCommand=v;}}});")
   page.route('**/*',route_handler);page.on('pageerror',lambda e:errors.append(str(e)))
   mode['hold']=True;page.goto(origin+'/')
   panel=page.locator('#ab-tests')
   expect(panel.get_by_text('Loading A/B tests…',exact=True)).to_be_visible();shot(page,'loading',width)
   assert len(held)==1;fulfill(held.pop(),send(base))
   A=panel.get_by_label('Version A',exact=True);B=panel.get_by_label('Version B',exact=True)
   expect(A).to_have_value(fixture['versions'][0]);B.select_option(fixture['versions'][2])
   panel.get_by_role('button',name='Check compatibility',exact=True).click()
   expect(panel.get_by_role('status')).to_contain_text('generate both versions with script 3.32.0');shot(page,'mixed-refusal',width)
   expect(panel.get_by_role('button',name='Save A/B test',exact=True)).to_be_disabled()
   B.select_option(fixture['versions'][1]);name=f'Dynamic model comparison {width}'
   panel.get_by_label('Test name',exact=True).fill(name);panel.get_by_label('Version ID',exact=True).fill(f'floors_{width}')
   panel.get_by_role('button',name='Check compatibility',exact=True).click()
   expect(panel.get_by_role('status').filter(has_text='Compatible. These versions can be compared.')).to_be_visible()
   expect(panel.get_by_role('rowheader',name='Dynamic price floors',exact=False)).to_be_visible()
   expect(panel.get_by_role('rowheader',name='Floor model URL',exact=False)).to_be_visible()
   expect(panel.get_by_text('https://publisher.example.invalid/floors/model-v1.json',exact=True)).to_be_visible()
   check(f'{width} effective model differences have plain labels',panel.get_by_text('Other settings',exact=True).count()==0)
   panel.get_by_role('heading',name='Summary of differences',exact=True).evaluate("node=>node.scrollIntoView({block:'start'})")
   shot(page,'model-differences',width)
   mode['failSave']=True;panel.get_by_role('button',name='Save A/B test',exact=True).click()
   expect(panel.get_by_role('alert')).to_contain_text('Synthetic save unavailable');shot(page,'save-error',width)
   expect(panel.get_by_label('Version ID',exact=True)).to_have_value(f'floors_{width}')
   panel.get_by_role('button',name='Save A/B test',exact=True).click()
   item=panel.get_by_role('article',name='A/B test: '+name,exact=True);expect(item).to_contain_text('GAM key VersionId');expect(item).not_to_contain_text('GAM key TestId')
   item.scroll_into_view_if_needed();shot(page,'saved-version-id',width)
   with page.expect_download() as waiting:item.get_by_role('button',name='Download A/B ZIP',exact=True).click()
   download=waiting.value;archive=zipfile.ZipFile(download.path());files={n:archive.read(n) for n in archive.namelist()}
   check(f'{width} downloaded ZIP has neutral owned output',not any(re.search(b'tessera',v,re.I) for v in files.values()))
   check(f'{width} loader is pinned 1.5.0 and uncounted',b'ad-ab-loader 1.5.0' in files['ads.js'] and b'pageCounting' not in files['ads.js'])
   page.get_by_role('button',name='Diagnostics',exact=True).click();expect(page.get_by_role('heading',name='Debug Console',exact=True)).to_be_visible()
   page.get_by_label('Find command',exact=True).fill('A/B and bid cache inspect')
   card=page.get_by_role('article').filter(has=page.get_by_role('heading',name='A/B and bid cache inspect',exact=True));expect(card).to_have_count(1)
   card.get_by_role('button',name='Copy command',exact=True).click();expect(card.get_by_role('button',name='✓ Copied',exact=True)).to_be_visible()
   command=page.evaluate('window.copiedCommand');check(f'{width} actually copied command has only neutral names',not re.search('tessera',command,re.I) and '__AD_BID_CACHE' in command)
   card.get_by_text('Preview command',exact=True).click();expect(card.locator('pre')).to_have_text(command);shot(page,'debug-neutral-copy',width)
   with page.expect_download() as waiting:card.get_by_role('button',name='Download .js',exact=True).click()
   check(f'{width} downloaded debug equals copied command',Path(waiting.value.path()).read_text()==command)
   page.close()
  browser.close()
 check('No external requests or browser errors',not external and not errors)
 sources={name:hashlib.sha256((ROOT/name).read_bytes()).hexdigest() for name in ['src/components/AbTestsPanel.tsx','src/debug/bid-viewability-inspect.mjs','worker/experiments/ab-bundle.mjs','worker/experiments/ab-loader-1.5.0.mjs','tests/support/runtime332-ab-fixtures.mjs','scripts/dynamic-floors-ab-ui-fixture.mjs','scripts/verify-dynamic-floors-ab-ui.py']}
 (OUT/'result.json').write_text(json.dumps({'passed':True,'checks':checks,'external':external,'errors':errors,'scope':fixture['scope'],'sources':sources},indent=2))
 print(json.dumps({'passed':True,'checks':len(checks),'evidence':str(OUT)}))
except Exception as e:
 (OUT/'failure.json').write_text(json.dumps({'error':str(e),'checks':checks,'external':external,'errors':errors},indent=2));raise
finally:
 process.stdin.close();process.terminate();process.wait(timeout=15)
