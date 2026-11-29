"""Real Chromium transport of exact new ZIP bytes; all origins/demand are synthetic.
Native frozen3.25.1/Prebid execution is a separate root integration proof.
"""
import hashlib,io,json,os,sys,zipfile
from pathlib import Path
from datetime import datetime,timezone
from playwright.sync_api import sync_playwright
if len(sys.argv)!=2:raise SystemExit('Use prepared fixture directory')
out=Path(sys.argv[1]).resolve();manifest=json.loads((out/'manifest.json').read_text());bundles={}
for name,entry in manifest['bundles'].items():
 raw=(out/(name+'.zip')).read_bytes();assert hashlib.sha256(raw).hexdigest()==entry['zipSha256']==entry['record']['bundle']['zipSha256']
 with zipfile.ZipFile(io.BytesIO(raw)) as z:files={i.filename:z.read(i) for i in z.infolist()}
 for file in entry['record']['bundle']['files']:assert hashlib.sha256(files[file['path']]).hexdigest()==file['sha256']
 bundles[name]=(entry['record'],files)
checks=[]
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True)
 for case in ['normal','fallback','failed-both','blocked','forced','duplicate','uncounted','foreign-origin','hostile-fetch']:
  context=browser.new_context();page=context.new_page();receipts=[];escaped=[];errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  context.add_cookies([{'name':'must_not_send','value':'private','domain':'tessera.example','path':'/','secure':True,'sameSite':'None'}])
  page.clock.install(time=datetime(2026,11,29,10,0,0,tzinfo=timezone.utc))
  record,files=bundles['uncounted' if case=='uncounted' else 'counted']
  origin='https://foreign.example' if case=='foreign-origin' else 'https://publisher.example'
  page.add_init_script("""(()=>{const native=crypto.getRandomValues.bind(crypto);crypto.getRandomValues=function(a){if(a.length===1){a[0]=4294967295;return a;}return native(a);};
   const values={};const service={setTargeting(k,v){values[k]=[].concat(v);return this;},clearTargeting(k){if(arguments.length)delete values[k];else for(const n in values)delete values[n];return this;},getTargeting(k){return values[k]||[];},getSlots(){return[];},refresh(){return this;}};
   window.googletag={cmd:{push(fn){fn();}},pubads(){return service;},display(){},setConfig(){}};
  })()""")
  if case=='hostile-fetch':page.add_init_script("Object.defineProperty(window,'fetch',{get(){throw new Error('extension blocked fetch');}});")
  def route(r):
   req=r.request;url=req.url
   if url.startswith(origin+'/'):
    script='<script src="https://cdn.example/ads.js"></script>'
    r.fulfill(status=200,content_type='text/html',body='<html><head>'+script+'</head><body>synthetic counting</body></html>');return
   if url.startswith('https://cdn.example/'):
    path=url.split('https://cdn.example/',1)[1].split('?',1)[0]
    fail=case in ['fallback','failed-both'] and path==record['arms']['B']['path'] or case=='failed-both' and path==record['arms']['A']['path']
    r.fulfill(status=503 if fail else 200,headers={'access-control-allow-origin':'*','content-type':'application/javascript'},body=b'' if fail else files.get(path,b''));return
   if url=='https://tessera.example/api/ab-page-counts/collect':
    if req.method=='OPTIONS':r.fulfill(status=204,headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST','access-control-allow-headers':'content-type'});return
    body=json.loads(req.post_data);receipts.append({'body':body,'headers':req.all_headers()})
    if case=='blocked':r.abort('blockedbyclient');return
    r.fulfill(status=200,headers={'access-control-allow-origin':origin,'content-type':'application/json'},body=json.dumps({'accepted':True,'collectionId':body['collectionId'],'pageId':body['pageId'],'sequence':body['sequence']}));return
   escaped.append(url);r.abort('blockedbyclient')
  page.route('**/*',route)
  page.goto(origin+('/?tessera_ab=B' if case=='forced' else '/'),wait_until='domcontentloaded')
  if case=='failed-both':page.wait_for_function("window.__tesseraAbLoader.snapshot().status==='control-load-error'")
  else:page.wait_for_function('window.executionCount===1')
  if case not in ['blocked','forced','uncounted','foreign-origin','hostile-fetch']:page.wait_for_function("window.__tesseraAbLoader.pageCounting().status==='acknowledged'")
  if case=='duplicate':
   page.evaluate("async()=>{for(let i=0;i<2;i++)await new Promise(resolve=>{const s=document.createElement('script');s.src='https://cdn.example/ads.js';s.onload=resolve;document.head.appendChild(s);});window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));}")
  page.wait_for_timeout(50)
  state=page.evaluate('window.__tesseraAbLoader.snapshot()')
  if case in ['forced','uncounted','foreign-origin','hostile-fetch']:assert len(receipts)==0,(case,receipts)
  else:
   assert receipts and receipts[0]['body']['observations']['executed'] is None,(case,receipts)
   assert len({v['body']['pageId'] for v in receipts})==1
   assert all(v['body']['assigned']=='B' for v in receipts)
   assert all('cookie' not in v['headers'] and 'referer' not in v['headers'] for v in receipts)
   if case=='fallback':assert receipts[-1]['body']['observations']['fallback'] is True and receipts[-1]['body']['observations']['executed']=='A'
   if case=='failed-both':assert receipts[-1]['body']['observations']['terminalFailure'] is True and receipts[-1]['body']['observations']['executed'] is None
  if case=='hostile-fetch':assert state['pageCounting']['status']=='unavailable'
  if case=='duplicate':assert state['blockedDuplicateLoaders']==2
  assert not errors,(case,errors)
  assert not escaped,(case,escaped)
  checks.append({'case':case,'passed':True,'receivedTransmissions':len(receipts),'uniqueReceivedPages':len({v['body']['pageId'] for v in receipts}),'execution':page.evaluate('window.execution||null'),'pageErrors':errors,'escapedRequests':escaped})
  context.close()
 browser.close()
(out/'browser-summary.json').write_text(json.dumps({'scope':manifest['scope'],'passed':len(checks),'cases':checks},indent=2)+'\n')
print(json.dumps({'passed':len(checks),'output':str(out/'browser-summary.json')}))
