"""Qualify exact candidate/downloaded files on selected native engines, locally only."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('native3374',ROOT/'tests/support/runtime3374-native.py')
native=importlib.util.module_from_spec(spec);spec.loader.exec_module(native)
CASES=['block','fixed-positive','flex','different-class','no-class','grid','inline-flex','hidden-copy','natural-copy','display-none','visibility-hidden',
       'visibility-collapse','opacity-zero','content-visibility','hidden-attribute','slot-hidden','width-zero','max-width-zero','inline-size-zero',
       'calc-zero','variable-zero','important-zero','stylesheet-zero','media-zero','empty-zero','clipped-parent','clip-path','unknown-id','no-active-size',
       'reveal','parent-width','cssom-parent-width','late','lazy','cmp-timeout','no-fill','filled-geometry','repeat-scans','cleanup','publisher-overwrite',
       'filled-shrink','no-fill-shrink','observer-cleanup','diagnostics','disjoint-clips','animated-zero','queued-zero',
       'padded-zero','padded-max-zero','duplicate-recovery-ownership','animated-height-zero','opaque-css',
       'legacy-data-slot','legacy-data-ad','legacy-data-gpt','legacy-unknown','legacy-id-cleanup','legacy-id-publisher-change','queued-unknown-id','queued-known-id',
       'ambiguous-grid','closed-grid','auto-closed-grid','subpixel-max-width','subpixel-parent-space','intrinsic-max-percent','grid-percent-limit','multicol-percent-limit']

def hashes(directory):
    return {p.name:hashlib.sha256(p.read_bytes()).hexdigest()for p in sorted(directory.iterdir())if p.is_file()}

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--inputs','--packages-manifest',dest='inputs',type=Path,required=True);ap.add_argument('--json',type=Path,required=True)
    ap.add_argument('--engines',default='chromium,firefox,webkit');ap.add_argument('--cases',help='Focused diagnosis only; finalqualification usesallcases')
    ap.add_argument('--profiles',help='Focused diagnosis only; comma-separated input profile names')
    args=ap.parse_args();inputs=json.loads(args.inputs.read_text());cases=args.cases.split(',')if args.cases else CASES
    report={'schemaVersion':1,'scope':'Local native engines with synthetic demand; no live ad traffic or serving proof','runtime':inputs.get('runtime'),
            'requestedEngines':args.engines.split(','),'focusedCases':args.cases,'focusedProfiles':args.profiles,'results':[],'packages':[]}
    profiles=[p for p in inputs['packages']if p.get('mode')in['publisher-integration','standard']]
    assert len(profiles)==3,'Require PIon,PIoff,and changedrootqualification profiles'
    for p in profiles:
        directory=Path(p['directory']);before=hashes(directory);manifest=json.loads((directory/'manifest.json').read_text())
        assert manifest['runtime']['runtimeVersion']=='3.37.4','Qualify the explicitly selected new runtime only'
        config=json.loads((directory/'config.json').read_text())
        assert config['options']['enablePrebid']is False and config['core']['bidders']==[],'Qualification must remain GAM/AdX only'
        assert config['publisherCompatibility']['enabled']==(p['mode']=='publisher-integration'),'Saved publisher mode changed'
        if p.get('controlDirectory'):
            previous=json.loads((Path(p['controlDirectory'])/'config.json').read_text())
            for key in ['conditionalCss','publisherBindings','publisherCompatibility','lazyRules']:
                assert config[key]==previous[key],'Existing publisher configuration changed: '+key
            for key in ['explicitUnits','sizeMapsRaw','adUnitRules','globalRefresh','gamPath']:
                assert config['core'][key]==previous['core'][key],'Existing inventory changed: '+key
        for name,entry in manifest['files'].items():assert before[name]==entry['sha256'],name+' failed package integrity'
        report['packages'].append({'name':p['name'],'directory':str(directory),'origin':p.get('origin','saved download'),'before':before})
    args.json.parent.mkdir(parents=True,exist_ok=True)
    def save():args.json.write_text(json.dumps(report,indent=2)+'\n')
    with sync_playwright()as pw:
        for engine in args.engines.split(','):
            options={'headless':True}
            override=os.getenv(engine.upper()+'_PATH')or(os.getenv('CHROMIUM_PATH')if engine=='chromium'else None)
            if override:options['executable_path']=override
            if engine=='chromium':options['args']=['--disable-dev-shm-usage','--disable-gpu']
            browser=getattr(pw,engine).launch(**options)
            for profile in profiles:
                if args.profiles and profile['name']not in args.profiles.split(','):continue
                selected=cases if args.cases or profile['name']!='independent-root-change'else[c for c in ['flex','filled-geometry','width-zero','parent-width','lazy','no-fill','cleanup']if c in cases]
                if profile['mode']=='standard':selected=[c for c in selected if c not in ['natural-copy','hidden-copy','duplicate-recovery-ownership','duplicate-switch']]
                else:selected=[c for c in selected if not c.startswith('legacy-')]
                for filename in ['ads.js','ads.min.js']:
                    if profile.get('controlDirectory'):
                        old_source=(Path(profile['controlDirectory'])/filename).read_text()
                        control_case='width-zero'if profile['mode']=='standard'else'flex'
                        control=native.scenario(browser,old_source,profile,control_case,baseline=True)
                        report['results'].append({'engine':engine,'version':browser.version,'profile':profile['name'],'file':filename,
                            'controlSha256':hashlib.sha256(old_source.encode()).hexdigest(),'control':'3373 legacy behavior: PIon misses empty flex; PIoff sends authored zero',**control});save()
                    source=(Path(profile['directory'])/filename).read_text()
                    for case in selected:
                        fallback_modes=[False,True]if case in ['flex','width-zero','stylesheet-zero','media-zero','cssom-parent-width','animated-zero','animated-height-zero','subpixel-max-width','grid-percent-limit','multicol-percent-limit']else[False]
                        for fallback in fallback_modes:
                            result=native.scenario(browser,source,profile,case,fallback=fallback)
                            report['results'].append({'engine':engine,'version':browser.version,'profile':profile['name'],'file':filename,**result})
                            save();print(engine,profile['name'],filename,case,'fallback'if fallback else'native','PASS'if result['passed']else result.get('error'),flush=True)
                    if profile['mode']=='publisher-integration'and not args.cases:
                        result=native.scenario(browser,source,profile,'duplicate-switch')
                        report['results'].append({'engine':engine,'version':browser.version,'profile':profile['name'],'file':filename,**result});save()
            browser.close()
    for p,receipt in zip(profiles,report['packages']):
        receipt['after']=hashes(Path(p['directory']));assert receipt['before']==receipt['after'],'Test changed package bytes'
    report['passed']=sum(r['passed']for r in report['results']);report['total']=len(report['results']);save()
    print(json.dumps({'passed':report['passed'],'total':report['total']}));return int(report['passed']!=report['total'])
if __name__=='__main__':raise SystemExit(main())
