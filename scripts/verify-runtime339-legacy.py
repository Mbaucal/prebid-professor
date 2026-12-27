"""Replay original Novosti/Nportal browser functions on exact339 output without changing historical tests."""
import argparse,hashlib,importlib.util,json,os,runpy,subprocess,sys,traceback
from pathlib import Path
import playwright.sync_api as pw
ROOT=Path(__file__).resolve().parents[1]
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def select(engine):
 original=pw.sync_playwright
 class SafeBrowser:
  def __init__(self,browser):self.browser=browser
  def __getattr__(self,name):return getattr(self.browser,name)
  def new_context(self,**k):
   if engine!='chromium':k['offline']=False
   ctx=self.browser.new_context(**k);ctx.route('**/*',lambda r:r.abort());return ctx
 class Kind:
  def __init__(self,kind):self.kind=kind
  def launch(self,**k):
   # Frozen references turn an empty CHROMIUM_PATH into Path('') == '.'.
   # Omit only that inherited placeholder, never a nonempty explicit path.
   executable=k.get('executable_path')
   inherited_empty_path=str(executable)=='.' and not os.environ.get('CHROMIUM_PATH')
   if engine=='chromium' and (executable is None or str(executable)=='' or inherited_empty_path):k.pop('executable_path',None)
   if engine!='chromium':k.pop('executable_path',None);k.pop('args',None);k.pop('ignore_default_args',None)
   return SafeBrowser(self.kind.launch(**k))
 class Selection:
  def __enter__(self):self.ctx=original();self.api=self.ctx.__enter__();self.chromium=Kind(getattr(self.api,engine));return self
  def __exit__(self,*a):return self.ctx.__exit__(*a)
 pw.sync_playwright=lambda:Selection()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('fixtures',type=Path);p.add_argument('--out',type=Path,required=True);p.add_argument('--browser',choices=['chromium','firefox','webkit'],default='chromium');p.add_argument('--single');a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True)
 if a.single:
  select(a.browser)
  if a.single=='novosti-compat':
   script=ROOT/'tests/support/runtime339-novosti-compat.py';sys.argv=[str(script),str(a.fixtures/'novosti-compat'),'3.39.0',str(a.out/'novosti-compat.json')]
  else:
   script=ROOT/'tests/support/runtime3374-reference/tests'/a.single;sys.path.insert(0,str(script.parent));sys.argv=[str(script),str(a.fixtures/'nportal'),'--json',str(a.out/(script.stem+'.json'))]
  runpy.run_path(str(script),run_name='__main__');raise SystemExit(0)
 records=[]
 for script in ['novosti-compat','test_width.py','verify_nportal.py','verify_nportal_flex.py','check_templates.py','check_late.py']:
  name='novosti-compat'if script=='novosti-compat'else'nportal';folder=a.fixtures/name;before={f:digest(folder/f)for f in ['ads.js','ads.min.js']};log=a.out/(script+'.log')
  with log.open('w')as stream:r=subprocess.run([sys.executable,'-B',__file__,str(a.fixtures),'--out',str(a.out),'--browser',a.browser,'--single',script],stdout=stream,stderr=subprocess.STDOUT,env={**os.environ,'CHROMIUM_PATH':os.getenv('CHROMIUM_PATH')or('/tmp/chromium'if Path('/tmp/chromium').exists()else ''),'PYTHONDONTWRITEBYTECODE':'1'})
  assert before=={f:digest(folder/f)for f in before};records.append(dict(case=script,publisher=name,engine=a.browser,exitCode=r.returncode,passed=r.returncode==0,files=before,log=str(log)))
 # Reuse original captured-template geometry/lifecycle functions, not a reconstructed rectangle oracle.
 module=ROOT/'scripts/verify-runtime3374-novosti.py';spec=importlib.util.spec_from_file_location('legacy339',module);bridge=importlib.util.module_from_spec(spec);spec.loader.exec_module(bridge);qa=bridge.previous
 geometry=[];launch={'headless':True}
 if a.browser=='chromium':launch.update(executable_path=os.getenv('CHROMIUM_PATH')or('/tmp/chromium'if Path('/tmp/chromium').exists()else None),args=['--disable-dev-shm-usage','--disable-gpu'])
 adapter_spec=importlib.util.spec_from_file_location('captured_css339',ROOT/'tests/support/runtime339-legacy-css-adapter.py');adapter=importlib.util.module_from_spec(adapter_spec);adapter_spec.loader.exec_module(adapter)
 with pw.sync_playwright()as api:
  browser=getattr(api,a.browser).launch(**launch);templates=adapter.templates_class(qa,a.browser)(ROOT/'tests/support/novosti-original-templates3372');templates.css_parser.baseline(browser)
  for name in ['ads.js','ads.min.js']:
   source=(a.fixtures/'novosti'/name).read_text()
   for label,fn in [('branding',qa.branding_matrix),('sticky',qa.sticky_cases),('lifecycle',qa.lifecycle_cases),('ordinary',qa.ordinary_matrix)]:
    try:
     data=fn(browser,source,name,templates);geometry.extend(dict(group=label,**row)for row in data)
    except Exception as e:geometry.append(dict(group=label,file=name,passed=False,error=str(e),traceback=traceback.format_exc()))
  browser.close()
 report=dict(scope=__doc__,browser=a.browser,capturedCssParser=templates.css_parser.proof,scriptRuns=records,geometry=geometry,passed=all(r['passed']for r in records)and all(r.get('passed',True)and not r.get('errors')for r in geometry));(a.out/'summary.json').write_text(json.dumps(report,indent=2)+'\n');raise SystemExit(not report['passed'])
