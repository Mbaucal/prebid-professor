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
  # Captured references inherit Path('') as '.', or pass the empty CI env
  # directly. Omit only those placeholders so Playwright finds its pinned
  # Chromium. A nonempty CHROMIUM_PATH, including '.', remains authoritative.
  executable=kwargs.get('executable_path')
  inherited_empty_path=str(executable)=='.' and not os.environ.get('CHROMIUM_PATH')
  if a.browser=='chromium' and (executable is None or str(executable)=='' or inherited_empty_path):
   kwargs.pop('executable_path',None)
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
if a.publisher=='alo':
 h.COMPAT=True
 def targeting(ctx,source,result):
  mode=result['case'];page=h.initial(ctx,source,mode,('P1',),result);data=h.rows(page);h.require(len(data)==1,'Missing publisher targeting control');h.check_initial(data[0],result['width'])
  # These exact values are explicit input in the immutable ALO array fixture,
  # not mandatory keys added by339. The other modes must still omit them.
  provided={'ads_lazy':['ignored'],'ads_viewability':['ignored'],'ads_debug':['true']}if mode=='array'else{}
  expected=dict(h.KEYWORDS,articleTags=['A','B'],**provided);actual=data[0]['page'];absent=[k for k in ['tags','ads_lazy','ads_viewability','ads_debug']if k not in provided]
  differences=[k for k,v in expected.items()if actual.get(k)!=v]+[k for k in absent if k in actual]
  result.update(expectedPage=expected,actualPage=actual,providedPublisherFields=provided,contract='MBA-501: retain supplied publisher fields; do not inject diagnostic keys',historicalManualQaDifferences=list(provided),matchesRequestedPage=not differences,differentKeys=differences)
  h.require(not differences,'Current339 publisher fields differ: '+str(differences));h.clean(page,result)
 h.targeting=targeting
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
if script.name in ('cmp_late.py','runtime339-cmp-late.py'):
 runpy.run_path(str(ROOT/'tests/support/runtime339-cmp-late.py'),run_name='__main__',init_globals={'h':h})
elif a.publisher=='biz'and script.name=='template.py':
 spec=importlib.util.spec_from_file_location('biz_native_platform339',script);model=importlib.util.module_from_spec(spec);spec.loader.exec_module(model)
 original_inspect=model.inspect
 def inspect(ctx,source,item):
  prior=h.require
  def require(ok,message):
   if message=='Fixture did not reproduce the 15px scrollbar gutter':
    metrics=ctx.pages[-1].evaluate("()=>({innerWidth,clientWidth:document.documentElement.clientWidth,bodyWidth:document.body.offsetWidth,gutter:innerWidth-document.documentElement.clientWidth,scrollbarGutter:getComputedStyle(document.documentElement).scrollbarGutter,overflowY:getComputedStyle(document.documentElement).overflowY,scrollHeight:document.documentElement.scrollHeight,clientHeight:document.documentElement.clientHeight})")
    item['scrollbarModel']={'historicalReferenceGutter':15,'actualNative':metrics,'qualification':'fixed15px historical reference'if a.browser=='chromium'else'native platform gutter; no CSS alteration'}
    if a.browser!='chromium':
     return prior(metrics['innerWidth']==item['width']and metrics['bodyWidth']==metrics['clientWidth']and 0<metrics['clientWidth']<=metrics['innerWidth']and metrics['overflowY']=='scroll'and metrics['scrollHeight']>metrics['clientHeight'],'Native platform gutter geometry is inconsistent')
   return prior(ok,message)
  h.require=require
  try:return original_inspect(ctx,source,item)
  finally:h.require=prior
 model.inspect=inspect
 raise SystemExit(model.main())
else:runpy.run_path(str(script),run_name='__main__')
