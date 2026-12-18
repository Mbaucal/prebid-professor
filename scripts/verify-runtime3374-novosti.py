"""Qualify unchanged 3374 bytes on captured original Novosti geometry.

The previous native geometry/reference functions and captured templates remain
unchanged. A new responsive transition check validates retained hidden slots.
A test-only read-through diagnostic alias lets the older functions read the
generic inspector. It does not edit the tested generated programs.
"""
import argparse,hashlib,importlib.util,json,os,sys
from pathlib import Path
from types import SimpleNamespace
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('novosti3373',ROOT/'scripts/verify-runtime3373-branding.py')
previous=importlib.util.module_from_spec(spec);spec.loader.exec_module(previous)
transition_spec=importlib.util.spec_from_file_location('transitions3374',ROOT/'tests/support/novosti-layout-transitions3374.py')
transitions3374=importlib.util.module_from_spec(transition_spec);transition_spec.loader.exec_module(transitions3374)
qa=previous.qa
BRIDGE=r'''(()=>{
  let prior;
  Object.defineProperty(window,'__AD_NOVOSTI_READINESS',{
    configurable:true,get:()=>window.__AD_LAYOUT_READINESS||prior,set:value=>{prior=value;}
  });
})();'''
stub=previous.ORIGINAL_STUB
previous.ORIGINAL_STUB=lambda:stub()+'\n'+BRIDGE
qa.mapped_stub=lambda:stub()+'\n'+BRIDGE
check,advance=previous.check,previous.advance
sha=lambda data:hashlib.sha256(data).hexdigest()

def recovery_case(browser,source,program):
    ctx,page,attempts,errors=qa.native_context(browser,source=None)
    row={'file':program,'case':'generic-zero-width-recovery-and-publisher-style-ownership','passed':False}
    try:
        check(page.evaluate("()=>{window.__recoveryTarget=document.querySelector('.bnr[data-copy=shown] [id=Billboard]');return __recoveryTarget&&__recoveryTarget.getBoundingClientRect().width===0;}"),'Original shown empty flex control did not start at zero width')
        page.add_script_tag(content=source);advance(page,800)
        check(page.evaluate("!!window.__AD_LAYOUT_READINESS&&typeof window.__AD_LAYOUT_READINESS.inspect==='function'"),'New target is missing its generic readiness inspector')
        check(not qa.request_rows(page),'Zero-width recovery bypassed pending CMP')
        check(page.evaluate("getComputedStyle(__recoveryTarget).minWidth==='1px'"),'Generic recovery did not reserve one pixel on the shown copy before dispatch')
        check(page.evaluate("()=>{const hidden=document.querySelector('[data-copy=trap] [id=Billboard]');return getComputedStyle(hidden).minWidth==='0px'&&hidden.getBoundingClientRect().width===0;}"),'Recovery changed the hidden duplicate trap')
        page.evaluate('data=>__emitCmp(data)',qa.DECIDED);advance(page,1800)
        check(len(qa.request_rows(page,'Billboard'))==1,'Recovered empty flex container did not initialize exactly once')
        page.add_script_tag(content=source);advance(page,900)
        check(len(qa.request_rows(page,'Billboard'))==1,'Repeated script duplicated the initial request')
        page.evaluate("()=>{__recoveryTarget.style.setProperty('min-width','3px','important');dispatchEvent(new Event('resize'));}")
        advance(page,900)
        check(page.evaluate("()=>{const s=__recoveryTarget.style;return s.getPropertyValue('min-width')==='3px'&&s.getPropertyPriority('min-width')==='important';}"),'Recovery overwrote a later publisher style')
        check(len(qa.request_rows(page,'Billboard'))==1,'Resize/style edit created an extra auction')
        previous.clean(page,attempts,errors)
        row.update(passed=True,requests=len(qa.request_rows(page,'Billboard')))
    except Exception as error:row['error']=str(error)
    finally:ctx.close()
    return row

def file_identity(directory,names):
    return {name:{'sha256':sha((directory/name).read_bytes()),'byteSize':(directory/name).stat().st_size}for name in names}

