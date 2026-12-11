"""Literal-ID reserved-height selectors with active React IDs absent; no network."""
import json,subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent
out=root/'.generated/managed3341-style-evidence';out.mkdir(parents=True,exist_ok=True)
ids=['P.1','5.banner<"','quote"slash\\path/sub:slot()','constructor','__proto__','star*!']
source="import {managedMinHeightCss} from './worker/runtime-3341/styles.mjs'; console.log(JSON.stringify(managedMinHeightCss(JSON.parse(process.argv[1]).map(id=>({id,sizeMap:[{viewport:[0,0],sizes:[[300,250],[300,600]]},{viewport:[1000,0],sizes:[[728,90]]}]})))));"
css=json.loads(subprocess.check_output(['node','--input-type=module','-e',source,json.dumps(ids)],cwd=root,text=True))
checks=[]
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True)
 for width,expected in [(390,600),(1280,90)]:
  page=browser.new_page(viewport={'width':width,'height':900});external=[]
  page.route('**/*',lambda route:(external.append(route.request.url),route.abort()))
  page.set_content('<!doctype html><style>body{font:14px sans-serif} [data-ad-position]{outline:1px solid #a5b4fc;background:#eef2ff;margin-bottom:8px;overflow-wrap:anywhere}'+css+'</style><main></main>')
  result=page.evaluate('''({ids,expected})=>{const nodes=[];for(const id of ids)for(let n=0;n<2;n++){const div=document.createElement('div');div.dataset.adPosition=id;div.textContent=id+' — retained instance '+(n+1);document.querySelector('main').append(div);nodes.push(div);}const before=nodes.map(node=>getComputedStyle(node).minHeight);for(let i=0;i<nodes.length;i+=2)nodes[i].id=ids[i/2];const active=nodes.map(node=>getComputedStyle(node).minHeight);nodes.forEach(node=>node.removeAttribute('id'));const after=nodes.map(node=>getComputedStyle(node).minHeight);return{before,active,after,bodyDisplay:getComputedStyle(document.body).display};}''',{'ids':ids,'expected':expected})
  for phase in ['before','active','after']:assert result[phase]==[f'{expected}px']*len(ids)*2,(width,phase,result)
  assert result['bodyDisplay']=='block',result
  assert not external,external
  checks.append({'width':width,'expectedMinHeight':expected,'literalIds':ids,'instances':len(ids)*2,'passed':True})
  page.screenshot(path=str(out/f'positions-{width}.png'));page.close()
 browser.close()
(out/'report.json').write_text(json.dumps({'passed':True,'networkPassThrough':0,'checks':checks},indent=2));print(json.dumps(checks,indent=2))
