"""Helper-level native proof of reusable optional layout policies.

Serializes the exact runtime helper and uses the real shared normalizer. All
inventory names, physical IDs and selectors are arbitrary fixture data. Native
DOM/ResizeObserver/MutationObserver behavior is exercised; render callbacks and
slot ownership are synthetic. This is separate from the compiled-package/GPT
qualification and never claims publisher delivery or executes paid requests.
"""
import argparse,hashlib,json,os,subprocess,sys,traceback
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
PREPARE=r'''
import {pathToFileURL} from 'node:url';import {join} from 'node:path';
const [root,raw]=process.argv.slice(2),{createLayoutReadiness}=await import(pathToFileURL(join(root,'worker/runtime-3374/browser-layout.mjs'))),{normalizeContainerLayoutSettings}=await import(pathToFileURL(join(root,'shared/container-layout/settings.mjs')));
const normalized={};for(const [name,profile]of Object.entries(JSON.parse(raw)))normalized[name]=normalizeContainerLayoutSettings({layoutPolicies:profile.policies},profile.bindings.map(row=>row.code)).layoutPolicies;
console.log(JSON.stringify({helper:createLayoutReadiness.toString(),normalized}));
'''
BOOT=r'''data=>{
 window.__policyEvents={wake:[],defer:[]};window.__policySlots={};
 const byId=Object.fromEntries(data.bindings.map(row=>[row.domId,row]));
 for(const row of data.bindings)__policySlots[row.domId]={id:row.domId,getSlotElementId(){return this.id;}};
 window.__policy=createLayoutReadiness(window,{bindings:data.bindings,policies:data.policies},{
  outer:id=>document.getElementById(id),element:id=>document.getElementById(id),code:slot=>slot.id,
  current:slot=>__policySlots[slot?.id]===slot,sticky:()=>false,publisherRequestable:()=>true,
  config:id=>byId[id]?{sizes:[[100,50],[300,250],[320,100],[728,90]]}:null,currentSizes:()=>[],rows:()=>null,
  defer:slot=>__policyEvents.defer.push(slot.id),wake:ids=>__policyEvents.wake.push(ids.slice())
 });
 window.__addCreative=(id,width,height,foreign=false)=>{
  const host=document.getElementById(id);host.replaceChildren();
  const outer=document.createElement('div'),frame=document.createElement('iframe');
  outer.id=(foreign?'publisher_':'google_ads_')+id+'__container__';outer.style.cssText='display:inline-block;width:'+width+'px;height:'+height+'px';
  frame.id=(foreign?'publisher_frame_':'google_ads_iframe_')+id;frame.width=width;frame.height=height;frame.style.border='0';frame.srcdoc='<!doctype html><title>Synthetic local creative</title>';
  outer.appendChild(frame);host.appendChild(outer);return outer;
 };
 window.__render=(id,size,empty=false)=>__policy.rendered({slot:__policySlots[id],isEmpty:empty,size:empty?null:size});
 __policy.start();
}'''
SIZES=[[100,50],[300,250],[320,100],[728,90]]
BASE_CSS='body{margin:0}.clip{width:900px;margin:auto;overflow:hidden}.space-lane{width:900px;display:flex;justify-content:center}.seed{width:1px;min-width:1px;height:250px}.width-cap{box-sizing:border-box;width:340px;padding:0 10px;display:flex;justify-content:center}.carrier-wrapper{width:340px;margin-left:60px}'

def check(ok,label):assert ok,label
def settle(page):
    page.wait_for_timeout(35);page.clock.run_for(650);page.wait_for_timeout(35);page.clock.run_for(100)
def opened(browser,helper,profile,policies,html,width=1000):
    context=browser.new_context(viewport={'width':width,'height':900},offline=True,service_workers='block')
    attempts=[];context.route('**/*',lambda route:(attempts.append(route.request.url),route.abort()))
    page=context.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    page.set_content(html);page.clock.install();page.add_script_tag(content=helper);page.evaluate(BOOT,{'bindings':profile['bindings'],'policies':policies});settle(page)
    return context,page,attempts,errors
