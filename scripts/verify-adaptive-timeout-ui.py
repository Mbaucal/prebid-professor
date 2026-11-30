"""Actual MAIN ConfigPanel/authenticated router + isolated TEST editor; synthetic stores, no ads."""
import base64,json,os,subprocess
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'.generated/adaptive-timeout-ui';OUT.mkdir(parents=True,exist_ok=True)
(OUT/'result.json').unlink(missing_ok=True);(OUT/'failure.json').unlink(missing_ok=True)
process=subprocess.Popen(['node','--experimental-strip-types','--experimental-loader','./tests/support/ts-extension-loader.mjs','scripts/adaptive-timeout-ui-fixture.mjs'],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
fixture=json.loads(process.stdout.readline());assert fixture['ready']
errors=[];external=[];checks=[];held=[];mode={'holdRead':False,'holdSave':False,'loseSave':False,'invalidSave':False}
def send(origin,path,method='GET',body=None):
 process.stdin.write(json.dumps({'origin':origin,'path':path,'method':method,'body':body})+'\n');process.stdin.flush()
 result=json.loads(process.stdout.readline());assert 'error' not in result,result;return result
def api(origin,path,body=None):
 result=send(origin,path,'POST' if body is not None else 'GET',None if body is None else json.dumps(body));assert result['status']==200,result
 return json.loads(base64.b64decode(result['body']))
def fulfill(route,result):route.fulfill(status=result['status'],headers=result['headers'],body=base64.b64decode(result['body']))
def routing(route):
 request=route.request;url=urlsplit(request.url);origin=url.scheme+'://'+url.netloc
 if origin not in [fixture['mainOrigin'],fixture['testOrigin']]:external.append(request.url);route.abort();return
 path=url.path+('?'+url.query if url.query else '')
 settings=path.endswith('/builtin-site-settings') or path=='/test-api/site-runtime'
 if settings and request.method=='POST' and mode['invalidSave'] and json.loads(request.post_data).get('action')=='auction-timeout':
  mode['invalidSave']=False;body=json.loads(request.post_data);body['policy']['minMs']=800.5
  result=send(origin,path,request.method,json.dumps(body));assert result['status']==422,result;fulfill(route,result);return
 if settings and request.method=='GET' and mode['holdRead']:
  mode['holdRead']=False;held.append((route,send(origin,path)));return
 if settings and request.method=='POST' and mode['loseSave'] and json.loads(request.post_data).get('action')=='auction-timeout':
  mode['loseSave']=False;result=send(origin,path,request.method,request.post_data);assert result['status']==200,result
  route.fulfill(status=503,content_type='application/json',body=json.dumps({'error':'Synthetic reply lost after committed save.'}));return
 if settings and request.method=='POST' and mode['holdSave']:
  mode['holdSave']=False;held.append((route,send(origin,path,request.method,request.post_data)));return
 fulfill(route,send(origin,path,request.method,request.post_data))
def check(name,value=True):assert value,name;checks.append(name);print("PASS "+name,flush=True)
def reset(origin,endpoint):
 state=api(origin,endpoint);api(origin,endpoint,{'action':'auction-timeout','revision':state['revision'],'policy':{'enabled':False}})
 state=api(origin,endpoint);runtime=next(r for r in state['runtimes'] if r['version']=='3.25.1')
 api(origin,endpoint,{'action':'version','revision':state['revision'],'runtime':runtime['pin'],'allowPreview':True})
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox','--disable-dev-shm-usage'])
  try:
   for target in ['main','test']:
    origin=fixture[target+'Origin'];endpoint='/api/publishers/alpha-site/builtin-site-settings' if target=='main' else '/test-api/site-runtime'
    for width in [1440,390]:
     reset(origin,endpoint);page=browser.new_page(viewport={'width':width,'height':900});page.route('**/*',routing);page.on('pageerror',lambda error:errors.append(str(error)))
     page.goto(origin+('/' if target=='main' else '/site-workspace#rules'))
     panel=page.get_by_role('region',name='Adaptive auction timeout settings',exact=True)
     expect(panel.get_by_role('heading',name='Adaptive auction timeout',exact=True)).to_be_visible()
     toggle=panel.get_by_role('checkbox',name='Enable adaptive auction timeout',exact=True)
     expect(toggle).not_to_be_checked();expect(toggle).to_be_disabled();check(f'{target} {width}: historical runtime stays OFF and cannot silently enable')
     page.get_by_role('button',name='Script setup',exact=True).click();select=page.get_by_label('Script version',exact=True);expect(select).to_be_enabled()
     value=select.locator('option').evaluate_all("opts=>opts.find(o=>o.value.startsWith('3.26.0:')).value")
     select.select_option(value);page.get_by_role('button',name='Save script setup',exact=True).click();expect(page.get_by_text('Script setup saved.',exact=False)).to_be_visible()
     mode['holdRead']=True
     page.get_by_role('button',name='Auction timing' if target=='main' else 'Unit rules',exact=True).click()
     expect(panel.get_by_text('Loading timeout settings…',exact=True)).to_be_visible();panel.scroll_into_view_if_needed();page.screenshot(path=str(OUT/f'{target}-loading-{width}.png'))
     check(f'{target} {width}: load status precedes editable values');assert len(held)==1;fulfill(*held.pop())
     expect(toggle).to_be_enabled();expect(toggle).not_to_be_checked();toggle.check()
     panel.get_by_label('Maximum local timeout (ms)',exact=True).fill('3200')
     panel.get_by_label('Device',exact=True).select_option('mobile');panel.get_by_label('Connection',exact=True).select_option('slow')
     expect(panel.get_by_text('Local request timeout:',exact=False)).to_contain_text('Mobile device adjustment');expect(panel.get_by_text('Local request timeout:',exact=False)).to_contain_text('Slow connection adjustment')
     mode['holdSave']=True;panel.get_by_role('button',name='Save timeout settings',exact=True).click();expect(panel.get_by_role('button',name='Saving…',exact=True)).to_be_disabled()
     expect(panel.get_by_role('status')).to_contain_text('Saving adaptive timeout settings');expect(panel.get_by_role('status')).to_be_in_viewport(ratio=1);check(f'{target} {width}: pending save never reports success');assert len(held)==1;fulfill(*held.pop())
     expect(panel.get_by_role('status')).to_contain_text('Timeout settings saved for the next generated package')
     panel.get_by_role('heading',name='Adaptive auction timeout',exact=True).scroll_into_view_if_needed();page.screenshot(path=str(OUT/f'{target}-saved-{width}.png'))
     check(f'{target} {width}: no horizontal overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
     page.reload();expect(toggle).to_be_checked();expect(panel.get_by_label('Maximum local timeout (ms)',exact=True)).to_have_value('3200');check(f'{target} {width}: explicit policy survives reload')
     for label in ['Minimum local timeout','Maximum local timeout','Mobile adjustment','Slow connection adjustment','Video adjustment','Each additional position','Maximum position adjustment']:
      field=panel.get_by_label(label+' (ms)',exact=True);saved_value=field.input_value();field.fill(str(float(saved_value)+0.5));panel.get_by_role('button',name='Save timeout settings',exact=True).click()
      expect(panel.get_by_role('status')).to_contain_text(label+' must be a whole number between');expect(panel.get_by_role('status')).to_contain_text(' ms.')
      expect(field).to_have_value(str(float(saved_value)+0.5));expect(panel.get_by_role('button',name='Save timeout settings',exact=True)).to_be_enabled();field.fill(saved_value)
     check(f'{target} {width}: all seven decimal errors name visible fields and units, preserving editable entries')
     panel.get_by_label('Minimum local timeout (ms)',exact=True).fill('4000');panel.get_by_role('button',name='Save timeout settings',exact=True).click();expect(panel.get_by_role('status')).to_contain_text('Minimum local timeout must not exceed Maximum local timeout');check(f'{target} {width}: invalid bounds remain editable')
     panel.get_by_label('Minimum local timeout (ms)',exact=True).fill('800')
     panel.get_by_label('Maximum local timeout (ms)',exact=True).fill('3100');mode['invalidSave']=True;panel.get_by_role('button',name='Save timeout settings',exact=True).click()
     expect(panel.get_by_role('status')).to_contain_text('Minimum local timeout must be a whole number between 100 and 10000 ms.');expect(panel.get_by_label('Maximum local timeout (ms)',exact=True)).to_have_value('3100');expect(panel.get_by_role('button',name='Save timeout settings',exact=True)).to_be_disabled()
     page.screenshot(path=str(OUT/f'{target}-validation-error-{width}.png'));panel.get_by_role('button',name='Discard edits and reload saved settings',exact=True).click();expect(panel.get_by_label('Maximum local timeout (ms)',exact=True)).to_have_value('3200');check(f'{target} {width}: real API422 friendly message preserves draft; explicit reload recovers unchanged saved policy')
     state=api(origin,endpoint);api(origin,endpoint,{'action':'auction-timeout','revision':state['revision'],'policy':{**state['adaptiveTimeout']['policy'],'mobileAdjustmentMs':300}})
     panel.get_by_label('Maximum local timeout (ms)',exact=True).fill('3100');panel.get_by_role('button',name='Save timeout settings',exact=True).click()
     expect(panel.get_by_role('status')).to_contain_text('Your entries are kept');expect(panel.get_by_label('Maximum local timeout (ms)',exact=True)).to_have_value('3100');expect(panel.get_by_role('button',name='Save timeout settings',exact=True)).to_be_disabled();check(f'{target} {width}: real revision conflict preserves draft and prevents stale retry')
     panel.get_by_role('status').scroll_into_view_if_needed();page.screenshot(path=str(OUT/f'{target}-conflict-{width}.png'))
     panel.get_by_role('button',name='Discard edits and reload saved settings',exact=True).click();expect(panel.get_by_label('Maximum local timeout (ms)',exact=True)).to_have_value('3200')
     panel.get_by_label('Maximum local timeout (ms)',exact=True).fill('3000');mode['loseSave']=True;panel.get_by_role('button',name='Save timeout settings',exact=True).click()
     expect(panel.get_by_role('status')).to_contain_text('Synthetic reply lost after committed save');expect(panel.get_by_role('status')).not_to_contain_text('Timeout settings saved');expect(panel.get_by_label('Maximum local timeout (ms)',exact=True)).to_have_value('3000');check(f'{target} {width}: uncertain committed save never claims success or repeats')
     panel.get_by_role('button',name='Discard edits and reload saved settings',exact=True).click();expect(panel.get_by_label('Maximum local timeout (ms)',exact=True)).to_have_value('3000');check(f'{target} {width}: explicit recovery reads durable committed policy')
     panel.get_by_text('Local request timeout:',exact=False).scroll_into_view_if_needed();expect(panel.get_by_text('Local request timeout:',exact=False)).to_be_in_viewport(ratio=1);check(f'{target} {width}: effective value and reason are in the viewport');page.screenshot(path=str(OUT/f'{target}-preview-{width}.png'))
     if target=='main':
      page.get_by_role('button',name='A/B policy comparison',exact=True).click();ab=page.locator('#ab-tests')
      for key in ['off','on','custom']:
       ab.get_by_label('Version A',exact=True).select_option(fixture['abVersions']['historical']);ab.get_by_label('Version B',exact=True).select_option(fixture['abVersions'][key])
       ab.get_by_role('button',name='Check compatibility',exact=True).click();expect(ab.get_by_role('status').filter(has_text='Compatible.')).to_be_visible()
       review=ab.locator('.ab-tests-result .ab-tests-adaptive-policy');expect(review).to_be_visible()
       first=review.locator('tbody tr').first;expect(first.locator('td').nth(0)).to_have_text('Off');expect(first.locator('td').nth(1)).to_have_text('Off' if key=='off' else 'On')
       if key=='off':expect(review.locator('tbody tr')).to_have_count(1)
       else:
        expect(review.get_by_role('row',name='Minimum local timeout (ms)',exact=False)).to_contain_text('2000' if key=='custom' else '800')
        expect(review.get_by_role('row',name='Maximum local timeout (ms)',exact=False)).to_contain_text('2500' if key=='custom' else '4000')
        expect(review).to_contain_text('Not applied (off)')
       check(f'{target} {width}: historical OFF vs3.26 {key} Check displays effective policy')
      ab.get_by_label('Test name',exact=True).fill(f'QA adaptive custom {width}');ab.get_by_label('Version ID',exact=True).fill(f'adaptive_{width}')
      ab.get_by_role('button',name='Save A/B test',exact=True).click();saved=ab.get_by_role('article',name=f'A/B test: QA adaptive custom {width}',exact=True)
      expect(saved.locator('.ab-tests-adaptive-policy')).to_contain_text('2000');expect(saved.locator('.ab-tests-adaptive-policy')).to_contain_text('2500')
      saved.locator('.ab-tests-adaptive-policy').evaluate("element=>element.scrollIntoView({block:'start'})");page.screenshot(path=str(OUT/f'main-ab-policy-{width}.png'));check(f'main {width}: saved A/B card retains effective policy and values')
      check(f'main {width}: A/B policy readout has no horizontal overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
     page.close()
  finally:browser.close()
 check('No uncaught browser errors',not errors);check('No external requests or generated ads',not external)
 (OUT/'result.json').write_text(json.dumps({'passed':True,'count':len(checks),'checks':checks,'pageErrors':errors,'externalRequests':external,'scope':fixture['scope']},indent=2)+'\n')
 print(json.dumps({'passed':len(checks),'pageErrors':len(errors),'externalRequests':len(external)}))
except Exception as error:
 (OUT/'failure.json').write_text(json.dumps({'error':repr(error),'checks':checks,'pageErrors':errors,'externalRequests':external},indent=2)+'\n');raise
finally:process.stdin.close();process.wait(timeout=15)
