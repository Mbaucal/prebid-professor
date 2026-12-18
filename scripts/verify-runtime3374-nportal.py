"""Replay unchanged user reference scripts and strengthen late-BTF/1x1 checks."""
import argparse
import hashlib
import importlib
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
REFERENCE=ROOT/'tests/support/runtime3374-reference'
SCRIPTS=[('test_width.py',32),('verify_nportal.py',38),('verify_nportal_flex.py',38),('check_templates.py',18),('check_late.py',6)]
def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def files(directory):return {p.name:digest(p)for p in directory.iterdir()if p.is_file()}

class RoutedFixturePage:
    """Bootstrap static routed HTML, then restore offline before any program runs."""
    def __init__(self,page,context):self.page=page;self.context=context;self.ready=False
    def __getattr__(self,name):return getattr(self.page,name)
    def goto(self,url,*args,**kwargs):
        assert url=='https://offline.invalid/?adTest=nportal-check','Only the in-memory fixture may bootstrap'
        assert self.context.has_catch_all_route,'Install the deny-all fixture route before navigation'
        completed=False
        self.context.raw.set_offline(False)
        try:
            response=self.page.goto(url,*args,**kwargs);completed=True
        finally:
            self.context.raw.set_offline(True)
            self.ready=completed
            self.context.result.setdefault('fixtureBootstrap',[]).append({'url':url,'catchAllRouteInstalled':True,
                'completed':completed,'offlineRestoredBeforeProgram':True})
        return response
    def add_script_tag(self,*args,**kwargs):
        assert self.ready,'The runtime must execute only after routed bootstrap restores offline'
        return self.page.add_script_tag(*args,**kwargs)

class RoutedFixtureContext:
    """Firefox/WebKit reject offline goto before the fulfilled route can load.

    Only fixture navigation temporarily enables browser networking. The existing
    catch-all route fulfills its one static document and aborts every other URL;
    offline is restored before the stub or either unmodified ad program executes.
    """
    def __init__(self,context,result):self.raw=context;self.result=result;self.has_catch_all_route=False
    def __getattr__(self,name):return getattr(self.raw,name)
    def route(self,url,*args,**kwargs):
        result=self.raw.route(url,*args,**kwargs)
        if url=='**/*':self.has_catch_all_route=True
        return result
    def new_page(self):return RoutedFixturePage(self.raw.new_page(),self)

def launch(pw,engine):
    options={'headless':True};path=os.getenv(engine.upper()+'_PATH')
    if path:options['executable_path']=path
    if engine=='chromium':options['args']=['--disable-dev-shm-usage','--disable-gpu']
    return getattr(pw,engine).launch(**options)

def supplemental(directory,report_path,engine='chromium'):
    sys.path.insert(0,str(REFERENCE/'tests'))
    v=importlib.import_module('verify_nportal_flex').v
    rows=[]
    with v.sync_playwright()as pw:
        b=launch(pw,engine)
        for name in ['ads.js','ads.min.js']:
            for width in [390,768,1363]:
                row={'engine':engine,'version':b.version,'file':name,'width':width,'networkAttempts':0,'passed':False}
                ctx=RoutedFixtureContext(b.new_context(offline=True,service_workers='block',viewport={'width':width,'height':950}),row)
                try:
                    page=v.initial(ctx,(directory/name).read_text(),'pixel',('P1',),row)
                    page.evaluate("document.body.insertAdjacentHTML('afterbegin','<div class=bnr><div class=bnr-wrapper data-copy=active><div id=In_Text_2 class=\"wrapperAd lazyAd\"></div></div></div>')")
                    v.advance(page,1500)
                    before=[r for r in v.rows(page)if r['path']==v.ROOT+v.SPECIAL]
                    assert len(before)==1 and before[0]['copy']=='active','Late BTF failed before any resize'
                    row['beforeResizeCalls']=len(before)
                    page.evaluate("dispatchEvent(new Event('resize'))");v.advance(page,65000)
                    assert len([r for r in v.rows(page)if r['path']==v.ROOT+v.SPECIAL])==1,'Late BTF repeated'
                    v.clean(page,row);row['passed']=True
                except Exception as e:row['error']=str(e)
                finally:ctx.close()
                rows.append(row)
        b.close()
    report_path.write_text(json.dumps(rows,indent=2)+'\n');return all(r['passed']for r in rows)

