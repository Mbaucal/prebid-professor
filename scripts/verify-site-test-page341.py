"""341 test-page transport/diagnostics; controlled CMP/GPT, original native SDK, no paid traffic."""
import json,os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).resolve().parent.parent
out=root/'.generated/test-page341-evidence'
headers=json.loads((out/'headers.json').read_text())
gpt="""(()=>{const pending=window.googletag.cmd.slice(),handlers={};
const slot={getSlotElementId:()=>window.__fixtureSlotId,getAdUnitPath:()=>'/987/custom/exact'};
const service={getSlots:()=>[slot],addEventListener:(name,fn)=>{(handlers[name]||(handlers[name]=[])).push(fn)}};
window.googletag={apiReady:true,cmd:{push:fn=>fn()},pubads:()=>service,openConsole:()=>{}};
pending.forEach(fn=>fn());
setTimeout(()=>{(handlers.slotRequested||[]).forEach(fn=>fn({slot}));(handlers.slotRenderEnded||[]).forEach(fn=>fn({slot,isEmpty:true}));},0);
})();"""
results=[]
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,executable_path=os.getenv('SITE_TEST_PAGE_CHROMIUM')or('/tmp/chromium'if Path('/tmp/chromium').exists()else None),args=['--no-sandbox'])
 for width in (1440,390):
  for kind in ('native','off','inactive'):
   context=browser.new_context(viewport={'width':width,'height':900});page=context.new_page();errors=[];network=[];blocked=[]
   context.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('Use visible report');}}})")
   page.on('pageerror',lambda error:errors.append(str(error)))
   def route(r):
    if r.request.url=='https://preview.fixture.invalid/test-page':r.fulfill(status=200,headers=headers,body=(out/(kind+'.html')).read_text())
    elif r.request.url=='https://securepubads.g.doubleclick.net/tag/js/gpt.js':
     network.append(r.request.url);r.fulfill(status=200,headers={'content-type':'application/javascript','access-control-allow-origin':'*'},body=gpt)
    else:blocked.append(r.request.url);r.abort()
   page.route('**/*',route);page.goto('https://preview.fixture.invalid/test-page')
   assert not network
   assert page.evaluate("typeof window.__AD_AB_SDK_341==='undefined'")
   page.get_by_role('button',name='Start test',exact=True).click()
   expect(page.locator('[data-asset="ads"]')).to_have_text('ads: ready',timeout=20000)
   if kind=='inactive':
    assert page.evaluate("typeof window.googletag==='undefined'&&typeof window.pbjs==='undefined'&&typeof window.__AD_AB_SDK_341==='undefined'&&window.__inactiveSavedScriptLoaded===true")
    expect(page.locator('[data-summary]')).to_contain_text('GPT and Prebid were not started')
    assert not network
   else:
    expect(page.locator('[data-metric="gpt"]')).to_have_text('1 / 1')
    expect(page.locator('[data-metric="requests"]')).to_have_text('1 / 1')
    if kind=='native':
     expect(page.locator('[data-asset="prebid"]')).to_have_text('prebid: waiting for wrapper')
     assert page.evaluate("window.__fixtureWrapperJoin.status==='idle'&&typeof window.pbjs==='undefined'&&window.__AD_AB_SDK_341.rootLease.snapshot().requests===0")
     assert page.evaluate("__fixtureCmpDecision()")=='ready'
     expect(page.locator('[data-asset="prebid"]')).to_have_text('prebid: ready',timeout=10000)
     assert page.evaluate("window.__fixtureOwnedNative===true&&window.pbjs.libLoaded===true&&window.__AD_AB_SDK_341.rootLease.snapshot().transport==='verified-embedded-bytes'")
     assert page.evaluate("(()=>{const d=Object.getOwnPropertyDescriptor(window,'__AD_AB_SDK_341');return !d.writable&&!d.configurable&&Object.isFrozen(d.value)&&Object.keys(d.value).length===7&&!('assetBytes'in d.value)})()")
    else:assert page.evaluate("typeof window.pbjs==='undefined'&&typeof window.__AD_AB_SDK_341==='undefined'")
   page.get_by_role('button',name='Copy report',exact=True).click();page.locator('[data-report]').wait_for(state='visible');report=json.loads(page.locator('[data-report]').input_value())
   if kind!='inactive':
    unit=report['units'][0];assert unit['id']=='SavedL'and unit['logicalId']=='SavedL'and unit['domId']=='authored-D'and unit['pathOk']and unit['requests']==1
    assert unit['nativeIds']==(['native-N']if kind=='native'else['authored-D'])
    assert not report['additionalSlots'];assert len(network)==1
   assert not blocked,blocked
   assert not errors,errors
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), 'horizontal page overflow'
   page.evaluate('scrollTo(0,0);document.activeElement.blur()')
   page.screenshot(path=str(out/(kind+'-'+str(width)+'.png')),full_page=False)
   results.append({'kind':kind,'width':width,'passed':True,'browser':browser.version,'externalAdRequests':0,'controlledGptLoads':len(network),'report':report})
   context.close()
 browser.close()
(out/'result.json').write_text(json.dumps({'scope':__doc__,'runs':results},indent=2));print(json.dumps({'passed':len(results),'liveAdRequests':0,'evidence':str(out/'result.json')}))