def inspect(page,code):return page.evaluate('code=>__policy.inspect(code)',code)

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--repo',type=Path,default=ROOT);parser.add_argument('--json',type=Path,required=True)
    parser.add_argument('--engines',default='chromium,firefox,webkit',help='Comma-separated native engines; all three by default.')
    args=parser.parse_args();engines=args.engines.split(',');check(bool(engines)and len(set(engines))==len(engines)and all(engine in ['chromium','firefox','webkit']for engine in engines),'Unknown or repeated browser engine')
    if len(engines)>1:
        reports=[]
        for engine in engines:
            output=args.json.with_name(args.json.stem+'-'+engine+args.json.suffix)
            result=subprocess.run([sys.executable,str(Path(__file__).resolve()),'--repo',str(args.repo.resolve()),'--engines',engine,'--json',str(output)])
            child=json.loads(output.read_text())if output.exists()else{'passed':False,'cases':[],'error':'Engine exited before producing its receipt'}
            reports.append({'engine':engine,'exitCode':result.returncode,'report':str(output),**child})
        report={'scope':__doc__,'gapPxSemantics':'Apply a signed margin adjustment; this is not a guarantee of an absolute physical gap.','engines':reports,'cases':[case for child in reports for case in child['cases']],
            'passed':all(child['passed']and child['exitCode']==0 and len(child['cases'])==6 for child in reports)}
        args.json.parent.mkdir(parents=True,exist_ok=True);args.json.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({'passed':report['passed'],'engines':engines,'cases':len(report['cases'])}),flush=True)
        return 0 if report['passed']else 1
    engine=engines[0]
    center={'bindings':[{'code':'ArbitraryCard','domId':'slot:card'}],'policies':{'ArbitraryCard':{'availableSpace':{'enabled':True,'anchor':'center','carrierSelector':'.space-lane','intrinsicCapSelector':'.width-cap'}}}}
    fallback={'bindings':center['bindings'],'policies':{'ArbitraryCard':{'availableSpace':{'enabled':True,'anchor':'center','carrierSelector':'.no-such-center','intrinsicCapSelector':''}}}}
    left={'bindings':[{'code':'SidecarQ','domId':'custom_q'}],'policies':{'SidecarQ':{'availableSpace':{'enabled':True,'anchor':'carrier-left','carrierSelector':'.carrier-found','intrinsicCapSelector':''}}}}
    presentation={'bindings':center['bindings'],'policies':{'ArbitraryCard':{'availableSpace':{'enabled':True,'anchor':'center','carrierSelector':'.space-lane','intrinsicCapSelector':''}}}}
    profiles={'center':center,'fallback':fallback,'left':left,'presentation':presentation}
    for reference,gap in [(300,3),(640,-8)]:
        profiles['alignment-'+str(reference)]={'bindings':[{'code':'RailWest','domId':'edge:west'},{'code':'RailEast','domId':'edge:east'}],'policies':{code:{'contentAlignment':{'enabled':True,'side':side,'containerSelector':selector,'referenceOuterWidth':reference,'minViewportWidth':1000,'gapPx':gap}}for code,side,selector in [('RailWest','left','.custom-west'),('RailEast','right','.custom-east')]}}
    prep=subprocess.run(['node','--input-type=module','-',str(args.repo.resolve()),json.dumps(profiles)],input=PREPARE,text=True,capture_output=True,cwd=args.repo)
    if prep.returncode:raise RuntimeError(prep.stderr)
    prepared=json.loads(prep.stdout);helper=prepared['helper'];policies=prepared['normalized'];report={'scope':__doc__,'helperSha256':hashlib.sha256(helper.encode()).hexdigest(),'repo':str(args.repo.resolve()),
        'components':{name:hashlib.sha256((args.repo/name).read_bytes()).hexdigest()for name in ['worker/runtime-3374/browser-layout.mjs','shared/container-layout/settings.mjs']},
        'normalizedPolicies':policies,'engine':engine,'gapPxSemantics':'Apply a signed margin adjustment; this is not a guarantee of an absolute physical gap.','cases':[],'passed':False}
    try:
        with sync_playwright()as playwright:
            launch={'headless':True}
            if engine=='chromium':launch.update(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox','--disable-dev-shm-usage'])
            browser=getattr(playwright,engine).launch(**launch);report['browserVersion']=browser.version
            def run(name,profile,html,fn,width=1000):
                context,page,attempts,errors=opened(browser,helper,profiles[profile],policies[profile],html,width)
                row={'case':name,'profile':profile,'engine':engine,'passed':False}
                try:
                    details=fn(page)or{};check(not attempts and not errors,'Browser/network error: '+str({'errors':errors,'attempts':attempts}));row.update(passed=True,**details)
                except Exception as error:row.update(error=str(error),traceback=traceback.format_exc(),errors=errors,attempts=attempts)
                finally:context.close()
                report['cases'].append(row);print(json.dumps(row),flush=True)
            html='<style>'+BASE_CSS+'</style><div class="clip"><div class="space-lane"><div class="width-cap"><div class="seed"id="slot:card"></div></div></div></div>'
            def centered(page):
                first=inspect(page,'ArbitraryCard');check(first['budget']==320 and first['admitted']==SIZES[:3],'Centered policy ignored content-width cap or included the1px seed as its budget')
                page.evaluate("document.querySelector('.width-cap').style.width='300px'");settle(page);shrunk=inspect(page,'ArbitraryCard');check(shrunk['budget']==280 and shrunk['admitted']==SIZES[:1],'Intrinsic cap did not react to native layout resize')
                page.evaluate("document.querySelector('.width-cap').className='ordinary-wrapper'");settle(page);uncapped=inspect(page,'ArbitraryCard');check(uncapped['budget']==900 and uncapped['admitted']==SIZES,'Nonmatching optional cap unexpectedly constrained an unrelated layout')
                page.evaluate("()=>{const copy=__policy.inspect('ArbitraryCard');copy.admitted[0][0]=99999;}");check(inspect(page,'ArbitraryCard')['admitted'][0][0]==100,'Inspector exposed mutable policy state')
                return {'initial':first,'shrunk':shrunk,'uncapped':uncapped}
            run('center-carrier-content-cap-and-dynamic-restoration','center',html,centered)
            def fallback_case(page):
                state=inspect(page,'ArbitraryCard');check(state['budget']==900 and state['admitted']==SIZES,'Center fallback did not use the physical host center');return state
            run('center-policy-without-optional-carrier','fallback','<style>'+BASE_CSS+'</style><div class="clip"><div class="space-lane"><div class="seed"id="slot:card"></div></div></div>',fallback_case)
            def left_case(page):
                missing=inspect(page,'SidecarQ');check(missing['budget']==0 and missing['admitted']==[] and missing['reason']=='missing-carrier','Missing explicit left carrier must fail closed')
                check(not page.evaluate("__policy.requestable(__policySlots.custom_q)"),'Missing carrier was requestable');check(page.evaluate('__policyEvents.defer.length')==1,'Current no-fit initial slot was not deferred')
                page.evaluate("document.querySelector('.carrier-wrapper').classList.add('carrier-found')");settle(page);fit=inspect(page,'SidecarQ');check(fit['budget']==340 and fit['admitted']==SIZES[:3],'Late arbitrary left carrier did not admit only fitting formats');check(page.evaluate('__policy.requestable(__policySlots.custom_q)'),'Recovered carrier stayed unrequestable')
                page.evaluate("document.querySelector('.carrier-wrapper').classList.remove('carrier-found')");settle(page);check(inspect(page,'SidecarQ')['reason']=='missing-carrier','Removed configured carrier silently fell back');return {'missing':missing,'fit':fit}
            run('carrier-left-missing-late-and-removed','left','<style>'+BASE_CSS+'</style><div class="clip"><div class="carrier-wrapper"><div class="seed"id="custom_q"></div></div></div>',left_case)
            def rendered(page):
                page.evaluate("()=>{window.__root=__addCreative('slot:card',320,100);__root.style.setProperty('display','inline-block','important');__render('slot:card',[320,100]);}");settle(page)
                check(page.evaluate("__root.style.getPropertyValue('display')==='inline-block'"),'Fitting creative was hidden')
                page.evaluate("document.querySelector('.clip').style.width='280px';document.querySelector('.space-lane').style.width='280px'");settle(page)
                check(page.evaluate("__root.style.getPropertyValue('display')==='none'&&__root.style.getPropertyPriority('display')==='important'"),'Oversized native-owned creative was not hidden')
                page.evaluate("__root.style.setProperty('display','grid','important')");settle(page)
                page.evaluate("document.querySelector('.clip').style.width='350px';document.querySelector('.space-lane').style.width='350px'");settle(page)
                check(page.evaluate("__root.style.getPropertyValue('display')==='grid'&&__root.style.getPropertyPriority('display')==='important'&&__root.isConnected"),'Refit clobbered latest publisher display or replaced the creative')
                page.evaluate("document.querySelector('.clip').style.width='250px';document.querySelector('.space-lane').style.width='250px'");settle(page);check(page.evaluate("__root.style.getPropertyValue('display')==='none'"),'Second shrink did not hide the same root')
                page.evaluate("__root.remove();__render('slot:card',null,true)");settle(page);check(page.evaluate("__root.style.getPropertyValue('display')==='grid'"),'No-fill failed to release detached owned display');return {'final':inspect(page,'ArbitraryCard')}
            run('rendered-creative-shrink-refit-external-edit-and-no-fill','presentation','<style>'+BASE_CSS+'.clip,.space-lane{width:350px}</style><div class="clip"><div class="space-lane"><div class="seed"id="slot:card"></div></div></div>',rendered)
            for reference,gap in [(300,3),(640,-8)]:
                profile='alignment-'+str(reference)
                css='body{margin:0;--reference:'+str(reference)+'px}.content{width:800px;height:20px;margin:auto}.custom-west,.custom-east{position:fixed;top:0;overflow:hidden;transform:translateY(7px)}.custom-west{left:calc((100vw - 800px)/2 - var(--reference));padding-right:6px}.custom-east{right:calc((100vw - 800px)/2 - var(--reference));padding-left:6px}'
                markup='<style>'+css+'</style><div class="content"></div><div class="custom-west"><div id="edge:west"></div></div><div class="custom-east"><div id="edge:east"></div></div>'
                def alignment(page,gap=gap):
                    page.evaluate("()=>{for(const id of ['edge:west','edge:east']){__addCreative(id,120,600,true);__render(id,[120,600]);}}");settle(page)
                    check(page.evaluate("!document.querySelector('.custom-west').style.marginLeft&&!document.querySelector('.custom-east').style.marginRight"),'Foreign publisher iframe triggered alignment')
                    page.evaluate("()=>{for(const id of ['edge:west','edge:east']){__addCreative(id,120,600);__render(id,[120,600]);}}");settle(page)
                    def geometry():return page.evaluate("()=>{const c=document.querySelector('.content').getBoundingClientRect(),l=document.getElementById('edge:west').querySelector('iframe').getBoundingClientRect(),r=document.getElementById('edge:east').querySelector('iframe').getBoundingClientRect();return {leftGap:c.left-l.right,rightGap:r.left-c.right,leftWidth:l.width,rightWidth:r.width,transforms:[...document.querySelectorAll('.custom-west,.custom-east')].map(e=>e.style.transform||getComputedStyle(e).transform)};}")
                    initial=geometry();check(abs(initial['leftGap']-(6-gap))<1 and abs(initial['rightGap']-(6-gap))<1,'Arbitrary left/right alignment did not preserve the adjusted content gap: '+str(initial))
                    page.evaluate("()=>{for(const id of ['edge:west','edge:east']){__addCreative(id,160,600);__render(id,[160,600]);}}");settle(page);resized=geometry();check(abs(resized['leftGap']-(6-gap))<1 and abs(resized['rightGap']-(6-gap))<1,'Rendered-width change lost generic alignment')
                    page.set_viewport_size({'width':900,'height':900});settle(page);check(page.evaluate("!document.querySelector('.custom-west').style.marginLeft&&!document.querySelector('.custom-east').style.marginRight"),'Below-threshold alignment did not release owned margins')
                    page.set_viewport_size({'width':1200,'height':900});settle(page);check(abs(geometry()['leftGap']-(6-gap))<1,'Threshold recovery failed')
                    page.evaluate("()=>{__render('edge:west',null,true);__render('edge:east',null,true);}");settle(page);check(page.evaluate("!document.querySelector('.custom-west').style.marginLeft&&!document.querySelector('.custom-east').style.marginRight"),'No-fill failed to release both side margins')
                    page.evaluate("()=>{for(const id of ['edge:west','edge:east'])__render(id,[160,600]);}");settle(page)
                    page.evaluate("document.querySelector('.custom-west').style.setProperty('margin-left','11px','important');document.querySelector('.custom-east').style.setProperty('margin-right','13px','important')");settle(page);page.evaluate('__policy.stop()')
                    check(page.evaluate("()=>{const l=document.querySelector('.custom-west'),r=document.querySelector('.custom-east');return l.style.marginLeft==='11px'&&l.style.getPropertyPriority('margin-left')==='important'&&r.style.marginRight==='13px'&&r.style.getPropertyPriority('margin-right')==='important'&&getComputedStyle(l).transform==='matrix(1, 0, 0, 1, 0, 7)'&&getComputedStyle(r).transform==='matrix(1, 0, 0, 1, 0, 7)';}"),'Stop clobbered latest publisher margins or transforms')
                    return {'referenceOuterWidth':reference,'gapAdjustmentPx':gap,'initial':initial,'resized':resized}
                run('both-alignment-sides-gap-threshold-render-change-and-ownership',profile,markup,alignment,width=1200)
            browser.close()
        report['passed']=len(report['cases'])==6 and all(row['passed']for row in report['cases'])
    finally:args.json.parent.mkdir(parents=True,exist_ok=True);args.json.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':report['passed'],'cases':len(report['cases']),'failures':[row for row in report['cases']if not row['passed']]}),flush=True)
    return 0 if report['passed']else 1

if __name__=='__main__':raise SystemExit(main())