def additional_engines(directory,report_path,engines):
    """Call original reference assertions with native Firefox/WebKit contexts."""
    sys.path.insert(0,str(REFERENCE/'tests'));v=importlib.import_module('verify_nportal_flex').v
    rows=[]
    if not any(engine!='chromium'for engine in engines):
        report_path.write_text('[]\n');return True
    with v.sync_playwright()as pw:
        for engine in engines:
            if engine=='chromium':continue  # Already covered by unchanged reference subprocesses.
            b=launch(pw,engine)
            cases=[('inventory',w)for w in v.WIDTHS]+[(m,w)for m in ['pixel','banner','empty']for w in [390,768,1366]]+[('threshold',1366)]
            for name in ['ads.js','ads.min.js']:
                source=(directory/name).read_text()
                for mode,width in cases:
                    row={'engine':engine,'version':b.version,'file':name,'case':mode,'width':width,'networkAttempts':0,'passed':False}
                    ctx=RoutedFixtureContext(b.new_context(offline=True,service_workers='block',viewport={'width':width,'height':950}),row)
                    try:
                        if mode=='inventory':v.inventory(ctx,source,row)
                        elif mode=='threshold':v.threshold(ctx,source,row)
                        else:v.sustained(ctx,source,mode,row)
                        row['passed']=True
                    except Exception as exc:row['error']=str(exc)
                    finally:ctx.close()
                    rows.append(row);report_path.write_text(json.dumps(rows,indent=2)+'\n')
                    print(engine,name,mode,width,'PASS'if row['passed']else row['error'],flush=True)
            b.close()
    report_path.write_text(json.dumps(rows,indent=2)+'\n');return all(r['passed']for r in rows)

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('directory',type=Path);p.add_argument('--json',type=Path,required=True)
    p.add_argument('--engines',default='chromium,firefox,webkit')
    args=p.parse_args();directory=args.directory.resolve();args.json.parent.mkdir(parents=True,exist_ok=True)
    out=args.json.parent/'reference';out.mkdir(exist_ok=True)
    provenance=json.loads((REFERENCE/'provenance.json').read_text())
    assert all(digest(REFERENCE/name)==h for name,h in provenance['unmodifiedFiles'].items()),'Reference file changed'
    manifest=json.loads((directory/'manifest.json').read_text())
    assert manifest['runtime']['runtimeVersion']=='3.37.4'
    assert all(digest(directory/name)==entry['sha256']for name,entry in manifest['files'].items()),'Package differs from its saved manifest'
    config=json.loads((directory/'config.json').read_text());units=config['core']['explicitUnits']
    assert config['options']['enablePrebid']is False and config['core']['bidders']==[]
    assert len(units)==12 and len(config['core']['sizeMapsRaw'])==5
    assert sum(u['type']=='ATF'for u in units)==4
    for unit in units:assert ([1,1]in unit['sizes'])==(unit['id']=='In_Text_2'),'Unexpected1x1union '+unit['id']
    before=files(directory);result={'scope':'Unmodified downloaded Nportal package; unchanged user reference scripts; local synthetic demand only',
        'requestedEngines':args.engines.split(','),'before':before,'steps':[]}
    for name,count in SCRIPTS:
        report=out/(name+'.json');log=out/(name+'.log')
        run=subprocess.run([sys.executable,'-B',str(REFERENCE/'tests'/name),str(directory),'--json',str(report)],capture_output=True,text=True,env={**os.environ,'PYTHONDONTWRITEBYTECODE':'1'})
        log.write_text(run.stdout+run.stderr)
        data=json.loads(report.read_text())if report.exists()else None
        rows=data if isinstance(data,list)else(data.get('results',data.get('cases',[]))if data else[])
        passed=sum(bool(r.get('passed'))for r in rows)
        ok=run.returncode==0 and len(rows)==count and passed==count
        if name=='check_templates.py':ok=ok and data['received']==data['expected']==126
        result['steps'].append({'script':name,'exitCode':run.returncode,'passed':passed,'expected':count,'ok':ok,'report':str(report),'log':str(log)})
        args.json.write_text(json.dumps(result,indent=2)+'\n');print(name,passed,count,'PASS'if ok else'FAIL',flush=True)
    result['additionalEngines']=additional_engines(directory,out/'additional-engines.json',args.engines.split(','))
    result['supplementalLateBeforeResize']={e:supplemental(directory,out/('late-before-resize-'+e+'.json'),e)for e in args.engines.split(',')}
    result['after']=files(directory);assert result['before']==result['after'],'Qualification changed package bytes'
    result['passed']=all(s['ok']for s in result['steps'])and result['additionalEngines']and all(result['supplementalLateBeforeResize'].values())
    args.json.write_text(json.dumps(result,indent=2)+'\n');return int(not result['passed'])
if __name__=='__main__':raise SystemExit(main())
