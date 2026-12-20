"""Repeat original QA matrices on exact generated or downloaded339 scripts; all browser demand offline."""
import argparse,hashlib,json,os,subprocess,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def jobs(name,folder):
 if name=='biz':
  for group in ['flex','block','additional','targeting']:yield group,['biz_qa/verify_biz.py',str(folder),'--group',group,'--json','{out}']
  for group in ['cmp_repeat','cmp_late','resize','long_refresh']:yield group,['biz_qa/'+group+'.py',str(folder),'{out}']
  yield 'width',['biz_qa/test_width.py',str(folder),'--json','{out}']
  yield 'models',['biz_templates/template.py',str(folder),'{out}']
  yield 'fixed',['biz_compat/fixed.py',str(folder),'{out}']
  yield 'load-order',['biz/load_order.py',str(folder),'{out}']
  yield 'cmp-api-hold',[str(ROOT/'tests/support/runtime339-cmp-late.py'),str(folder),'{out}','--preloaded-native']
 else:
  for group in ['flex','block','additional','targeting']:yield group,['tests/verify_alo.py',str(folder),'--compat','--group',group,'--json','{out}']
  for group in ['cmp_repeat','cmp_late','resize']:yield group,['tests/'+group+'.py',str(folder),'{out}']
  yield 'width',['tests/test_width.py',str(folder),'--dom','P1','--gam-path','/21952471017/Alo.rs/P1','--json','{out}']
  yield 'fixed',['tests/fixed.py',str(folder),'{out}']
  yield 'models',['tests/templates.py',str(folder),'{out}']
  yield 'cmp-api-hold',[str(ROOT/'tests/support/runtime339-cmp-late.py'),str(folder),'{out}','--preloaded-native']
def rows(data):
 if isinstance(data,list):return data
 if 'scripts'in data:return[c for s in data['scripts']for c in s['checks']]
 return data.get('cases',data.get('results',[]))
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('fixtures',type=Path);p.add_argument('--out',type=Path,required=True);p.add_argument('--browser',default='chromium');p.add_argument('--publisher',choices=['biz','alo','all'],default='all');p.add_argument('--group');a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True)
 browsers=['chromium','firefox','webkit']if a.browser=='all'else[a.browser];report={'scope':__doc__,'runs':[]};env=dict(os.environ,CHROMIUM_PATH=os.getenv('CHROMIUM_PATH')or('/tmp/chromium'if Path('/tmp/chromium').exists()else ''),BIZ_TAG_MODE='compatible',PYTHONDONTWRITEBYTECODE='1')
 for engine in browsers:
  for name in (['biz','alo']if a.publisher=='all'else[a.publisher]):
   folder=a.fixtures/name;hashes={n:digest(folder/n)for n in ['ads.js','ads.min.js']}
   for group,tail in jobs(name,folder):
    if a.group and a.group!=group:continue
    dest=a.out/engine/name;dest.mkdir(parents=True,exist_ok=True);output=dest/(group+'.json');log=dest/(group+'.log')
    args=[sys.executable,'-B',str(ROOT/'tests/support/runtime339-reference-adapter.py'),'--browser',engine,'--publisher',name,*[v.replace('{out}',str(output))for v in tail]]
    with log.open('w')as f:r=subprocess.run(args,stdout=f,stderr=subprocess.STDOUT,env=env)
    record=dict(browser=engine,publisher=name,group=group,command=args,exitCode=r.returncode,files=hashes,receipt=str(output),log=str(log),passed=False)
    if output.exists():
     data=json.loads(output.read_text());cases=rows(data);record.update(passedCases=sum(bool(c.get('passed',c.get('pass')))for c in cases),totalCases=len(cases),networkAttempts=sum(c.get('networkAttempts',0)for c in cases));record['passed']=r.returncode==0 and record['passedCases']==record['totalCases']and record['networkAttempts']==0;record['receiptSha256']=digest(output)
     if group=='models':record.update(inventoryCalls=sum(len(c.get('calls',[]))for c in cases),inventoryExpected=sum(len(c['expected'])for c in cases),geometryRiskCases=sum(bool(c.get('edgeRisks'))for c in cases))
    assert hashes=={n:digest(folder/n)for n in hashes},'Generated scripts changed during tests'
    report['runs'].append(record);(a.out/'summary.json').write_text(json.dumps(report,indent=2)+'\n');print(engine,name,group,'PASS'if record['passed']else'FAIL',flush=True)
 report.update(passed=sum(r['passed']for r in report['runs']),total=len(report['runs']));(a.out/'summary.json').write_text(json.dumps(report,indent=2)+'\n');raise SystemExit(report['passed']!=report['total'])
