"""Actual React onStatus -> setState renders/commits with native pinned GPT.

Every HTTP request is locally fulfilled or aborted. No publisher/paid traffic.
"""
import argparse,hashlib,json,traceback
from datetime import datetime,timezone,timedelta
from pathlib import Path
from urllib.parse import parse_qs,urlsplit
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
ORIGIN='https://managed-status.example.invalid'
NOW=datetime(2026,12,11,12,tzinfo=timezone.utc)
CASES=['ready-idle','pending-stall-resume','route-transition','new-subscriber']
OLD_FAILURES={
 'ready-idle':{'unchanged ready status produces no repeated callbacks','unchanged ready status causes no React renders','unchanged ready status causes no React commits'},
 'pending-stall-resume':{'pending wait before the stall threshold produces no repeated callbacks','pending wait before the stall threshold causes no React commits','unchanged stalled wait produces no repeated callbacks','unchanged stalled wait causes no React commits'},
 'route-transition':set(),'new-subscriber':set(),
}
SETUP=r'''(()=>{
window.__nativeStatus={events:[]};
window.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'known',country:'RS',source:'cloudflare'}),ready:()=>Promise.resolve(__AD_GEO.getSnapshot())};
window.__tcfapi=(command,version,callback)=>{if(command==='ping')callback({cmpLoaded:true,cmpStatus:'loaded',gdprApplies:false},true);else if(command==='addEventListener'||command==='getTCData')callback({gdprApplies:false,cmpStatus:'loaded',eventStatus:'tcloaded',listenerId:1},true);else callback(true);};
window.googletag={cmd:[()=>{for(const type of ['slotRequested','slotRenderEnded','impressionViewable'])googletag.pubads().addEventListener(type,event=>__nativeStatus.events.push({type,at:performance.now(),id:event.slot.getSlotElementId(),empty:event.isEmpty??null}));}]};
})();'''

def advance(page,ms):
    while ms>0:
        step=min(100,ms);page.clock.run_for(step);page.wait_for_timeout(5);ms-=step
