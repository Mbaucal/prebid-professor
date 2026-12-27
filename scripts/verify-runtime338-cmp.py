"""Exact generated CMP lifecycle programs with local demand only.

Native Prebid is unmodified; GPT is either a local behavior spy or the recorded
native SDK fulfilled locally. All network is intercepted, and GAM receives204.
No fill, vendor acceptance, hosted deployment or production outcome is implied.
"""
import argparse,hashlib,json,os,sys
from datetime import datetime,timezone,timedelta
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent.parent
ORIGIN='https://cmp-qualification.example.invalid'
NOW=datetime(2026,12,19,15,tzinfo=timezone.utc)
SETUP=r'''
window.__sent=[];window.__wire=[];window.__auctions=[];window.__cmpAPIs=[];
window.__decision=kind=>kind==='outside'?{gdprApplies:false,cmpId:31,cmpVersion:1,tcfPolicyVersion:2}:
 {cmpStatus:'loaded',eventStatus:'useractioncomplete',gdprApplies:true,
 tcString:'COwK6gaOwK6gaFmAAAENAPCAAAAAAAAAAAAAAAAAAAAA.IFoEUQQgAIQwgIwQABAEAAAAOIAACAIAAAAQAIAgEAACEAAAAAgAQBAAAAAAAGBAAgAAAAAAAFAAECAAAgAAQARAEQAAAAAJAAIAAgAAAYQEAAAQmAgBC3ZAYzUw',
 purpose:{consents:Object.fromEntries(Array.from({length:11},(_,i)=>[i+1,kind!=='reject'])),legitimateInterests:{}},
 vendor:{consents:Object.fromEntries(Array.from({length:1000},(_,i)=>[i+1,kind!=='reject'])),legitimateInterests:{}}};
window.__makeCmp=(data=null)=>{
 const listeners=new Map(),all=[],stats={adds:0,removes:0};let serial=0,current=data;
 const api=(cmd,version,cb,id)=>{
  if(cmd==='addEventListener'){const next=++serial;stats.adds++;listeners.set(next,cb);all.push(cb);if(current)cb({...current,listenerId:next},true);}
  else if(cmd==='removeEventListener'){stats.removes++;cb(listeners.delete(id));}
  else if(cmd==='ping')cb({cmpLoaded:current?.cmpStatus==='loaded'||current?.gdprApplies===false,cmpStatus:current?.gdprApplies===false?'loaded':current?.cmpStatus||'loading',gdprApplies:current?.gdprApplies},true);
  else if(cmd==='getTCData')cb(current,!!current);
 };
 const row={api,stats,emit(data,stale=false){current=data;for(const [id,cb]of listeners)cb({...data,listenerId:id},true);if(stale)for(const cb of all)cb({...data,listenerId:1},true);}};
 __cmpAPIs.push(row);return row;
};
window.__installCmp=data=>{const row=__makeCmp(data);window.__tcfapi=row.api;return __cmpAPIs.length-1;};
window.__emitCmp=(data,index=__cmpAPIs.length-1,stale=false)=>__cmpAPIs[index].emit(data,stale);
window.__health=()=>window.__AD_READINESS?.snapshot()||null;
window.__values=slot=>Object.fromEntries(slot.getTargetingKeys().map(key=>[key,slot.getTargeting(key)]));
window.__record=(slots)=>{for(const slot of slots||[])__sent.push({id:slot.getSlotElementId(),targeting:__values(slot),at:Date.now()});};
window.__pbQueue=()=>{
 window.pbjs={que:[function(){
  for(const name of ['pubmatic','openx'])pbjs.registerBidAdapter(null,name,{
   code:name,supportedMediaTypes:['banner'],isBidRequestValid:()=>true,
   buildRequests(bids,request){return {method:'GET',url:'https://cmp-qualification.example.invalid/bid',data:{payload:JSON.stringify(bids.map(b=>{
    const size=(b.mediaTypes?.banner?.sizes||b.sizes).find(s=>Array.isArray(s)&&s[0]>1);
    __wire.push({bidder:name,code:b.adUnitCode,gdprApplies:request.gdprConsent?.gdprApplies,purpose1:request.gdprConsent?.vendorData?.purpose?.consents?.[1],at:Date.now()});
    return {requestId:b.bidId,cpm:name==='pubmatic'?2:1,ttl:120,width:size[0],height:size[1],currency:'EUR',netRevenue:true,creativeId:'synthetic',ad:'<div>Local synthetic demand</div>'};
   }))},options:{withCredentials:false}};},interpretResponse:r=>r.body.bids
  });
  pbjs.onEvent('auctionInit',event=>__auctions.push({at:Date.now(),id:event.auctionId,codes:event.adUnitCodes}));
 }]};
};
window.__registerManaged=(id)=>{
 if(window.__pageHandle)adRuntime.disposePage(__pageHandle);
 document.querySelectorAll('[data-cmp-slot]').forEach(node=>node.remove());
 const element=document.createElement('div');element.id=id;element.dataset.cmpSlot='';element.style.cssText='width:100%;min-height:250px';document.body.append(element);
 window.__pageHandle=adRuntime.beginPage({key:'cmp-'+Math.random(),keywords:{},signalsReady:true});
 adRuntime.registerSlot(__pageHandle,{id,element});
};
'''
MOCK_HOOK=r'''
googletag.apiReady=true;googletag.pubadsReady=false;
let nativeConfig={};googletag.getConfig=key=>({[key]:nativeConfig[key]});googletag.setConfig=value=>{nativeConfig={...nativeConfig,...value};};
googletag.enableServices=function(){googletag.pubadsReady=true;};
const original=__testAds.service.refresh;__testAds.service.refresh=function(slots,options){__record(slots);return original.call(this,slots,options);};
'''
REAL_HOOK=r'''
window.googletag={cmd:[function(){const service=googletag.pubads(),refresh=service.refresh;service.refresh=function(slots,options){__record(slots||service.getSlots());return refresh.call(this,slots,options);};}]};
'''
STUB_SETUP=r'''() => {window.__startupQueue=[];window.__tcfapi=function(command,version,callback){if(!arguments.length)return __startupQueue;if(command==='ping'){callback({cmpLoaded:false,cmpStatus:'stub',apiVersion:'2.0'});return;}__startupQueue.push(Array.from(arguments));};}'''
CASES=['missing-late','repeated-loading-accept','late-reject','late-outside','user-decision','pre-native-replacement','post-native-replacement','revoke-in-flight','native-loading-replacement','witnessed-startup-handoff','witnessed-startup-reject','witnessed-startup-outside','preloaded-native-handoff','stale-prewrapper-accept']

