"""Run preserved QA references with explicit MBA-501 contract adapters and selected browser.

Generated JS is read unchanged. Only test expectations/engine selection are adapted.
Old Bizportal QA suppressed tags unconditionally; MBA-501 preserves tags unless used as fallback.
"""
import argparse,importlib.util,json,os,runpy,sys,time
from pathlib import Path
import playwright.sync_api as pw
ROOT=Path(__file__).resolve().parents[2]
p=argparse.ArgumentParser();p.add_argument('--browser',choices=['chromium','firefox','webkit'],default='chromium');p.add_argument('--publisher',choices=['biz','alo'],required=True);p.add_argument('script');p.add_argument('arguments',nargs=argparse.REMAINDER);a=p.parse_args()
reference=ROOT/'tests/support/runtime339-reference'/a.publisher
sys.path.insert(0,str(reference/('biz_qa'if a.publisher=='biz'else'tests')))
original=pw.sync_playwright
class SafeBrowser:
 def __init__(self,browser):self.browser=browser
 def __getattr__(self,name):return getattr(self.browser,name)
 def new_context(self,**kwargs):
  if a.browser!='chromium':kwargs['offline']=False
  ctx=self.browser.new_context(**kwargs);ctx.route('**/*',lambda route:route.abort())
  if hasattr(ctx,'route_web_socket'):ctx.route_web_socket('**/*',lambda ws:ws.close())
  return ctx
class Kind:
 def __init__(self,kind):self.kind=kind
 def launch(self,**kwargs):
  if a.browser!='chromium':kwargs.pop('executable_path',None);kwargs.pop('ignore_default_args',None);kwargs.pop('args',None)
  return SafeBrowser(self.kind.launch(**kwargs))
class BrowserSelection:
 def __enter__(self):
  self.ctx=original();self.api=self.ctx.__enter__();self.chromium=Kind(getattr(self.api,a.browser));return self
 def __exit__(self,*args):return self.ctx.__exit__(*args)
pw.sync_playwright=lambda:BrowserSelection()
name='verify_biz'if a.publisher=='biz'else'verify_alo'
spec=importlib.util.spec_from_file_location(name,reference/('biz_qa'if a.publisher=='biz'else'tests')/(name+'.py'));h=importlib.util.module_from_spec(spec);sys.modules[name]=h;spec.loader.exec_module(h)
# Preserve the old exact lazy distances, but let each browser deliver native IO/RAF.
# Virtual timers do not force native layout observers to settle on a cold engine.
if hasattr(h,'below_fold'):
 original_below=h.below_fold
 def below_fold(page,distance):
  original_below(page,distance)
  state=page.evaluate("id=>{let r=document.getElementById(id).getBoundingClientRect();return {distance:r.top-innerHeight,scroll:scrollY}}",h.SPECIAL)
  expected=350 if a.publisher=='biz' else 500
  outside=distance>expected;deadline=time.monotonic()+(0.25 if outside else 2.0)
  while True:
   current=page.evaluate("id=>{let r=document.getElementById(id).getBoundingClientRect();return {distance:r.top-innerHeight,scroll:scrollY}}",h.SPECIAL)
   h.require(abs(current['distance']-state['distance'])<=1 and abs(current['scroll']-state['scroll'])<=1,'Lazy fixture moved while settling')
   count=sum((row.get('logical')or row['nativeId'])==h.SPECIAL for row in h.rows(page))
   if outside:h.require(count==0,'Premature lazy request beyond original threshold')
   elif count:return
   if time.monotonic()>=deadline:return
   h.advance(page,50)
 h.below_fold=below_fold
if a.publisher=='alo':h.COMPAT=True
if a.publisher=='biz':
 h.TAG_MODE='compatible'
 def targeting(ctx,source,result):
  mode=result['case'];page=h.initial(ctx,source,mode,('P1',),result);rows=h.rows(page);h.require(len(rows)==1,'Missing targeting control');h.check_initial(rows[0],result['width'])
  payload=h.TAG_CASES[mode][0];expected=dict(h.KEYWORDS);tags=h.expected_article_tags(mode)
  if tags is not None:expected['articleTags']=tags
  fallback=('articleTags'not in payload or payload['articleTags']is None)and'tags'in payload
  if 'tags'in payload and not fallback:expected['tags']=h.TAG_CASES[mode][3]
  actual=rows[0]['page'];keys=set(h.KEYWORDS)|{'articleTags','tags'}
  original=dict(h.KEYWORDS);original_tags=h.TAG_CASES[mode][1]
  if original_tags is not None:original['articleTags']=original_tags
  result.update(samePublisherKeysAsOriginal={k:actual[k]for k in keys if k in actual}==original,expectedPage=expected,actualPage=actual,contract='MBA-501: tags suppressed only when used as fallback',matchesRequestedPage={k:actual[k]for k in keys if k in actual}==expected)
  h.require(result['matchesRequestedPage'],'MBA501 targeting differs '+str(actual))
  h.require(all(k not in actual for k in ('ads_lazy','ads_viewability','ads_debug')),'Unsolicited diagnostic keys')
  h.clean(page,result)
 h.targeting=targeting
sys.argv=[a.script,*a.arguments]
script=(reference/a.script).resolve()
# The preserved ALO template chose targeting semantics from its directory basename.
# This test-only path alias selects its documented QA-v2 behavior without editing JS.
if a.publisher=='alo'and script.name=='templates.py':
 target=Path(sys.argv[1]).resolve();alias=target.parent/('runtime339-alias-'+a.browser)/'compat';alias.parent.mkdir(parents=True,exist_ok=True)
 if not alias.exists():alias.symlink_to(target,target_is_directory=True)
 sys.argv[1]=str(alias)
if script.name==name+'.py':raise SystemExit(h.main())
runpy.run_path(str(script),run_name='__main__')