def until(page,predicate,limit=15000):
    for _ in range(limit//100):
        if page.evaluate(predicate):return
        advance(page,100)
    raise AssertionError('Missing milestone: '+predicate)
def check(row,label,value):row['checks'].append({'label':label,'passed':bool(value)})
def snapshot(page):
    return page.evaluate("({at:performance.now(),renders:__statusProbe.renders,commits:__statusProbe.commits,callbacks:__statusProbe.callbacks,late:__statusProbe.late,errors:__statusProbe.errors,current:__statusProbe.current,inspect:adRuntime.inspect(),native:__nativeStatus.events})")
def delta(start,end):
    return {'milliseconds':end['at']-start['at'],'callbacks':len(end['callbacks'])-len(start['callbacks']),'renders':end['renders']-start['renders'],'commits':end['commits']-start['commits']}
def response(path):
    meta=[None]*34;meta[5]=250;meta[6]=300;meta[7]=False;meta[33]='synthetic-status'
    return json.dumps({path:meta},separators=(',',':'))+'\n<html><body style="margin:0;width:300px;height:250px;background:#cde">Native synthetic status creative</body></html>\n'

def run(browser,folder,base,assets,case,program,mode):
    row={'case':case,'program':program,'checks':[],'wire':[],'errors':[],'blocked':[],'passed':False,'networkPassThrough':0}
    context=browser.new_context(viewport={'width':1280,'height':900},service_workers='block');page=context.new_page();page.on('pageerror',lambda error:row['errors'].append(str(error)))
    sdk={entry['url']:(ROOT/'vendor/gpt/m202611120201'/entry['file']).read_bytes()for entry in base['gpt']['files']}
    for entry in base['gpt']['files']:assert hashlib.sha256(sdk[entry['url']]).hexdigest()==entry['sha256']
    input_data=json.loads((folder/'gam-only/input.json').read_text());gam_path=input_data['core']['gamPath'].rstrip('/')+'/P1'
    def route(r):
        request=r.request;url=request.url
        if url==ORIGIN+'/':r.fulfill(content_type='text/html',body='<!doctype html><html><head><link rel="icon"href="data:,"></head><body><div id="app"></div><script defer src="/react-client.js"></script></body></html>')
        elif url==ORIGIN+'/react-client.js':r.fulfill(content_type='application/javascript',body=(folder/'status-react/react-client.js').read_bytes())
        elif url==ORIGIN+'/ads.js':r.fulfill(content_type='application/javascript',body=(folder/'gam-only'/program).read_bytes())
        elif url in sdk:r.fulfill(content_type='application/javascript',body=sdk[url])
        elif '/gampad/ads?'in url:
            query=parse_qs(urlsplit(url).query)
            if request.method=='POST'and request.post_data:query.update(parse_qs(request.post_data))
            row['wire'].append({'at':page.evaluate('performance.now()'),'query':query,'targeting':parse_qs(query.get('cust_params',[''])[0])})
            r.fulfill(status=200,content_type='text/plain; charset=utf-8',headers={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body=response(gam_path))
        else:row['blocked'].append(url);r.abort()
    context.route('**/*',route);page.add_init_script('window.__STATUS_READY='+json.dumps(case not in ['pending-stall-resume'])+';');page.add_init_script(SETUP)
    page.clock.install(time=NOW-timedelta(days=1));page.clock.pause_at(NOW)
    try:
        page.goto(ORIGIN+'/',wait_until='domcontentloaded')
        until(page,'window.adRuntime?.protocol==="managed-display-v1"&&window.__statusApi&&window.__statusProbe.current?.status')
        if case=='pending-stall-resume':
            until(page,'__statusProbe.current.status.phase==="signals-pending"');advance(page,1000);start=snapshot(page);advance(page,5000);before_stall=snapshot(page);row['beforeStallDelta']=delta(start,before_stall)
            check(row,'pending wait before the stall threshold produces no repeated callbacks',row['beforeStallDelta']['callbacks']==0)
            check(row,'pending wait before the stall threshold causes no React commits',row['beforeStallDelta']['commits']==0)
            advance(page,5000);stalled=snapshot(page);row['stalled']=stalled
            check(row,'the actual stalled transition is delivered to React',any(c['snapshot']['phase']=='signals-pending'and c['snapshot']['stalled']for c in stalled['callbacks'][len(before_stall['callbacks']):]))
            advance(page,5000);still_stalled=snapshot(page);row['stalledDelta']=delta(stalled,still_stalled)
            check(row,'unchanged stalled wait produces no repeated callbacks',row['stalledDelta']['callbacks']==0)
            check(row,'unchanged stalled wait causes no React commits',row['stalledDelta']['commits']==0)
            check(row,'pending and stalled status never grants permission or sends GAM',not row['wire'])
            mark=len(still_stalled['callbacks']);page.evaluate('__statusApi.ready(true)');advance(page,2500);ready=snapshot(page);row['resumed']=ready
            check(row,'business readiness resumes one filled native request and delivers ready status',len(row['wire'])==1 and any(c['snapshot']['phase']=='ready'for c in ready['callbacks'][mark:])and any(e['type']=='slotRenderEnded'and e['empty']is False for e in ready['native']))
            mark=len(ready['callbacks']);page.evaluate('__statusApi.ready(false)');advance(page,1000);dropped=snapshot(page);check(row,'dropping readiness delivers the pending transition',any(c['snapshot']['phase']=='signals-pending'for c in dropped['callbacks'][mark:]))
            page.evaluate('__statusApi.ready(true)');advance(page,1000);check(row,'readiness restoration keeps the current slot and does not duplicate its request',len(row['wire'])==1)
        else:
            until(page,'__statusProbe.current.status.phase==="ready"&&__nativeStatus.events.some(event=>event.type==="slotRenderEnded"&&event.empty===false)');advance(page,3000)
            if case=='ready-idle':
                start=snapshot(page);advance(page,10000);end=snapshot(page);row['idleStart']=start;row['idleEnd']=end;row['idleDelta']=delta(start,end)
                check(row,'unchanged ready status produces no repeated callbacks',row['idleDelta']['callbacks']==0)
                check(row,'unchanged ready status causes no React renders',row['idleDelta']['renders']==0)
                check(row,'unchanged ready status causes no React commits',row['idleDelta']['commits']==0)
                check(row,'the native request is actually filled and no refresh occurs during idle measurement',len(row['wire'])==1 and any(e['type']=='slotRenderEnded'and e['empty']is False for e in end['native']))
            elif case=='route-transition':
                start=snapshot(page);mark=len(start['callbacks']);page.evaluate('__statusApi.navigate("B",false)');advance(page,1000);pending=snapshot(page);row['pendingRoute']=pending
                check(row,'a new page epoch and unknown business status are delivered to React',pending['inspect']['pageEpoch']>start['inspect']['pageEpoch']and any(c['snapshot']['phase']=='signals-pending'and c['snapshot']['pageEpoch']==pending['inspect']['pageEpoch']for c in pending['callbacks'][mark:]))
                check(row,'a route with unknown business policy sends no replacement request',len(row['wire'])==1)
                mark=len(pending['callbacks']);page.evaluate('__statusApi.ready(true)');advance(page,2500);after=snapshot(page);row['afterRoute']=after
                check(row,'route readiness delivers current status and exactly one B request',len(row['wire'])==2 and row['wire'][-1]['targeting'].get('route_name')==['B']and any(c['snapshot']['phase']=='ready'and c['snapshot']['pageEpoch']==after['inspect']['pageEpoch']for c in after['callbacks'][mark:]))
            else:
                page.evaluate('()=>{window.__lateUnsubscribe=adRuntime.subscribeStatus(state=>__statusProbe.late.push({at:performance.now(),phase:state.phase,pageEpoch:state.pageEpoch}));}');advance(page,100);subscribed=snapshot(page);row['lateSubscribed']=subscribed
                check(row,'a new subscriber receives the initial current status',len(subscribed['late'])>=1 and all(item['phase']=='ready'for item in subscribed['late']))
                page.evaluate('__lateUnsubscribe();__statusApi.ready(false)');advance(page,1000);after=snapshot(page);row['lateUnsubscribed']=after
                check(row,'unsubscribed listeners receive no later transition',len(after['late'])==len(subscribed['late']))
                check(row,'the existing React subscriber still receives later transitions',after['current']['status']['phase']=='signals-pending')
        row['state']=snapshot(page)
        check(row,'runtime inspector identifies the source-bound fixture version',row['state']['inspect']['runtimeVersion']==(base.get('version')or base.get('runtimeVersion')))
        check(row,'no uncaught or React provider errors',not row['errors']and not row['state']['errors'])
        row['passed']=all(c['passed']for c in row['checks'])
    except Exception as error:
        row['error']=repr(error);row['traceback']=traceback.format_exc()
        try:row['state']=snapshot(page)
        except Exception:pass
    finally:context.close()
    if mode=='baseline':
        failed={c['label']for c in row['checks']if not c['passed']};expected=OLD_FAILURES[case]
        row['baselineExpectedFailures']=sorted(expected);row['baselineObservedFailures']=sorted(failed)
        row['baselineShapeVerified']=not row.get('error')and failed==expected
        row['expectedOutcome']='known-regression'if expected else'control-pass'
        row['observedOutcome']='reproduced-known-regression'if row['baselineShapeVerified']and expected else'pass'if row['passed']else'unexpected-failure'
    else:
        row['expectedOutcome']='control-pass';row['observedOutcome']='pass'if row['passed']else'unexpected-failure'
    return row

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--fixtures',type=Path,required=True);parser.add_argument('--out',type=Path,required=True);parser.add_argument('--mode',choices=['baseline','fixed'],required=True);parser.add_argument('--case',action='append');args=parser.parse_args()
    base_bytes=(args.fixtures/'manifest.json').read_bytes();base=json.loads(base_bytes);assets_bytes=(args.fixtures/'status-react/manifest.json').read_bytes();assets=json.loads(assets_bytes)
    assert assets['baseManifestSha256']==hashlib.sha256(base_bytes).hexdigest()and assets['sourceSha256']==base['source']['codeSha256']
    for name,digest in base['files'].items():assert hashlib.sha256((args.fixtures/name).read_bytes()).hexdigest()==digest,name
    for name,digest in assets['files'].items():assert hashlib.sha256((args.fixtures/'status-react'/name).read_bytes()).hexdigest()==digest,name
    cases=args.case or CASES;assert len(cases)==len(set(cases))and all(c in CASES for c in cases)
    report={'kind':'independent-managed-status-react-qa','mode':args.mode,'version':base.get('version')or base.get('runtimeVersion'),'registered':base['registered'],'source':base['source'],'registration':base.get('registration'),'baseManifestSha256':hashlib.sha256(base_bytes).hexdigest(),'assetsManifestSha256':hashlib.sha256(assets_bytes).hexdigest(),'fixtureFiles':base['files'],'reactAssets':assets,'runnerSha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'gpt':base['gpt'],'distinctScenarios':len(cases),'programs':2,'expectedExecutions':len(cases)*2,'cases':[],'productionReady':False,'networkPassThrough':0,'scope':__doc__}
    with sync_playwright()as p:
        browser=p.chromium.launch(headless=True);report['browser']=browser.version
        for program in ['ads.js','ads.min.js']:
            for case in cases:
                row=run(browser,args.fixtures,base,assets,case,program,args.mode);report['cases'].append(row);print(json.dumps({'case':case,'program':program,'passed':row['passed'],'failures':[c['label']for c in row['checks']if not c['passed']],'baselineShapeVerified':row.get('baselineShapeVerified'),'error':row.get('error'),'idleDelta':row.get('idleDelta')}),flush=True)
        browser.close()
    report['executions']=len(report['cases']);report['assertions']=sum(len(row['checks'])for row in report['cases']);report['passed']=report['executions']==report['expectedExecutions']and all(row['passed']for row in report['cases']);report['baselineShapeVerified']=args.mode=='baseline'and all(row.get('baselineShapeVerified')is True for row in report['cases']);report['baselineAccepted']=report['version']=='3.35.3'and cases==CASES and report['executions']==8 and report['baselineShapeVerified'];report['correctedAcceptance']=args.mode=='fixed'and report['version'] in ['3.35.4','3.36.0','3.36.1'] and cases==CASES and report['executions']==8 and report['passed'];args.out.parent.mkdir(parents=True,exist_ok=True);assert not args.out.exists();args.out.write_text(json.dumps(report,indent=2)+'\n');return 0 if(report['baselineAccepted']if args.mode=='baseline'else report['passed'])else 1
if __name__=='__main__':raise SystemExit(main())