def reservation_case(browser,current,baseline):
    """Compare actual computed reservations, not CSS formatting or comments."""
    config=json.loads((current/'config.json').read_text());ids=[unit['id']for unit in config['core']['explicitUnits']]
    context=browser.new_context(viewport={'width':390,'height':950},offline=True,service_workers='block')
    attempts=[];context.route('**/*',lambda route:(attempts.append(route.request.url),route.abort()))
    page=context.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    row={'case':'reserved-heights-preserved','passed':False,'comparisons':0,'viewports':[]}
    try:
        page.set_content('<!doctype html><div>'+''.join('<div class="wrapperAd"id="'+id+'"></div>'for id in ids)+'</div>')
        style=page.add_style_tag(content='/* reservation comparison */');old_css=(baseline/'min-height.css').read_text();new_css=(current/'min-height.css').read_text()
        read="ids=>Object.fromEntries(ids.map(id=>[id,getComputedStyle(document.getElementById(id)).minHeight]))"
        for width in sorted(set(previous.WIDTHS)|{469}):
            page.set_viewport_size({'width':width,'height':950})
            style.evaluate('(node,css)=>node.textContent=css',old_css);before=page.evaluate(read,ids)
            style.evaluate('(node,css)=>node.textContent=css',new_css);after=page.evaluate(read,ids)
            check(before==after,'Existing reserved heights changed at '+str(width)+': '+str({'before':before,'after':after}))
            row['comparisons']+=len(ids);row['viewports'].append(width)
        check(not attempts and not errors,'Reservation check had a browser/network error')
        row['passed']=True
    except Exception as error:row['error']=str(error)
    finally:context.close()
    return row

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory',type=Path);parser.add_argument('--control-dir',type=Path,required=True)
    parser.add_argument('--inputs',type=Path,required=True);parser.add_argument('--json',type=Path,required=True)
    parser.add_argument('--original-templates',type=Path,default=ROOT/'tests/support/novosti-original-templates3372')
    parser.add_argument('--skip-ordinary',action='store_true');parser.add_argument('--skip-original',action='store_true')
    parser.add_argument('--focused-readiness',action='store_true',help='Run only responsive retention, recovered-copy ownership and reservation comparisons')
    args=parser.parse_args();inputs=json.loads(args.inputs.read_text());templates=previous.Templates(args.original_templates)
    names=list(inputs['files']);before=file_identity(args.directory,names);check(before==inputs['files'],'Package bytes differ from prepared inputs')
    old_manifest=json.loads((args.control_dir/'manifest.json').read_text())
    old_names=['manifest.json',*old_manifest['files']];old_before=file_identity(args.control_dir,old_names)
    reference_directory=Path(inputs['referenceDirectory']);reference_names=list(inputs['referenceFiles'])
    reference_before=file_identity(reference_directory,reference_names);check(reference_before==inputs['referenceFiles'],'Saved reference package differs from prepared inputs')
    zip_before=sha(Path(inputs['originalZip']['path']).read_bytes())if inputs.get('originalZip')else None
    groups=['baseline3373','branding','ordinary','reference','transitions','original','lifecycle','sticky','aliases','recovery','reservedHeights']
    report={'schemaVersion':1,'scope':__doc__,'origin':inputs['packageOrigin'],'runtime':inputs['runtime'],'files':before,
        'diagnosticBridge':inputs['diagnosticBridge'],'priorCoverage':inputs['priorCoverage'],
        'transitionContract':'New3374 check: retain the initialized slot while all copies are hidden; forbid hidden sends/refresh; retire it on the next active-copy change. The original frozen transition file is unchanged.',
        'referencePackageOrigin':inputs['referencePackageOrigin'],'referenceFiles':reference_before,
        'frozen3373':inputs['frozen3373'],'originalZipSha256':zip_before,'focusedReadiness':args.focused_readiness,'passed':False,**{name:[]for name in groups}}
    try:
        with sync_playwright()as playwright:
            browser=playwright.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
            report['chromium']=browser.version
            report['reservedHeights'].append(reservation_case(browser,args.directory,args.control_dir))
            for program in ['ads.js','ads.min.js']:
                source=(args.directory/program).read_text();old=(args.control_dir/program).read_text();reference_source=(reference_directory/program).read_text()
                if not args.focused_readiness:
                    # The previous approved3373 is a positive geometry baseline.
                    baseline=previous.branding_matrix(browser,old,program,templates)
                    report['baseline3373']+=baseline
                    report['branding']+=previous.branding_matrix(browser,source,program,templates,baseline=baseline)
                    report['sticky']+=previous.sticky_cases(browser,source,program,templates)
                    report['lifecycle']+=previous.lifecycle_cases(browser,source,program,templates)
                    report['lifecycle']+=previous.life.run(browser,source,program,SimpleNamespace(qa=qa,check=check,advance=advance,nested_stub=previous.nested_stub,replace_once=previous.replace_once,clean=previous.clean))
                    report['aliases'].append(previous.alias_case(browser,(Path(inputs['aliasCollision'])/program).read_text(),program))
                    if not args.skip_ordinary:report['ordinary']+=previous.ordinary_matrix(browser,source,program,templates)
                    for width in qa.WIDTHS:
                        row=qa.reference.test_case(browser,reference_source,width)
                        report['reference'].append({'file':program,'profile':'separate-saved-centered-reference','scriptSha256':sha(reference_source.encode()),**row})
                report['transitions'].append({'file':program,'profile':'separate-saved-centered-reference','scriptSha256':sha(reference_source.encode()),**transitions3374.run(browser,reference_source)})
                original_stub=qa.native_context.__globals__['mapped_stub']
                qa.native_context.__globals__['mapped_stub']=lambda:previous.nested_stub(nested=False)
                try:
                    if not args.focused_readiness and not args.skip_original:report['original']+=qa.original_cases(browser,source,program,args.original_templates)
                    report['recovery'].append(recovery_case(browser,source,program))
                finally:qa.native_context.__globals__['mapped_stub']=original_stub
            browser.close()
        rows=[row for name in groups for row in report[name]]
        report['failures']=[row for row in rows if row.get('passed')is False or row.get('errors')]
        report['passed']=not report['failures']
    finally:
        report['packageBytesUnchanged']=file_identity(args.directory,names)==before
        report['baselineBytesUnchanged']=file_identity(args.control_dir,old_names)==old_before
        report['referenceBytesUnchanged']=file_identity(reference_directory,reference_names)==reference_before
        report['originalZipUnchanged']=zip_before is None or sha(Path(inputs['originalZip']['path']).read_bytes())==zip_before
        report['passed']=report['passed']and report['packageBytesUnchanged']and report['baselineBytesUnchanged']and report['referenceBytesUnchanged']and report['originalZipUnchanged']
        args.json.parent.mkdir(parents=True,exist_ok=True);args.json.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':report['passed'],'groups':{name:len(report[name])for name in groups},'failures':report.get('failures',[])}),flush=True)
    return 0 if report['passed']else 1

if __name__=='__main__':raise SystemExit(main())
