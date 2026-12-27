#!/usr/bin/env python3
"""Isolated Chromium DOM lifetime probes; all network requests are blocked."""
import argparse
import asyncio
import json
import os
from pathlib import Path
from playwright.async_api import async_playwright

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("--out",type=Path,required=True)
OUT=parser.parse_args().out
OUT.mkdir(parents=True,exist_ok=True)
CASES = [
    'unchanged', 'body_innerHTML', 'document_open_write_close',
    'document_open_only', 'frame_script_document_open_write_close', 'documentElement_replace', 'root_innerHTML',
    'text_node_data', 'textContent_replace', 'attribute_change',
    'animation_style', 'animation_child_append', 'frame_remove',
    'frame_reparent_appendChild', 'frame_moveBefore', 'frame_ancestor_moveBefore',
    'srcdoc_navigation', 'srcdoc_same_value', 'src_attribute_change',
    'shadow_innerHTML', 'canvas_paint', 'cssom_rule', 'input_value',
]
JS = r'''async ({caseName, drainBeforeSignal}) => {
  const holder = document.createElement('div');
  const target = document.createElement('div');
  document.body.append(holder, target);
  const f = document.createElement('iframe');
  const html = '<!doctype html><html><head><title>initial</title></head><body><div id="creative"><span id="text">first</span></div><canvas id="canvas" width="2" height="2"></canvas><input id="input" value="first"><style id="sheet"></style><div id="shadow"></div></body></html>';
  const loaded = new Promise(r => f.addEventListener('load', r, {once:true}));
  f.srcdoc = html;
  holder.appendChild(f);
  await loaded;
  const d=f.contentDocument, root=d.documentElement, body=d.body, w=f.contentWindow;
  const shadow=d.querySelector('#shadow').attachShadow({mode:'open'});shadow.innerHTML='<span>first</span>';
  const witness=()=>{switch(caseName){
    case 'shadow_innerHTML':return shadow.innerHTML;
    case 'canvas_paint':return Array.from(d.querySelector('#canvas').getContext('2d').getImageData(0,0,1,1).data);
    case 'cssom_rule':return w.getComputedStyle(d.querySelector('#creative')).color;
    case 'input_value':return d.querySelector('#input').value;
    default:return null;}};
  const contentBefore=witness();
  const records = {}, callbacks = {}, observers = {};
  let realmState=null;
  const brief = rs => rs.map(r => ({type:r.type, target:r.target.nodeName, added:r.addedNodes.length, removed:r.removedNodes.length, attribute:r.attributeName}));
  for (const [name, node, options] of [
    ['document_child',d,{childList:true,subtree:true}],
    ['root_child',root,{childList:true,subtree:true}],
    ['document_full',d,{childList:true,subtree:true,characterData:true,attributes:true}],
    ['root_full',root,{childList:true,subtree:true,characterData:true,attributes:true}],
    ['frame_owner_full',document,{childList:true,subtree:true,characterData:true,attributes:true}],
    ['frame_realm_document_child',d,{childList:true,subtree:true}],
  ]) {
    records[name]=[]; callbacks[name]=0;
    if(name==='frame_realm_document_child') {
      w.__probeRealm={records:records[name], callbacks:0};realmState=w.__probeRealm;

      const cb=w.Function('rs', 'globalThis.__probeRealm.callbacks++; globalThis.__probeRealm.records.push(...rs.map(r => ({type:r.type,target:r.target.nodeName,added:r.addedNodes.length,removed:r.removedNodes.length,attribute:r.attributeName})));');
      observers[name]=new w.MutationObserver(cb);
    } else observers[name]=new MutationObserver(rs=>{callbacks[name]++;records[name].push(...brief(rs));});
    observers[name].observe(node,options);
  }
  let supported=true;
  let error=null;
  try {
    switch(caseName) {
      case 'unchanged': break;
      case 'body_innerHTML': body.innerHTML='<p>replacement</p>'; break;
      case 'document_open_write_close': d.open();d.write('<!doctype html><html><head><title>rewritten</title></head><body><p>replacement</p></body></html>');d.close(); break;
      case 'document_open_only':d.open();break;
      case 'frame_script_document_open_write_close':w.eval("document.open();document.write('<!doctype html><html><head></head><body>replacement</body></html>');document.close();");break;
      case 'documentElement_replace': {const r=d.createElement('html');r.innerHTML='<head></head><body>replacement</body>';d.replaceChild(r,root);break;}
      case 'root_innerHTML':root.innerHTML='<head></head><body>replacement</body>';break;
      case 'text_node_data':d.querySelector('#text').firstChild.data='replacement';break;
      case 'textContent_replace':d.querySelector('#text').textContent='replacement';break;
      case 'attribute_change':d.querySelector('#creative').setAttribute('data-creative','replacement');break;
      case 'animation_style':d.querySelector('#creative').style.transform='translateX(1px)';break;
      case 'animation_child_append':d.querySelector('#creative').appendChild(d.createElement('i'));break;
      case 'frame_remove':f.remove();break;
      case 'frame_reparent_appendChild':target.appendChild(f);break;
      case 'frame_moveBefore':if(target.moveBefore) target.moveBefore(f,null);else supported=false;break;
      case 'frame_ancestor_moveBefore':if(target.moveBefore) target.moveBefore(holder,null);else supported=false;break;
      case 'srcdoc_navigation':f.srcdoc='<html><body>replacement</body></html>';break;
      case 'srcdoc_same_value':f.srcdoc=html;break;
      case 'src_attribute_change':f.src='about:blank#new';break;
      case 'shadow_innerHTML':shadow.innerHTML='<strong>replacement</strong>';break;
      case 'canvas_paint':{const c=d.querySelector('#canvas').getContext('2d');c.fillStyle='red';c.fillRect(0,0,2,2);break;}
      case 'cssom_rule':d.querySelector('#sheet').sheet.insertRule('#creative {color: rgb(255, 0, 0)}');break;
      case 'input_value':d.querySelector('#input').value='replacement';break;
      default:throw new Error('unknown case');
    }
  } catch(e) {error=String(e);}
  const snap = () => {
    let currentDoc=null, currentRoot=null, currentBody=null, currentWindow=null;
    try {currentDoc=f.contentDocument;currentRoot=currentDoc?.documentElement;currentBody=currentDoc?.body;currentWindow=f.contentWindow;} catch(e) {}
    return {sameDocument:currentDoc===d,sameWindow:currentWindow===w,sameRoot:currentRoot===root,sameBody:currentBody===body,
      staleDocumentIsConnected:d.isConnected,staleRootIsConnected:root.isConnected,staleBodyIsConnected:body.isConnected,
      frameIsConnected:f.isConnected,frameParentUnchanged:f.parentNode===holder,holderParentUnchanged:holder.parentNode===document.body};
  };
  const contentAfter=witness();
  const sameTurnIdentity=snap();
  const taken={};
  if(drainBeforeSignal)for(const[name,mo]of Object.entries(observers))taken[name]=brief(mo.takeRecords());
  callbacks.frame_realm_document_child=realmState.callbacks;
  const callbackAtSignal={...callbacks};
  await new Promise(r=>setTimeout(r,100));
  const afterWaitIdentity=snap();
  callbacks.frame_realm_document_child=realmState.callbacks;
  const callbackAfterWait={...callbacks};
  const delivered={};for(const[name,rs]of Object.entries(records))delivered[name]=[...rs];
  // Test an observer's continuing ability to observe the *same* stale Document after open/replacement.
  const survivorBefore={...callbacks};
  if(['document_open_write_close','document_open_only','frame_script_document_open_write_close'].includes(caseName)) {
    const marker=d.createElement('aside');
    if(d.documentElement)d.documentElement.appendChild(marker);else d.appendChild(d.createElement('html'));
    await Promise.resolve();
  }
  callbacks.frame_realm_document_child=realmState.callbacks;
  const survivorCallbacks={};for(const name of Object.keys(callbacks))survivorCallbacks[name]=callbacks[name]-survivorBefore[name];
  for(const mo of Object.values(observers))mo.disconnect();
  f.remove();holder.remove();target.remove();
  return {case:caseName,drainBeforeSignal,supported,error,contentBefore,contentAfter,sameTurnIdentity,taken,callbackAtSignal,callbackAfterWait,delivered,afterWaitIdentity,survivorCallbacks};
}'''