def advance(page,ms):
 for _ in range((ms+499)//500):
  step=min(500,ms);page.clock.run_for(step);ms-=step;page.wait_for_timeout(2)

def settle(page,condition,limit=100):
 for _ in range(limit):
  if page.evaluate(condition):return
  advance(page,100);page.wait_for_timeout(5)
 raise AssertionError('Bounded settlement failed: '+condition)

def main():
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--out',default=str(ROOT/'.generated/runtime338-cmp'));parser.add_argument('--gpt-wire',action='store_true');parser.add_argument('--prebid1111');parser.add_argument('--cases');parser.add_argument('--profiles');parser.add_argument('--programs');args=parser.parse_args()
 out=Path(args.out);manifest=json.loads((out/'manifest.json').read_text());mock=(ROOT/'tests/runtime/mock-ad-libraries.js').read_text()
 native=(ROOT/manifest['prebid']['file']).read_bytes();assert hashlib.sha256(native).hexdigest()==manifest['prebid']['sha256']
 natives=[('11.34.0',native)]
 if args.prebid1111:natives.append(('11.11.0',Path(args.prebid1111).read_bytes()))
 gpt={};pins=json.loads((ROOT/'vendor/gpt/m202611120201/manifest.json').read_text())
 for entry in pins['files']:
  data=(ROOT/'vendor/gpt/m202611120201'/entry['file']).read_bytes();assert hashlib.sha256(data).hexdigest()==entry['sha256'];gpt[entry['url']]=data
 results=[];cases=args.cases.split(',')if args.cases else CASES
 with sync_playwright()as pw:
  browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
  for profile in manifest['profiles']:
   if args.profiles and profile['name']not in args.profiles.split(','):continue
   for extension,record in profile['files'].items():
    if args.programs and extension not in args.programs.split(','):continue
    source=(out/record['file']).read_text();assert hashlib.sha256(source.encode()).hexdigest()==record['sha256']
    versions=natives if profile['prebid']else [('none',None)]
    for version,pb in versions:
     for case in cases:
      if case=='revoke-in-flight'and not profile['prebid']:continue
      if case in ['native-loading-replacement','witnessed-startup-handoff','witnessed-startup-reject','witnessed-startup-outside','preloaded-native-handoff','stale-prewrapper-accept']and not args.gpt_wire:continue
      if case=='stale-prewrapper-accept'and not profile['prebid']:continue
      if args.gpt_wire and case in ['missing-late','pre-native-replacement','revoke-in-flight']:continue
      row={'profile':profile['name'],'program':extension,'case':case,'prebidVersion':version,'nativeGpt':args.gpt_wire,'passed':False,'errors':[],'blocked':[],'gamWire':[]};results.append(row)
      context=browser.new_context(viewport={'width':390 if extension=='min.js'else 1440,'height':900},service_workers='block',timezone_id='UTC');page=context.new_page();pending=[];hold=case=='revoke-in-flight'
      page.on('pageerror',lambda e:row['errors'].append(str(e)))
      def route(r):
       nonlocal hold
       request=r.request;url=request.url;parts=urlsplit(url)
       if url==ORIGIN+'/fixture':r.fulfill(content_type='text/html',body='<!doctype html><head><link rel="icon" href="data:,"></head><body style="margin:0"></body>')
       elif url in gpt:r.fulfill(content_type='application/javascript',body=gpt[url])
       elif url.startswith(ORIGIN+'/bid'):
        body=json.dumps({'bids':json.loads(parse_qs(parts.query)['payload'][0])})
        if hold:pending.append((r,body))
        else:r.fulfill(content_type='application/json',headers={'access-control-allow-origin':'*'},body=body)
       elif '/gampad/ads?'in url:row['gamWire'].append(url);r.fulfill(status=204,body='')
       elif parts.netloc=='cdn.jsdelivr.net'and'/currency-file@1/latest.json'in parts.path:r.fulfill(content_type='application/json',headers={'access-control-allow-origin':'*'},body=json.dumps({'conversions':{'USD':{'USD':1,'EUR':1},'EUR':{'EUR':1,'USD':1}}}))
       else:row['blocked'].append(url);r.abort()
      context.route('**/*',route)
      try:
       page.clock.install(time=NOW);page.clock.pause_at(NOW+timedelta(seconds=1));page.goto(ORIGIN+'/fixture');
       if not args.gpt_wire:page.add_script_tag(content=mock)
       page.add_script_tag(content=SETUP);page.add_script_tag(content=REAL_HOOK if args.gpt_wire else MOCK_HOOK)
       if case in ['missing-late','pre-native-replacement']and not args.gpt_wire:page.evaluate('googletag.apiReady=false')
       witnessed=case.startswith('witnessed-startup-')
       defer_native=witnessed or(case in ['missing-late','pre-native-replacement']and not args.gpt_wire)
       stub_case=case in ['standard-startup-handoff','witnessed-startup-handoff','witnessed-startup-reject','witnessed-startup-outside','preloaded-native-handoff']
       if case!='missing-late'and not stub_case:
        initial="__decision('outside')"if case=='post-native-replacement'else"__decision('accept')"if case in ['revoke-in-flight','stale-prewrapper-accept']else"{cmpStatus:'loaded',eventStatus:'cmpuishown',gdprApplies:true}"if case=='user-decision'else"{cmpStatus:'loading',gdprApplies:true}"
        page.evaluate('__installCmp('+initial+')')
       else:page.evaluate('delete window.__tcfapi')
       if stub_case:page.evaluate(STUB_SETUP)
       if profile['prebid']:
        page.evaluate('__pbQueue()')
        if not defer_native:page.add_script_tag(content=pb.decode());assert page.evaluate('pbjs.version').lstrip('v')==version
       else:page.evaluate('delete window.pbjs')
       if case=='stale-prewrapper-accept':
        page.evaluate("""() => {pbjs.setConfig({consentManagement:{gdpr:{cmpApi:'iab',timeout:8000,defaultGdprScope:true}}});pbjs.requestBids({adUnits:[{code:'PriorNative',mediaTypes:{banner:{sizes:[[300,250]]}},bids:[{bidder:'pubmatic',params:{publisherId:'fixture',adSlot:'fixture'}}]}],timeout:800,bidsBackHandler:()=>window.__primeDone=true});}""")
        settle(page,'window.__primeDone===true&&__wire.some(row=>row.purpose1===true)')
        row['priorNativeAccept']=page.evaluate('__wire.slice()');page.evaluate('__wire=[];__sent=[];__auctions=[]');page.evaluate(STUB_SETUP)
       if args.gpt_wire and not witnessed:
        page.add_script_tag(url='https://securepubads.g.doubleclick.net/tag/js/gpt.js');settle(page,'googletag.apiReady===true')
       if not profile['managed']:page.evaluate('(id)=>document.body.innerHTML+=`<div id="${id}" class="wrapperAd" style="width:300px;min-height:250px"></div>`',profile['dom'])
       page.add_script_tag(content=source)
       if profile['managed']:page.evaluate('__registerManaged('+json.dumps(profile['code'])+')')
       if witnessed:
        assert page.evaluate('!!window.__AD_CMP'), 'Wrapper did not observe startup before native libraries'
        if profile['prebid']:page.add_script_tag(content=pb.decode());assert page.evaluate('pbjs.version').lstrip('v')==version
        page.add_script_tag(url='https://securepubads.g.doubleclick.net/tag/js/gpt.js');settle(page,'googletag.apiReady===true')
       if case=='post-native-replacement':
        settle(page,'__sent.length===1');page.evaluate("__installCmp(__decision('reject'));__emitCmp(__decision('accept'),0,true)")
        if profile['managed']:page.evaluate('__registerManaged('+json.dumps(profile['code'])+')')
        advance(page,2000);assert page.evaluate('__sent.length')==1,'New or stale API released another native request';health=page.evaluate('__health()');assert health['consentLifecycle']['reloadRequired'],health
        if args.gpt_wire:assert len(row['gamWire'])==1,'SDK emitted another native request after API replacement'
       elif case=='native-loading-replacement':
        advance(page,35000);assert page.evaluate('__sent.length')==0;page.evaluate("__installCmp(__decision('reject'));__emitCmp(__decision('accept'),0,true)");advance(page,3000);assert page.evaluate('__sent.length')==0;assert not row['gamWire'];assert page.evaluate('__health().consentLifecycle.reloadRequired')
       elif case in ['standard-startup-handoff','preloaded-native-handoff','stale-prewrapper-accept']:
        advance(page,35000);assert page.evaluate('__sent.length')==0;assert not row['gamWire'];assert page.evaluate('__auctions.length')==0
        kind='reject'if case=='stale-prewrapper-accept'else'accept'
        page.evaluate("kind => {__installCmp(__decision(kind));const pending=__startupQueue.splice(0);window.__handoffCount=pending.length;for(const args of pending)window.__tcfapi.apply(window,args);}",kind)
        assert page.evaluate('__handoffCount>0'), 'No real queued listener was replayed'
        advance(page,3000);assert page.evaluate('__sent.length')==0,'Unknown native history was released after queued replay';assert not row['gamWire'];assert not page.evaluate('__wire.length');assert page.evaluate('__health().consentLifecycle.reloadRequired')
       elif case=='revoke-in-flight':
        settle(page,'__wire.length>0');page.evaluate("__emitCmp({cmpStatus:'loaded',eventStatus:'cmpuishown',gdprApplies:true})")
        advance(page,35000);assert page.evaluate('__sent.length')==0,'Revoked in-flight auction dispatched';hold=False
        for req,body in pending:req.fulfill(content_type='application/json',headers={'access-control-allow-origin':'*'},body=body)
        pending.clear();page.evaluate("__emitCmp(__decision('reject'))");settle(page,'__sent.length===1');assert not page.evaluate('__sent.some(s=>s.targeting.hb_adid?.length)'),'Stale ad target survived rejection'
       else:
        if case=='repeated-loading-accept':
         for _ in range(7):page.evaluate("__emitCmp({cmpStatus:'loading',gdprApplies:true})");advance(page,5000)
        else:advance(page,35000)
        assert page.evaluate('__sent.length')==0,'Pending CMP sent a native request';assert not row['gamWire'],'Pending CMP emitted a native GPT wire request';assert page.evaluate('__auctions.length')==0,'Pending CMP started a native auction';health=page.evaluate('__health()');assert health, 'Generated readiness absent'
        if case=='user-decision':assert health['consentLifecycle']['phase']=='user-decision'and not health['consentLifecycle']['stalled'],health
        elif case!='pre-native-replacement':assert health['consentLifecycle']['stalled'],health
        decision='reject'if case in ['late-reject','user-decision','witnessed-startup-reject']else'outside'if case in ['missing-late','late-outside','pre-native-replacement','witnessed-startup-outside']else'accept'
        if witnessed:page.evaluate("kind => {__installCmp(__decision(kind));const pending=__startupQueue.splice(0);window.__handoffCount=pending.length;for(const args of pending)window.__tcfapi.apply(window,args);}",decision)
        elif case in ['missing-late','pre-native-replacement']:
         page.evaluate('__installCmp(__decision('+json.dumps(decision)+'))')
         if case in ['missing-late','pre-native-replacement']and not args.gpt_wire:
          advance(page,500)
          if profile['prebid']:page.add_script_tag(content=pb.decode());assert page.evaluate('pbjs.version').lstrip('v')==version
          page.evaluate('googletag.apiReady=true')
        else:page.evaluate('__emitCmp(__decision('+json.dumps(decision)+'))')
        if case=='pre-native-replacement'and profile['mode']=='observe':advance(page,3000);assert page.evaluate('__sent.length')==0
        else:
         settle(page,'__sent.length===1');advance(page,2000);assert page.evaluate('__sent.length')==1,'Duplicate initial request';
         if args.gpt_wire:settle(page,'window.__sent.length===1');assert len(row['gamWire'])==1,'Wrapper request did not become one native GPT wire request'
       if profile['prebid']and case in ['repeated-loading-accept','witnessed-startup-handoff']:
        assert page.evaluate('__wire.length>0'), 'Accepted current decision did not reach native bidder serialization'
        assert page.evaluate('__wire.every(row=>row.gdprApplies===true&&row.purpose1===true)'), 'Native bidder did not receive the actual current decision'
        assert page.evaluate('__sent.some(row=>row.targeting.hb_adid?.length)'), 'Native accepted bid did not reach owned GPT targeting'
       if profile['prebid']and case=='witnessed-startup-outside':
        assert page.evaluate('__wire.length>0&&__wire.every(row=>row.gdprApplies===false)'), 'Minimal genuine false did not reach native bidders as false'
       if case in ['late-reject','user-decision','witnessed-startup-reject']:assert not page.evaluate('__sent.some(row=>row.targeting.hb_adid?.length)'), 'Reject reached GPT with bid targeting'
       assert not row['errors'],row['errors'];row['snapshot']=page.evaluate('__health()');row['requests']=page.evaluate('__sent');row['nativeBidderRequests']=page.evaluate('__wire');row['managed']=page.evaluate('window.adRuntime?.inspect()||null');row['auctions']=page.evaluate('__auctions.length');row['cmp']=page.evaluate('__cmpAPIs.map(c=>c.stats)');row['handoffCount']=page.evaluate('window.__handoffCount||0');row['passed']=True
      except Exception as error:
       row['failure']=str(error)
       try:row['snapshot']=page.evaluate('__health()');row['requests']=page.evaluate('__sent');row['nativeBidderRequests']=page.evaluate('__wire');row['managed']=page.evaluate('window.adRuntime?.inspect()||null')
       except Exception:pass
      finally:
       for req,_ in pending:
        try:req.abort()
        except Exception:pass
       context.close()
      print(json.dumps({key:row.get(key)for key in['profile','program','case','prebidVersion','nativeGpt','passed','failure']}),flush=True)
  browser.close()
 receipt={'version':manifest['version'],'scope':manifest['scope'],'nativeGpt':args.gpt_wire,'prebid':[{'version':v,'sha256':hashlib.sha256(b).hexdigest()}for v,b in natives],'passed':all(r['passed']for r in results),'checks':results}
 (out/('native-gpt-results.json'if args.gpt_wire else'browser-results.json')).write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps({'passed':sum(r['passed']for r in results),'total':len(results)}));return 0 if receipt['passed'] else 1
if __name__=='__main__':sys.exit(main())
