"""Actual Export UI, saved handoff bytes and verified ZIP route; local fixtures only."""
import functools,json,os,threading,zipfile
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'.generated/export-cmp338'
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(OUT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_address[1]}'
results=[]
try:
 with sync_playwright()as pw:
  browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
  for width in [1440,390]:
   context=browser.new_context(viewport={'width':width,'height':1000},accept_downloads=True);page=context.new_page();errors=[]
   page.on('pageerror',lambda error:errors.append(str(error)))
   page.goto(origin);select=page.get_by_role('combobox',name='Release version');full=page.get_by_role('button',name='Download full ZIP',exact=True)
   handoff=page.locator('.export-card-wide').filter(has=page.get_by_role('heading',name='Full HTML handoff'))
   expect(full).to_be_enabled();text=handoff.locator('pre').inner_text()
   assert text.index('/prebid.js')<text.index('/ads.min.js'),'Legacy export order changed'
   observed=['legacy-order']
   for version in ['3.38.0','3.38.1','3.38.2']:
    row=page.evaluate('version=>__exportFixture.cases.find(row=>row.version===version)',version)
    page.evaluate('__exportFixture.hold()');select.select_option(row['id']);page.wait_for_function('__exportHold.started')
    expect(full).to_be_disabled();expect(handoff.get_by_role('button',name='Copy',exact=True)).to_be_disabled()
    page.evaluate('__exportHold.release()');expect(full).to_be_enabled();expect(handoff.locator('pre')).to_have_text(row['files']['implementation.html'])
    handoff.get_by_role('button',name='Copy',exact=True).click();assert page.evaluate('__copied')==row['files']['implementation.html']
    try:
     with page.expect_download(timeout=5000)as captured:full.click()
    except Exception:
     print(json.dumps({'version':version,'width':width,'calls':page.evaluate('__exportFixture.calls'),'alerts':page.locator('.config-error').all_text_contents()}),flush=True)
     raise
    saved=OUT/f'{version}-{width}.zip';captured.value.save_as(saved)
    with zipfile.ZipFile(saved)as archive:
     assert archive.read('README.txt').decode()==row['files']['README.txt'],'Saved README was reconstructed'
     assert archive.read('implementation.html').decode()==row['files']['implementation.html']
     assert ('integration/manifest.json'in archive.namelist())is row['managed']
    assert page.evaluate('id=>__exportFixture.calls.some(path=>path.endsWith(id+"/index"))',row['id'])
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'Export layout overflowed the viewport'
    page.screenshot(path=str(OUT/f'{version}-{width}.png'),full_page=True);observed.append(version+'-saved-handoff-and-zip')
   page.evaluate('__exportFixture.fail()');page.get_by_role('button',name='Refresh',exact=True).click()
   expect(page.get_by_role('alert')).to_contain_text('Synthetic setup error');expect(full).to_be_disabled()
   page.get_by_role('button',name='Refresh',exact=True).click();expect(full).to_be_enabled();observed.append('error-refresh-recovery')
   select.select_option(page.evaluate('__exportFixture.releases[0].id'));expect(full).to_be_enabled()
   expect(handoff.locator('pre')).to_contain_text('/prebid.js');text=handoff.locator('pre').inner_text();assert text.index('/prebid.js')<text.index('/ads.min.js');observed.append('return-to-legacy')
   ids=page.evaluate('Object.fromEntries(__exportFixture.cases.map(row=>[row.version,row.id]))')
   page.evaluate("__exportFixture.hold('3.38.0')");select.select_option(ids['3.38.0']);page.wait_for_function('__exportHold.started')
   select.select_option(ids['3.38.2']);expect(full).to_be_enabled();expect(handoff.locator('pre')).to_contain_text('Saved 3.38.2 instructions')
   page.evaluate('__exportHold.release()');expect(handoff.locator('pre')).to_contain_text('Saved 3.38.2 instructions');observed.append('stale-source-response-ignored')
   page.evaluate("__exportFixture.promote('3.38.1');__exportFixture.hold('3.38.1')")
   page.get_by_role('button',name='Refresh',exact=True).click();page.wait_for_function('__exportHold.started');expect(full).to_be_disabled()
   page.evaluate('__exportHold.release()');expect(full).to_be_enabled();expect(handoff.locator('pre')).to_contain_text('Saved 3.38.1 instructions')
   assert not page.evaluate(r'__exportFixture.calls.some(path=>/\/current\/(config.json|implementation.html)$/.test(path))'),'Mutable channel setup was fetched'
   observed.append('current-channel-bound-to-immutable-release')
   assert not errors,errors
   results.append({'width':width,'passed':True,'cases':observed,'pageErrors':errors,'adLibraryExecutions':0});context.close()
  browser.close()
 (OUT/'result.json').write_text(json.dumps({'passed':True,'scope':'Actual React panel; synthetic immutable files and HTTP; no ad libraries or hosted actions','results':results},indent=2)+'\n')
 print(json.dumps({'passed':True,'widths':[1440,390],'cases':sum(len(row['cases'])for row in results)}))
finally:server.shutdown();server.server_close()