async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True, args=['--no-sandbox','--disable-background-networking'])
        context=await browser.new_context()
        requests=[]
        async def block(route):
            requests.append(route.request.url)
            await route.abort()
        await context.route('**/*', block)
        page=await context.new_page()
        await page.goto('about:blank')
        await page.evaluate('document.body.innerHTML=""')
        results=[]
        for case in CASES:
            for drain in [True,False]:
                result=await page.evaluate(JS, {'caseName':case,'drainBeforeSignal':drain})
                results.append(result)
                counts={k:len(v) for k,v in (result['taken'] if drain else result['delivered']).items()}
                print(json.dumps({'case':case,'drain':drain,'records':counts,'identity':result['sameTurnIdentity'],'survivor':result['survivorCallbacks']}),flush=True)
        output={'browser':browser.version,'networkRequestsAborted':requests,'cases':results}
        (OUT/'results.json').write_text(json.dumps(output,indent=2)+'\n')
        await browser.close()
    run_assertions(output)

def run_assertions(output):
    lookup={(r['case'],r['drainBeforeSignal']):r for r in output['cases']}
    assertions=[]
    def check(name,value):
        assertions.append({'name':name,'pass':bool(value)})
    for r in output['cases']:
        check(f"{r['case']}:{r['drainBeforeSignal']}:no_error",r['error'] is None)
        check(f"{r['case']}:{r['drainBeforeSignal']}:callback_not_yet_at_signal",not any(r['callbackAtSignal'].values()))
        if r['drainBeforeSignal']:
            check(f"{r['case']}:takeRecords_drains_callbacks",not any(r['callbackAfterWait'].values()))
    r=lookup[('unchanged',True)]
    check('positive:unchanged_identity',all(r['sameTurnIdentity'][k] for k in ['sameDocument','sameWindow','sameRoot','sameBody','staleDocumentIsConnected','staleRootIsConnected','staleBodyIsConnected','frameIsConnected']))
    check('positive:unchanged_no_mutation_records',not any(r['taken'].values()))
    for name in ['body_innerHTML','document_open_write_close','document_open_only','frame_script_document_open_write_close','documentElement_replace','root_innerHTML','textContent_replace','animation_child_append']:
        r=lookup[(name,True)]
        check(f'{name}:document_child_sees_sync',bool(r['taken']['document_child']))
        r=lookup[(name,False)]
        check(f'{name}:document_child_callback_eventually',r['callbackAfterWait']['document_child']>0)
    for name in ['document_open_write_close','document_open_only','frame_script_document_open_write_close']:
        r=lookup[(name,True)]
        check(f'{name}:same_document_and_window',r['sameTurnIdentity']['sameDocument'] and r['sameTurnIdentity']['sameWindow'])
        check(f'{name}:stale_document_still_connected',r['sameTurnIdentity']['staleDocumentIsConnected'])
        check(f'{name}:document_observer_survives',r['survivorCallbacks']['document_child']>0)
        check(f'{name}:frame_realm_observer_sees_sync',bool(r['taken']['frame_realm_document_child']))
        check(f'{name}:frame_realm_observer_survives',r['survivorCallbacks']['frame_realm_document_child']>0)
        check(f'{name}:frame_realm_callback_without_drain',lookup[(name,False)]['callbackAfterWait']['frame_realm_document_child']>0)
    r=lookup[('documentElement_replace',True)]
    check('documentElement_replace:root_observer_misses_own_removal',not r['taken']['root_child'])
    for name in ['text_node_data','attribute_change','animation_style']:
        r=lookup[(name,True)]
        check(f'{name}:child_only_misses',not r['taken']['document_child'])
        check(f'{name}:full_observer_sees',bool(r['taken']['document_full']))
    for name in ['frame_remove','frame_reparent_appendChild','frame_moveBefore','frame_ancestor_moveBefore','srcdoc_navigation','srcdoc_same_value','src_attribute_change']:
        r=lookup[(name,True)]
        check(f'{name}:document_observer_misses',not r['taken']['document_full'])
        check(f'{name}:owner_document_sees',bool(r['taken']['frame_owner_full']))
    for name in ['srcdoc_navigation','srcdoc_same_value']:
        r=lookup[(name,True)]
        check(f'{name}:identity_unchanged_at_signal',r['sameTurnIdentity']['sameDocument'] and r['sameTurnIdentity']['sameRoot'] and r['sameTurnIdentity']['frameIsConnected'])
        check(f'{name}:eventual_new_document',not r['afterWaitIdentity']['sameDocument'])
    for name in ['frame_moveBefore','frame_ancestor_moveBefore']:
        r=lookup[(name,True)]
        check(f'{name}:supported',r['supported'])
        check(f'{name}:document_identity_and_connectivity_preserved',r['sameTurnIdentity']['sameDocument'] and r['sameTurnIdentity']['frameIsConnected'])
    for name in ['shadow_innerHTML','canvas_paint','cssom_rule','input_value']:
        r=lookup[(name,True)]
        check(f'{name}:visible_content_changed',r['contentBefore']!=r['contentAfter'])
        check(f'{name}:all_document_observers_miss',not any(r['taken'].values()))
        check(f'{name}:identity_unchanged',r['sameTurnIdentity']['sameDocument'] and r['sameTurnIdentity']['sameRoot'] and r['sameTurnIdentity']['sameBody'] and r['sameTurnIdentity']['frameIsConnected'])
    check('network:no_requests',not output['networkRequestsAborted'])
    summary={'total':len(assertions),'passed':sum(x['pass'] for x in assertions),'failed':[x['name'] for x in assertions if not x['pass']],'assertions':assertions}
    (OUT/'assertions.json').write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps({k:v for k,v in summary.items() if k!='assertions'}),flush=True)
    if summary['failed']:raise SystemExit(1)

if __name__=='__main__':asyncio.run(main())
